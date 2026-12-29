import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { emailConfigured, sendSignInEmail } from "./email";
import type { App, Env, User } from "./env";
import { DAY, MINUTE, email, fail, randomCode, randomToken, readJson, sha256, text } from "./util";

const SESSION_LENGTH = 180 * DAY;
const SESSION_RENEW_BELOW = 150 * DAY;
const MAX_CODE_ATTEMPTS = 5;
const MAX_EMAILS_PER_HOUR = 5;

function setSessionCookie(c: Context<App>, token: string) {
  setCookie(c, "session", token, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    maxAge: SESSION_LENGTH / 1000,
  });
}

/** Creates a single-use sign-in link and code. Only their hashes are stored. */
export async function createSignIn(env: Env, origin: string, userId: string, kind: "email" | "invite") {
  const id = crypto.randomUUID();
  const token = randomToken();
  const code = randomCode();
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO login_tokens (id, user_id, kind, token_hash, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, userId, kind, await sha256(token), await sha256(id + code), now, now + (kind === "invite" ? 7 * DAY : 15 * MINUTE))
    .run();
  // The token sits in the fragment so it never reaches server logs or Referer headers.
  return { link: `${origin}/welcome#${token}`, code };
}

async function startSession(c: Context<App>, userId: string) {
  const token = randomToken();
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token),
      userId,
      now + SESSION_LENGTH,
    ),
    c.env.DB.prepare("UPDATE users SET joined_at = COALESCE(joined_at, ?) WHERE id = ?").bind(now, userId),
  ]);
  setSessionCookie(c, token);
}

export const requireUser = createMiddleware<App>(async (c, next) => {
  const token = getCookie(c, "session");
  if (!token) fail(401, "Please sign in.");
  const tokenHash = await sha256(token);
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
  )
    .bind(tokenHash, now)
    .first<User & { expires_at: number }>();
  if (!row) fail(401, "Please sign in.");
  if (row.expires_at - now < SESSION_RENEW_BELOW) {
    await c.env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(now + SESSION_LENGTH, tokenHash).run();
    setSessionCookie(c, token);
  }
  c.set("sessionHash", tokenHash);
  c.set("user", { id: row.id, email: row.email, name: row.name, role: row.role });
  await next();
});

export const requireAdmin = createMiddleware<App>(async (c, next) => {
  if (c.get("user").role !== "admin") fail(403, "Only a family admin can do that.");
  await next();
});

export const auth = new Hono<App>();

auth.post("/request", async (c) => {
  const address = email((await readJson(c)).email);
  if (!emailConfigured(c.env)) {
    fail(503, "This app can't send email yet. Ask whoever runs it for a sign-in link.");
  }
  const origin = new URL(c.req.url).origin;
  // Runs after the response, so neither its content nor its timing shows who is a member.
  c.executionCtx.waitUntil(
    (async () => {
      const user = await c.env.DB.prepare(
        `SELECT id, name, (SELECT COUNT(*) FROM login_tokens t WHERE t.user_id = users.id AND t.kind = 'email' AND t.created_at > ?) AS recent
         FROM users WHERE email = ? AND active = 1`,
      )
        .bind(Date.now() - 60 * MINUTE, address)
        .first<{ id: string; name: string; recent: number }>();
      if (!user) return;
      if (user.recent >= MAX_EMAILS_PER_HOUR) {
        console.warn("Sign-in email limit reached for user", user.id);
        return;
      }
      const signIn = await createSignIn(c.env, origin, user.id, "email");
      await sendSignInEmail(c.env, { to: address, name: user.name, ...signIn });
    })(),
  );
  return c.json({ ok: true });
});

auth.post("/link", async (c) => {
  const token = text((await readJson(c)).token, "Link", 200);
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
     AND user_id IN (SELECT id FROM users WHERE active = 1) RETURNING user_id`,
  )
    .bind(now, await sha256(token), now)
    .first<{ user_id: string }>();
  if (!row) fail(400, "This link has expired or was already used.");
  await startSession(c, row.user_id);
  return c.json({ ok: true });
});

auth.post("/code", async (c) => {
  const body = await readJson(c);
  const address = email(body.email);
  const code = text(body.code, "Code", 20).replace(/\D/g, "");
  const now = Date.now();
  // Only the newest code counts, and each try is recorded before it is checked.
  const row = await c.env.DB.prepare(
    `UPDATE login_tokens SET attempts = attempts + 1
     WHERE id = (SELECT t.id FROM login_tokens t JOIN users u ON u.id = t.user_id
                 WHERE u.email = ? AND u.active = 1 ORDER BY t.created_at DESC LIMIT 1)
       AND used_at IS NULL AND expires_at > ? AND attempts < ?
     RETURNING id, user_id, code_hash`,
  )
    .bind(address, now, MAX_CODE_ATTEMPTS)
    .first<{ id: string; user_id: string; code_hash: string }>();
  if (!row || row.code_hash !== (await sha256(row.id + code))) {
    fail(400, "That code didn't work. Check it, or send a new one.");
  }
  const used = await c.env.DB.prepare("UPDATE login_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
    .bind(now, row.id)
    .run();
  if (!used.meta.changes) fail(400, "That code was already used. Send a new one.");
  await startSession(c, row.user_id);
  return c.json({ ok: true });
});

/** For signing in on another device, or in the iPhone home screen app, which doesn't share Safari's sign-in. */
auth.post("/my-code", requireUser, async (c) => {
  const { code } = await createSignIn(c.env, new URL(c.req.url).origin, c.get("user").id, "email");
  return c.json({ code });
});

auth.post("/logout", async (c) => {
  const token = getCookie(c, "session");
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  deleteCookie(c, "session", { path: "/" });
  return c.json({ ok: true });
});
