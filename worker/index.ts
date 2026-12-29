import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { albums } from "./albums";
import { auth, requireUser } from "./auth";
import type { App, Env } from "./env";
import { members } from "./members";
import { comments } from "./engagement";
import { notifications } from "./notifications";
import { deletePosts, photos, posts } from "./posts";
import { profiles } from "./profiles";
import { DAY, fail, readJson, text } from "./util";

const app = new Hono<App>().basePath("/api");

app.use(async (c, next) => {
  // Browsers send Origin on every write, so this blocks requests forged by other sites.
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.req.url).origin) {
    fail(403, "That request came from another site.");
  }
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
});

app.route("/auth", auth);

// Everything registered below needs a signed-in family member.
app.use(requireUser);
app.get("/me", (c) => c.json(c.get("user")));
app.patch("/me", async (c) => {
  const name = text((await readJson(c)).name, "Name", 60);
  await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, c.get("user").id).run();
  return c.json({ ...c.get("user"), name });
});
app.route("/members", members);
app.route("/posts", posts);
app.route("/photos", photos);
app.route("/profiles", profiles);
app.route("/comments", comments);
app.route("/albums", albums);
app.route("/notifications", notifications);

app.notFound((c) => c.json({ error: "Not found." }, 404));
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
  console.error(error);
  return c.json({ error: "Something went wrong on our end. Please try again." }, 500);
});

export async function cleanUp(env: Env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    env.DB.prepare("DELETE FROM login_tokens WHERE expires_at < ?").bind(now - DAY),
  ]);
  // Ten a day keeps this within the free plan's limit on queries per run.
  const { results } = await env.DB.prepare("SELECT id FROM posts WHERE published_at IS NULL AND created_at < ? LIMIT 10")
    .bind(now - DAY)
    .all<{ id: string }>();
  await deletePosts(env, results.map((r) => r.id));
}

export default {
  fetch: app.fetch,
  scheduled: (_event, env, ctx) => ctx.waitUntil(cleanUp(env)),
} satisfies ExportedHandler<Env>;
