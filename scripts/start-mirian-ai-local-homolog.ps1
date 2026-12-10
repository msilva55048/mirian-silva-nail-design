[CmdletBinding()]
param()

# Use this launcher for every later local stack start. It synchronizes the
# isolated Supabase CLI mount from this worktree before `supabase start`.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$base = 'a8fea3566a0b25c0d0121aa89445557d3b5ae2b6'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$expectedStack = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Temp\mirian-ai-local-functional'))
$functionsSource = Join-Path $repo 'frontend\supabase\functions'
$functionsTarget = Join-Path $expectedStack 'supabase\functions'
$config = Join-Path $expectedStack 'supabase\config.toml'

function Assert-PlainDirectory([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { throw "Directory unavailable: $Path" }
    if ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Link/junction refused: $Path" }
    if (Get-ChildItem -LiteralPath $Path -Force -Recurse -ErrorAction Stop | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint } | Select-Object -First 1) { throw "Nested link/junction refused: $Path" }
}

function Copy-Contents([string]$From, [string]$To) {
    Assert-PlainDirectory $From
    Assert-PlainDirectory $To
    Get-ChildItem -LiteralPath $To -Force | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath $From -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $To -Recurse -Force }
}

function Get-Manifest([string]$Path) {
    Assert-PlainDirectory $Path
    $prefix = (Get-Item -LiteralPath $Path).FullName.TrimEnd('\') + '\'
    @(Get-ChildItem -LiteralPath $Path -File -Force -Recurse | Sort-Object FullName | ForEach-Object {
        $relative = $_.FullName.Substring($prefix.Length).Replace('\', '/')
        "$relative|$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant())"
    })
}

if ($PSVersionTable.PSVersion -lt [Version]'5.1') { throw 'PowerShell 5.1 or newer is required.' }
$head = (& git -C $repo rev-parse HEAD 2>$null | Select-Object -First 1)
$branch = (& git -C $repo branch --show-current 2>$null | Select-Object -First 1)
if ($LASTEXITCODE -ne 0 -or $head -ne $base -or $branch -ne 'homolog/mirian-ai-functional') { throw 'Authorized worktree/base mismatch; no files changed.' }
if (-not (Test-Path -LiteralPath $config -PathType Leaf) -or (Get-Content -LiteralPath $config -Raw) -notmatch '(?m)^\s*project_id\s*=\s*"mirian-ai-local-homolog"\s*$') { throw 'Confirmed isolated Supabase CLI project not found; no files changed.' }
Assert-PlainDirectory $functionsSource
Assert-PlainDirectory $functionsTarget

$required = @('mirian-ai', '_shared')
foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $functionsSource $name) -PathType Container) -or -not (Test-Path -LiteralPath (Join-Path $functionsTarget $name) -PathType Container)) { throw "Required isolated function directory missing: $name" }
}
foreach ($name in @('deno.json', 'deno.lock')) {
    if (-not (Test-Path -LiteralPath (Join-Path $functionsSource $name) -PathType Leaf)) { throw "Current worktree runtime config missing: $name" }
}

$backup = Join-Path $env:LOCALAPPDATA ('Temp\mirian-ai-start-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$backupFunctions = Join-Path $backup 'functions'
New-Item -ItemType Directory -Path $backupFunctions -Force | Out-Null
foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) { Copy-Item -LiteralPath (Join-Path $functionsTarget $name) -Destination $backupFunctions -Recurse -Force }
foreach ($name in @('mirian-ai', '_shared')) {
    $originalManifest = (Get-Manifest (Join-Path $functionsTarget $name)) -join "`n"
    $backupManifest = (Get-Manifest (Join-Path $backupFunctions $name)) -join "`n"
    if ($originalManifest -ne $backupManifest) { throw "Backup verification failed for $name; stack start was not called." }
}
foreach ($name in @('deno.json', 'deno.lock')) {
    if ((Get-FileHash (Join-Path $functionsTarget $name) -Algorithm SHA256).Hash -ne (Get-FileHash (Join-Path $backupFunctions $name) -Algorithm SHA256).Hash) { throw "Backup verification failed for $name; stack start was not called." }
}
foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) {
    $source = Join-Path $functionsSource $name
    $target = Join-Path $functionsTarget $name
    if (Test-Path -LiteralPath $source -PathType Container) { Copy-Contents $source $target }
    else { Copy-Item -LiteralPath $source -Destination $target -Force }
}

$supabase = (Get-Command supabase -ErrorAction SilentlyContinue).Source
if (-not $supabase) {
    $candidate = Join-Path $env:USERPROFILE 'supabase-cli\supabase.exe'
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $supabase = $candidate }
}
if (-not $supabase) { throw "Supabase CLI not found. Backup retained at $backup" }
Push-Location $expectedStack
try {
    & $supabase start
    if ($LASTEXITCODE -ne 0) { throw "Supabase start failed with exit code $LASTEXITCODE. Source backup retained at $backup" }
} finally { Pop-Location }
Write-Output ([ordered]@{ result = 'started'; project = 'mirian-ai-local-homolog'; source = $functionsSource; backup = $backup; productionTouched = $false; dataVolumesRemoved = $false } | ConvertTo-Json -Compress)
