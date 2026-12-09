[CmdletBinding()]
param(
  [string]$DatabaseName = "evijay_ads",
  [string]$OutputDirectory,
  [string]$ConnectionString = $env:MONGO_URI
)

if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
  $OutputDirectory = Join-Path $PSScriptRoot "..\backups"
}
if (-not (Get-Command mongodump -ErrorAction SilentlyContinue)) {
  throw "MongoDB Database Tools are required; mongodump was not found on PATH."
}

$resolvedOutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $resolvedOutputDirectory | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$target = Join-Path $resolvedOutputDirectory "$DatabaseName-$timestamp"
New-Item -ItemType Directory -Force -Path $target | Out-Null

$dumpArguments = @()
if (-not [string]::IsNullOrWhiteSpace($ConnectionString)) {
  $dumpArguments += @("--uri", $ConnectionString)
}
$dumpArguments += @("--db", $DatabaseName, "--out", $target)
& mongodump @dumpArguments
if ($LASTEXITCODE -ne 0) {
  throw "mongodump failed with exit code $LASTEXITCODE."
}

$databaseDump = Join-Path $target $DatabaseName
if (-not (Test-Path -LiteralPath $databaseDump -PathType Container)) {
  throw "mongodump completed without creating the expected database folder."
}
if (-not (Get-ChildItem -LiteralPath $databaseDump -Filter "*.bson" -File)) {
  throw "mongodump created no BSON collection files; backup is incomplete."
}

Write-Output "Backup completed: $databaseDump"
