import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { type Album, MAX_PHOTOS_PER_POST } from "../../shared/types";
import { api, messageOf, useLoad } from "../api";
import { type PreparedPhoto, preparePhoto } from "../images";
import { ErrorNote, plural } from "../ui";

type Item = { key: string; preview: string; photo: PreparedPhoto };
/** An upload under way. Kept after a failure so retrying skips files already sent. */
type Draft = { id: string; photoIds: string[]; sent: Set<string>; signature: string };

const NEW_ALBUM = "new";

export function SharePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const albums = useLoad<Album[]>("/albums");
  const [items, setItems] = useState<Item[]>([]);
  const [preparing, setPreparing] = useState(0);
  const [caption, setCaption] = useState("");
  const [albumId, setAlbumId] = useState(params.get("album") ?? "");
  const [newAlbum, setNewAlbum] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const draft = useRef<Draft>(undefined);
  const previews = useRef<string[]>([]);

  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const addFiles = async (files: File[]) => {
    const room = MAX_PHOTOS_PER_POST - items.length;
    const problems = files.length > room ? [`You can share up to ${MAX_PHOTOS_PER_POST} photos at a time, so some were left out.`] : [];
    setErrors(problems);
    const accepted = files.slice(0, room);
    setPreparing(accepted.length);
    // One at a time: phones run out of memory decoding several large photos at once.
    for (const file of accepted) {
      try {
        const photo = await preparePhoto(file);
        const preview = URL.createObjectURL(photo.thumb);
        previews.current.push(preview);
        setItems((old) => [...old, { key: crypto.randomUUID(), preview, photo }]);
      } catch (e) {
        problems.push(messageOf(e));
        setErrors([...problems]);
      }
      setPreparing((n) => n - 1);
    }
  };

  const share = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setProgress({ done: 0, total: items.length * 3 });
    try {
      let album = items.length ? albumId : "";
      if (album === NEW_ALBUM) {
        album = (await api<{ id: string }>("POST", "/albums", { title: newAlbum })).id;
        setAlbumId(album); // a retry must not create it twice
        albums.reload();
      }
      const signature = JSON.stringify([caption, album, items.map((i) => i.key)]);
      if (draft.current?.signature !== signature) {
        // Changed since a failed try. Drop the old upload so it doesn't use up the daily limit.
        if (draft.current) await api("DELETE", `/posts/${draft.current.id}`).catch(() => {});
        draft.current = undefined;
        const created = await api<{ id: string; photoIds: string[] }>("POST", "/posts", {
          caption,
          albumId: album || null,
          photos: items.map(({ photo }) => ({ width: photo.width, height: photo.height, takenAt: photo.takenAt })),
        });
        draft.current = { ...created, sent: new Set(), signature };
      }
      const { id, photoIds, sent } = draft.current;
      const jobs = items.flatMap(({ photo }, i) =>
        (["thumb", "large", "original"] as const).map((variant) => ({ path: `/photos/${photoIds[i]}/${variant}`, blob: photo[variant] })),
      );
      const waiting = jobs.filter((job) => !sent.has(job.path));
      const worker = async () => {
        for (let job = waiting.shift(); job; job = waiting.shift()) {
          try {
            await api("PUT", job.path, job.blob);
          } catch (error) {
            waiting.length = 0; // stop the other uploads from starting more
            throw error;
          }
          sent.add(job.path);
          setProgress({ done: sent.size, total: jobs.length });
        }
      };
      // Wait for all of them, so nothing is still running when the person retries.
      const results = await Promise.allSettled([worker(), worker(), worker()]);
      const failure = results.find((r) => r.status === "rejected");
      if (failure) throw failure.reason;
      if (items.length) await api("POST", `/posts/${id}/publish`);
      navigate(album ? `/albums/${album}` : "/");
    } catch (error) {
      setErrors([messageOf(error)]);
      setProgress(undefined);
    }
  };

  const busy = progress !== undefined;
  return (
    <form className="share-form" onSubmit={share}>
      <h1>New post</h1>
      <label>
        {items.length ? "Caption (optional)" : "What do you want to say?"}
        <textarea rows={4} maxLength={5000} disabled={busy} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </label>
      <div className="picker">
        {items.map((item, i) => (
          <figure key={item.key}>
            <img src={item.preview} alt={`Chosen photo ${i + 1}`} />
            <button type="button" className="remove" disabled={busy} onClick={() => setItems((old) => old.filter((x) => x !== item))}>
              Remove
            </button>
          </figure>
        ))}
        <label className={`choose ${items.length ? "" : "first"}`}>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy || preparing > 0}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              addFiles(files);
            }}
          />
          <span role="status">{preparing > 0 ? `Getting ${plural(preparing, "photo")} ready…` : items.length ? "Add more" : "Add photos"}</span>
        </label>
      </div>
      {items.length > 0 && <label>
        Album (optional)
        <select value={albumId} disabled={busy} onChange={(e) => setAlbumId(e.target.value)}>
          <option value="">No album</option>
          {albums.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
          <option value={NEW_ALBUM}>New album…</option>
        </select>
      </label>}
      {items.length > 0 && albumId === NEW_ALBUM && (
        <label>
          New album name
          <input required maxLength={80} disabled={busy} value={newAlbum} onChange={(e) => setNewAlbum(e.target.value)} />
        </label>
      )}
      {errors.map((message, i) => (
        <ErrorNote key={i} message={message} />
      ))}
      <button disabled={busy || preparing > 0 || (items.length === 0 && !caption.trim())}>
        {items.length ? `Share ${plural(items.length, "photo")}` : "Post"}
      </button>
      {progress && (
        <label>
          Posting… keep this open until it finishes.
          <progress value={progress.done} max={progress.total} />
        </label>
      )}
    </form>
  );
}
