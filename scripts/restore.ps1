[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = "High")]
param(
  [Parameter(Mandatory = $true)]
  [string]$DumpPath,
  [Parameter(Mandatory = $true)]
  [string]$TargetDatabaseName,
  [string]$SourceDatabaseName = "evijay_ads",
  [string]$ConnectionString = $env:MONGO_URI
)

if ($SourceDatabaseName -eq $TargetDatabaseName) {
  throw "Choose a separate target database; restoring over the source database is blocked."
}
if (-not (Get-Command mongorestore -ErrorAction SilentlyContinue)) {
  throw "MongoDB Database Tools are required; mongorestore was not found on PATH."
}

$resolvedDumpPath = (Resolve-Path -LiteralPath $DumpPath -ErrorAction Stop).Path
if (-not (Get-ChildItem -LiteralPath $resolvedDumpPath -Filter "*.bson" -File)) {
  throw "The selected dump folder contains no BSON collection files."
}

$restoreArguments = @()
if (-not [string]::IsNullOrWhiteSpace($ConnectionString)) {
  $restoreArguments += @("--uri", $ConnectionString)
}
$restoreArguments += @(
  "--stopOnError",
  "--nsFrom", "$SourceDatabaseName.*",
  "--nsTo", "$TargetDatabaseName.*",
  $resolvedDumpPath
)

if ($PSCmdlet.ShouldProcess(
  $TargetDatabaseName,
  "Restore the selected backup without dropping existing data"
)) {
  & mongorestore @restoreArguments
  if ($LASTEXITCODE -ne 0) {
    throw "mongorestore failed with exit code $LASTEXITCODE."
  }
  Write-Output "Restore completed to database: $TargetDatabaseName"
}
