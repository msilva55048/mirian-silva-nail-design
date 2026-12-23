$ErrorActionPreference = "Stop"

$envFile = Resolve-Path (Join-Path $PSScriptRoot "..\..\.env")
$envText = [IO.File]::ReadAllText($envFile)

function Read-FrontendEnv([string] $name) {
    $pattern = "(?m)^\s*$([regex]::Escape($name))\s*=\s*([^\r\n#]+)"
    $match = [regex]::Match($envText, $pattern)
    if (-not $match.Success) { throw "Missing required frontend setting: $name" }
    return $match.Groups[1].Value.Trim().Trim('"').Trim("'")
}

$supabaseUrl = Read-FrontendEnv "VITE_SUPABASE_URL"
$publishableKey = Read-FrontendEnv "VITE_SUPABASE_PUBLISHABLE_KEY"
$supabaseHost = ([uri]$supabaseUrl).Host
$expectedSupabaseUrl = "https://gnayogtvonxzbmtpabbc.supabase.co"
if ($supabaseUrl.TrimEnd('/') -ne $expectedSupabaseUrl) {
    throw "Refusing to start: the configured Supabase destination is not the verified production project."
}
if ([string]::IsNullOrWhiteSpace($publishableKey)) { throw "The publishable key is missing." }
$proxyUrl = $env:HTTPS_PROXY
if (-not $proxyUrl) { $proxyUrl = $env:https_proxy }
$proxyUri = $null
if ($proxyUrl) {
    $proxyUri = [uri]$proxyUrl
    if ($proxyUri.Scheme -ne "http" -or -not $proxyUri.Port) {
        throw "The configured HTTPS proxy must be an HTTP CONNECT proxy with an explicit port."
    }
}

$env:SUPABASE_URL = $supabaseUrl
$env:SUPABASE_ANON_KEY = $publishableKey
if ($proxyUrl) {
    $env:HTTPS_PROXY = $proxyUrl
    $env:HTTP_PROXY = $proxyUrl
    $env:ALL_PROXY = $proxyUrl
    $env:NO_PROXY = if ($env:no_proxy) { $env:no_proxy } else { "localhost,127.0.0.1,::1" }
} else {
    Remove-Item Env:HTTPS_PROXY, Env:HTTP_PROXY, Env:ALL_PROXY -ErrorAction SilentlyContinue
}
$env:MIRIAN_AI_READ_ONLY_REAL_DATA_TEST = "true"
$env:MIRIAN_AI_READ_ONLY_PORT = "8000"
$env:MIRIAN_AI_WRITES_ENABLED = "false"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$fingerprintJson = & node (Join-Path $repoRoot "scripts\mirian-ai-source-fingerprint.mjs") --check
if ($LASTEXITCODE -ne 0) { throw "The Edge source manifest does not match the current worktree." }
$fingerprint = ($fingerprintJson | ConvertFrom-Json).digest
$env:MIRIAN_AI_FUNCTION_VERSION = "worktree-a8fea356-$fingerprint"

$allowedNetwork = "127.0.0.1:8000,$($supabaseHost):443"
if ($proxyUri) { $allowedNetwork = "127.0.0.1:8000,$($proxyUri.Host):$($proxyUri.Port),$($supabaseHost):443" }
$allowedEnvironment = @(
    "SUPABASE_URL", "SUPABASE_ANON_KEY", "MIRIAN_AI_READ_ONLY_REAL_DATA_TEST",
    "MIRIAN_AI_READ_ONLY_PORT", "MIRIAN_AI_FUNCTION_VERSION",
    "MIRIAN_AI_WRITES_ENABLED", "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"
) -join ","

Write-Host "Starting local Mirian AI Edge in read-only mode for the verified production project."
if ($proxyUri) { Write-Host "Network is limited to loopback, the configured proxy, and ${supabaseHost}:443." }
else { Write-Host "Network is limited to loopback and ${supabaseHost}:443; direct access is used." }
Write-Host "Runtime version is derived from the current worktree fingerprint; credentials are not printed."

# Sem Deno instalado, usa o pacote oficial do npm, que é gratuito.
$denoCommand = @("deno")
if (-not (Get-Command deno -ErrorAction SilentlyContinue)) { $denoCommand = @("npx.cmd", "--yes", "deno@2.9.10") }
$denoExe = $denoCommand[0]
$denoPrefix = @($denoCommand | Select-Object -Skip 1)

Push-Location $PSScriptRoot
try {
    & $denoExe @denoPrefix run "--allow-net=$allowedNetwork" "--allow-env=$allowedEnvironment" `
        --config=deno.json --node-modules-dir=manual mirian-ai/index.ts
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
