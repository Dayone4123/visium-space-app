#!/usr/bin/env bash
# Program 10 archive repair. No xtrace. No secret echo. No job id in argv.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/program10-lib.sh"

CONFIRM_PHRASE="CONFIRM PROJECT DELETION ARCHIVE REPAIR"
ATTESTATION="${PROGRAM10_REPAIR_ATTESTATION:-/var/lib/vizium/project-deletion-archive-repair.attestation}"
ROOT_JOB_DIR="${PROGRAM10_REPAIR_JOB_DIR:-/var/lib/vizium/project-deletion-archive-repair}"
ROOT_JOB="${PROGRAM10_REPAIR_JOB_PATH:-$ROOT_JOB_DIR/job-id}"
job_file=""
stage=""
attestation_copy=""
safe_out=""
safe_err=""
publish_tmp=""
mutation_flag=""
mutation_started=0
expire_files=0

as_root() {
  if [[ "${PROGRAM10_REPAIR_HOST_ROOT:-}" == "local" ]]; then
    "$@"
    return
  fi
  host_root "$@"
}

cleanup_files() {
  if [[ -n "$job_file" ]]; then rm -f "$job_file"; fi
  if [[ -n "$stage" ]]; then rm -f "$stage"; fi
  if [[ -n "$attestation_copy" ]]; then rm -f "$attestation_copy"; fi
  if [[ -n "$safe_out" ]]; then rm -f "$safe_out"; fi
  if [[ -n "$safe_err" ]]; then rm -f "$safe_err"; fi
  if [[ -n "$mutation_flag" ]]; then rm -f "$mutation_flag"; fi
  if [[ -n "$publish_tmp" ]]; then as_root rm -f "$publish_tmp" >/dev/null 2>&1 || true; fi
  if [[ "$expire_files" -eq 1 || "$mutation_started" -eq 1 ]]; then
    if [[ -n "$ROOT_JOB" ]]; then as_root rm -f "$ROOT_JOB" >/dev/null 2>&1 || true; fi
    if [[ -n "$ATTESTATION" ]]; then as_root rm -f "$ATTESTATION" >/dev/null 2>&1 || true; fi
  fi
}

cleanup() {
  status=$?
  cleanup_files
  exit "$status"
}

root_object_code() {
  local path="$1" label="$2" expect_mode="$3" max_age="${4:-}"
  local owner="${PROGRAM10_REPAIR_FILE_UID:-0}"
  if as_root test -L "$path"; then
    printf '%s\n' "${label}_TYPE"
    return 2
  fi
  if [[ "$expect_mode" == "700" ]]; then
    if ! as_root test -d "$path"; then
      printf '%s\n' "${label}_MISSING"
      return 2
    fi
  else
    if ! as_root test -e "$path"; then
      printf '%s\n' "${label}_MISSING"
      return 2
    fi
    if ! as_root test -f "$path"; then
      printf '%s\n' "${label}_TYPE"
      return 2
    fi
  fi
  local mode uid
  mode="$(as_root stat -c '%a' "$path" 2>/dev/null || true)"
  uid="$(as_root stat -c '%u' "$path" 2>/dev/null || true)"
  if [[ "$mode" != "$expect_mode" ]]; then
    printf '%s\n' "${label}_MODE"
    return 2
  fi
  if [[ "$uid" != "$owner" ]]; then
    printf '%s\n' "${label}_OWNER"
    return 2
  fi
  if [[ -n "$max_age" ]]; then
    local mtime age
    mtime="$(as_root stat -c '%Y' "$path" 2>/dev/null || true)"
    age="$(( $(date +%s) - mtime ))"
    if [[ "$age" -lt 0 || "$age" -gt "$max_age" ]]; then
      expire_files=1
      printf '%s\n' "${label}_EXPIRED"
      return 2
    fi
  fi
  return 0
}

publish_root_file() {
  local src="$1" dest="$2" label="$3"
  local dir base tmp owner
  dir="$(dirname "$dest")"
  base="$(basename "$dest")"
  owner="${PROGRAM10_REPAIR_FILE_UID:-0}"
  umask 077
  if as_root test -L "$dir"; then
    printf '%s\n' "JOB_DIR_TYPE"
    return 2
  fi
  if ! as_root test -d "$dir"; then
    if [[ "$owner" == "0" ]]; then
      as_root install -d -m 700 -o root -g root "$dir"
    else
      as_root install -d -m 700 "$dir"
    fi
  fi
  if [[ "$label" == "JOB_FILE" ]]; then
    if ! root_object_code "$dir" JOB_DIR 700; then
      return 2
    fi
  fi
  tmp="$(as_root mktemp -p "$dir" ".${base}.XXXXXX")"
  publish_tmp="$tmp"
  as_root sh -c 'umask 077; cat > "$1"' sh "$tmp" <"$src"
  if [[ "$owner" == "0" ]]; then
    as_root chown 0:0 "$tmp"
  else
    as_root chown "$owner" "$tmp"
  fi
  as_root chmod 600 "$tmp"
  as_root mv -T "$tmp" "$dest"
  publish_tmp=""
  if ! root_object_code "$dest" "$label" 600; then
    as_root rm -f "$dest"
    return 2
  fi
  return 0
}

assert_attestation_mode() {
  [[ "$1" == "600 0" ]]
}

require_node() {
  if ! command -v node >/dev/null 2>&1; then
    echo "NODE_MISSING"
    return 2
  fi
  local major
  major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)"
  if [[ "$major" != "20" ]]; then
    echo "NODE_VERSION"
    return 2
  fi
  echo "NODE_MAJOR=20"
}

self_test() {
  if grep -nE '^[[:space:]]*set[[:space:]]+.*-x([[:space:]]|$)' "$0" >/dev/null; then
    echo "SELFTEST_FAIL set_x"
    exit 1
  fi
  if ! grep -n 'set -euo pipefail' "$0" >/dev/null; then
    echo "SELFTEST_FAIL nounset"
    exit 1
  fi
  if ! assert_attestation_mode "600 0"; then
    echo "SELFTEST_FAIL mode"
    exit 1
  fi
  if assert_attestation_mode "644 0"; then
    echo "SELFTEST_FAIL mode_loose"
    exit 1
  fi
  success_file="$(mktemp)"
  fail_file="$(mktemp)"
  bash -c 'set -euo pipefail; f="$1"; trap "rm -f \"\$f\"" EXIT; printf hidden > "$f"; exit 0' bash "$success_file"
  bash -c 'set -euo pipefail; f="$1"; trap "rm -f \"\$f\"" EXIT; printf hidden > "$f"; exit 1' bash "$fail_file" || true
  if [[ -e "$success_file" || -e "$fail_file" ]]; then
    echo "SELFTEST_FAIL trap"
    exit 1
  fi
  mode_dir="$(mktemp -d)"
  chmod 700 "$mode_dir"
  mode_file="$mode_dir/job-id"
  printf x >"$mode_file"
  chmod 600 "$mode_file"
  if [[ "$(stat -c '%a' "$mode_dir")" != "700" || "$(stat -c '%a' "$mode_file")" != "600" ]]; then
    echo "SELFTEST_FAIL file_mode"
    exit 1
  fi
  rm -rf "$mode_dir"
  empty_bin="$(mktemp -d)"
  sentinel="$(mktemp -d)"
  set +e
  missing_out="$(PATH="$empty_bin" require_node 2>/dev/null)"
  missing_rc=$?
  set -e
  if [[ "$missing_rc" -ne 2 || "$missing_out" != "NODE_MISSING" ]]; then
    echo "SELFTEST_FAIL node_missing"
    exit 1
  fi
  if [[ -e "$sentinel/job-id" || -e "$sentinel/attestation" ]]; then
    echo "SELFTEST_FAIL node_missing_files"
    exit 1
  fi
  model="$(mktemp -d)"
  set +e
  bash -c '
    require_node() { echo NODE_MISSING; return 2; }
    sentinel="$1"
    if ! require_node; then
      exit 2
    fi
    printf secret >"$sentinel/job-id"
    printf secret >"$sentinel/attestation"
  ' bash "$model" >/dev/null
  model_rc=$?
  set -e
  if [[ "$model_rc" -ne 2 || -e "$model/job-id" || -e "$model/attestation" ]]; then
    echo "SELFTEST_FAIL node_model"
    exit 1
  fi
  fake="$(mktemp -d)"
  printf '%s\n' '#!/bin/sh' 'printf "%s\n" "20"' >"$fake/node"
  chmod 700 "$fake/node"
  present_out="$(PATH="$fake" require_node)"
  if [[ "$present_out" != "NODE_MAJOR=20" ]]; then
    echo "SELFTEST_FAIL node_present"
    exit 1
  fi
  printf '%s\n' '#!/bin/sh' 'printf "%s\n" "18"' >"$fake/node"
  set +e
  wrong_out="$(PATH="$fake" require_node 2>/dev/null)"
  wrong_rc=$?
  set -e
  if [[ "$wrong_rc" -ne 2 || "$wrong_out" != "NODE_VERSION" ]]; then
    echo "SELFTEST_FAIL node_version"
    exit 1
  fi
  rm -rf "$empty_bin" "$sentinel" "$model" "$fake"
  confirm_line="$(grep -n 'echo "CONFIRM_REJECTED"' "$0" | head -n1 | cut -d: -f1)"
  trap_line="$(grep -n 'trap cleanup EXIT' "$0" | head -n1 | cut -d: -f1)"
  if [[ -z "$confirm_line" || -z "$trap_line" || "$confirm_line" -ge "$trap_line" ]]; then
    echo "SELFTEST_FAIL confirm_before_trap"
    exit 1
  fi
  export PROGRAM10_REPAIR_HOST_ROOT=local
  export PROGRAM10_REPAIR_FILE_UID="$(id -u)"
  fixture="$(mktemp -d)"
  ROOT_JOB="$fixture/dir/job-id"
  ATTESTATION="$fixture/attestation"
  mkdir -p "$fixture/dir"
  chmod 755 "$fixture/dir"
  dir_code="$(root_object_code "$fixture/dir" JOB_DIR 700 || true)"
  if [[ "$dir_code" != "JOB_DIR_MODE" || "$(stat -c '%a' "$fixture/dir")" != "755" ]]; then
    echo "SELFTEST_FAIL dir_mode"
    exit 1
  fi
  chmod 700 "$fixture/dir"
  printf 'x' >"$ROOT_JOB"
  chmod 644 "$ROOT_JOB"
  mode_code="$(root_object_code "$ROOT_JOB" JOB_FILE 600 || true)"
  if [[ "$mode_code" != "JOB_FILE_MODE" || "$(stat -c '%a' "$ROOT_JOB")" != "644" ]]; then
    echo "SELFTEST_FAIL file_mode_kept"
    exit 1
  fi
  chmod 600 "$ROOT_JOB"
  saved_uid="$PROGRAM10_REPAIR_FILE_UID"
  if [[ "$(id -u)" -eq 0 ]]; then
    chown 65534 "$ROOT_JOB"
  fi
  PROGRAM10_REPAIR_FILE_UID=0
  owner_code="$(root_object_code "$ROOT_JOB" JOB_FILE 600 || true)"
  PROGRAM10_REPAIR_FILE_UID="$saved_uid"
  if [[ "$(id -u)" -eq 0 ]]; then
    chown 0 "$ROOT_JOB"
  fi
  if [[ "$owner_code" != "JOB_FILE_OWNER" || "$(stat -c '%a' "$ROOT_JOB")" != "600" ]]; then
    echo "SELFTEST_FAIL owner"
    exit 1
  fi
  printf 'body' >"$fixture/target"
  ln -s "$fixture/target" "$fixture/link"
  link_code="$(root_object_code "$fixture/link" ATTESTATION 600 || true)"
  if [[ "$link_code" != "ATTESTATION_TYPE" || "$(cat "$fixture/target")" != "body" ]]; then
    echo "SELFTEST_FAIL symlink"
    exit 1
  fi
  missing_code="$(root_object_code "$fixture/missing" ATTESTATION 600 || true)"
  if [[ "$missing_code" != "ATTESTATION_MISSING" || -e "$fixture/missing" ]]; then
    echo "SELFTEST_FAIL missing"
    exit 1
  fi
  chmod 600 "$ROOT_JOB"
  touch -d '45 minutes ago' "$ROOT_JOB"
  expire_files=0
  set +e
  root_object_code "$ROOT_JOB" JOB_FILE 600 1800 >"$fixture/expired-out"
  set -e
  expired_code="$(cat "$fixture/expired-out")"
  if [[ "$expired_code" != "JOB_FILE_EXPIRED" || "$expire_files" -ne 1 || ! -f "$ROOT_JOB" ]]; then
    echo "SELFTEST_FAIL expired"
    exit 1
  fi
  ATTESTATION="$fixture/expired-attestation"
  printf 'old' >"$ATTESTATION"
  cleanup_files
  if [[ -e "$ROOT_JOB" || -e "$ATTESTATION" ]]; then
    echo "SELFTEST_FAIL expired_cleanup"
    exit 1
  fi
  expire_files=0
  mkdir -p "$fixture/ok"
  chmod 700 "$fixture/ok"
  printf 'ok' >"$fixture/ok/job-id"
  chmod 600 "$fixture/ok/job-id"
  if ! root_object_code "$fixture/ok" JOB_DIR 700 || ! root_object_code "$fixture/ok/job-id" JOB_FILE 600 1800; then
    echo "SELFTEST_FAIL good_mode"
    exit 1
  fi
  ROOT_JOB="$fixture/keep-job"
  ATTESTATION="$fixture/keep-att"
  printf 'keep' >"$ROOT_JOB"
  printf 'keep' >"$ATTESTATION"
  mutation_started=0
  expire_files=0
  cleanup_files
  if [[ ! -f "$ROOT_JOB" || ! -f "$ATTESTATION" ]]; then
    echo "SELFTEST_FAIL pre_mutation_cleanup"
    exit 1
  fi
  mutation_started=1
  cleanup_files
  if [[ -e "$ROOT_JOB" || -e "$ATTESTATION" ]]; then
    echo "SELFTEST_FAIL mutation_cleanup"
    exit 1
  fi
  mutation_started=0
  src="$(mktemp)"
  printf 'payload' >"$src"
  dest_dir="$(mktemp -d)"
  chmod 700 "$dest_dir"
  target="$(mktemp)"
  printf 'target-body' >"$target"
  link="$dest_dir/linked"
  ln -s "$target" "$link"
  if ! publish_root_file "$src" "$link" ATTESTATION; then
    echo "SELFTEST_FAIL atomic"
    exit 1
  fi
  if [[ -L "$link" || "$(stat -c '%a' "$link")" != "600" || "$(cat "$link")" != "payload" || "$(cat "$target")" != "target-body" ]]; then
    echo "SELFTEST_FAIL atomic_result"
    exit 1
  fi
  if compgen -G "$dest_dir/.linked.*" >/dev/null; then
    echo "SELFTEST_FAIL atomic_tmp"
    exit 1
  fi
  raw_id="cccccccc-cccc-4ccc-8ccc-cccccccccccc"
  printf '%s' "$raw_id" >"$fixture/ok/job-id"
  chmod 600 "$fixture/ok/job-id"
  leak="$(root_object_code "$fixture/ok/job-id" JOB_FILE 600 1800 || true)"
  if [[ "$leak" == *"$raw_id"* || "$leak" == *jobs/* ]]; then
    echo "SELFTEST_FAIL id_leak"
    exit 1
  fi
  rm -rf "$fixture" "$src" "$dest_dir" "$target"
  unset PROGRAM10_REPAIR_HOST_ROOT
  echo "NODE_MODEL_OK"
  echo "PROGRAM10_REPAIR_SELFTEST_OK"
}

if [[ "${1:-}" == "--self-test" ]]; then
  self_test
  exit 0
fi

actor="$(id -un)"
if [[ "$(id -u)" -ne 0 && "$actor" != "github-runner" ]]; then
  echo "ACTOR_REJECTED"
  exit 2
fi
if [[ "${GITHUB_REF:-}" != "refs/heads/main" ]]; then
  echo "REF_REJECTED"
  exit 2
fi

mode="${PROGRAM10_REPAIR_MODE:-}"
case "$mode" in
  dry-run|apply|discover-dry-run) ;;
  *)
    echo "MODE_REJECTED"
    exit 2
    ;;
esac

if [[ "$mode" == "apply" && "${PROGRAM10_REPAIR_CONFIRM:-}" != "$CONFIRM_PHRASE" ]]; then
  echo "CONFIRM_REJECTED"
  exit 2
fi

trap cleanup EXIT

head_sha="$(git rev-parse HEAD)"
if [[ -z "${GITHUB_SHA:-}" || "$head_sha" != "$GITHUB_SHA" ]]; then
  echo "SHA_MISMATCH"
  exit 2
fi
work_hash="$(git hash-object scripts/project-deletion-archive-repair.mjs)"
committed_hash="$(git rev-parse "HEAD:scripts/project-deletion-archive-repair.mjs")"
wrapper_hash="$(git hash-object .github/scripts/program10-archive-repair.mjs)"
wrapper_committed="$(git rev-parse "HEAD:.github/scripts/program10-archive-repair.mjs")"
if [[ "$work_hash" != "$committed_hash" || "$wrapper_hash" != "$wrapper_committed" ]]; then
  echo "SCRIPT_MISMATCH"
  exit 2
fi
echo "SHA_OK"

backup_state="$(systemctl is-active vizium-backup.service 2>/dev/null || true)"
restore_state="$(systemctl is-active vizium-restore-test.service 2>/dev/null || true)"
workers="$(ps -eo comm= | awk '$0=="Runner.Worker"{n++} END{print n+0}')"
deploy_state="inactive"
if [[ -n "${GITHUB_TOKEN:-}" && -n "${GITHUB_REPOSITORY:-}" && -n "${GITHUB_RUN_ID:-}" ]]; then
  busy_file="$(mktemp)"
  busy_code="$(curl -sS -o "$busy_file" -w '%{http_code}' --max-time 20 \
    -H "Authorization: Bearer ${GITHUB_TOKEN}" \
    -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/runs?per_page=20&status=in_progress" || true)"
  if [[ "$busy_code" == "200" ]]; then
    set +e
    node -e '
      const fs = require("fs");
      const runId = process.env.GITHUB_RUN_ID;
      const body = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const blocked = new Set([
        "Deploy UI to VPS",
        "Emergency backup (VPS env only)",
        "Backup systemd setup",
        "Program 10 operations audit",
      ]);
      const hit = (body.workflow_runs || []).some((run) => blocked.has(run.name) && String(run.id) !== runId);
      process.exit(hit ? 3 : 0);
    ' "$busy_file"
    busy_rc=$?
    set -e
    if [[ "$busy_rc" -eq 3 ]]; then
      deploy_state="active"
    fi
  fi
  rm -f "$busy_file"
  unset GITHUB_TOKEN
fi
case "$backup_state" in
  active|activating) echo "BUSY_BACKUP"; exit 2 ;;
esac
case "$restore_state" in
  active|activating) echo "BUSY_RESTORE"; exit 2 ;;
esac
if [[ "$deploy_state" == "active" || "$workers" -gt 1 ]]; then
  echo "BUSY_DEPLOY"
  exit 2
fi
echo "IDLE_OK"

disk_pct="$(df -P / | awk 'NR==2{gsub("%","",$5); print $5}')"
inode_pct="$(df -Pi / | awk 'NR==2{gsub("%","",$5); print $5}')"
echo "root_disk_pct=${disk_pct}"
echo "root_inode_pct=${inode_pct}"
[[ "${disk_pct}" -lt 85 && "${inode_pct}" -lt 85 ]]
latest="$(find /var/backups/vizium -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@\n' 2>/dev/null | sort -n | tail -n1 || true)"
[[ -n "$latest" ]]
backup_age="$(awk -v now="$(date +%s)" -v t="$latest" 'BEGIN{printf "%d", now-t}')"
echo "backup_age_seconds=${backup_age}"
[[ "$backup_age" -le 129600 ]]
for pattern in '(^|-)db($|-)' '(^|-)auth($|-)' '(^|-)rest($|-)' '(^|-)storage($|-)' 'edge-functions|^functions$|supabase-functions' '(^|-)envoy($|-)' '(^|-)pooler($|-)|supavisor'; do
  name="$(docker ps --format '{{.Names}}' | grep -Ei "$pattern" | head -n1 || true)"
  [[ -n "$name" ]]
  echo "container_up=${name}"
  [[ "$(docker inspect -f '{{.State.Running}}' "$name")" == "true" ]]
done
expiry="$(echo | openssl s_client -servername vizium-space.ru -connect vizium-space.ru:443 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
[[ -n "$expiry" ]]
exp_epoch="$(date -d "$expiry" +%s)"
cert_days="$(( (exp_epoch - $(date +%s)) / 86400 ))"
echo "cert_days_remaining=${cert_days}"
[[ "$cert_days" -ge 14 ]]
echo "READINESS_OK"
if ! require_node; then
  exit 2
fi

umask 077
if [[ "$mode" == "discover-dry-run" ]]; then
  unset PROGRAM10_REPAIR_JOB_ID
  job_file="$(mktemp)"
  chmod 600 "$job_file"
elif [[ "$mode" == "apply" && -z "${PROGRAM10_REPAIR_JOB_ID:-}" ]]; then
  unset PROGRAM10_REPAIR_JOB_ID
  if ! root_object_code "$ROOT_JOB_DIR" JOB_DIR 700; then
    exit 2
  fi
  if ! root_object_code "$ROOT_JOB" JOB_FILE 600 1800; then
    exit 2
  fi
  job_file="$(mktemp)"
  chmod 600 "$job_file"
  as_root cat "$ROOT_JOB" >"$job_file"
  chmod 600 "$job_file"
  export PROGRAM10_REPAIR_DISCOVERED=yes
else
  secret="${PROGRAM10_REPAIR_JOB_ID:-}"
  unset PROGRAM10_REPAIR_JOB_ID
  if [[ -z "$secret" ]]; then
    echo "JOB_SECRET_MISSING"
    exit 2
  fi
  job_file="$(mktemp)"
  chmod 600 "$job_file"
  printf '%s' "$secret" >"$job_file"
  secret=""
  unset secret
fi

if [[ "$mode" == "apply" ]]; then
  if ! root_object_code "$ATTESTATION" ATTESTATION 600 1800; then
    exit 2
  fi
  attestation_copy="$(mktemp)"
  chmod 600 "$attestation_copy"
  as_root cat "$ATTESTATION" >"$attestation_copy"
  chmod 600 "$attestation_copy"
fi

stage="$(mktemp)"
chmod 600 "$stage"
safe_out="$(mktemp)"
safe_err="$(mktemp)"
chmod 600 "$safe_out" "$safe_err"
export PROGRAM10_REPAIR_JOB_FILE="$job_file"
export PROGRAM10_REPAIR_ATTESTATION_STAGE="$stage"
export PROGRAM10_REPAIR_ATTESTATION_FILE="${attestation_copy:-}"
if [[ "$mode" == "apply" ]]; then
  mutation_flag="$(mktemp)"
  chmod 600 "$mutation_flag"
  export PROGRAM10_REPAIR_MUTATION_FLAG="$mutation_flag"
fi
set +e
node "$HERE/program10-archive-repair.mjs" >"$safe_out" 2>"$safe_err"
node_status=$?
set -e
if [[ -n "$mutation_flag" && -s "$mutation_flag" ]]; then
  mutation_started=1
fi
if grep -E -q '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|jobs/' "$safe_out" "$safe_err"; then
  rm -f "$safe_out" "$safe_err"
  safe_out=""
  safe_err=""
  echo "OUTPUT_REJECTED"
  exit 2
fi
cat "$safe_out"
if [[ -s "$safe_err" ]]; then
  cat "$safe_err" >&2
fi
rm -f "$safe_out" "$safe_err"
safe_out=""
safe_err=""
if [[ "$node_status" -ne 0 ]]; then
  exit "$node_status"
fi
if [[ "$mode" == "discover-dry-run" ]]; then
  if ! publish_root_file "$job_file" "$ROOT_JOB" JOB_FILE; then
    exit 2
  fi
fi
if [[ "$mode" == "dry-run" || "$mode" == "discover-dry-run" ]]; then
  if ! publish_root_file "$stage" "$ATTESTATION" ATTESTATION; then
    if [[ "$mode" == "discover-dry-run" ]]; then
      as_root rm -f "$ROOT_JOB"
    fi
    exit 2
  fi
  echo "ATTESTATION_WRITTEN"
fi
if [[ "$mode" == "discover-dry-run" ]]; then
  echo "DISCOVER_UNIQUE"
  echo "JOB_FILE_KEPT"
fi
if [[ "$mode" == "apply" ]]; then
  mutation_started=1
  as_root rm -f "$ROOT_JOB" "$ATTESTATION"
  if as_root test -e "$ROOT_JOB" || as_root test -L "$ROOT_JOB" || as_root test -e "$ATTESTATION" || as_root test -L "$ATTESTATION"; then
    echo "CLEANUP_FAILED"
    exit 2
  fi
  echo "JOB_FILE_REMOVED"
  echo "ATTESTATION_REMOVED"
fi
ui_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 https://vizium-space.ru/ || true)"
echo "ui_status=${ui_code}"
