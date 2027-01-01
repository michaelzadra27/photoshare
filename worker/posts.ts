import { type Context, Hono } from "hono";
import {
  MAX_FILE_BYTES,
  MAX_ORIGINAL_BYTES,
  MAX_PHOTOS_PER_DAY,
  MAX_PHOTOS_PER_POST,
  type Photo,
  type Post,
  type PostPage,
} from "../shared/types";
import { addComment, listComments, setReaction } from "./engagement";
import type { App, Env } from "./env";
import { notify } from "./notifications";
import { DAY, fail, readJson, text } from "./util";

const PAGE_SIZE = 12;
const COMMENTS_SHOWN = 3;
const MAX_POST_LENGTH = 5000;
const VARIANTS = ["original", "large", "thumb"] as const;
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
  user_avatar: number | null;
  album_id: string | null;
  album_title: string | null;
};

const POST_SELECT = `SELECT p.id, p.caption, p.published_at, p.user_id, u.name AS user_name, u.avatar_at AS user_avatar, a.id AS album_id, a.title AS album_title
  FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN albums a ON a.id = p.album_id
  WHERE p.published_at IS NOT NULL`;

async function withPhotos(env: Env, rows: PostRow[], viewerId: string): Promise<Post[]> {
  if (!rows.length) return [];
  const inPosts = `(${rows.map(() => "?").join(",")})`;
  const ids = rows.map((r) => r.id);
  const [photoRows, reactionRows, postReactionRows, postCommentRows, latestRows] = await env.DB.batch<Record<string, never>>([
    env.DB.prepare(
      `SELECT ph.id, ph.post_id, ph.width, ph.height, ph.taken_at, ph.has_original,
         (SELECT COUNT(*) FROM comments c WHERE c.photo_id = ph.id) AS comment_count
       FROM photos ph WHERE ph.post_id IN ${inPosts} ORDER BY ph.position`,
    ).bind(...ids),
    env.DB.prepare(
      `SELECT r.photo_id, r.emoji, COUNT(*) AS n, MAX(r.user_id = ?) AS mine
       FROM reactions r JOIN photos ph ON ph.id = r.photo_id WHERE ph.post_id IN ${inPosts} GROUP BY r.photo_id, r.emoji`,
    ).bind(viewerId, ...ids),
    env.DB.prepare(
      `SELECT post_id, emoji, COUNT(*) AS n, MAX(user_id = ?) AS mine FROM reactions WHERE post_id IN ${inPosts} GROUP BY post_id, emoji`,
    ).bind(viewerId, ...ids),
    env.DB.prepare(`SELECT post_id, COUNT(*) AS n FROM comments WHERE post_id IN ${inPosts} GROUP BY post_id`).bind(...ids),
    env.DB.prepare(
      `SELECT c.*, u.name, u.avatar_at FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY on_post ORDER BY created_at DESC, id DESC) AS recency FROM (
           SELECT id, body, created_at, user_id, photo_id, post_id AS on_post FROM comments WHERE post_id IN ${inPosts}
           UNION ALL
           SELECT c.id, c.body, c.created_at, c.user_id, c.photo_id, ph.post_id FROM photos ph JOIN comments c ON c.photo_id = ph.id WHERE ph.post_id IN ${inPosts}
         )
       ) c JOIN users u ON u.id = c.user_id WHERE c.recency <= ${COMMENTS_SHOWN} ORDER BY c.recency DESC`,
    ).bind(...ids, ...ids),
  ]);

  const photos = new Map<string, Photo>();
  const byPost = new Map<string, Photo[]>(ids.map((id) => [id, []]));
  type PhotoRow = { id: string; post_id: string; width: number; height: number; taken_at: number | null; has_original: number; comment_count: number };
  for (const r of photoRows.results as unknown as PhotoRow[]) {
    const photo: Photo = {
      id: r.id,
      width: r.width,
      height: r.height,
      takenAt: r.taken_at,
      original: r.has_original === 1,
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

  const result = rows.map(
    (r): Post => ({
      id: r.id,
      caption: r.caption,
      publishedAt: r.published_at,
      author: { id: r.user_id, name: r.user_name, avatar: r.user_avatar },
      album: r.album_id && r.album_title ? { id: r.album_id, title: r.album_title } : null,
      photos: byPost.get(r.id)!,
      reactions: {},
      myReaction: null,
      commentCount: 0,
      latestComments: [],
    }),
  );
  const postById = new Map(result.map((p) => [p.id, p]));
  for (const r of postReactionRows.results as unknown as { post_id: string; emoji: string; n: number; mine: number }[]) {
    const post = postById.get(r.post_id)!;
    post.reactions[r.emoji] = r.n;
    if (r.mine) post.myReaction = r.emoji;
  }
  for (const r of postCommentRows.results as unknown as { post_id: string; n: number }[]) postById.get(r.post_id)!.commentCount = r.n;
  type LatestRow = { id: string; body: string; created_at: number; user_id: string; name: string; avatar_at: number | null; photo_id: string | null; on_post: string };
  for (const r of latestRows.results as unknown as LatestRow[]) {
    postById.get(r.on_post)!.latestComments.push({
      id: r.id,
      body: r.body,
      createdAt: r.created_at,
      author: { id: r.user_id, name: r.name, avatar: r.avatar_at },
      photoId: r.photo_id,
    });
  }
  return result;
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

/** Posts with photos take reactions and comments on each photo instead. */
async function textPostId(c: Context<App>) {
  const row = await c.env.DB.prepare(
    "SELECT id FROM posts WHERE id = ? AND published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photos WHERE post_id = posts.id)",
  )
    .bind(c.req.param("id") ?? "")
    .first<{ id: string }>();
  return row?.id ?? fail(404, "That post is gone.");
}

async function albumIdFrom(c: Context<App>, value: unknown): Promise<string | null> {
  if (value === null || value === undefined || value === "") return null;
  const album =
    typeof value === "string" && (await c.env.DB.prepare("SELECT id FROM albums WHERE id = ?").bind(value).first<{ id: string }>());
  if (!album) fail(400, "That album is gone.");
  return album.id;
}

/** Includes unfinished uploads, so they can't be used to get around the limit. */
const RECENT_PHOTOS = "SELECT COUNT(*) FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE p.user_id = ? AND p.created_at > ?";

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
  const author = c.req.query("author");
  if (author) {
    sql += " AND p.user_id = ?";
    args.push(author);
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

posts.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(`${POST_SELECT} AND p.id = ?`).bind(c.req.param("id")).first<PostRow>();
  if (!row) fail(404, "That post is gone.");
  return c.json((await withPhotos(c.env, [row], c.get("user").id))[0]);
});

posts.put("/:id/reaction", async (c) => setReaction(c, "post", await textPostId(c)));
posts.get("/:id/comments", async (c) => listComments(c, "post", await textPostId(c)));
posts.post("/:id/comments", async (c) => addComment(c, "post", await textPostId(c)));

/** Text posts appear at once. With photos, the post stays hidden until the client uploads each file and publishes. */
posts.post("/", async (c) => {
  const body = await readJson(c);
  const caption = text(body.caption, "Text", MAX_POST_LENGTH, true);
  const albumId = await albumIdFrom(c, body.albumId);
  if (!Array.isArray(body.photos)) fail(400, "That request wasn't valid.");
  if (!body.photos.length && !caption) fail(400, "Write something or add a photo.");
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
  const userId = c.get("user").id;
  const now = Date.now();
  // The limit is checked as part of the insert, so posts sent at the same moment can't slip past it together.
  const [created] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO posts (id, user_id, album_id, caption, created_at, published_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE ? = 0 OR (${RECENT_PHOTOS}) + ? <= ?`,
    ).bind(
      postId,
      userId,
      photos.length ? albumId : null,
      caption,
      now,
      photos.length ? null : now,
      photos.length,
      userId,
      now - DAY,
      photos.length,
      MAX_PHOTOS_PER_DAY,
    ),
    ...photos.map((p, i) =>
      c.env.DB.prepare("INSERT INTO photos (id, post_id, position, width, height, taken_at) SELECT ?, id, ?, ?, ?, ? FROM posts WHERE id = ?").bind(
        p.id,
        i,
        p.width,
        p.height,
        p.takenAt,
        postId,
      ),
    ),
  ]);
  if (!created.meta.changes) {
    const used = (await c.env.DB.prepare(`SELECT (${RECENT_PHOTOS}) AS n`).bind(userId, now - DAY).first<number>("n")) ?? 0;
    const left = Math.max(0, MAX_PHOTOS_PER_DAY - used);
    fail(
      429,
      `You can share up to ${MAX_PHOTOS_PER_DAY} photos in 24 hours. ${left ? `You have ${left} left for now, so share the rest tomorrow.` : "Please share these tomorrow."}`,
    );
  }
  if (!photos.length) notify(c, "posts", "everyone", { title: `${c.get("user").name} posted`, body: caption, path: `/post/${postId}` });
  return c.json({ id: postId, photoIds: photos.map((p) => p.id) });
});

posts.post("/:id/publish", async (c) => {
  const id = c.req.param("id");
  const result = await c.env.DB.prepare(
    `UPDATE posts SET published_at = ? WHERE id = ? AND user_id = ? AND published_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM photos WHERE post_id = posts.id AND (has_original = 0 OR has_large = 0 OR has_thumb = 0))`,
  )
    .bind(Date.now(), id, c.get("user").id)
    .run();
  if (!result.meta.changes) {
    const post = await editablePost(c, id);
    // A retry after a lost response is fine.
    if (post.published_at === null) fail(409, "Some photos haven't finished uploading.");
    return c.json({ ok: true });
  }
  const post = await c.env.DB.prepare("SELECT caption, (SELECT COUNT(*) FROM photos WHERE post_id = posts.id) AS n FROM posts WHERE id = ?")
    .bind(id)
    .first<{ caption: string; n: number }>();
  if (post) {
    const what = post.n === 1 ? "a photo" : `${post.n} photos`;
    notify(c, "posts", "everyone", { title: `${c.get("user").name} shared ${what}`, body: post.caption, path: `/post/${id}` });
  }
  return c.json({ ok: true });
});

posts.patch("/:id", async (c) => {
  const post = await editablePost(c, c.req.param("id"));
  const body = await readJson(c);
  const caption = text(body.caption, "Text", MAX_POST_LENGTH, true);
  const hasPhotos = await c.env.DB.prepare("SELECT 1 FROM photos WHERE post_id = ? LIMIT 1").bind(post.id).first();
  if (!hasPhotos && !caption) fail(400, "A post can't be empty.");
  const albumId = hasPhotos ? await albumIdFrom(c, body.albumId) : null;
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

photos.put("/:id/:variant{original|large|thumb}", async (c) => {
  const id = c.req.param("id");
  const variant = variantFrom(c.req.param("variant"));
  const length = Number(c.req.header("content-length"));
  if (!length || !c.req.raw.body) fail(411, "The photo was empty.");
  if (length > (variant === "original" ? MAX_ORIGINAL_BYTES : MAX_FILE_BYTES)) fail(413, "That photo is too large.");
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

photos.get("/:id/:variant{original|large|thumb}", async (c) => {
  const id = c.req.param("id");
  const variant = variantFrom(c.req.param("variant"));
  await publishedPhoto(c, id);
  const object = await c.env.PHOTOS.get(photoKey(id, variant));
  if (!object) fail(404, "That photo is gone.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/jpeg", // never trust the uploaded type
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=31536000, immutable",
      ...(variant === "original" && { "Content-Disposition": `attachment; filename="hestia-${id}.jpg"` }),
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

const photoId = async (c: Context<App>) => (await publishedPhoto(c, c.req.param("id") ?? "")).id;
photos.put("/:id/reaction", async (c) => setReaction(c, "photo", await photoId(c)));
photos.get("/:id/comments", async (c) => listComments(c, "photo", await photoId(c)));
photos.post("/:id/comments", async (c) => addComment(c, "photo", await photoId(c)));
