param([string]$Bundle = "$PSScriptRoot\bundles\dermascope-images.tar")
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
Push-Location $repoRoot
try {
  $serverVersion = docker info --format '{{.ServerVersion}}'
  if ($LASTEXITCODE -ne 0 -or -not ($serverVersion -match '^\d+\.\d+')) { throw 'Docker engine is unavailable. Start Docker Desktop and wait until it is running.' }
  $missing = $false
  foreach ($image in @('dermascope-backend:dermfm-cpu-v2','dermascope-frontend:dermfm-v2')) {
    $imageId = docker image ls --quiet $image
    if ($LASTEXITCODE -ne 0) { throw 'Unable to list Docker images.' }
    if (-not $imageId) { $missing = $true }
  }
  if ($missing) {
    if (Test-Path -LiteralPath $Bundle) {
      docker image load -i $Bundle
      if ($LASTEXITCODE -ne 0) { throw 'Image import failed.' }
    } else {
      Write-Host 'Local bundle not found; pulling images from GitHub Container Registry (ghcr.io)...'
      foreach ($pair in @(
        @('ghcr.io/tamal-ghosh/dermascope-backend:dermfm-cpu-v2', 'dermascope-backend:dermfm-cpu-v2'),
        @('ghcr.io/tamal-ghosh/dermascope-frontend:dermfm-v2', 'dermascope-frontend:dermfm-v2')
      )) {
        docker pull $pair[0]
        if ($LASTEXITCODE -ne 0) { throw "Failed to pull $($pair[0]). Ensure ghcr.io package is public or run: docker login ghcr.io" }
        docker tag $pair[0] $pair[1]
        if ($LASTEXITCODE -ne 0) { throw "Failed to tag $($pair[1])." }
      }
    }
  }
  docker compose up -d --wait --wait-timeout 360
  if ($LASTEXITCODE -ne 0) { throw 'Services failed to become healthy. Check: docker compose logs backend' }
  Write-Host 'Website: http://localhost:5181  |  Stop: docker compose down'
} finally { Pop-Location }
