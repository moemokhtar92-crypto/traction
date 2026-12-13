# Traction

**A media buyer in your pocket.** Traction is a performance marketing workspace for managing
client ad accounts: it syncs Meta Ads data nightly and shows every client's performance against
their targets, down to the individual ad. It also connects with **Traction Launch** (the
Android + Web launch planner) through a key-authenticated API.

Live: https://traction-sandy.vercel.app

## What it does

| Area | Features |
| --- | --- |
| **Clients** | Overview of all clients vs previous period; one-click import of Meta ad accounts; KPI targets (CPA / ROAS / CPL) and monthly budget; edit, archive, delete |
| **Reporting** | Client → campaign → ad set → ad drill-down; 27 metrics (funnel, video hook/hold rate, AOV, CVR); sortable tables; column presets (built-in + saved, synced per user); trend chart with previous-period overlay; breakdowns by age, gender, placement, country; budget pacing; CSV export everywhere; remembered date range |
| **Launches** | Plans synced from Traction Launch on a timeline and CRM lifecycle board; plan vs actual from linked campaigns; creative briefs linked to real ads; the planner's own performance log; send new plans, status changes, checklist items and briefs back to Launch through the command inbox (outbox view) |
| **API** | Personal API keys (read / launch sync scopes); read endpoints for clients and performance; sync endpoints for Traction Launch's Firestore collections. See [docs/API.md](docs/API.md) |

## Stack

- **Next.js 16** (App Router, Cache Components, `proxy.ts`), TypeScript, Tailwind CSS 4
- **Supabase**: Postgres with row-level security, Auth (magic link), SQL report functions
- **Vercel**: hosting, nightly cron sync
- **Meta Marketing API** (Graph API v26), TikTok and Google Ads planned

## Project structure

```
src/
  app/
    (app)/                 signed-in screens: clients, reports, launches, settings
    api/sync/              manual "Sync now" for one ad account
    api/cron/sync/         nightly sync of every active ad account (Vercel Cron)
    api/v1/                public API (key-authenticated), see docs/API.md
    actions.ts             server actions (clients, accounts, launch links)
    commandActions.ts      server actions that queue work for Traction Launch
    apiKeyActions.ts       create / revoke API keys
  components/              UI: tables, charts, breakdowns, pickers, cards
  lib/
    platforms/             ad platform adapters (meta.ts) behind one normalized interface
    sync/syncAccount.ts    pulls structure + daily insights + breakdowns into Postgres
    data.ts                report queries shared by every screen and the API
    metrics.ts             metric math, catalog, formats, column presets
    dateRange.ts           range presets; rangeServer.ts remembers the last one
    api/                   API auth, response shapes, report builders
    api/sync/              generic Firestore sync engine + launches, briefs, entries
    commands/              command inbox: Firestore-exact payload rules and queue helpers
    launchesData.ts        Launches screens (reuses API serializers)
  proxy.ts                 session refresh + sign-in redirect (API uses keys instead)
supabase/migrations/       numbered SQL migrations, applied in order
docs/API.md                API reference
```

**Design rules**

- One metric definition (`lib/metrics.ts`) and one report path (`lib/data.ts`) feed the
  dashboard, CSV exports and the API, so numbers always agree.
- Platform adapters normalize data into one schema; adding TikTok means adding an adapter.
- Every user-facing table has RLS. The service-role client is only used server-side, by the
  sync worker and by API routes that filter by the key owner explicitly.
- Totals over date ranges are computed in Postgres (`report_daily`, `report_entities`,
  `report_breakdown`), never by paging rows to the server.

## Setup

1. Create a Supabase project and run `supabase/migrations/*.sql` in order.
2. Supabase Auth → URL configuration: set the site URL and add `<site>/**` as a redirect URL.
3. Copy `.env.example` to `.env.local` and fill it in:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | server-side sync and API (never exposed to the browser) |
| `META_ACCESS_TOKEN` | Meta system-user or long-lived user token (`ads_read`, `ads_management`, `business_management`) |
| `META_API_VERSION` | Graph API version, default `v26.0` |
| `CRON_SECRET` | shared secret for `/api/cron/sync` |
| `APP_URL` | public base URL used in API links (default the Vercel URL) |

4. `npm install && npm run dev`

## Scripts

```
npm run dev     # local dev server
npm run build   # production build (type-checks)
npm run lint    # ESLint
```
