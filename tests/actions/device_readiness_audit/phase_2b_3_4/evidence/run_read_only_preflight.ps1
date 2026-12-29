param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = '127.0.0.1:7555',
    [int]$DeviceScriptTimeoutMs = 15000
)

# Phase 2B.3.4 — host-side readonly collection + one execution of the readonly Node preflight script.
#
# Boundary:
# - Read-only ADB queries only (settings get / dumpsys / ps / wm size / wm density / getprop).
# - Push only our readonly test script to the MiniGameBot test directory; mkdir/push/pull test files.
# - Execute exactly one readonly Node script via MCP engines.run_file; no retry, no stop/kill if hung.
# - MCP screen op=state only (read-only screen state); NEVER calls screen op=capture.
# - No input commands, no setting writes, no app launch/switch, no rotation, no APK changes.
# - No tokens are written to evidence; mcp.ps1 is only dot-sourced.

$ErrorActionPreference = 'Stop'
$auditRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$phaseRoot = Split-Path -Parent $auditRoot
$evidence = Join-Path $auditRoot $RunName
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$helper = 'D:\botjs\verify\mcp.ps1'
. $helper

function Invoke-Adb([string[]]$Arguments) {
    $out = & $Adb -s $Serial @Arguments 2>&1
    return @($out | ForEach-Object { "$_" })
}

function Save-TextFile([string]$Name, [string[]]$Lines) {
    $p = Join-Path $evidence $Name
    [IO.File]::WriteAllText($p, (($Lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
}

function Save-JsonFile([string]$Name, $Object) {
    $p = Join-Path $evidence $Name
    $Object | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 -Path $p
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

function Get-SelectedLines([string[]]$Lines, [string]$Pattern, [int]$Max = 120) {
    return @($Lines | Where-Object { $_ -match $Pattern } | Select-Object -First $Max)
}

$startedAt = (Get-Date).ToString('o')
$deviceScriptLocal = Join-Path $auditRoot 'device_readonly_preflight.node.js'
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/actions/device_readiness_audit/phase_2b_3_4/evidence'
$deviceResultPath = "$deviceRoot/device_preflight_raw.result.json"

# 1) ADB identity / properties / screen / refresh / package / process
Save-TextFile 'adb_devices.txt' (Invoke-Adb @('devices', '-l'))
Save-TextFile 'device_properties.txt' @(
    ('ro.build.version.release=' + ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')) -join "`n").Trim()),
    ('ro.build.version.sdk=' + ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk')) -join "`n").Trim()),
    ('ro.product.brand=' + ((Invoke-Adb @('shell', 'getprop', 'ro.product.brand')) -join "`n").Trim()),
    ('ro.product.model=' + ((Invoke-Adb @('shell', 'getprop', 'ro.product.model')) -join "`n").Trim()),
    ('ro.product.name=' + ((Invoke-Adb @('shell', 'getprop', 'ro.product.name')) -join "`n").Trim()),
    ('ro.product.device=' + ((Invoke-Adb @('shell', 'getprop', 'ro.product.device')) -join "`n").Trim())
)
Save-TextFile 'wm_size.txt' (Invoke-Adb @('shell', 'wm', 'size'))
Save-TextFile 'wm_density.txt' (Invoke-Adb @('shell', 'wm', 'density'))
$pkgAll = Invoke-Adb @('shell', 'dumpsys', 'package', 'org.botjs.app')
Save-TextFile 'dumpsys_package_botjs_relevant.txt' (Get-SelectedLines $pkgAll 'versionName=|versionCode=|lastUpdateTime=|firstInstallTime=|codePath=|resourcePath=' 20)
$psBefore = Invoke-Adb @('shell', 'ps', '-A')
Save-TextFile 'ps_before.txt' (Get-SelectedLines $psBefore 'org\.botjs\.app|org\.autojs' 30)

$displayAll = Invoke-Adb @('shell', 'dumpsys', 'display')
Save-TextFile 'dumpsys_display_relevant.txt' (Get-SelectedLines $displayAll 'DisplayDeviceInfo|mDisplayModeSpecs|DisplayMode\{|mActiveSfDisplayMode|mBaseDisplayInfo|mOverrideDisplayInfo|mDisplayId=0|mScreenState|mDesiredDisplayModeSpecs|mRefreshRate|mDefaultRefreshRate|PRIORITY_USER_SETTING_MIN_REFRESH_RATE|PRIORITY_DISPLAY_REQUEST|PRIORITY_DEFAULT_REFRESH_RATE|supportedModes|fps=' 80)

$windowBefore = Invoke-Adb @('shell', 'dumpsys', 'window')
Save-TextFile 'dumpsys_window_focus_before.txt' (Get-SelectedLines $windowBefore 'mCurrentFocus|mFocusedApp|mDreamingLockscreen|mShowingDream|mTopFullscreenOpaqueWindowState' 20)
$activityBefore = Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities')
Save-TextFile 'dumpsys_activity_resumed_before.txt' (Get-SelectedLines $activityBefore 'mResumedActivity|topResumedActivity|ResumedActivity:|mFocusedActivity' 20)

# 2) System accessibility state before
$enabledBefore = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()
$servicesBefore = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim()
Save-TextFile 'secure_accessibility_settings_before.txt' @(
    ('accessibility_enabled=' + $enabledBefore),
    ('enabled_accessibility_services=' + $servicesBefore)
)
$dumpsysAccBefore = Invoke-Adb @('shell', 'dumpsys', 'accessibility')
Save-TextFile 'dumpsys_accessibility_before.txt' $dumpsysAccBefore

# 3) MCP read-only observation metadata and screen op=state (NOT capture)
try {
    $sMeta = Mcp-Init -ClientName 'probe'
    $toolsResp = Mcp-Tools -Session $sMeta
    $tools = $toolsResp.result.tools
    if (-not $tools) { $tools = $toolsResp.tools }
    $selectedTools = @($tools | Where-Object { $_.name -in @('screen', 'accessibility', 'layout_inspector', 'device', 'app') } | ForEach-Object {
        [ordered]@{
            name = $_.name
            description = $_.description
            inputSchema = $_.inputSchema
        }
    })
    Save-JsonFile 'mcp_observation_tool_schemas.json' $selectedTools
} catch {
    Save-JsonFile 'mcp_observation_tool_schemas.json' @{ error = $_.Exception.Message }
}

try {
    $sScreen = Mcp-Init -ClientName 'probe'
    $rScreen = Mcp-Tool -Session $sScreen -Name 'screen' -Arguments @{ op = 'state' } -TimeoutSec 20
    Save-JsonFile 'mcp_screen_state.json' $rScreen
} catch {
    Save-JsonFile 'mcp_screen_state.json' @{ error = $_.Exception.Message }
}

try {
    $sDocs = Mcp-Init -ClientName 'probe'
    $rDocs = Mcp-Tool -Session $sDocs -Name 'mcp_docs' -Arguments @{ op = 'tool'; tool = 'screen' } -TimeoutSec 20
    Save-JsonFile 'mcp_docs_screen.json' $rDocs
} catch {
    Save-JsonFile 'mcp_docs_screen.json' @{ error = $_.Exception.Message }
}

# 4) MCP engines list before / push script / run exactly once
$enginesBefore = Get-EnginesList
Save-JsonFile 'mcp_engines_before.json' $enginesBefore
$enginesBeforeCount = if ($enginesBefore -and $enginesBefore.count -ne $null) { [int]$enginesBefore.count } else { -1 }

$mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot)
$pushOut = Invoke-Adb @('push', $deviceScriptLocal, "$deviceRoot/device_readonly_preflight.node.js")
Save-TextFile 'push_device_script.txt' @($mkdirOut + $pushOut)

$runStartedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$mcpRun = $null
$mcpRunError = $null
try {
    $sRun = Mcp-Init -ClientName 'probe'
    $rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{
        op = 'run_file';
        path = "$deviceRoot/device_readonly_preflight.node.js";
        timeoutMs = $DeviceScriptTimeoutMs
    } -TimeoutSec ([int]($DeviceScriptTimeoutMs / 1000) + 25)
    $mcpRun = Unwrap-McpResult $rRun
} catch {
    $mcpRunError = $_.Exception.Message
    $mcpRun = [ordered]@{ error = $mcpRunError }
}
$runFinishedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Save-JsonFile 'mcp_run_device_preflight.json' $mcpRun

$mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
$naturalExit = $false
$enginesAfter = $null
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    $enginesAfter = Get-EnginesList
    $countAfter = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
    if ($mcpStatus -eq 'finished' -and $countAfter -eq $enginesBeforeCount) { $naturalExit = $true; break }
}
Save-JsonFile 'mcp_engines_after.json' $enginesAfter
$hang = -not $naturalExit

# 5) Pull device result once (no rerun)
$localRaw = Join-Path $evidence 'device_preflight_raw.result.json'
if (Test-Path -LiteralPath $localRaw) { Remove-Item -LiteralPath $localRaw -Force }
$pullOut = & $Adb -s $Serial pull "$deviceResultPath" "$localRaw" 2>&1
Save-TextFile 'pull_device_result.txt' @($pullOut | ForEach-Object { "$_" })

# 6) After-state snapshots (read-only)
$enabledAfter = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()
$servicesAfter = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim()
Save-TextFile 'secure_accessibility_settings_after.txt' @(
    ('accessibility_enabled=' + $enabledAfter),
    ('enabled_accessibility_services=' + $servicesAfter)
)
$dumpsysAccAfter = Invoke-Adb @('shell', 'dumpsys', 'accessibility')
Save-TextFile 'dumpsys_accessibility_after.txt' $dumpsysAccAfter
$windowAfter = Invoke-Adb @('shell', 'dumpsys', 'window')
Save-TextFile 'dumpsys_window_focus_after.txt' (Get-SelectedLines $windowAfter 'mCurrentFocus|mFocusedApp|mDreamingLockscreen|mShowingDream|mTopFullscreenOpaqueWindowState' 20)
$activityAfter = Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities')
Save-TextFile 'dumpsys_activity_resumed_after.txt' (Get-SelectedLines $activityAfter 'mResumedActivity|topResumedActivity|ResumedActivity:|mFocusedActivity' 20)
$psAfter = Invoke-Adb @('shell', 'ps', '-A')
Save-TextFile 'ps_after.txt' (Get-SelectedLines $psAfter 'org\.botjs\.app|org\.autojs' 30)

$summary = [ordered]@{
    phase = '2B.3.4'
    runName = $RunName
    startedAt = $startedAt
    finishedAt = (Get-Date).ToString('o')
    adbSerial = $Serial
    deviceScriptPath = "$deviceRoot/device_readonly_preflight.node.js"
    deviceResultPath = $deviceResultPath
    mcpStatus = $mcpStatus
    mcpRunError = $mcpRunError
    mcpRunDurationHostMs = ($runFinishedMs - $runStartedMs)
    enginesBeforeCount = $enginesBeforeCount
    enginesAfterCount = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
    naturalExit = $naturalExit
    hang = $hang
    deviceResultPulled = (Test-Path -LiteralPath $localRaw)
    beforeAfter = [ordered]@{
        accessibilityEnabledSame = ($enabledBefore -eq $enabledAfter)
        enabledServicesSame = ($servicesBefore -eq $servicesAfter)
        windowFocusBefore = (Get-SelectedLines $windowBefore 'mCurrentFocus|mFocusedApp' 4)
        windowFocusAfter = (Get-SelectedLines $windowAfter 'mCurrentFocus|mFocusedApp' 4)
        resumedActivityBefore = (Get-SelectedLines $activityBefore 'topResumedActivity|ResumedActivity:' 4)
        resumedActivityAfter = (Get-SelectedLines $activityAfter 'topResumedActivity|ResumedActivity:' 4)
    }
    safety = [ordered]@{
        adbReadOnlyQueriesOnly = $true
        inputCommandsUsed = $false
        settingWritesUsed = $false
        screenCaptureCalled = $false
        screenStateOnlyCalled = $true
        mcpEnginesStopCalled = $false
        apkModified = $false
        appLaunchedOrSwitchedByHost = $false
    }
}
Save-JsonFile 'host_summary.json' $summary
Write-Output ("[2B.3.4] mcpStatus=$mcpStatus naturalExit=$naturalExit hang=$hang engineCounts=$enginesBeforeCount->" + $summary.enginesAfterCount + " rawPulled=" + $summary.deviceResultPulled)
