# Brilworks Super Admin

One private dashboard for every Brilworks app: users per app, Google Play and App Store status and downloads, Chrome extension stats, what needs attention, and Google Chat alerts.

Live site: https://brilworks-super-admin.vercel.app

This repository holds **code only**. User data, store snapshots, passwords and keys are never committed. Data lives in a private Vercel Blob store; secrets live in Vercel environment variables.

## How it works

Everything runs on Vercel. No computer needs to be switched on.

```
Vercel Cron, 8:00 AM IST, once every 24 hours
        |
        v
   /api/cron  ->  reads every source below  ->  private Blob (summary.json, history, alert state)
                                                       ^
   Dashboard (public/index.html)  ->  /api/summary ----+
   Dashboard Notifications page   ->  /api/settings  ->  Blob (alert-settings.json)
   Extensions  ->  /api/collect and /api/feedback  ->  Firestore (anonymous usage)
```

- The **Refresh users** button runs the same job on demand.
- Sign-in is a signed cookie (`SESSION_SECRET`), email plus password or Google. Only `ADMIN_EMAIL` is accepted for Google.
- Alerts are checked inside the same daily run, so they also run once every 24 hours.

## Where every number comes from

| Dashboard section | Source | How it is read | Refreshes |
|---|---|---|---|
| Users, admins, daily sign-ups (79 projects) | Firebase Auth and Supabase | Google Identity Toolkit with a read-only refresh token (`FIREBASE_REFRESH_TOKEN`); Supabase keys per project (`SUPABASE_<ID>_URL`, `_KEY`) | Daily |
| Daily history, change columns, Insights | The dashboard's own snapshots | One user-count snapshot per day in Blob | Daily |
| App Store downloads | App Store Connect, Sales and Trends | API key `ASC_*`, role Sales and Reports | Daily (Apple is about a day late) |
| App Store listing (live and waiting versions, states) | App Store Connect, apps and versions | Same key | Daily |
| Google Play installs | Play Console monthly reports in Cloud Storage (`PLAY_BUCKET`) | Read-only Cloud Storage consent of `digital@brilworks.com` (`PLAY_REFRESH_TOKEN`, same OAuth client as `GA_*`). Google does not open the report bucket to the service account, which stays as a fallback | Daily. Play reports run about 5 days behind |
| Google Play listing (status, version) | Saved list from Play Console | Not available from any API; saved snapshot | Manual |
| Chrome extensions (users, rating, version) | Public Web Store pages | Page read with retry; a known count is never overwritten by 0 | Daily |
| Extension store analytics (views, installs, countries, sources) | Web Store Analytics (Google Analytics properties) | OAuth refresh token for `digital@brilworks.com`, Viewer (`GA_*`) | Daily |
| Usage inside extensions, uninstall feedback | The extensions themselves | Anonymous reports to `/api/collect` and `/api/feedback`, stored in Firestore | Live, reported by extensions |
| WhatStack usage | WhatStack Supabase project | `WHATSTACK_URL`, `WHATSTACK_KEY` | Daily |
| Google Chat alerts | Computed from the numbers above | Webhook | Daily |

## Notifications (Google Chat)

Managed from the dashboard, page **Notifications**. Nothing needs a code change or a redeploy.

- **Send alerts**: master switch.
- **Threshold**: an app reaching this many new sign-ups or downloads in a day triggers a message. It sends again for the same day only if the number doubles. Default 20.
- **Categories**: sign-ups, Google Play downloads, App Store downloads, Chrome extension installs, each on or off.
- **Apps to leave out**: untick any app or extension. Dev and test projects are always left out.
- **Google Chat connection**: paste a webhook address to replace it. It is stored privately and never shown again. A webhook set in `GCHAT_WEBHOOK` is used when none is saved here.
- **Show preview** shows what would be sent right now without sending. **Send a test message** posts a test to the space.

Settings are saved in Blob as `alert-settings.json`. The daily run reads them each time.

## Anonymous usage and uninstall feedback

Extensions send a random install ID (hashed again on the server with `USAGE_SALT`), version, country (from the request, IP never stored) and feature names. Only extension IDs listed in `USAGE_EXT_IDS` are accepted. When someone uninstalls, a short optional feedback page (`/uninstall`) opens. Reference snippets for each extension are in `extension-snippets/`.

## Environment variables (names only, set in Vercel)

- Login: `ADMIN_EMAIL`, `PW_SALT`, `PW_HASH`, `SESSION_SECRET`, `ENABLE_PASSWORD_LOGIN`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`
- Cron and storage: `CRON_SECRET`, `BLOB_READ_WRITE_TOKEN`
- Firebase and Supabase: `FIREBASE_REFRESH_TOKEN`, `SUPABASE_<ID>_URL`, `SUPABASE_<ID>_KEY`
- App Store: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY`, `ASC_VENDOR_NUMBER`
- Google Play: `PLAY_BUCKET`, `PLAY_REFRESH_TOKEN`; fallback `GCP_PROJECT_NUMBER`, `PLAY_SA_EMAIL`
- Extension analytics: `GA_CLIENT_ID`, `GA_CLIENT_SECRET`, `GA_REFRESH_TOKEN`, `GCP_PROJECT_ID`
- Usage collector: `USAGE_EXT_IDS`, `USAGE_SALT`
- WhatStack: `WHATSTACK_URL`, `WHATSTACK_KEY`
- Alerts fallback: `GCHAT_WEBHOOK`, `ALERT_MIN_DAILY`

## Files

- `api/cron.mjs`: daily job and the preview and test calls
- `api/_cloud.mjs`: the refresh itself and the alert rules
- `api/_asc.mjs`, `_play.mjs`, `_analytics.mjs`, `_extensions.mjs`, `_usage.mjs`, `_whatstack.mjs`: one file per source
- `api/settings.mjs`: Notifications settings
- `api/collect.mjs`, `api/feedback.mjs`: public endpoints used by the extensions
- `api/summary.mjs`, `users.mjs`, `admins.mjs`, `login.mjs`, `logout.mjs`, `config.mjs`: dashboard API
- `public/index.html`: the whole dashboard; `login.html`, `uninstall.html`: the two other pages
- `scripts/`: optional laptop tools (`collect`, `publish`, `stores`, `alerts`, `hash-password`)

## Run or deploy

- Deploy: push to the GitHub repository; Vercel builds and publishes production.
- Local test: `npm install`, then `npm run dev` (http://localhost:4000). The local copy has none of the Vercel secrets, so App Store, Analytics and Play show "not connected" there. Use the live site for real data.
- Manual refresh: the **Refresh users** button, or call `/api/cron` while signed in.

## Open items

- **Google Play reports** lag about 5 days, and the Total installs column reads 0 (daily and 30-day installs are correct).
- **Google Play listing** has no API; it is a saved snapshot.
- **Usage inside extensions** stays empty until the updated extensions are approved and users update.
- **Daily history** needs a few days of snapshots before the change columns are meaningful.

## Safety notes

- Never commit `data/`, `.env*`, `.keys/`, `apps.json` or `admin-links.json` (all git-ignored).
- The dashboard shows personal data (emails). Keep the login restricted.
- The dashboard never stores passwords for other admin panels. It only links to them.
- The Google Chat webhook and API keys are secrets. Rotate them if they are ever pasted into chat or a ticket.
