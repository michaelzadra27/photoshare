import { APP_NAME } from "../shared/types";
import type { Env } from "./env";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export const emailConfigured = (env: Env) =>
  Boolean(env.EMAIL_TO_CONSOLE || (env.RESEND_API_KEY && env.EMAIL_FROM));

type SignInEmail = { to: string; name: string; link: string; code: string; invitedBy?: string };

/** Returns whether the email was accepted for delivery. */
export async function sendSignInEmail(env: Env, { to, name, link, code, invitedBy }: SignInEmail): Promise<boolean> {
  const prettyCode = `${code.slice(0, 4)} ${code.slice(4)}`;
  const subject = invitedBy ? `${invitedBy} invited you to ${APP_NAME}` : `Sign in to ${APP_NAME}`;
  const intro = invitedBy
    ? `${invitedBy} invited you to ${APP_NAME}, our family's private place for photos.`
    : `Here's your sign-in link for ${APP_NAME}.`;
  const expiry = invitedBy ? "This works once and expires in 7 days." : "This works once and expires in 15 minutes.";
  const plain = `Hi ${name},\n\n${intro}\n\n${link}\n\nOr type this code in the app: ${prettyCode}\n\n${expiry} If you didn't expect this email, you can ignore it.`;

  if (env.EMAIL_TO_CONSOLE) {
    console.log(`\n--- Email to ${to}: ${subject} ---\n${plain}\n---\n`);
    return true;
  }

  const html = `<div style="font-family:sans-serif;font-size:17px;line-height:1.5;color:#18211d;max-width:480px">
<p>Hi ${escapeHtml(name)},</p><p>${escapeHtml(intro)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1c5d45;color:#fff;padding:14px 24px;border-radius:10px;text-decoration:none;font-weight:bold">Open ${APP_NAME}</a></p>
<p>Or type this code in the app:<br><strong style="font-size:26px;letter-spacing:2px">${prettyCode}</strong></p>
<p style="color:#5b6861;font-size:14px">${expiry} If you didn't expect this email, you can ignore it.</p></div>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, html, text: plain }),
    });
    if (!res.ok) console.error("Resend rejected an email", res.status, await res.text());
    return res.ok;
  } catch (error) {
    console.error("Could not reach Resend", error);
    return false;
  }
}
