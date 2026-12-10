$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stack = Join-Path $env:LOCALAPPDATA 'Temp\mirian-ai-local-functional'
$target = Join-Path $stack 'supabase\functions'
$source = Join-Path $repo 'frontend\supabase\functions'
$fingerprintGenerator = Join-Path $repo 'scripts\mirian-ai-source-fingerprint.mjs'
$edgeName = 'supabase_edge_runtime_mirian-ai-local-homolog'
$projectId = 'mirian-ai-local-homolog'
$dockerContext = 'desktop-linux'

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
        } else {
            $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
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
if ([IO.Path]::GetFullPath($mountSource) -ine [IO.Path]::GetFullPath($target)) { throw 'Edge functions mount is not the confirmed isolated CLI stack; no sync performed.' }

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
Copy-Item -LiteralPath (Join-Path $target 'sourceFingerprint.ts') -Destination $backup -Force
$beforeHash = Get-ScopedDigest $target
if ((Get-ScopedDigest $backup) -ne $beforeHash) { throw 'Pre-sync backup verification failed; mount not changed.' }
if ((Get-FileHash -LiteralPath (Join-Path $target 'sourceFingerprint.ts') -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $backup 'sourceFingerprint.ts') -Algorithm SHA256).Hash) { throw 'Pre-sync runtime manifest backup verification failed; mount not changed.' }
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
if ((Get-FileHash -LiteralPath (Join-Path $source 'sourceFingerprint.ts') -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $target 'sourceFingerprint.ts') -Algorithm SHA256).Hash) { throw 'Runtime manifest copy mismatch; Edge was not restarted. Backup retained.' }
& docker --context $dockerContext restart $edgeName | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Only Edge restart failed. Backup retained.' }
[pscustomobject]@{ project = $projectId; container = $edgeName; backup = $backup; backupSha256 = $beforeHash; worktreeAndMountSha256 = $worktreeHash; onlyEdgeRestarted = $true; databaseOrAuthRestarted = $false; productionTouched = $false } | ConvertTo-Json -Compress
