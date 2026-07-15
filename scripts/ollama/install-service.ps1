<#
.SYNOPSIS
  Installs Ollama as a Windows service (CPU-only, localhost) via NSSM.

.DESCRIPTION
  - Binds only to 127.0.0.1:11434 (OLLAMA_HOST)
  - Forces CPU inference via OLLAMA_LLM_LIBRARY=cpu_avx2 and OLLAMA_NUM_GPU=0
  - Auto-starts after boot (delayed) and restarts on failure
  - Disables the per-user Startup Ollama.lnk to avoid port conflicts
  - Points OLLAMA_MODELS at the existing user models directory by default

  Requires Administrator. NSSM is downloaded to C:\Tools\nssm if missing.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\ollama\install-service.ps1
#>
param(
  [string]$ServiceName = "Ollama",
  [string]$OllamaExe = "",
  [string]$ModelsPath = "",
  [string]$HostBind = "127.0.0.1:11434",
  [string]$LlmLibrary = "cpu_avx2",
  [string]$NssmDir = "C:\Tools\nssm",
  [string]$LogDir = "C:\ProgramData\Ollama\logs",
  [switch]$SkipStartupDisable
)

$ErrorActionPreference = "Stop"

function Assert-Administrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator privileges required. Re-run elevated (Run as administrator)."
  }
}

function Resolve-OllamaExe([string]$Hint) {
  if ($Hint -and (Test-Path -LiteralPath $Hint)) { return (Resolve-Path -LiteralPath $Hint).Path }

  $candidates = @(
    "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe",
    "$env:ProgramFiles\Ollama\ollama.exe",
    "${env:ProgramFiles(x86)}\Ollama\ollama.exe"
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) { return $c }
  }

  $cmd = Get-Command ollama.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  throw "ollama.exe not found. Install Ollama for Windows first, or pass -OllamaExe."
}

function Ensure-Nssm([string]$Dir) {
  $nssmExe = Join-Path $Dir "nssm.exe"
  if (Test-Path -LiteralPath $nssmExe) { return $nssmExe }

  $zipUrl = "https://nssm.cc/release/nssm-2.24.zip"
  $tmpZip = Join-Path $env:TEMP "nssm-2.24.zip"
  $tmpExtract = Join-Path $env:TEMP "nssm-2.24-extract"

  Write-Host "Downloading NSSM 2.24..."
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  if (Test-Path -LiteralPath $tmpExtract) { Remove-Item -Recurse -Force -LiteralPath $tmpExtract }
  Invoke-WebRequest -Uri $zipUrl -OutFile $tmpZip -UseBasicParsing
  Expand-Archive -LiteralPath $tmpZip -DestinationPath $tmpExtract -Force

  $arch = if ([Environment]::Is64BitOperatingSystem) { "win64" } else { "win32" }
  $src = Get-ChildItem -Path $tmpExtract -Recurse -Filter "nssm.exe" |
    Where-Object { $_.FullName -match [regex]::Escape($arch) } |
    Select-Object -First 1
  if (-not $src) { throw "Could not find nssm.exe ($arch) inside the NSSM zip." }

  Copy-Item -LiteralPath $src.FullName -Destination $nssmExe -Force
  Remove-Item -Force -LiteralPath $tmpZip -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force -LiteralPath $tmpExtract -ErrorAction SilentlyContinue
  return $nssmExe
}

function Stop-UserOllama {
  Write-Host "Stopping user-session Ollama processes (if any)..."
  Get-Process -Name "ollama","ollama app" -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

function Disable-UserStartupShortcut {
  $startup = [Environment]::GetFolderPath("Startup")
  $lnk = Join-Path $startup "Ollama.lnk"
  $disabled = Join-Path $startup "Ollama.lnk.disabled"
  if (-not (Test-Path -LiteralPath $lnk)) {
    Write-Host "No Startup Ollama.lnk found (ok)."
    return
  }
  if (Test-Path -LiteralPath $disabled) { Remove-Item -Force -LiteralPath $disabled }
  Move-Item -LiteralPath $lnk -Destination $disabled -Force
  Write-Host "Disabled per-user Startup shortcut -> $disabled"
}

Assert-Administrator

$OllamaExe = Resolve-OllamaExe $OllamaExe
$OllamaDir = Split-Path -Parent $OllamaExe
if (-not $ModelsPath) {
  $ModelsPath = Join-Path $env:USERPROFILE ".ollama\models"
}
if (-not (Test-Path -LiteralPath $ModelsPath)) {
  New-Item -ItemType Directory -Force -Path $ModelsPath | Out-Null
}

$NssmPath = Ensure-Nssm $NssmDir
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

Write-Host "Installing service '$ServiceName'..."
Write-Host "  Ollama    : $OllamaExe"
Write-Host "  Models    : $ModelsPath"
Write-Host "  Bind      : $HostBind"
Write-Host "  Library   : $LlmLibrary"
Write-Host "  NSSM      : $NssmPath"
Write-Host "  Logs      : $LogDir"

Stop-UserOllama
if (-not $SkipStartupDisable) { Disable-UserStartupShortcut }

$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "Service already exists; stopping and reconfiguring..."
  & $NssmPath stop $ServiceName
  Start-Sleep -Seconds 2
  & $NssmPath remove $ServiceName confirm
  Start-Sleep -Seconds 1
}

& $NssmPath install $ServiceName $OllamaExe "serve"
& $NssmPath set $ServiceName AppDirectory $OllamaDir
& $NssmPath set $ServiceName DisplayName "Ollama (CPU localhost)"
& $NssmPath set $ServiceName Description "Local Ollama API for Production Tracker Admin Assistant. CPU-only (cpu_avx2), bound to 127.0.0.1:11434."
& $NssmPath set $ServiceName Start SERVICE_DELAYED_AUTO_START
& $NssmPath set $ServiceName ObjectName LocalSystem

# Restart on unexpected exit.
& $NssmPath set $ServiceName AppExit Default Restart
& $NssmPath set $ServiceName AppRestartDelay 5000
& $NssmPath set $ServiceName AppThrottle 1500

$envBlock = @(
  "OLLAMA_HOST=$HostBind",
  "OLLAMA_LLM_LIBRARY=$LlmLibrary",
  "OLLAMA_NUM_GPU=0",
  "OLLAMA_MODELS=$ModelsPath",
  "CUDA_VISIBLE_DEVICES=-1"
) -join "`n"
& $NssmPath set $ServiceName AppEnvironmentExtra $envBlock

& $NssmPath set $ServiceName AppStdout (Join-Path $LogDir "service-stdout.log")
& $NssmPath set $ServiceName AppStderr (Join-Path $LogDir "service-stderr.log")
& $NssmPath set $ServiceName AppRotateFiles 1
& $NssmPath set $ServiceName AppRotateBytes 10485760

# Machine-level defaults help non-service CLI checks share the same bind/mode.
[Environment]::SetEnvironmentVariable("OLLAMA_HOST", $HostBind, "Machine")
[Environment]::SetEnvironmentVariable("OLLAMA_LLM_LIBRARY", $LlmLibrary, "Machine")
[Environment]::SetEnvironmentVariable("OLLAMA_NUM_GPU", "0", "Machine")
[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", $ModelsPath, "Machine")

Write-Host "Starting service..."
& $NssmPath start $ServiceName

$deadline = (Get-Date).AddSeconds(45)
$ready = $false
while ((Get-Date) -lt $deadline) {
  try {
    $tags = Invoke-RestMethod -Uri ("http://{0}/api/tags" -f $HostBind) -TimeoutSec 3
    $ready = $true
    break
  } catch {
    Start-Sleep -Seconds 2
  }
}

if (-not $ready) {
  throw "Service started but API did not become ready on http://$HostBind within 45s. Check $LogDir\service-stderr.log"
}

$modelNames = @($tags.models | ForEach-Object { $_.name })
Write-Host "API ready on http://$HostBind"
Write-Host ("Models: " + ($(if ($modelNames.Count) { $modelNames -join ", " } else { "(none)" })))
Write-Host "Done. Manage with: nssm status $ServiceName | nssm restart $ServiceName | nssm stop $ServiceName"
Write-Host "Verify with: powershell -ExecutionPolicy Bypass -File .\scripts\ollama\verify-service.ps1"
