import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Post, PostPage } from "../../shared/types";
import { api, messageOf } from "../api";
import { PostCard } from "../PostCard";
import { ErrorNote, Loading, useAction } from "../ui";
import { NotificationsPrompt } from "./Notifications";

/** `heading` adds a bar on top with a Refresh button. */
export function PostList({ album, author, heading, empty }: { album?: string; author?: string; heading?: string; empty: React.ReactNode }) {
  const [posts, setPosts] = useState<Post[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const refreshing = useAction();
  const loading = useRef(false);
  const latest = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  /** Loading from the top replaces the list, and drops the result of anything still loading. */
  const fetchPage = useCallback(
    async (from: string | null) => {
      if (from && loading.current) return;
      const request = ++latest.current;
      loading.current = true;
      try {
        const query = new URLSearchParams({ ...(album && { album }), ...(author && { author }), ...(from && { cursor: from }) });
        const page = await api<PostPage>("GET", `/posts?${query}`);
        if (request !== latest.current) return;
        setError(undefined);
        setPosts((old) => (from ? [...(old ?? []), ...page.posts] : page.posts));
        setCursor(page.nextCursor);
      } finally {
        if (request === latest.current) loading.current = false;
      }
    },
    [album, author],
  );
  const load = useCallback(
    (from: string | null) => {
      setError(undefined);
      return fetchPage(from).catch((e) => setError(messageOf(e)));
    },
    [fetchPage],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  useEffect(() => {
    if (!cursor || error) return;
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && load(cursor), { rootMargin: "800px" });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [cursor, error, load]);

  if (!posts) return error ? <ErrorNote message={error} retry={() => load(null)} /> : <Loading />;
  return (
    <>
      {heading && (
        <div className="page-head">
          <h1>{heading}</h1>
          <button type="button" className="plain" disabled={refreshing.busy} onClick={() => refreshing.run(() => fetchPage(null))}>
            {refreshing.busy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      )}
      <ErrorNote message={refreshing.error} />
      {posts.length === 0 && <div className="empty">{empty}</div>}
      <div className="feed">
        {posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onChange={(next) =>
              setPosts((old) =>
                next && !(album && next.album?.id !== album) ? old!.map((p) => (p.id === next.id ? next : p)) : old!.filter((p) => p.id !== post.id),
              )
            }
          />
        ))}
      </div>
      <ErrorNote message={error} retry={() => load(cursor)} />
      <div ref={end}>{cursor && !error && <Loading />}</div>
    </>
  );
}

export function FeedPage() {
  return (
    <>
      <NotificationsPrompt />
      <PostList
        heading="Latest posts"
        empty={
          <>
            <h2>Nothing here yet</h2>
            <p>Write something or share some photos. Everyone in the family will see it here.</p>
            <Link to="/share" className="button">
              Write the first post
            </Link>
          </>
        }
      />
    </>
  );
}
