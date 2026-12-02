# Super Admin

One dashboard for every app: Firebase user counts, Google Play and App Store status, what needs attention, per-app user and admin lists, and Google Chat spike alerts.

This repository contains **code only**. User data, store snapshots, passwords and app inventory are never committed. They live in a private Vercel Blob store and in git-ignored local files.

## How it works

```
your computer (Firebase CLI login)            Vercel (free plan)
  npm run refresh  ──────────────────────▶   private Blob store  ◀── API functions ◀── dashboard
  collect from Firebase + publish
```

The Firebase CLI login exists only on a laptop, so collection runs there and uploads the result. The deployed site only reads.

## Run locally

```bash
npm install
cp .env.example .env.local        # fill in
cp apps.example.json apps.json    # list your Firebase projects (or generate from `firebase projects:list --json`)
npm run collect                   # reads Firebase Auth for every app (about 40 seconds)
npm run dev                       # http://localhost:4000
```

Sign-in: Google (only `ADMIN_EMAIL` is accepted) and optional email + password (`node scripts/hash-password.mjs 'password'`).

## Deploy

1. `vercel link`, then `vercel blob create-store <name> --access private`
2. Add the variables from `.env.example` in Vercel (use a different `SESSION_SECRET` than local)
3. `vercel env pull .env.vercel` then `npm run refresh` to upload data
4. `vercel deploy --prod`
5. Add the deployed domain to Firebase Authentication > Settings > Authorized domains so Google sign-in works

## Safety notes

- Never commit `data/`, `.env*`, `apps.json`, `links.json` or `admin-links.json` (all git-ignored).
- The dashboard shows personal data (emails). Keep sign-in restricted and prefer Google only (`ENABLE_PASSWORD_LOGIN=0`).
- The dashboard never stores or forwards passwords for other admin panels. It only links to them.

## Alerts

`npm run alerts` sends a Google Chat message when an app's sign-ups today are at least 3x its usual rate. Set `GCHAT_WEBHOOK`; without it, it only prints.
