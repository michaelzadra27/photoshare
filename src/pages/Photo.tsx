import { type TouchEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Photo, Post } from "../../shared/types";
import { api, photoUrl, useLoad } from "../api";
import { useMe } from "../App";
import { Comments } from "../Comments";
import { PostHeading, altText } from "../PostCard";
import { ConfirmDialog, ErrorNote, Loading, Reactions, longDate } from "../ui";

export function PhotoPage() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const { me } = useMe();
  // Kept across photos in the same post, so moving between them is instant.
  const [post, setPost] = useState<Post>();
  const [confirming, setConfirming] = useState(false);
  const loaded = useLoad<Post>(`/photos/${id}`);
  useEffect(() => {
    if (loaded.data) setPost(loaded.data);
  }, [loaded.data]);

  const index = post?.photos.findIndex((p) => p.id === id) ?? -1;
  const previous = post?.photos[index - 1];
  const next = index >= 0 ? post?.photos[index + 1] : undefined;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || (e.target as HTMLElement).closest("input, textarea, select")) return;
      const to = e.key === "ArrowLeft" ? previous : e.key === "ArrowRight" ? next : undefined;
      if (to) navigate(`/photo/${to.id}`, { replace: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next, navigate]);

  const touch = useRef<{ x: number; y: number }>(undefined);
  const startSwipe = (e: TouchEvent) => {
    const { clientX: x, clientY: y } = e.touches[0];
    // Leaves alone pinching, moving around a zoomed-in photo, and the phone's own swipe from the edge.
    const ours = e.touches.length === 1 && (window.visualViewport?.scale ?? 1) < 1.05 && x > 24 && x < window.innerWidth - 24;
    touch.current = ours ? { x, y } : undefined;
  };
  const endSwipe = (e: TouchEvent) => {
    if (!touch.current) return;
    const dx = e.changedTouches[0].clientX - touch.current.x;
    const dy = e.changedTouches[0].clientY - touch.current.y;
    touch.current = undefined;
    const to = dx < 0 ? next : previous;
    if (to && Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) navigate(`/photo/${to.id}`, { replace: true });
  };

  if (!post || index < 0) return loaded.error ? <ErrorNote message={loaded.error} retry={loaded.reload} /> : <Loading />;
  const photo = post.photos[index];
  const updatePhoto = (updated: Photo) => setPost((p) => p && { ...p, photos: p.photos.map((x) => (x.id === updated.id ? updated : x)) });

  return (
    <article className="photo-page">
      <div className="stage" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={() => (touch.current = undefined)}>
        <img key={photo.id} src={photoUrl(photo.id, "large")} width={photo.width} height={photo.height} alt={altText(post, photo)} />
      </div>
      <div className="details">
        {post.photos.length > 1 && (
          <nav className="stepper" aria-label="Photos in this post">
            <Step to={previous}>Previous</Step>
            <span>
              {index + 1} of {post.photos.length}
            </span>
            <Step to={next}>Next</Step>
          </nav>
        )}
        <PostHeading post={post} onChange={(p) => (p ? setPost(p) : navigate("/", { replace: true }))} />
        {post.caption && <p className="caption">{post.caption}</p>}
        {photo.takenAt && <p className="muted">Taken {longDate(photo.takenAt)}</p>}
        {photo.original && (
          <p>
            <a href={photoUrl(photo.id, "original")} download>
              Download full quality
            </a>
          </p>
        )}
        <Reactions path={`/photos/${photo.id}`} item={photo} onChange={updatePhoto} />
        <section className="box">
          <h2>Comments</h2>
          <Comments key={photo.id} path={`/photos/${photo.id}`} />
        </section>
        {post.photos.length > 1 && (post.author.id === me.id || me.role === "admin") && (
          <button type="button" className="quiet" onClick={() => setConfirming(true)}>
            Delete only this photo
          </button>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          title="Delete this photo?"
          body="This removes it for everyone, along with its comments. It can't be undone."
          action="Delete"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await api("DELETE", `/photos/${photo.id}`);
            setConfirming(false);
            navigate(`/photo/${(next ?? previous)!.id}`, { replace: true });
            setPost({ ...post, photos: post.photos.filter((p) => p.id !== photo.id) });
          }}
        />
      )}
    </article>
  );
}

function Step({ to, children }: { to?: Photo; children: string }) {
  return to ? (
    <Link to={`/photo/${to.id}`} replace>
      {children}
    </Link>
  ) : (
    <span className="muted" aria-hidden>
      {children}
    </span>
  );
}
