# GreenFarm Phase 18 — Scalability and infrastructure

This phase does two things. It reviews the API against the **initial stage** checklist and closes the gaps found.
It also records when the **growth** and **large-scale** stages should be considered, and what to measure first.
Nothing from those two stages is built here. Paths are relative to the workspace root.

The rule for every infrastructure decision is: measure first, then change. The system stays a modular Express
monolith on MongoDB. No microservices, Kubernetes, sharding, Redis or queues are added. None of them solves a
problem this app has shown yet.

> **Capacity claim: none.** No load test has been run against a production-like deployment. Nobody should say
> GreenFarm supports a particular number of users, orders or sellers until one has (see "Load testing" below).
> Production today runs on a free Atlas M0 cluster, which is a shared development tier, not a production one.

## Initial stage: review

| Item | State after this phase | Where |
| --- | --- | --- |
| Modular Express architecture | Routes, then middleware (auth, vendor scope, limits, validation), then controllers, then services, then models. One app factory (`createApp`) serves both the long-running server and the Vercel function. | `backend/app.ts`, `backend/routes/`, `backend/services/` |
| Efficient connections, connection reuse | One connection per process, opened once and reused. On Vercel it is cached per instance, and index builds run after the first response. **New:** an explicit pool size (10 per instance), idle connections closed after 60 s, and a 10 s wait-queue limit. | `backend/config/database.ts`, `backend/serverless.ts` |
| Database indexes | Phase 16 sized every index to a real query and measured them with `scripts/explainQueries.ts`. | `backend/DATABASE_INDEXES.md` |
| API pagination | Every list has a capped page size. Seller order history and the application queue use cursors. **New:** public numbered lists can't page past 10,000 results. | `backend/middleware/pagination.ts` |
| Input validation | Allowlist validators build every write, and IDs, numbers and text are type-checked (Phase 17). | `backend/middleware/validate.ts` |
| Error handling | Plain-language messages, and 500s never expose their cause. **New:** database outages and pool exhaustion answer 503 with `Retry-After` instead of 500. A crash on a bad reviews page number is fixed. | `backend/middleware/errors.ts` |
| Transactions | Checkout, cancellations, status changes, seller writes with their audit events, and notifications run in MongoDB transactions. Emails are sent only after commit. | `backend/services/orders.ts`, `backend/services/checkout.ts` |
| Atomic inventory | Stock is taken with one conditional `$inc` per line (`stock >= quantity`) inside the checkout transaction, so two shoppers can't both buy the last unit. Stock is restored once per cancelled order. | `backend/services/orders.ts` |
| Structured logging | JSON security events and error locations, with no bodies, query strings or emails (Phase 17). **New:** a request log for slow requests and server errors, with the seller's ID, and the request ID on error lines. | `backend/services/securityLog.ts`, `backend/middleware/requestLog.ts` |
| Basic monitoring | `X-Request-Id` on every response, and `/api/health` for liveness. **New:** `/api/health/ready` checks the database. | `backend/app.ts`, `backend/services/health.ts` |
| One seller degrading others | Per-account budgets existed. **New:** per-business budgets shared by the whole team, and a listing quota per seller. | `backend/config/rateLimits.ts`, `backend/config/vendorQuotas.ts` |

Already in place from earlier phases, and part of the growth checklist:

- **Distributed rate limiting.** The counters live in MongoDB, so every API instance shares them.
- **CDN integration.** Public catalogue and content responses carry `CDN-Cache-Control`, so Vercel's edge serves
  them. Product images are on Cloudinary's CDN.

## Changes in this phase

### 1. Connection pool sized for many instances

Each API instance keeps its own pool, and Atlas counts connections across all of them. A free M0 cluster accepts 500.
The driver's default of 100 per instance meant five busy Vercel instances could use every connection, and the next
instance couldn't connect at all. The pool is now:

- `maxPoolSize: 10`. Override it with `MONGODB_MAX_POOL_SIZE` (1 to 100).
- `maxIdleTimeMS: 60000`. An idle instance gives its connections back.
- `waitQueueTimeoutMS: 10000`. When all 10 connections are busy, a request waits at most 10 s, then gets a 503.

The sizing rule for later tiers: **instances × maxPoolSize should stay under about 70% of the cluster's
connection limit.** Leave the rest for Atlas's own monitoring, scripts and deploy overlap.

### 2. 503, not 500, when the database is unavailable

The error handler recognises these: server selection timeouts, network errors, a cleared pool, wait-queue
timeouts, and Mongoose's "buffering timed out". It answers `503` with `Retry-After: 5` and a plain message, and logs
an `error` line with `status: 503`. Monitors and clients can now tell "the database is struggling" apart from "the
code is broken".

### 3. Request log and readiness check

The platform already logs every request. `middleware/requestLog.ts` adds one JSON line only for requests that took
at least `SLOW_REQUEST_MS` (1000 ms by default) or ended in a 5xx:

```json
{"type":"request","event":"slow","requestId":"…","method":"GET","path":"/api/vendors/farm-a/analytics","status":200,"durationMs":1840,"vendorId":"…"}
```

- The path has no query string, and database IDs in it are replaced by `:id`.
- `vendorId` shows which seller's workspace was used, so one seller's heavy use stands out.
- Time spent opening the database connection on a cold start, in `serverless.ts`, is not included.

`GET /api/health/ready` pings the database. It returns `200 {"status":"ok","database":{"up":true,"latencyMs":3}}`,
or `503` when the database doesn't answer within 2 s. The response is never cached. Point an uptime monitor at it.

### 4. Depth cap on public lists

The public catalogue, the reviews list and the seller directory use numbered pages, which MongoDB serves with
`skip`. The cost of `skip` grows with the page number, and each page number misses the CDN cache. Past 10,000
results these lists now answer `400` and ask the visitor to narrow the search; 10,000 results is 834 pages of 12.
Separately, `?page=1e400` on reviews used to crash with a 500 and now reads as page 1. If a public list ever needs to
go deeper, switch it to a cursor, as the seller order history already uses.

### 5. One seller can't crowd out the others

- **Team budgets.** Each person already had their own budget (120 changes a minute). A business with 20 staff
  accounts, or a script spread across them, could still make 20 times that. Now each business also has a shared
  budget across its whole team:

  | Budget | Limit | Covers |
  | --- | --- | --- |
  | `vendorWrites` | 300 a minute | Listing, order, team, settings and notification changes |
  | `vendorUploads` | 150 an hour | Product, logo and cover photos |
  | `vendorReports` | 120 a minute | Overview, analytics and listing totals, which summarise many records |

  These are sized for about ten people working at full speed. Over the budget, the team gets a 429 that says the
  whole business has hit its limit. Other sellers are unaffected, and the security log records the seller's ID.
- **Listing quota.** Each seller can keep 5,000 live listings (drafts and published; archived listings don't count).
  Every listing adds entries to the catalogue's shared indexes and counts. The usual check reads only the index and
  never opens a listing (a test asserts this). For an unusually large seller, a platform operator sets
  `Vendor.listingLimit` in the database once the extra load has been checked. There is no screen for it yet. The
  quota is soft: two listings created at the same moment can both pass. GreenFarm's own catalogue is exempt.

### Tests

`backend/tests/scalability.test.ts` covers the pool settings, the 503 mapping and its log line, the readiness
check (up and down), the request log, the page-depth caps, the shared team budgets and the listing quota.
The full suite passes (288 tests).

## Operating it

| Setting | Default | Use |
| --- | --- | --- |
| `MONGODB_MAX_POOL_SIZE` | 10 | Raise it only on a larger cluster, keeping instances × pool under 70% of its limit |
| `SLOW_REQUEST_MS` | 1000 | Lower it temporarily to investigate. Every line it adds costs log volume. |

What to watch, in order of usefulness:

1. **Atlas metrics:** connections (alert at 70% of the limit), operation execution times, CPU, and the
   Performance Advisor's slow queries.
2. **Vercel logs** filtered on `"type":"request"`: which paths are slow, and whether one `vendorId` dominates.
   Also filter on `"type":"error"` for 500s and 503s.
3. **An uptime monitor** on `/api/health/ready`, every 1 to 5 minutes.
4. **Order volume and peak concurrency**, from the admin dashboard. Write them down monthly. Every growth decision
   below starts from these numbers.

## Load testing (before any capacity claim)

The local `backend/.env` points at the **production** database. Never load-test with it.

1. Create a separate Atlas cluster of the tier production will use, and a Vercel preview deployment connected to
   it. Seed it with `scripts/explainQueries.ts`-style volumes: 20,000 products, 50,000 orders and 220 sellers.
2. With k6 or autocannon, ramp up these scenarios:
   - browsing, both with CDN-cached addresses and with cache-busting ones;
   - search;
   - add to cart and check out, including many buyers of **one** product, which tests stock contention and
     transaction retries;
   - seller dashboards.
3. Record p50, p95 and p99 latency, the error and 429 rates, and Atlas connections and CPU at each step. Note the
   load at which p95 or errors degrade.
4. Write the results, the date, the tier and the cost into this file. Only then state a supported load, and state
   it as "N concurrent shoppers at p95 under X ms on tier Y", not as a number of users.

## Recommendations for the growth stage (not implemented)

Act on these only when the signal in the second column appears. They are in the order I expect them to be needed.

| Step | Signal that justifies it | Recommendation |
| --- | --- | --- |
| **0. Leave the free tier** | Real sellers and customers in production, or more than a few hundred orders a month | **Do this first, before anything else on this list.** M0 shares CPU, caps throughput and storage (512 MB), and has no automated backups. A dedicated tier (M10 or above) with backups is the cheapest and largest step up, and it changes no code. Keep the cluster and the Vercel functions in the same region, as they are now (Paris). |
| 1. Better monitoring | From launch | Atlas alerts (connections, CPU, replication lag). A Vercel log drain into a searchable log service, so `type:request` and `type:error` lines can be graphed. Error tracking such as Sentry, configured to drop bodies and cookies to match the existing logging rules. |
| 2. A scheduled sweep | More than a handful of warm Vercel instances | Today every instance runs the unconfirmed-order sweep and the document scan, at most every 15 minutes after a request. That is redundant with many instances and never runs with no traffic. Move it to one Vercel Cron job calling a protected endpoint. |
| 3. Background jobs | Emails or image processing show up in the slow-request log, or emails are lost when SMTP is slow | Start with a jobs collection in MongoDB, written in the same transaction as the change (an outbox) and drained by the cron job. This adds no new infrastructure. Move to a hosted queue (QStash, or BullMQ on Redis) only when the volume or the retry needs outgrow it. |
| 4. Redis caching | Atlas CPU or operation counts are dominated by repeated identical reads that the CDN can't serve (signed-in or personalised data), after the indexes are checked | Use a serverless-friendly Redis such as Upstash. Cache derived, rebuildable data only, with short TTLs. Never cache stock or prices used at checkout; those stay transactional in MongoDB. |
| 5. Rate limits on Redis | The `ratelimits` collection becomes a significant share of database writes, visible in Atlas's operation counts | Limits are already distributed. Moving the counters to Redis (with the same `Counter` interface in `middleware/rateLimit.ts`) only saves database writes. |
| 6. More from the CDN | Catalogue reads are a large share of function invocations | Check the CDN hit ratio first. Consider shared caching for product pages and public seller profiles, which change rarely. |
| 7. More API instances | Automatic on Vercel | The limit is database connections, not instances. Re-apply the 70% rule each time the tier or the pool size changes. |
| 8. Dedicated workers | Jobs need more time or CPU than a function allows: bulk listing imports, large exports, image pipelines | A small long-running worker (`server.ts` already supports a long-running process) that reads the same jobs collection. Run imports one at a time **per seller**, so one big import can't hold up everyone else's jobs. |

## Recommendations for the large-scale stage (not implemented)

These need real production numbers that show a single replica set is no longer enough. That is far away: a
catalogue of a million products is a few GB.

- **Horizontal backend scaling.** The API is already stateless: sessions, rate limits and carts are in MongoDB, and
  nothing per-user is kept in memory. It scales out as it is. Keep it that way, and never add in-memory state per
  instance.
- **Larger MongoDB clusters.** Scale up (M30, M40 and beyond) before scaling out. It is a setting, not a project.
- **Read scaling.** Only for reads that can be a few seconds stale: platform reports, seller analytics and the
  moderation log. Use `secondaryPreferred` or an Atlas analytics node. Never route checkout, stock, cart, sessions or
  rate limits to secondaries.
- **Archive before sharding.** The collections that grow without end are orders, notifications, seller activity and
  the operations logs. Move old records to cold storage, such as Atlas Online Archive. Sessions and rate limits
  already expire automatically.
- **Sharding, only when justified.** Justified means writes or the working set exceed the largest practical tier
  after archiving. A shard key built on `vendorId` suits seller workspaces, but makes the public catalogue a query
  across every shard, so the shard key needs its own measured design. Don't shard the catalogue at all if it still
  fits.
- **Unusually large sellers.** Escalate one step at a time: a higher `listingLimit` and higher budgets, then bulk
  work moved to the worker with per-seller concurrency, then, only if one seller's load genuinely threatens the
  others, zone sharding that puts that seller's data on its own hardware. Avoid a separate application or database
  per seller. It breaks the shared catalogue and checkout.
- **Workload separation.** Storefront traffic, seller and admin dashboards, and background work can be split into
  separate deployments (or Vercel functions) sharing the same code. Then a reporting spike can't slow checkout. Do
  this when the slow-request log shows dashboards competing with the storefront.

## Observations, not changed

- Sign-in, registration and password changes are the slowest normal requests, at about 1 s in the test suite under
  parallel load. That is bcrypt doing its job, but `bcryptjs` is pure JavaScript and uses function CPU. Watch these
  in production's slow-request log before changing the hashing cost or library.
- Every request with a rate limit writes one counter to MongoDB. That is fine now, and it is the trigger for growth
  step 5.
- The admin lists (orders, customers, delivery) still page with `skip`. They are used by a few staff and are
  index-backed. Switch them to cursors if the slow-request log shows deep pages.
