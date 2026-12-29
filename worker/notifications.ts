import { type Context, Hono } from "hono";
import type { NotificationSettings } from "../shared/types";
import type { App, Env } from "./env";
import { MINUTE, fail, readJson, text } from "./util";
import { type VapidKeys, createVapidKeys, encrypt, fromBase64Url, importVapidKey, vapidHeader } from "./webpush";

/** Cloudflare's free plan allows 50 outgoing requests each time the Worker runs. */
const MAX_DEVICES = 40;
/** Chrome and Android, Safari, Firefox, Edge. A fixed list, so nobody can make the Worker call other addresses. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

type Message = { title: string; body: string; path: string };
type Device = { endpoint: string; p256dh: string; auth: string };

async function vapidKeys(env: Env): Promise<VapidKeys> {
  const read = () =>
    env.DB.prepare("SELECT public_key, private_jwk FROM push_keys").first<{ public_key: string; private_jwk: string }>();
  let row = await read();
  if (!row) {
    const made = await createVapidKeys();
    // If two requests get here together, the first one's keys are kept.
    await env.DB.prepare("INSERT OR IGNORE INTO push_keys (id, public_key, private_jwk) VALUES (1, ?, ?)")
      .bind(made.publicKey, made.privateJwk)
      .run();
    row = (await read())!;
  }
  return { publicKey: row.public_key, privateKey: await importVapidKey(row.private_jwk) };
}

async function send(env: Env, origin: string, devices: Device[], message: Message) {
  if (!devices.length) return;
  const keys = await vapidKeys(env);
  const contact = origin.startsWith("https:") ? origin : "mailto:dev@example.com";
  const headers = new Map<string, Promise<string>>();
  const authorization = (audience: string) => {
    if (!headers.has(audience)) headers.set(audience, vapidHeader(keys, audience, contact));
    return headers.get(audience)!;
  };
  const payload = JSON.stringify({ ...message, body: [...message.body].slice(0, 200).join("") });
  const gone: string[] = [];
  await Promise.all(
    devices.map(async (device) => {
      const host = new URL(device.endpoint).host;
      try {
        const res = await fetch(device.endpoint, {
          method: "POST",
          headers: {
            Authorization: await authorization(new URL(device.endpoint).origin),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(24 * 60 * 60), // how long to keep trying a phone that's off
          },
          body: await encrypt(payload, device.p256dh, device.auth),
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 404 || res.status === 410) gone.push(device.endpoint);
        else if (!res.ok) console.warn("Push refused", host, res.status, (await res.text()).slice(0, 200));
      } catch (error) {
        console.warn("Push failed", host, error);
      }
    }),
  );
  if (gone.length) {
    // Google can wrongly report a brand-new device as gone, so recent ones get another chance.
    await env.DB.prepare(`DELETE FROM push_subscriptions WHERE created_at < ? AND endpoint IN (${gone.map(() => "?").join(",")})`)
      .bind(Date.now() - 60 * MINUTE, ...gone)
      .run();
  }
}

/** Sends after the response, so posting never waits on it or fails because of it. The person acting is never notified. */
export function notify(c: Context<App>, kind: "posts" | "comments", to: string | "everyone", message: Message) {
  const { env } = c;
  const from = c.get("user").id;
  if (to === from) return;
  const deliver = async () => {
    const { results } = await env.DB.prepare(
      `SELECT d.endpoint, d.p256dh, d.auth FROM push_subscriptions d
       JOIN users u ON u.id = d.user_id JOIN sessions s ON s.token_hash = d.session_hash
       WHERE u.active = 1 AND u.notify_${kind} = 1 AND u.id <> ?1 AND (?2 = 'everyone' OR u.id = ?2) AND s.expires_at > ?3
       ORDER BY d.created_at DESC LIMIT ${MAX_DEVICES}`,
    )
      .bind(from, to, Date.now())
      .all<Device>();
    await send(env, new URL(c.req.url).origin, results, message);
  };
  c.executionCtx.waitUntil(deliver().catch((error) => console.error("Notifications failed", error)));
}

function deviceFrom(body: Record<string, unknown>): Device {
  const endpoint = text(body.endpoint, "Device", 2000);
  const keys = (body.keys ?? {}) as Record<string, unknown>;
  const p256dh = text(keys.p256dh, "Device", 200);
  const auth = text(keys.auth, "Device", 100);
  try {
    const url = new URL(endpoint);
    const known = url.protocol === "https:" && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
    if (known && fromBase64Url(p256dh).length === 65 && fromBase64Url(auth).length === 16) return { endpoint, p256dh, auth };
  } catch {
    // not a valid address or key
  }
  return fail(400, "This browser's notifications aren't supported.");
}

export const notifications = new Hono<App>();

notifications.get("/", async (c) => {
  const row = await c.env.DB.prepare("SELECT notify_posts, notify_comments FROM users WHERE id = ?")
    .bind(c.get("user").id)
    .first<{ notify_posts: number; notify_comments: number }>();
  return c.json({
    publicKey: (await vapidKeys(c.env)).publicKey,
    posts: row!.notify_posts === 1,
    comments: row!.notify_comments === 1,
  } satisfies NotificationSettings);
});

notifications.put("/", async (c) => {
  const { posts, comments } = await readJson(c);
  if (typeof posts !== "boolean" || typeof comments !== "boolean") fail(400, "That request wasn't valid.");
  await c.env.DB.prepare("UPDATE users SET notify_posts = ?, notify_comments = ? WHERE id = ?")
    .bind(posts ? 1 : 0, comments ? 1 : 0, c.get("user").id)
    .run();
  return c.json({ ok: true });
});

/** `isNew` is set when someone turns notifications on, and sends one right away so they can see it works. */
notifications.put("/device", async (c) => {
  const body = await readJson(c);
  const device = deviceFrom(body);
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, session_hash, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, session_hash = excluded.session_hash,
       p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at`,
  )
    .bind(device.endpoint, c.get("user").id, c.get("sessionHash"), device.p256dh, device.auth, Date.now())
    .run();
  if (body.isNew === true) {
    const hello = { title: "Notifications are on", body: "You'll hear from Hestia here.", path: "/notifications" };
    c.executionCtx.waitUntil(send(c.env, new URL(c.req.url).origin, [device], hello));
  }
  return c.json({ ok: true });
});

notifications.delete("/device", async (c) => {
  const endpoint = text((await readJson(c)).endpoint, "Device", 2000);
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, c.get("user").id).run();
  return c.json({ ok: true });
});
