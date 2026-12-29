import type { NotificationSettings } from "../shared/types";
import { api } from "./api";

const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const isSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** `install`: an iPhone or iPad that first needs Hestia on its home screen. */
export type PushState = "install" | "unsupported" | "blocked" | "off" | "on";

const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

export async function pushState(): Promise<PushState> {
  if (isApple && !isInstalled) return "install";
  if (!isSupported) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && (await subscription()) ? "on" : "off";
}

/** Call straight from a tap: iPhones refuse to ask for permission otherwise. */
export async function turnOn({ publicKey }: NotificationSettings) {
  if ((await Notification.requestPermission()) !== "granted") return;
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe(); // it may belong to an old key
  const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  try {
    await api("PUT", "/notifications/device", { ...made.toJSON(), isNew: true });
  } catch (error) {
    await made.unsubscribe(); // so this doesn't look like it's on
    throw error;
  }
}

export async function turnOff() {
  const current = await subscription();
  if (!current) return;
  await api("DELETE", "/notifications/device", { endpoint: current.endpoint });
  await current.unsubscribe();
}

/** Browsers can change a subscription, and signing in again starts a new session, so send it each time the app opens. */
export async function refreshPush() {
  if ((await pushState()) !== "on") return;
  await navigator.serviceWorker.register("/sw.js");
  const current = await subscription();
  if (current) await api("PUT", "/notifications/device", current.toJSON());
}

/** For signing out. The server forgets this device along with the session. */
export async function forgetPush() {
  if (isSupported) await (await subscription())?.unsubscribe();
}
