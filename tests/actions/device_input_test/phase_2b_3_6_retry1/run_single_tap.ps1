param(
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = '127.0.0.1:7555',
    [int]$DeviceScriptTimeoutMs = 25000
)

# Phase 2B.3.6 retry1 — host orchestration for the single tap retry after emulator restart.
#
# Strict boundary:
# - Host only performs read-only ADB/MCP checks, verifies/pushes the unmodified baseline
#   platform/actions.js (only if absent on device) and our device script, then executes the
#   device script EXACTLY ONCE via MCP engines.run_file. No retry is ever attempted.
# - No ADB/Shell/MCP input command, no screenshot, no app launch/switch, no setting write,
#   no APK change, no engines.stop/kill.
# - If a local/device result already exists, this script refuses to run to avoid a second tap.
# - mcp.ps1 is only dot-sourced; no token is persisted in evidence.

$ErrorActionPreference = 'Stop'
$phaseRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$outRoot = Join-Path $phaseRoot 'evidence\run1'
New-Item -ItemType Directory -Force -Path $outRoot | Out-Null
$hostSummaryPath = Join-Path $outRoot 'host_summary.json'
$localRawResult = Join-Path $outRoot 'device_single_tap_raw.result.json'
$deviceScriptLocal = Join-Path $phaseRoot 'device_single_tap.node.js'
if (-not (Test-Path -LiteralPath $deviceScriptLocal)) { throw "Device script missing: $deviceScriptLocal" }

if ((Test-Path -LiteralPath $hostSummaryPath) -or (Test-Path -LiteralPath $localRawResult)) {
    throw 'Refusing to run: a Phase 2B.3.6 result already exists locally (possible prior tap). Do not re-run.'
}

$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/actions/device_input_test/phase_2b_3_6_retry1'
$deviceScriptPath = "$deviceRoot/device_single_tap.node.js"
$deviceResultPath = "$deviceRoot/device_single_tap_raw.result.json"
$deviceActionsPath = '/storage/emulated/0/botjs/mcp/MiniGameBot/platform/actions.js'
$deviceDevicePath = '/storage/emulated/0/botjs/mcp/MiniGameBot/platform/device.js'
$localActionsPath = 'D:\MiniGameBot\platform\actions.js'
$localDevicePath = 'D:\MiniGameBot\platform\device.js'
$expectedActionsSha = '7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d'
$expectedDeviceSha = '1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920'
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
    [IO.File]::WriteAllText($Path, (($Object | ConvertTo-Json -Depth 40) + "`n"), (New-Object System.Text.UTF8Encoding($false)))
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
        return @{ error = $_.Exception.Message; count = -1 }
    }
}
function Get-FocusLines([string[]]$Lines) {
    return @($Lines | Where-Object { $_ -match 'mCurrentFocus|mFocusedApp|mShowingDream|mDreamingLockscreen' } | Select-Object -First 20)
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
            $f -match 'mShowingDream=false' -and
            $r -match 'topResumedActivity=.*org\.minigamebot\.testui/\.SafetyTestActivity' -and
            $r -match 'ResumedActivity:.*org\.minigamebot\.testui/\.SafetyTestActivity')
}
function Test-TargetScreen([string[]]$WmSize, [string[]]$WmDensity, [string[]]$OrientationLines) {
    return ((($WmSize -join "`n").Trim() -match '720x1280') -and
            (($WmDensity -join "`n").Trim() -match '320') -and
            (($OrientationLines -join "`n") -match 'mCurrentRotation=ROTATION_0'))
}
function Get-DeviceFileSha([string]$RemotePath) {
    $raw = ((Invoke-Adb @('shell', "if [ -e '$RemotePath' ]; then sha256sum '$RemotePath'; else echo MISSING; fi")) -join "`n").Trim()
    if ($raw -match 'MISSING' -or $raw -eq '') { return 'MISSING' }
    return (($raw -split '\s+')[0]).ToLower()
}

$startedAt = (Get-Date).ToString('o')
$hostSummary = [ordered]@{
    phase = '2B.3.6-retry1'
    test = 'controlled_single_tap_host'
    baselineCommit = 'fd2e940b8fb4004abc51ba1a3b581b78248124b4'
    startedAt = $startedAt
    finishedAt = $null
    adbSerial = $Serial
    overallStatus = 'BLOCKED'
    stopReason = $null
    invokedDeviceScript = $false
    deviceScriptRunCount = 0
    preflight = [ordered]@{
        checks = [ordered]@{}
        failures = @()
        devicesRaw = @()
        foreground = $null
        screen = $null
        accessibility = $null
        mcpEnginesBefore = $null
        mcpScreenState = $null
        actionsModule = $null
        deviceModule = $null
    }
    deviceScript = [ordered]@{
        localPath = $deviceScriptLocal
        devicePath = $deviceScriptPath
        deviceResultPath = $deviceResultPath
        localSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $deviceScriptLocal).Hash.ToLower()
        deviceSha256 = $null
        pushed = $false
    }
    execution = [ordered]@{
        mcpEnginesBeforeRun = $null
        mcpRun = $null
        mcpRunError = $null
        mcpStatus = $null
        enginesAfterRun = $null
        naturalExit = $false
        hang = $true
        hostDurationMs = $null
        resultPulled = $false
        resultFile = $localRawResult
        resultSha256 = $null
        resultBytes = $null
        deviceResultStatus = $null
    }
    post = [ordered]@{}
    safety = [ordered]@{
        adbReadOnlyQueriesOnly = $true
        adbInputCommandsUsed = $false
        mcpInputCommandsUsed = $false
        screenCaptureCalled = $false
        screenStateOnlyCalled = $true
        mcpEnginesStopCalled = $false
        deviceScriptKilled = $false
        deviceScriptRetried = $false
        settingWritesUsed = $false
        appLaunchedOrSwitchedByHost = $false
        apkModified = $false
        productionCodeModifiedByHost = $false
        baselinePlatformModuleDeployedToDeviceOnly = $true
        tokenPersistedInEvidence = $false
    }
}
function Add-PreflightFailure([string]$Message) {
    $hostSummary.preflight.failures += $Message
}

# Guard: refuse if a previous device-side result exists (do not touch device beyond read-only test).
$existingDeviceResult = ((Invoke-Adb @('shell', "if [ -e '$deviceResultPath' ]; then echo EXISTS; else echo ABSENT; fi")) -join "`n").Trim()
$hostSummary.preflight.checks.deviceResultAbsentBeforeRun = ($existingDeviceResult -eq 'ABSENT')
if ($existingDeviceResult -ne 'ABSENT') { Add-PreflightFailure('device result already exists; refusing to run again' ) }

# ADB unique connection.
$devices = Invoke-Adb @('devices', '-l')
Save-Text (Join-Path $outRoot 'pre_adb_devices.txt') $devices
$hostSummary.preflight.devicesRaw = $devices
$deviceRows = @($devices | Where-Object { $_ -match '^\S+\s+' -and $_ -notmatch '^List of devices' })
$deviceLines = @($deviceRows | Where-Object { $_ -match '^\S+\s+device\b' })
$hostSummary.preflight.checks.adbUniqueConnected = ($deviceRows.Count -eq 1 -and $deviceLines.Count -eq 1 -and ($deviceLines[0] -match ('^' + [regex]::Escape($Serial) + '\s+device\b')))
if (-not $hostSummary.preflight.checks.adbUniqueConnected) { Add-PreflightFailure('ADB is not exactly one connected target device') }

# Package installed (read-only path query; no install/start).
$pmPath = Invoke-Adb @('shell', 'pm', 'path', 'org.minigamebot.testui')
Save-Text (Join-Path $outRoot 'pre_pm_path.txt') $pmPath
$hostSummary.preflight.checks.testAppInstalled = (($pmPath -join "`n") -match '^package:/.*org\.minigamebot\.testui.*base\.apk')
if (-not $hostSummary.preflight.checks.testAppInstalled) { Add-PreflightFailure('test UI package not installed') }

# Foreground/activity checks.
$preFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
$preResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
Save-Text (Join-Path $outRoot 'pre_window_focus.txt') $preFocus
Save-Text (Join-Path $outRoot 'pre_activity_resumed.txt') $preResumed
$preFgOk = Test-TargetForeground $preFocus $preResumed
$hostSummary.preflight.foreground = [ordered]@{
    foregroundIsTestActivity = $preFgOk
    focus = $preFocus
    resumed = $preResumed
}
$hostSummary.preflight.checks.foregroundIsTestActivity = $preFgOk
if (-not $preFgOk) { Add-PreflightFailure('test SafetyTestActivity is not the verified foreground/resumed Activity') }

# Screen, density, rotation.
$preWmSize = Invoke-Adb @('shell', 'wm', 'size')
$preWmDensity = Invoke-Adb @('shell', 'wm', 'density')
$preOrientation = Get-OrientationLines
Save-Text (Join-Path $outRoot 'pre_wm_size.txt') $preWmSize
Save-Text (Join-Path $outRoot 'pre_wm_density.txt') $preWmDensity
Save-Text (Join-Path $outRoot 'pre_window_rotation.txt') $preOrientation
$preScreenOk = Test-TargetScreen $preWmSize $preWmDensity $preOrientation
$hostSummary.preflight.screen = [ordered]@{
    screenIs720x1280_320_rotation0 = $preScreenOk
    wmSize = $preWmSize
    wmDensity = $preWmDensity
    orientation = $preOrientation
}
$hostSummary.preflight.checks.screenIs720x1280_320_rotation0 = $preScreenOk
if (-not $preScreenOk) { Add-PreflightFailure('screen is not 720x1280/320dpi/ROTATION_0') }

# Accessibility settings + bound services (read-only).
$preAcc = Get-AccLines
$preAccDump = @((Invoke-Adb @('shell', 'dumpsys', 'accessibility')) | Where-Object { $_ -match 'Bound services|Enabled services|Service\[label=' } | Select-Object -First 20)
Save-Text (Join-Path $outRoot 'pre_accessibility_settings.txt') $preAcc
Save-Text (Join-Path $outRoot 'pre_dumpsys_accessibility_relevant.txt') $preAccDump
$preAccRaw = ($preAcc -join "`n")
$preAccOk = ($preAccRaw -match 'accessibility_enabled=1' -and $preAccRaw -match 'org\.botjs\.app' -and (($preAccDump -join "`n") -match 'Service\[label=Bot\.js'))
$hostSummary.preflight.accessibility = [ordered]@{
    settingsAndBoundServiceOk = $preAccOk
    settings = $preAcc
    dumpsysRelevant = $preAccDump
}
$hostSummary.preflight.checks.accessibilitySystemAndBoundServiceOk = $preAccOk
if (-not $preAccOk) { Add-PreflightFailure('system accessibility settings/Bound Bot.js service check failed') }

# MCP engines list == 0 and MCP screen state (read-only).
$engBefore = Get-EnginesList
Save-Json (Join-Path $outRoot 'pre_mcp_engines_before.json') $engBefore
$engBeforeCount = if ($engBefore -and $engBefore.count -ne $null) { [int]$engBefore.count } else { -1 }
$hostSummary.preflight.mcpEnginesBefore = $engBefore
$hostSummary.preflight.checks.mcpEnginesBeforeZero = ($engBeforeCount -eq 0)
if ($engBeforeCount -ne 0) { Add-PreflightFailure("MCP engines count before run is not 0: $engBeforeCount") }

$screenState = $null
try {
    $sScreen = Mcp-Init -ClientName 'probe'
    $rScreen = Mcp-Tool -Session $sScreen -Name 'screen' -Arguments @{ op = 'state' } -TimeoutSec 20
    $screenState = Unwrap-McpResult $rScreen
} catch {
    $screenState = @{ error = $_.Exception.Message }
}
Save-Json (Join-Path $outRoot 'pre_mcp_screen_state.json') $screenState
$hostSummary.preflight.mcpScreenState = $screenState
$mcpScreenOk = ($screenState -and $screenState.screenOn -eq $true -and $screenState.width -eq 720 -and $screenState.height -eq 1280 -and $screenState.orientation -eq 'portrait' -and $screenState.rotation -eq 0 -and $screenState.densityDpi -eq 320)
$hostSummary.preflight.checks.mcpScreenStateOk = [bool]$mcpScreenOk
if (-not $mcpScreenOk) { Add-PreflightFailure('MCP screen op=state precondition failed') }

# Verify baseline platform modules; deploy actions.js ONLY if absent and hash-identical local baseline.
$localActionsSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $localActionsPath).Hash.ToLower()
$localDeviceSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $localDevicePath).Hash.ToLower()
$deviceActionsShaBefore = Get-DeviceFileSha $deviceActionsPath
$deviceDeviceShaBefore = Get-DeviceFileSha $deviceDevicePath
$actionsDeployed = $false
$deployActionsLines = @()
if ($localActionsSha -ne $expectedActionsSha) {
    Add-PreflightFailure('local platform/actions.js hash does not match baseline')
} elseif ($deviceActionsShaBefore -eq 'MISSING') {
    $deployActionsLines = Invoke-Adb @('push', $localActionsPath, $deviceActionsPath)
    $actionsDeployed = $true
    Save-Text (Join-Path $outRoot 'deploy_platform_actions.txt') $deployActionsLines
} elseif ($deviceActionsShaBefore -ne $expectedActionsSha) {
    Add-PreflightFailure("device platform/actions.js hash mismatch: $deviceActionsShaBefore")
}
$deviceActionsShaAfter = Get-DeviceFileSha $deviceActionsPath
$deviceDeviceShaAfter = Get-DeviceFileSha $deviceDevicePath
$hostSummary.preflight.actionsModule = [ordered]@{
    localPath = $localActionsPath
    devicePath = $deviceActionsPath
    expectedSha256 = $expectedActionsSha
    localSha256 = $localActionsSha
    deviceShaBefore = $deviceActionsShaBefore
    deviceShaAfter = $deviceActionsShaAfter
    deployedFromLocalBaselineOnly = $actionsDeployed
}
$hostSummary.preflight.deviceModule = [ordered]@{
    localPath = $localDevicePath
    devicePath = $deviceDevicePath
    expectedSha256 = $expectedDeviceSha
    localSha256 = $localDeviceSha
    deviceShaBefore = $deviceDeviceShaBefore
    deviceShaAfter = $deviceDeviceShaAfter
}
$platformOk = ($localActionsSha -eq $expectedActionsSha -and $deviceActionsShaAfter -eq $expectedActionsSha -and
               $localDeviceSha -eq $expectedDeviceSha -and $deviceDeviceShaAfter -eq $expectedDeviceSha)
$hostSummary.preflight.checks.platformModulesMatchBaseline = $platformOk
if (-not $platformOk) { Add-PreflightFailure('platform actions/device module baseline hash verification failed') }

# If any host preflight failed: BLOCKED, never push/run device script.
$hostPreflightPassed = ($hostSummary.preflight.failures.Count -eq 0)
$hostSummary.preflight.passed = $hostPreflightPassed
if (-not $hostPreflightPassed) {
    $hostSummary.stopReason = 'HOST_PREFLIGHT_FAILED'
    $hostSummary.finishedAt = (Get-Date).ToString('o')
    Save-Json $hostSummaryPath $hostSummary
    Write-Output ("[2B.3.6] host preflight BLOCKED: " + ($hostSummary.preflight.failures -join '; '))
    exit 2
}

# Push device script, verify device hash, then ensure engine count still 0 immediately before the single run.
$mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot)
$pushScriptOut = Invoke-Adb @('push', $deviceScriptLocal, $deviceScriptPath)
Save-Text (Join-Path $outRoot 'push_device_script.txt') @($mkdirOut + $pushScriptOut)
$deviceScriptSha = Get-DeviceFileSha $deviceScriptPath
$hostSummary.deviceScript.deviceSha256 = $deviceScriptSha
$hostSummary.deviceScript.pushed = ($deviceScriptSha -eq $hostSummary.deviceScript.localSha256)
if (-not $hostSummary.deviceScript.pushed) {
    $hostSummary.stopReason = 'DEVICE_SCRIPT_PUSH_OR_HASH_FAILED'
    $hostSummary.finishedAt = (Get-Date).ToString('o')
    Save-Json $hostSummaryPath $hostSummary
    Write-Output '[2B.3.6] device script push/hash failed; script not executed'
    exit 2
}

$engBeforeRun = Get-EnginesList
Save-Json (Join-Path $outRoot 'pre_run_mcp_engines.json') $engBeforeRun
$engBeforeRunCount = if ($engBeforeRun -and $engBeforeRun.count -ne $null) { [int]$engBeforeRun.count } else { -1 }
$hostSummary.execution.mcpEnginesBeforeRun = $engBeforeRun
$hostSummary.preflight.checks.mcpEnginesBeforeRunZero = ($engBeforeRunCount -eq 0)
if ($engBeforeRunCount -ne 0) {
    $hostSummary.stopReason = "MCP engines count before run is not 0: $engBeforeRunCount"
    $hostSummary.finishedAt = (Get-Date).ToString('o')
    Save-Json $hostSummaryPath $hostSummary
    Write-Output '[2B.3.6] engine not idle; device script not executed'
    exit 2
}

# Re-check foreground/screen immediately before the one-shot run.
$preRunFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
$preRunResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
$preRunWmSize = Invoke-Adb @('shell', 'wm', 'size')
$preRunWmDensity = Invoke-Adb @('shell', 'wm', 'density')
$preRunOrientation = Get-OrientationLines
$preRunFgOk = Test-TargetForeground $preRunFocus $preRunResumed
$preRunScreenOk = Test-TargetScreen $preRunWmSize $preRunWmDensity $preRunOrientation
Save-Text (Join-Path $outRoot 'pre_run_window_focus.txt') $preRunFocus
Save-Text (Join-Path $outRoot 'pre_run_activity_resumed.txt') $preRunResumed
Save-Text (Join-Path $outRoot 'pre_run_wm_size.txt') $preRunWmSize
Save-Text (Join-Path $outRoot 'pre_run_wm_density.txt') $preRunWmDensity
Save-Text (Join-Path $outRoot 'pre_run_window_rotation.txt') $preRunOrientation
$hostSummary.preflight.checks.preRunForegroundStillOk = $preRunFgOk
$hostSummary.preflight.checks.preRunScreenStillOk = $preRunScreenOk
if (-not $preRunFgOk -or -not $preRunScreenOk) {
    $hostSummary.stopReason = 'PRE_RUN_GUARD_CHANGED_BEFORE_EXECUTION'
    $hostSummary.finishedAt = (Get-Date).ToString('o')
    Save-Json $hostSummaryPath $hostSummary
    Write-Output '[2B.3.6] pre-run guard changed; device script not executed'
    exit 2
}

# EXACTLY ONE device script run; no retry on any outcome.
$hostSummary.invokedDeviceScript = $true
$hostSummary.deviceScriptRunCount = 1
$runStartMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$mcpRun = $null
$mcpRunError = $null
try {
    $sRun = Mcp-Init -ClientName 'probe'
    $rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{
        op = 'run_file';
        path = $deviceScriptPath;
        timeoutMs = $DeviceScriptTimeoutMs
    } -TimeoutSec ([int]($DeviceScriptTimeoutMs / 1000) + 30)
    $mcpRun = Unwrap-McpResult $rRun
} catch {
    $mcpRunError = $_.Exception.Message
    $mcpRun = [ordered]@{ error = $mcpRunError }
}
$runEndMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$hostSummary.execution.hostDurationMs = ($runEndMs - $runStartMs)
$hostSummary.execution.mcpRunError = $mcpRunError
$hostSummary.execution.mcpRun = $mcpRun
Save-Json (Join-Path $outRoot 'mcp_run.json') $mcpRun
$mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
$hostSummary.execution.mcpStatus = $mcpStatus

# Wait for natural engine exit (read-only engines.list polling); never stop/kill a hung engine.
$naturalExit = $false
$engAfterRun = $null
$countAfterRun = -1
for ($p = 0; $p -lt 40; $p++) {
    Start-Sleep -Milliseconds 300
    $engAfterRun = Get-EnginesList
    $countAfterRun = if ($engAfterRun -and $engAfterRun.count -ne $null) { [int]$engAfterRun.count } else { -1 }
    if ($mcpStatus -eq 'finished' -and $countAfterRun -eq 0) { $naturalExit = $true; break }
}
$hostSummary.execution.enginesAfterRun = $engAfterRun
$hostSummary.execution.naturalExit = $naturalExit
$hostSummary.execution.hang = (-not $naturalExit)
Save-Json (Join-Path $outRoot 'mcp_engines_after_run.json') $engAfterRun

# Pull raw result (read-only).
if (Test-Path -LiteralPath $localRawResult) { Remove-Item -LiteralPath $localRawResult -Force }
$pullOut = Invoke-Adb @('pull', $deviceResultPath, $localRawResult)
Save-Text (Join-Path $outRoot 'pull_device_result.txt') $pullOut
$pullOk = Test-Path -LiteralPath $localRawResult
$hostSummary.execution.resultPulled = $pullOk
if ($pullOk) {
    $hostSummary.execution.resultSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $localRawResult).Hash.ToLower()
    $hostSummary.execution.resultBytes = (Get-Item -LiteralPath $localRawResult).Length
    try {
        $parsedRaw = Get-Content -Raw -LiteralPath $localRawResult | ConvertFrom-Json
        $hostSummary.execution.deviceResultStatus = if ($parsedRaw.overallStatus) { [string]$parsedRaw.overallStatus } else { 'unknown' }
    } catch {
        $hostSummary.execution.deviceResultStatus = 'invalid_json: ' + $_.Exception.Message
    }
}

# Post-run read-only host guards.
$postFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
$postResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
$postAcc = Get-AccLines
$postWmSize = Invoke-Adb @('shell', 'wm', 'size')
$postWmDensity = Invoke-Adb @('shell', 'wm', 'density')
$postOrientation = Get-OrientationLines
$postAccDump = @((Invoke-Adb @('shell', 'dumpsys', 'accessibility')) | Where-Object { $_ -match 'Bound services|Enabled services|Service\[label=' } | Select-Object -First 20)
Save-Text (Join-Path $outRoot 'post_window_focus.txt') $postFocus
Save-Text (Join-Path $outRoot 'post_activity_resumed.txt') $postResumed
Save-Text (Join-Path $outRoot 'post_accessibility_settings.txt') $postAcc
Save-Text (Join-Path $outRoot 'post_dumpsys_accessibility_relevant.txt') $postAccDump
Save-Text (Join-Path $outRoot 'post_wm_size.txt') $postWmSize
Save-Text (Join-Path $outRoot 'post_wm_density.txt') $postWmDensity
Save-Text (Join-Path $outRoot 'post_window_rotation.txt') $postOrientation
$postFgOk = Test-TargetForeground $postFocus $postResumed
$postScreenOk = Test-TargetScreen $postWmSize $postWmDensity $postOrientation
$postAccSame = (($postAcc -join "`n") -eq $preAccRaw)
$postOrientationSame = ((($postOrientation -join "`n") -match 'mCurrentRotation=ROTATION_0') -and (($postOrientation -join "`n") -eq (($preOrientation -join "`n"))))
$hostSummary.post = [ordered]@{
    foregroundIsTestActivity = $postFgOk
    screenIs720x1280_320_rotation0 = $postScreenOk
    accessibilitySettingsUnchanged = $postAccSame
    orientationUnchanged = $postOrientationSame
    focus = $postFocus
    resumed = $postResumed
    accessibilitySettings = $postAcc
    wmSize = $postWmSize
    wmDensity = $postWmDensity
    orientation = $postOrientation
}
$hostSummary.checks = [ordered]@{
    hostPreflightPassed = ($hostSummary.preflight.failures.Count -eq 0)
    deviceScriptPushedAndHashMatched = $hostSummary.deviceScript.pushed
    engineCountBeforeRunZero = ($engBeforeRunCount -eq 0)
    invokedExactlyOnce = ($hostSummary.invokedDeviceScript -eq $true -and $hostSummary.deviceScriptRunCount -eq 1)
    mcpStatusFinished = ($mcpStatus -eq 'finished')
    naturalExit = $naturalExit
    resultPulled = $pullOk
    deviceResultStatus = $hostSummary.execution.deviceResultStatus
    postForegroundOk = $postFgOk
    postScreenOk = $postScreenOk
    postAccessibilitySettingsUnchanged = $postAccSame
    postOrientationUnchanged = $postOrientationSame
}

if ($pullOk -and $hostSummary.execution.deviceResultStatus -eq 'PASS' -and $mcpStatus -eq 'finished' -and $naturalExit -and $postFgOk -and $postScreenOk -and $postAccSame -and $postOrientationSame) {
    $hostSummary.overallStatus = 'PASS'
} elseif ($pullOk -and $hostSummary.execution.deviceResultStatus -eq 'BLOCKED' -and $mcpStatus -eq 'finished' -and $naturalExit) {
    $hostSummary.overallStatus = 'BLOCKED'
} else {
    $hostSummary.overallStatus = 'FAIL'
    if (-not $naturalExit) { $hostSummary.stopReason = 'ENGINE_DID_NOT_EXIT_NATURALLY_NO_STOP_NO_RETRY' }
    elseif (-not $pullOk) { $hostSummary.stopReason = 'DEVICE_RESULT_NOT_PULLED_NO_RETRY' }
    elseif ($mcpStatus -ne 'finished') { $hostSummary.stopReason = "MCP_RUN_STATUS_$mcpStatus" }
}
$hostSummary.finishedAt = (Get-Date).ToString('o')
Save-Json $hostSummaryPath $hostSummary
Write-Output ("[2B.3.6] host status=$($hostSummary.overallStatus) device=$($hostSummary.execution.deviceResultStatus) mcp=$mcpStatus naturalExit=$naturalExit pulled=$pullOk stop=$($hostSummary.stopReason)")
if ($hostSummary.overallStatus -ne 'PASS') { exit 3 }