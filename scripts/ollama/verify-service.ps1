<#
.SYNOPSIS
  Verifies the Ollama service for Production Tracker Admin Assistant Phase 0.

.DESCRIPTION
  Checks:
  - Windows service exists, Automatic (Delayed), running
  - API bound and reachable only as http://127.0.0.1:11434
  - Required models present (chat + embedding defaults)
  - Service environment forces CPU library (cpu_avx2) and OLLAMA_NUM_GPU=0
  - Optional tiny embed/generate round-trip (skipped with -SkipInference)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\ollama\verify-service.ps1
#>
param(
  [string]$ServiceName = "Ollama",
  [string]$BaseUrl = "http://127.0.0.1:11434",
  [string]$ChatModel = "qwen3:8b",
  [string]$EmbedModel = "qwen3-embedding:0.6b",
  [string]$NssmPath = "C:\Tools\nssm\nssm.exe",
  [switch]$SkipInference
)

$ErrorActionPreference = "Stop"
$failures = New-Object System.Collections.Generic.List[string]

function Pass([string]$msg) { Write-Host "[PASS] $msg" -ForegroundColor Green }
function Fail([string]$msg) {
  Write-Host "[FAIL] $msg" -ForegroundColor Red
  $failures.Add($msg) | Out-Null
}
function Info([string]$msg) { Write-Host "[INFO] $msg" }

# --- Service ---
$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if (-not $svc) {
  Fail "Service '$ServiceName' not found"
} else {
  if ($svc.Status -eq "Running") { Pass "Service status = Running" } else { Fail "Service status = $($svc.Status)" }

  $wmi = Get-CimInstance Win32_Service -Filter "Name='$ServiceName'"
  if ($wmi.StartMode -eq "Auto") { Pass "Service start mode = Auto" } else { Fail "Service start mode = $($wmi.StartMode) (expected Auto)" }

  # Delayed auto-start lives in registry.
  $delayed = (Get-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName" -Name "DelayedAutostart" -ErrorAction SilentlyContinue).DelayedAutostart
  if ($delayed -eq 1) { Pass "Delayed autostart enabled" } else { Fail "Delayed autostart not set (expected DelayedAutostart=1)" }
}

# --- NSSM restart policy / env ---
if (-not (Test-Path -LiteralPath $NssmPath)) {
  $cmd = Get-Command nssm -ErrorAction SilentlyContinue
  if ($cmd) { $NssmPath = $cmd.Source }
}

function Read-Nssm {
  param(
    [string]$Name,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$KeyParts
  )
  # NSSM writes UTF-16LE to the console pipes; strip NULs so string matches work.
  $raw = & $NssmPath get $Name @KeyParts 2>$null | Out-String
  return (($raw -replace "`0", "").Trim())
}

if (Test-Path -LiteralPath $NssmPath) {
  $exitDefault = Read-Nssm $ServiceName AppExit Default
  if ($exitDefault -match "Restart") { Pass "NSSM AppExit Default = Restart" } else { Fail "NSSM AppExit Default = '$exitDefault' (expected Restart)" }

  $envExtra = Read-Nssm $ServiceName AppEnvironmentExtra
  foreach ($pair in @(
    "OLLAMA_HOST=127.0.0.1:11434",
    "OLLAMA_LLM_LIBRARY=cpu_avx2",
    "OLLAMA_NUM_GPU=0"
  )) {
    if ($envExtra -like "*$pair*") { Pass "Service env contains $pair" }
    else { Fail "Service env missing $pair" }
  }
} else {
  Fail "nssm.exe not found; cannot verify restart policy / AppEnvironmentExtra"
}

# --- Listen address ---
$listeners = Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue
if (-not $listeners) {
  Fail "Nothing listening on TCP 11434"
} else {
  $addrs = @($listeners | Select-Object -ExpandProperty LocalAddress -Unique)
  if ($addrs.Count -eq 1 -and $addrs[0] -eq "127.0.0.1") {
    Pass "Listening only on 127.0.0.1:11434"
  } else {
    Fail ("Unexpected listen address(es): " + ($addrs -join ", "))
  }
}

# --- API / models (what Production Tracker will call) ---
try {
  $tags = Invoke-RestMethod -Uri "$BaseUrl/api/tags" -TimeoutSec 10
  Pass "GET $BaseUrl/api/tags OK"
  $names = @($tags.models | ForEach-Object { $_.name })
  Info ("Installed models: " + ($(if ($names.Count) { $names -join ", " } else { "(none)" })))
  if ($names -contains $ChatModel) { Pass "Chat model present: $ChatModel" } else { Fail "Missing chat model: $ChatModel" }
  if ($names -contains $EmbedModel) { Pass "Embed model present: $EmbedModel" } else { Fail "Missing embed model: $EmbedModel" }
} catch {
  Fail "API not reachable at $BaseUrl ($($_.Exception.Message))"
}

# Refuse non-loopback accidental exposure check from this host (best-effort).
try {
  $null = Invoke-RestMethod -Uri "http://0.0.0.0:11434/api/tags" -TimeoutSec 2
  Fail "API unexpectedly answered on 0.0.0.0:11434"
} catch {
  Pass "API does not answer on 0.0.0.0:11434 (expected)"
}

if (-not $SkipInference) {
  try {
    $embedBody = @{ model = $EmbedModel; input = "production tracker health check" } | ConvertTo-Json
    $embed = Invoke-RestMethod -Uri "$BaseUrl/api/embed" -Method Post -ContentType "application/json" -Body $embedBody -TimeoutSec 120
    $dims = $embed.embeddings[0].Count
    if ($dims -gt 0) { Pass "Embed round-trip OK ($EmbedModel, dims=$dims)" }
    else { Fail "Embed round-trip returned empty vector" }
  } catch {
    Fail "Embed round-trip failed: $($_.Exception.Message)"
  }

  try {
    # qwen3 defaults to a thinking channel; disable think so response tokens appear.
    $genBody = @{
      model = $ChatModel
      prompt = "Reply with exactly the word OK."
      stream = $false
      think = $false
      options = @{ num_predict = 16; temperature = 0 }
    } | ConvertTo-Json -Depth 5
    $gen = Invoke-RestMethod -Uri "$BaseUrl/api/generate" -Method Post -ContentType "application/json" -Body $genBody -TimeoutSec 300
    $text = ("{0}{1}" -f $gen.response, $gen.thinking).Trim()
    if ($text) { Pass "Generate round-trip OK ($ChatModel): $text" }
    else { Fail "Generate round-trip returned empty response/thinking" }
  } catch {
    Fail "Generate round-trip failed: $($_.Exception.Message)"
  }
}

# --- Startup conflict ---
$startupLnk = Join-Path ([Environment]::GetFolderPath("Startup")) "Ollama.lnk"
if (Test-Path -LiteralPath $startupLnk) {
  Fail "User Startup Ollama.lnk still present (will fight the service after login): $startupLnk"
} else {
  Pass "User Startup Ollama.lnk is not active"
}

Write-Host ""
if ($failures.Count -eq 0) {
  Write-Host "All checks passed. Production Tracker can use OLLAMA_BASE_URL=$BaseUrl" -ForegroundColor Green
  exit 0
}

Write-Host "$($failures.Count) check(s) failed:" -ForegroundColor Red
$failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Red }
exit 1
