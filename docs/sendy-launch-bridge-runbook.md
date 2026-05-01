# Sendy Launch Bridge Runbook

## Goal

Run a minimal bridge that accepts launch requests from the dispatcher and triggers a local Sendy release action.

## Files

- `src/bridge-server.js`
- `src/bridge-repository.js`
- `sql/sendy_launch_bridge.sql`
- `scripts/sendy-launch-wrapper.sh`

## 1. Apply SQL

```bash
psql "$CONTROL_PLANE_DATABASE_URL" -f sql/sendy_launch_bridge.sql
```

## 2. Install the repo on the Sendy host

```bash
mkdir -p /opt/poweremail-dispatcher
cd /opt/poweremail-dispatcher
npm install --omit=dev
```

## 3. Bridge environment

Create `.env` with:

```env
CONTROL_PLANE_DATABASE_URL=postgres://...
DISPATCHER_WORKER_ID=sendy-bridge-01
BRIDGE_PORT=8082
BRIDGE_TOKEN=<shared-secret>
BRIDGE_MODE=dry-run
BRIDGE_RELEASE_COMMAND=/opt/poweremail-dispatcher/scripts/sendy-launch-wrapper.sh
BRIDGE_RELEASE_TIMEOUT_MS=30000
SENDY_RELEASE_MODE=noop
SENDY_RELEASE_LOG=/var/log/poweremail-dispatcher-launch.log
SENDY_ROOT=/var/www/sendy
```

## 4. Start the bridge

```bash
npm run start:bridge
```

Health checks:

```bash
curl http://127.0.0.1:8082/healthz
curl http://127.0.0.1:8082/readyz
```

## 5. Dispatcher integration

Dispatcher must point to the bridge:

```env
DISPATCHER_LAUNCH_MODE=webhook
DISPATCHER_LAUNCH_WEBHOOK_URL=http://127.0.0.1:8082/launch
DISPATCHER_LAUNCH_WEBHOOK_TOKEN=<shared-secret>
```

## 6. Dry-run launch test

```bash
curl -X POST http://127.0.0.1:8082/launch \
  -H "Authorization: Bearer <shared-secret>" \
  -H "Content-Type: application/json" \
  -d '{
    "dispatch_id": 9001,
    "dispatch_campaign_id": 9001,
    "tenant_id": 1,
    "tenant_key": "shopology",
    "sendy_campaign_id": 332,
    "flow_type": "broadcast",
    "source_system": "sendy",
    "source_object_id": "campaign:332",
    "expected_domain": "shopologymail.com",
    "subject": "Pilot campaign"
  }'
```

Expected result:

- HTTP `202`
- row in `control_plane.sendy_launch_jobs`
- bridge log line `bridge.launch.accepted`

## 7. Switch to command mode

Set:

```env
BRIDGE_MODE=command
SENDY_RELEASE_MODE=noop
```

Now the bridge will execute the wrapper and still avoid touching Sendy.

## 8. Turn on real release mode

Choose one:

- `SENDY_RELEASE_MODE=local-http`
- `SENDY_RELEASE_MODE=php-script`

You must provide the local endpoint or PHP script path that releases a single Sendy campaign.

## 9. Auditing

Inspect launch jobs:

```sql
SELECT
  launch_job_id,
  dispatch_id,
  tenant_key,
  sendy_campaign_id,
  launch_state,
  accepted_at,
  triggered_at,
  failed_at
FROM control_plane.sendy_launch_jobs
ORDER BY launch_job_id DESC
LIMIT 50;
```

Inspect wrapper logs:

```bash
tail -f /var/log/poweremail-dispatcher-launch.log
```

## 10. Rollback

### Soft rollback

- set `DISPATCHER_LAUNCH_MODE=dry-run`
- keep bridge up for auditing only

### Hard rollback

- stop bridge
- revert Sendy-side release change
- fall back to native Sendy launch path
