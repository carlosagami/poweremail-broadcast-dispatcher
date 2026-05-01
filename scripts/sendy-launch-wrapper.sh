#!/usr/bin/env bash
set -euo pipefail

: "${LAUNCH_JOB_ID:?LAUNCH_JOB_ID is required}"
: "${DISPATCH_ID:?DISPATCH_ID is required}"
: "${TENANT_KEY:?TENANT_KEY is required}"
: "${SENDY_CAMPAIGN_ID:?SENDY_CAMPAIGN_ID is required}"

SENDY_RELEASE_MODE="${SENDY_RELEASE_MODE:-noop}"
SENDY_RELEASE_LOG="${SENDY_RELEASE_LOG:-/var/log/poweremail-dispatcher-launch.log}"
SENDY_ROOT="${SENDY_ROOT:-/var/www/sendy}"

mkdir -p "$(dirname "$SENDY_RELEASE_LOG")"

log_line() {
  printf '%s launch_job_id=%s dispatch_id=%s tenant_key=%s sendy_campaign_id=%s flow_type=%s mode=%s %s\n' \
    "$(date -Is)" \
    "$LAUNCH_JOB_ID" \
    "$DISPATCH_ID" \
    "$TENANT_KEY" \
    "$SENDY_CAMPAIGN_ID" \
    "${FLOW_TYPE:-broadcast}" \
    "$SENDY_RELEASE_MODE" \
    "${1:-}" >> "$SENDY_RELEASE_LOG"
}

log_line "wrapper_started"

case "$SENDY_RELEASE_MODE" in
  noop)
    log_line "noop_accept"
    ;;
  local-http)
    : "${SENDY_RELEASE_URL:?SENDY_RELEASE_URL is required for local-http mode}"
    if [[ -n "${SENDY_RELEASE_TOKEN:-}" ]]; then
      curl -fsS -X POST "$SENDY_RELEASE_URL" \
        -H "Authorization: Bearer ${SENDY_RELEASE_TOKEN}" \
        -H "Content-Type: application/json" \
        -d "{\"dispatch_id\":\"${DISPATCH_ID}\",\"sendy_campaign_id\":\"${SENDY_CAMPAIGN_ID}\",\"tenant_key\":\"${TENANT_KEY}\",\"flow_type\":\"${FLOW_TYPE:-broadcast}\"}" >/dev/null
    else
      curl -fsS -X POST "$SENDY_RELEASE_URL" \
        -H "Content-Type: application/json" \
        -d "{\"dispatch_id\":\"${DISPATCH_ID}\",\"sendy_campaign_id\":\"${SENDY_CAMPAIGN_ID}\",\"tenant_key\":\"${TENANT_KEY}\",\"flow_type\":\"${FLOW_TYPE:-broadcast}\"}" >/dev/null
    fi
    log_line "local_http_sent"
    ;;
  php-script)
    : "${SENDY_RELEASE_PHP:?SENDY_RELEASE_PHP is required for php-script mode}"
    php "$SENDY_RELEASE_PHP" \
      --dispatch-id "$DISPATCH_ID" \
      --campaign-id "$SENDY_CAMPAIGN_ID" \
      --tenant-key "$TENANT_KEY" \
      --flow-type "${FLOW_TYPE:-broadcast}"
    log_line "php_script_executed"
    ;;
  *)
    log_line "unknown_mode"
    echo "Unsupported SENDY_RELEASE_MODE=$SENDY_RELEASE_MODE" >&2
    exit 1
    ;;
esac

log_line "wrapper_finished"
