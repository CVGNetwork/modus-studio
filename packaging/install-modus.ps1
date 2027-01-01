# MODUS Studio - easy Windows installer (no admin rights needed).
# Copies the extracted package to %LOCALAPPDATA%\Programs\MODUS, adds Desktop and
# Start Menu shortcuts, and starts MODUS.exe. Existing data and .env are kept.
# Optional test parameters: -InstallDir, -DesktopDir, -StartMenuDir, -NoShortcuts, -NoLaunch.
param(
  [string]$InstallDir = '',
  [string]$DesktopDir = '',
  [string]$StartMenuDir = '',
  [switch]$NoShortcuts,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'

try {
  $src = Split-Path -Parent $MyInvocation.MyCommand.Path
  if (-not (Test-Path (Join-Path $src 'MODUS.exe'))) {
    throw 'MODUS.exe was not found next to this installer. Extract the full ZIP first.'
  }
  if (-not (Test-Path (Join-Path $src 'runtime\bun.exe'))) {
    throw 'The runtime folder is missing. Extract the full ZIP first.'
  }

  if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\MODUS' }
  $InstallDir = [System.IO.Path]::GetFullPath($InstallDir)
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  $dataDir = Join-Path $InstallDir 'data'
  New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

  $srcFull = [System.IO.Path]::GetFullPath($src).TrimEnd('\')
  $dstFull = $InstallDir.TrimEnd('\')
  $sameDir = ($srcFull -ieq $dstFull)
  $robocopy = Join-Path $env:SystemRoot 'System32\robocopy.exe'

  if (-not $sameDir) {
    # Copy the app files. Keep existing data and .env in an installed copy.
    $rcArgs = @("`"$srcFull`"", "`"$dstFull`"", '/E', '/XD', 'data', '/XF', '.env', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
    $p = Start-Process -FilePath $robocopy -ArgumentList $rcArgs -Wait -PassThru -WindowStyle Hidden
    if ($p.ExitCode -ge 8) { throw "Could not copy the MODUS files (robocopy exit code $($p.ExitCode))." }

    # Keep an existing .env on reinstall; copy one from the source folder if present.
    $srcEnv = Join-Path $srcFull '.env'
    $dstEnv = Join-Path $dstFull '.env'
    if ((Test-Path -LiteralPath $srcEnv) -and -not (Test-Path -LiteralPath $dstEnv)) {
      Copy-Item -LiteralPath $srcEnv -Destination $dstEnv -Force
    }

    # Copy any files in a non-empty source data folder without overwriting installed data.
    $srcData = Join-Path $srcFull 'data'
    if (Test-Path -LiteralPath $srcData) {
      $srcItems = @(Get-ChildItem -LiteralPath $srcData -Force)
      if ($srcItems.Count -gt 0) {
        $rc2Args = @("`"$srcData`"", "`"$dataDir`"", '/E', '/XC', '/XN', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
        $p2 = Start-Process -FilePath $robocopy -ArgumentList $rc2Args -Wait -PassThru -WindowStyle Hidden
        if ($p2.ExitCode -ge 8) { throw "Could not copy the data folder (robocopy exit code $($p2.ExitCode))." }
      }
    }
  }

  $exe = Join-Path $dstFull 'MODUS.exe'
  if (-not (Test-Path -LiteralPath $exe)) { throw 'MODUS.exe is missing after the copy.' }

  if (-not $NoShortcuts) {
    $desktop = if ($DesktopDir) { $DesktopDir } else { [Environment]::GetFolderPath('Desktop') }
    $startMenu = if ($StartMenuDir) { $StartMenuDir } else { Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs' }
    New-Item -ItemType Directory -Force -Path $desktop | Out-Null
    New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
    $ws = New-Object -ComObject WScript.Shell
    foreach ($dir in @($desktop, $startMenu)) {
      $sc = $ws.CreateShortcut((Join-Path $dir 'MODUS Studio.lnk'))
      $sc.TargetPath = $exe
      $sc.WorkingDirectory = $dstFull
      $sc.IconLocation = "$exe,0"
      $sc.Description = 'MODUS Studio'
      $sc.Save()
    }
  }

  Write-Host ''
  Write-Host 'MODUS Studio is installed in:'
  Write-Host "  $dstFull"
  if (-not $NoShortcuts) { Write-Host 'Desktop and Start Menu shortcuts were added (MODUS Studio).' }
  Write-Host 'Your projects, uploads and settings stay in the data folder there.'
  Write-Host ''

  if (-not $NoLaunch) {
    Start-Process -FilePath $exe -WorkingDirectory $dstFull
    Write-Host 'Starting MODUS Studio...'
  }
  exit 0
} catch {
  Write-Host ''
  Write-Host "Install failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'You can still run MODUS.exe directly from the extracted folder.'
  exit 1
}
