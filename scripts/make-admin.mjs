// Adds (or restores) an admin and prints a sign-in link. Needs access to the Cloudflare account.
//   npm run make-admin -- you@example.com "Your Name" https://photoshare.example.workers.dev
//   npm run make-admin -- you@example.com "Your Name" --local
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const local = args.includes("--local");
const [email, name, site] = args.filter((a) => a !== "--local");
const usage = 'Usage: npm run make-admin -- <email> "<name>" <https://your-app-address | --local>';
if (!email?.includes("@") || !name || (!local && !site?.startsWith("https://"))) {
  console.error(usage);
  process.exit(1);
}

const origin = local ? "http://localhost:5173" : new URL(site).origin;
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const address = quote(email.trim().toLowerCase());
const id = randomUUID();
const token = randomBytes(32).toString("hex");
const code = String(randomInt(100_000_000)).padStart(8, "0");
const now = Date.now();

const sql = `INSERT INTO users (id, email, name, role, created_at) VALUES (${quote(randomUUID())}, ${address}, ${quote(name)}, 'admin', ${now})
ON CONFLICT (email) DO UPDATE SET role = 'admin', active = 1;
INSERT INTO login_tokens (id, user_id, kind, token_hash, code_hash, created_at, expires_at)
SELECT ${quote(id)}, id, 'invite', ${quote(sha256(token))}, ${quote(sha256(id + code))}, ${now}, ${now + 60 * 60 * 1000} FROM users WHERE email = ${address};`;

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const run = spawnSync(process.execPath, [wrangler, "d1", "execute", "DB", local ? "--local" : "--remote", "--yes", "--command", sql], {
  encoding: "utf8",
});
if (run.status !== 0) {
  console.error(run.stdout, run.stderr);
  process.exit(1);
}
console.log(`\n${email} is an admin. Open this link within an hour to sign in (it works once):\n\n${origin}/welcome#${token}\n`);
