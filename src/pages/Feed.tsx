import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Post, PostPage } from "../../shared/types";
import { api, messageOf } from "../api";
import { PostCard } from "../PostCard";
import { ErrorNote, Loading } from "../ui";
import { NotificationsPrompt } from "./Notifications";

export function PostList({ album, author, empty }: { album?: string; author?: string; empty: React.ReactNode }) {
  const [posts, setPosts] = useState<Post[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const loading = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (from: string | null) => {
      if (loading.current) return;
      loading.current = true;
      setError(undefined);
      try {
        const query = new URLSearchParams({ ...(album && { album }), ...(author && { author }), ...(from && { cursor: from }) });
        const page = await api<PostPage>("GET", `/posts?${query}`);
        setPosts((old) => (from ? [...(old ?? []), ...page.posts] : page.posts));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(messageOf(e));
      } finally {
        loading.current = false;
      }
    },
    [album, author],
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
      <h1 className="sr-only">Latest posts</h1>
      <NotificationsPrompt />
      <PostList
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
