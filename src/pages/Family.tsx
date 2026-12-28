import { type FormEvent, useState } from "react";
import type { Me, Member, SignInLink } from "../../shared/types";
import { APP_NAME } from "../../shared/types";
import { SIGNED_OUT, api, useLoad } from "../api";
import { useMe } from "../App";
import { ConfirmDialog, Dialog, ErrorNote, Loading, useAction } from "../ui";

type Issued = SignInLink & { name: string };

export function FamilyPage() {
  const { me } = useMe();
  const { data, error, reload } = useLoad<Member[]>("/members");
  const [issued, setIssued] = useState<Issued>();
  const [removing, setRemoving] = useState<Member>();
  const linking = useAction();
  const isAdmin = me.role === "admin";

  return (
    <>
      <h1>Family</h1>
      {isAdmin && (
        <InviteForm
          onInvited={(result) => {
            setIssued(result);
            reload();
          }}
        />
      )}
      <ErrorNote message={error} retry={reload} />
      <ErrorNote message={linking.error} />
      {!data && !error && <Loading />}
      <ul className="members">
        {data?.map((m) => (
          <li key={m.id} className={m.active === false ? "removed" : ""}>
            <div>
              <strong>{m.name}</strong>
              {m.email && <span className="muted">{m.email}</span>}
            </div>
            <span className="muted">
              {m.active === false ? "Removed" : m.joined === false ? "Hasn't joined yet" : m.role === "admin" ? "Admin" : ""}
            </span>
            {isAdmin && m.id !== me.id && m.active && (
              <div className="buttons">
                <button
                  type="button"
                  className="quiet"
                  disabled={linking.busy}
                  onClick={() => linking.run(async () => setIssued({ ...(await api<SignInLink>("POST", `/members/${m.id}/link`)), name: m.name }))}
                >
                  Get sign-in link
                </button>
                <button type="button" className="quiet" onClick={() => setRemoving(m)}>
                  Remove
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Account />
      {issued && <LinkDialog issued={issued} onClose={() => setIssued(undefined)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          body="They'll be signed out everywhere and won't be able to get back in. Photos and comments they shared stay. You can invite them again later."
          action="Remove"
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            await api("DELETE", `/members/${removing.id}`);
            setRemoving(undefined);
            reload();
          }}
        />
      )}
    </>
  );
}

function InviteForm({ onInvited }: { onInvited: (issued: Issued) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const { busy, error, run } = useAction();
  const invite = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const result = await api<SignInLink>("POST", "/members", { name, email });
      onInvited({ ...result, name });
      setName("");
      setEmail("");
    });
  };
  return (
    <form className="panel" onSubmit={invite}>
      <h2>Invite someone</h2>
      <div className="fields">
        <label>
          Name
          <input required maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Email
          <input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button disabled={busy}>Invite</button>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}

function LinkDialog({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const { error, run } = useAction();
  const message = `Join our family photos on ${APP_NAME}: ${issued.link}`;
  return (
    <Dialog title={issued.emailed ? `Invitation sent to ${issued.name}` : `Sign-in link for ${issued.name}`} onClose={onClose}>
      <p>
        {issued.emailed ? "You can also text them this link." : "Send this link to them yourself, for example by text message."} It works once
        and expires in 7 days. Only share it with {issued.name}, because it signs in as them.
      </p>
      <label>
        Link
        <input readOnly value={issued.link} onFocus={(e) => e.target.select()} />
      </label>
      <p>
        Or they can sign in with their email and this code:{" "}
        <strong>
          {issued.code.slice(0, 4)} {issued.code.slice(4)}
        </strong>
      </p>
      <ErrorNote message={error && "Copying didn't work. Select the link above and copy it."} />
      <div className="buttons">
        <button
          type="button"
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(message);
              setCopied(true);
            })
          }
        >
          {copied ? "Copied" : "Copy message"}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

function Account() {
  const { me, setMe } = useMe();
  const [name, setName] = useState(me.name);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      setMe(await api<Me>("PATCH", "/me", { name }));
      setSaved(true);
    });
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>You</h2>
      <p className="muted">Signed in as {me.email}</p>
      <div className="fields">
        <label>
          Your name
          <input
            required
            maxLength={60}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <button disabled={busy || name.trim() === me.name}>{saved ? "Saved" : "Save name"}</button>
        <button
          type="button"
          className="quiet"
          onClick={() =>
            run(async () => {
              await api("POST", "/auth/logout");
              window.dispatchEvent(new Event(SIGNED_OUT));
            })
          }
        >
          Sign out
        </button>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}
