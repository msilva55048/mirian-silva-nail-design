param(
    [Parameter(Mandatory = $true)][string]$Backup,
    [string]$DockerContext = 'desktop-linux',
    [switch]$WhatIf
)
$ErrorActionPreference = 'Stop'

$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$checkpointRoot = [IO.Path]::GetFullPath((Join-Path $repo '.codex-checkpoints'))
$backupPath = [IO.Path]::GetFullPath($Backup)
$edgeName = 'supabase_edge_runtime_mirian-ai-local-homolog'
$projectId = 'mirian-ai-local-homolog'
$expectedDestination = '/Users/Notebook/AppData/Local/Temp/mirian-ai-local-functional/supabase/functions'

if (-not $backupPath.StartsWith($checkpointRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Rollback backup must be inside this worktree .codex-checkpoints directory.'
}
if (-not (Test-Path -LiteralPath $backupPath -PathType Container)) { throw 'Rollback backup directory is missing.' }
$metadataPath = Join-Path $backupPath 'rollback-metadata.json'
if (-not (Test-Path -LiteralPath $metadataPath -PathType Leaf)) { throw 'Rollback metadata is missing.' }
$metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
if ($metadata.project -ne $projectId -or $metadata.container -ne $edgeName -or $metadata.sourceFingerprintExisted -isnot [bool]) {
    throw 'Rollback metadata does not match the isolated Edge contract.'
}

function Get-ScopedDigest([string]$root) {
    $lines = [Collections.Generic.List[string]]::new()
    foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) {
        $path = Join-Path $root $name
        if (Test-Path -LiteralPath $path -PathType Container) {
            $prefix = (Get-Item -LiteralPath $path).FullName.TrimEnd('\') + '\'
            foreach ($item in Get-ChildItem -LiteralPath $path -File -Force -Recurse | Sort-Object FullName) {
                $relative = $item.FullName.Substring($prefix.Length).Replace('\', '/')
                $hash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
                $lines.Add("$name/$relative|$hash")
            }
        } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
            $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
            $lines.Add("$name|$hash")
        } else { throw "Required rollback input is missing: $name" }
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($lines.ToArray() -join "`n")))).Replace('-', '').ToLowerInvariant()) }
    finally { $sha.Dispose() }
}

$dockerJson = & docker --context $DockerContext inspect $edgeName 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Isolated Edge inspect failed; rollback not performed.' }
$edge = ($dockerJson -join "`n") | ConvertFrom-Json
if ($edge.Config.Labels.'com.docker.compose.project' -ne $projectId -or $edge.State.Status -ne 'running') { throw 'Isolated Edge project/status mismatch; rollback not performed.' }
$mounts = @($edge.Mounts | Where-Object { $_.Destination.TrimEnd('/') -match '/supabase/functions$' })
if ($mounts.Count -ne 1 -or $mounts[0].RW -ne $false -or $mounts[0].Destination.TrimEnd('/') -cne $expectedDestination) { throw 'Isolated Edge read-only mount mismatch; rollback not performed.' }
$mountSource = $mounts[0].Source
if ($mountSource -match '^/run/desktop/mnt/host/([A-Za-z])/(.*)$') { $mountSource = "$($Matches[1].ToUpperInvariant()):\$($Matches[2] -replace '/', '\')" }
$target = [IO.Path]::GetFullPath($mountSource)
if ($target -ine [IO.Path]::GetFullPath([string]$metadata.target)) { throw 'Mounted path differs from the recorded backup target; rollback not performed.' }
$stack = Split-Path (Split-Path $target -Parent) -Parent
$configText = Get-Content -LiteralPath (Join-Path $stack 'supabase\config.toml') -Raw
if ($configText -notmatch '(?m)^\s*project_id\s*=\s*"mirian-ai-local-homolog"\s*$') { throw 'Mounted config project_id mismatch; rollback not performed.' }
$supabaseUrlEnv = @($edge.Config.Env | Where-Object { $_ -like 'SUPABASE_URL=*' } | Select-Object -First 1)
if ($supabaseUrlEnv.Count -ne 1 -or ([Uri]$supabaseUrlEnv[0].Substring('SUPABASE_URL='.Length)).Host -cne 'kong') { throw 'Edge is not connected to isolated Kong; rollback not performed.' }
if ((Get-ScopedDigest $backupPath) -ne [string]$metadata.mountedDigest) { throw 'Rollback backup digest mismatch; rollback not performed.' }
$backupManifest = Join-Path $backupPath 'sourceFingerprint.ts'
if ($metadata.sourceFingerprintExisted -and -not (Test-Path -LiteralPath $backupManifest -PathType Leaf)) { throw 'Recorded manifest is absent from backup; rollback not performed.' }
$mountedDigest = Get-ScopedDigest $target
if ($WhatIf) {
    [pscustomobject]@{ project = $projectId; targetVerified = $target; backupDigest = $metadata.mountedDigest; mountedDigest = $mountedDigest; rollbackWouldRestore = ($mountedDigest -ne [string]$metadata.mountedDigest); preflightOnly = $true; restartPerformed = $false; productionTouched = $false } | ConvertTo-Json -Compress
    exit 0
}

# Preserve the currently mounted version before restoring the exact pre-sync snapshot.
$currentBackup = Join-Path $repo ('.codex-checkpoints\mirian-ai-edge-before-rollback-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $currentBackup -Force | Out-Null
foreach ($name in @('mirian-ai', '_shared', 'deno.json', 'deno.lock')) { Copy-Item -LiteralPath (Join-Path $target $name) -Destination $currentBackup -Recurse -Force }
$currentManifest = Join-Path $target 'sourceFingerprint.ts'
if (Test-Path -LiteralPath $currentManifest -PathType Leaf) { Copy-Item -LiteralPath $currentManifest -Destination $currentBackup -Force }
$currentDigest = Get-ScopedDigest $currentBackup
if ($currentDigest -ne (Get-ScopedDigest $target)) { throw 'Current Edge snapshot verification failed; rollback not performed.' }

foreach ($name in @('mirian-ai', '_shared')) {
    $destination = Join-Path $target $name
    if ([IO.Path]::GetFullPath($destination).StartsWith($target + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -eq $false) { throw 'Refusing to modify a path outside the mounted functions directory.' }
    Get-ChildItem -LiteralPath $destination -Force | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath (Join-Path $backupPath $name) -Force | Copy-Item -Destination $destination -Recurse -Force
}
foreach ($name in @('deno.json', 'deno.lock')) { Copy-Item -LiteralPath (Join-Path $backupPath $name) -Destination (Join-Path $target $name) -Force }
if ($metadata.sourceFingerprintExisted) { Copy-Item -LiteralPath $backupManifest -Destination (Join-Path $target 'sourceFingerprint.ts') -Force }
elseif (Test-Path -LiteralPath $currentManifest -PathType Leaf) { Remove-Item -LiteralPath $currentManifest -Force }

if ((Get-ScopedDigest $target) -ne [string]$metadata.mountedDigest) { throw 'Restored Edge source does not match the pre-sync backup.' }
& docker --context $DockerContext restart $edgeName | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Only the isolated Edge restart failed after restore.' }
$after = (& docker --context $DockerContext inspect $edgeName | ConvertFrom-Json)[0]
if ($after.State.Status -ne 'running') { throw 'Restored Edge is not running; current snapshot remains preserved.' }
[pscustomobject]@{ project = $projectId; container = $edgeName; restoredFrom = $backupPath; restoredDigest = $metadata.mountedDigest; preRollbackSnapshot = $currentBackup; onlyEdgeRestarted = $true; databaseOrAuthRestarted = $false; productionTouched = $false } | ConvertTo-Json -Compress
