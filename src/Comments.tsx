import { type FormEvent, useState } from "react";
import type { Comment } from "../shared/types";
import { api, useLoad } from "./api";
import { useMe } from "./App";
import { Avatar, ConfirmDialog, ErrorNote, PersonLink, timeAgo, useAction } from "./ui";

/** `path` is the photo, post or profile, such as "/photos/123". */
export function Comments({ path, ownerId, formFirst = false }: { path: string; ownerId?: string; formFirst?: boolean }) {
  const { me } = useMe();
  const { data, error, reload } = useLoad<Comment[]>(`${path}/comments`);
  const [body, setBody] = useState("");
  const [deleting, setDeleting] = useState<Comment>();
  const sending = useAction();

  const send = (e: FormEvent) => {
    e.preventDefault();
    sending.run(async () => {
      await api("POST", `${path}/comments`, { body });
      setBody("");
      reload();
    });
  };

  const form = (
    <form onSubmit={send}>
      <label>
        Add a comment
        <textarea rows={2} required maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <ErrorNote message={sending.error} />
      <button disabled={sending.busy}>Post comment</button>
    </form>
  );

  return (
    <div className="comments">
      {formFirst && form}
      <ErrorNote message={error} retry={reload} />
      <ul>
        {data?.map((c) => (
          <li key={c.id}>
            <Avatar person={c.author} />
            <div>
              <PersonLink person={c.author} /> <span className="muted">{timeAgo(c.createdAt)}</span>
              <p>{c.body}</p>
              {(c.author.id === me.id || ownerId === me.id || me.role === "admin") && (
                <button type="button" className="quiet" onClick={() => setDeleting(c)}>
                  Delete
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!formFirst && form}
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
    </div>
  );
}
