# MODUS system media watcher (Windows).
# Reads the Windows System Media Transport Controls (SMTC) sessions used by
# Spotify, browsers, YouTube, media players and other apps.
# Prints one JSON object per poll. The MODUS server keeps the state in memory.

param(
  [int]$IntervalMs = 1000,
  [int]$ParentPid = 0,
  [switch]$Once
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

function Write-StateLine([string]$line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

function ConvertTo-JsonString([string]$value) {
  if ($null -eq $value) { return '' }
  return ($value -replace '[\u0000-\u001f\u007f]', ' ').Trim()
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1)
  if ($null -eq $asTaskGeneric) { throw 'WinRT AsTask helper not found.' }

  function Await-WinRt($operation, [Type]$resultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($resultType)
    $task = $asTask.Invoke($null, @($operation))
    $task.Wait(-1) | Out-Null
    return $task.Result
  }

  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]

  $manager = $null

  function Get-Manager {
    if ($null -eq $script:manager) {
      $script:manager = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    }
    return $script:manager
  }

  function Get-SystemMediaState {
    $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $list = New-Object System.Collections.ArrayList
    try {
      $mgr = Get-Manager
      $sessions = @($mgr.GetSessions())
      $current = $null
      try { $current = $mgr.GetCurrentSession() } catch { $current = $null }
      $currentApp = ''
      $currentTitle = ''
      if ($null -ne $current) {
        try { $currentApp = [string]$current.SourceAppUserModelId } catch { }
        try {
          $currentProps = Await-WinRt ($current.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
          $currentTitle = ConvertTo-JsonString ([string]$currentProps.Title)
        } catch { }
      }

      foreach ($s in $sessions) {
        try {
          $appId = ''
          try { $appId = [string]$s.SourceAppUserModelId } catch { }
          $props = Await-WinRt ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
          $playback = $s.GetPlaybackInfo()
          $status = ''
          try { $status = [string]$playback.PlaybackStatus } catch { }
          $title = ConvertTo-JsonString ([string]$props.Title)
          $artist = ConvertTo-JsonString ([string]$props.Artist)
          $album = ConvertTo-JsonString ([string]$props.AlbumTitle)
          $subtitle = ConvertTo-JsonString ([string]$props.Subtitle)
          $position = 0.0
          $duration = 0.0
          try {
            $tl = $s.GetTimelineProperties()
            $p = $tl.Position.TotalSeconds
            $e = $tl.EndTime.TotalSeconds
            $st = $tl.StartTime.TotalSeconds
            if ($p -is [double] -and -not [double]::IsNaN($p) -and -not [double]::IsInfinity($p) -and $p -gt 0) { $position = [Math]::Round($p, 2) }
            if ($e -is [double] -and -not [double]::IsNaN($e) -and -not [double]::IsInfinity($e)) {
              $d = $e - $st
              if ($d -gt 0) { $duration = [Math]::Round($d, 2) }
            }
          } catch { }
          if (-not $title -and -not $subtitle -and -not $artist) { continue }
          $isCurrent = $false
          if ($null -ne $current -and $appId -eq $currentApp -and $title -eq $currentTitle) { $isCurrent = $true }
          [void]$list.Add([ordered]@{
            appId = $appId
            title = $title
            artist = $artist
            album = $album
            subtitle = $subtitle
            status = $status
            playing = ($status -eq 'Playing')
            position = $position
            duration = $duration
            current = $isCurrent
          })
        } catch { }
      }
    } catch {
      $err = [string]$_.Exception.Message
      $err = $err -replace '[\u0000-\u001f\u007f]', ' '
      return (@{ ok = $false; at = $at; error = $err; sessions = @() } | ConvertTo-Json -Compress -Depth 5)
    }
    return (@{ ok = $true; at = $at; sessions = @($list) } | ConvertTo-Json -Compress -Depth 5)
  }

  if ($Once) {
    Write-StateLine (Get-SystemMediaState)
    exit 0
  }

  $tick = 0
  while ($true) {
    if ($ParentPid -gt 0 -and ($tick % 5) -eq 0) {
      try { $null = [System.Diagnostics.Process]::GetProcessById($ParentPid) } catch { break }
    }
    Write-StateLine (Get-SystemMediaState)
    $tick++
    Start-Sleep -Milliseconds ([Math]::Max(250, $IntervalMs))
  }
} catch {
  $err = [string]$_.Exception.Message
  $err = $err -replace '[\u0000-\u001f\u007f]', ' '
  $payload = (@{ ok = $false; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); error = $err; sessions = @() } | ConvertTo-Json -Compress -Depth 5)
  Write-StateLine $payload
  exit 2
}
