#!/usr/bin/env bash
# Program 11: Trivy rescan of RUNNING image IDs only. No pull-latest. No secrets.
set -euo pipefail
# shellcheck source=/dev/null
source "$(dirname "$0")/program10-lib.sh"

TRIVY="${TRIVY_BIN:-/opt/vizium-trivy/trivy}"
CACHE="${TRIVY_CACHE_DIR:-${RUNNER_TEMP:-/tmp}/vizium-trivy-cache}"
mkdir -p "$CACHE"
export TRIVY_DISABLE_TELEMETRY=true
export TRIVY_CACHE_DIR="$CACHE"

if [[ ! -x "$TRIVY" ]]; then
  echo "trivy_missing path=$TRIVY"
  exit 1
fi

"$TRIVY" --version | head -n 3
echo "telemetry=disabled cache=$CACHE"
"$TRIVY" image --disable-telemetry --download-db-only --timeout 10m

echo "=== running images ==="
docker ps --format '{{.Names}} {{.Image}} {{.ID}} {{.Status}}'

echo "=== trivy running IDs ==="
found=0
for name in supabase-caddy supabase-envoy supabase-auth supabase-storage supabase-rest supabase-pooler supabase-db supabase-edge-functions; do
  if ! docker inspect "$name" >/dev/null 2>&1; then
    echo "missing_container name=$name"
    continue
  fi
  image=$(docker inspect -f '{{.Config.Image}}' "$name")
  image_id=$(docker inspect -f '{{.Image}}' "$name")
  found=$((found + 1))
  echo "SCAN name=$name image=$image image_id=$image_id"
  report="/tmp/program11-trivy-${name}.json"
  "$TRIVY" image --disable-telemetry --skip-db-update --skip-java-db-update \
    --scanners vuln --severity CRITICAL,HIGH --format json \
    --timeout 8m "$image_id" >"$report"
  python3 - "$name" "$image" "$report" <<'PY'
import json, sys
name, image, path = sys.argv[1], sys.argv[2], sys.argv[3]
data = json.load(open(path, encoding="utf-8"))
results = data.get("Results") or []
crit = high = 0
for result in results:
    for vuln in result.get("Vulnerabilities") or []:
        sev = (vuln.get("Severity") or "").upper()
        if sev == "CRITICAL":
            crit += 1
        elif sev == "HIGH":
            high += 1
print(f"TOTAL name={name} image={image} CRITICAL={crit} HIGH={high}")
PY
  rm -f "$report"
done

echo "images_scanned=$found"
if [[ "$found" -lt 6 ]]; then
  echo "too_few_images"
  exit 1
fi
echo "PROGRAM11_IMAGE_SCAN_OK"
