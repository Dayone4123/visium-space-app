# Copy the latest encrypted backups from the VPS to this PC (3rd copy).
# Usage (PowerShell):
#   powershell -File scripts/pull-latest-backup.ps1
param(
  [string]$HostName = "186.246.9.139",
  [string]$User = "root",
  [string]$Key = "$env:USERPROFILE\.ssh\id_ed25519",
  [string]$RemoteDir = "/var/backups/vizium",
  [string]$LocalDir = "$env:USERPROFILE\Documents\vizium-backups"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
New-Item -ItemType Directory -Force -Path $LocalDir | Out-Null

$latest = ssh -i $Key -o IdentitiesOnly=yes "${User}@${HostName}" "ls -1t $RemoteDir/backup-*.sql.enc 2>/dev/null | head -n1"
if (-not $latest) { throw "No backup-*.sql.enc on VPS in $RemoteDir. Run the backup timer first." }

$stamp = [IO.Path]::GetFileName($latest) -replace '\.sql\.enc$', ''
Write-Host "Pulling $stamp"
scp -i $Key -o IdentitiesOnly=yes "${User}@${HostName}:${RemoteDir}/${stamp}.sql.enc" $LocalDir
scp -i $Key -o IdentitiesOnly=yes "${User}@${HostName}:${RemoteDir}/${stamp}.storage.tar.gz.enc" $LocalDir
Get-ChildItem $LocalDir | Sort-Object LastWriteTime -Descending | Select-Object -First 8 Name, Length, LastWriteTime
Write-Host "Saved under $LocalDir"
Write-Host "Decrypt later: openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in FILE -out OUT -pass env:BACKUP_PASSWORD"
