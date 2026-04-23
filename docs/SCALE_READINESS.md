# StudyPlanner Scale Readiness

This app is now safer for larger traffic, but the repo alone cannot guarantee
1 billion active users. At that size, reliability depends on database capacity,
regional architecture, queueing, provider limits, observability, and an
operations plan.

## What The Code Now Protects

- Scheduled Canvas sync jobs claim bounded batches instead of selecting every due
  connection at once.
- Scheduled Canvas API and calendar-feed sync claims use `FOR UPDATE SKIP LOCKED`
  so multiple workers can run without taking the same connection.
- Reminder dispatch no longer scans every active device token. It accepts
  `limitUsers`, `cursorUserId`, `shardCount`, and `shardIndex` so workers can
  process a small shard at a time.
- Reminder push attempts are capped per invocation so one function cannot run
  forever or hit provider limits by accident.
- Canvas domains are normalized and restricted to `instructure.com` or
  subdomains, which blocks lookalike-host leaks such as
  `school.instructure.com.evil.test`.
- New indexes support active-token scans and enabled reminder preference checks.

## Worker Invocation Pattern

Reminder dispatch should be called by an orchestrator that loops over shards and
cursors:

```json
{
  "limitUsers": 500,
  "maxPushes": 500,
  "shardCount": 256,
  "shardIndex": 0,
  "cursorUserId": null
}
```

Use the returned `nextCursorUserId` to continue the same shard. Move to the next
`shardIndex` when a shard returns no users or when `stoppedEarly` is false and the
batch is smaller than the requested user limit.

Scheduled sync should be called with a small `limitCount`, usually 10 to 100, and
can be run concurrently because the database claims due work atomically.

## Platform Boundaries

- Supabase Edge Functions have hosted-platform limits, including memory, CPU, and
  request duration limits. Keep background work bounded and split across many
  invocations instead of doing global scans in one function.
- Supabase read replicas can help with read load and latency, but write-heavy
  flows still need primary-database capacity planning, indexing, and eventually
  sharding or tenant partitioning.
- Expo push notifications are rate-limited per project, so reminder dispatch must
  stay throttled. At very high volume, plan for direct APNs/FCM delivery,
  multiple worker pools, retries, and dead-letter queues.
- Canvas APIs and calendar feeds are external dependencies. Each school can have
  its own uptime, domain, auth, and rate-limit behavior.

Official references:

- Supabase Edge Function limits: https://supabase.com/docs/guides/functions/limits
- Supabase read replicas: https://supabase.com/docs/guides/platform/read-replicas
- Expo push notification limits: https://docs.expo.dev/push-notifications/faq

## Still Required For 1B-User Readiness

- Define SLOs for login, dashboard load, sync latency, reminder delivery, and
  recovery time.
- Add load tests that simulate sign-in, dashboard reads, Canvas sync, calendar
  feed sync, and reminder dispatch separately.
- Add a durable queue or scheduler that advances reminder shards and cursors and
  retries failed batches safely.
- Add production observability: traces, error budgets, high-cardinality-safe
  metrics, queue lag, database saturation, provider error rates, and alerting.
- Add database capacity work: query plans, table partitioning for assignments and
  deliveries, retention policies, read replicas, and regional strategy.
- Add edge caching for static/mobile assets and any public read-only resources.
- Add incident runbooks for Supabase outages, Canvas outages, push-provider
  throttling, bad migrations, and credential rotation.
- Run migration and function deployment in a staging project before production.

## Current Honest Status

The app is no longer doing the obvious non-scale-safe global scans in the worker
paths. It is ready for staged load testing and infrastructure planning, not for a
literal 1 billion-user launch without additional production architecture.
