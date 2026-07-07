<#
.SYNOPSIS
  Stops and removes the Production Tracker Watch Agent Windows service.

.EXAMPLE
  ./uninstall-service.ps1
#>
param(
  [string]$ServiceName = "ProductionTrackerWatchAgent",
  [string]$NssmPath = "nssm"
)

$ErrorActionPreference = "Stop"

Write-Host "Stopping service '$ServiceName'..."
& $NssmPath stop $ServiceName
Write-Host "Removing service '$ServiceName'..."
& $NssmPath remove $ServiceName confirm

Write-Host "Done."
