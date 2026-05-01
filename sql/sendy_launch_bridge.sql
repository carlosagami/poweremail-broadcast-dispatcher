BEGIN;

CREATE TABLE IF NOT EXISTS control_plane.sendy_launch_jobs (
  launch_job_id        bigserial PRIMARY KEY,
  dispatch_id          bigint NOT NULL
                      REFERENCES control_plane.campaign_dispatch_queue(dispatch_id) ON DELETE CASCADE,
  dispatch_campaign_id bigint
                      REFERENCES control_plane.sendy_campaign_registry(dispatch_campaign_id) ON DELETE SET NULL,
  tenant_id            bigint NOT NULL
                      REFERENCES control_plane.tenants(tenant_id) ON DELETE CASCADE,
  tenant_key           text NOT NULL,
  sendy_campaign_id    bigint NOT NULL,
  flow_type            text NOT NULL CHECK (flow_type IN ('broadcast', 'drip')),
  source_system        text,
  source_object_id     text,
  expected_domain      text,
  subject              text,
  launch_state         text NOT NULL DEFAULT 'accepted'
                      CHECK (launch_state IN ('accepted', 'triggered', 'completed', 'failed', 'cancelled')),
  accepted_at          timestamptz NOT NULL DEFAULT now(),
  triggered_at         timestamptz,
  completed_at         timestamptz,
  failed_at            timestamptz,
  bridge_worker_id     text,
  release_command      text,
  release_exit_code    integer,
  release_stdout       text,
  release_stderr       text,
  payload_json         jsonb NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sendy_launch_jobs_dispatch
  ON control_plane.sendy_launch_jobs (dispatch_id);

CREATE INDEX IF NOT EXISTS idx_sendy_launch_jobs_state
  ON control_plane.sendy_launch_jobs (launch_state, accepted_at DESC);

CREATE INDEX IF NOT EXISTS idx_sendy_launch_jobs_tenant
  ON control_plane.sendy_launch_jobs (tenant_id, launch_state, accepted_at DESC);

COMMIT;
