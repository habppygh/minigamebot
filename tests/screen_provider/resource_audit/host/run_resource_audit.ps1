param(
  [Parameter(Mandatory=$true)][string]$ScriptName,
  [Parameter(Mandatory=$true)][string]$RunName,
  [int]$RunTimeoutMs = 60000,
  [int]$ToolTimeoutSec = 90,
  [int[]]$PostExitDelaysSec = @(0, 5, 30),
  [int]$CheckpointTimeoutSec = 75,
  [switch]$FullDisplayEverySnapshot
)

$ErrorActionPreference = 'Stop'
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
$serial = 'emulator-5554'
$helper = 'D:\botjs\verify\mcp.ps1'
. $helper
$localRoot = 'D:\MiniGameBot\tests\screen_provider\resource_audit'
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/resource_audit'
$deviceOut = "$deviceRoot/out"
$evidence = Join-Path $localRoot "evidence\$RunName"
New-Item -ItemType Directory -Force -Path $evidence | Out-Null

$scriptBase = [System.IO.Path]::GetFileNameWithoutExtension([System.IO.Path]::GetFileNameWithoutExtension($ScriptName))
$deviceScriptPath = "$deviceRoot/$ScriptName"
$deviceResultPath = "$deviceOut/$scriptBase.result.json"
$devicePhasePath = "$deviceOut/$scriptBase.phase.json"

function Invoke-Adb($arguments) {
  $out = & $adb -s $serial @arguments 2>&1
  return @($out | ForEach-Object { "$_" })
}

# 1) push audit scripts + kit (do not touch Provider / main / MCP config)
foreach ($sub in @('lib', 'out')) {
  Invoke-Adb @('shell', "mkdir -p $deviceRoot/$sub") | Out-Null
}
foreach ($f in @('lib\resource_audit_kit.js', 'single_session.node.js', 'multi_session.node.js', 't5_normal_control.node.js', 't5_pending_control.node.js')) {
  $localFile = Join-Path $localRoot $f
  if (-not (Test-Path -LiteralPath $localFile)) { throw "Missing local audit script: $localFile" }
  $remoteFile = "$deviceRoot/" + ($f -replace '\\', '/')
  & $adb -s $serial push $localFile $remoteFile | Out-Null
}
if (-not (Test-Path -LiteralPath (Join-Path $localRoot $ScriptName))) { throw "Missing script: $ScriptName" }
& $adb -s $serial push (Join-Path $localRoot $ScriptName) $deviceScriptPath | Out-Null

# clean only this audit script's out files; do not touch prior evidence directories
Invoke-Adb @('shell', "rm -f $deviceOut/$scriptBase.result.json $deviceOut/$scriptBase.phase.json $deviceOut/$scriptBase.ack.*.flag") | Out-Null

# clear logcat so PlutoV8 / process exit lines belong to this run
Invoke-Adb @('logcat', '-c') | Out-Null

function Initialize-McpSession {
  return Mcp-Init -ClientName 'probe'
}

function Get-EnginesList {
  $s = Initialize-McpSession
  $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'list' } -TimeoutSec 20
  $sc = $r.result.structuredContent
  if (-not $sc) { $sc = $r.result.content[0].text | ConvertFrom-Json }
  return $sc
}

function Get-VirtualDisplaySummary($displayLines) {
  $deviceLines = @($displayLines | Where-Object { $_ -match 'DisplayDeviceInfo\{"org\.autojs\.screen_capture"' })
  $modeIds = @()
  $states = @()
  $uniqueIds = @()
  foreach ($line in $deviceLines) {
    if ($line -match 'modeId (\d+)') { $modeIds += [int]$Matches[1] }
    if ($line -match 'state ([A-Z]+)') { $states += $Matches[1] }
    if ($line -match 'uniqueId="([^"]+)"') { $uniqueIds += $Matches[1] }
  }
  $displayIds = @()
  foreach ($line in $displayLines) {
    if ($line -match '^\s*Display (\d+):') { $displayIds += [int]$Matches[1] }
  }
  return [ordered]@{
    virtualDisplayDeviceInfoCount = $deviceLines.Count
    virtualModeIds = $modeIds
    virtualStates = $states
    virtualUniqueIds = @($uniqueIds | Select-Object -Unique)
    allDisplayIds = $displayIds
  }
}

function Invoke-AdbSnapshot {
  param(
    [Parameter(Mandatory=$true)][string]$Phase,
    [switch]$SaveFullDisplay
  )
  $prefix = Join-Path $evidence $Phase
  $displayLines = Invoke-Adb @('shell', 'dumpsys display')
  if ($SaveFullDisplay) {
    $displayLines | Set-Content -Encoding utf8 -Path "$prefix.display.full.txt"
  }
  $related = @($displayLines | Where-Object { $_ -match 'DisplayDeviceInfo|^\s*Display \d+:|mDisplayId|mViewports|org\.autojs\.screen_capture' })
  $related | Set-Content -Encoding utf8 -Path "$prefix.display.related.txt"
  $vdSummary = Get-VirtualDisplaySummary $displayLines

  $procLines = Invoke-Adb @('shell', 'ps -A -o PID,PPID,RSS,NAME | grep -Ei "botjs|pluto|autojs"')
  $procLines | Set-Content -Encoding utf8 -Path "$prefix.processes.txt"

  $scriptPid = $null
  $scriptRssKb = $null
  $scriptProcLine = $null
  $mainPid = $null
  foreach ($line in $procLines) {
    if ($line -match '^\s*(\d+)\s+(\d+)\s+(\d+)\s+org\.botjs\.app:script\s*$') {
      $scriptPid = [int]$Matches[1]; $scriptRssKb = [int]$Matches[3]; $scriptProcLine = $line.Trim()
    }
    if ($line -match '^\s*(\d+)\s+(\d+)\s+(\d+)\s+org\.botjs\.app\s*$') {
      $mainPid = [int]$Matches[1]
    }
  }
  $meminfoLines = @()
  if ($scriptPid) {
    $meminfoLines = Invoke-Adb @('shell', "dumpsys meminfo $scriptPid")
    $meminfoLines | Set-Content -Encoding utf8 -Path "$prefix.meminfo_script.txt"
  }
  $logLines = Invoke-Adb @('shell', 'logcat -d -t 600 | grep -E "PlutoV8|process exit|pluto.std" | tail -40')
  $logLines | Set-Content -Encoding utf8 -Path "$prefix.logcat_pluto.txt"

  $snap = [ordered]@{
    phase = $Phase
    at = (Get-Date).ToString('o')
    virtual = $vdSummary
    scriptPid = $scriptPid
    scriptRssKb = $scriptRssKb
    scriptProcLine = $scriptProcLine
    mainBotjsPid = $mainPid
    processes = $procLines
    logcatTail = $logLines
    files = [ordered]@{
      displayRelated = "$Phase.display.related.txt"
      displayFull = if ($SaveFullDisplay) { "$Phase.display.full.txt" } else { $null }
      processes = "$Phase.processes.txt"
      meminfo = if ($scriptPid) { "$Phase.meminfo_script.txt" } else { $null }
      logcat = "$Phase.logcat_pluto.txt"
    }
  }
  $snap | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 -Path "$prefix.snapshot.json"
  return $snap
}

$hostEvents = New-Object System.Collections.ArrayList

# 2) pre-run snapshot
$pre = Invoke-AdbSnapshot -Phase 'pre' -SaveFullDisplay
[void]$hostEvents.Add([ordered]@{ event = 'pre_snapshot'; at = (Get-Date).ToString('o'); snapshot = $pre })

# 3) run MCP run_file in a background job while polling device phase file
$jobOut = Join-Path $env:TEMP ("resource_audit_mcp_" + [guid]::NewGuid().ToString('N') + '.json')
$job = Start-Job -ScriptBlock {
  param($helperPath, $scriptPath, $timeoutMs, $toolTimeoutSec, $outFile)
  . $helperPath
  $s = Mcp-Init -ClientName 'probe'
  $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'run_file'; path = $scriptPath; timeoutMs = $timeoutMs } -TimeoutSec $toolTimeoutSec
  $sc = $r.result.structuredContent
  if (-not $sc) {
    try { $sc = $r.result.content[0].text | ConvertFrom-Json } catch { $sc = $r }
  }
  $sc | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 -Path $outFile
} -ArgumentList $helper,$deviceScriptPath,$RunTimeoutMs,$ToolTimeoutSec,$jobOut

$lastHandledPhase = ''
$phaseFinishedAt = $null
$deadline = (Get-Date).AddSeconds($CheckpointTimeoutSec)
$pollCount = 0
while ($job.State -notin @('Completed', 'Failed', 'Stopped') -and (Get-Date) -lt $deadline) {
  $phaseText = ''
  try { $phaseText = (Invoke-Adb @('shell', "cat $devicePhasePath 2>/dev/null")) -join "`n" } catch {}
  $pollCount++
  if ($pollCount -le 5) {
    [void]$hostEvents.Add([ordered]@{ event = 'poll_debug'; at = (Get-Date).ToString('o'); pollCount = $pollCount; jobState = [string]$job.State; phaseTextLen = $phaseText.Length; phaseTextHead = if ($phaseText) { $phaseText.Substring(0, [Math]::Min(120, $phaseText.Length)) } else { '' } })
  }
  if ($phaseText -and $phaseText.Trim().StartsWith('{')) {
    try {
      $phase = $phaseText | ConvertFrom-Json
      if ($phase.phase -and $phase.phase -ne $lastHandledPhase) {
        $lastHandledPhase = $phase.phase
        if ($phase.phase -eq 'finished') {
          $phaseFinishedAt = Get-Date
          [void]$hostEvents.Add([ordered]@{ event = 'phase_finished'; at = (Get-Date).ToString('o'); pid = $phase.pid; summary = $phase.summary })
        } elseif ($phase.ackPath) {
          $fullDisplay = [bool]$FullDisplayEverySnapshot -or ($phase.phase -in @('active_after_frame', 'after_stop', 'cycle_01_after_stop', 'cycle_19_after_stop', 't30s'))
          $snap = Invoke-AdbSnapshot -Phase $phase.phase -SaveFullDisplay:$fullDisplay
          $touchOut = Invoke-Adb @('shell', "touch $($phase.ackPath)")
          $ackOk = (Invoke-Adb @('shell', "test -f $($phase.ackPath) && echo YES || echo NO")) -contains 'YES'
          [void]$hostEvents.Add([ordered]@{
            event = 'host_checkpoint'; at = (Get-Date).ToString('o'); phase = $phase.phase;
            phasePid = $phase.pid; extra = $phase.extra; snapshot = $snap; ackPath = $phase.ackPath; ackOk = $ackOk; touchOut = $touchOut
          })
        }
      }
    } catch {
      [void]$hostEvents.Add([ordered]@{ event = 'phase_poll_error'; at = (Get-Date).ToString('o'); error = $_.Exception.Message; phaseTextHead = if ($phaseText) { $phaseText.Substring(0, [Math]::Min(300, $phaseText.Length)) } else { '' } })
    }
  }
  Start-Sleep -Milliseconds 120
}

$jobWaitStart = Get-Date
while ($job.State -eq 'Running' -and ((Get-Date) - $jobWaitStart).TotalSeconds -lt 25) {
  Start-Sleep -Milliseconds 200
}
$jobCompletedNaturally = ($job.State -eq 'Completed')
if (-not $jobCompletedNaturally) {
  [void]$hostEvents.Add([ordered]@{ event = 'job_not_completed'; at = (Get-Date).ToString('o'); jobState = $job.State; phaseFinishedSeen = [bool]$phaseFinishedAt })
}
$jobOutput = @()
try { $jobOutput = Receive-Job -Job $job -ErrorAction SilentlyContinue } catch {}
$jobError = $null
try { $jobError = (Get-Job -Id $job.Id -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ChildJobs -ErrorAction SilentlyContinue | ForEach-Object { $_.JobStateInfo.Reason }) } catch {}
try { Remove-Job -Job $job -Force -ErrorAction SilentlyContinue } catch {}

$mcpResult = $null
if (Test-Path -LiteralPath $jobOut) {
  try { $mcpResult = Get-Content -Raw -Encoding utf8 $jobOut | ConvertFrom-Json } catch {}
  Copy-Item -LiteralPath $jobOut -Destination (Join-Path $evidence 'mcp_run_result.json') -Force
  Remove-Item -LiteralPath $jobOut -Force -ErrorAction SilentlyContinue
}
$mcpStatus = if ($mcpResult) { $mcpResult.status } else { $null }
$mcpExecutionId = if ($mcpResult) { $mcpResult.executionId } else { $null }

# 4) pull device-side result JSON (may exist even when engine remains running)
$localScriptResult = Join-Path $evidence "$scriptBase.result.json"
try { & $adb -s $serial pull $deviceResultPath $localScriptResult 2>&1 | Out-Null } catch {}

# 5) inspect engines list; if still running (or job did not complete), first ADB screenshot per user rule, then targeted engines.stop with explicit manual-recovery record
$enginesBefore = $null
try { $enginesBefore = Get-EnginesList } catch {}
[void]$hostEvents.Add([ordered]@{ event = 'engines_list_after_job'; at = (Get-Date).ToString('o'); engines = $enginesBefore })

$manualStopUsed = $false
$manualStopDetail = $null
$screenshotPath = $null
$runningExecs = @()
if ($enginesBefore -and $enginesBefore.executions) { $runningExecs = @($enginesBefore.executions | Where-Object { $_.state -eq 'running' -or $_.status -eq 'running' -or $_.id -ne $null }) }
$needsRecovery = ($mcpStatus -eq 'running') -or (-not $jobCompletedNaturally) -or ($runningExecs.Count -gt 0)
if ($needsRecovery) {
  # 用户明确要求：卡住先直接 ADB 截图看界面，不要先排障
  $screenshotPath = Join-Path $evidence 'adb_screenshot_stuck.png'
  Invoke-Adb @('shell', 'screencap -p /sdcard/resource_audit_stuck.png') | Out-Null
  & $adb -s $serial pull /sdcard/resource_audit_stuck.png $screenshotPath 2>&1 | Out-Null
  Invoke-Adb @('shell', 'rm -f /sdcard/resource_audit_stuck.png') | Out-Null
  $stuckSnap = Invoke-AdbSnapshot -Phase 'after_job_stuck_before_manual_stop' -SaveFullDisplay
  $execToStop = $null
  if ($enginesBefore -and $enginesBefore.executions -and @($enginesBefore.executions).Count -gt 0) {
    $execToStop = @($enginesBefore.executions)[0]
  }
  $stopResp = $null
  $stopTargetId = $null
  if ($execToStop) {
    if ($execToStop.executionId -ne $null) { $stopTargetId = $execToStop.executionId } elseif ($execToStop.id -ne $null) { $stopTargetId = $execToStop.id }
  }
  if ($stopTargetId -ne $null) {
    $s = Initialize-McpSession
    $sr = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'stop'; executionId = $stopTargetId } -TimeoutSec 20
    $stopResp = $sr.result.structuredContent
    if (-not $stopResp) { $stopResp = $sr.result }
    $manualStopUsed = $true
  }
  # poll engines list after targeted stop
  $enginesAfterStop = $null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    try { $enginesAfterStop = Get-EnginesList } catch {}
    if ($enginesAfterStop -and $enginesAfterStop.count -eq 0) { break }
  }
  $manualStopDetail = [ordered]@{
    reason = 'MCP run_file not finished or engine still listed after script result';
    screenshot = if ($screenshotPath) { 'adb_screenshot_stuck.png' } else { $null };
    enginesBefore = $enginesBefore;
    targetExecutionId = $stopTargetId;
    stopResponse = $stopResp;
    enginesAfterStop = $enginesAfterStop;
    stuckSnapshot = $stuckSnap
  }
  $manualStopDetail | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 -Path (Join-Path $evidence 'manual_recovery.json')
  [void]$hostEvents.Add([ordered]@{ event = 'manual_recovery'; at = (Get-Date).ToString('o'); detail = $manualStopDetail })
}

# 6) post-exit snapshots at requested delays (measured from after MCP job/engine handling)
$postSnapshots = @()
$postT0 = Get-Date
foreach ($delay in $PostExitDelaysSec) {
  $target = $postT0.AddSeconds($delay)
  while ((Get-Date) -lt $target) { Start-Sleep -Milliseconds 200 }
  $phase = "post_exit_${delay}s"
  $snap = Invoke-AdbSnapshot -Phase $phase -SaveFullDisplay:($delay -eq 0 -or $delay -eq ($PostExitDelaysSec | Select-Object -Last 1))
  $eng = $null
  try { $eng = Get-EnginesList } catch {}
  $summary = [ordered]@{
    delaySec = $delay
    at = $snap.at
    virtual = $snap.virtual
    scriptPid = $snap.scriptPid
    scriptRssKb = $snap.scriptRssKb
    enginesList = $eng
  }
  $summary | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 -Path (Join-Path $evidence "$phase.summary.json")
  $postSnapshots += $summary
}

# 7) host summary
$hostSummary = [ordered]@{
  runName = $RunName
  scriptName = $ScriptName
  deviceScriptPath = $deviceScriptPath
  startedAt = $hostEvents[0].at
  finishedAt = (Get-Date).ToString('o')
  lastHandledPhase = $lastHandledPhase
  phaseFinishedSeen = [bool]$phaseFinishedAt
  jobCompletedNaturally = $jobCompletedNaturally
  mcpResultSummary = if ($mcpResult) { [ordered]@{
    executionId = $mcpResult.executionId; scriptExecutionId = $mcpResult.scriptExecutionId; name = $mcpResult.name;
    engine = $mcpResult.engine; status = $mcpResult.status; waited = $mcpResult.waited; waitMs = $mcpResult.waitMs;
    durationMs = $mcpResult.durationMs; exception = $mcpResult.exception
  } } else { $null };
  manualStopUsed = $manualStopUsed
  manualStopDetail = $manualStopDetail
  enginesListAfterJob = $enginesBefore
  postExitSnapshots = $postSnapshots
  hostEvents = $hostEvents
}
$hostSummary | ConvertTo-Json -Depth 14 | Set-Content -Encoding utf8 -Path (Join-Path $evidence 'host_summary.json')
Write-Output ("DONE " + $RunName + " mcpStatus=" + $mcpStatus + " jobCompleted=" + $jobCompletedNaturally + " manualStop=" + $manualStopUsed + " evidence=" + $evidence)