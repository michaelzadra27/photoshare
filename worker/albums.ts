import { type Context, Hono } from "hono";
import type { Album } from "../shared/types";
import type { App } from "./env";
import { fail, readJson, text } from "./util";

export const albums = new Hono<App>();

type Row = { id: string; title: string; user_id: string; photo_count: number; cover: string | null };

const ALBUM_SELECT = `SELECT a.id, a.title, a.user_id,
  (SELECT COUNT(*) FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE p.album_id = a.id AND p.published_at IS NOT NULL) AS photo_count,
  (SELECT ph.id FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE p.album_id = a.id AND p.published_at IS NOT NULL
   ORDER BY p.published_at DESC, ph.position LIMIT 1) AS cover
  FROM albums a`;

const toAlbum = (r: Row): Album => ({
  id: r.id,
  title: r.title,
  userId: r.user_id,
  photoCount: r.photo_count,
  coverPhotoId: r.cover,
});

albums.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(`${ALBUM_SELECT} ORDER BY a.created_at DESC`).all<Row>();
  return c.json(results.map(toAlbum));
});

albums.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(`${ALBUM_SELECT} WHERE a.id = ?`).bind(c.req.param("id")).first<Row>();
  if (!row) fail(404, "That album is gone.");
  return c.json(toAlbum(row));
});

albums.post("/", async (c) => {
  const title = text((await readJson(c)).title, "Album name", 80);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO albums (id, title, user_id, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, title, c.get("user").id, Date.now())
    .run();
  return c.json({ id });
});

async function requireEditable(c: Context<App>, id: string) {
  const user = c.get("user");
  const album = await c.env.DB.prepare("SELECT user_id FROM albums WHERE id = ?").bind(id).first<{ user_id: string }>();
  if (!album) fail(404, "That album is gone.");
  if (album.user_id !== user.id && user.role !== "admin") fail(403, "Only the person who made this album can change it.");
}

albums.patch("/:id", async (c) => {
  const id = c.req.param("id");
  await requireEditable(c, id);
  const title = text((await readJson(c)).title, "Album name", 80);
  await c.env.DB.prepare("UPDATE albums SET title = ? WHERE id = ?").bind(title, id).run();
  return c.json({ ok: true });
});

/** The photos stay in the feed. */
albums.delete("/:id", async (c) => {
  const id = c.req.param("id");
  await requireEditable(c, id);
  await c.env.DB.prepare("DELETE FROM albums WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});
