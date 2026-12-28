import { type Context, Hono } from "hono";
import {
  DEFAULT_THEME,
  DETAIL_FIELDS,
  FONTS,
  INTEREST_FIELDS,
  MAX_FILE_BYTES,
  PATTERNS,
  type Person,
  type Profile,
  type ProfileData,
  TOP_LIMIT,
  type Theme,
} from "../shared/types";
import { addComment, listComments } from "./engagement";
import type { App } from "./env";
import { fail, readJson, text } from "./util";

type Stored = Partial<ProfileData> & { top?: string[] };
type Image = "avatar" | "background";

const imageKey = (userId: string, image: Image) => `profiles/${userId}/${image}.jpg`;

const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;

function fields<K extends string>(value: unknown, labels: Record<K, string>) {
  const input = record(value);
  const result: Partial<Record<K, string>> = {};
  for (const key of Object.keys(labels) as K[]) {
    const entry = text(input[key], labels[key], 500, true);
    if (entry) result[key] = entry;
  }
  return result;
}

/** These values end up in CSS, so only known-safe ones are stored. */
function theme(value: unknown): Theme {
  const input = record(value);
  const color = (key: "background" | "box" | "bar") => {
    const v = input[key];
    return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fail(400, "Pick a valid color.");
  };
  const option = <T extends string>(v: unknown, options: readonly T[]) => options.find((o) => o === v) ?? fail(400, "That option isn't available.");
  return {
    background: color("background"),
    box: color("box"),
    bar: color("bar"),
    pattern: option(input.pattern, PATTERNS),
    font: option(input.font, FONTS),
    imageFit: option(input.imageFit, ["tile", "cover"]),
    sidebar: option(input.sidebar, ["left", "right"]),
  };
}

function webLink(value: unknown): string {
  const link = text(value, "Song link", 500, true);
  if (link && !(URL.canParse(link) && new URL(link).protocol === "https:")) fail(400, "The song link must start with https://");
  return link;
}

async function requireProfile(c: Context<App>) {
  const row = await c.env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(c.req.param("id") ?? "").first<{ id: string }>();
  return row?.id ?? fail(404, "That person isn't here.");
}

export const profiles = new Hono<App>();

profiles.put("/me", async (c) => {
  const body = await readJson(c);
  const me = c.get("user").id;
  if (!Array.isArray(body.top) || body.top.length > TOP_LIMIT || body.top.some((id) => typeof id !== "string")) {
    fail(400, `You can pick up to ${TOP_LIMIT} people.`);
  }
  const data: Stored = {
    headline: text(body.headline, "Headline", 120, true),
    mood: text(body.mood, "Mood", 60, true),
    song: text(body.song, "Song", 120, true),
    songUrl: webLink(body.songUrl),
    about: text(body.about, "About me", 5000, true),
    details: fields(body.details, DETAIL_FIELDS),
    interests: fields(body.interests, INTEREST_FIELDS),
    theme: theme(body.theme),
    top: [...new Set(body.top as string[])].filter((id) => id !== me),
  };
  await c.env.DB.prepare("INSERT INTO profiles (user_id, data) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data")
    .bind(me, JSON.stringify(data))
    .run();
  return c.json({ ok: true });
});

const saveImageVersion = (c: Context<App>, image: Image, version: number | null) =>
  (image === "avatar"
    ? c.env.DB.prepare("UPDATE users SET avatar_at = ?2 WHERE id = ?1")
    : c.env.DB.prepare("INSERT INTO profiles (user_id, background_at) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET background_at = ?2")
  )
    .bind(c.get("user").id, version)
    .run();

profiles.put("/me/:image{avatar|background}", async (c) => {
  const image = c.req.param("image") as Image;
  const length = Number(c.req.header("content-length"));
  if (!length || !c.req.raw.body) fail(411, "The picture was empty.");
  if (length > MAX_FILE_BYTES) fail(413, "That picture is too large.");
  await c.env.PHOTOS.put(imageKey(c.get("user").id, image), c.req.raw.body, { httpMetadata: { contentType: "image/jpeg" } });
  const version = Date.now();
  await saveImageVersion(c, image, version);
  return c.json({ version });
});

profiles.delete("/me/:image{avatar|background}", async (c) => {
  const image = c.req.param("image") as Image;
  await c.env.PHOTOS.delete(imageKey(c.get("user").id, image));
  await saveImageVersion(c, image, null);
  return c.json({ ok: true });
});

profiles.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT u.id, u.name, u.avatar_at, p.data, p.background_at FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?",
  )
    .bind(c.req.param("id"))
    .first<{ id: string; name: string; avatar_at: number | null; data: string | null; background_at: number | null }>();
  if (!row) fail(404, "That person isn't here.");
  const { top: topIds = [], ...data } = JSON.parse(row.data ?? "{}") as Stored;
  let top: Person[] = [];
  if (topIds.length) {
    const { results } = await c.env.DB.prepare(
      `SELECT id, name, avatar_at AS avatar FROM users WHERE active = 1 AND id IN (${topIds.map(() => "?").join(",")})`,
    )
      .bind(...topIds)
      .all<Person>();
    top = topIds.flatMap((id) => results.find((p) => p.id === id) ?? []);
  }
  return c.json({
    headline: "",
    mood: "",
    song: "",
    songUrl: "",
    about: "",
    details: {},
    interests: {},
    ...data,
    theme: { ...DEFAULT_THEME, ...data.theme },
    id: row.id,
    name: row.name,
    avatar: row.avatar_at,
    background: row.background_at,
    top,
  } satisfies Profile);
});

/** The URL carries a version, so the browser can keep each one for good. */
profiles.get("/:id/:image{avatar|background}", async (c) => {
  const object = await c.env.PHOTOS.get(imageKey(c.req.param("id"), c.req.param("image") as Image));
  if (!object) fail(404, "That picture is gone.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});

profiles.get("/:id/comments", async (c) => listComments(c, "profile", await requireProfile(c)));
profiles.post("/:id/comments", async (c) => addComment(c, "profile", await requireProfile(c)));
