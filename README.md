# Photoshare

A private photo-sharing app for one family. Only people an admin invites can get in.

- Share up to 30 photos at a time, with a caption and an optional album
- React to and comment on each photo
- Sign in with an emailed link or code, with no passwords
- Works in any browser and can be added to a phone's home screen

## How it works

One Cloudflare Worker serves the React app (`src/`) and the API (`worker/`). Data is in D1, Cloudflare's SQLite database, and photos are in a private R2 bucket. Every photo request goes through the Worker, which checks that the person is signed in.

Photos are resized on the sender's device to at most 2560 px, plus a thumbnail. This removes location and other metadata. **Full-size originals are not stored, so this is not a photo backup.**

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
   npx wrangler r2 bucket create photoshare-photos
   ```

4. Create the database, then copy the `database_id` it prints into `wrangler.jsonc`:

   ```bash
   npx wrangler d1 create photoshare
   ```

5. Deploy. This prints the app's address.

   ```bash
   npm run deploy
   ```

6. Make yourself an admin, using that address, and open the link it prints:

   ```bash
   npm run make-admin -- you@example.com "Your Name" https://photoshare.YOUR-NAME.workers.dev
   ```

If you are ever locked out, run step 6 again.

### Turn on email

Until email is set up, inviting someone gives you a link and code to text them. To have the app send emails:

1. Create a [Resend](https://resend.com) account and verify a domain you own.
2. Set `EMAIL_FROM` in `wrangler.jsonc`, for example `Photoshare <photos@yourdomain.com>`.
3. Save your Resend API key:

   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

4. Deploy again with `npm run deploy`.

## Add it to a phone

- **iPhone:** open the app in Safari, tap Share, then Add to Home Screen. The first time you open it from there, sign in with the 8-digit code, because emailed links open in Safari instead.
- **Android:** open the app in Chrome, then choose Add to Home screen from the menu.

## Tests

```bash
npm test
```
