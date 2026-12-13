# Traction API v1

JSON API for external apps, starting with **Traction Launch** (Android + Web).
Base URL: `https://traction-sandy.vercel.app/api/v1`

- [Authentication](#authentication)
- [Conventions](#conventions)
- [Reading Traction data](#reading-traction-data): clients, summaries, campaigns, daily series
- [Syncing Traction Launch data](#syncing-traction-launch-data): launches, creative briefs, performance entries
- [Command inbox](#command-inbox): Traction asks Traction Launch to create or change things
- [Errors](#errors)

---

## Authentication

Create a key in Traction → **API** (`/settings/api-keys`). It is shown once; store it securely
(Android: EncryptedSharedPreferences / Keystore; Web: never in client code you ship publicly,
prefer a Cloud Function).

```
Authorization: Bearer trk_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

| Scope          | Grants                                                                  |
| -------------- | ----------------------------------------------------------------------- |
| `read`         | every GET endpoint                                                      |
| `launch:write` | PUT / DELETE / batch POST on launches, creative-briefs, performance-entries |

Keys are revocable at any time. Check a key with `GET /me`.

## Conventions

- Responses: `{ "data": ..., "meta": { "api_version": "v1", "generated_at": "...", ... } }`
- Response keys are `snake_case`. Sync **request bodies** are the Firestore documents exactly as stored (`camelCase`).
- Money is a plain number in the client's currency (`meta.currency` or `currency`).
- Rates are fractions: `ctr: 0.0123` = 1.23%. `roas: 3.2` = 3.2x.
- `null` = can't be computed (e.g. CPA with zero purchases).
- Date ranges (all read endpoints): `?range=today|yesterday|7d|14d|30d|90d|this_month|last_month`
  or `?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD`. Default **30d**. Every response echoes the
  resolved range, plus the previous same-length range used for comparisons.
- Ad data freshness: Traction syncs ad platforms nightly and on demand; see `data_fresh_as_of`.

### Metrics object

Returned wherever performance appears (`metrics`, `previous_metrics`, daily points, table rows):

`spend, impressions, frequency, cpm, clicks, link_clicks, ctr, ctr_all, cpc, landing_page_views,
cost_per_landing_page_view, add_to_cart, cost_per_add_to_cart, initiate_checkout, cost_per_checkout,
purchases, revenue, cpa, roas, aov, conversion_rate, leads, cpl, video_3s_views, hook_rate,
thruplays, hold_rate`

`frequency` over a range is the impression-weighted daily average.

---

## Reading Traction data

### `GET /me`
Key check. `data.key.scopes`, `data.workspace.active_clients`.

### `GET /clients`
All clients (archived excluded; `?include_archived=true` to include).

```json
{
  "id": "uuid", "name": "Kamelizer", "industry": "Coworking", "website": null,
  "currency": "EGP", "timezone": "Africa/Cairo", "status": "active",
  "targets": { "primary_metric": "cpa", "target_cpa": 150, "target_roas": null, "target_cpl": null, "monthly_budget": 60000 },
  "ad_accounts": [{ "id": "uuid", "platform": "meta", "external_id": "act_123", "name": "...", "currency": "EGP", "last_synced_at": "..." }],
  "data_fresh_as_of": "2026-12-13T03:00:12Z"
}
```

### `GET /clients/{id}`
One client, same shape.

### `GET /clients/{id}/summary?range=30d`
Headline numbers.

```json
{
  "client": { "id": "uuid", "name": "Kamelizer", "currency": "EGP" },
  "range": { "preset": "30d", "since": "...", "until": "...", "days": 30, "previous_since": "...", "previous_until": "..." },
  "metrics": { ...Metrics },
  "previous_metrics": { ...Metrics },
  "change": { "spend": 0.12, "purchases": -0.05, "revenue": 0.08, "cpa": 0.18, "roas": -0.04, "leads": null, "cpl": null, "ctr": 0.02, "cpc": -0.01, "cpm": 0.03 },
  "target_status": { "metric": "cpa", "value": 41.2, "target": 45, "status": "on_track" },
  "pacing": { "monthly_budget": 60000, "month_to_date_spend": 21000, "expected_spend_to_date": 25161.29,
              "budget_used": 0.35, "pace": 0.835, "status": "underspending", "projected_month_spend": 50076.92 },
  "data_fresh_as_of": "..."
}
```

- `change` values are fractions vs the previous period (`0.12` = +12%).
- `target_status.status`: `on_track` (meets target) · `at_risk` (within 20%) · `off_track` · `no_target` · `no_data`.
- `pacing` is always month-to-date, regardless of `range`; `null` without a monthly budget.
  `pacing.status`: `on_pace` (90-110%) · `underspending` · `overspending`.

### `GET /clients/{id}/campaigns?range=30d[&active_only=true]`
Campaigns sorted by spend: `{ id, name, status, detail, daily_budget, metrics }`.

### `GET /clients/{id}/campaigns/{campaignId}?range=30d`
One campaign (`campaignId` = platform id): `{ id, name, status, metrics, previous_metrics, change, daily: [{ date, metrics }], ad_sets: [...] }`.

### `GET /clients/{id}/daily?range=30d`
`{ current: [{ date, metrics }], previous: [{ date, metrics }] }`, gap-free (no-delivery days are zeros).

---

## Syncing Traction Launch data

Traction mirrors three Firestore collections. **The request body is the Firestore document data exactly
as stored**; `{id}` is the Firestore document id. Unknown fields are ignored. Timestamps may be epoch ms,
ISO strings, `{seconds, nanoseconds}` or `{_seconds, _nanoseconds}`.

| Firestore collection                  | Traction endpoint           |
| ------------------------------------- | --------------------------- |
| `/users/{uid}/projects/{id}`          | `/launches/{id}`            |
| `/users/{uid}/creativeBriefs/{id}`    | `/creative-briefs/{id}`     |
| `/users/{uid}/performanceEntries/{id}`| `/performance-entries/{id}` |

For each collection:

| Method & path              | Scope          | Use                                                      |
| -------------------------- | -------------- | -------------------------------------------------------- |
| `GET /{collection}`        | `read`         | list (filters below)                                     |
| `GET /{collection}/{id}`   | `read`         | one document with Traction's computed fields             |
| `PUT /{collection}/{id}`   | `launch:write` | after every create/update; idempotent; `201` new, `200` updated |
| `DELETE /{collection}/{id}`| `launch:write` | after a delete in Firestore                              |
| `POST /{collection}/batch` | `launch:write` | first full sync / CSV imports, up to 500 docs            |

Batch body: `{ "documents": [{ "id": "<firestoreId>", "data": { ...document } }] }` →
`{ "created": n, "updated": n, "failed": n, "results": [{ "id", "status": "created|updated|error", "error"? }] }`.
Valid documents are saved even if others fail.

### Launches (`projects`)

Accepted document fields (validated): `title` (1-120), `scope` `MEDIA_ONLY|CRM_ONLY|HYBRID`,
`status` `DRAFT|QA|READY|LIVE|DONE`, `priority` `FOCUS|NORMAL|LATER`, `channels` (≤12), `lifecycleStage`
(`""` or `ONBOARDING|ACTIVATION|RETENTION|UPSELL|WINBACK`), `audienceOrTrigger` (≤300), `launchDateEpochMs`
(0 = no date), `endDateEpochMs` (optional, last day of the flight, must be ≥ launch date; omit the key to keep the stored value, send 0 to clear it), `plannedBudget` (whole flight), `actualSpend`, `kpiMetric` (≤40), `kpiTarget` (≤40 text, e.g. `"3.5x"`, `"$25"`, `"24%"`),
`utmBaseUrl`, `utmSource`, `utmMedium`, `utmCampaign`, `utmContent`, `checklist` (≤30 of `{id,label,category,done}`),
`notes` (≤2000), `createdAt`, `updatedAt`.

Optional Traction-only fields (omit to keep the links set inside Traction):
- `tractionClientId`: a client `id` from `GET /clients`
- `linkedCampaignIds`: platform campaign ids from `GET /clients/{id}/campaigns` (requires the client)

Filters: `?client_id=` `?scope=` `?status=` `?priority=`. Ordered by launch date.

Response adds:
```json
{
  "id": "<firestoreId>", "traction_id": "uuid", "title": "...", "scope": "HYBRID", "status": "QA", "priority": "FOCUS",
  "launch_date": "2026-12-20", "kpi_target": "3.5x", "kpi_target_value": 3.5,
  "utm_url": "https://shop.com/?utm_source=facebook&...", "readiness": 0.5,
  "traction_client": { "id": "uuid", "name": "Kamelizer", "currency": "EGP" },
  "linked_campaign_ids": ["1203..."],
  "live_performance": {
    "since": "2026-12-20", "until": "2026-12-28", "spend": 4210.5, "revenue": 15100, "purchases": 96, "leads": 0,
    "roas": 3.586, "cpa": 43.86, "budget_used": 0.2807,
    "kpi": { "metric": "ROAS", "actual": 3.586, "target": 3.5, "status": "on_track" }
  },
  "logged_performance": { "entries": 4, "spend": 3900, "revenue": 14000, "conversions": 90, "roas": 3.59, "cpa": 43.33, "ctr": 0.0144 },
  "end_date": "2027-01-10",
  "pacing": {
    "status": "ON_PACE", "planned_budget": 15000, "spent_to_date": 4210.5, "expected_to_date": 4090.91,
    "pace_ratio": 1.029, "budget_used_pct": 28.1, "days_elapsed": 9, "days_total": 22, "currency": "EGP", "as_of": "2026-12-28"
  },
  "creative_briefs": 3,
  "traction_url": "https://traction-sandy.vercel.app/launches/<traction_id>"
}
```
- `live_performance`: from linked campaigns, launch date → today (last 30 days if undated); `null` if unlinked or not launched yet.
- `kpi.status` adds `not_tracked` when the KPI name isn't a metric Traction measures. Recognised: ROAS, CPA, CPL, CTR, CPC, CPM, Conv. Rate.
  Percent targets compare as fractions (`"24%"` → 0.24).
- `logged_performance`: totals of the planner's own performance entries for this launch.
- `pacing`: real spend of the linked campaigns vs an even daily spend of `planned_budget` across launch date to end date
  (both inclusive). Counted through yesterday (`as_of`), since today is partial until the next sync.
  `status`: `NOT_STARTED` (no full day yet), `ON_PACE` (within ±10%), `OVERSPENDING` (>110%), `UNDERSPENDING` (<90%),
  `ENDED` (end date passed; `pace_ratio` = spent / budget), `NO_END_DATE` (no `expected_to_date` or `pace_ratio`).
  `null` without a budget, a launch date, or linked campaigns. Calculated only in Traction: apps display it as-is.

### Creative briefs (`creativeBriefs`)

Fields: `projectId` (`""` = standalone), `platform` `META|TIKTOK|GOOGLE|YOUTUBE|LINKEDIN`, `title` (1-120), `format` (≤60),
`angle` (≤80), `targetPersona` (≤200), `hook` (≤400), `bodyScript` (≤2000), `cta` (≤120),
`status` `IDEA|SCRIPTING|PRODUCTION|TESTING|WINNER`, `createdAt`, `updatedAt`.
Optional Traction-only: `linkedAdIds` (platform ad ids).

Filters: `?launch_id=<projectId>` `?platform=` `?status=`.
Response adds `launch_id`, `linked_ad_ids`, and `ad_results` (lifetime of linked ads):
`{ linked_ads, spend, impressions, ctr, hook_rate, hold_rate, purchases, cpa, roas, leads, cpl }`.

### Performance entries (`performanceEntries`)

Fields: `projectId`, `channel` (1-60), `track` `MEDIA|CRM`, `campaignName` (1-140), `dateLabel` (≤40),
`sourceType` `CSV_UPLOAD|MANUAL`, `importBatchName` (≤120), `spend`, `revenue`, `impressions`, `clicks`, `conversions` (≥0).

Filters: `?launch_id=` `?track=` `?channel=` `?batch=<importBatchName>`.
Response adds `launch_id`, `roas`, `cpa`, `ctr`.

---

## Command inbox

Traction Launch has no server (apps + Firestore), so Traction can't call it. Instead, Traction (its UI,
API callers, or Claude via SQL) **queues commands**, and the Launch apps process them while open:

```
Traction queues ──► GET /commands ──► POST /commands/{id}/claim ──► write Firestore as the user
                                                                        │
          Traction ◄── normal sync PUT /{collection}/{id} ◄── POST /commands/{id}/result
```

All endpoints need scope `launch:write`.

| Method & path                       | Use |
| ----------------------------------- | --- |
| `GET /commands`                     | Work for the app: `pending` commands plus claims abandoned > 5 min, oldest first, max 50. `?status=claimed\|applied\|failed\|cancelled\|all` for history. |
| `POST /commands`                    | Queue a command (validated like the Traction UI). `201` |
| `POST /commands/{id}/claim`         | Body `{ "device": "web-chrome" }` (optional label). `200` + the command if this device got it; `409 already_claimed`; `410 expired`. |
| `POST /commands/{id}/result`        | `{ "status": "applied", "result_id": "<firestore id>" }` or `{ "status": "failed", "error": "..." }`. Requires a prior claim (`409 not_claimed`). `result_id` is required for creates. |

### Command shape

```json
{
  "id": "uuid", "collection": "projects", "op": "create", "target_id": null,
  "payload": { "title": "Black Friday", "scope": "MEDIA_ONLY", "status": "DRAFT", "priority": "NORMAL",
               "channels": [], "lifecycleStage": "", "audienceOrTrigger": "", "launchDateEpochMs": 0,
               "plannedBudget": 0, "actualSpend": 0, "kpiMetric": "", "kpiTarget": "", "utmBaseUrl": "",
               "utmSource": "", "utmMedium": "", "utmCampaign": "", "utmContent": "", "checklist": [], "notes": "" },
  "note": "Created from Traction", "created_by": "traction",
  "status": "pending", "created_at": "...", "claimed_at": null, "claimed_by": null,
  "applied_at": null, "result_id": null, "error": null, "expires_at": "..."
}
```

| `collection`                                      | `op`                  | `target_id` | `payload` → what the app does |
| ------------------------------------------------- | --------------------- | ----------- | ----------------------------- |
| `projects` / `creativeBriefs` / `performanceEntries` | `create`           | —           | full document → `addDoc` with `userId`, `createdAt`/`updatedAt` = serverTimestamp |
| same                                              | `update`              | Firestore id | only the listed fields → `updateDoc` merge + `updatedAt` |
| same                                              | `delete`              | Firestore id | `{}` → `deleteDoc` |
| `projects`                                        | `add_checklist_items` | Firestore id | `{ "items": [{ id, label, category, done: false }] }` → append items whose `id` isn't already present, keep max 30 |

Payloads are **Firestore-exact**: camelCase keys, Firestore types, strings never null (empty is `""`),
exact enums, no unknown keys. Apps can write them without transformation.

### Queuing as Claude (SQL)

Claude has no API network access, so it inserts into Supabase directly; apps treat these like any command.
Use only payloads that pass the same rules (see `src/lib/commands/payloads.ts`):

```sql
insert into launch_commands (owner_id, collection, op, target_id, payload, note, created_by)
select owner_id, 'projects', 'add_checklist_items', 'wF3KX3WwcxeE5QOwnHqc',
       '{"items":[{"id":"cl_x1","label":"Verify Purchase dedup","category":"Tracking","done":false}]}',
       'Suggested by Claude', 'claude'
from launch_projects where external_id = 'wF3KX3WwcxeE5QOwnHqc';
```

---

## Errors

```json
{ "error": { "code": "validation_failed", "message": "status: Invalid option ..." } }
```

| Status | Codes |
| ------ | ----- |
| 400 | `invalid_json`, `invalid_id`, `invalid_status` |
| 401 | `missing_key`, `invalid_key`, `revoked_key` |
| 403 | `missing_scope` |
| 404 | `client_not_found`, `campaign_not_found`, `not_found` |
| 409 | `already_claimed`, `not_claimed` |
| 410 | `expired` |
| 413 | `batch_too_large` |
| 422 | `validation_failed`, `unknown_client`, `unknown_campaigns`, `client_required`, `unknown_ads`, `result_id_required` |
| 500 | `internal_error` (retry with backoff) |

Retry guidance: retry `5xx` and network errors with exponential backoff; never retry `4xx` unchanged.
