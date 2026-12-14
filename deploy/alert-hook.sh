#!/bin/sh
# ADR-0065: minimal alert hook for failed isekai units.
#
# Invoked by isekai-alert@.service with the failed unit name as $1, e.g.
#   /bin/sh /opt/isekai/deploy/alert-hook.sh isekai-health.service
# Logs one line to stderr (captured by journald) and, when
# ISEKAI_ALERT_WEBHOOK is set in /etc/isekai/alert.env, POSTs a short
# {"text": "..."} JSON body (Slack-compatible incoming-webhook shape) with a
# 5 second timeout. The hook always exits 0 so the alert unit itself does not
# fail and trigger another alert.
set -u

unit="${1:-unknown}"
stamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
message="isekai alert: unit=${unit} failed at ${stamp}"

echo "${message}" >&2

if [ -n "${ISEKAI_ALERT_WEBHOOK:-}" ]; then
  if command -v curl >/dev/null 2>&1; then
    payload="{\"text\":\"${message}\"}"
    if ! curl -fsS -m 5 -X POST -H 'Content-Type: application/json' \
      --data "${payload}" "${ISEKAI_ALERT_WEBHOOK}" >/dev/null; then
      echo "isekai alert: webhook POST failed for ${unit}" >&2
    fi
  else
    echo "isekai alert: curl not installed; webhook skipped for ${unit}" >&2
  fi
fi

exit 0
