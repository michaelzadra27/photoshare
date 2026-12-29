import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { NotificationSettings } from "../../shared/types";
import { api, useLoad } from "../api";
import { useMe } from "../App";
import { type PushState, pushState, turnOff, turnOn } from "../push";
import { ErrorNote, Loading, MyCode, useAction } from "../ui";

function usePushState() {
  const [state, setState] = useState<PushState>();
  const check = () => pushState().then(setState, () => setState("unsupported"));
  useEffect(() => {
    check();
  }, []);
  return [state, check] as const;
}

export function NotificationsPage() {
  const { data, error, reload } = useLoad<NotificationSettings>("/notifications");
  const [state, check] = usePushState();
  if (!data || !state) return error ? <ErrorNote message={error} retry={reload} /> : <Loading />;
  return (
    <>
      <h1>Notifications</h1>
      {state === "install" ? <HomeScreenGuide /> : <Device state={state} settings={data} onChange={check} />}
      <Choices initial={data} />
    </>
  );
}

function Device({ state, settings, onChange }: { state: PushState; settings: NotificationSettings; onChange: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const change = (action: () => Promise<void>) => run(() => action().finally(onChange));
  return (
    <section className="box">
      <h2>On this device</h2>
      {state === "unsupported" && <p>This browser can't show notifications. Updating your device may fix it. iPhones and iPads need iOS 16.4 or later.</p>}
      {state === "blocked" && <p>Notifications are blocked. Allow them for Hestia in your device's or browser's settings, then come back here.</p>}
      {state === "on" && <p>Notifications are on.</p>}
      {state === "off" && <p>Notifications are off.</p>}
      <ErrorNote message={error} />
      {state === "off" && (
        <div className="buttons">
          <button type="button" disabled={busy} onClick={() => change(() => turnOn(settings))}>
            Turn on notifications
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="buttons">
          <button type="button" className="plain" disabled={busy} onClick={() => change(turnOff)}>
            Turn off
          </button>
        </div>
      )}
    </section>
  );
}

function Choices({ initial }: { initial: NotificationSettings }) {
  const [chosen, setChosen] = useState({ posts: initial.posts, comments: initial.comments });
  const { busy, error, run } = useAction();
  const save = (next: typeof chosen) => {
    setChosen(next);
    run(async () => {
      try {
        await api("PUT", "/notifications", next);
      } catch (e) {
        setChosen(chosen);
        throw e;
      }
    });
  };
  return (
    <section className="box">
      <h2>Tell me about</h2>
      <label className="check">
        <input type="checkbox" disabled={busy} checked={chosen.posts} onChange={(e) => save({ ...chosen, posts: e.target.checked })} />
        New posts
      </label>
      <label className="check">
        <input type="checkbox" disabled={busy} checked={chosen.comments} onChange={(e) => save({ ...chosen, comments: e.target.checked })} />
        Comments on my posts, photos and profile
      </label>
      <p className="muted">These apply to all your devices.</p>
      <ErrorNote message={error} />
    </section>
  );
}

function HomeScreenGuide() {
  const { me } = useMe();
  return (
    <section className="box">
      <h2>Put Hestia on your home screen</h2>
      <p>iPhones and iPads only allow notifications from apps on the home screen. It takes about a minute.</p>
      <ol className="steps">
        <li>Tap your browser's Share button, a square with an arrow pointing up. If you don't see it, tap the ••• button first.</li>
        <li>
          Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>. You may need to scroll down or tap More to find it.
        </li>
        <li>
          Come back here and get a sign-in code. The home screen app needs its own sign-in.
          <MyCode />
        </li>
        <li>
          Open Hestia from your home screen. Enter <strong>{me.email}</strong>, tap <strong>I already have a code</strong>, and type the code.
        </li>
        <li>
          In that app, tap <strong>Turn on notifications</strong> on the Home page.
        </li>
      </ol>
    </section>
  );
}

const DISMISSED = "hestia:notifications-dismissed";

/** Shown on the home page until someone turns notifications on or says no. */
export function NotificationsPrompt() {
  const [state] = usePushState();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED) !== null);
  if (dismissed || (state !== "off" && state !== "install")) return null;
  return (
    <section className="box">
      <h2>Know when family posts</h2>
      <p>Get a notification for new posts, and when someone comments on yours.</p>
      <div className="buttons">
        <Link to="/notifications" className="button">
          {state === "install" ? "Show me how" : "Turn on notifications"}
        </Link>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            localStorage.setItem(DISMISSED, "1");
            setDismissed(true);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
