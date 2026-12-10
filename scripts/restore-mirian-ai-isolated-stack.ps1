[CmdletBinding()]
param(
    [ValidateSet('Diagnose', 'Apply', 'ProviderFreeApply')]
    [string]$Mode = 'Diagnose',
    [string]$DockerContext = 'desktop-linux',
    [string]$StackRoot = (Join-Path $env:LOCALAPPDATA 'Temp\mirian-ai-local-functional')
)

# Windows PowerShell 5.1 compatible. Diagnose is read-only; Apply is explicit.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$script:AuthorizedBase = 'a8fea3566a0b25c0d0121aa89445557d3b5ae2b6'
$script:ProjectId = 'mirian-ai-local-homolog'
$script:EdgeName = 'supabase_edge_runtime_mirian-ai-local-homolog'
$script:DbName = 'supabase_db_mirian-ai-local-homolog'
$script:Stage = 'startup'
$script:EnvironmentSnapshot = @{}
$script:VectorWasRunning = $false
$script:VectorName = $null
$script:OverrideWasWritten = $false
$script:OverrideHadExisted = $false
$script:OverrideBackup = $null
$script:UseComposeRecreate = $false
$script:ComposeFallbackReason = $null
$script:Report = [ordered]@{
    mode = $Mode
    powershell = $PSVersionTable.PSVersion.ToString()
    worktree = 'not-checked'
    authorizedBase = $script:AuthorizedBase
    docker = 'not-checked'
    composeMetadata = 'not-checked'
    providerCredentialsPresent = $false
    providerModelsValid = $false
    sourceLinksChecked = $false
    backupValidated = $false
    directWorktreeMount = 'not-checked'
    edgeRestarted = $false
    endpointHealth = 'not-checked'
    runtimeVersionReportedByFunctionalRequest = 'not-run'
    runtimeVersionEvidence = 'not-run'
    readOnlyFunctionalIntegration = 'not-run'
    integrationFunctionalValidated = $false
    providerRagLedgerFunctional = 'not-run'
    providerRagLedgerMetrics = 'not-run'
    infrastructureRecovered = $false
    full560Homologation = 'not-run'
    productionTouched = $false
    inferenceCalls = 0
    estimatedAdditionalCost = 'R$ 0,00'
    rollback = 'not-needed'
    failureStage = $null
    failureLine = $null
    failure = $null
}

function Invoke-Docker {
    param([Parameter(Mandatory)][string[]]$DockerArgs)
    $out = & docker --context $DockerContext @DockerArgs 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw "Docker command failed at '$script:Stage' (exit $LASTEXITCODE)."
    }
    return $out
}

function Invoke-DockerJson {
    param([Parameter(Mandatory)][string[]]$DockerArgs)
    $raw = Invoke-Docker -DockerArgs $DockerArgs
    return (($raw -join "`n") | ConvertFrom-Json)
}

function Convert-HostPath {
    param([Parameter(Mandatory)][string]$Path)
    if ($Path -match '^/run/desktop/mnt/host/([A-Za-z])/(.*)$') {
        $drive = $Matches[1].ToUpperInvariant()
        $tail = $Matches[2] -replace '/', '\'
        return [IO.Path]::GetFullPath("${drive}:\$tail")
    }
    return [IO.Path]::GetFullPath(($Path -replace '/', '\'))
}

function Assert-NoReparsePoints {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        throw "Required directory is missing: $Path"
    }
    $root = Get-Item -LiteralPath $Path -Force
    if ($root.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "A junction/symlink root is not allowed: $Path"
    }
    $links = @(Get-ChildItem -LiteralPath $Path -Force -Recurse -ErrorAction Stop |
        Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint })
    if ($links.Count -gt 0) {
        throw "Junction/symlink found under an involved directory: $Path"
    }
}

function Get-TreeManifest {
    param([Parameter(Mandatory)][string]$Path)
    Assert-NoReparsePoints -Path $Path
    $prefix = (Get-Item -LiteralPath $Path).FullName.TrimEnd('\') + '\'
    [string[]]$files = @(Get-ChildItem -LiteralPath $Path -File -Force -Recurse -ErrorAction Stop |
        ForEach-Object { $_.FullName })
    [Array]::Sort($files, [StringComparer]::Ordinal)
    $manifest = foreach ($filePath in $files) {
        $file = Get-Item -LiteralPath $filePath -Force
        $relative = $file.FullName.Substring($prefix.Length).Replace('\', '/')
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        "$relative|$hash"
    }
    return @($manifest)
}

function Get-TreeDigest {
    param([Parameter(Mandatory)][string[]]$Paths)
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($path in $Paths) {
        if (Test-Path -LiteralPath $path -PathType Container) {
            foreach ($entry in (Get-TreeManifest -Path $path)) {
                $parts = $entry -split '\|', 2
                $lines.Add("$([IO.Path]::GetFileName($path))/$($parts[0])|$($parts[1])")
            }
        } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
            $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
            $lines.Add("$([IO.Path]::GetFileName($path))|$hash")
        } else {
            throw "Source identity input is missing: $path"
        }
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes(($lines.ToArray() -join "`n"))
        return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Invoke-Compose {
    param([Parameter(Mandatory)][string[]]$ComposeArgs, [switch]$WithOverride)
    $composeArguments = @('compose', '--project-directory', $script:ComposeProjectDirectory,
        '--project-name', $script:ProjectId) + $script:ComposeFileArgs + $ComposeArgs
    if ($WithOverride) {
        $composeArguments = @('compose', '--project-directory', $script:ComposeProjectDirectory,
            '--project-name', $script:ProjectId) + $script:ComposeFileArgs + @('-f', $script:OverridePath) + $ComposeArgs
    }
    return Invoke-Docker -DockerArgs $composeArguments
}

function Get-ComposeConfig {
    param([switch]$WithOverride)
    $composeArguments = @('compose', '--project-directory', $script:ComposeProjectDirectory,
        '--project-name', $script:ProjectId) + $script:ComposeFileArgs
    if ($WithOverride) { $composeArguments += @('-f', $script:OverridePath) }
    $composeArguments += @('config', '--format', 'json')
    $raw = Invoke-Docker -DockerArgs $composeArguments
    return (($raw -join "`n") | ConvertFrom-Json)
}

function Read-SecureValue {
    param([Parameter(Mandatory)][string]$Prompt)
    $secure = Read-Host -Prompt $Prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Read-StatusEnvironment {
    param([Parameter(Mandatory)][string]$SupabaseExe)
    Push-Location $script:StackRoot
    try {
        $lines = & $SupabaseExe status -o env 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'Supabase local status command failed.' }
        $values = @{}
        foreach ($line in $lines) {
            if ("$line" -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
                $value = $Matches[2].Trim()
                if ($value.Length -ge 2 -and
                    (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                     ($value.StartsWith("'") -and $value.EndsWith("'")))) {
                    $value = $value.Substring(1, $value.Length - 2)
                }
                $values[$Matches[1]] = $value
            }
        }
        return $values
    } finally { Pop-Location }
}

function Get-HttpStatus {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [Parameter(Mandatory)][string]$Method,
        [hashtable]$Headers = @{},
        [string]$Body
    )
    try {
        $params = @{ Uri = $Uri; Method = $Method; Headers = $Headers; TimeoutSec = 8; UseBasicParsing = $true }
        if ($PSBoundParameters.ContainsKey('Body')) {
            $params.Body = $Body
            $params.ContentType = 'application/json'
        }
        $response = Invoke-WebRequest @params
        return [int]$response.StatusCode
    } catch {
        if ($null -ne $_.Exception.Response -and $null -ne $_.Exception.Response.StatusCode) {
            return [int]$_.Exception.Response.StatusCode
        }
        return 0
    }
}

function Get-StatusValue {
    param([hashtable]$Values, [string[]]$Names)
    foreach ($name in $Names) {
        if ($Values.ContainsKey($name) -and -not [string]::IsNullOrWhiteSpace($Values[$name])) {
            return [string]$Values[$name]
        }
    }
    return $null
}

function Compare-ComposeChangeScope {
    param($BaseConfig, $MergedConfig, [string]$Service, [string]$Target, [string]$Source)
    $baseService = $BaseConfig.services.PSObject.Properties[$Service].Value
    $mergedService = $MergedConfig.services.PSObject.Properties[$Service].Value
    if ($null -eq $baseService -or $null -eq $mergedService) {
        throw 'Compose service could not be found in its resolved configuration.'
    }

    $baseClone = $baseService | ConvertTo-Json -Depth 80 -Compress | ConvertFrom-Json
    $mergedClone = $mergedService | ConvertTo-Json -Depth 80 -Compress | ConvertFrom-Json
    $baseClone.volumes = @($baseService.volumes | Where-Object { $_.target -ne $Target })
    $mergedClone.volumes = @($mergedService.volumes | Where-Object { $_.target -ne $Target })
    if ($null -eq $baseClone.environment) { $baseClone | Add-Member -NotePropertyName environment -NotePropertyValue ([pscustomobject]@{}) -Force }
    if ($null -eq $mergedClone.environment) { $mergedClone | Add-Member -NotePropertyName environment -NotePropertyValue ([pscustomobject]@{}) -Force }
    foreach ($name in @('MIRIAN_AI_FUNCTION_VERSION', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'MIRIAN_AI_PROVIDER', 'MIRIAN_AI_MODEL', 'MIRIAN_AI_EMBEDDING_MODEL')) {
        $baseClone.environment.PSObject.Properties.Remove($name)
        $mergedClone.environment.PSObject.Properties.Remove($name)
    }
    $baseJson = $baseClone | ConvertTo-Json -Depth 80 -Compress
    $mergedJson = $mergedClone | ConvertTo-Json -Depth 80 -Compress
    if ($baseJson -ne $mergedJson) {
        throw 'Compose override changes service settings beyond the function mount and version marker.'
    }

    $newMounts = @($mergedService.volumes | Where-Object { $_.target -eq $Target })
    if ($newMounts.Count -ne 1 -or $newMounts[0].type -ne 'bind' -or
        [IO.Path]::GetFullPath((Convert-HostPath $newMounts[0].source)) -ne [IO.Path]::GetFullPath($Source)) {
        throw 'Resolved Compose config does not mount the worktree directly at the Edge functions path.'
    }
}

function Get-OptionalObjectProperty {
    param($Object, [Parameter(Mandatory)][string]$Name)
    if ($null -eq $Object) { return $null }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Get-ContainerEnvironmentMap {
    param($Container)
    $map = @{}
    foreach ($entry in $Container.Config.Env) {
        $index = $entry.IndexOf('=')
        if ($index -gt 0) { $map[$entry.Substring(0, $index)] = $entry.Substring($index + 1) }
    }
    return $map
}

function Replace-DirectoryContents {
    param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Destination)
    Assert-NoReparsePoints -Path $Source
    Assert-NoReparsePoints -Path $Destination
    $sourceFull = [IO.Path]::GetFullPath($Source).TrimEnd('\')
    $destinationFull = [IO.Path]::GetFullPath($Destination).TrimEnd('\')
    if ($sourceFull.Equals($destinationFull, [StringComparison]::OrdinalIgnoreCase) -or
        $sourceFull.StartsWith($destinationFull + '\', [StringComparison]::OrdinalIgnoreCase) -or
        $destinationFull.StartsWith($sourceFull + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Source and destination overlap; refusing directory replacement.'
    }
    Get-ChildItem -LiteralPath $Destination -Force -ErrorAction Stop | Remove-Item -Recurse -Force -ErrorAction Stop
    Get-ChildItem -LiteralPath $Source -Force -ErrorAction Stop | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $Destination -Recurse -Force -ErrorAction Stop
    }
}

function Restore-FunctionBackup {
    param([Parameter(Mandatory)][string]$BackupFunctions, [Parameter(Mandatory)][string]$DestinationFunctions)
    foreach ($name in @('mirian-ai', '_shared')) {
        $destination = Join-Path $DestinationFunctions $name
        if (-not (Test-Path -LiteralPath $destination -PathType Container)) { New-Item -ItemType Directory -Path $destination | Out-Null }
        Replace-DirectoryContents -Source (Join-Path $BackupFunctions $name) -Destination $destination
    }
    foreach ($name in @('deno.json', 'deno.lock')) {
        Copy-Item -LiteralPath (Join-Path $BackupFunctions $name) -Destination (Join-Path $DestinationFunctions $name) -Force
    }
}

function Get-TrackedState {
    $probe = & git -C $script:RepoRoot rev-parse --is-inside-work-tree 2>&1
    if (($probe -join "`n").Trim() -ne 'true') { throw 'Could not validate Git before capturing tracked worktree state.' }
    $state = & git -C $script:RepoRoot status --porcelain=v1 --untracked-files=no 2>&1
    $gitErrors = @($state | Where-Object { "$_" -match '^(fatal|error):' })
    if ($gitErrors.Count -gt 0) {
        throw 'Could not capture tracked worktree state.'
    }
    return ($state -join "`n")
}

function Restore-ProcessEnvironment {
    foreach ($name in $script:EnvironmentSnapshot.Keys) {
        if ($null -eq $script:EnvironmentSnapshot[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        } else {
            Set-Item -LiteralPath "Env:$name" -Value $script:EnvironmentSnapshot[$name]
        }
    }
}

function Invoke-IntegrationSmoke {
    param(
        [Parameter(Mandatory)][string]$SupabaseExe,
        [Parameter(Mandatory)][string]$VersionMarker,
        [Parameter(Mandatory)][string]$SourceDigest,
        [Parameter(Mandatory)][string]$SupabaseUrl,
        [Parameter(Mandatory)][string]$DatabaseUrl,
        [Parameter(Mandatory)][string]$PublishableKey
    )
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required for the read-only integration E2E.' }
    $parsedApiUri = New-Object -TypeName System.Uri -ArgumentList $SupabaseUrl
    $apiOrigin = $parsedApiUri.GetLeftPart([UriPartial]::Authority)
    if ($apiOrigin -ne 'http://127.0.0.1:54321') { throw 'Local API URL is not the isolated loopback endpoint.' }
    $SupabaseUrl = $apiOrigin.TrimEnd('/')
    $db = [Uri]$DatabaseUrl
    if ($db.Scheme -notin @('postgres', 'postgresql') -or $db.Host -notin @('127.0.0.1', 'localhost') -or $db.Port -ne 54322) {
        throw 'Database URL is not the expected isolated local database.'
    }

    $email = $env:MIRIAN_AI_TEST_ADMIN_EMAIL
    if ([string]::IsNullOrWhiteSpace($email)) { $email = Read-Host 'E-mail da administradora fictícia da homologação (@homolog.invalid)' }
    if ($email -notmatch '@homolog\.invalid$') { throw 'A conta de integração deve ser exclusivamente fictícia (@homolog.invalid).' }
    $password = $env:MIRIAN_AI_TEST_ADMIN_PASSWORD
    $passwordWasPrompted = $false
    if ([string]::IsNullOrWhiteSpace($password)) {
        $password = Read-SecureValue 'Senha da conta administrativa fictícia (entrada oculta)'
        $passwordWasPrompted = $true
    }
    if ([string]::IsNullOrWhiteSpace($password)) { throw 'A senha da conta fictícia está vazia.' }

    $script:EnvironmentSnapshot['SUPABASE_URL'] = $env:SUPABASE_URL
    $script:EnvironmentSnapshot['SUPABASE_DB_URL'] = $env:SUPABASE_DB_URL
    $script:EnvironmentSnapshot['SUPABASE_PUBLISHABLE_KEY'] = $env:SUPABASE_PUBLISHABLE_KEY
    $script:EnvironmentSnapshot['MIRIAN_AI_TEST_ADMIN_EMAIL'] = $env:MIRIAN_AI_TEST_ADMIN_EMAIL
    $script:EnvironmentSnapshot['MIRIAN_AI_TEST_ADMIN_PASSWORD'] = $env:MIRIAN_AI_TEST_ADMIN_PASSWORD
    $script:EnvironmentSnapshot['GITHUB_SHA'] = $env:GITHUB_SHA
    $script:EnvironmentSnapshot['MIRIAN_AI_EVIDENCE_PATH'] = $env:MIRIAN_AI_EVIDENCE_PATH
    $script:EnvironmentSnapshot['MIRIAN_AI_LOCAL_DB_CONTAINER'] = $env:MIRIAN_AI_LOCAL_DB_CONTAINER
    $script:EnvironmentSnapshot['MIRIAN_AI_DOCKER_CONTEXT'] = $env:MIRIAN_AI_DOCKER_CONTEXT
    $env:SUPABASE_URL = $SupabaseUrl
    $env:SUPABASE_DB_URL = $DatabaseUrl
    $env:SUPABASE_PUBLISHABLE_KEY = $PublishableKey
    $env:MIRIAN_AI_TEST_ADMIN_EMAIL = $email
    $env:MIRIAN_AI_TEST_ADMIN_PASSWORD = $password
    $env:GITHUB_SHA = $VersionMarker
    $env:MIRIAN_AI_LOCAL_DB_CONTAINER = $script:DbName
    $env:MIRIAN_AI_DOCKER_CONTEXT = $DockerContext
    $evidence = Join-Path $script:RepoRoot ('.codex-checkpoints\mirian-ai-local-edge-integration-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.ndjson')
    $env:MIRIAN_AI_EVIDENCE_PATH = $evidence

    try {
        $before = Get-TrackedState
        $startedAtUtc = (Get-Date).ToUniversalTime().AddSeconds(-2).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        Push-Location $script:RepoRoot
        try {
            $out = & node 'scripts/mirian-ai-next-appointment-e2e.mjs' 2>$null
            $exit = $LASTEXITCODE
        } finally { Pop-Location }
        $summaryLine = @($out | Where-Object { "$_" -match '"type":"mirian-ai-e2e-summary"' } | Select-Object -Last 1)
        if ($exit -ne 0 -or $summaryLine.Count -ne 1) {
            throw 'Read-only functional E2E failed; raw output was withheld.'
        }
        $summary = ($summaryLine[0] | ConvertFrom-Json)
        if ($summary.productionWrites -ne $false -or
            [int]$summary.total -ne 16 -or [int]$summary.failed -ne 0) {
            throw 'Read-only E2E did not meet the expected 16/16 isolated SQL-comparison result.'
        }
        $versions = @($summary.requests | ForEach-Object { $_.functionVersion } | Where-Object { $_ } | Sort-Object -Unique)
        if ($versions.Count -ne 1 -or $versions[0] -ne $VersionMarker) {
            throw 'Authenticated function responses did not report the expected runtime version marker.'
        }
        $sourceDigests = @($summary.requests | ForEach-Object { $_.sourceSha256 } | Where-Object { $_ } | Sort-Object -Unique)
        if ($sourceDigests.Count -ne 1 -or $sourceDigests[0] -ne $SourceDigest) {
            throw 'Authenticated function responses did not report the exact source tree SHA-256.'
        }
        if ((Get-TrackedState) -ne $before) { throw 'Tracked local worktree changes changed during the integration run.' }
        $Report.runtimeVersionReportedByFunctionalRequest = $VersionMarker
        $Report.runtimeSourceDigestReportedByFunctionalRequest = $SourceDigest
        $Report.readOnlyFunctionalIntegration = 'passed: 16/16 authenticated Edge responses matched independent isolated PostgreSQL results; inference measured independently from the isolated ledger; no production writes'
        return [pscustomobject]@{ startedAtUtc = $startedAtUtc; summary = $summary; functionVersion = $VersionMarker }
    } finally {
        if ($passwordWasPrompted) { $password = $null }
        Restore-ProcessEnvironment
    }
}

try {
    $script:Stage = 'PowerShell compatibility'
    if ($PSVersionTable.PSVersion -lt [Version]'5.1') {
        throw 'PowerShell 5.1 or newer is required; no change has been made.'
    }

    $script:Stage = 'worktree/base validation'
    $script:RepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    $top = (& git -C $script:RepoRoot rev-parse --show-toplevel 2>$null | Select-Object -First 1)
    $head = (& git -C $script:RepoRoot rev-parse HEAD 2>$null | Select-Object -First 1)
    $branch = (& git -C $script:RepoRoot branch --show-current 2>$null | Select-Object -First 1)
    $normalizedTop = [IO.Path]::GetFullPath($top)
    if ([string]::IsNullOrWhiteSpace($top) -or [string]::IsNullOrWhiteSpace($head) -or [string]::IsNullOrWhiteSpace($branch)) { throw 'Git did not return the required worktree identity.' }
    if ($normalizedTop -ine $script:RepoRoot) { throw 'Git worktree root does not match the recovery script directory.' }
    if ($branch -ne 'homolog/mirian-ai-functional') { throw "Recovery requires branch homolog/mirian-ai-functional; observed '$branch'." }
    if ($head -ne $script:AuthorizedBase) { throw "Recovery requires authorized base a8fea356; observed '$head'." }
    $script:Report.worktree = 'confirmed: homolog/mirian-ai-functional at authorized base; local edits untouched'

    $sourceFunctions = Join-Path $script:RepoRoot 'frontend\supabase\functions'
    $sourceAi = Join-Path $sourceFunctions 'mirian-ai'
    $sourceShared = Join-Path $sourceFunctions '_shared'
    foreach ($path in @(
        (Join-Path $sourceAi 'index.ts'),
        (Join-Path $sourceShared 'aiProvider.ts'),
        (Join-Path $sourceFunctions 'deno.json'),
        (Join-Path $sourceFunctions 'deno.lock')
    )) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required current worktree file is missing: $path" }
    }
    Assert-NoReparsePoints -Path $sourceAi
    Assert-NoReparsePoints -Path $sourceShared
    foreach ($configFile in @('deno.json', 'deno.lock')) {
        $configPath = Join-Path $sourceFunctions $configFile
        if ((Get-Item -LiteralPath $configPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw $configFile
        }
    }
    if ((Get-Item -LiteralPath $script:RepoRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Worktree root is a junction/symlink; direct mounting would be ambiguous.'
    }
    $script:Report.sourceLinksChecked = $true

    $script:StackRoot = [IO.Path]::GetFullPath($StackRoot)
    $expectedStackRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Temp\mirian-ai-local-functional'))
    if (-not $script:StackRoot.Equals($expectedStackRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Only the confirmed local Temp stack path is allowed; production and other projects are out of scope.'
    }
    $stackConfig = Join-Path $script:StackRoot 'supabase\config.toml'
    $oldFunctions = Join-Path $script:StackRoot 'supabase\functions'
    if (-not (Test-Path -LiteralPath $stackConfig -PathType Leaf)) { throw 'Isolated Supabase config was not found at the confirmed local stack path.' }
    if ((Get-Item -LiteralPath $stackConfig -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Supabase config is a junction/symlink; refusing to use an indirect stack configuration.'
    }
    Assert-NoReparsePoints -Path $oldFunctions
    $sourceFull = [IO.Path]::GetFullPath($sourceFunctions).TrimEnd('\') + '\'
    $targetFull = [IO.Path]::GetFullPath($oldFunctions).TrimEnd('\') + '\'
    if ($sourceFull.StartsWith($targetFull, [StringComparison]::OrdinalIgnoreCase) -or
        $targetFull.StartsWith($sourceFull, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Source and temporary destination overlap; no file or container changes are safe.'
    }
    $configText = Get-Content -LiteralPath $stackConfig -Raw
    if ($configText -notmatch '(?m)^\s*project_id\s*=\s*"mirian-ai-local-homolog"\s*$') {
        throw 'Temporary stack project_id does not identify the isolated homologation project.'
    }
    $script:OverridePath = Join-Path $script:StackRoot 'mirian-ai-edge-worktree.override.yaml'

    $script:Stage = 'Docker context and isolated containers'
    $dockerVersion = Invoke-Docker -DockerArgs @('info', '--format', '{{.ServerVersion}}')
    if (-not ($dockerVersion -join '').Trim()) { throw 'Docker Engine did not return a server version.' }
    $script:Report.docker = 'running: version ' + ($dockerVersion -join '').Trim()
    $edge = (Invoke-DockerJson -DockerArgs @('inspect', $script:EdgeName))[0]
    $dbContainer = (Invoke-DockerJson -DockerArgs @('inspect', $script:DbName))[0]
    if ($edge.Config.Labels.'com.docker.compose.project' -ne $script:ProjectId -or
        $dbContainer.Name.TrimStart('/') -ne $script:DbName) {
        throw 'Edge isolation label or exact isolated database container name did not match.'
    }
    $serviceName = (Get-OptionalObjectProperty -Object $edge.Config.Labels -Name 'com.docker.compose.service')
    if (-not [string]::IsNullOrWhiteSpace($serviceName) -and $serviceName -notmatch '^[A-Za-z0-9_.-]+$') {
        throw 'Edge Compose service name is invalid.'
    }
    $mount = @($edge.Mounts | Where-Object { $_.Type -eq 'bind' -and $_.Destination.TrimEnd('/') -match 'functions$' })
    if ($mount.Count -ne 1) { throw 'Could not identify exactly one Edge functions bind mount.' }
    $oldMountPath = Convert-HostPath $mount[0].Source

    $labels = $edge.Config.Labels
    $composeDirRaw = (Get-OptionalObjectProperty -Object $labels -Name 'com.docker.compose.project.working_dir')
    $composeFilesRaw = (Get-OptionalObjectProperty -Object $labels -Name 'com.docker.compose.project.config_files')
    $script:ComposeFileArgs = @()
    $composeFiles = @()
    if (-not [string]::IsNullOrWhiteSpace($serviceName) -and
        -not [string]::IsNullOrWhiteSpace($composeDirRaw) -and -not [string]::IsNullOrWhiteSpace($composeFilesRaw)) {
        try {
            $script:ComposeProjectDirectory = Convert-HostPath $composeDirRaw
            $composeFiles = @($composeFilesRaw -split '[,;]' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
            foreach ($file in $composeFiles) {
                $resolved = if ([IO.Path]::IsPathRooted($file)) { [IO.Path]::GetFullPath($file) } else { [IO.Path]::GetFullPath((Join-Path $script:ComposeProjectDirectory $file)) }
                if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) { throw 'Compose file unavailable' }
                $script:ComposeFileArgs += @('-f', $resolved)
            }
            if ($composeFiles.Count -eq 0 -or -not (Test-Path -LiteralPath $script:ComposeProjectDirectory -PathType Container)) { throw 'Compose origin unavailable' }
            $null = Invoke-Docker -DockerArgs @('compose', 'version', '--short')
            $null = Get-ComposeConfig
            $script:UseComposeRecreate = $true
        } catch {
            $script:ComposeFallbackReason = 'Supabase container Compose metadata/files are unavailable or unresolved.'
            $script:UseComposeRecreate = $false
        }
    } else {
        $script:ComposeFallbackReason = 'Supabase CLI container has no usable service/Compose origin metadata.'
    }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker CLI is unavailable.' }
    $script:Report.composeMetadata = if ($script:UseComposeRecreate) {
        "confirmed: service=$serviceName; original project and Compose files resolve"
    } else {
        'unavailable; using validated backup plus in-place mounted-source replacement and container restart'
    }
    $projectContainers = @(Invoke-Docker -DockerArgs @('ps', '-a', '--filter', "label=com.docker.compose.project=$($script:ProjectId)", '--format', '{{.Names}}') |
        ForEach-Object { "$_".Trim() } | Where-Object { $_ })
    $vectorCandidates = @($projectContainers | Where-Object { $_ -match 'vector' })
    if ($vectorCandidates.Count -eq 0) {
        $exactVectorName = 'supabase_vector_' + $script:ProjectId
        $allNames = @(Invoke-Docker -DockerArgs @('ps', '-a', '--format', '{{.Names}}') | ForEach-Object { "$_".Trim() })
        if ($allNames -contains $exactVectorName) { $vectorCandidates = @($exactVectorName) }
    }
    if ($vectorCandidates.Count -gt 1) { throw 'Multiple Vector containers have the homologation label; refusing an ambiguous stop.' }
    if ($vectorCandidates.Count -eq 1) {
        $vector = (Invoke-DockerJson -DockerArgs @('inspect', $vectorCandidates[0]))[0]
        $vectorExactName = $vector.Name.TrimStart('/') -eq ('supabase_vector_' + $script:ProjectId)
        if ((Get-OptionalObjectProperty -Object $vector.Config.Labels -Name 'com.docker.compose.project') -ne $script:ProjectId -and
            -not $vectorExactName) {
            throw 'Vector candidate does not match the isolated Compose project label.'
        }
        $script:VectorName = $vectorCandidates[0]
        $script:VectorWasRunning = [bool]$vector.State.Running -or [bool]$vector.State.Restarting
    }
    $script:Report.vector = if ($configText -match '(?ms)\[analytics\]\s*enabled\s*=\s*false') {
        'analytics=false is already configured; stale Vector will be stopped only if it belongs to this isolated project'
    } else { 'analytics is enabled; Vector will not be modified by this script' }
    if ($configText -match '(?ms)\[analytics\]\s*enabled\s*=\s*false' -and $vectorCandidates.Count -ne 1) {
        throw 'Isolated analytics is disabled but the exact isolated Vector container could not be identified; no service was changed.'
    }

    $script:EnvironmentSnapshot = @{}
    $runtimeEnvironment = Get-ContainerEnvironmentMap -Container $edge
    $providerModelsValid = $runtimeEnvironment['MIRIAN_AI_PROVIDER'] -eq 'cloudflare-workers-ai' -and
        $runtimeEnvironment['MIRIAN_AI_MODEL'] -eq '@cf/zai-org/glm-4.7-flash' -and
        $runtimeEnvironment['MIRIAN_AI_EMBEDDING_MODEL'] -eq '@cf/baai/bge-m3'
    $script:Report.providerModelsValid = [bool]$providerModelsValid
    if ($Mode -eq 'Apply' -and -not $script:UseComposeRecreate -and -not $providerModelsValid) {
        throw 'Compose metadata is unavailable and the existing Edge provider/model settings do not match the approved free Cloudflare configuration; no container was stopped.'
    }
    $providerNames = @('CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN')
    $providerPresent = @{}
    foreach ($name in $providerNames) {
        $value = $runtimeEnvironment[$name]
        if ([string]::IsNullOrWhiteSpace($value) -and -not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
            $value = [Environment]::GetEnvironmentVariable($name)
        }
        if ($Mode -eq 'Apply' -and $script:UseComposeRecreate -and [string]::IsNullOrWhiteSpace($value)) {
            if ($name -eq 'CLOUDFLARE_API_TOKEN') { $value = Read-SecureValue 'Cloudflare API Token (entrada oculta; somente para o container isolado)' }
            else { $value = Read-Host 'Cloudflare Account ID para o container isolado' }
        }
        $providerPresent[$name] = -not [string]::IsNullOrWhiteSpace($value)
        if ($Mode -eq 'Apply' -and $providerPresent[$name]) {
            $script:EnvironmentSnapshot[$name] = [Environment]::GetEnvironmentVariable($name)
            Set-Item -LiteralPath "Env:$name" -Value $value
        }
        if ($Mode -eq 'ProviderFreeApply' -and $script:UseComposeRecreate -and $providerPresent[$name]) {
            $script:EnvironmentSnapshot[$name] = [Environment]::GetEnvironmentVariable($name)
            Set-Item -LiteralPath "Env:$name" -Value $value
        }
    }
    if ($Mode -eq 'Apply' -and $providerPresent['CLOUDFLARE_ACCOUNT_ID'] -and
        [Environment]::GetEnvironmentVariable('CLOUDFLARE_ACCOUNT_ID') -notmatch '^[a-fA-F0-9]{32}$') {
        throw 'Cloudflare Account ID is not a 32-character hexadecimal value; no container was stopped.'
    }
    if ($Mode -eq 'Apply' -and -not $script:UseComposeRecreate -and
        ($providerNames | Where-Object { [string]::IsNullOrWhiteSpace($runtimeEnvironment[$_]) }).Count -gt 0) {
        throw 'Compose metadata is unavailable and the existing Edge container lacks provider values; safe recreation cannot be guaranteed, so no service was stopped.'
    }
    $script:Report.providerCredentialsPresent = [bool]($providerPresent.Values -notcontains $false)

    $sourceDigest = Get-TreeDigest -Paths @(
        $sourceAi,
        $sourceShared,
        (Join-Path $sourceFunctions 'deno.json'),
        (Join-Path $sourceFunctions 'deno.lock')
    )
    $versionMarker = 'worktree-a8fea356-' + $sourceDigest.Substring(0, 16)

    if ($Mode -eq 'Diagnose') {
        if ($script:UseComposeRecreate) {
            $baseConfig = Get-ComposeConfig
            $service = $baseConfig.services.PSObject.Properties[$serviceName].Value
            if ($null -eq $service) { throw 'Original Compose configuration does not contain the running Edge service.' }
            $script:Report.directWorktreeMount = if ([IO.Path]::GetFullPath($oldMountPath) -eq [IO.Path]::GetFullPath($sourceFunctions)) {
                'already-mounted-directly'
            } else { 'would-switch-to-current-worktree' }
        } else {
            $script:Report.directWorktreeMount = 'unavailable without Compose metadata; safe fallback is backup-validated synchronization into existing isolated bind mount'
        }
        $script:Report.endpointHealth = 'not probed in Diagnose mode; no services are changed'
        $script:Report.infrastructureRecovered = $false
        $script:Report.full560Homologation = 'not-run'
    } else {
        if ($Mode -eq 'Apply' -and -not $script:Report.providerCredentialsPresent) {
            throw 'Required Cloudflare provider values are empty; no container was stopped.'
        }
        $supabaseCommand = Get-Command supabase -ErrorAction SilentlyContinue
        $statusExe = if ($null -ne $supabaseCommand) { $supabaseCommand.Source } else { $null }
        if (-not $statusExe) {
            $candidate = Join-Path $env:USERPROFILE 'supabase-cli\supabase.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $statusExe = $candidate }
        }
        if (-not $statusExe) { throw 'Supabase CLI was not found; no container was stopped.' }
        $status = Read-StatusEnvironment -SupabaseExe $statusExe
        $apiUrl = Get-StatusValue -Values $status -Names @('API_URL', 'SUPABASE_URL')
        $dbUrl = Get-StatusValue -Values $status -Names @('DB_URL', 'SUPABASE_DB_URL')
        $publishable = Get-StatusValue -Values $status -Names @('PUBLISHABLE_KEY', 'ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY')
        if (-not $apiUrl -or -not $dbUrl -or -not $publishable) { throw 'Local Supabase status is incomplete; no container was stopped.' }
        if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
            throw 'Node.js is required for functional integration verification; no container was stopped.'
        }

        $targetContainerPath = $mount[0].Destination
        $sourceYaml = $sourceFunctions.Replace('\', '/')
        $targetYaml = $targetContainerPath.Replace('\', '/')
        if ($sourceYaml.Contains('"') -or $targetYaml.Contains('"') -or
            ($script:UseComposeRecreate -and $serviceName.Contains('"'))) {
            throw 'Path cannot be safely represented in the generated Compose override.'
        }
        $yaml = @(
            'services:',
            "  $serviceName`:",
            '    volumes:',
            '      - type: bind',
            "        source: `"$sourceYaml`"",
            "        target: `"$targetYaml`"",
            '        bind:',
            '          create_host_path: false',
            '    environment:',
            '      MIRIAN_AI_FUNCTION_VERSION: "${MIRIAN_AI_FUNCTION_VERSION:?required}"',
            '      CLOUDFLARE_ACCOUNT_ID: "${CLOUDFLARE_ACCOUNT_ID:?required}"',
            '      CLOUDFLARE_API_TOKEN: "${CLOUDFLARE_API_TOKEN:?required}"',
            '      MIRIAN_AI_PROVIDER: "cloudflare-workers-ai"',
            '      MIRIAN_AI_MODEL: "@cf/zai-org/glm-4.7-flash"',
            '      MIRIAN_AI_EMBEDDING_MODEL: "@cf/baai/bge-m3"'
        ) -join "`n"

        $script:Stage = 'compose override preflight'
        if ($script:UseComposeRecreate) {
            $baseConfig = Get-ComposeConfig
            $script:EnvironmentSnapshot['MIRIAN_AI_FUNCTION_VERSION'] = [Environment]::GetEnvironmentVariable('MIRIAN_AI_FUNCTION_VERSION')
            $env:MIRIAN_AI_FUNCTION_VERSION = $versionMarker
        }
        $backupRoot = Join-Path $env:LOCALAPPDATA ('Temp\mirian-ai-edge-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
        $backupFunctions = Join-Path $backupRoot 'functions'
        $backupAi = Join-Path $backupFunctions 'mirian-ai'
        $backupShared = Join-Path $backupFunctions '_shared'
        New-Item -ItemType Directory -Path $backupAi -Force | Out-Null
        New-Item -ItemType Directory -Path $backupShared -Force | Out-Null

        # Backup is made and hash-validated before stopping/recreating Edge.
        foreach ($name in @('mirian-ai', '_shared')) {
            $from = Join-Path $oldFunctions $name
            $to = Join-Path $backupFunctions $name
            if (-not (Test-Path -LiteralPath $from -PathType Container)) { throw "Old mounted source is missing: $name" }
            $beforeManifest = Get-TreeManifest -Path $from
            Copy-Item -Path (Join-Path $from '*') -Destination $to -Recurse -Force
            $afterManifest = Get-TreeManifest -Path $to
            if (($beforeManifest -join "`n") -ne ($afterManifest -join "`n")) {
                throw "Backup validation failed for $name; no service was stopped."
            }
        }
        foreach ($name in @('deno.json', 'deno.lock')) {
            $from = Join-Path $oldFunctions $name
            if (-not (Test-Path -LiteralPath $from -PathType Leaf)) { throw "Old mounted config missing: $name" }
            Copy-Item -LiteralPath $from -Destination (Join-Path $backupFunctions $name)
            if ((Get-FileHash $from -Algorithm SHA256).Hash -ne
                (Get-FileHash (Join-Path $backupFunctions $name) -Algorithm SHA256).Hash) {
                throw "Backup validation failed for $name; no service was stopped."
            }
        }
        Assert-NoReparsePoints -Path $backupFunctions
        $script:Report.backupValidated = $true
        $script:Report.backupPath = $backupRoot

        if ($script:UseComposeRecreate) {
            $script:OverrideHadExisted = Test-Path -LiteralPath $script:OverridePath -PathType Leaf
            $script:OverrideBackup = Join-Path $backupRoot 'previous-override.yaml'
            if ($script:OverrideHadExisted) {
                if ((Get-Item -LiteralPath $script:OverridePath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                    throw 'Existing Compose override is a junction/symlink; refusing to overwrite it.'
                }
                Copy-Item -LiteralPath $script:OverridePath -Destination $script:OverrideBackup
                if ((Get-FileHash $script:OverridePath -Algorithm SHA256).Hash -ne
                    (Get-FileHash $script:OverrideBackup -Algorithm SHA256).Hash) {
                    throw 'Existing launcher override backup did not validate; no service was stopped.'
                }
            }
            [IO.File]::WriteAllText($script:OverridePath, $yaml, (New-Object Text.UTF8Encoding($false)))
            $script:OverrideWasWritten = $true
            $mergedConfig = Get-ComposeConfig -WithOverride
            Compare-ComposeChangeScope -BaseConfig $baseConfig -MergedConfig $mergedConfig `
                -Service $serviceName -Target $targetContainerPath -Source $sourceFunctions
            $script:Report.directWorktreeMount = 'validated in resolved Compose config'
        } else {
            if ([IO.Path]::GetFullPath($oldMountPath) -ne [IO.Path]::GetFullPath($oldFunctions)) {
                throw 'Compose metadata is unavailable and mounted source is not the confirmed isolated functions directory; refusing fallback.'
            }
            $script:Report.directWorktreeMount = 'Compose unavailable; update existing isolated bind source in place from worktree, with rollback backup'
        }

        $script:Stage = 'validate local database ledger prerequisites'
        $dbSql = "select json_build_object('pgvector', exists(select 1 from pg_extension where extname='vector'), 'ai_tables', (select count(*) from information_schema.tables where table_schema='public' and table_name like 'mirian_ai_%'))::text;"
        $dbOut = Invoke-Docker -DockerArgs @('exec', $script:DbName, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-A', '-t', '-c', $dbSql)
        $dbSummary = (($dbOut -join '').Trim() | ConvertFrom-Json)
        if (-not $dbSummary.pgvector -or [int]$dbSummary.ai_tables -lt 7) {
            throw 'Isolated pgvector or Mirian AI ledger tables are not ready; no Edge recreation occurred.'
        }
        $script:Report.ledgerSchema = "present: $([int]$dbSummary.ai_tables) Mirian AI tables; provider/RAG writes not yet exercised"

        $budgetSql = "select json_build_object('used', coalesce((select reserved_neurons + actual_neurons from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date),0), 'knowledge_vectors', (select count(*) from public.mirian_ai_knowledge_chunks where embedding is not null))::text;"
        $budgetOut = Invoke-Docker -DockerArgs @('exec', $script:DbName, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-A', '-t', '-c', $budgetSql)
        $budgetSummary = (($budgetOut -join '').Trim() | ConvertFrom-Json)
        $remainingAfterWorstCase = 7000 - [int]$budgetSummary.used - (16 * 250)
        if ($Mode -eq 'Apply' -and ($remainingAfterWorstCase -lt 0 -or [int]$budgetSummary.knowledge_vectors -lt 1)) {
            throw 'The isolated daily ledger lacks safe headroom for the 16-query worst case or has no indexed RAG vectors; no service was stopped.'
        }
        if ($Mode -eq 'ProviderFreeApply') {
            $script:Report.freeBudgetPreflight = 'provider calls suspended; deterministic mode requires zero inference, embedding, RAG and Neuron deltas'
        } else {
            $script:Report.freeBudgetPreflight = "passed: isolated used=$([int]$budgetSummary.used), worst-case headroom=$remainingAfterWorstCase under 7,000-neuron cap; indexed RAG vectors=$([int]$budgetSummary.knowledge_vectors)"
        }

        $trackedBefore = Get-TrackedState
        $initiallyRunning = [bool]$edge.State.Running
        $script:RollbackNeeded = $false
        try {
            if ($Mode -eq 'Apply' -and $script:VectorWasRunning -and $configText -match '(?ms)\[analytics\]\s*enabled\s*=\s*false') {
                $null = Invoke-Docker -DockerArgs @('stop', $script:VectorName)
                $script:Report.vector = 'stale Vector stopped to match analytics=false; no volume removed and no Docker TCP endpoint enabled'
            }
            $script:RollbackNeeded = $true
            if ($script:UseComposeRecreate) {
                $script:Stage = 'recreate only isolated Edge Runtime with direct worktree mount'
                $null = Invoke-Compose -WithOverride -ComposeArgs @('up', '-d', '--no-deps', '--force-recreate', $serviceName)
                $script:Report.edgeRestarted = $true
            } else {
                $script:Stage = 'replace only current code under validated isolated bind mount'
                if ($initiallyRunning) { $null = Invoke-Docker -DockerArgs @('stop', $script:EdgeName) }
                foreach ($name in @('mirian-ai', '_shared')) {
                    Replace-DirectoryContents -Source (Join-Path $sourceFunctions $name) -Destination (Join-Path $oldFunctions $name)
                }
                foreach ($name in @('deno.json', 'deno.lock')) {
                    Copy-Item -LiteralPath (Join-Path $sourceFunctions $name) -Destination (Join-Path $oldFunctions $name) -Force
                }
                foreach ($name in @('mirian-ai', '_shared')) {
                    $sourceManifest = Get-TreeManifest -Path (Join-Path $sourceFunctions $name)
                    $mountedManifest = Get-TreeManifest -Path (Join-Path $oldFunctions $name)
                    if (($sourceManifest -join "`n") -ne ($mountedManifest -join "`n")) {
                        throw "Updated live bind mount failed validation for $name."
                    }
                }
                foreach ($name in @('deno.json', 'deno.lock')) {
                    if ((Get-FileHash (Join-Path $sourceFunctions $name) -Algorithm SHA256).Hash -ne
                        (Get-FileHash (Join-Path $oldFunctions $name) -Algorithm SHA256).Hash) {
                        throw "Updated live bind mount failed validation for $name."
                    }
                }
                $null = Invoke-Docker -DockerArgs @('start', $script:EdgeName)
                $script:Report.edgeRestarted = $true
            }

            $newEdge = (Invoke-DockerJson -DockerArgs @('inspect', $script:EdgeName))[0]
            $newEnv = Get-ContainerEnvironmentMap -Container $newEdge
            $newMount = @($newEdge.Mounts | Where-Object { $_.Type -eq 'bind' -and $_.Destination -eq $targetContainerPath })
            $expectedMountSource = if ($script:UseComposeRecreate) { $sourceFunctions } else { $oldMountPath }
            if (-not $newEdge.State.Running -or $newMount.Count -ne 1 -or
                [IO.Path]::GetFullPath((Convert-HostPath $newMount[0].Source)) -ne [IO.Path]::GetFullPath($expectedMountSource) -or
                ($script:UseComposeRecreate -and $newEnv['MIRIAN_AI_FUNCTION_VERSION'] -ne $versionMarker) -or
                ($Mode -eq 'Apply' -and ([string]::IsNullOrWhiteSpace($newEnv['CLOUDFLARE_ACCOUNT_ID']) -or
                [string]::IsNullOrWhiteSpace($newEnv['CLOUDFLARE_API_TOKEN'])))) {
                throw 'Runtime container does not reflect the expected isolated mount/version configuration.'
            }
            $script:Report.infrastructureRecovered = $true

            $script:Stage = 'check local endpoint availability'
            $until = (Get-Date).AddSeconds(90)
            $authStatus = 0
            $optionsStatus = 0
            do {
                $authStatus = Get-HttpStatus -Uri 'http://127.0.0.1:54321/auth/v1/health' -Method GET
                $optionsStatus = Get-HttpStatus -Uri 'http://127.0.0.1:54321/functions/v1/mirian-ai' -Method OPTIONS -Headers @{
                    Origin = 'http://127.0.0.1:5174'
                    'Access-Control-Request-Method' = 'POST'
                    'Access-Control-Request-Headers' = 'authorization,content-type,apikey'
                }
                if ($authStatus -eq 200 -and $optionsStatus -in @(200, 204)) { break }
                Start-Sleep -Seconds 2
            } while ((Get-Date) -lt $until)
            if ($authStatus -ne 200 -or $optionsStatus -notin @(200, 204)) { throw 'Local Auth/Edge readiness failed.' }
            $script:Report.endpointHealth = "Auth=$authStatus; Edge OPTIONS=$optionsStatus; loopback only"

            if ($Mode -eq 'ProviderFreeApply') {
                $script:Report.readOnlyFunctionalIntegration = 'not-run by recovery mode; run synthetic fixture E2E separately to keep credentials out of recovery logs'
                $script:Report.runtimeSourceDigestReportedByFunctionalRequest = 'pending authenticated fixture E2E'
                $script:Report.providerRagLedgerFunctional = 'pending authenticated fixture E2E; no provider calls are permitted in this mode'
                $script:RollbackNeeded = $false
            } else {
            $script:Stage = 'authenticated read-only functional integration'
            $dbUrl = Get-StatusValue -Values $status -Names @('DB_URL', 'SUPABASE_DB_URL')
            $apiUrl = Get-StatusValue -Values $status -Names @('API_URL', 'SUPABASE_URL')
            $publishable = Get-StatusValue -Values $status -Names @('PUBLISHABLE_KEY', 'ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY')
            $effectiveVersion = if ($script:UseComposeRecreate) {
                $versionMarker
            } elseif (-not [string]::IsNullOrWhiteSpace($newEnv['MIRIAN_AI_FUNCTION_VERSION'])) {
                $newEnv['MIRIAN_AI_FUNCTION_VERSION']
            } else {
                'local-source'
            }
            if ([string]::IsNullOrWhiteSpace($effectiveVersion)) { throw 'No effective runtime version is reported by the isolated Edge container.' }
            $smokeResult = Invoke-IntegrationSmoke -SupabaseExe $statusExe -VersionMarker $effectiveVersion `
                -SourceDigest $sourceDigest `
                -SupabaseUrl $apiUrl -DatabaseUrl $dbUrl -PublishableKey $publishable
            $script:Report.runtimeVersionEvidence = if ($script:UseComposeRecreate) {
                'authenticated Edge response reported the source-derived version marker and exact source tree SHA-256 after Compose recreated the direct worktree mount'
            } else {
                'authenticated Edge response reported the runtime marker and exact source tree SHA-256 after restart; all mounted source files were compared with the worktree and all 16 SQL comparisons passed'
            }
            $script:Report.integrationFunctionalValidated = $true
            $script:Report.full560Homologation = 'not-run; remains a separate completion criterion'
            $since = ([DateTime]::Parse($smokeResult.startedAtUtc).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss.fff+00'))
            $metricsSql = "select json_build_object('command_runs',(select count(*) from public.mirian_ai_command_runs where started_at >= '$since'::timestamptz),'llm_calls',(select coalesce(sum(llm_calls),0) from public.mirian_ai_command_runs where started_at >= '$since'::timestamptz),'embedding_calls',(select coalesce(sum(embedding_calls),0) from public.mirian_ai_command_runs where started_at >= '$since'::timestamptz),'rag_queries',(select coalesce(sum(rag_queries),0) from public.mirian_ai_command_runs where started_at >= '$since'::timestamptz),'max_command_neurons',(select coalesce(max(actual_neurons),0) from public.mirian_ai_command_runs where started_at >= '$since'::timestamptz),'daily_used',(select coalesce(reserved_neurons+actual_neurons,0) from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date))::text;"
            $metricsOut = Invoke-Docker -DockerArgs @('exec', $script:DbName, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-A', '-t', '-c', $metricsSql)
            $metrics = (($metricsOut -join '').Trim() | ConvertFrom-Json)
            $script:Report.providerRagLedgerMetrics = $metrics
            $script:Report.inferenceCalls = [int]$metrics.llm_calls
            if ($Mode -eq 'ProviderFreeApply') {
                if ([int]$metrics.command_runs -lt 16 -or [int]$metrics.llm_calls -ne 0 -or
                    [int]$metrics.embedding_calls -ne 0 -or [int]$metrics.rag_queries -ne 0 -or
                    [int]$metrics.max_command_neurons -ne 0) {
                    throw 'Provider-free authenticated traffic did not prove zero inference, embedding, RAG and Neuron usage.'
                }
                $script:Report.providerRagLedgerFunctional = 'provider tests suspended; deterministic 16-query batch measured zero inference, embeddings, RAG and Neurons in isolated ledger'
            } elseif ([int]$metrics.command_runs -lt 16 -or [int]$metrics.llm_calls -lt 1 -or
                [int]$metrics.embedding_calls -lt 1 -or [int]$metrics.rag_queries -lt 1 -or
                [int]$metrics.max_command_neurons -gt 250 -or [int]$metrics.daily_used -gt 7000) {
                throw 'Authenticated traffic did not prove provider, embedding, RAG and ledger activity within the configured free limits.'
            } else {
                $script:Report.providerRagLedgerFunctional = 'validated from isolated command-run and neuron-ledger deltas; no production database or paid fallback was used'
            }
            $script:RollbackNeeded = $false
            }
        } catch {
            $failure = $_.Exception.Message
            $script:Stage = 'automatic rollback to original Edge Compose configuration'
            try {
                Restore-ProcessEnvironment
                foreach ($name in @('CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'MIRIAN_AI_FUNCTION_VERSION')) {
                    if ($runtimeEnvironment.ContainsKey($name) -and -not [string]::IsNullOrWhiteSpace($runtimeEnvironment[$name])) {
                        Set-Item -LiteralPath "Env:$name" -Value $runtimeEnvironment[$name]
                    }
                }
                # Recreate only the affected Edge service from original Compose files.
                if ($script:UseComposeRecreate) {
                    $null = Invoke-Compose -ComposeArgs @('up', '-d', '--no-deps', '--force-recreate', $serviceName)
                } else {
                    $current = (Invoke-DockerJson -DockerArgs @('inspect', $script:EdgeName))[0]
                    if ($current.State.Running) { $null = Invoke-Docker -DockerArgs @('stop', $script:EdgeName) }
                    Restore-FunctionBackup -BackupFunctions $backupFunctions -DestinationFunctions $oldFunctions
                    if ($initiallyRunning) { $null = Invoke-Docker -DockerArgs @('start', $script:EdgeName) }
                }
                if (-not $initiallyRunning) { $null = Invoke-Docker -DockerArgs @('stop', $script:EdgeName) }
                if ($Mode -eq 'Apply' -and $script:VectorWasRunning -and $script:VectorName) { $null = Invoke-Docker -DockerArgs @('start', $script:VectorName) }
                $restored = (Invoke-DockerJson -DockerArgs @('inspect', $script:EdgeName))[0]
                $restoredMount = @($restored.Mounts | Where-Object { $_.Type -eq 'bind' -and $_.Destination -eq $targetContainerPath })
                if ($restoredMount.Count -ne 1 -or
                    [IO.Path]::GetFullPath((Convert-HostPath $restoredMount[0].Source)) -ne [IO.Path]::GetFullPath($oldMountPath) -or
                    [bool]$restored.State.Running -ne $initiallyRunning) {
                    throw 'Original Edge mount/run-state could not be verified after rollback.'
                }
                if ($script:OverrideHadExisted) { Copy-Item -LiteralPath $script:OverrideBackup -Destination $script:OverridePath -Force }
                else { Remove-Item -LiteralPath $script:OverridePath -Force -ErrorAction SilentlyContinue }
                $script:Report.rollback = 'completed; original Edge mount and running state verified; data volumes were not removed'
                $script:Report.infrastructureRecovered = $false
                $script:Report.readOnlyFunctionalIntegration = 'failed; original Edge container restored automatically'
            } catch {
                $script:Report.rollback = 'FAILED; stop and inspect Docker Desktop before further tests'
            }
            if ($script:OverrideWasWritten) {
                if ($script:OverrideHadExisted -and (Test-Path -LiteralPath $script:OverrideBackup -PathType Leaf)) {
                    Copy-Item -LiteralPath $script:OverrideBackup -Destination $script:OverridePath -Force
                } else {
                    Remove-Item -LiteralPath $script:OverridePath -Force -ErrorAction SilentlyContinue
                }
            }
            throw $failure
        }
    }
} catch {
    $script:Report.failureStage = $script:Stage
    if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber -gt 0) {
        $script:Report.failureLine = [int]$_.InvocationInfo.ScriptLineNumber
    }
    $script:Report.failure = $_.Exception.Message
    if ($Mode -eq 'Apply' -and $script:OverrideWasWritten) {
        if ($script:OverrideHadExisted -and $script:OverrideBackup -and (Test-Path -LiteralPath $script:OverrideBackup -PathType Leaf)) {
            Copy-Item -LiteralPath $script:OverrideBackup -Destination $script:OverridePath -Force
        } else {
            Remove-Item -LiteralPath $script:OverridePath -Force -ErrorAction SilentlyContinue
        }
    }
} finally {
    if ($script:EnvironmentSnapshot) { Restore-ProcessEnvironment }
    Write-Output ($script:Report | ConvertTo-Json -Depth 8)
}

if ($Mode -in @('Apply', 'ProviderFreeApply') -and -not $script:Report.infrastructureRecovered) { exit 1 }
if ($script:Report.failure) { exit 1 }
