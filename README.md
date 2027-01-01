# Hestia

A private social site for one family. Only people an admin invites can get in.

- **Posts:** text, or up to 30 photos at a time, with reactions and comments
- **Albums:** anyone in the family can add to them
- **Profiles:** each person gets a page with a picture, headline, mood, song, details, interests, a Top 8 and comments. They choose its colors, pattern or background picture, font and layout.
- Sign in with an emailed link or code, with no passwords
- **Notifications** for new posts and for comments on your own things, each of which can be turned off
- Works in any browser and can be added to a phone's home screen

## How it works

One Cloudflare Worker serves the React app (`src/`) and the API (`worker/`). Data is in D1, Cloudflare's SQLite database, and photos are in a private R2 bucket. Every photo request goes through the Worker, which checks that the person is signed in.

Profiles are customized with fixed options, not custom HTML or CSS, so nobody's page can run code in someone else's browser. Text color is worked out from the chosen colors to stay readable.

Each photo is stored three ways: a full-quality original to download, a copy of at most 2560 px for viewing, and a thumbnail. Location and camera details are removed on the sender's device before anything is uploaded. JPEG originals keep their exact picture; other formats, such as HEIC, become high-quality JPEGs of up to 16 megapixels.

Each person can share 30 photos per post and 100 in any 24 hours. Change `MAX_PHOTOS_PER_POST` and `MAX_PHOTOS_PER_DAY` in `shared/types.ts` to adjust this.

## Run it on your computer

You need Node.js 22 or newer.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run dev
```

In a second terminal, make yourself an admin and open the link it prints:

```bash
npm run make-admin -- you@example.com "Your Name" --local
```

Sign-in emails are printed in the first terminal instead of being sent.

## Put it online

1. Create a [Cloudflare account](https://dash.cloudflare.com/sign-up) and turn on R2 in the dashboard. Cloudflare may ask for a payment card even if you stay within the free tier.

2. Sign in from your terminal:

   ```bash
   npx wrangler login
   ```

3. Create the photo bucket. Leave its public access off.

   ```bash
   npx wrangler r2 bucket create hestia-photos
   ```

4. Create the database, then copy the `database_id` it prints into `wrangler.jsonc`:

   ```bash
   npx wrangler d1 create hestia
   ```

5. Deploy. This prints the app's address.

   ```bash
   npm run deploy
   ```

6. Make yourself an admin, using that address, and open the link it prints:

   ```bash
   npm run make-admin -- you@example.com "Your Name" https://hestia.YOUR-NAME.workers.dev
   ```

If you are ever locked out, run step 6 again.

### Turn on email

To use your own domain for the app, change `routes` in `wrangler.jsonc` (or remove it to use only the workers.dev address).

Until email is set up, inviting someone gives you a link and code to text them. To have the app send emails:

1. Create a [Resend](https://resend.com) account and verify a domain you own.
2. Set `EMAIL_FROM` in `wrangler.jsonc`, for example `Hestia <photos@yourdomain.com>`.
3. Save your Resend API key:

   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

4. Deploy again with `npm run deploy`.

## Add it to a phone

- **iPhone:** open the app in Safari and follow the picture guide under Family, then Add to home screen. If the home screen app asks you to sign in, use the 6-digit code, because emailed links open in Safari instead.
- **Android:** open the app in Chrome, then choose Add to Home screen from the menu.

To sign in on a second device, go to Family, then "Sign in on another device", for a code that lasts 15 minutes.

## Notifications

Each person turns them on per device from the Home page, or from Family, then Notifications. iPhones and iPads need iOS 16.4 or later and only allow them in the home screen app; the app shows people how to set that up. There is nothing to configure: the keys are created on first use.

## Tests

```bash
npm test
```
