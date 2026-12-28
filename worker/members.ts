import { type Context, Hono } from "hono";
import type { Member, SignInLink } from "../shared/types";
import { createSignIn, requireAdmin } from "./auth";
import { emailConfigured, sendSignInEmail } from "./email";
import type { App } from "./env";
import { email, fail, readJson, text } from "./util";

type Row = { id: string; name: string; email: string; role: "admin" | "member"; avatar_at: number | null; active: number; joined_at: number | null };

export const members = new Hono<App>();

members.get("/", async (c) => {
  const isAdmin = c.get("user").role === "admin";
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, email, role, avatar_at, active, joined_at FROM users WHERE active = 1 OR ? ORDER BY active DESC, name COLLATE NOCASE",
  )
    .bind(isAdmin ? 1 : 0)
    .all<Row>();
  return c.json(
    results.map(
      (r): Member =>
        isAdmin
          ? { id: r.id, name: r.name, avatar: r.avatar_at, role: r.role, email: r.email, joined: r.joined_at !== null, active: r.active === 1 }
          : { id: r.id, name: r.name, avatar: r.avatar_at, role: r.role },
    ),
  );
});

async function invite(c: Context<App>, user: { id: string; name: string; email: string }, sendEmail: boolean) {
  const signIn = await createSignIn(c.env, new URL(c.req.url).origin, user.id, "invite");
  const emailed =
    sendEmail &&
    emailConfigured(c.env) &&
    (await sendSignInEmail(c.env, { to: user.email, name: user.name, invitedBy: c.get("user").name, ...signIn }));
  return c.json({ ...signIn, emailed } satisfies SignInLink);
}

members.post("/", requireAdmin, async (c) => {
  const body = await readJson(c);
  const address = email(body.email);
  const name = text(body.name, "Name", 60);
  const user = await c.env.DB.prepare(
    `INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET active = 1, name = excluded.name WHERE active = 0
     RETURNING id, name, email`,
  )
    .bind(crypto.randomUUID(), address, name, Date.now())
    .first<{ id: string; name: string; email: string }>();
  if (!user) fail(409, "That person is already in the family list.");
  return invite(c, user, true);
});

/** A fresh link the admin can pass on by text message. */
members.post("/:id/link", requireAdmin, async (c) => {
  const user = await c.env.DB.prepare("SELECT id, name, email FROM users WHERE id = ? AND active = 1")
    .bind(c.req.param("id"))
    .first<{ id: string; name: string; email: string }>();
  if (!user) fail(404, "That person isn't in the family list.");
  return invite(c, user, false);
});

/** Ends access right away. Their photos and comments stay. */
members.delete("/:id", requireAdmin, async (c) => {
  const id = c.req.param("id");
  if (id === c.get("user").id) fail(400, "You can't remove yourself.");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET active = 0 WHERE id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM login_tokens WHERE user_id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});
