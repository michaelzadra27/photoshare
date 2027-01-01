import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env as testEnv } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSignIn } from "../worker/auth";
import type { Env } from "../worker/env";
import worker, { cleanUp } from "../worker/index";
import { toBase64Url } from "../worker/webpush";

const env = testEnv as unknown as Env & { MIGRATIONS: Parameters<typeof applyD1Migrations>[1] };
const ORIGIN = "https://family.test";
const DAY = 86_400_000;

async function call(method: string, path: string, opts: { as?: string; body?: unknown; raw?: Uint8Array; origin?: string | null; env?: Env } = {}) {
  const headers = new Headers();
  if (opts.origin !== null) headers.set("origin", opts.origin ?? ORIGIN);
  if (opts.as) headers.set("cookie", opts.as);
  if (opts.raw) headers.set("content-length", String(opts.raw.length));
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}/api${path}`, { method, headers, body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)) }),
    opts.env ?? env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

const json = async (res: Response | Promise<Response>) => (await (await res).json()) as any;
const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0];
const tokenOf = (link: string) => link.split("#")[1];

async function addUser(name: string, role = "member") {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO users (id, email, name, role, created_at) VALUES (?, ?, ?, ?, 0)")
    .bind(id, `${name}@family.test`, name, role)
    .run();
  return id;
}

async function signIn(userId: string) {
  const { link } = await createSignIn(env, ORIGIN, userId, "invite");
  const res = await call("POST", "/auth/link", { body: { token: tokenOf(link) } });
  expect(res.status).toBe(200);
  return cookieOf(res);
}

const PIXELS = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

async function share(as: string, count = 1, extra = {}) {
  const photos = Array.from({ length: count }, () => ({ width: 40, height: 30, takenAt: null }));
  const draft = await json(call("POST", "/posts", { as, body: { caption: "Hi", albumId: null, photos, ...extra } }));
  for (const id of draft.photoIds) {
    for (const v of ["original", "large", "thumb"]) expect((await call("PUT", `/photos/${id}/${v}`, { as, raw: PIXELS })).status).toBe(200);
  }
  expect((await call("POST", `/posts/${draft.id}/publish`, { as })).status).toBe(200);
  return draft as { id: string; photoIds: string[] };
}

let admin: string, ann: string, bob: string, bobId: string;

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.MIGRATIONS);
  // Storage may persist between tests, so start each one empty.
  await env.DB.batch(
    ["comments", "reactions", "photos", "posts", "albums", "profiles", "sessions", "login_tokens", "users"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
  admin = await signIn(await addUser("admin", "admin"));
  ann = await signIn(await addUser("ann"));
  bobId = await addUser("bob");
  bob = await signIn(bobId);
});

test("strangers can't see or do anything", async () => {
  const { id, photoIds } = await share(ann);
  const album = await json(call("POST", "/albums", { as: ann, body: { title: "Beach" } }));
  for (const [method, path] of [
    ["GET", "/me"], ["GET", "/posts"], ["GET", "/albums"], ["GET", `/albums/${album.id}`], ["GET", "/members"], ["POST", "/members"],
    ["GET", `/photos/${photoIds[0]}`], ["GET", `/photos/${photoIds[0]}/large`], ["GET", `/photos/${photoIds[0]}/thumb`], ["GET", `/photos/${photoIds[0]}/original`],
    ["GET", `/photos/${photoIds[0]}/comments`], ["DELETE", `/posts/${id}`], ["POST", "/posts"],
    ["GET", "/notifications"], ["PUT", "/notifications/device"], ["POST", "/auth/my-code"],
  ]) {
    expect((await call(method, path)).status, `${method} ${path}`).toBe(401);
    expect((await call(method, path, { as: "session=made-up" })).status, `${method} ${path}`).toBe(401);
  }
});

test("writes from other sites are refused", async () => {
  for (const origin of ["https://evil.test", null]) {
    expect((await call("POST", "/albums", { as: ann, origin, body: { title: "x" } })).status).toBe(403);
  }
});

test("asking to sign in looks the same for members and strangers, and only emails members", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const stranger = await call("POST", "/auth/request", { body: { email: "stranger@else.test" } });
  expect(log).not.toHaveBeenCalled();
  const member = await call("POST", "/auth/request", { body: { email: " BOB@family.test " } });
  expect(log).toHaveBeenCalledOnce();
  expect([stranger.status, await stranger.text()]).toEqual([member.status, await member.text()]);

  const sent = log.mock.calls[0][0] as string;
  const code = sent.match(/: (\d{3} \d{3})\n/)![1];
  const res = await call("POST", "/auth/code", { body: { email: "bob@family.test", code } });
  expect(res.status).toBe(200);
  expect(res.headers.get("set-cookie")).toMatch(/HttpOnly.*Secure.*SameSite=Lax/);
  expect((await json(call("GET", "/me", { as: cookieOf(res) }))).name).toBe("bob");
  expect((await call("POST", "/auth/code", { body: { email: "bob@family.test", code } })).status).toBe(400);

  for (let i = 0; i < 10; i++) await call("POST", "/auth/request", { body: { email: "bob@family.test" } });
  expect(log).toHaveBeenCalledTimes(5); // the hourly limit
  log.mockRestore();
});

test("sign-in links work once and expire", async () => {
  const { link } = await createSignIn(env, ORIGIN, bobId, "email");
  const token = tokenOf(link);
  expect((await call("POST", "/auth/link", { body: { token } })).status).toBe(200);
  expect((await call("POST", "/auth/link", { body: { token } })).status).toBe(400);

  const late = await createSignIn(env, ORIGIN, bobId, "email");
  await env.DB.prepare("UPDATE login_tokens SET expires_at = ? WHERE used_at IS NULL").bind(Date.now() - 1).run();
  expect((await call("POST", "/auth/link", { body: { token: tokenOf(late.link) } })).status).toBe(400);
  expect((await call("POST", "/auth/code", { body: { email: "bob@family.test", code: late.code } })).status).toBe(400);
});

test("a code locks after five wrong tries", async () => {
  const { code } = await createSignIn(env, ORIGIN, bobId, "email");
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) expect((await call("POST", "/auth/code", { body: { email: "bob@family.test", code: wrong } })).status).toBe(400);
  expect((await call("POST", "/auth/code", { body: { email: "bob@family.test", code } })).status).toBe(400);
});

test("without an email service, sign-in requests say so and invites still give a link", async () => {
  const noEmail = { ...env, EMAIL_TO_CONSOLE: undefined, RESEND_API_KEY: undefined };
  expect((await call("POST", "/auth/request", { body: { email: "bob@family.test" }, env: noEmail })).status).toBe(503);
  const invited = await json(call("POST", "/members", { as: admin, body: { name: "Gran", email: "gran@family.test" }, env: noEmail }));
  expect(invited.emailed).toBe(false);
  expect((await call("POST", "/auth/link", { body: { token: tokenOf(invited.link) } })).status).toBe(200);
});

test("only admins invite, make links, remove people or see emails", async () => {
  expect((await call("POST", "/members", { as: ann, body: { name: "X", email: "x@x.test" } })).status).toBe(403);
  expect((await call("POST", `/members/${bobId}/link`, { as: ann })).status).toBe(403);
  expect((await call("DELETE", `/members/${bobId}`, { as: ann })).status).toBe(403);
  expect(JSON.stringify(await json(call("GET", "/members", { as: ann })))).not.toContain("@");
  expect(JSON.stringify(await json(call("GET", "/members", { as: admin })))).toContain("bob@family.test");
  expect((await call("POST", "/members", { as: admin, body: { name: "Bob", email: "bob@family.test" } })).status).toBe(409);
});

test("removing someone ends their access at once and keeps their photos; inviting again restores them", async () => {
  await share(bob);
  const { link } = await createSignIn(env, ORIGIN, bobId, "invite");
  expect((await call("DELETE", `/members/${bobId}`, { as: admin })).status).toBe(200);
  expect((await call("GET", "/me", { as: bob })).status).toBe(401);
  expect((await call("POST", "/auth/link", { body: { token: tokenOf(link) } })).status).toBe(400);
  expect((await call("POST", `/members/${bobId}/link`, { as: admin })).status).toBe(404);
  expect((await json(call("GET", "/posts", { as: ann }))).posts[0].author.name).toBe("bob");
  const again = await json(call("POST", "/members", { as: admin, body: { name: "Bob", email: "bob@family.test" } }));
  expect((await call("POST", "/auth/link", { body: { token: tokenOf(again.link) } })).status).toBe(200);
});

test("photos stay hidden until every file is uploaded", async () => {
  const draft = await json(call("POST", "/posts", { as: ann, body: { photos: [{ width: 4, height: 3 }] } }));
  const [photo] = draft.photoIds;
  expect((await call("PUT", `/photos/${photo}/large`, { as: bob, raw: PIXELS })).status).toBe(404);
  expect((await call("PUT", `/photos/${photo}/large`, { as: ann, raw: PIXELS })).status).toBe(200);
  expect((await call("POST", `/posts/${draft.id}/publish`, { as: ann })).status).toBe(409);
  expect((await call("GET", `/photos/${photo}/large`, { as: bob })).status).toBe(404);
  expect((await json(call("GET", "/posts", { as: bob }))).posts).toEqual([]);
  await call("PUT", `/photos/${photo}/thumb`, { as: ann, raw: PIXELS });
  expect((await call("POST", `/posts/${draft.id}/publish`, { as: ann })).status).toBe(409);
  await call("PUT", `/photos/${photo}/original`, { as: ann, raw: PIXELS });
  expect((await call("POST", `/posts/${draft.id}/publish`, { as: ann })).status).toBe(200);
  expect((await call("POST", `/posts/${draft.id}/publish`, { as: ann })).status).toBe(200);
  const file = await call("GET", `/photos/${photo}/large`, { as: bob });
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(PIXELS);
  expect(file.headers.get("content-type")).toBe("image/jpeg");
  expect(file.headers.get("cache-control")).toContain("private");
  // Published photos can't be swapped out.
  expect((await call("PUT", `/photos/${photo}/large`, { as: ann, raw: PIXELS })).status).toBe(404);
});

test("family members can download the original", async () => {
  const { photoIds: [photo] } = await share(ann);
  expect((await json(call("GET", `/photos/${photo}`, { as: bob }))).photos[0].original).toBe(true);
  const file = await call("GET", `/photos/${photo}/original`, { as: bob });
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(PIXELS);
  expect(file.headers.get("content-disposition")).toContain("attachment");
});

test("each person can share 100 photos in 24 hours, counting unfinished uploads", async () => {
  const start = (as: string, count: number) =>
    call("POST", "/posts", { as, body: { photos: Array.from({ length: count }, () => ({ width: 4, height: 3 })) } });
  expect((await start(ann, 31)).status).toBe(400);
  for (let i = 0; i < 3; i++) expect((await start(ann, 30)).status).toBe(200);
  const over = await start(ann, 11);
  expect(over.status).toBe(429);
  expect((await json(over)).error).toContain("You have 10 left");
  // Sent together, only one of these fits.
  const together = await Promise.all([start(ann, 10), start(ann, 10)]);
  expect(together.map((r) => r.status).sort()).toEqual([200, 429]);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM photos").first("n")).toBe(100);

  expect((await call("POST", "/posts", { as: ann, body: { caption: "Just words", photos: [] } })).status).toBe(200);
  expect((await start(bob, 15)).status).toBe(200);
  await env.DB.prepare("UPDATE posts SET created_at = created_at - ?").bind(DAY).run();
  expect((await start(ann, 30)).status).toBe(200);
});

test("reactions and comments", async () => {
  const { photoIds: [photo] } = await share(ann);
  const react = (as: string, emoji: unknown) => call("PUT", `/photos/${photo}/reaction`, { as, body: { emoji } });
  await react(ann, "❤️");
  await react(bob, "❤️");
  await react(bob, "😂");
  expect((await react(bob, "🍕")).status).toBe(400);
  let view = (await json(call("GET", `/photos/${photo}`, { as: bob }))).photos[0];
  expect(view).toMatchObject({ reactions: { "❤️": 1, "😂": 1 }, myReaction: "😂" });
  await react(bob, null);

  expect((await call("POST", `/photos/${photo}/comments`, { as: bob, body: { body: "   " } })).status).toBe(400);
  await call("POST", `/photos/${photo}/comments`, { as: bob, body: { body: "Lovely" } });
  view = (await json(call("GET", `/photos/${photo}`, { as: bob }))).photos[0];
  expect(view).toMatchObject({ reactions: { "❤️": 1 }, myReaction: null, commentCount: 1 });
  const [comment] = await json(call("GET", `/photos/${photo}/comments`, { as: ann }));
  expect(comment).toMatchObject({ body: "Lovely", author: { name: "bob" } });
  expect((await call("DELETE", `/comments/${comment.id}`, { as: ann })).status).toBe(404);
  expect((await call("DELETE", `/comments/${comment.id}`, { as: admin })).status).toBe(200);
});

test("posts carry their latest three comments, from any of their photos", async () => {
  const quiet = await share(ann);
  const { id, photoIds: [one, two] } = await share(ann, 2);
  const { id: textId } = await json(call("POST", "/posts", { as: ann, body: { caption: "Dinner at 6", photos: [] } }));
  const say = (path: string, body: string) => call("POST", `${path}/comments`, { as: bob, body: { body } });
  for (const [i, photo] of [one, two, one, two].entries()) await say(`/photos/${photo}`, `c${i}`);
  await say(`/posts/${textId}`, "On my way");
  // Comments made in the same millisecond have no set order, so space them out.
  for (let i = 0; i < 4; i++) await env.DB.prepare("UPDATE comments SET created_at = ? WHERE body = ?").bind(1000 + i, `c${i}`).run();

  const { posts } = await json(call("GET", "/posts", { as: ann }));
  const latest = (postId: string) => posts.find((p: any) => p.id === postId).latestComments;
  expect(latest(id).map((c: any) => [c.body, c.photoId])).toEqual([["c1", two], ["c2", one], ["c3", two]]);
  expect(latest(id)[0]).toMatchObject({ createdAt: 1001, author: { id: bobId, name: "bob", avatar: null } });
  expect(latest(textId)).toMatchObject([{ body: "On my way", photoId: null }]);
  expect(latest(quiet.id)).toEqual([]);
});

test("only the author or an admin can edit or delete, and deleting removes the files", async () => {
  const post = await share(ann, 2);
  const [first, second] = post.photoIds;
  expect((await call("PATCH", `/posts/${post.id}`, { as: bob, body: { caption: "x" } })).status).toBe(403);
  expect((await call("DELETE", `/posts/${post.id}`, { as: bob })).status).toBe(403);
  expect((await call("DELETE", `/photos/${first}`, { as: bob })).status).toBe(403);
  expect((await call("PATCH", `/posts/${post.id}`, { as: ann, body: { caption: "New" } })).status).toBe(200);
  expect((await call("DELETE", `/photos/${first}`, { as: ann })).status).toBe(200);
  for (const v of ["original", "large", "thumb"]) expect(await env.PHOTOS.head(`photos/${first}/${v}.jpg`)).toBeNull();
  const { posts } = await json(call("GET", "/posts", { as: bob }));
  expect(posts[0].caption).toBe("New");
  expect(posts[0].photos.map((p: any) => p.id)).toEqual([second]);
  expect((await call("DELETE", `/photos/${second}`, { as: admin })).status).toBe(200);
  expect((await json(call("GET", "/posts", { as: bob }))).posts).toEqual([]);
});

test("albums collect photos from anyone; deleting one keeps the photos", async () => {
  const { id } = await json(call("POST", "/albums", { as: ann, body: { title: "Beach" } }));
  await share(ann, 2, { albumId: id });
  const latest = await share(bob, 1, { albumId: id });
  await share(bob);
  expect((await json(call("GET", "/albums", { as: bob })))[0]).toMatchObject({ title: "Beach", photoCount: 3, coverPhotoId: latest.photoIds[0] });
  expect((await json(call("GET", `/posts?album=${id}`, { as: bob }))).posts).toHaveLength(2);
  expect((await call("DELETE", `/albums/${id}`, { as: bob })).status).toBe(403);
  expect((await call("DELETE", `/albums/${id}`, { as: ann })).status).toBe(200);
  const { posts } = await json(call("GET", "/posts", { as: bob }));
  expect(posts).toHaveLength(3);
  expect(posts.every((p: any) => p.album === null)).toBe(true);
});

test("the feed pages through everything once, newest first", async () => {
  for (let i = 0; i < 15; i++) await share(ann);
  await env.DB.prepare("UPDATE posts SET published_at = 1000").run(); // identical times must not lose posts
  const first = await json(call("GET", "/posts", { as: bob }));
  const second = await json(call("GET", `/posts?cursor=${first.nextCursor}`, { as: bob }));
  expect([first.posts.length, second.posts.length, second.nextCursor]).toEqual([12, 3, null]);
  expect(new Set([...first.posts, ...second.posts].map((p: any) => p.id)).size).toBe(15);
});

test("cleanup removes abandoned uploads but not real posts", async () => {
  await share(ann);
  const draft = await json(call("POST", "/posts", { as: ann, body: { photos: [{ width: 4, height: 3 }] } }));
  const key = `photos/${draft.photoIds[0]}/large.jpg`;
  await call("PUT", `/photos/${draft.photoIds[0]}/large`, { as: ann, raw: PIXELS });
  await cleanUp(env);
  expect(await env.PHOTOS.head(key)).not.toBeNull(); // still in progress
  await cleanUp(env, Date.now() + 2 * DAY);
  expect(await env.PHOTOS.head(key)).toBeNull();
  expect((await json(call("GET", "/posts", { as: ann }))).posts).toHaveLength(1);
});

test("text posts appear at once, take reactions and comments, and can't be empty", async () => {
  expect((await call("POST", "/posts", { as: ann, body: { caption: "  ", photos: [] } })).status).toBe(400);
  const { id } = await json(call("POST", "/posts", { as: ann, body: { caption: "Dinner at 6", photos: [] } }));
  await call("PUT", `/posts/${id}/reaction`, { as: bob, body: { emoji: "👏" } });
  await call("POST", `/posts/${id}/comments`, { as: bob, body: { body: "On my way" } });
  const [post] = (await json(call("GET", "/posts", { as: bob }))).posts;
  expect(post).toMatchObject({ id, caption: "Dinner at 6", photos: [], reactions: { "👏": 1 }, myReaction: "👏", commentCount: 1 });
  expect((await call("PATCH", `/posts/${id}`, { as: ann, body: { caption: "" } })).status).toBe(400);
  const withPhoto = await share(ann);
  expect((await call("POST", `/posts/${withPhoto.id}/comments`, { as: bob, body: { body: "x" } })).status).toBe(404);
  expect((await call("DELETE", `/posts/${id}`, { as: ann })).status).toBe(200);
});

const PROFILE = {
  headline: "Hi", mood: "sleepy", song: "Dreams", songUrl: "https://example.com/dreams", about: "Me",
  details: { hometown: "Rome", bogus: "x" }, interests: { music: "Jazz" }, top: [] as string[],
  theme: { background: "#112233", box: "#ffffff", bar: "#000000", pattern: "dots", font: "Georgia", imageFit: "tile", sidebar: "right" },
};

test("profiles save, filter unknown fields, and keep Top 8 order without removed people", async () => {
  const annId = (await json(call("GET", "/me", { as: ann }))).id;
  const adminId = (await json(call("GET", "/me", { as: admin }))).id;
  expect((await json(call("GET", `/profiles/${annId}`, { as: bob }))).theme.font).toBe("Arial"); // defaults
  expect((await call("PUT", "/profiles/me", { as: ann, body: { ...PROFILE, top: [bobId, annId, adminId] } })).status).toBe(200);
  let view = await json(call("GET", `/profiles/${annId}`, { as: bob }));
  expect(view).toMatchObject({ name: "ann", mood: "sleepy", details: { hometown: "Rome" }, theme: PROFILE.theme });
  expect(view.details.bogus).toBeUndefined();
  expect(view.email).toBeUndefined();
  expect(view.top.map((p: any) => p.id)).toEqual([bobId, adminId]);
  await call("DELETE", `/members/${bobId}`, { as: admin });
  view = await json(call("GET", `/profiles/${annId}`, { as: ann }));
  expect(view.top.map((p: any) => p.id)).toEqual([adminId]);
  expect((await call("GET", `/profiles/${annId}`)).status).toBe(401);
});

test("profiles refuse unsafe links and styles", async () => {
  const save = (extra: object) => call("PUT", "/profiles/me", { as: ann, body: { ...PROFILE, ...extra } });
  expect((await save({ songUrl: "javascript:alert(1)" })).status).toBe(400);
  for (const bad of [{ background: "red;}" }, { bar: "url(https://evil.test)" }, { font: "Evil" }, { pattern: "x" }]) {
    expect((await save({ theme: { ...PROFILE.theme, ...bad } })).status).toBe(400);
  }
});

test("profile pictures are private and survive saving the profile", async () => {
  const annId = (await json(call("GET", "/me", { as: ann }))).id;
  for (const image of ["avatar", "background"]) expect((await call("PUT", `/profiles/me/${image}`, { as: ann, raw: PIXELS })).status).toBe(200);
  await call("PUT", "/profiles/me", { as: ann, body: PROFILE });
  const view = await json(call("GET", `/profiles/${annId}`, { as: bob }));
  expect(view.avatar).toBeGreaterThan(0);
  expect(view.background).toBeGreaterThan(0);
  expect((await call("GET", `/profiles/${annId}/avatar`)).status).toBe(401);
  expect(new Uint8Array(await (await call("GET", `/profiles/${annId}/avatar`, { as: bob })).arrayBuffer())).toEqual(PIXELS);
  await call("DELETE", "/profiles/me/avatar", { as: ann });
  expect((await call("GET", `/profiles/${annId}/avatar`, { as: bob })).status).toBe(404);
});

test("profile comments can be deleted by the writer or the profile's owner, but not others", async () => {
  const annId = (await json(call("GET", "/me", { as: ann }))).id;
  const carol = await signIn(await addUser("carol"));
  const leave = async () => {
    await call("POST", `/profiles/${annId}/comments`, { as: bob, body: { body: "Nice page" } });
    return (await json(call("GET", `/profiles/${annId}/comments`, { as: carol })))[0].id;
  };
  const first = await leave();
  expect((await call("DELETE", `/comments/${first}`, { as: carol })).status).toBe(404);
  expect((await call("DELETE", `/comments/${first}`, { as: ann })).status).toBe(200);
  expect((await call("DELETE", `/comments/${await leave()}`, { as: bob })).status).toBe(200);
});

test("anyone signed in can get a code for their own next device", async () => {
  const { code } = await json(call("POST", "/auth/my-code", { as: bob }));
  const res = await call("POST", "/auth/code", { body: { email: "bob@family.test", code } });
  expect((await json(call("GET", "/me", { as: cookieOf(res) }))).name).toBe("bob");
  expect((await call("POST", "/auth/code", { body: { email: "bob@family.test", code } })).status).toBe(400);
});

afterEach(() => vi.restoreAllMocks());

/** Stands in for the push services, and reads messages the way a phone would. */
function fakePushService(status = 201) {
  const received: { device: string; title: string; body: string; path: string }[] = [];
  const devices = new Map<string, { keys: CryptoKeyPair; publicKey: Uint8Array; auth: Uint8Array }>();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { keys, publicKey, auth } = devices.get(String(url))!;
    const sealed = init!.body as Uint8Array;
    const theirPublic = sealed.slice(21, 86);
    const theirs = await crypto.subtle.importKey("raw", theirPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const hkdf = async (salt: Uint8Array, secret: ArrayBuffer | Uint8Array, info: (string | Uint8Array)[], length: number) => {
      const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
      const bytes = new Uint8Array(await new Blob(info).arrayBuffer());
      return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: bytes }, key, length * 8));
    };
    const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs } as any, keys.privateKey, 256);
    const secret = await hkdf(auth, shared, ["WebPush: info\0", publicKey, theirPublic], 32);
    const key = await hkdf(sealed.slice(0, 16), secret, ["Content-Encoding: aes128gcm\0"], 16);
    const iv = await hkdf(sealed.slice(0, 16), secret, ["Content-Encoding: nonce\0"], 12);
    const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aes, sealed.slice(86)));
    received.push({ device: String(url).split("/").at(-1)!, ...JSON.parse(new TextDecoder().decode(plain.slice(0, -1))) });
    return new Response(null, { status });
  });
  const add = async (as: string, name: string, extra = {}) => {
    const keys = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const endpoint = `https://web.push.apple.com/${name}`;
    devices.set(endpoint, { keys, publicKey, auth });
    const body = { endpoint, keys: { p256dh: toBase64Url(publicKey), auth: toBase64Url(auth) }, ...extra };
    expect((await call("PUT", "/notifications/device", { as, body })).status).toBe(200);
    return body;
  };
  return { add, take: () => received.splice(0).sort((a, b) => a.device.localeCompare(b.device)) };
}

test("a new post notifies everyone else once, and comments notify only the owner", async () => {
  const push = fakePushService();
  await push.add(ann, "ann-phone", { isNew: true });
  expect(push.take()).toMatchObject([{ device: "ann-phone", title: "Notifications are on" }]);
  await push.add(bob, "bob-phone");
  await push.add(bob, "bob-laptop");
  await push.add(admin, "admin-phone");
  expect(push.take()).toEqual([]);

  const post = await share(ann, 3);
  const message = { title: "ann shared 3 photos", body: "Hi", path: `/post/${post.id}` };
  expect(push.take()).toEqual(["admin-phone", "bob-laptop", "bob-phone"].map((device) => ({ device, ...message })));
  await call("POST", `/posts/${post.id}/publish`, { as: ann }); // a retry
  expect(push.take()).toEqual([]);

  const photo = post.photoIds[0];
  await call("PUT", `/photos/${photo}/reaction`, { as: bob, body: { emoji: "👏" } });
  await call("POST", `/photos/${photo}/comments`, { as: ann, body: { body: "My own" } });
  expect(push.take()).toEqual([]);
  await call("POST", `/photos/${photo}/comments`, { as: bob, body: { body: "Lovely" } });
  expect(push.take()).toEqual([{ device: "ann-phone", title: "bob commented on your photo", body: "Lovely", path: `/photo/${photo}` }]);
  await call("POST", `/profiles/${bobId}/comments`, { as: ann, body: { body: "Nice" } });
  expect(push.take()).toMatchObject([{ device: "bob-laptop", path: `/profile/${bobId}` }, { device: "bob-phone" }]);

  const { id } = await json(call("POST", "/posts", { as: bob, body: { caption: "👋".repeat(1500), photos: [] } }));
  const [toAdmin] = push.take();
  expect(toAdmin).toMatchObject({ title: "bob posted", body: "👋".repeat(200), path: `/post/${id}` });
});

test("notifications respect each person's choices and stop when they sign out or are removed", async () => {
  const push = fakePushService();
  await push.add(ann, "ann-phone");
  await push.add(bob, "bob-phone");
  const say = (as: string) => call("POST", "/posts", { as, body: { caption: "Hello", photos: [] } });
  expect(await json(call("GET", "/notifications", { as: bob }))).toMatchObject({ posts: true, comments: true });
  expect((await call("PUT", "/notifications", { as: bob, body: { posts: false, comments: true } })).status).toBe(200);
  await say(admin);
  expect(push.take().map((m) => m.device)).toEqual(["ann-phone"]);
  await call("POST", `/profiles/${bobId}/comments`, { as: ann, body: { body: "Hi" } });
  expect(push.take().map((m) => m.device)).toEqual(["bob-phone"]);

  await call("POST", "/auth/logout", { as: ann });
  await call("PUT", "/notifications", { as: bob, body: { posts: true, comments: true } });
  await say(admin);
  expect(push.take().map((m) => m.device)).toEqual(["bob-phone"]);
  await call("DELETE", `/members/${bobId}`, { as: admin });
  await say(admin);
  expect(push.take()).toEqual([]);
});

test("devices that are gone are forgotten, and a failing push service doesn't stop a post", async () => {
  const push = fakePushService(410);
  await push.add(bob, "old-phone");
  expect((await call("POST", "/posts", { as: ann, body: { caption: "One", photos: [] } })).status).toBe(200);
  expect(push.take()).toHaveLength(1);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").first("n")).toBe(1); // too new to be sure
  await env.DB.prepare("UPDATE push_subscriptions SET created_at = 0").run();
  await call("POST", "/posts", { as: ann, body: { caption: "Again", photos: [] } });
  expect(push.take()).toHaveLength(1);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").first("n")).toBe(0);

  await push.add(bob, "new-phone");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  expect((await call("POST", "/posts", { as: ann, body: { caption: "Two", photos: [] } })).status).toBe(200);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").first("n")).toBe(1);
});

test("only real push services can be registered, and only the owner can remove a device", async () => {
  const push = fakePushService();
  const good = await push.add(bob, "bob-phone");
  for (const endpoint of ["https://evil.test/x", "http://web.push.apple.com/x", "https://web.push.apple.com.evil.test/x", "https://fcm.googleapis.com:8443/x", "nonsense"]) {
    expect((await call("PUT", "/notifications/device", { as: ann, body: { ...good, endpoint } })).status, endpoint).toBe(400);
  }
  const count = () => env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").first("n");
  await call("DELETE", "/notifications/device", { as: ann, body: { endpoint: good.endpoint } });
  expect(await count()).toBe(1);
  await call("DELETE", "/notifications/device", { as: bob, body: { endpoint: good.endpoint } });
  expect(await count()).toBe(0);
});
