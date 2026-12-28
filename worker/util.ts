import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export function fail(status: 400 | 401 | 403 | 404 | 409 | 411 | 413 | 429 | 502 | 503, message: string): never {
  throw new HTTPException(status, { message });
}

export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "That request wasn't valid.");
  return body as Record<string, unknown>;
}

export function text(value: unknown, label: string, max: number, optional = false): string {
  const result = typeof value === "string" ? value.trim() : "";
  if (!result && !optional) fail(400, `${label} can't be empty.`);
  if (result.length > max) fail(400, `${label} can't be longer than ${max} characters.`);
  return result;
}

export function email(value: unknown): string {
  const result = text(value, "Email", 254).toLowerCase();
  if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(result)) fail(400, "Enter a full email address.");
  return result;
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Eight uniformly random digits. */
export function randomCode(): string {
  const limit = 4_200_000_000; // largest multiple of 1e8 below 2^32
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return String(buffer[0] % 100_000_000).padStart(8, "0");
}
