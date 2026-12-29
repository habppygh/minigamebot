param(
    [int]$RunCount = 3,
    [int]$IntervalMs = 1000,
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = '127.0.0.1:7555',
    [int]$DeviceScriptTimeoutMs = 15000
)

# Phase 2B.3.5 — host-side read-only guard + 3 read-only UI tree reads via Bot.js accessibility.
#
# Boundary:
# - Only read-only ADB queries (dumpsys / settings get / wm size / wm density / sha256sum).
# - Push only our readonly device script to the approved MiniGameBot test directory.
# - Execute exactly one readonly Node script per read via MCP engines.run_file; no retry.
# - MCP engines list is read-only; never calls engines.stop / kill.
# - MCP screen op=state only; never screen op=capture.
# - No input commands, no setting writes, no app launch/switch, no rotation, no APK changes.
# - No tokens are written to evidence; mcp.ps1 is only dot-sourced.

$ErrorActionPreference = 'Stop'
$auditRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$deviceScriptLocal = Join-Path $auditRoot 'device_readonly_ui_tree.node.js'
if (-not (Test-Path -LiteralPath $deviceScriptLocal)) { throw "Device script missing: $deviceScriptLocal" }
$outRoot = Join-Path $auditRoot 'ui_tree'
New-Item -ItemType Directory -Force -Path $outRoot | Out-Null
$helper = 'D:\botjs\verify\mcp.ps1'
. $helper

function Invoke-Adb([string[]]$Arguments) {
    $out = & $Adb -s $Serial @Arguments 2>&1
    return @($out | ForEach-Object { "$_" })
}
function Save-Text([string]$Path, [string[]]$Lines) {
    [IO.File]::WriteAllText($Path, (($Lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
}
function Save-Json([string]$Path, $Object) {
    $Object | ConvertTo-Json -Depth 25 | Set-Content -Encoding utf8 -Path $Path
}
function Unwrap-McpResult($r) {
    if ($r -and $r.result) {
        if ($r.result.structuredContent) { return $r.result.structuredContent }
        if ($r.result.content -and $r.result.content.Count -gt 0) {
            try { return $r.result.content[0].text | ConvertFrom-Json } catch { return $r.result }
        }
        return $r.result
    }
    if ($r -and $r.content) {
        try { return $r.content[0].text | ConvertFrom-Json } catch { return $r }
    }
    return $r
}
function Get-EnginesList {
    try {
        $s = Mcp-Init -ClientName 'probe'
        $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'list' } -TimeoutSec 20
        return Unwrap-McpResult $r
    } catch {
        return @{ error = $_.Exception.Message }
    }
}
function Get-FocusLines([string[]]$Lines) {
    return @($Lines | Where-Object { $_ -match 'mCurrentFocus|mFocusedApp|mShowingDream|mDreamingLockscreen|mTopFullscreenOpaqueWindowState' } | Select-Object -First 20)
}
function Get-ResumedLines([string[]]$Lines) {
    return @($Lines | Where-Object { $_ -match 'topResumedActivity|mResumedActivity|ResumedActivity:' } | Select-Object -First 20)
}
function Get-AccLines {
    return @(
        ('accessibility_enabled=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()),
        ('enabled_accessibility_services=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim())
    )
}
function Get-OrientationLines {
    $out = Invoke-Adb @('shell', 'dumpsys', 'window', 'displays')
    return @($out | Where-Object { $_ -match 'mRotation=|mCurrentRotation=' } | Select-Object -First 6)
}
function Test-TargetForeground([string[]]$FocusLines, [string[]]$ResumedLines) {
    $f = ($FocusLines -join "`n")
    $r = ($ResumedLines -join "`n")
    return ($f -match 'mCurrentFocus=.*org\.minigamebot\.testui/org\.minigamebot\.testui\.SafetyTestActivity' -and
            $f -match 'mFocusedApp=.*org\.minigamebot\.testui/\.SafetyTestActivity' -and
            $r -match 'topResumedActivity=.*org\.minigamebot\.testui/\.SafetyTestActivity')
}

$startedAt = (Get-Date).ToString('o')
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/actions/device_readiness_audit/phase_2b_3_5/evidence'
$deviceScriptPath = "$deviceRoot/device_readonly_ui_tree.node.js"
$deviceResultPath = "$deviceRoot/device_readonly_ui_tree.result.json"
$deviceKillOrStopCalled = $false

# Baseline identity + read-only snapshots.
Save-Text (Join-Path $outRoot 'adb_devices.txt') (Invoke-Adb @('devices', '-l'))
$baseFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
$baseResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
$baseAcc = Get-AccLines
$baseWmSize = Invoke-Adb @('shell', 'wm', 'size')
$baseWmDensity = Invoke-Adb @('shell', 'wm', 'density')
$baseOrientation = Get-OrientationLines
Save-Text (Join-Path $outRoot 'baseline_window_focus.txt') $baseFocus
Save-Text (Join-Path $outRoot 'baseline_activity_resumed.txt') $baseResumed
Save-Text (Join-Path $outRoot 'baseline_accessibility_settings.txt') $baseAcc
Save-Text (Join-Path $outRoot 'baseline_wm_size.txt') $baseWmSize
Save-Text (Join-Path $outRoot 'baseline_wm_density.txt') $baseWmDensity
Save-Text (Join-Path $outRoot 'baseline_window_rotation.txt') $baseOrientation
$baseAccRaw = ($baseAcc -join "`n")
$baseWmSizeRaw = ($baseWmSize -join "`n").Trim()
$baseWmDensityRaw = ($baseWmDensity -join "`n").Trim()
$baseOrientationRaw = ($baseOrientation -join "`n")
$baseForegroundOk = Test-TargetForeground $baseFocus $baseResumed
$baseScreenOk = ($baseWmSizeRaw -match '720x1280' -and $baseWmDensityRaw -match '320' -and $baseOrientationRaw -match 'mCurrentRotation=ROTATION_0')

# MCP screen op=state (read-only; NOT capture).
$mcpScreenState = $null
try {
    $sScreen = Mcp-Init -ClientName 'probe'
    $rScreen = Mcp-Tool -Session $sScreen -Name 'screen' -Arguments @{ op = 'state' } -TimeoutSec 20
    $mcpScreenState = $rScreen
    Save-Json (Join-Path $outRoot 'mcp_screen_state.json') $rScreen
} catch {
    $mcpScreenState = @{ error = $_.Exception.Message }
    Save-Json (Join-Path $outRoot 'mcp_screen_state.json') $mcpScreenState
}

$hostSummary = [ordered]@{
    phase = '2B.3.5'
    test = 'readonly_ui_tree_observation'
    startedAt = $startedAt
    finishedAt = $null
    adbSerial = $Serial
    requestedRunCount = $RunCount
    intervalMs = $IntervalMs
    completedRunCount = 0
    overallStatus = 'FAIL'
    stopReason = $null
    baseline = [ordered]@{
        foregroundIsTestActivity = $baseForegroundOk
        screenIs720x1280_320 = $baseScreenOk
        accessibilitySettings = $baseAcc
        wmSize = $baseWmSizeRaw
        wmDensity = $baseWmDensityRaw
    }
    deviceScript = [ordered]@{
        localPath = $deviceScriptLocal
        devicePath = $deviceScriptPath
        deviceResultPath = $deviceResultPath
        pushed = $false
        deviceSha256 = $null
        localSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $deviceScriptLocal).Hash.ToLower()
    }
    reads = @()
    final = $null
    safety = [ordered]@{
        adbReadOnlyQueriesOnly = $true
        inputCommandsUsed = $false
        settingWritesUsed = $false
        screenCaptureCalled = $false
        screenStateOnlyCalled = $true
        mcpEnginesStopCalled = $false
        apkModified = $false
        appLaunchedOrSwitchedByHost = $false
        deviceScriptRetried = $false
        deviceScriptKilled = $false
        deviceScriptStopped = $false
    }
}

if (-not $baseForegroundOk -or -not $baseScreenOk) {
    $hostSummary.stopReason = 'baseline foreground/screen state failed; no device script executed'
} else {
    $enginesBeforeAny = Get-EnginesList
    $countBeforeAny = if ($enginesBeforeAny -and $enginesBeforeAny.count -ne $null) { [int]$enginesBeforeAny.count } else { -1 }
    if ($countBeforeAny -ne 0) {
        $hostSummary.stopReason = "engine count before reads is not 0: $countBeforeAny"
    } else {
        $mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot)
        $pushOut = Invoke-Adb @('push', $deviceScriptLocal, $deviceScriptPath)
        Save-Text (Join-Path $outRoot 'push_device_script.txt') @($mkdirOut + $pushOut)
        $pushedCheck = Invoke-Adb @('shell', 'ls', '-l', $deviceScriptPath)
        $deviceSha = ((Invoke-Adb @('shell', 'sha256sum', $deviceScriptPath)) -join "`n").Trim()
        Save-Text (Join-Path $outRoot 'device_script_sha256.txt') @($pushedCheck + @($deviceSha))
        $hostSummary.deviceScript.pushed = (($pushedCheck -join "`n") -match 'device_readonly_ui_tree\.node\.js')
        $hostSummary.deviceScript.deviceSha256 = ($deviceSha -replace '\s+.*$', '').ToLower()
        if (-not $hostSummary.deviceScript.pushed -or $hostSummary.deviceScript.deviceSha256 -ne $hostSummary.deviceScript.localSha256) {
            $hostSummary.stopReason = 'device script push/hash verification failed; no device script executed'
        } else {
            for ($idx = 1; $idx -le $RunCount; $idx++) {
                if ($idx -gt 1) { Start-Sleep -Milliseconds $IntervalMs }
                $readDir = Join-Path $outRoot ("read{0}" -f $idx)
                New-Item -ItemType Directory -Force -Path $readDir | Out-Null
                $readStarted = (Get-Date).ToString('o')

                $preFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
                $preResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
                $preAcc = Get-AccLines
                $preWmSize = Invoke-Adb @('shell', 'wm', 'size')
                $preWmDensity = Invoke-Adb @('shell', 'wm', 'density')
                $preOrientation = Get-OrientationLines
                Save-Text (Join-Path $readDir 'pre_window_focus.txt') $preFocus
                Save-Text (Join-Path $readDir 'pre_activity_resumed.txt') $preResumed
                Save-Text (Join-Path $readDir 'pre_accessibility_settings.txt') $preAcc
                Save-Text (Join-Path $readDir 'pre_wm_size.txt') $preWmSize
                Save-Text (Join-Path $readDir 'pre_wm_density.txt') $preWmDensity
                Save-Text (Join-Path $readDir 'pre_window_rotation.txt') $preOrientation
                $preFgOk = Test-TargetForeground $preFocus $preResumed
                $preAccRaw = ($preAcc -join "`n")
                $preScreenOk = ((($preWmSize -join "`n").Trim() -match '720x1280') -and (($preWmDensity -join "`n").Trim() -match '320') -and (($preOrientation -join "`n") -match 'mCurrentRotation=ROTATION_0'))

                $readHost = [ordered]@{
                    readIndex = $idx
                    startedAt = $readStarted
                    finishedAt = $null
                    status = 'FAIL'
                    reason = $null
                    pre = [ordered]@{
                        foregroundIsTestActivity = $preFgOk
                        screenIs720x1280_320 = $preScreenOk
                        accessibilitySettings = $preAcc
                        focus = $preFocus
                        resumed = $preResumed
                    }
                    enginesBeforeCount = $null
                    enginesAfterCount = $null
                    mcpStatus = $null
                    mcpRunError = $null
                    naturalExit = $false
                    hang = $true
                    hostDurationMs = $null
                    resultPulled = $false
                    resultFile = $null
                    resultSha256 = $null
                    resultBytes = $null
                    deviceResultStatus = $null
                    post = $null
                    checks = [ordered]@{}
                }

                if (-not $preFgOk -or -not $preScreenOk) {
                    $readHost.reason = 'pre-read foreground/screen guard failed; script not executed'
                    $readHost.finishedAt = (Get-Date).ToString('o')
                    Save-Json (Join-Path $readDir 'host_read.json') $readHost
                    $hostSummary.reads += $readHost
                    $hostSummary.stopReason = $readHost.reason
                    break
                }

                $enginesBefore = Get-EnginesList
                $countBefore = if ($enginesBefore -and $enginesBefore.count -ne $null) { [int]$enginesBefore.count } else { -1 }
                $readHost.enginesBeforeCount = $countBefore
                Save-Json (Join-Path $readDir 'mcp_engines_before.json') $enginesBefore
                if ($countBefore -ne 0) {
                    $readHost.reason = "engine count before read is not 0: $countBefore"
                    $readHost.finishedAt = (Get-Date).ToString('o')
                    Save-Json (Join-Path $readDir 'host_read.json') $readHost
                    $hostSummary.reads += $readHost
                    $hostSummary.stopReason = $readHost.reason
                    break
                }

                $runStartMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $mcpRun = $null
                $mcpRunError = $null
                try {
                    $sRun = Mcp-Init -ClientName 'probe'
                    $rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{
                        op = 'run_file';
                        path = $deviceScriptPath;
                        timeoutMs = $DeviceScriptTimeoutMs
                    } -TimeoutSec ([int]($DeviceScriptTimeoutMs / 1000) + 25)
                    $mcpRun = Unwrap-McpResult $rRun
                } catch {
                    $mcpRunError = $_.Exception.Message
                    $mcpRun = [ordered]@{ error = $mcpRunError }
                }
                $runEndMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $readHost.hostDurationMs = ($runEndMs - $runStartMs)
                $readHost.mcpRunError = $mcpRunError
                Save-Json (Join-Path $readDir 'mcp_run.json') $mcpRun
                $mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
                $readHost.mcpStatus = $mcpStatus

                $naturalExit = $false
                $enginesAfter = $null
                $countAfter = -1
                for ($p = 0; $p -lt 40; $p++) {
                    Start-Sleep -Milliseconds 300
                    $enginesAfter = Get-EnginesList
                    $countAfter = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
                    if ($mcpStatus -eq 'finished' -and $countAfter -eq 0) { $naturalExit = $true; break }
                }
                $readHost.enginesAfterCount = $countAfter
                $readHost.naturalExit = $naturalExit
                $readHost.hang = (-not $naturalExit)
                Save-Json (Join-Path $readDir 'mcp_engines_after.json') $enginesAfter

                $localResult = Join-Path $readDir 'device_readonly_ui_tree.result.json'
                if (Test-Path -LiteralPath $localResult) { Remove-Item -LiteralPath $localResult -Force }
                $pullOut = & $Adb -s $Serial pull $deviceResultPath $localResult 2>&1
                Save-Text (Join-Path $readDir 'pull_device_result.txt') @($pullOut | ForEach-Object { "$_" })
                $pullOk = Test-Path -LiteralPath $localResult
                $readHost.resultPulled = $pullOk
                if ($pullOk) {
                    $readHost.resultFile = $localResult
                    $readHost.resultSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $localResult).Hash.ToLower()
                    $readHost.resultBytes = (Get-Item -LiteralPath $localResult).Length
                    try {
                        $parsed = Get-Content -Raw -LiteralPath $localResult | ConvertFrom-Json
                        $readHost.deviceResultStatus = if ($parsed.overallStatus) { [string]$parsed.overallStatus } else { 'unknown' }
                    } catch {
                        $readHost.deviceResultStatus = 'invalid_json: ' + $_.Exception.Message
                    }
                }

                $postFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
                $postResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
                $postAcc = Get-AccLines
                $postWmSize = Invoke-Adb @('shell', 'wm', 'size')
                $postWmDensity = Invoke-Adb @('shell', 'wm', 'density')
                $postOrientation = Get-OrientationLines
                $postAccDumpRelevant = (Invoke-Adb @('shell', 'dumpsys', 'accessibility')) | Where-Object { $_ -match 'Window\[AccessibilityWindowInfo|Bound services|Enabled services' } | Select-Object -First 20
                Save-Text (Join-Path $readDir 'post_window_focus.txt') $postFocus
                Save-Text (Join-Path $readDir 'post_activity_resumed.txt') $postResumed
                Save-Text (Join-Path $readDir 'post_accessibility_settings.txt') $postAcc
                Save-Text (Join-Path $readDir 'post_wm_size.txt') $postWmSize
                Save-Text (Join-Path $readDir 'post_wm_density.txt') $postWmDensity
                Save-Text (Join-Path $readDir 'post_window_rotation.txt') $postOrientation
                Save-Text (Join-Path $readDir 'post_dumpsys_accessibility_relevant.txt') @($postAccDumpRelevant)

                $postFgOk = Test-TargetForeground $postFocus $postResumed
                $accSame = (($postAcc -join "`n") -eq $baseAccRaw)
                $orientationSame = ((($postOrientation -join "`n") -match 'mCurrentRotation=ROTATION_0') -and (($postOrientation -join "`n") -eq $baseOrientationRaw))
                $screenSame = ((($postWmSize -join "`n").Trim() -match '720x1280') -and (($postWmDensity -join "`n").Trim() -match '320') -and $orientationSame)
                $readHost.post = [ordered]@{
                    foregroundIsTestActivity = $postFgOk
                    screenIs720x1280_320 = $screenSame
                    orientationUnchanged = $orientationSame
                    accessibilitySettingsUnchanged = $accSame
                    accessibilitySettings = $postAcc
                    focus = $postFocus
                    resumed = $postResumed
                }
                $readHost.checks = [ordered]@{
                    preForegroundOk = $preFgOk
                    preScreenOk = $preScreenOk
                    engineCountBeforeZero = ($countBefore -eq 0)
                    mcpStatusFinished = ($mcpStatus -eq 'finished')
                    naturalExit = $naturalExit
                    resultPulled = $pullOk
                    deviceResultStatusPass = ($readHost.deviceResultStatus -eq 'PASS')
                    postForegroundOk = $postFgOk
                    postScreenOk = $screenSame
                    orientationUnchanged = $orientationSame
                    accessibilitySettingsUnchanged = $accSame
                }
                $allOk = ($preFgOk -and $preScreenOk -and $countBefore -eq 0 -and $mcpStatus -eq 'finished' -and $naturalExit -and $pullOk -and $readHost.deviceResultStatus -eq 'PASS' -and $postFgOk -and $screenSame -and $accSame)
                if ($allOk) {
                    $readHost.status = 'PASS'
                } else {
                    $readHost.reason = 'one or more read checks failed'
                }
                $readHost.finishedAt = (Get-Date).ToString('o')
                Save-Json (Join-Path $readDir 'host_read.json') $readHost
                $hostSummary.reads += $readHost
                $hostSummary.completedRunCount = [int]$hostSummary.completedRunCount + 1
                if (-not $allOk) {
                    $hostSummary.stopReason = "read $idx failed; stopped further reads"
                    break
                }
            }
        }
    }
}

$finalFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
$finalResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
$finalAcc = Get-AccLines
$finalWmSize = Invoke-Adb @('shell', 'wm', 'size')
$finalWmDensity = Invoke-Adb @('shell', 'wm', 'density')
$finalOrientation = Get-OrientationLines
Save-Text (Join-Path $outRoot 'final_window_focus.txt') $finalFocus
Save-Text (Join-Path $outRoot 'final_activity_resumed.txt') $finalResumed
Save-Text (Join-Path $outRoot 'final_accessibility_settings.txt') $finalAcc
Save-Text (Join-Path $outRoot 'final_wm_size.txt') $finalWmSize
Save-Text (Join-Path $outRoot 'final_wm_density.txt') $finalWmDensity
Save-Text (Join-Path $outRoot 'final_window_rotation.txt') $finalOrientation
$finalOrientationOk = ((($finalOrientation -join "`n") -match 'mCurrentRotation=ROTATION_0') -and (($finalOrientation -join "`n") -eq $baseOrientationRaw))
$hostSummary.final = [ordered]@{
    foregroundIsTestActivity = (Test-TargetForeground $finalFocus $finalResumed)
    screenIs720x1280_320 = ((($finalWmSize -join "`n").Trim() -match '720x1280') -and (($finalWmDensity -join "`n").Trim() -match '320'))
    orientationUnchanged = $finalOrientationOk
    accessibilitySettingsUnchanged = (($finalAcc -join "`n") -eq $baseAccRaw)
    focus = $finalFocus
    resumed = $finalResumed
}
$allReadsPass = ($hostSummary.completedRunCount -eq $RunCount -and @($hostSummary.reads | Where-Object { $_.status -eq 'PASS' }).Count -eq $RunCount)
$hostSummary.overallStatus = if ($allReadsPass -and $hostSummary.final.foregroundIsTestActivity -and $hostSummary.final.screenIs720x1280_320 -and $hostSummary.final.orientationUnchanged -and $hostSummary.final.accessibilitySettingsUnchanged) { 'PASS' } else { 'FAIL' }
$hostSummary.finishedAt = (Get-Date).ToString('o')
Save-Json (Join-Path $outRoot 'ui_tree_host_summary.json') $hostSummary
Write-Output ("[2B.3.5] reads=$($hostSummary.completedRunCount)/$RunCount status=$($hostSummary.overallStatus) stopReason=$($hostSummary.stopReason)")
