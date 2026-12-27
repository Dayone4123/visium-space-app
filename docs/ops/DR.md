# VIZIUM disaster recovery runbook

Operational procedure. **No credentials.** Launch remains NO-GO until the LEGAL / RKN
blockers A–E in [`LAUNCH_EXECUTION_PLAN.md`](LAUNCH_EXECUTION_PLAN.md) are closed.
Do not restore over production.

## Order of operations

1. Confirm the failure class (UI only / API / DB / Storage / host / firewall / cert).
2. Prefer the smallest recovery: process restart → container restart → UI rollback →
   isolated restore proof → production restore.
3. Take a new encrypted backup **before** any destructive step if the host still runs.
4. Never point `RESTORE_DATABASE_URL` at production. Isolated restore only:
   `RESTORE_TARGET=isolated-container`.
5. After host recovery: check `https://vizium-space.ru/` (200), CSP starts with
   `default-src 'self'`, Auth health, REST rejects invalid JWT, Storage private objects
   stay 400 without a signed URL.

## VPS destroyed

1. Provision a new Timeweb VPS in the same region as the current host.
2. Restore OS hardening from tracked scripts (`scripts/vps-harden-*.py/sh`, Caddy,
   Envoy, iptables unit).
3. Decrypt latest `backup-*.sql.enc` and `backup-*.storage.tar.gz.enc` from
   Timeweb Object Storage (`s3.twcstorage.ru`) using `/etc/vizium/backup.env`
   recovered from the secret store (VPS file is not in Git).
4. Restore SQL into a **new** Postgres, Storage archive into a **new** volume.
   Replay Git migrations after the dump timestamp (nightly dump may predate
   same-day security SQL). Isolated restore must not target database `postgres`.
   Download the newest authenticated `deletion-tombstones/*.manifest.json`,
   verify its HMAC, ciphertext hash and cutoff time, then decrypt the referenced
   `.ndjson.enc`. Apply it with `reapply_deletion_tombstones` and remove the
   listed Storage objects before any cutover. Missing, stale or failed tombstone
   verification/replay is a mandatory STOP.
5. Recreate Edge functions from the Git commit that matches the intended SQL.
6. Point DNS only after health checks pass.

Secrets are **not** in Git. Recovery source is the VPS `/etc/vizium/backup.env`
plus whatever offline copy the operator keeps. If both the VPS and that copy are
gone, ciphertext backups cannot be decrypted.

## Database corrupted

1. Do not repair in place if the dump is newer and verified.
2. Run isolated restore (`program10-restore-isolated.sh`) against the latest
   ciphertext.
3. Only then restore into a new database/container and cut over.
4. SQL migrations are **not** all reversible. Prefer restore + forward-fix.
5. The isolated restore evidence must contain `tombstone_replay=pass`.

## Storage lost

1. Restore the matching `*.storage.tar.gz.enc` (same stamp as the SQL dump).
2. Extract onto the Storage volume path, not over unrelated host directories.
3. Do not inspect user file bodies during recovery.

## Bad UI deploy

**Unverified procedure.** It mirrors the publish step in `deploy-ui.yml`, but a UI rollback
has not been exercised. Do not treat it as a tested rollback.

1. Each deploy keeps a release copy in `/var/www/vizium-space/.releases/{SHA}` with
   `release.txt`. There is no `current` pointer: the live site is a copy in
   `/var/www/vizium-space/` (read-only check 2026-09-23). Pick a release whose `index.html`
   references a different bundle. Consecutive releases often share the same bundle.
2. Copy that release the same way the publish step does: `assets/` first, other top-level
   files next, `index.html` last, **without rebuilding**. Deploy never deletes old hashed
   assets, so the older `index.html` still finds its bundle.
3. Non-hashed top-level files (fonts, `brief-styles/`, `robots.txt`, `sitemap.xml`) are
   overwritten before `index.html`. A short mixed state is possible for those files only.
4. Caddy config and certificates live outside the web root (`/root/supabase/docker/volumes/proxy/caddy`,
   Docker volumes). Copying a release does not touch them or any secret. SQL and Edge
   functions are not rolled back by this step.
5. After copying: `index.html` bundle names match the chosen release, then the health checks
   in "Order of operations" step 5.
6. `index.html` is `no-cache`; hashed assets are immutable.
7. If SQL already applied and UI failed: database may be newer than UI. Do not
   roll SQL back unless a verified dump predates the migration. Prefer a UI
   forward-fix.

## Edge / config rollback

1. Edge source of truth is Git + `deploy-ui.yml` rsync to the functions volume.
2. Re-run Deploy UI from the last known-good commit, or copy that commit’s
   `supabase/functions/` tree.
3. Caddy/Envoy/firewall scripts write backups before replace. Use those plus Git.

## Certificate

Caddy issues Let’s Encrypt automatically. If HTTPS fails: check Caddy container
health, disk, and port 80 for HTTP-01. Do not copy private keys into Git or chat.

## Firewall / SSH lockout

`vizium-iptables` plus Docker `ExecStartPost` persist the policy. Recovery is
console (Timeweb VNC/KVM), not opening 2222. GitHub runner is the operational
path from this repo.

## Disk full

1. Check `/`, Docker json logs, `/var/backups/vizium`, journald.
2. Journal is bounded (`SystemMaxUse=500M` after Program 10 harden).
3. Do not `docker system prune` blindly (may remove the restore image).
4. Encrypted local backups older than `LOCAL_BACKUP_KEEP_DAYS` are already
   rotated by `backup.sh`.

## Backup failure

`vizium-backup.service` is a oneshot timer at 00:00 UTC (03:00 Europe/Moscow).
OnFailure writes `/var/lib/vizium/backup-last-status`. Health timer runs
`vizium-ops-health.sh`. No foreign SaaS.

Production Timeweb S3 uses versioning, Object Lock `COMPLIANCE 14 days` and two
lifecycle rules: current backup objects expire after 25 days, noncurrent versions
after 1 day, and expired delete markers are removed separately. Together this
keeps every version within the documented 30-day ceiling while preserving the
14-day immutable window. Audit or reapply this exact baseline with
`python3 scripts/s3-retention-30d.py`; the command is read-only unless `--apply`
is supplied. The apply path saves the prior lifecycle JSON under
`/var/backups/vizium/` and rolls it back if the provider returns an unexpected
configuration. Do not run historical lifecycle helpers that expect a 30/30 rule.

## Partial Deploy UI

SQL migrations apply before the UI publish. A failed Build leaves the previous
SPA in place. SQL that already applied stays applied. That is expected.
