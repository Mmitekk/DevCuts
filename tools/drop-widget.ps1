<#
.SYNOPSIS
  DevCuts floating desktop dropzone widget:
  - Compact monochrome square in bottom-right corner (draggable)
  - Always on Top checkbox (saved)
  - Minimize/close to System Tray
  - Drag & drop images, videos, or folders -> copies to D:\GitHub\DevCuts\media\
#>

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

[System.Windows.Forms.Application]::EnableVisualStyles()

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "DevCutsDropWidgetMutex", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$MediaDir = Join-Path $RepoRoot "media"
$PrefsFile = Join-Path $PSScriptRoot ".widget-prefs.json"
$SyncFile = Join-Path $PSScriptRoot ".last-sync.json"
$SiteUrl = "https://mmitekk.github.io/DevCuts/"

if (-not (Test-Path $MediaDir)) {
  New-Item -ItemType Directory -Path $MediaDir -Force | Out-Null
}

# Ensure watcher is running
$watcherRunning = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'watch-and-push\.ps1' }
if (-not $watcherRunning) {
  $vbs = Join-Path $PSScriptRoot "Start-DevCuts-Watch.vbs"
  if (Test-Path $vbs) {
    Start-Process wscript.exe -ArgumentList "`"$vbs`""
  }
}

# Load saved prefs
$prefs = @{
  topMost = $true
  left = $null
  top = $null
}
if (Test-Path $PrefsFile) {
  try {
    $loaded = Get-Content $PrefsFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -ne $loaded.topMost) { $prefs.topMost = [bool]$loaded.topMost }
    if ($null -ne $loaded.left) { $prefs.left = [int]$loaded.left }
    if ($null -ne $loaded.top) { $prefs.top = [int]$loaded.top }
  } catch {}
}

function Save-Prefs {
  try {
    @{
      topMost = [bool]$form.TopMost
      left = [int]$form.Left
      top = [int]$form.Top
    } | ConvertTo-Json | Set-Content -Path $PrefsFile -Encoding UTF8
  } catch {}
}

# Colors (monochrome theme matching DevCuts)
$cBg       = [System.Drawing.Color]::FromArgb(11, 11, 12)
$cSurface  = [System.Drawing.Color]::FromArgb(23, 23, 26)
$cSurface2 = [System.Drawing.Color]::FromArgb(31, 31, 35)
$cBorder   = [System.Drawing.Color]::FromArgb(52, 52, 58)
$cAccent   = [System.Drawing.Color]::FromArgb(217, 217, 217)
$cText     = [System.Drawing.Color]::FromArgb(236, 236, 236)
$cMuted    = [System.Drawing.Color]::FromArgb(155, 155, 155)
$cOk       = [System.Drawing.Color]::FromArgb(63, 185, 80)

# Draw monochrome 4-tile icon for Form & Tray
function New-DevCutsIcon {
  $bmp = New-Object System.Drawing.Bitmap(32, 32)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(20, 20, 22))
  $fgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(236, 236, 236))
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(70, 70, 76), 1.5)
  $g.FillRectangle($bgBrush, 1, 1, 30, 30)
  $g.DrawRectangle($pen, 1, 1, 29, 29)
  $g.FillRectangle($fgBrush, 6, 6, 8, 8)
  $g.FillRectangle($fgBrush, 18, 6, 8, 8)
  $g.FillRectangle($fgBrush, 6, 18, 8, 8)
  $g.FillRectangle($fgBrush, 18, 20, 8, 6)
  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon)
  $g.Dispose()
  $bgBrush.Dispose()
  $fgBrush.Dispose()
  $pen.Dispose()
  return $icon
}

$appIcon = New-DevCutsIcon

# Main compact square form
$form = New-Object System.Windows.Forms.Form
$form.Text = "DevCuts Drop"
$form.Size = New-Object System.Drawing.Size(236, 236)
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.BackColor = $cBg
$form.ForeColor = $cText
$form.TopMost = $prefs.topMost
$form.ShowInTaskbar = $false
$form.AllowDrop = $true
$form.Icon = $appIcon

$workArea = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
if ($null -ne $prefs.left -and $null -ne $prefs.top) {
  $x = [Math]::Max($workArea.Left, [Math]::Min($prefs.left, $workArea.Right - $form.Width))
  $y = [Math]::Max($workArea.Top, [Math]::Min($prefs.top, $workArea.Bottom - $form.Height))
  $form.Location = New-Object System.Drawing.Point($x, $y)
} else {
  $form.Location = New-Object System.Drawing.Point(($workArea.Right - $form.Width - 18), ($workArea.Bottom - $form.Height - 18))
}

# Outer border paint
$form.Add_Paint({
  param($s, $e)
  $pen = New-Object System.Drawing.Pen($cBorder, 1)
  $e.Graphics.DrawRectangle($pen, 0, 0, $form.Width - 1, $form.Height - 1)
  $pen.Dispose()
})

# Header bar (draggable)
$header = New-Object System.Windows.Forms.Panel
$header.Location = New-Object System.Drawing.Point(1, 1)
$header.Size = New-Object System.Drawing.Size(($form.Width - 2), 30)
$header.BackColor = $cSurface
$form.Controls.Add($header)

$titleLbl = New-Object System.Windows.Forms.Label
$titleLbl.Text = "DevCuts"
$titleLbl.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$titleLbl.ForeColor = $cText
$titleLbl.Location = New-Object System.Drawing.Point(10, 6)
$titleLbl.AutoSize = $true
$header.Controls.Add($titleLbl)

$minBtn = New-Object System.Windows.Forms.Button
$minBtn.Text = "—"
$minBtn.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
$minBtn.FlatAppearance.BorderSize = 0
$minBtn.ForeColor = $cMuted
$minBtn.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$minBtn.Size = New-Object System.Drawing.Size(28, 28)
$minBtn.Location = New-Object System.Drawing.Point(($header.Width - 30), 1)
$minBtn.Cursor = [System.Windows.Forms.Cursors]::Hand
$minBtn.Add_Click({ $form.Hide() })
$header.Controls.Add($minBtn)

# Drag window by header or title
$script:dragging = $false
$script:dragOffset = New-Object System.Drawing.Point(0, 0)
$onMouseDown = {
  param($s, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    $script:dragging = $true
    $script:dragOffset = New-Object System.Drawing.Point($e.X, $e.Y)
  }
}
$onMouseMove = {
  param($s, $e)
  if ($script:dragging) {
    $p = $form.PointToScreen((New-Object System.Drawing.Point($e.X, $e.Y)))
    $form.Location = New-Object System.Drawing.Point(($p.X - $script:dragOffset.X), ($p.Y - $script:dragOffset.Y))
  }
}
$onMouseUp = {
  if ($script:dragging) {
    $script:dragging = $false
    Save-Prefs
  }
}
$header.Add_MouseDown($onMouseDown)
$header.Add_MouseMove($onMouseMove)
$header.Add_MouseUp($onMouseUp)
$titleLbl.Add_MouseDown($onMouseDown)
$titleLbl.Add_MouseMove($onMouseMove)
$titleLbl.Add_MouseUp($onMouseUp)

# Dropzone panel
$script:isHovering = $false
$dropZone = New-Object System.Windows.Forms.Panel
$dropZone.Location = New-Object System.Drawing.Point(12, 40)
$dropZone.Size = New-Object System.Drawing.Size(($form.Width - 24), 118)
$dropZone.BackColor = $cSurface
$dropZone.AllowDrop = $true
$dropZone.Cursor = [System.Windows.Forms.Cursors]::Hand
$form.Controls.Add($dropZone)

$dropZone.Add_Paint({
  param($s, $e)
  $col = if ($script:isHovering) { $cAccent } else { $cBorder }
  $pen = New-Object System.Drawing.Pen($col, 1.5)
  $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
  $e.Graphics.DrawRectangle($pen, 1, 1, $dropZone.Width - 3, $dropZone.Height - 3)
  $pen.Dispose()
})

$dropIcon = New-Object System.Windows.Forms.Label
$dropIcon.Text = "+"
$dropIcon.Font = New-Object System.Drawing.Font("Segoe UI", 24, [System.Drawing.FontStyle]::Regular)
$dropIcon.ForeColor = $cAccent
$dropIcon.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$dropIcon.Size = New-Object System.Drawing.Size($dropZone.Width, 42)
$dropIcon.Location = New-Object System.Drawing.Point(0, 16)
$dropZone.Controls.Add($dropIcon)

$dropText = New-Object System.Windows.Forms.Label
$dropText.Text = "Перетащите фото, видео`nили папку сюда"
$dropText.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
$dropText.ForeColor = $cMuted
$dropText.TextAlign = [System.Drawing.ContentAlignment]::TopCenter
$dropText.Size = New-Object System.Drawing.Size(($dropZone.Width - 16), 44)
$dropText.Location = New-Object System.Drawing.Point(8, 62)
$dropZone.Controls.Add($dropText)

# Optional collection folder input
$colBox = New-Object System.Windows.Forms.TextBox
$colBox.Location = New-Object System.Drawing.Point(12, 166)
$colBox.Size = New-Object System.Drawing.Size(($form.Width - 24), 23)
$colBox.BackColor = $cSurface2
$colBox.ForeColor = $cText
$colBox.BorderStyle = [System.Windows.Forms.BorderStyle]::FixedSingle
$colBox.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
$form.Controls.Add($colBox)

# Placeholder effect for collection input
$placeholder = "Коллекция (необязательно)"
$colBox.Text = $placeholder
$colBox.ForeColor = $cMuted
$colBox.Add_GotFocus({
  if ($colBox.Text -eq $placeholder) {
    $colBox.Text = ""
    $colBox.ForeColor = $cText
  }
})
$colBox.Add_LostFocus({
  if ([string]::IsNullOrWhiteSpace($colBox.Text)) {
    $colBox.Text = $placeholder
    $colBox.ForeColor = $cMuted
  }
})

# Bottom bar: Always on Top checkbox + status
$topChk = New-Object System.Windows.Forms.CheckBox
$topChk.Text = "Поверх окон"
$topChk.Checked = $prefs.topMost
$topChk.ForeColor = $cMuted
$topChk.Font = New-Object System.Drawing.Font("Segoe UI", 8)
$topChk.Location = New-Object System.Drawing.Point(12, 198)
$topChk.AutoSize = $true
$topChk.Cursor = [System.Windows.Forms.Cursors]::Hand
$form.Controls.Add($topChk)

$statusLbl = New-Object System.Windows.Forms.Label
$statusLbl.Text = "Готово"
$statusLbl.ForeColor = $cMuted
$statusLbl.Font = New-Object System.Drawing.Font("Segoe UI", 8)
$statusLbl.TextAlign = [System.Drawing.ContentAlignment]::MiddleRight
$statusLbl.Location = New-Object System.Drawing.Point(110, 199)
$statusLbl.Size = New-Object System.Drawing.Size(($form.Width - 122), 18)
$form.Controls.Add($statusLbl)

# Status reset timer
$statusTimer = New-Object System.Windows.Forms.Timer
$statusTimer.Interval = 4000
$statusTimer.Add_Tick({
  $statusLbl.Text = "Готово"
  $statusLbl.ForeColor = $cMuted
  $statusTimer.Stop()
})

function Set-Status([string]$msg, [bool]$ok = $true) {
  $statusLbl.Text = $msg
  $statusLbl.ForeColor = if ($ok) { $cOk } else { $cMuted }
  $statusTimer.Stop()
  $statusTimer.Start()
}

# Copy dropped files/folders into media/
function Import-Paths([string[]]$paths) {
  if (-not $paths -or $paths.Count -eq 0) { return }
  $targetDir = $MediaDir
  $colName = $colBox.Text.Trim()
  if ($colName -and $colName -ne $placeholder) {
    $safeName = ($colName -replace '[\\/:*?"<>|]', '_').Trim()
    if ($safeName) {
      $targetDir = Join-Path $MediaDir $safeName
      if (-not (Test-Path $targetDir)) {
        New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
      }
    }
  }

  $copied = 0
  foreach ($p in $paths) {
    if (-not (Test-Path $p)) { continue }
    $item = Get-Item $p
    if ($item.PSIsContainer) {
      $dest = Join-Path $targetDir $item.Name
      Copy-Item -Path $item.FullName -Destination $dest -Recurse -Force
      $copied++
    } else {
      $dest = Join-Path $targetDir $item.Name
      Copy-Item -Path $item.FullName -Destination $dest -Force
      $copied++
    }
  }
  if ($copied -gt 0) {
    Set-Status "+$copied в media/" $true
  }
}

# Drag & Drop handlers
$onDragEnter = {
  param($s, $e)
  if ($e.Data.GetDataPresent([System.Windows.Forms.DataFormats]::FileDrop)) {
    $e.Effect = [System.Windows.Forms.DragDropEffects]::Copy
    $script:isHovering = $true
    $dropZone.BackColor = $cSurface2
    $dropZone.Invalidate()
  }
}
$onDragLeave = {
  $script:isHovering = $false
  $dropZone.BackColor = $cSurface
  $dropZone.Invalidate()
}
$onDragDrop = {
  param($s, $e)
  $script:isHovering = $false
  $dropZone.BackColor = $cSurface
  $dropZone.Invalidate()
  $files = $e.Data.GetData([System.Windows.Forms.DataFormats]::FileDrop)
  Import-Paths $files
}

foreach ($ctrl in @($form, $dropZone, $dropIcon, $dropText)) {
  $ctrl.AllowDrop = $true
  $ctrl.Add_DragEnter($onDragEnter)
  $ctrl.Add_DragLeave($onDragLeave)
  $ctrl.Add_DragDrop($onDragDrop)
}

# Click dropzone to browse files
$onBrowse = {
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $dlg.Multiselect = $true
  $dlg.Filter = "Медиафайлы|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.avif;*.svg;*.mp4;*.webm;*.mov;*.m4v|Все файлы|*.*"
  if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Import-Paths $dlg.FileNames
  }
}
$dropZone.Add_Click($onBrowse)
$dropIcon.Add_Click($onBrowse)
$dropText.Add_Click($onBrowse)

# System Tray
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $appIcon
$tray.Text = "DevCuts Drop"
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miToggle = $menu.Items.Add("Показать / Скрыть")
$miTop = $menu.Items.Add("Поверх всех окон")
$miTop.CheckOnClick = $true
$miTop.Checked = $form.TopMost
$menu.Items.Add("-") | Out-Null
$miFolder = $menu.Items.Add("Открыть папку media")
$miSite = $menu.Items.Add("Открыть сайт DevCuts")
$menu.Items.Add("-") | Out-Null
$miExit = $menu.Items.Add("Выход")
$tray.ContextMenuStrip = $menu

function Toggle-Widget {
  if ($form.Visible) {
    $form.Hide()
  } else {
    $form.Show()
    $form.Activate()
  }
}

$tray.Add_MouseClick({
  param($s, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    Toggle-Widget
  }
})
$miToggle.Add_Click({ Toggle-Widget })

$topChk.Add_CheckedChanged({
  $form.TopMost = $topChk.Checked
  $miTop.Checked = $topChk.Checked
  Save-Prefs
})
$miTop.Add_Click({
  $topChk.Checked = $miTop.Checked
})

$miFolder.Add_Click({ Start-Process explorer.exe -ArgumentList "`"$MediaDir`"" })
$miSite.Add_Click({ Start-Process $SiteUrl })
$miExit.Add_Click({
  Save-Prefs
  $tray.Visible = $false
  $tray.Dispose()
  $form.Close()
  [System.Windows.Forms.Application]::Exit()
})

# Poll tools/.last-sync.json to notify with sound + balloon when a push completes
$script:lastSeenSyncTs = $null
if (Test-Path $SyncFile) {
  try {
    $initSync = Get-Content $SyncFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $script:lastSeenSyncTs = $initSync.timestamp
  } catch {}
}

$syncPollTimer = New-Object System.Windows.Forms.Timer
$syncPollTimer.Interval = 2000
$syncPollTimer.Add_Tick({
  if (-not (Test-Path $SyncFile)) { return }
  try {
    $sync = Get-Content $SyncFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($sync.timestamp -and $sync.timestamp -ne $script:lastSeenSyncTs) {
      $script:lastSeenSyncTs = $sync.timestamp
      if ($sync.status -eq "ok") {
        [System.Media.SystemSounds]::Asterisk.Play()
        $tray.ShowBalloonTip(4500, "DevCuts — загружено на GitHub", "$($sync.message)", [System.Windows.Forms.ToolTipIcon]::Info)
        Set-Status "Загружено на GitHub!" $true
      }
    }
  } catch {}
})
$syncPollTimer.Start()

$form.Add_Shown({
  $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal
  $form.Show()
  $form.Activate()
})

[System.Windows.Forms.Application]::Run($form)
