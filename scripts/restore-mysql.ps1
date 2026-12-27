param(
  [Parameter(Mandatory=$true)]
  [string]$BackupFile,
  [string]$ContainerName = "safco_prod_mysql",
  [string]$DatabaseName = "safco_giao_viec",
  [string]$RootPassword = $env:MYSQL_ROOT_PASSWORD
)

if (-not (Test-Path $BackupFile)) {
  Write-Error "Backup file not found: $BackupFile"
  exit 1
}

if (-not $RootPassword) {
  Write-Error "Please pass -RootPassword or set MYSQL_ROOT_PASSWORD environment variable."
  exit 1
}

Write-Host "Restoring '$BackupFile' into '$DatabaseName' on '$ContainerName'..."
Get-Content -Raw $BackupFile | docker exec -i $ContainerName mysql -u root "-p$RootPassword" $DatabaseName

if ($LASTEXITCODE -eq 0) {
  Write-Host "Restore completed successfully!"
} else {
  Write-Error "Restore failed!"
  exit $LASTEXITCODE
}
