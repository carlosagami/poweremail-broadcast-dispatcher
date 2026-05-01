# PowerEmail Dispatcher

Standalone service that removes multi-tenant simultaneity from Sendy and moves it into PowerEmail.

## What this service owns

- Campaign approval to queue transition
- Flow-type aware orchestration (`broadcast` and `drip`)
- Tenant-aware preflight before launch
- Queue reservation with worker leases
- Per-tenant concurrency control
- Tenant-level capacity budgeting
- Launch orchestration through a pluggable launch adapter
- Monitoring for stale jobs and expired leases

## What this service does not replace

- Sendy as editorial UI
- Relay as tenant-aware identity and SES routing engine
- SES as the final sending infrastructure

## Implementation plan

### Phase 0: schema + registry

1. Apply [`sql/dispatcher_schema.sql`](sql/dispatcher_schema.sql) in the control plane database.
2. Create `tenant_dispatch_settings` for the pilot tenants.
3. Start writing approved campaigns into `control_plane.sendy_campaign_registry`.
4. Keep `campaign_state=draft` by default and move to `approved` only after ops review.

### Phase 1: preflight + queue

1. Enable the scheduler worker.
2. The scheduler reads `approved` campaigns from `sendy_campaign_registry`.
3. It runs the built-in preflight rules.
4. If preflight passes, it creates a row in `campaign_dispatch_queue` and moves the campaign to `queued`.
5. If preflight fails, it sets `campaign_state=preflight_failed` and stores the reason.

### Phase 2: launcher

1. Enable the launcher worker.
2. It reserves one queue row at a time using `reserve_dispatch_job(worker_id)`.
3. It refuses to exceed:
   - `max_parallel_campaigns` per tenant
   - `DISPATCHER_MAX_GLOBAL_ACTIVE` globally
4. It launches the campaign through a launch adapter.
5. The default adapter is `dry-run`; production should use `webhook` or a custom adapter.

### Phase 3: monitoring

1. Enable the monitor worker.
2. It looks for stale `reserved`, `launching` and `running` rows.
3. If a lease expires, it moves the row back to `queued` or marks it `failed` depending on policy.
4. It keeps worker leases fresh and exposes a lightweight health endpoint.

### Phase 4: traffic-controller extension

1. Apply [`sql/traffic_controller_extension.sql`](sql/traffic_controller_extension.sql).
2. Populate `tenant_send_budgets`.
3. Start registering `flow_type` for both `broadcast` and `drip`.
4. Use `tenant_capacity_reservations` to model active load per tenant.

## Launch adapters

### `dry-run`

Used for early validation. It does not call Sendy or the relay. It simply logs the launch payload and moves the job to `running`.

### `webhook`

Used for real integration. The launcher performs an HTTP `POST` to `DISPATCHER_LAUNCH_WEBHOOK_URL` with:

- `dispatch_id`
- `dispatch_campaign_id`
- `sendy_campaign_id`
- `tenant_id`
- `tenant_key`
- `expected_domain`
- `subject`

This is the integration seam where you can:

1. Trigger a Sendy-compatible launch bridge.
2. Trigger a direct release engine that bypasses Sendy's global scheduler.
3. Trigger a future service that expands recipients outside of Sendy while keeping Sendy as CMS.

## Commands

```bash
npm run check
npm run start:bridge
npm run start:scheduler
npm run start:launcher
npm run start:monitor
npm run start:all
```

## Health

When `DISPATCHER_ENABLE_HEALTH_SERVER=true`, the service exposes:

- `GET /healthz`
- `GET /readyz`

## Assumptions

- Control plane is stored in Postgres.
- Approved campaigns are already being mirrored into `sendy_campaign_registry`.
- Relay remains the source of truth for identity resolution during send.

## Files

- `src/cli.js`: entrypoint and process bootstrapping
- `src/config.js`: env parsing
- `src/db.js`: PG connection and transactions
- `src/repository.js`: SQL queries used by workers
- `src/preflight.js`: campaign validation rules
- `src/launch-adapter.js`: dry-run and webhook launch adapters
- `src/scheduler.js`: approved -> queued transition
- `src/launcher.js`: queue reservation and launch
- `src/monitor.js`: stale job and worker lease recovery
- `src/health-server.js`: health/readiness server

## Recommended next implementation step

Build the real launch bridge that this dispatcher calls in `webhook` mode, then wire relay logs with `dispatch_id`.

## Phase 2 bridge files

- `src/bridge-server.js`: HTTP bridge that accepts launch requests from dispatcher
- `src/bridge-repository.js`: launch job persistence for bridge requests
- `sql/sendy_launch_bridge.sql`: schema for `control_plane.sendy_launch_jobs`
- `scripts/sendy-launch-wrapper.sh`: local Sendy-side command wrapper
- `docs/phase2-broadcast-engine.md`: rollout for moving broadcast launch ownership
- `docs/sendy-launch-bridge-runbook.md`: bridge deployment and validation runbook

## Overnight prep already included

- `scripts/inspect_sendy.sh`: terminal script to extract Sendy handoff evidence
- `scripts/sendy_handoff_checklist.md`: checklist for tomorrow's integration session
- `sql/traffic_controller_extension.sql`: additive schema for `flow_type` and tenant budgets
