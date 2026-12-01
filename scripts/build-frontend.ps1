$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$frontendDir = Join-Path $repoRoot "frontend"
$stagingDir = Join-Path $env:TEMP "sonovio-frontend-staging"

Write-Host "Staging frontend to local NTFS ($stagingDir) to avoid Google DriveFS EINVAL..."
if (Test-Path $stagingDir) {
  Remove-Item -Recurse -Force $stagingDir
}

# Copy source files without node_modules or .next (and without cross-drive junctions)
robocopy $frontendDir $stagingDir /E /XD node_modules .next /NFL /NDL /NJH /NJS | Out-Null

Push-Location $stagingDir
try {
  npm ci --prefer-offline --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  npm run build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host "Production build succeeded on NTFS staging." -ForegroundColor Green
}
finally {
  Pop-Location
  if (Test-Path $stagingDir) {
    Remove-Item -Recurse -Force $stagingDir
  }
}
