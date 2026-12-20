# Builds dist/soopcap-<version>.zip for Chrome Web Store / Edge Add-ons upload and prints its SHA-256.
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\package.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ext  = Join-Path $root 'extension'
$ver  = (Get-Content (Join-Path $ext 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zip  = Join-Path $dist "soopcap-$ver.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
# Windows' bundled bsdtar writes forward-slash zip paths (Compress-Archive on PS 5.1 writes backslashes, which the Web Store rejects).
Push-Location $ext
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
$items = Get-ChildItem -Name
try { & $tar -a -c -f $zip @items; if ($LASTEXITCODE) { throw "tar failed" } } finally { Pop-Location }
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
"$hash  soopcap-$ver.zip" | Out-File -Encoding ascii (Join-Path $dist "soopcap-$ver.zip.sha256")
Write-Host "Built $zip"
Write-Host "SHA-256 $hash"
