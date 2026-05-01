# Phase 2 Broadcast Engine

This phase moves `broadcast` launch ownership out of Sendy's native scheduler and into PowerEmail's dispatcher.

## What changes in Phase 2

- Sendy remains the editorial UI where operators create and approve campaigns.
- `control_plane.sendy_campaign_registry` becomes the launch registry for campaigns that are ready to dispatch.
- The dispatcher scheduler moves campaigns from `approved` to `queued`.
- The dispatcher launcher decides when a tenant is allowed to launch a campaign.
- A Sendy bridge receives the launch request and triggers the local Sendy release action.

## What does not change yet

- Sendy still renders recipients and sends through the existing relay path.
- `drip` stays on the message-level controller path until broadcast handoff is stable.
- The current `observe_only` controller remains in place as a safety layer for both flows.

## Target sequence

1. Operator approves a Sendy campaign.
2. A sync job writes or updates the campaign in `control_plane.sendy_campaign_registry`.
3. Dispatcher scheduler validates tenant state and creates a queue row.
4. Dispatcher launcher reserves the queue row and posts to the bridge.
5. Bridge records a `sendy_launch_job` and executes a local release command on the Sendy host.
6. The local release command starts the Sendy-side handoff routine for that campaign only.
7. Traffic controller still observes or enforces per-message capacity while the campaign runs.

## Required rollout pieces

### 1. Registry sync

You need a sync job that writes these fields into `control_plane.sendy_campaign_registry`:

- `tenant_id`
- `tenant_key`
- `sendy_campaign_id`
- `sendy_campaign_name`
- `subject`
- `from_email`
- `reply_to`
- `expected_domain`
- `flow_type='broadcast'`
- `source_system='sendy'`
- `source_object_id`
- `requested_schedule_at`
- `campaign_state='approved'`

### 2. Dispatcher schema

Apply:

- `sql/dispatcher_schema.sql`
- `sql/traffic_controller_extension.sql`
- `sql/sendy_launch_bridge.sql`

### 3. Bridge deployment

Deploy the bridge close to Sendy, preferably on the Sendy host or a network-adjacent host. The bridge is started with:

```bash
npm run start:bridge
```

### 4. Dispatcher webhook mode

Set:

```env
DISPATCHER_LAUNCH_MODE=webhook
DISPATCHER_LAUNCH_WEBHOOK_URL=http://SENDY_HOST_OR_INTERNAL_DNS:8082/launch
DISPATCHER_LAUNCH_WEBHOOK_TOKEN=<shared-secret>
```

### 5. Bridge release command

Set:

```env
BRIDGE_MODE=command
BRIDGE_TOKEN=<shared-secret>
BRIDGE_RELEASE_COMMAND=/opt/poweremail-dispatcher/scripts/sendy-launch-wrapper.sh
```

### 6. Sendy release seam

The wrapper supports three modes:

- `noop`: accept and log only
- `local-http`: call a local HTTP endpoint on the Sendy host
- `php-script`: execute a local PHP handoff script

The exact Sendy release command is the only seam that remains installation-specific.

## Recommended rollout

### Stage A

- Keep current controller in `observe_only`.
- Start dispatcher in `dry-run`.
- Start bridge in `dry-run`.
- Confirm launch jobs are written without touching Sendy.

### Stage B

- Switch dispatcher to `webhook`.
- Keep bridge in `dry-run`.
- Confirm queue rows produce bridge launch jobs.

### Stage C

- Turn bridge to `command`.
- Use `SENDY_RELEASE_MODE=noop`.
- Confirm the wrapper is executed on the Sendy host.

### Stage D

- Implement the exact local Sendy release command.
- Test one pilot campaign for `shopology`.

### Stage E

- Pilot two tenants at the same time.
- Validate there is no cross-tenant contamination in sender, alias, domain, MAIL FROM, or SES identity.

## No-Go conditions

- Dispatcher queue launches the wrong tenant campaign.
- Bridge accepts a launch but cannot map the command to a single Sendy campaign.
- Sendy release path bypasses the bridge and still auto-starts globally.
- Traffic controller shows tenant resolution mismatches.

## Exit condition for Phase 2

Broadcast launch ownership is considered moved when:

- campaign approval is mirrored into the registry,
- dispatcher launches are visible in `sendy_launch_jobs`,
- bridge executes the release command,
- traffic events show the correct tenant during real campaign traffic,
- and two pilot tenants can launch without waiting on a single global Sendy bottleneck.
