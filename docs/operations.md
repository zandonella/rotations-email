# Email setup and operations

The email service for [Rotations.lol](https://rotations.lol) notifies players when League of Legends cosmetics on their wishlists become available. It uses React Email templates, Supabase for queue management, and Amazon SES for delivery.

## How it works

After a successful ingestion run, the worker queues active wishlist matches and sends each recipient one email containing their pending items across shop types. The unique `(UserID, ItemID, SaleID)` key prevents duplicate notifications for the same sale. A returning item with a new sale ID can produce a new notification.

Email eligibility and insertion run through `queue_wishlist_sale_emails()`. Rendering fields come from the private API cache, with queries for individual pending records when the cache is unavailable or incomplete. Delivery starts once all required rendering data is available.

Before each send, `retire_ineligible_wishlist_email_logs()` marks pending entries whose sale has ended or whose recipient is no longer eligible as failed. Each recipient's batch is then claimed through `claim_wishlist_email_delivery()`, which rechecks eligibility, and confirmed with the SES message ID through `confirm_wishlist_email_delivery()`. A local delivery journal records each claim, so an interrupted run stops for review instead of sending twice. The SQL for these functions is in `sql/20261028_email_delivery_claims.sql`.

An exclusive lock prevents overlapping managed batches. Completion markers allow each successful ingestion run to trigger a batch once, including delayed runs. Failed deliveries are not retried automatically. If SES accepts an email but recording its status fails, inspect the logs before retrying because delivery may already have occurred.

Two optional holds are read from the environment. `PAUSE_ALL_EMAILS=true` stops queueing and delivery entirely. `DISABLE_MYTHIC_EMAILS=true` keeps Mythic Shop items out of every batch while skin sale and Sanctum alerts continue.

Discord success notices are posted only when new items are queued or emails are sent. Empty runs, duplicate-only runs, and paused runs stay quiet. Warnings and errors are always posted, and only errors mention staff.

## Local development

Install dependencies and start the template preview server.

```sh
npm install
npm run dev
```

The notification template is in `emails/Wishlist-Notification.tsx`.

For queue and delivery scripts, configure a private `.env` file with the following variables. Use a local Supabase instance for development.

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | The local Supabase API URL. |
| `SUPABASE_KEY` | The local service role key for queue operations. |
| `AWS_REGION` | The SES region. |
| `AWS_ACCESS_KEY` | The SES sender access key. |
| `AWS_SECRET_KEY` | The SES sender secret key. |
| `FROM_EMAIL` | A verified SES sender address. |
| `DISCORD_WEBHOOK_URL` | An optional webhook for processing notifications. |
| `DISCORD_MENTION_ROLE_ID` | An optional role mentioned for warnings and errors. |
| `EMAIL_PUBLIC_API_URL` | The private API cache endpoint. |
| `EMAIL_PUBLIC_API_SECRET` | The private API bearer secret. |
| `EMAIL_INGESTION_STARTED_AT` | The ingestion start time used to require a confirmed rendering cache. The managed worker sets it from the completion marker. |

Apply the backend email migration from [rotations-ingestion](https://github.com/zandonella/rotations-ingestion) before using the queue scripts. The [public API service](https://github.com/zandonella/rotations-api) provides the rendering cache.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Preview email templates locally. |
| `npm run build` | Build the email preview application. |
| `npm run export` | Export rendered email templates. |
| `npm run pull-sales` | Queue current eligible wishlist matches. |
| `npm run send-emails` | Send pending notifications through SES. |
| `npm run emails:run-now` | Run a managed catch-up batch. |
| `npm test` | Run the unit tests. |

Delivery commands send real email using the configured credentials. To send a sample notification to an address you control, configure the managed sender environment and run the following command.

```sh
npm run test-email -- --to you@example.com
```

The sample sender reads `../production/email.env`, sends sample items, uploads its log, and leaves the customer queue untouched.

## Managed deployment

The managed layout places this checkout at `<runtime-root>/rotations-email` and ingestion at `<runtime-root>/production/rotations-ingestion`. The ingestion repository provides Linux service templates under `deploy/linux-production/` and a [deployment guide](https://github.com/zandonella/rotations-ingestion/blob/main/docs/linux-production.md). Configure SES settings in a private `production/email.env` outside the repository. Include Supabase credentials and optional Discord settings in `production/email.env`. The worker reads API refresh defaults and fallback log-upload credentials from `production/ingestion.env`. These files are maintained outside Git.

Batch logs are retained in `data/logs` and uploaded to the Supabase `logs` bucket. Service status and journal entries are available through systemd.

```sh
systemctl --user status rotations-production-email.service
journalctl --user -u rotations-production-email.service
```
