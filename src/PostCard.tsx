import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import type { Album, Photo, Post } from "../shared/types";
import { api, photoUrl, useLoad } from "./api";
import { useMe } from "./App";
import { Carousel } from "./Carousel";
import { Avatar, ConfirmDialog, Dialog, ErrorNote, PersonLink, Reactions, plural, timeAgo, useAction } from "./ui";

export const altText = (post: Post, photo: Photo) => {
  const position = post.photos.length > 1 ? ` (${post.photos.indexOf(photo) + 1} of ${post.photos.length})` : "";
  return `${post.caption || "Photo"} from ${post.author.name}${position}`;
};

/** `onChange(null)` means the post was deleted. */
export function PostCard(props: { post: Post; onChange: (post: Post | null) => void; linkToComments?: boolean }) {
  const { post, onChange, linkToComments = true } = props;
  const [index, setIndex] = useState(0);
  const { photos } = post;
  // Reactions and comments belong to each photo, so these follow the one on screen.
  const photo = photos[Math.min(index, photos.length - 1)] as Photo | undefined;
  return (
    <article className="post">
      <PostHeading post={post} onChange={onChange} />
      {photo &&
        (photos.length === 1 ? (
          <Link to={`/photo/${photo.id}`} className="single">
            <img src={photoUrl(photo.id, "large")} width={photo.width} height={photo.height} alt={altText(post, photo)} loading="lazy" />
          </Link>
        ) : (
          <Carousel post={post} index={index} onIndex={setIndex} />
        ))}
      {post.caption && <p className="caption">{post.caption}</p>}
      <div className="post-foot">
        {photo ? (
          <>
            <Reactions
              key={photo.id}
              path={`/photos/${photo.id}`}
              item={photo}
              onChange={(next) => onChange({ ...post, photos: photos.map((p) => (p.id === next.id ? next : p)) })}
            />
            <Link to={`/photo/${photo.id}`}>{commentLabel(photo.commentCount, photos.length > 1)}</Link>
          </>
        ) : (
          <>
            <Reactions path={`/posts/${post.id}`} item={post} onChange={onChange} />
            {linkToComments && <Link to={`/post/${post.id}`}>{commentLabel(post.commentCount)}</Link>}
          </>
        )}
      </div>
      {linkToComments && <LatestComments post={post} />}
    </article>
  );
}

const commentLabel = (count: number, onePhoto = false) =>
  (count ? plural(count, "comment") : onePhoto ? "Comment" : "Add a comment") + (onePhoto ? " on this photo" : "");

function LatestComments({ post }: { post: Post }) {
  if (!post.latestComments.length) return null;
  return (
    <ul className="latest" aria-label="Latest comments">
      {post.latestComments.map((c) => {
        const number = post.photos.length > 1 ? post.photos.findIndex((p) => p.id === c.photoId) + 1 : 0;
        return (
          <li key={c.id}>
            <PersonLink person={c.author} />{" "}
            <Link to={c.photoId ? `/photo/${c.photoId}` : `/post/${post.id}`} className="words">
              {number > 0 && <span className="muted">on photo {number}: </span>}
              {c.body}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function PostHeading({ post, onChange }: { post: Post; onChange: (post: Post | null) => void }) {
  const { me } = useMe();
  const [dialog, setDialog] = useState<"edit" | "delete">();
  const close = () => setDialog(undefined);
  return (
    <header>
      <Avatar person={post.author} />
      <div className="byline">
        <PersonLink person={post.author} />
        <span className="muted">
          {timeAgo(post.publishedAt)}
          {post.album && (
            <>
              {" in "}
              <Link to={`/albums/${post.album.id}`}>{post.album.title}</Link>
            </>
          )}
        </span>
      </div>
      {(post.author.id === me.id || me.role === "admin") && (
        <div className="post-actions">
          <button type="button" className="quiet" onClick={() => setDialog("edit")}>
            Edit
          </button>
          <button type="button" className="quiet" onClick={() => setDialog("delete")}>
            Delete
          </button>
        </div>
      )}
      {dialog === "edit" && <EditPost post={post} onClose={close} onSaved={onChange} />}
      {dialog === "delete" && (
        <ConfirmDialog
          title={post.photos.length === 0 ? "Delete this post?" : post.photos.length === 1 ? "Delete this photo?" : `Delete all ${post.photos.length} photos?`}
          body="This removes it for everyone, along with its comments. It can't be undone."
          action="Delete"
          onClose={close}
          onConfirm={async () => {
            await api("DELETE", `/posts/${post.id}`);
            onChange(null);
          }}
        />
      )}
    </header>
  );
}

function EditPost({ post, onClose, onSaved }: { post: Post; onClose: () => void; onSaved: (post: Post) => void }) {
  const albums = useLoad<Album[]>("/albums");
  const [caption, setCaption] = useState(post.caption);
  const [albumId, setAlbumId] = useState(post.album?.id ?? "");
  const { busy, error, run } = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("PATCH", `/posts/${post.id}`, { caption, albumId: albumId || null });
      const album = albums.data!.find((a) => a.id === albumId);
      onClose();
      onSaved({ ...post, caption: caption.trim(), album: album ? { id: album.id, title: album.title } : null });
    });
  };
  return (
    <Dialog title="Edit post" onClose={onClose}>
      <form onSubmit={save}>
        <label>
          {post.photos.length ? "Caption" : "Text"}
          <textarea rows={4} maxLength={5000} required={!post.photos.length} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </label>
        {post.photos.length > 0 && <label>
          Album
          <select value={albumId} disabled={!albums.data} onChange={(e) => setAlbumId(e.target.value)}>
            <option value="">No album</option>
            {albums.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </label>}
        <ErrorNote message={error ?? albums.error} />
        <div className="buttons">
          <button disabled={busy || !albums.data}>Save</button>
          <button type="button" className="quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
