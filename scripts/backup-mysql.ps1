param(
  [string]$ContainerName = "safco_prod_mysql",
  [string]$DatabaseName = "safco_giao_viec",
  [string]$RootPassword = $env:MYSQL_ROOT_PASSWORD,
  [string]$BackupDir = ".\backups"
)

if (-not $RootPassword) {
  Write-Error "Please pass -RootPassword or set MYSQL_ROOT_PASSWORD environment variable."
  exit 1
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$outFile = Join-Path $BackupDir "safco_giao_viec_$timestamp.sql"

Write-Host "Backing up MySQL database '$DatabaseName' from container '$ContainerName'..."
docker exec $ContainerName mysqldump -u root "-p$RootPassword" --single-transaction --routines --triggers $DatabaseName | Out-File -FilePath $outFile -Encoding utf8

if ($LASTEXITCODE -eq 0) {
  Write-Host "Backup completed: $outFile"
} else {
  Write-Error "Backup failed!"
  exit $LASTEXITCODE
}
