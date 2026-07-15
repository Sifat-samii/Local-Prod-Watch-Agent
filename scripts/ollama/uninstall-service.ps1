<#
.SYNOPSIS
  Stops and removes the Ollama Windows service installed by install-service.ps1.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\ollama\uninstall-service.ps1
#>
param(
  [string]$ServiceName = "Ollama",
  [string]$NssmPath = "C:\Tools\nssm\nssm.exe",
  [switch]$RestoreStartupShortcut
)

$ErrorActionPreference = "Stop"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Administrator privileges required. Re-run elevated (Run as administrator)."
}

if (-not (Test-Path -LiteralPath $NssmPath)) {
  $cmd = Get-Command nssm -ErrorAction SilentlyContinue
  if ($cmd) { $NssmPath = $cmd.Source } else { throw "nssm.exe not found at $NssmPath" }
}

$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if (-not $svc) {
  Write-Host "Service '$ServiceName' is not installed."
} else {
  Write-Host "Stopping service '$ServiceName'..."
  & $NssmPath stop $ServiceName
  Start-Sleep -Seconds 2
  Write-Host "Removing service '$ServiceName'..."
  & $NssmPath remove $ServiceName confirm
}

if ($RestoreStartupShortcut) {
  $startup = [Environment]::GetFolderPath("Startup")
  $lnk = Join-Path $startup "Ollama.lnk"
  $disabled = Join-Path $startup "Ollama.lnk.disabled"
  if ((Test-Path -LiteralPath $disabled) -and -not (Test-Path -LiteralPath $lnk)) {
    Move-Item -LiteralPath $disabled -Destination $lnk -Force
    Write-Host "Restored Startup shortcut: $lnk"
  }
}

Write-Host "Done."
