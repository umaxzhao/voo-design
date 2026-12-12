<#
.SYNOPSIS
Runs the real-model Storyboard acceptance on Windows.

.DESCRIPTION
Checks the MCP gateway, model endpoint and write scope, then lets the model
choose storyboard_edit/clip_edit itself. No tool plan is supplied.

.EXAMPLE
.\scripts\accept-storyboard.ps1 "把第二镜头缩短、加叠化和中文字幕并导出" -ReportPath .\storyboard-report.json
#>
[CmdletBinding()]
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Instruction,
  [string]$ReportPath,
  [int]$TimeoutSec = 0,
  [int]$MaxRounds = 8,
  [switch]$SkipScopePreflight
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
$nodeScript = Join-Path $PSScriptRoot "agent-storyboard-acceptance.mjs"

function Require-Env([string]$Name) {
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "Missing environment variable: $Name"
  }
  return $value
}

function Invoke-Mcp([hashtable]$Frame) {
  $headers = @{
    Authorization = "Bearer $($env:VOO_MCP_HTTP_TOKEN)"
    "Content-Type" = "application/json"
  }
  return Invoke-RestMethod -Uri $env:VOO_MCP_HTTP_URL -Method Post -Headers $headers -Body ($Frame | ConvertTo-Json -Depth 12) -TimeoutSec 30
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js 24 is required on PATH."
}

$null = Require-Env "VOO_MCP_HTTP_URL"
$null = Require-Env "VOO_MCP_HTTP_TOKEN"
$null = Require-Env "VOO_TEST_MODEL_BASE_URL"
$null = Require-Env "VOO_TEST_MODEL"
$null = Require-Env "VOO_TEST_MODEL_API_KEY"

if (-not $SkipScopePreflight) {
  Write-Host "Checking MCP gateway and write scope..."
  try {
    $null = Invoke-Mcp @{
      jsonrpc = "2.0"; id = 1; method = "initialize"
      params = @{ protocolVersion = "2025-06-18"; capabilities = @{}; clientInfo = @{ name = "windows-acceptance"; version = "1" } }
    }
    $probe = Invoke-Mcp @{
      jsonrpc = "2.0"; id = 2; method = "tools/call"
      params = @{ name = "storyboard_edit"; arguments = @{ op = "read" } }
    }
    $text = ($probe.result.content | Where-Object { $_.type -eq "text" } | Select-Object -First 1).text
    if ($probe.result.isError -and $text -match "read-only") {
      throw "The MCP gateway is in read-only scope. Open Settings -> MCP, click 'Allow write tools', then rerun."
    }
    if ($probe.result.isError -and $text -match "STORYBOARD_NOT_OPEN") {
      throw "No Storyboard panel is open. Open one in the editor, then rerun."
    }
    Write-Host "Gateway reachable and write scope enabled."
  } catch {
    throw "MCP preflight failed: $($_.Exception.Message)"
  }
}

$env:VOO_ACCEPT_MAX_ROUNDS = "$MaxRounds"
if ($TimeoutSec -gt 0) {
  $env:VOO_ACCEPT_TOTAL_TIMEOUT_MS = "$($TimeoutSec * 1000)"
  $env:VOO_ACCEPT_REQUEST_TIMEOUT_MS = "$([Math]::Min($TimeoutSec * 1000, 120000))"
}
if ($ReportPath) {
  if ([System.IO.Path]::IsPathRooted($ReportPath)) {
    $reportFull = $ReportPath
  } else {
    $reportFull = Join-Path $repoRoot $ReportPath
  }
  $reportDir = Split-Path -Parent $reportFull
  if ($reportDir -and -not (Test-Path -LiteralPath $reportDir)) {
    New-Item -ItemType Directory -Path $reportDir -Force | Out-Null
  }
  $env:VOO_ACCEPT_REPORT = $reportFull
}

$brief = if ($Instruction -and $Instruction.Count -gt 0) { $Instruction -join " " } else { "把第二镜头缩短、加叠化和中文字幕并导出" }
Write-Host "Running real-model acceptance for: $brief"
Write-Host "Model: $env:VOO_TEST_MODEL"

& node $nodeScript @Instruction
$code = $LASTEXITCODE

if ($env:VOO_ACCEPT_REPORT -and (Test-Path -LiteralPath $env:VOO_ACCEPT_REPORT)) {
  Write-Host "Report: $env:VOO_ACCEPT_REPORT"
  Get-Content -LiteralPath $env:VOO_ACCEPT_REPORT | Select-Object -First 200
}

if ($code -ne 0) {
  throw "Acceptance failed (exit $code). Inspect the report; do not treat a model that skipped Storyboard tools as passed."
}
Write-Host "Acceptance passed."
