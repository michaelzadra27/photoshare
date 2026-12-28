# Hestia handoff

Written 28 December 2026, when work moved from a Claude cloud session to a local machine. `README.md` covers setup; this file covers where things stand, why they are the way they are, and what to watch for.

## What this is

An invite-only social site for one family: posts, photo albums, and MySpace-style profiles. The app itself should look plain and no-nonsense. Personality belongs on the profiles.

The project started as "Photoshare". The app, Worker, database and bucket are all named `hestia` now, but the GitHub repo is still `photoshare`.

## Where things stand

**Built and on `main`:** everything in the README's feature list.

**Cloudflare setup**

| Step | Status |
| --- | --- |
| R2 turned on | Done |
| Bucket `hestia-photos` | Believed created; its output was never seen. Check with `npx wrangler r2 bucket list` |
| D1 database `hestia` | Done; its id is in `wrangler.jsonc` |
| Tables on the live database | Created |
| workers.dev subdomain | **Not confirmed. This stopped the last known deploy** |
| Successful deploy | **Not confirmed** |
| Real admin account | **Not confirmed.** A placeholder, `you@example.com`, was created by accident and deleted |
| Email through Resend | Not started; needs a domain |

## Finish the deploy

Use Command Prompt or PowerShell, not Git Bash. In Git Bash, Wrangler can't ask questions and answers "no" for you, which is why registering the subdomain failed.

```bash
npm run deploy
```

Answer `y` to registering a workers.dev subdomain and pick a name. Then, with your real details:

```bash
npm run make-admin -- YOUR-EMAIL "YOUR NAME" https://YOUR-ADDRESS
```

The link it prints signs in whoever opens it first. Keep it out of screenshots and chats. Run the command again any time you need a new one.

## Work on it locally

The local database and photos live in `.wrangler/state` and are separate from the live ones.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run dev
```

In a second terminal:

```bash
npm run make-admin -- you@example.com "Your Name" --local
```

`--local` matters: with a web address instead, the command changes the **live** database. Locally, sign-in emails are printed in the `npm run dev` terminal.

Before pushing:

```bash
npm test
```

```bash
npm run build
```

## Where things are

| Path | What it holds |
| --- | --- |
| `worker/index.ts` | API entry, cross-site write check, daily cleanup |
| `worker/auth.ts` | Sign-in links, codes, sessions |
| `worker/members.ts` | Invites and removing people |
| `worker/posts.ts` | Posts, uploads, serving photos |
| `worker/engagement.ts` | Reactions and comments, for photos, posts and profiles |
| `worker/profiles.ts` | Profiles and their validation |
| `worker/albums.ts`, `worker/email.ts` | Albums; Resend emails |
| `shared/types.ts` | Types, limits, and the profile options (fonts, patterns, fields) |
| `src/pages/` | One file per screen |
| `src/theme.ts` | Turns a profile's theme into CSS variables; ready-made looks |
| `src/images.ts` | Resizing photos in the browser |
| `migrations/` | Database schema |
| `test/api.test.ts` | API tests, mostly about who can see and change what |

## Decisions to keep in mind

- **Originals aren't stored.** Photos are resized to 2560 px in the browser before upload, which also strips location data. If the family wants originals, change this before people start uploading, because they can't be recovered later.
- **Photos are never public.** They're served through the Worker after a sign-in check. Don't turn on public access for the bucket.
- **No custom HTML or CSS on profiles.** It would let one person's page run code in another's browser. Add new fixed options in `shared/types.ts` instead, and validate them in `worker/profiles.ts`.
- **Text color isn't a profile option.** It's worked out from the box color so pages stay readable.
- **Uploads happen in steps:** create a hidden post, upload each file, then publish. Abandoned ones are deleted by the daily cleanup.
- **Reactions and comments** belong to each photo, or to the post itself when it has no photos.
- **Emails contain a link and a code** because an iPhone home-screen app doesn't share sign-in with Safari, where links open.
- **The welcome page needs a tap** so email scanners that open links don't use them up.
- **Removing someone** ends their access but keeps their posts. Inviting them again restores them.

## Watch out for

- `@cloudflare/vite-plugin` is on version 1 deliberately. Version 2 ignores `wrangler.jsonc`.
- Once a migration has run on the live database, add a new file instead of editing it. `0001` and `0002` have both run.
- In `src/App.tsx`, the scroll effect needs its braces. Newer Chrome returns a promise from `scrollTo`, and React crashed trying to use it as cleanup.
- Route order in `worker/posts.ts` matters: `/:id/:variant` is limited to `large|thumb` so it doesn't swallow `/:id/reaction`.
- Some profile fonts, such as Comic Sans, aren't on every phone and will fall back to something similar.

## Not tested

- Real iPhones and Android phones, including HEIC photos and adding to the home screen
- The live Cloudflare deployment
- Real email delivery

The browser walkthroughs used during development were throwaway scripts and aren't in the repo. Only the API has automated tests.

## What's next

1. Finish the deploy and create the real admin.
2. Decide about keeping originals.
3. Try it with one iPhone and one Android before inviting everyone.
4. In GitHub's settings, make `main` the default branch, then delete `claude/family-photo-app` and `claude/hestia-profiles`. Everything in them is on `main`.
5. Set up a domain and Resend if you want emails.

Ideas that came up but weren't built: notifications, video, birthdays or moods on the home page, full-size downloads.
