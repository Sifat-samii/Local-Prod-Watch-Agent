<#
.SYNOPSIS
  Installs the Production Tracker Watch Agent as a Windows service using NSSM.

.DESCRIPTION
  Registers the agent (pnpm start) as an auto-restarting Windows service with a
  delayed start so network shares (UNC paths) are available before it launches.
  Requires NSSM (https://nssm.cc) available on PATH or passed via -NssmPath.

.EXAMPLE
  ./install-service.ps1 -ApiUrl "http://tracker.local:3000" -AgentKey "prod-key-123" -Profile network
#>
param(
  [string]$ServiceName = "ProductionTrackerWatchAgent",
  [Parameter(Mandatory = $true)][string]$ApiUrl,
  [Parameter(Mandatory = $true)][string]$AgentKey,
  [ValidateSet("local", "network", "large_files")][string]$Profile = "local",
  [string]$QueuePath = "",
  [string]$LogPath = "",
  [string]$NssmPath = "nssm"
)

$ErrorActionPreference = "Stop"

# Agent directory = parent of this scripts folder.
$AgentDir = Split-Path -Parent $PSScriptRoot

$pnpm = (Get-Command pnpm -ErrorAction SilentlyContinue)
if (-not $pnpm) { throw "pnpm not found on PATH. Install pnpm first." }
$PnpmPath = $pnpm.Source

if (-not $QueuePath) { $QueuePath = Join-Path $AgentDir "agent-queue.db" }
if (-not $LogPath) { $LogPath = Join-Path $AgentDir "logs" }

Write-Host "Installing service '$ServiceName'..."
Write-Host "  Agent dir : $AgentDir"
Write-Host "  pnpm      : $PnpmPath"
Write-Host "  API URL   : $ApiUrl"
Write-Host "  Profile   : $Profile"

& $NssmPath install $ServiceName $PnpmPath "start"
& $NssmPath set $ServiceName AppDirectory $AgentDir
& $NssmPath set $ServiceName DisplayName "Production Tracker Watch Agent"
& $NssmPath set $ServiceName Description "Watches order folders and posts filesystem events to the tracker API."
& $NssmPath set $ServiceName Start SERVICE_DELAYED_AUTO_START

# Auto-restart on crash.
& $NssmPath set $ServiceName AppExit Default Restart
& $NssmPath set $ServiceName AppRestartDelay 5000

# Environment.
$envBlock = @(
  "API_URL=$ApiUrl",
  "AGENT_API_KEY=$AgentKey",
  "AGENT_PROFILE=$Profile",
  "QUEUE_PATH=$QueuePath",
  "LOG_PATH=$LogPath",
  "NODE_ENV=production"
) -join "`n"
& $NssmPath set $ServiceName AppEnvironmentExtra $envBlock

# Route stdout/stderr to rotating files as a backstop to the JSON log.
& $NssmPath set $ServiceName AppStdout (Join-Path $LogPath "service-stdout.log")
& $NssmPath set $ServiceName AppStderr (Join-Path $LogPath "service-stderr.log")
& $NssmPath set $ServiceName AppRotateFiles 1
& $NssmPath set $ServiceName AppRotateBytes 10485760

Write-Host "Starting service..."
& $NssmPath start $ServiceName

Write-Host "Done. Manage with: nssm status $ServiceName | nssm restart $ServiceName | nssm stop $ServiceName"
