<#
.SYNOPSIS
  Watches D:\GitHub\DevCuts\media for added, modified, or deleted files/folders,
  waits for a quiet period (debounce) so batch copies finish, and auto-commits + pushes to GitHub.
#>
param(
  [int]$DebounceSeconds = 8,
  [string]$Branch = "main"
)

$ErrorActionPreference = "Continue"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$MediaDir = Join-Path $RepoRoot "media"
$LogFile = Join-Path $PSScriptRoot "watch.log"
$MaxFileBytes = 95MB

# Single-instance guard so two watchers never collide
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "DevCutsMediaWatcherMutex", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

if (-not (Test-Path $MediaDir)) {
  New-Item -ItemType Directory -Path $MediaDir -Force | Out-Null
}

function Write-Log([string]$Message) {
  $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  $line = "[$ts] $Message"
  Write-Host $line
  try {
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
  } catch {}
}

function Test-FilesReady {
  $files = Get-ChildItem -Path $MediaDir -Recurse -File -ErrorAction SilentlyContinue
  foreach ($f in $files) {
    if ($f.Name -eq ".gitkeep" -or $f.Name -eq "Thumbs.db") { continue }
    if ($f.Length -gt $MaxFileBytes) {
      Write-Log "WARNING: '$($f.FullName)' is $([math]::Round($f.Length / 1MB, 1)) MB (> 95 MB GitHub limit)."
    }
    try {
      $stream = [System.IO.File]::Open($f.FullName, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
      $stream.Close()
    } catch {
      return $false
    }
  }
  return $true
}

function Invoke-SyncCommitAndPush {
  if (-not (Test-FilesReady)) {
    Write-Log "Some files are still being written/locked. Waiting..."
    return $false
  }

  $lockFile = Join-Path $RepoRoot ".git\index.lock"
  if (Test-Path $lockFile) {
    $gitProcs = Get-Process git -ErrorAction SilentlyContinue
    if ($gitProcs) {
      Write-Log "Git is busy (.git/index.lock exists). Waiting..."
      return $false
    }
    $ageSec = ((Get-Date) - (Get-Item $lockFile).LastWriteTime).TotalSeconds
    if ($ageSec -lt 60) {
      Write-Log "Recent .git/index.lock exists. Waiting..."
      return $false
    }
    Write-Log "Removing stale .git/index.lock (age: $([math]::Round($ageSec))s)."
    Remove-Item $lockFile -Force -ErrorAction SilentlyContinue
  }

  Push-Location $RepoRoot
  try {
    $status = git -c core.quotepath=false status --porcelain -- media/
    if (-not $status) {
      return $true
    }

    $lines = @($status -split "`n" | Where-Object { $_.Trim() -ne "" })
    $added = @($lines | Where-Object { $_ -match "^(\?\?|A| A)" }).Count
    $deleted = @($lines | Where-Object { $_ -match "^(D| D)" }).Count
    $modified = $lines.Count - $added - $deleted

    git add -A -- media/ 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Log "git add failed (exit $LASTEXITCODE)"
      return $false
    }
    $staged = git -c core.quotepath=false diff --cached --name-only -- media/
    if (-not $staged) {
      return $true
    }

    $msg = "media: sync (+$added ~$modified -$deleted)"
    Write-Log "Committing: $msg"
    git commit -m $msg | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Log "git commit failed (exit $LASTEXITCODE)"
      return $false
    }

    Write-Log "Pushing to origin/$Branch..."
    $pushOut = git -c http.postBuffer=524288000 push origin $Branch 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Log "Push rejected, attempting pull --rebase..."
      git pull --rebase origin $Branch 2>&1 | Out-Null
      $pushOut = git -c http.postBuffer=524288000 push origin $Branch 2>&1
      if ($LASTEXITCODE -ne 0) {
        Write-Log "ERROR: git push failed: $pushOut"
        return $false
      }
    }
    Write-Log "Push succeeded."
    try {
      @{
        timestamp = (Get-Date).ToString("o")
        message = $msg
        status = "ok"
      } | ConvertTo-Json | Set-Content -Path (Join-Path $PSScriptRoot ".last-sync.json") -Encoding UTF8
    } catch {}
    return $true
  } finally {
    Pop-Location
  }
}

$watcher = New-Object System.IO.FileSystemWatcher
$watcher.Path = $MediaDir
$watcher.IncludeSubdirectories = $true
$watcher.NotifyFilter = [System.IO.NotifyFilters]::FileName -bor
                        [System.IO.NotifyFilters]::DirectoryName -bor
                        [System.IO.NotifyFilters]::LastWrite -bor
                        [System.IO.NotifyFilters]::Size
$watcher.EnableRaisingEvents = $true

$script:PendingSince = $null
$script:LastEventAt = $null

$onChange = {
  param($sender, $e)
  if ($e.Name -match "(^|\\)\.gitkeep$" -or $e.Name -match "(^|\\)Thumbs\.db$") { return }
  $now = Get-Date
  if ($null -eq $script:PendingSince) {
    Write-Host "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Detected change: $($e.ChangeType) -> $($e.Name). Waiting ${DebounceSeconds}s..."
  }
  $script:PendingSince = $now
  $script:LastEventAt = $now
}

$handlers = @(
  (Register-ObjectEvent $watcher Created -Action $onChange),
  (Register-ObjectEvent $watcher Changed -Action $onChange),
  (Register-ObjectEvent $watcher Deleted -Action $onChange),
  (Register-ObjectEvent $watcher Renamed -Action $onChange)
)

Write-Log "DevCuts watcher started on '$MediaDir' (debounce: ${DebounceSeconds}s, branch: $Branch)."

# Sync any pre-existing uncommitted media changes on startup
Invoke-SyncCommitAndPush | Out-Null

try {
  while ($true) {
    Start-Sleep -Milliseconds 1000
    if ($null -ne $script:LastEventAt) {
      $elapsed = ((Get-Date) - $script:LastEventAt).TotalSeconds
      if ($elapsed -ge $DebounceSeconds) {
        $ok = Invoke-SyncCommitAndPush
        if ($ok) {
          $script:PendingSince = $null
          $script:LastEventAt = $null
        } else {
          # Retry in 5s if files were locked or push had a transient issue
          $script:LastEventAt = (Get-Date).AddSeconds(-($DebounceSeconds - 5))
        }
      }
    }
  }
} finally {
  $watcher.EnableRaisingEvents = $false
  foreach ($h in $handlers) {
    Unregister-Event -SubscriptionId $h.SubscriptionId -ErrorAction SilentlyContinue
  }
  $watcher.Dispose()
  Write-Log "DevCuts watcher stopped."
}
