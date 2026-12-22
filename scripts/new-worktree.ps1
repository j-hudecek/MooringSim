# Create a worktree for a workstream: ..\sailsim-wt\<stream> on branch feat/<stream>,
# based on main, with dependencies installed.
# Usage: powershell -File scripts/new-worktree.ps1 physics-core
param([Parameter(Mandatory = $true)][string]$Stream)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$root = Join-Path (Split-Path -Parent $repo) 'sailsim-wt'
$path = Join-Path $root $Stream
$branch = "feat/$Stream"

if (Test-Path $path) { Write-Host "Worktree already exists: $path"; exit 0 }
New-Item -ItemType Directory -Force $root | Out-Null

git -C $repo show-ref --verify --quiet "refs/heads/$branch"
if ($LASTEXITCODE -eq 0) {
  git -C $repo worktree add $path $branch
} else {
  git -C $repo worktree add -b $branch $path main
}
if ($LASTEXITCODE -ne 0) { throw "git worktree add failed" }

Push-Location $path
try { npm install --no-audit --no-fund } finally { Pop-Location }
Write-Host "Ready: $path ($branch)"
