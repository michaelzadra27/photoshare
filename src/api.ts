import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** App.tsx listens for this to return to the sign-in screen. */
export const SIGNED_OUT = "hestia:signed-out";

export async function api<T = { ok: true }>(method: string, path: string, body?: unknown): Promise<T> {
  const isFile = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined && !isFile ? { "Content-Type": "application/json" } : undefined,
      body: isFile ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't connect. Check your internet and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT));
    throw new ApiError(res.status, data?.error ?? "Something went wrong. Please try again.");
  }
  return data as T;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

export const photoUrl = (id: string, variant: "original" | "large" | "thumb") => `/api/photos/${id}/${variant}`;

export const profileImageUrl = (userId: string, image: "avatar" | "background", version: number) =>
  `/api/profiles/${userId}/${image}?v=${version}`;

/** Loads a path, and again whenever it changes or `reload` is called. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>("GET", path).then(
      (data) => current && setState({ path, data }),
      (error) => current && setState((old) => ({ path, data: old.path === path ? old.data : undefined, error: messageOf(error) })),
    );
    return () => {
      current = false;
    };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const fresh = state.path === path ? state : undefined;
  return { data: fresh?.data, error: fresh?.error, reload };
}
