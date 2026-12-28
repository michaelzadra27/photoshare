import { type Context, Hono } from "hono";
import { MAX_FILE_BYTES, MAX_PHOTOS_PER_POST, type Photo, type Post, type PostPage, REACTIONS } from "../shared/types";
import type { App, Env } from "./env";
import { fail, readJson, text } from "./util";

const PAGE_SIZE = 12;
const VARIANTS = ["large", "thumb"] as const;
type Variant = (typeof VARIANTS)[number];

const photoKey = (id: string, variant: Variant) => `photos/${id}/${variant}.jpg`;

export async function deletePhotoFiles(env: Env, photoIds: string[]) {
  const keys = photoIds.flatMap((id) => VARIANTS.map((v) => photoKey(id, v)));
  if (keys.length) await env.PHOTOS.delete(keys);
}

type PostRow = {
  id: string;
  caption: string;
  published_at: number;
  user_id: string;
  user_name: string;
  album_id: string | null;
  album_title: string | null;
};

const POST_SELECT = `SELECT p.id, p.caption, p.published_at, p.user_id, u.name AS user_name, a.id AS album_id, a.title AS album_title
  FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN albums a ON a.id = p.album_id
  WHERE p.published_at IS NOT NULL`;

async function withPhotos(env: Env, rows: PostRow[], viewerId: string): Promise<Post[]> {
  if (!rows.length) return [];
  const inPosts = `(${rows.map(() => "?").join(",")})`;
  const ids = rows.map((r) => r.id);
  const [photoRows, reactionRows] = await env.DB.batch<Record<string, never>>([
    env.DB.prepare(
      `SELECT ph.id, ph.post_id, ph.width, ph.height, ph.taken_at,
         (SELECT COUNT(*) FROM comments c WHERE c.photo_id = ph.id) AS comment_count
       FROM photos ph WHERE ph.post_id IN ${inPosts} ORDER BY ph.position`,
    ).bind(...ids),
    env.DB.prepare(
      `SELECT r.photo_id, r.emoji, COUNT(*) AS n, MAX(r.user_id = ?) AS mine
       FROM reactions r JOIN photos ph ON ph.id = r.photo_id WHERE ph.post_id IN ${inPosts} GROUP BY r.photo_id, r.emoji`,
    ).bind(viewerId, ...ids),
  ]);

  const photos = new Map<string, Photo>();
  const byPost = new Map<string, Photo[]>(ids.map((id) => [id, []]));
  type PhotoRow = { id: string; post_id: string; width: number; height: number; taken_at: number | null; comment_count: number };
  for (const r of photoRows.results as unknown as PhotoRow[]) {
    const photo: Photo = {
      id: r.id,
      width: r.width,
      height: r.height,
      takenAt: r.taken_at,
      reactions: {},
      myReaction: null,
      commentCount: r.comment_count,
    };
    photos.set(r.id, photo);
    byPost.get(r.post_id)!.push(photo);
  }
  for (const r of reactionRows.results as unknown as { photo_id: string; emoji: string; n: number; mine: number }[]) {
    const photo = photos.get(r.photo_id);
    if (!photo) continue;
    photo.reactions[r.emoji] = r.n;
    if (r.mine) photo.myReaction = r.emoji;
  }

  return rows.map((r) => ({
    id: r.id,
    caption: r.caption,
    publishedAt: r.published_at,
    author: { id: r.user_id, name: r.user_name },
    album: r.album_id && r.album_title ? { id: r.album_id, title: r.album_title } : null,
    photos: byPost.get(r.id)!,
  }));
}

/** The caller must be the post's author, or an admin. */
async function editablePost(c: Context<App>, id: string) {
  const post = await c.env.DB.prepare("SELECT id, user_id, published_at FROM posts WHERE id = ?")
    .bind(id)
    .first<{ id: string; user_id: string; published_at: number | null }>();
  const user = c.get("user");
  if (!post || (post.published_at === null && post.user_id !== user.id)) fail(404, "That post is gone.");
  if (post.user_id !== user.id && user.role !== "admin") fail(403, "Only the person who shared this can change it.");
  return post;
}

async function publishedPhoto(c: Context<App>, id: string) {
  const row = await c.env.DB.prepare(
    "SELECT ph.id, ph.post_id FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE ph.id = ? AND p.published_at IS NOT NULL",
  )
    .bind(id)
    .first<{ id: string; post_id: string }>();
  if (!row) fail(404, "That photo is gone.");
  return row;
}

async function albumIdFrom(c: Context<App>, value: unknown): Promise<string | null> {
  if (value === null || value === undefined || value === "") return null;
  const album =
    typeof value === "string" && (await c.env.DB.prepare("SELECT id FROM albums WHERE id = ?").bind(value).first<{ id: string }>());
  if (!album) fail(400, "That album is gone.");
  return album.id;
}

export const posts = new Hono<App>();

posts.get("/", async (c) => {
  const album = c.req.query("album");
  const [cursorTime, cursorId] = (c.req.query("cursor") ?? "").split("_");
  let sql = POST_SELECT;
  const args: (string | number)[] = [];
  if (album) {
    sql += " AND p.album_id = ?";
    args.push(album);
  }
  if (cursorId) {
    sql += " AND (p.published_at, p.id) < (?, ?)";
    args.push(Number(cursorTime) || 0, cursorId);
  }
  const { results } = await c.env.DB.prepare(`${sql} ORDER BY p.published_at DESC, p.id DESC LIMIT ${PAGE_SIZE + 1}`)
    .bind(...args)
    .all<PostRow>();
  const page = results.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return c.json({
    posts: await withPhotos(c.env, page, c.get("user").id),
    nextCursor: results.length > PAGE_SIZE && last ? `${last.published_at}_${last.id}` : null,
  } satisfies PostPage);
});

/** Creates a hidden post. The client then uploads each file and publishes. */
posts.post("/", async (c) => {
  const body = await readJson(c);
  const caption = text(body.caption, "Caption", 2000, true);
  const albumId = await albumIdFrom(c, body.albumId);
  if (!Array.isArray(body.photos) || !body.photos.length) fail(400, "Choose at least one photo.");
  if (body.photos.length > MAX_PHOTOS_PER_POST) fail(400, `You can share up to ${MAX_PHOTOS_PER_POST} photos at a time.`);

  const postId = crypto.randomUUID();
  const size = (n: unknown) => {
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 20_000) fail(400, "One of those photos has an invalid size.");
    return n as number;
  };
  const photos = (body.photos as Record<string, unknown>[]).map((p) => ({
    id: crypto.randomUUID(),
    width: size(p?.width),
    height: size(p?.height),
    takenAt: Number.isSafeInteger(p?.takenAt) ? (p.takenAt as number) : null,
  }));
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO posts (id, user_id, album_id, caption, created_at) VALUES (?, ?, ?, ?, ?)").bind(
      postId,
      c.get("user").id,
      albumId,
      caption,
      Date.now(),
    ),
    ...photos.map((p, i) =>
      c.env.DB.prepare("INSERT INTO photos (id, post_id, position, width, height, taken_at) VALUES (?, ?, ?, ?, ?, ?)").bind(
        p.id,
        postId,
        i,
        p.width,
        p.height,
        p.takenAt,
      ),
    ),
  ]);
  return c.json({ id: postId, photoIds: photos.map((p) => p.id) });
});

posts.post("/:id/publish", async (c) => {
  const id = c.req.param("id");
  const result = await c.env.DB.prepare(
    `UPDATE posts SET published_at = ? WHERE id = ? AND user_id = ? AND published_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM photos WHERE post_id = posts.id AND (has_large = 0 OR has_thumb = 0))`,
  )
    .bind(Date.now(), id, c.get("user").id)
    .run();
  if (!result.meta.changes) {
    const post = await editablePost(c, id);
    // A retry after a lost response is fine.
    if (post.published_at === null) fail(409, "Some photos haven't finished uploading.");
  }
  return c.json({ ok: true });
});

posts.patch("/:id", async (c) => {
  const post = await editablePost(c, c.req.param("id"));
  const body = await readJson(c);
  const caption = text(body.caption, "Caption", 2000, true);
  const albumId = await albumIdFrom(c, body.albumId);
  await c.env.DB.prepare("UPDATE posts SET caption = ?, album_id = ? WHERE id = ?").bind(caption, albumId, post.id).run();
  return c.json({ ok: true });
});

posts.delete("/:id", async (c) => {
  const post = await editablePost(c, c.req.param("id"));
  await deletePosts(c.env, [post.id]);
  return c.json({ ok: true });
});

/** Files go first: if that fails, the post remains and the delete can be retried. */
export async function deletePosts(env: Env, postIds: string[]) {
  for (const id of postIds) {
    const { results } = await env.DB.prepare("SELECT id FROM photos WHERE post_id = ?").bind(id).all<{ id: string }>();
    await deletePhotoFiles(env, results.map((r) => r.id));
    await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
  }
}

export const photos = new Hono<App>();

const variantFrom = (value: string): Variant => VARIANTS.find((v) => v === value) ?? fail(404, "Not found.");

photos.put("/:id/:variant{large|thumb}", async (c) => {
  const id = c.req.param("id");
  const variant = variantFrom(c.req.param("variant"));
  const length = Number(c.req.header("content-length"));
  if (!length || !c.req.raw.body) fail(411, "The photo was empty.");
  if (length > MAX_FILE_BYTES) fail(413, "That photo is too large.");
  const pending = await c.env.DB.prepare(
    "SELECT ph.id FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE ph.id = ? AND p.user_id = ? AND p.published_at IS NULL",
  )
    .bind(id, c.get("user").id)
    .first();
  if (!pending) fail(404, "That upload has expired. Please try again.");
  await c.env.PHOTOS.put(photoKey(id, variant), c.req.raw.body, { httpMetadata: { contentType: "image/jpeg" } });
  await c.env.DB.prepare(`UPDATE photos SET has_${variant} = 1 WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
});

photos.get("/:id/:variant{large|thumb}", async (c) => {
  const id = c.req.param("id");
  await publishedPhoto(c, id);
  const object = await c.env.PHOTOS.get(photoKey(id, variantFrom(c.req.param("variant"))));
  if (!object) fail(404, "That photo is gone.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/jpeg", // never trust the uploaded type
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});

photos.get("/:id", async (c) => {
  const photo = await publishedPhoto(c, c.req.param("id"));
  const row = await c.env.DB.prepare(`${POST_SELECT} AND p.id = ?`).bind(photo.post_id).first<PostRow>();
  if (!row) fail(404, "That photo is gone.");
  return c.json((await withPhotos(c.env, [row], c.get("user").id))[0]);
});

photos.delete("/:id", async (c) => {
  const photo = await publishedPhoto(c, c.req.param("id"));
  await editablePost(c, photo.post_id);
  await deletePhotoFiles(c.env, [photo.id]);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM photos WHERE id = ?").bind(photo.id),
    c.env.DB.prepare("DELETE FROM posts WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM photos WHERE post_id = ?1)").bind(photo.post_id),
  ]);
  return c.json({ ok: true });
});

photos.put("/:id/reaction", async (c) => {
  const photo = await publishedPhoto(c, c.req.param("id"));
  const { emoji } = await readJson(c);
  const userId = c.get("user").id;
  if (emoji === null) {
    await c.env.DB.prepare("DELETE FROM reactions WHERE photo_id = ? AND user_id = ?").bind(photo.id, userId).run();
  } else {
    if (!REACTIONS.some((e) => e === emoji)) fail(400, "That reaction isn't available.");
    await c.env.DB.prepare(
      "INSERT INTO reactions (photo_id, user_id, emoji) VALUES (?, ?, ?) ON CONFLICT (photo_id, user_id) DO UPDATE SET emoji = excluded.emoji",
    )
      .bind(photo.id, userId, emoji as string)
      .run();
  }
  return c.json({ ok: true });
});

type CommentRow = { id: string; body: string; created_at: number; user_id: string; name: string };

photos.get("/:id/comments", async (c) => {
  const photo = await publishedPhoto(c, c.req.param("id"));
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.body, c.created_at, c.user_id, u.name FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.photo_id = ? ORDER BY c.created_at, c.id`,
  )
    .bind(photo.id)
    .all<CommentRow>();
  return c.json(results.map((r) => ({ id: r.id, body: r.body, createdAt: r.created_at, author: { id: r.user_id, name: r.name } })));
});

photos.post("/:id/comments", async (c) => {
  const photo = await publishedPhoto(c, c.req.param("id"));
  const body = text((await readJson(c)).body, "Comment", 2000);
  await c.env.DB.prepare("INSERT INTO comments (id, photo_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), photo.id, c.get("user").id, body, Date.now())
    .run();
  return c.json({ ok: true });
});

export const comments = new Hono<App>();

comments.delete("/:id", async (c) => {
  const user = c.get("user");
  const result = await c.env.DB.prepare("DELETE FROM comments WHERE id = ? AND (user_id = ? OR ?)")
    .bind(c.req.param("id"), user.id, user.role === "admin" ? 1 : 0)
    .run();
  if (!result.meta.changes) fail(404, "You can't delete that comment.");
  return c.json({ ok: true });
});
