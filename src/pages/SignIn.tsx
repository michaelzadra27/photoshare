import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { APP_NAME } from "../../shared/types";
import { api } from "../api";
import { ErrorNote, useAction } from "../ui";

export function SignInPage({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();

  const requestEmail = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("POST", "/auth/request", { email });
      setSent(true);
      setStep("code");
    });
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("POST", "/auth/code", { email, code });
      onSignedIn();
    });
  };

  return (
    <main className="narrow">
      <h1>{APP_NAME}</h1>
      <p className="lead">Our family's private corner of the internet.</p>
      {step === "email" ? (
        <form onSubmit={requestEmail}>
          <label>
            Your email
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <ErrorNote message={error} />
          <button disabled={busy}>Email me a sign-in link</button>
          <button
            type="button"
            className="quiet"
            onClick={(e) => {
              if (!e.currentTarget.form!.reportValidity()) return;
              setSent(false);
              setStep("code");
            }}
          >
            I already have a code
          </button>
        </form>
      ) : (
        <form onSubmit={submitCode}>
          {sent && (
            <p role="status">
              If <strong>{email}</strong> is on the family list, an email is on its way. Tap its link, or type its code here.
            </p>
          )}
          <label>
            Sign-in code
            <input
              className="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <ErrorNote message={error} />
          <button disabled={busy}>Sign in</button>
          <button type="button" className="quiet" onClick={() => setStep("email")}>
            Start over
          </button>
        </form>
      )}
    </main>
  );
}

/**
 * Where sign-in links land. It waits for a tap because email scanners open links,
 * and that would use up the link before the person gets to it.
 */
export function WelcomePage({ onSignedIn }: { onSignedIn: () => void }) {
  const navigate = useNavigate();
  const token = location.hash.slice(1);
  const { busy, error, run } = useAction();
  const open = () =>
    run(async () => {
      await api("POST", "/auth/link", { token });
      onSignedIn();
      navigate("/", { replace: true });
    });
  return (
    <main className="narrow">
      <h1>Welcome to {APP_NAME}</h1>
      <p className="lead">Our family's private corner of the internet.</p>
      <ErrorNote message={error} />
      {token && !error && (
        <button type="button" disabled={busy} onClick={open}>
          Come in
        </button>
      )}
      {(!token || error) && (
        <button type="button" onClick={() => navigate("/", { replace: true })}>
          Get a new link
        </button>
      )}
    </main>
  );
}
