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
| Bucket `hestia-photos` | Done |
| D1 database `hestia` | Done; its id is in `wrangler.jsonc` |
| Tables on the live database | Created, except `0003_originals.sql`, which the next deploy applies |
| workers.dev subdomain | **Not confirmed. This stopped the last known deploy** |
| Successful deploy | **Not yet** (checked 28 December 2026) |
| Real admin account | **Not yet**; the live database has no users |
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
| `src/images.ts`, `src/jpeg.ts` | Resizing photos in the browser; removing metadata from originals |
| `migrations/` | Database schema |
| `test/api.test.ts` | API tests, mostly about who can see and change what |

## Decisions to keep in mind

- **Originals are stored, without their metadata.** `src/jpeg.ts` removes location and camera details from JPEGs without re-compressing them. Other formats are redrawn as JPEG, capped at 16 megapixels because iPhones can produce blank pictures above that. Pages show the 2560 px copy; the original is only for downloading.
- **Uploads are capped at 100 photos per person in 24 hours**, on top of 30 per post, so nobody can dump a whole camera roll. Unfinished uploads count. The check is part of the insert in `worker/posts.ts` so simultaneous posts can't get past it.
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
2. Try it with one iPhone and one Android before inviting everyone, including downloading an original.
3. Delete the old GitHub branches `claude/family-photo-app` and `claude/hestia-profiles`. Everything in them is on `main`, which is the default branch.
4. Set up a domain and Resend if you want emails.

Ideas that came up but weren't built: notifications, video, birthdays or moods on the home page.
