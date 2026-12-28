import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import type { Album, Photo, Post } from "../shared/types";
import { api, photoUrl, useLoad } from "./api";
import { useMe } from "./App";
import { Avatar, ConfirmDialog, Dialog, ErrorNote, PersonLink, Reactions, plural, timeAgo, useAction } from "./ui";

const GRID_LIMIT = 6;

export const altText = (post: Post, photo: Photo) => {
  const position = post.photos.length > 1 ? ` (${post.photos.indexOf(photo) + 1} of ${post.photos.length})` : "";
  return `${post.caption || "Photo"} from ${post.author.name}${position}`;
};

/** `onChange(null)` means the post was deleted. */
export function PostCard(props: { post: Post; onChange: (post: Post | null) => void; linkToComments?: boolean }) {
  const { post, onChange, linkToComments = true } = props;
  const [single] = post.photos;
  const shown = post.photos.slice(0, GRID_LIMIT);
  const more = post.photos.length - shown.length;
  return (
    <article className="post">
      <PostHeading post={post} onChange={onChange} />
      {post.photos.length === 0 ? null : post.photos.length === 1 ? (
        <Link to={`/photo/${single.id}`} className="single">
          <img src={photoUrl(single.id, "large")} width={single.width} height={single.height} alt={altText(post, single)} loading="lazy" />
        </Link>
      ) : (
        <div className={`grid count-${shown.length}`}>
          {shown.map((photo, i) => (
            <Link key={photo.id} to={`/photo/${photo.id}`}>
              <img src={photoUrl(photo.id, "thumb")} alt={altText(post, photo)} loading="lazy" />
              {more > 0 && i === shown.length - 1 && <span className="more">+{more}</span>}
            </Link>
          ))}
        </div>
      )}
      {post.caption && <p className="caption">{post.caption}</p>}
      {post.photos.length === 0 ? (
        <div className="post-foot">
          <Reactions path={`/posts/${post.id}`} item={post} onChange={onChange} />
          {linkToComments && <Link to={`/post/${post.id}`}>{commentLabel(post.commentCount)}</Link>}
        </div>
      ) : post.photos.length === 1 ? (
        <div className="post-foot">
          <Reactions path={`/photos/${single.id}`} item={single} onChange={(photo) => onChange({ ...post, photos: [photo] })} />
          <Link to={`/photo/${single.id}`}>{commentLabel(single.commentCount)}</Link>
        </div>
      ) : (
        <GroupSummary post={post} />
      )}
    </article>
  );
}

const commentLabel = (count: number) => (count ? plural(count, "comment") : "Add a comment");

function GroupSummary({ post }: { post: Post }) {
  const comments = post.photos.reduce((n, p) => n + p.commentCount, 0);
  const reactions = post.photos.reduce((n, p) => n + Object.values(p.reactions).reduce((a, b) => a + b, 0), 0);
  return (
    <p className="post-foot muted">
      {[plural(post.photos.length, "photo"), reactions && plural(reactions, "reaction"), comments && plural(comments, "comment")]
        .filter(Boolean)
        .join(", ")}
    </p>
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
