import { type Context, Hono } from "hono";
import { type Comment, REACTIONS } from "../shared/types";
import type { App } from "./env";
import { notify } from "./notifications";
import { fail, readJson, text } from "./util";

// Callers check that the photo, post or profile exists first.

export async function setReaction(c: Context<App>, target: "photo" | "post", id: string) {
  const { emoji } = await readJson(c);
  const userId = c.get("user").id;
  if (emoji === null) {
    await c.env.DB.prepare(`DELETE FROM reactions WHERE ${target}_id = ? AND user_id = ?`).bind(id, userId).run();
  } else {
    if (!REACTIONS.some((e) => e === emoji)) fail(400, "That reaction isn't available.");
    await c.env.DB.prepare(
      `INSERT INTO reactions (${target}_id, user_id, emoji) VALUES (?, ?, ?)
       ON CONFLICT (${target}_id, user_id) DO UPDATE SET emoji = excluded.emoji`,
    )
      .bind(id, userId, emoji as string)
      .run();
  }
  return c.json({ ok: true });
}

type Target = "photo" | "post" | "profile";
type CommentRow = { id: string; body: string; created_at: number; user_id: string; name: string; avatar_at: number | null };

/** Oldest first, except on profiles, where the newest is on top. */
export async function listComments(c: Context<App>, target: Target, id: string) {
  const order = target === "profile" ? "DESC" : "ASC";
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.body, c.created_at, c.user_id, u.name, u.avatar_at FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.${target}_id = ? ORDER BY c.created_at ${order}, c.id LIMIT 500`,
  )
    .bind(id)
    .all<CommentRow>();
  return c.json(
    results.map((r): Comment => ({
      id: r.id,
      body: r.body,
      createdAt: r.created_at,
      author: { id: r.user_id, name: r.name, avatar: r.avatar_at },
    })),
  );
}

/** Whose photo, post or profile it is. */
async function ownerOf(c: Context<App>, target: Target, id: string) {
  if (target === "profile") return id;
  const sql =
    target === "post"
      ? "SELECT user_id FROM posts WHERE id = ?"
      : "SELECT p.user_id FROM posts p JOIN photos ph ON ph.post_id = p.id WHERE ph.id = ?";
  return c.env.DB.prepare(sql).bind(id).first<string>("user_id");
}

export async function addComment(c: Context<App>, target: Target, id: string) {
  const body = text((await readJson(c)).body, "Comment", 2000);
  await c.env.DB.prepare(`INSERT INTO comments (id, ${target}_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), id, c.get("user").id, body, Date.now())
    .run();
  const owner = await ownerOf(c, target, id);
  if (owner) notify(c, "comments", owner, { title: `${c.get("user").name} commented on your ${target}`, body, path: `/${target}/${id}` });
  return c.json({ ok: true });
}

export const comments = new Hono<App>();

/** For the writer, an admin, or the owner of the profile it was left on. */
comments.delete("/:id", async (c) => {
  const user = c.get("user");
  const result = await c.env.DB.prepare("DELETE FROM comments WHERE id = ? AND (user_id = ? OR profile_id = ? OR ?)")
    .bind(c.req.param("id"), user.id, user.id, user.role === "admin" ? 1 : 0)
    .run();
  if (!result.meta.changes) fail(404, "You can't delete that comment.");
  return c.json({ ok: true });
});
