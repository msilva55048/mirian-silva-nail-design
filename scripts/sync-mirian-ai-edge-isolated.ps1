$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stack = $null
$target = $null
$source = Join-Path $repo 'frontend\supabase\functions'
$fingerprintGenerator = Join-Path $repo 'scripts\mirian-ai-source-fingerprint.mjs'
$edgeName = 'supabase_edge_runtime_mirian-ai-local-homolog'
$projectId = 'mirian-ai-local-homolog'
$dockerContext = 'desktop-linux'

function Get-FileSha256([string]$path) {
    $stream = [IO.File]::OpenRead($path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()) }
    finally { $sha.Dispose(); $stream.Dispose() }
}

function Get-ScopedDigest([string]$root) {
    $lines = [Collections.Generic.List[string]]::new()
    foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) {
        $path = Join-Path $root $name
        if (Test-Path -LiteralPath $path -PathType Container) {
            $prefix = (Get-Item -LiteralPath $path).FullName.TrimEnd('\') + '\'
            foreach ($item in Get-ChildItem -LiteralPath $path -File -Force -Recurse | Sort-Object FullName) {
                $relative = $item.FullName.Substring($prefix.Length).Replace('\', '/')
                $hash = Get-FileSha256 $item.FullName
                $lines.Add("$name/$relative|$hash")
            }
        } else {
            $hash = Get-FileSha256 $path
            $lines.Add("$name|$hash")
        }
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($lines.ToArray() -join "`n")))).Replace('-', '').ToLowerInvariant())
    } finally { $sha.Dispose() }
}

$edgeJson = & docker --context $dockerContext inspect $edgeName 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Isolated Edge inspect failed; no sync performed.' }
$edge = ($edgeJson -join "`n") | ConvertFrom-Json
if ($edge.Config.Labels.'com.docker.compose.project' -ne $projectId -or $edge.State.Status -ne 'running') { throw 'Edge isolation/status mismatch; no sync performed.' }
$mounts = @($edge.Mounts | Where-Object { $_.Destination.TrimEnd('/') -match '/supabase/functions$' })
if ($mounts.Count -ne 1 -or $mounts[0].RW -ne $false) { throw 'Expected one read-only functions mount; no sync performed.' }
$mountSource = $mounts[0].Source
if ($mountSource -match '^/run/desktop/mnt/host/([a-z])/(.*)$') { $mountSource = "$($Matches[1].ToUpperInvariant()):\$($Matches[2] -replace '/', '\')" }
$target = [IO.Path]::GetFullPath($mountSource)
$stack = Split-Path (Split-Path $target -Parent) -Parent
$configPath = Join-Path $stack 'supabase\config.toml'
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) { throw 'Mounted stack config is missing; no sync performed.' }
$configText = Get-Content -LiteralPath $configPath -Raw
if ($configText -notmatch '(?m)^\s*project_id\s*=\s*"mirian-ai-local-homolog"\s*$') { throw 'Mounted stack project_id mismatch; no sync performed.' }
if ($mounts[0].Destination.TrimEnd('/') -cne '/Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional/supabase/functions') { throw 'Edge runtime source destination mismatch; no sync performed.' }
$supabaseUrlEnv = @($edge.Config.Env | Where-Object { $_ -like 'SUPABASE_URL=*' } | Select-Object -First 1)
if ($supabaseUrlEnv.Count -ne 1) { throw 'Edge Supabase URL is missing or ambiguous; no sync performed.' }
try { $supabaseHost = ([Uri]$supabaseUrlEnv[0].Substring('SUPABASE_URL='.Length)).Host } catch { throw 'Edge Supabase URL is invalid; no sync performed.' }
if ($supabaseHost -cne 'kong') { throw 'Edge Supabase URL is not the isolated Kong service; no sync performed.' }
$sourceRootEnv = @($edge.Config.Env | Where-Object { $_ -like 'MIRIAN_AI_SOURCE_ROOT=*' } | Select-Object -First 1)
if ($sourceRootEnv.Count -gt 1 -or ($sourceRootEnv.Count -eq 1 -and $sourceRootEnv[0].Substring('MIRIAN_AI_SOURCE_ROOT='.Length).TrimEnd('/') -cne $mounts[0].Destination.TrimEnd('/'))) { throw 'Edge source root does not match the inspected mount; no sync performed.' }
$dbJson = & docker --context $dockerContext inspect supabase_db_mirian-ai-local-homolog 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Isolated database inspect failed; no sync performed.' }
try { $db = ($dbJson -join "`n") | ConvertFrom-Json } catch { throw 'Isolated database inspect was invalid; no sync performed.' }
if ($db.Count -ne 1 -or $db[0].Config.Labels.'com.docker.compose.project' -cne $projectId) { throw 'Isolated database project label mismatch; no sync performed.' }
foreach ($uri in @('http://127.0.0.1:54321/auth/v1/health', 'http://127.0.0.1:54321/rest/v1/')) {
    try { $health = Invoke-WebRequest -UseBasicParsing -Uri $uri -TimeoutSec 5 } catch { throw 'Isolated Supabase endpoint preflight failed; no sync performed.' }
    if ([int]$health.StatusCode -lt 200 -or [int]$health.StatusCode -ge 300) { throw 'Isolated Supabase endpoint preflight failed; no sync performed.' }
}

# The runtime identity is computed from this embedded manifest. Refresh it from
# the authorized worktree before copying the read-only bind mount, and verify it
# is deterministic before any mounted files are changed.
& node $fingerprintGenerator
if ($LASTEXITCODE -ne 0) { throw 'Worktree source fingerprint generation failed; mount not changed.' }
& node $fingerprintGenerator --check
if ($LASTEXITCODE -ne 0) { throw 'Worktree source fingerprint validation failed; mount not changed.' }

$backup = Join-Path $repo ('.codex-checkpoints\mirian-ai-edge-before-ac-campaign-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup -Force | Out-Null
foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) { Copy-Item -LiteralPath (Join-Path $target $name) -Destination $backup -Recurse -Force }
$sourceFingerprintPath = Join-Path $target 'sourceFingerprint.ts'
$sourceFingerprintExisted = Test-Path -LiteralPath $sourceFingerprintPath -PathType Leaf
if ($sourceFingerprintExisted) { Copy-Item -LiteralPath $sourceFingerprintPath -Destination $backup -Force }
$beforeHash = Get-ScopedDigest $target
if ((Get-ScopedDigest $backup) -ne $beforeHash) { throw 'Pre-sync backup verification failed; mount not changed.' }
if ($sourceFingerprintExisted -and (Get-FileSha256 $sourceFingerprintPath) -ne (Get-FileSha256 (Join-Path $backup 'sourceFingerprint.ts'))) { throw 'Pre-sync runtime manifest backup verification failed; mount not changed.' }
@{ project = $projectId; container = $edgeName; target = $target; mountedDestination = $mounts[0].Destination; mountedDigest = $beforeHash; sourceFingerprintExisted = $sourceFingerprintExisted; backedUpAt = (Get-Date).ToUniversalTime().ToString('o'); databaseRestarted = $false; otherContainersRestarted = $false } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'rollback-metadata.json') -Encoding UTF8
foreach ($name in @('mirian-ai', '_shared')) {
    $destination = Join-Path $target $name
    Get-ChildItem -LiteralPath $destination -Force | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath (Join-Path $source $name) -Force | Copy-Item -Destination $destination -Recurse -Force
}
foreach ($name in @('deno.json', 'deno.lock')) { Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $target $name) -Force }
Copy-Item -LiteralPath (Join-Path $source 'sourceFingerprint.ts') -Destination (Join-Path $target 'sourceFingerprint.ts') -Force
$worktreeHash = Get-ScopedDigest $source
$mountHash = Get-ScopedDigest $target
if ($worktreeHash -ne $mountHash) { throw 'Post-sync SHA mismatch; Edge was not restarted. Backup retained.' }
if ((Get-FileSha256 (Join-Path $source 'sourceFingerprint.ts')) -ne (Get-FileSha256 (Join-Path $target 'sourceFingerprint.ts'))) { throw 'Runtime manifest copy mismatch; Edge was not restarted. Backup retained.' }
& docker --context $dockerContext restart $edgeName | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Only Edge restart failed. Backup retained.' }
[pscustomobject]@{ project = $projectId; container = $edgeName; backup = $backup; backupSha256 = $beforeHash; worktreeAndMountSha256 = $worktreeHash; onlyEdgeRestarted = $true; databaseOrAuthRestarted = $false; productionTouched = $false } | ConvertTo-Json -Compress
