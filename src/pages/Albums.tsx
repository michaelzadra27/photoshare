import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Album } from "../../shared/types";
import { api, photoUrl, useLoad } from "../api";
import { useMe } from "../App";
import { ConfirmDialog, Dialog, ErrorNote, Loading, plural, useAction } from "../ui";
import { PostList } from "./Feed";

export function AlbumsPage() {
  const { data, error, reload } = useLoad<Album[]>("/albums");
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <div className="page-head">
        <h1>Albums</h1>
        <button type="button" onClick={() => setCreating(true)}>
          New album
        </button>
      </div>
      <ErrorNote message={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <div className="empty">
          <h2>No albums yet</h2>
          <p>Make one for a birthday, a trip or a holiday. Anyone in the family can add photos to it.</p>
        </div>
      )}
      <ul className="albums">
        {data?.map((album) => (
          <li key={album.id}>
            <Link to={`/albums/${album.id}`}>
              {album.coverPhotoId ? <img src={photoUrl(album.coverPhotoId, "thumb")} alt="" loading="lazy" /> : <span className="no-cover" />}
              <strong>{album.title}</strong>
              <span className="muted">{plural(album.photoCount, "photo")}</span>
            </Link>
          </li>
        ))}
      </ul>
      {creating && (
        <AlbumDialog
          heading="New album"
          action="Create album"
          onClose={() => setCreating(false)}
          onSave={async (title) => {
            const { id } = await api<{ id: string }>("POST", "/albums", { title });
            navigate(`/albums/${id}`);
          }}
        />
      )}
    </>
  );
}

export function AlbumPage() {
  const id = useParams().id!;
  const { me } = useMe();
  const navigate = useNavigate();
  const { data: album, error, reload } = useLoad<Album>(`/albums/${id}`);
  const [dialog, setDialog] = useState<"rename" | "delete">();
  const close = () => setDialog(undefined);
  if (!album) return error ? <ErrorNote message={error} retry={reload} /> : <Loading />;
  return (
    <>
      <div className="page-head">
        <h1>{album.title}</h1>
        <Link to={`/share?album=${id}`} className="button">
          Add photos
        </Link>
      </div>
      {(album.userId === me.id || me.role === "admin") && (
        <div className="buttons">
          <button type="button" className="quiet" onClick={() => setDialog("rename")}>
            Rename
          </button>
          <button type="button" className="quiet" onClick={() => setDialog("delete")}>
            Delete album
          </button>
        </div>
      )}
      <PostList
        album={id}
        empty={
          <>
            <h2>Nothing in here yet</h2>
            <p>Anyone in the family can add photos to this album.</p>
          </>
        }
      />
      {dialog === "rename" && (
        <AlbumDialog
          heading="Rename album"
          action="Save"
          initial={album.title}
          onClose={close}
          onSave={async (title) => {
            await api("PATCH", `/albums/${id}`, { title });
            close();
            reload();
          }}
        />
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title={`Delete ${album.title}?`}
          body="The photos in it stay in the main feed."
          action="Delete album"
          onClose={close}
          onConfirm={async () => {
            await api("DELETE", `/albums/${id}`);
            navigate("/albums", { replace: true });
          }}
        />
      )}
    </>
  );
}

function AlbumDialog(props: { heading: string; action: string; initial?: string; onSave: (title: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(props.initial ?? "");
  const { busy, error, run } = useAction();
  return (
    <Dialog title={props.heading} onClose={props.onClose}>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          run(() => props.onSave(title));
        }}
      >
        <label>
          Album name
          <input required maxLength={80} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <ErrorNote message={error} />
        <div className="buttons">
          <button disabled={busy}>{props.action}</button>
          <button type="button" className="quiet" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
