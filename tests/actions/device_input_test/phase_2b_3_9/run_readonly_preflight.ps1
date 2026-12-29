param(
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = '127.0.0.1:7555',
    [int]$ProbeTimeoutMs = 30000
)

# Phase 2B.3.9 — host-side READ-ONLY preflight and read-only device probe orchestration.
#
# This script NEVER creates a RootAutomator2 session and NEVER performs any touch/click/press input.
# It records host read-only gates, pushes and runs the read-only device probe ONCE via MCP,
# pulls the probe result, and records post-run read-only state. If the SafetyTestActivity is not
# foreground (expected current state), it records BLOCKED and does not attempt any input.

$ErrorActionPreference = 'Stop'
$phaseRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $phaseRoot '..\..\..\..')).Path
$outRoot = Join-Path $phaseRoot 'evidence\preflight'
New-Item -ItemType Directory -Force -Path $outRoot | Out-Null
$hostSummaryPath = Join-Path $outRoot 'host_preflight_summary.json'
$localProbeResult = Join-Path $outRoot 'device_readonly_probe_raw.result.json'
$localProbeScript = Join-Path $phaseRoot 'device_readonly_probe.node.js'
if (-not (Test-Path -LiteralPath $localProbeScript)) { throw "Probe script missing: $localProbeScript" }
if ((Test-Path -LiteralPath $hostSummaryPath) -or (Test-Path -LiteralPath $localProbeResult)) {
    throw 'Refusing to run: phase 2B.3.9 read-only preflight evidence already exists locally. Do not re-run.'
}

$baselineCommit = '267dbf775967beda97c361c49e497deb64d4b6ed'
$expectedApkSha = '07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175'
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/actions/device_input_test/phase_2b_3_9'
$deviceProbeScriptPath = "$deviceRoot/device_readonly_probe.node.js"
$deviceProbeResultPath = "$deviceRoot/device_readonly_probe_raw.result.json"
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
function Get-OrientationLines {
    return @((Invoke-Adb @('shell', 'dumpsys', 'window', 'displays')) | Where-Object { $_ -match 'mRotation=|mCurrentRotation=' } | Select-Object -First 6)
}
function Get-ProcessLines {
    return @((Invoke-Adb @('shell', "ps -A | grep -E 'org.botjs|app_process|root_automator|RootAutomator|com.stardust|u0_a.*su| root '")) + (Invoke-Adb @('shell', "ps -A | grep -E 'org.minigamebot.testui'")))
}
function Get-DeviceFileSha([string]$RemotePath) {
    $raw = ((Invoke-Adb @('shell', "if [ -e '$RemotePath' ]; then sha256sum '$RemotePath'; else echo MISSING; fi")) -join "`n").Trim()
    if ($raw -match 'MISSING' -or $raw -eq '') { return 'MISSING' }
    return (($raw -split '\s+')[0]).ToLower()
}
function Test-TargetForeground([string[]]$FocusLines, [string[]]$ResumedLines) {
    $f = ($FocusLines -join "`n"); $r = ($ResumedLines -join "`n")
    return ($f -match 'mCurrentFocus=.*org\.minigamebot\.testui/org\.minigamebot\.testui\.SafetyTestActivity' -and
            $f -match 'mFocusedApp=.*org\.minigamebot\.testui/\.SafetyTestActivity' -and
            $f -match 'mShowingDream=false' -and
            $r -match 'topResumedActivity=.*org\.minigamebot\.testui/\.SafetyTestActivity' -and
            $r -match 'ResumedActivity:.*org\.minigamebot\.testui/\.SafetyTestActivity')
}
function Test-TargetScreen([string[]]$WmSize, [string[]]$WmDensity, [string[]]$OrientationLines) {
    return ((($WmSize -join "`n").Trim() -match '720x1280') -and (($WmDensity -join "`n").Trim() -match '320') -and (($OrientationLines -join "`n") -match 'mCurrentRotation=ROTATION_0'))
}

$hostSummary = [ordered]@{
    phase = '2B.3.9'
    test = 'root_automator2_minimal_validation_host_readonly_preflight'
    baselineCommit = $baselineCommit
    startedAt = (Get-Date).ToString('o')
    finishedAt = $null
    overallStatus = 'BLOCKED'
    stopReason = $null
    git = [ordered]@{}
    checks = [ordered]@{}
    failures = @()
    preflight = [ordered]@{}
    probeRun = [ordered]@{}
    post = [ordered]@{}
    safety = [ordered]@{
        hostReadOnlyAdbQueriesOnly = $true
        adbInputCommandsUsed = $false
        adbPushOnlyProbeScriptAndMkdir = $true
        mcpRunFileInvokedOnceForReadOnlyProbe = $true
        rootAutomatorSessionCreated = $false
        pressInvoked = $false
        accessibilityInputInvoked = $false
        actionsInputInvoked = $false
        shellInputCommandInvoked = $false
        screenshotOrMediaProjectionUsed = $false
        appLaunchedSwitchedOrRecreated = $false
        settingsModifiedOrApkChanged = $false
        engineStopKillOrForceStopUsed = $false
        productionCodeModifiedByHost = $false
    }
}
function Add-Failure([string]$m) { $hostSummary.failures += $m }

try {
    # 1. Git baseline / production immutability (read-only).
    $head = (& git -C $repoRoot rev-parse HEAD).Trim()
    $statusShort = @(& git -C $repoRoot status --short)
    $prodDiff = @(& git -C $repoRoot diff --name-only $baselineCommit -- platform main.node.js config)
    $hostSummary.git = [ordered]@{ head = $head; baselineMatch = ($head -eq $baselineCommit); statusShort = $statusShort; productionDiffVsBaseline = $prodDiff }
    $hostSummary.checks.gitBaselineHeadMatch = ($head -eq $baselineCommit)
    $hostSummary.checks.productionPathsUnchangedVsBaseline = ($prodDiff.Count -eq 0)
    if ($head -ne $baselineCommit) { Add-Failure('git HEAD does not match baseline commit') }
    if ($prodDiff.Count -ne 0) { Add-Failure('production paths differ from baseline') }

    # 2. ADB unique connection.
    $devices = Invoke-Adb @('devices', '-l')
    Save-Text (Join-Path $outRoot 'pre_adb_devices.txt') $devices
    $deviceRows = @($devices | Where-Object { $_ -match '^\S+\s+' -and $_ -notmatch '^List of devices' })
    $deviceLines = @($deviceRows | Where-Object { $_ -match '^\S+\s+device\b' })
    $adbUniqueOk = ($deviceRows.Count -eq 1 -and $deviceLines.Count -eq 1 -and ($deviceLines[0] -match ('^' + [regex]::Escape($Serial) + '\s+device\b')))
    $hostSummary.checks.adbUniqueConnected = $adbUniqueOk
    if (-not $adbUniqueOk) { Add-Failure('ADB is not exactly one connected target device') }

    # 3. Device OS / architecture.
    $androidRelease = ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')) -join "`n").Trim()
    $sdk = ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk')) -join "`n").Trim()
    $model = ((Invoke-Adb @('shell', 'getprop', 'ro.product.model')) -join "`n").Trim()
    $abi = ((Invoke-Adb @('shell', 'getprop', 'ro.product.cpu.abi')) -join "`n").Trim()
    $hostSummary.preflight.deviceOs = [ordered]@{ androidRelease = $androidRelease; sdk = $sdk; model = $model; abi = $abi }
    $hostSummary.checks.android12Sdk32 = ($androidRelease -eq '12' -and $sdk -eq '32')
    if (-not $hostSummary.checks.android12Sdk32) { Add-Failure("device OS is not Android 12/SDK 32: release=$androidRelease sdk=$sdk") }

    # 4. Bot.js APK identity and SHA-256.
    $pmPathOut = Invoke-Adb @('shell', 'pm', 'path', 'org.botjs.app')
    Save-Text (Join-Path $outRoot 'pre_botjs_pm_path.txt') $pmPathOut
    $apkPath = (($pmPathOut | Select-Object -First 1).Trim() -replace '^package:', '')
    $pkgDump = @((Invoke-Adb @('shell', 'dumpsys', 'package', 'org.botjs.app')) | Where-Object { $_ -match 'versionName=|versionCode=' } | Select-Object -First 6)
    Save-Text (Join-Path $outRoot 'pre_botjs_package_dump.txt') $pkgDump
    $versionName = if (($pkgDump -join "`n") -match 'versionName=([^\s]+)') { $Matches[1] } else { $null }
    $versionCode = if (($pkgDump -join "`n") -match 'versionCode=(\d+)') { $Matches[1] } else { $null }
    $apkShaOut = if ($apkPath) { Invoke-Adb @('shell', "sha256sum '$apkPath'") } else { @('NO_APK_PATH') }
    Save-Text (Join-Path $outRoot 'pre_botjs_apk_sha256.txt') $apkShaOut
    $apkSha = if (($apkShaOut -join "`n") -match '([0-9a-fA-F]{64})') { $Matches[1].ToLower() } else { $null }
    $hostSummary.preflight.botjs = [ordered]@{ packageName = 'org.botjs.app'; apkPath = $apkPath; versionName = $versionName; versionCode = $versionCode; expectedApkSha256 = $expectedApkSha; actualApkSha256 = $apkSha }
    $hostSummary.checks.botjsVersion10004 = ($versionName -eq '1.0.4' -and $versionCode -eq '10004')
    $hostSummary.checks.botjsApkShaMatch = ($apkSha -eq $expectedApkSha)
    if (-not $hostSummary.checks.botjsVersion10004) { Add-Failure("Bot.js version mismatch: $versionName/$versionCode") }
    if (-not $hostSummary.checks.botjsApkShaMatch) { Add-Failure("Bot.js APK SHA-256 mismatch: $apkSha") }

    # 5. Test UI package presence only (DO NOT launch/recreate).
    $testPmPath = Invoke-Adb @('shell', 'pm', 'path', 'org.minigamebot.testui')
    Save-Text (Join-Path $outRoot 'pre_testui_pm_path.txt') $testPmPath
    $hostSummary.checks.testUiInstalled = (($testPmPath -join "`n") -match 'package:/.*org\.minigamebot\.testui.*base\.apk')
    if (-not $hostSummary.checks.testUiInstalled) { Add-Failure('test UI package not installed') }

    # 6. Foreground / resumed Activity (authoritative host read-only).
    $focus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
    $resumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
    Save-Text (Join-Path $outRoot 'pre_window_focus.txt') $focus
    Save-Text (Join-Path $outRoot 'pre_activity_resumed.txt') $resumed
    $fgOk = Test-TargetForeground $focus $resumed
    $hostSummary.preflight.foreground = [ordered]@{ isSafetyTestActivityForeground = $fgOk; focus = $focus; resumed = $resumed }
    $hostSummary.checks.safetyTestActivityForeground = $fgOk
    if (-not $fgOk) { Add-Failure('org.minigamebot.testui/.SafetyTestActivity is not the foreground/resumed Activity (per task must BLOCKED, no Activity reset/launch)') }

    # 7. Screen / density / rotation / power.
    $wmSize = Invoke-Adb @('shell', 'wm', 'size')
    $wmDensity = Invoke-Adb @('shell', 'wm', 'density')
    $orientation = Get-OrientationLines
    Save-Text (Join-Path $outRoot 'pre_wm_size.txt') $wmSize
    Save-Text (Join-Path $outRoot 'pre_wm_density.txt') $wmDensity
    Save-Text (Join-Path $outRoot 'pre_window_rotation.txt') $orientation
    $screenOk = Test-TargetScreen $wmSize $wmDensity $orientation
    $powerLines = @((Invoke-Adb @('shell', 'dumpsys', 'power')) | Where-Object { $_ -match 'mWakefulness=' } | Select-Object -First 3)
    Save-Text (Join-Path $outRoot 'pre_power.txt') $powerLines
    $hostSummary.preflight.screen = [ordered]@{ screenOk720x1280_320_rotation0 = $screenOk; wmSize = $wmSize; wmDensity = $wmDensity; orientation = $orientation; powerLines = $powerLines }
    $hostSummary.checks.screen720x1280Portrait320Rotation0 = $screenOk
    if (-not $screenOk) { Add-Failure('screen is not 720x1280/320dpi/ROTATION_0') }

    # 8. Read-only accessibility settings and process snapshot.
    $accSettings = @(
        ('accessibility_enabled=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()),
        ('enabled_accessibility_services=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim())
    )
    $accDump = @((Invoke-Adb @('shell', 'dumpsys', 'accessibility')) | Where-Object { $_ -match 'Bound services|Enabled services|Service\[label=' } | Select-Object -First 20)
    Save-Text (Join-Path $outRoot 'pre_accessibility_settings.txt') $accSettings
    Save-Text (Join-Path $outRoot 'pre_dumpsys_accessibility_relevant.txt') $accDump
    $accRaw = ($accSettings -join "`n")
    $accOk = ($accRaw -match 'accessibility_enabled=1' -and $accRaw -match 'org\.botjs\.app' -and (($accDump -join "`n") -match 'Service\[label=Bot\.js'))
    $hostSummary.checks.accessibilityEnabledAndBotjsBound = $accOk
    if (-not $accOk) { Add-Failure('accessibility not enabled or Bot.js service not bound') }
    $preProcs = Get-ProcessLines
    Save-Text (Join-Path $outRoot 'pre_processes.txt') $preProcs
    $preProcText = ($preProcs -join "`n")
    $hostSummary.preflight.processes = [ordered]@{ relevantLines = $preProcs; hasRootAutomatorOrAppProcess = ($preProcText -match 'app_process|root_automator|RootAutomator|com\.stardust'); hasBotjsProcess = ($preProcText -match 'org\.botjs\.app') }
    $hostSummary.checks.noResidualRootAutomatorAppProcess = (-not ($preProcText -match 'app_process|root_automator|RootAutomator|com\.stardust'))
    if (-not $hostSummary.checks.noResidualRootAutomatorAppProcess) { Add-Failure('pre-existing RootAutomator2/app_process server process detected; must BLOCKED without cleanup') }

    # 9. MCP engines count == 0 and screen state read-only.
    $engBefore = Get-EnginesList
    Save-Json (Join-Path $outRoot 'pre_mcp_engines.json') $engBefore
    $engCount = if ($engBefore -and $engBefore.count -ne $null) { [int]$engBefore.count } else { -1 }
    $hostSummary.checks.mcpEnginesBeforeZero = ($engCount -eq 0)
    $hostSummary.preflight.mcpEnginesBefore = $engBefore
    if ($engCount -ne 0) { Add-Failure("MCP engines count before probe is not 0: $engCount") }
    $screenState = $null
    try {
        $sScreen = Mcp-Init -ClientName 'probe'
        $rScreen = Mcp-Tool -Session $sScreen -Name 'screen' -Arguments @{ op = 'state' } -TimeoutSec 20
        $screenState = Unwrap-McpResult $rScreen
    } catch { $screenState = @{ error = $_.Exception.Message } }
    Save-Json (Join-Path $outRoot 'pre_mcp_screen_state.json') $screenState
    $screenStateOk = ($screenState -and $screenState.screenOn -eq $true -and $screenState.width -eq 720 -and $screenState.height -eq 1280 -and $screenState.orientation -eq 'portrait' -and $screenState.rotation -eq 0 -and $screenState.densityDpi -eq 320)
    $hostSummary.checks.mcpScreenStateOk = [bool]$screenStateOk
    if (-not $screenStateOk) { Add-Failure('MCP screen op=state precondition failed') }

    $hostSummary.preflight.passedAllHostGates = ($hostSummary.failures.Count -eq 0)

    # 10. Run read-only device probe ONCE via MCP, regardless of foreground gate, to record root/API/UI-tree evidence.
    #     It does NOT create a session or perform any input.
    if (((Invoke-Adb @('shell', "if [ -e '$deviceProbeResultPath' ]; then echo EXISTS; else echo ABSENT; fi")) -join "`n").Trim() -ne 'ABSENT') {
        Add-Failure('device probe result already exists; refusing to run probe again')
        $hostSummary.stopReason = 'DEVICE_PROBE_RESULT_ALREADY_EXISTS'
    } else {
        $mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot)
        $pushOut = Invoke-Adb @('push', $localProbeScript, $deviceProbeScriptPath)
        Save-Text (Join-Path $outRoot 'push_probe_script.txt') @($mkdirOut + $pushOut)
        $localProbeSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $localProbeScript).Hash.ToLower()
        $deviceProbeSha = Get-DeviceFileSha $deviceProbeScriptPath
        $hostSummary.probeRun.script = [ordered]@{ localPath = $localProbeScript; devicePath = $deviceProbeScriptPath; localSha256 = $localProbeSha; deviceSha256 = $deviceProbeSha; pushedAndHashMatched = ($localProbeSha -eq $deviceProbeSha) }
        if ($localProbeSha -ne $deviceProbeSha) {
            Add-Failure('device probe script push/hash mismatch; probe not executed')
            $hostSummary.stopReason = 'PROBE_PUSH_HASH_FAILED'
        } else {
            $engRunBefore = Get-EnginesList
            $hostSummary.probeRun.mcpEnginesBefore = $engRunBefore
            $engRunCount = if ($engRunBefore -and $engRunBefore.count -ne $null) { [int]$engRunBefore.count } else { -1 }
            if ($engRunCount -ne 0) {
                Add-Failure("MCP engines count before probe run is not 0: $engRunCount")
                $hostSummary.stopReason = 'ENGINE_NOT_IDLE_BEFORE_PROBE'
            } else {
                $runStartMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $mcpRun = $null; $mcpErr = $null
                try {
                    $sRun = Mcp-Init -ClientName 'probe'
                    $rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{ op = 'run_file'; path = $deviceProbeScriptPath; timeoutMs = $ProbeTimeoutMs } -TimeoutSec ([int]($ProbeTimeoutMs / 1000) + 30)
                    $mcpRun = Unwrap-McpResult $rRun
                } catch { $mcpErr = $_.Exception.Message; $mcpRun = [ordered]@{ error = $mcpErr } }
                $runEndMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $hostSummary.probeRun.invoked = $true
                $hostSummary.probeRun.invocationCount = 1
                $hostSummary.probeRun.hostDurationMs = ($runEndMs - $runStartMs)
                $hostSummary.probeRun.mcpError = $mcpErr
                $hostSummary.probeRun.mcpRun = $mcpRun
                Save-Json (Join-Path $outRoot 'probe_mcp_run.json') $mcpRun
                $mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
                $hostSummary.probeRun.mcpStatus = $mcpStatus
                $naturalExit = $false; $engAfter = $null; $afterCount = -1
                for ($p = 0; $p -lt 50; $p++) {
                    Start-Sleep -Milliseconds 300
                    $engAfter = Get-EnginesList
                    $afterCount = if ($engAfter -and $engAfter.count -ne $null) { [int]$engAfter.count } else { -1 }
                    if ($mcpStatus -eq 'finished' -and $afterCount -eq 0) { $naturalExit = $true; break }
                }
                $hostSummary.probeRun.mcpEnginesAfter = $engAfter
                $hostSummary.probeRun.naturalExit = $naturalExit
                Save-Json (Join-Path $outRoot 'probe_mcp_engines_after.json') $engAfter
                if (Test-Path -LiteralPath $localProbeResult) { Remove-Item -LiteralPath $localProbeResult -Force }
                $pullOut = Invoke-Adb @('pull', $deviceProbeResultPath, $localProbeResult)
                Save-Text (Join-Path $outRoot 'pull_probe_result.txt') $pullOut
                $pullOk = Test-Path -LiteralPath $localProbeResult
                $hostSummary.probeRun.resultPulled = $pullOk
                if ($pullOk) {
                    $hostSummary.probeRun.resultSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $localProbeResult).Hash.ToLower()
                    $hostSummary.probeRun.resultBytes = (Get-Item -LiteralPath $localProbeResult).Length
                    try {
                        $parsed = Get-Content -Raw -LiteralPath $localProbeResult | ConvertFrom-Json
                        $hostSummary.probeRun.deviceExecutionStatus = [string]$parsed.executionStatus
                        $hostSummary.probeRun.deviceSafety = $parsed.safety
                    } catch { $hostSummary.probeRun.deviceExecutionStatus = 'invalid_json: ' + $_.Exception.Message }
                }
            }
        }
    }

    # 11. Post-run read-only state (must be unchanged; no input happened).
    $postFocus = Get-FocusLines (Invoke-Adb @('shell', 'dumpsys', 'window'))
    $postResumed = Get-ResumedLines (Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities'))
    $postProcs = Get-ProcessLines
    $postWmSize = Invoke-Adb @('shell', 'wm', 'size')
    $postWmDensity = Invoke-Adb @('shell', 'wm', 'density')
    $postOrientation = Get-OrientationLines
    $postAcc = @(
        ('accessibility_enabled=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()),
        ('enabled_accessibility_services=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim())
    )
    Save-Text (Join-Path $outRoot 'post_window_focus.txt') $postFocus
    Save-Text (Join-Path $outRoot 'post_activity_resumed.txt') $postResumed
    Save-Text (Join-Path $outRoot 'post_processes.txt') $postProcs
    Save-Text (Join-Path $outRoot 'post_wm_size.txt') $postWmSize
    Save-Text (Join-Path $outRoot 'post_wm_density.txt') $postWmDensity
    Save-Text (Join-Path $outRoot 'post_window_rotation.txt') $postOrientation
    Save-Text (Join-Path $outRoot 'post_accessibility_settings.txt') $postAcc
    $postFgOk = Test-TargetForeground $postFocus $postResumed
    $postScreenOk = Test-TargetScreen $postWmSize $postWmDensity $postOrientation
    $postProcsSame = ((($postProcs -join "`n")) -eq (($preProcs -join "`n")))
    $postAccSame = ((($postAcc -join "`n")) -eq $accRaw)
    $postFgSame = ((($postFocus -join "`n")) -eq (($focus -join "`n")))
    $hostSummary.post = [ordered]@{
        foregroundIsSafetyTestActivity = $postFgOk
        foregroundUnchanged = $postFgSame
        screenIs720x1280_320_rotation0 = $postScreenOk
        accessibilitySettingsUnchanged = $postAccSame
        processListRelevantUnchanged = $postProcsSame
        processes = $postProcs
        focus = $postFocus
    }

    $hostSummary.checks.hostPreflightAllGatesPassed = $hostSummary.preflight.passedAllHostGates
    $hostSummary.checks.probeInvokedExactlyOnce = ($hostSummary.probeRun.invocationCount -eq 1)
    $hostSummary.checks.probeNaturalExit = ($hostSummary.probeRun.naturalExit -eq $true)
    $hostSummary.checks.probeResultPulled = ($hostSummary.probeRun.resultPulled -eq $true)
    $hostSummary.checks.postStateUnchanged = ($postFgSame -eq $true -and $postScreenOk -eq $true -and $postAccSame -eq $true -and $postProcsSame -eq $true)

    if ($hostSummary.failures.Count -gt 0) {
        $hostSummary.overallStatus = 'BLOCKED'
        if (-not $hostSummary.stopReason) { $hostSummary.stopReason = 'INITIAL_FOREGROUND_GATE_FAILED_NO_INPUT' }
    } elseif ($hostSummary.probeRun.deviceExecutionStatus -eq 'READONLY_PREFLIGHT_BLOCKED') {
        $hostSummary.overallStatus = 'BLOCKED'
        $hostSummary.stopReason = 'DEVICE_READONLY_PREFLIGHT_BLOCKED_NO_INPUT'
    } elseif ($hostSummary.probeRun.deviceExecutionStatus -eq 'READONLY_PREFLIGHT_PASS') {
        $hostSummary.overallStatus = 'READY_FOR_AUTHORIZED_STEP_NOT_EXECUTED_IN_THIS_RUN'
        $hostSummary.stopReason = 'BLOCKED_BY_TASK_DESIGN_THIS_SCRIPT_NEVER_CREATES_SESSION_OR_PRESSES'
    } else {
        $hostSummary.overallStatus = 'PROBE_STATUS_UNKNOWN'
        $hostSummary.stopReason = 'PROBE_DID_NOT_RETURN_EXPECTED_STATUS'
    }
} catch {
    $hostSummary.overallStatus = 'FAIL'
    $hostSummary.stopReason = 'HOST_SCRIPT_ERROR: ' + $_.Exception.Message
    Add-Failure('HOST_SCRIPT_ERROR: ' + $_.Exception.Message)
} finally {
    $hostSummary.finishedAt = (Get-Date).ToString('o')
    Save-Json $hostSummaryPath $hostSummary
    Write-Output ("[2B.3.9 preflight] host status=$($hostSummary.overallStatus) failures=" + ($hostSummary.failures -join ' | ') + " probeStatus=$($hostSummary.probeRun.deviceExecutionStatus) press=" + $hostSummary.safety.pressInvoked)
}