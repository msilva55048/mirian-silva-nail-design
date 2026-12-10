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
$proxyUrl = $env:HTTPS_PROXY
if (-not $proxyUrl) { $proxyUrl = $env:https_proxy }
if (-not $proxyUrl) { throw "No HTTPS proxy is configured for this execution environment." }

$proxyUri = [uri]$proxyUrl
if ($proxyUri.Scheme -ne "http" -or -not $proxyUri.Port) {
    throw "The configured HTTPS proxy must be an HTTP CONNECT proxy with an explicit port."
}

$env:SUPABASE_URL = $supabaseUrl
$env:SUPABASE_ANON_KEY = $publishableKey
$env:HTTPS_PROXY = $proxyUrl
$env:HTTP_PROXY = $proxyUrl
$env:ALL_PROXY = $proxyUrl
$env:NO_PROXY = if ($env:no_proxy) { $env:no_proxy } else { "localhost,127.0.0.1,::1" }
$env:MIRIAN_AI_READ_ONLY_REAL_DATA_TEST = "true"
$env:MIRIAN_AI_READ_ONLY_PORT = "8000"
$env:MIRIAN_AI_FUNCTION_VERSION = "a8fea356-readonly-headcountfix-20261208"

$allowedNetwork = "127.0.0.1:8000,$($proxyUri.Host):$($proxyUri.Port),$($supabaseHost):443"
$allowedEnvironment = @(
    "SUPABASE_URL", "SUPABASE_ANON_KEY", "MIRIAN_AI_READ_ONLY_REAL_DATA_TEST",
    "MIRIAN_AI_READ_ONLY_PORT", "MIRIAN_AI_FUNCTION_VERSION",
    "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"
) -join ","

Write-Host "Starting local Mirian AI Edge with read-only real-data mode and the configured HTTPS proxy."
Write-Host "Only loopback, proxy $($proxyUri.Host):$($proxyUri.Port), and ${supabaseHost}:443 are permitted; no credentials are printed."

Push-Location $PSScriptRoot
try {
    & deno run "--allow-net=$allowedNetwork" "--allow-env=$allowedEnvironment" `
        --config=deno.json --node-modules-dir=manual mirian-ai/index.ts
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
