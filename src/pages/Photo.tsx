import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Comment, Photo, Post } from "../../shared/types";
import { api, photoUrl, useLoad } from "../api";
import { useMe } from "../App";
import { PostHeading, altText } from "../PostCard";
import { ConfirmDialog, ErrorNote, Loading, Reactions, longDate, timeAgo, useAction } from "../ui";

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

  if (!post || index < 0) return loaded.error ? <ErrorNote message={loaded.error} retry={loaded.reload} /> : <Loading />;
  const photo = post.photos[index];
  const updatePhoto = (updated: Photo) => setPost((p) => p && { ...p, photos: p.photos.map((x) => (x.id === updated.id ? updated : x)) });

  return (
    <article className="photo-page">
      <div className="stage">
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
        <Reactions photo={photo} onChange={updatePhoto} />
        <Comments key={photo.id} photoId={photo.id} />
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

function Comments({ photoId }: { photoId: string }) {
  const { me } = useMe();
  const { data, error, reload } = useLoad<Comment[]>(`/photos/${photoId}/comments`);
  const [body, setBody] = useState("");
  const [deleting, setDeleting] = useState<Comment>();
  const sending = useAction();

  const send = (e: FormEvent) => {
    e.preventDefault();
    sending.run(async () => {
      await api("POST", `/photos/${photoId}/comments`, { body });
      setBody("");
      reload();
    });
  };

  return (
    <section className="comments">
      <h2>Comments</h2>
      <ErrorNote message={error} retry={reload} />
      <ul>
        {data?.map((c) => (
          <li key={c.id}>
            <strong>{c.author.name}</strong> <span className="muted">{timeAgo(c.createdAt)}</span>
            <p>{c.body}</p>
            {(c.author.id === me.id || me.role === "admin") && (
              <button type="button" className="quiet" onClick={() => setDeleting(c)}>
                Delete
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={send}>
        <label>
          Add a comment
          <textarea rows={2} required maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <ErrorNote message={sending.error} />
        <button disabled={sending.busy}>Post comment</button>
      </form>
      {deleting && (
        <ConfirmDialog
          title="Delete this comment?"
          body={deleting.body}
          action="Delete"
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            await api("DELETE", `/comments/${deleting.id}`);
            setDeleting(undefined);
            reload();
          }}
        />
      )}
    </section>
  );
}
