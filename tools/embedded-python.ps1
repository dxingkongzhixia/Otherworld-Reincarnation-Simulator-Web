param(
  [string]$Platform = 'win-x64',
  [string]$RuntimeRoot = '',
  [switch]$PrintPath,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
if (-not $RuntimeRoot) {
  if ($env:ISEKAI_RUNTIME_ROOT) { $RuntimeRoot = $env:ISEKAI_RUNTIME_ROOT }
  else { $RuntimeRoot = Join-Path $ProjectRoot '.runtime' }
}
$manifestPath = Join-Path $ProjectRoot 'vendor\python\runtime-manifest.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$entry = $manifest.runtimes.$Platform
if (-not $entry) { throw "embedded runtime not defined for $Platform" }
$archive = Join-Path $ProjectRoot ($entry.archive -replace '/', '\')
$target = Join-Path (Join-Path $RuntimeRoot 'python') $Platform
$marker = Join-Path $target '.runtime-id'
$entryExe = Join-Path $target ($entry.entry -replace '/', '\')

function Test-Ready {
  if ($Force) { return $false }
  if (-not (Test-Path -LiteralPath $entryExe -PathType Leaf)) { return $false }
  if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { return $false }
  try {
    $current = (Get-Content -LiteralPath $marker -Raw -Encoding UTF8).Trim()
    return ($current -eq [string]$entry.id)
  } catch { return $false }
}

if (-not (Test-Ready)) {
  if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) { throw "embedded runtime archive missing: $archive" }
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($archive)
  try {
    $hashBytes = $sha.ComputeHash($stream)
  } finally {
    $stream.Dispose()
    $sha.Dispose()
  }
  $actualHash = ([System.BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
  if ($actualHash -ne ([string]$entry.sha256).ToLowerInvariant()) {
    throw "embedded runtime archive checksum mismatch: $actualHash"
  }
  $parent = Split-Path -Parent $target
  $staging = Join-Path $parent ($Platform + '.tmp-' + [Guid]::NewGuid().ToString('N'))
  try {
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    if ($Platform -eq 'win-x64') {
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $staging)
    } else {
      New-Item -ItemType Directory -Force -Path $staging | Out-Null
      & tar -xzf $archive -C $staging
      if ($LASTEXITCODE -ne 0) { throw "tar extraction failed with exit code $LASTEXITCODE" }
    }
    [System.IO.File]::WriteAllText((Join-Path $staging '.runtime-id'), [string]$entry.id + "`n")
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $staging -Destination $target
  } catch {
    if ($staging -and (Test-Path -LiteralPath $staging)) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue }
    throw "Failed to prepare embedded Python runtime at '$parent': $($_.Exception.Message). Move the project to a writable location or set ISEKAI_RUNTIME_ROOT to a writable directory and retry."
  }
}

if ($PrintPath) { Write-Output $entryExe }
else { Write-Output "Embedded Python ready: $entryExe" }
