import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { type Engagement, type Person, REACTIONS } from "../shared/types";
import { api, messageOf, profileImageUrl } from "./api";

export function timeAgo(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) {
    const hours = Math.round(minutes / 60);
    return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  }
  return longDate(ms);
}

export const longDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ErrorNote({ message, retry }: { message?: string; retry?: () => void }) {
  if (!message) return null;
  return (
    <div className="error" role="alert">
      <span>{message}</span>
      {retry && (
        <button type="button" className="quiet" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export const PersonLink = ({ person }: { person: Person }) => (
  <Link to={`/profile/${person.id}`} className="person">
    {person.name}
  </Link>
);

/** `plain` leaves out the link, for places that already have one. */
export function Avatar({ person, large, plain }: { person: Person; large?: boolean; plain?: boolean }) {
  const className = `avatar${large ? " large" : ""}`;
  const picture = person.avatar ? (
    <img className={className} src={profileImageUrl(person.id, "avatar", person.avatar)} alt="" />
  ) : (
    <span className={className} aria-hidden>
      {[...person.name][0]?.toUpperCase()}
    </span>
  );
  if (plain || large) return picture;
  return (
    <Link to={`/profile/${person.id}`} tabIndex={-1} aria-hidden>
      {picture}
    </Link>
  );
}

export function Loading() {
  return (
    <p className="loading" role="status">
      Loading…
    </p>
  );
}

/** Runs an action, tracking whether it's in progress and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog(props: { title: string; body: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <p>{props.body}</p>
      <ErrorNote message={error} />
      <div className="buttons">
        <button type="button" className="danger" disabled={busy} onClick={() => run(props.onConfirm)}>
          {props.action}
        </button>
        <button type="button" className="quiet" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

/** A sign-in code for the person's own next device. */
export function MyCode() {
  const [code, setCode] = useState<string>();
  const { busy, error, run } = useAction();
  const getCode = () => run(async () => setCode((await api<{ code: string }>("POST", "/auth/my-code")).code));
  return (
    <>
      {code ? (
        <p role="status">
          Your code is{" "}
          <strong className="big-code">
            {code.slice(0, 4)} {code.slice(4)}
          </strong>
          . It works once, for 15 minutes. Don't share it.
        </p>
      ) : (
        <button type="button" disabled={busy} onClick={getCode}>
          Get my code
        </button>
      )}
      <ErrorNote message={error} />
    </>
  );
}

const REACTION_NAMES: Record<string, string> = { "❤️": "Love", "😂": "Funny", "😮": "Wow", "👏": "Applause", "😢": "Sad" };

/** `path` is the photo or post, such as "/photos/123". */
export function Reactions<T extends Engagement>({ path, item, onChange }: { path: string; item: T; onChange: (item: T) => void }) {
  const { error, run } = useAction();
  const choose = (emoji: string) => {
    const next = item.myReaction === emoji ? null : emoji;
    const reactions = { ...item.reactions };
    if (item.myReaction) reactions[item.myReaction] = (reactions[item.myReaction] ?? 1) - 1;
    if (next) reactions[next] = (reactions[next] ?? 0) + 1;
    onChange({ ...item, reactions, myReaction: next });
    run(async () => {
      try {
        await api("PUT", `${path}/reaction`, { emoji: next });
      } catch (e) {
        onChange(item);
        throw e;
      }
    });
  };
  return (
    <>
      <div className="reactions">
        {REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-pressed={item.myReaction === emoji}
            aria-label={`${REACTION_NAMES[emoji]}, ${item.reactions[emoji] || 0}`}
            onClick={() => choose(emoji)}
          >
            <span aria-hidden>{emoji}</span>
            {item.reactions[emoji] ? <b aria-hidden>{item.reactions[emoji]}</b> : null}
          </button>
        ))}
      </div>
      <ErrorNote message={error} />
    </>
  );
}
