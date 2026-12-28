param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [int]$T1TimeoutMs = 15000,
    [int]$T2TimeoutMs = 30000
)

# Phase 2B.2.3.4 — D1 module-level Accessibility Screenshot single-frame host harness.
#
# Strict boundary:
# - T0 version confirmation: confirm installed Bot.js is still 1.0.4 with the same APK
#   size/SHA-256 as the Phase 2B.2.3.3 static audit. If mismatch, STOP before T1/T2.
# - T1 is run once via MCP engines.run_file (read-only preflight; NO screenshot).
# - T2 is run ONLY if T1 result exists, finished naturally, and all T1 preconditions are true:
#   accessibilityInstance.enabled===true,
#   accessibilityInstance.service!==null,
#   typeof accessibilityModule.takeScreenshot==='function',
#   typeof imageModule.writeImageSync==='function',
#   typeof imageModule.readImageSync==='function',
#   screen width/height > 0.
#   If T1 gate fails or hangs: NEVER run T2, NEVER call screenshot API, NEVER retry.
# - T2 contains exactly one module-level screenshot call expression; this harness invokes T2
#   at most once. If it hangs, NO retry, NO engines.stop/stopAll, NO kill, NO cleanup.
# - No enableService/requiresService/clearCache/getServiceAsync/requestScreenCapture/
#   ScreenCapturer/MediaProjection; no ADB settings writes; no service/system/app restart;
#   no ADB screencap.
# - PNG is pulled only to a local temp directory OUTSIDE the repository; ONLY PNG metadata and
#   hashes are written to evidence. Nothing with .png is committed.

$ErrorActionPreference = 'Stop'
$diagRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api'
$deviceOut = "$deviceRoot/out"
$evidence = Join-Path $diagRoot "evidence\$RunName"
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$hostPngDir = Join-Path 'D:\botjs\audit\d1_single_frame_module_api_pulled' $RunName
New-Item -ItemType Directory -Force -Path $hostPngDir | Out-Null
$helper = 'D:\botjs\verify\mcp.ps1'
. $helper

# Expected values from Phase 2B.2.3.3 T0 static audit; do not silently adopt a changed APK.
$expectedBotJsVersion = '1.0.4'
$expectedApkSizeBytes = [int64]199859307
$expectedApkSha256 = '07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175'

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
    $Object | ConvertTo-Json -Depth 24 | Set-Content -Encoding utf8 -Path $p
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
        return [ordered]@{ error = $_.Exception.Message }
    }
}

function Get-EngineCount($Engines) {
    if ($Engines -and $null -ne $Engines.count) { return [int]$Engines.count }
    if ($Engines -and $Engines.PSObject.Properties['engines'] -and $null -ne $Engines.engines) { return @($Engines.engines).Count }
    return -1
}

function Get-FilteredProcesses([string[]]$Lines) {
    $out = @()
    foreach ($line in $Lines) {
        $t = $line.Trim()
        if ($t -match 'org\.botjs\.app|org\.autojs\.autojs6') {
            $parts = $t -split '\s+'
            $pidVal = if ($parts.Count -ge 2) { $parts[1] } else { $null }
            $name = $parts[-1]
            $out += [ordered]@{ raw = $t; pid = $pidVal; name = $name }
        }
    }
    return $out
}

function Get-PidByName($Processes, [string]$Name) {
    foreach ($p in @($Processes)) {
        if ($p.name -eq $Name) { return [string]$p.pid }
    }
    return $null
}

function Get-AccessibilitySummary([string[]]$Lines) {
    $enabled = @()
    $bound = @()
    $binding = @()
    $crashed = @()
    $section = $null
    foreach ($line in $Lines) {
        $t = $line.Trim()
        if ($t -match '^Enabled services:') { $section = 'enabled'; if ($t.Length -gt 17) { $enabled += $t }; continue }
        if ($t -match '^Bound services:') { $section = 'bound'; if ($t.Length -gt 15) { $bound += $t }; continue }
        if ($t -match '^Binding services:') { $section = 'binding'; if ($t.Length -gt 17) { $binding += $t }; continue }
        if ($t -match '^Crashed services:') { $section = 'crashed'; if ($t.Length -gt 17) { $crashed += $t }; continue }
        if ($t -match '^Registered clients:') { $section = 'registered'; continue }
        if ($t -match '^[A-Z][A-Za-z ]+:$' -and $t -notmatch '^Service\[') { $section = $null; continue }
        if ($section -eq 'enabled') { $enabled += $t }
        elseif ($section -eq 'bound') { $bound += $t }
        elseif ($section -eq 'binding') { $binding += $t }
        elseif ($section -eq 'crashed') { $crashed += $t }
    }
    $enabledText = ($enabled -join "`n")
    $boundText = ($bound -join "`n")
    return [ordered]@{
        enabledServicesLines = @($enabled)
        boundServicesLines = @($bound)
        bindingServicesLines = @($binding)
        crashedServicesLines = @($crashed)
        botjsEnabled = [bool](($enabledText -match 'org\.botjs\.app/' -and $enabledText -match 'SelectToSpeakService'))
        autojs6Enabled = [bool](($enabledText -match 'org\.autojs\.autojs6/' -and $enabledText -match 'AccessibilityServiceUsher'))
        botjsBound = [bool](($boundText -match 'label=Bot\.js[:,]' -or $boundText -match 'org\.botjs\.app'))
        autojs6Bound = [bool](($boundText -match 'label=AutoJs6[:,]' -or $boundText -match 'org\.autojs\.autojs6'))
        hasDeadConnectionRecord = [bool](($Lines -join "`n") -match 'DEAD')
    }
}

function Get-VirtualDisplaySummary([string[]]$Lines) {
    $ids = @()
    $modeIds = @()
    $filtered = @()
    foreach ($line in $Lines) {
        $t = $line.Trim()
        if ($t -match '^DisplayDeviceInfo\{"org\.autojs\.screen_capture"') {
            if ($t -match 'modeId\s+(\d+)') { $modeIds += [int]$Matches[1] }
            $filtered += $t
        } elseif ($t -match 'mBaseDisplayInfo=DisplayInfo\{"org\.autojs\.screen_capture", displayId\s+(\d+)') {
            $id = [int]$Matches[1]
            if ($ids -notcontains $id) { $ids += $id }
            $filtered += $t
        }
    }
    $idsSorted = @($ids | Sort-Object)
    $modesSorted = @($modeIds | Sort-Object)
    return [ordered]@{
        virtualDisplayCount = $idsSorted.Count
        virtualDisplayIds = $idsSorted
        displayDeviceInfoModeIds = $modesSorted
        filteredLines = $filtered
    }
}

function Get-ActivityConnectionLines([string[]]$Lines) {
    $sel = @()
    foreach ($line in $Lines) {
        $t = $line.Trim()
        if ($t -match 'ConnectionRecord.*(SelectToSpeakService|AccessibilityServiceUsher)' -or
            $t -match 'ServiceRecord.*(SelectToSpeakService|AccessibilityServiceUsher)') {
            $sel += $t
        }
    }
    return $sel
}

function Get-Snapshot([string]$label) {
    $enabledServices = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim()
    $accessibilityEnabled = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()
    Save-TextFile ("$label`_secure_accessibility_settings.txt") @(
        ('enabled_accessibility_services=' + $enabledServices),
        ('accessibility_enabled=' + $accessibilityEnabled)
    )

    $dumpsysAccLines = Invoke-Adb @('shell', 'dumpsys', 'accessibility')
    Save-TextFile ("$label`_dumpsys_accessibility.txt") $dumpsysAccLines
    $accSummary = Get-AccessibilitySummary $dumpsysAccLines

    $dumpsysDisplayLines = Invoke-Adb @('shell', 'dumpsys', 'display')
    $displaySummary = Get-VirtualDisplaySummary $dumpsysDisplayLines
    Save-TextFile ("$label`_dumpsys_display_virtual.txt") $displaySummary.filteredLines
    $displayForJson = [ordered]@{
        virtualDisplayCount = $displaySummary.virtualDisplayCount
        virtualDisplayIds = $displaySummary.virtualDisplayIds
        displayDeviceInfoModeIds = $displaySummary.displayDeviceInfoModeIds
        filteredRawFile = "$label`_dumpsys_display_virtual.txt"
    }

    $psLines = Invoke-Adb @('shell', 'ps', '-A')
    $psFiltered = @($psLines | Where-Object { $_ -match 'org\.botjs\.app|org\.autojs\.autojs6' })
    Save-TextFile ("$label`_ps.txt") $psFiltered
    $processes = @(Get-FilteredProcesses $psFiltered)

    $activityLines = Invoke-Adb @('shell', 'dumpsys', 'activity', 'processes')
    $activityRel = @($activityLines | Where-Object {
        $_ -match 'SelectToSpeakService|AccessibilityServiceUsher|org\.botjs\.app:script|McpService|FloatyService|org\.botjs\.app:remote|org\.autojs\.autojs6'
    } | Select-Object -First 160)
    Save-TextFile ("$label`_dumpsys_activity_relevant.txt") $activityRel
    $connections = @(Get-ActivityConnectionLines $activityRel)

    $engines = Get-EnginesList
    Save-JsonFile ("$label`_mcp_engines.json") $engines
    $engineCount = Get-EngineCount $engines

    return [ordered]@{
        label = $label
        collectedAt = (Get-Date).ToString('o')
        accessibilityEnabled = $accessibilityEnabled
        enabledAccessibilityServices = $enabledServices
        accessibility = $accSummary
        display = $displayForJson
        processes = $processes
        scriptPid = Get-PidByName $processes 'org.botjs.app:script'
        mainPid = Get-PidByName $processes 'org.botjs.app'
        autojs6Pid = Get-PidByName $processes 'org.autojs.autojs6'
        activityConnections = $connections
        mcpEngines = $engines
        mcpEnginesCount = $engineCount
        rawFiles = [ordered]@{
            secureAccessibilitySettings = "$label`_secure_accessibility_settings.txt"
            dumpsysAccessibility = "$label`_dumpsys_accessibility.txt"
            dumpsysDisplayVirtual = "$label`_dumpsys_display_virtual.txt"
            ps = "$label`_ps.txt"
            dumpsysActivityRelevant = "$label`_dumpsys_activity_relevant.txt"
            mcpEngines = "$label`_mcp_engines.json"
        }
    }
}

function Invoke-McpRunFile([string]$ScriptPath, [int]$TimeoutMs) {
    $startedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $res = $null
    $err = $null
    try {
        $s = Mcp-Init -ClientName 'probe'
        $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{
            op = 'run_file';
            path = $ScriptPath;
            timeoutMs = $TimeoutMs
        } -TimeoutSec ([int]($TimeoutMs / 1000) + 25)
        $res = Unwrap-McpResult $r
    } catch {
        $err = $_.Exception.Message
        $res = [ordered]@{ error = $err }
    }
    $finishedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    return [ordered]@{
        result = $res
        error = $err
        wallMs = ($finishedMs - $startedMs)
        startedMs = $startedMs
        finishedMs = $finishedMs
    }
}

function Wait-NaturalExit([string]$McpStatus, [int]$BeforeCount) {
    $after = $null
    $afterCount = -1
    $natural = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 300
        $after = Get-EnginesList
        $afterCount = Get-EngineCount $after
        if ($McpStatus -eq 'finished' -and $afterCount -eq $BeforeCount) { $natural = $true; break }
    }
    return [ordered]@{ enginesAfter = $after; enginesAfterCount = $afterCount; naturalExit = $natural; hang = (-not $natural) }
}

function Summarize-SnapshotSystem($Snap) {
    return [ordered]@{
        collectedAt = $Snap.collectedAt
        accessibilityEnabled = $Snap.accessibilityEnabled
        enabledAccessibilityServices = $Snap.enabledAccessibilityServices
        botjsEnabled = $Snap.accessibility.botjsEnabled
        botjsBound = $Snap.accessibility.botjsBound
        autojs6Enabled = $Snap.accessibility.autojs6Enabled
        autojs6Bound = $Snap.accessibility.autojs6Bound
        enabledServicesLines = $Snap.accessibility.enabledServicesLines
        boundServicesLines = $Snap.accessibility.boundServicesLines
        bindingServicesLines = $Snap.accessibility.bindingServicesLines
        crashedServicesLines = $Snap.accessibility.crashedServicesLines
        virtualDisplayCount = $Snap.display.virtualDisplayCount
        virtualDisplayIds = $Snap.display.virtualDisplayIds
        displayDeviceInfoModeIds = $Snap.display.displayDeviceInfoModeIds
        processes = $Snap.processes
        scriptPid = $Snap.scriptPid
        mainPid = $Snap.mainPid
        autojs6Pid = $Snap.autojs6Pid
        activityConnections = $Snap.activityConnections
        mcpEngines = $Snap.mcpEngines
        mcpEnginesCount = $Snap.mcpEnginesCount
    }
}

$startedAt = (Get-Date).ToString('o')

# ---- 0. T0 reused static audit reference + live Bot.js version/APK confirmation ----
$prevT0Path = Join-Path $diagRoot '..\d1_single_frame\evidence\run1\t0_static_audit.json'
$prevT0Full = [IO.Path]::GetFullPath($prevT0Path)
$prevT0Exists = Test-Path -LiteralPath $prevT0Full
$prevT0Sha = if ($prevT0Exists) { (Get-FileHash -Algorithm SHA256 -LiteralPath $prevT0Full).Hash.ToLowerInvariant() } else { $null }
Save-JsonFile 't0_reused_reference.json' ([ordered]@{
    referencedEvidencePath = 'tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/evidence/run1/t0_static_audit.json'
    localResolvedPath = $prevT0Full
    exists = $prevT0Exists
    sha256 = $prevT0Sha
    note = 'Phase 2B.2.3.4 reuses Phase 2B.2.3.3 T0 static audit; no APK re-extraction or DEX re-audit was performed. Live Bot.js version/APK hash is confirmed separately in t0_version_confirm.json.'
})

$pkgOut = Invoke-Adb @('shell', 'dumpsys', 'package', 'org.botjs.app')
$pkgVerLines = @($pkgOut | Where-Object { $_ -match 'versionName=|versionCode=|lastUpdateTime=|firstInstallTime=' })
Save-TextFile 'version_dumpsys_package_filtered.txt' $pkgVerLines
$pmPathOut = Invoke-Adb @('shell', 'pm', 'path', 'org.botjs.app')
Save-TextFile 'version_pm_path.txt' $pmPathOut
$apkPath = (($pmPathOut | Where-Object { $_ -match '^package:' } | Select-Object -First 1) -replace '^package:', '').Trim()
$apkStatOut = if ($apkPath) { Invoke-Adb @('shell', 'stat', '-c', '%s', $apkPath) } else { @() }
Save-TextFile 'version_apk_stat.txt' $apkStatOut
$apkShaOut = if ($apkPath) { Invoke-Adb @('shell', 'sha256sum', $apkPath) } else { @() }
Save-TextFile 'version_apk_sha256.txt' $apkShaOut

$pkgText = ($pkgVerLines -join "`n")
$versionName = if ($pkgText -match 'versionName=([^\s]+)') { $Matches[1] } else { $null }
$versionCode = if ($pkgText -match 'versionCode=(\d+)') { $Matches[1] } else { $null }
$apkSizeRaw = (($apkStatOut -join "`n").Trim() -split '\s+' | Select-Object -First 1)
$apkSize = $null
if ($apkSizeRaw -match '^\d+$') { $apkSize = [int64]$apkSizeRaw }
$apkSha = (($apkShaOut -join "`n").Trim() -split '\s+' | Select-Object -First 1)
if ($apkSha) { $apkSha = $apkSha.ToLowerInvariant() }
$versionMatches = ($versionName -eq $expectedBotJsVersion -and $apkSha -eq $expectedApkSha256 -and $null -ne $apkSize -and $apkSize -eq $expectedApkSizeBytes)
$versionConfirm = [ordered]@{
    checkedAt = (Get-Date).ToString('o')
    package = 'org.botjs.app'
    installedVersionName = $versionName
    installedVersionCode = $versionCode
    installedApkPath = $apkPath
    installedApkSizeBytes = $apkSize
    installedApkSha256 = $apkSha
    expectedVersionName = $expectedBotJsVersion
    expectedApkSizeBytes = $expectedApkSizeBytes
    expectedApkSha256 = $expectedApkSha256
    versionMatches = $versionMatches
    evidenceFiles = @('version_dumpsys_package_filtered.txt', 'version_pm_path.txt', 'version_apk_stat.txt', 'version_apk_sha256.txt')
    note = 'If any value differs from Phase 2B.2.3.3 T0 static audit, this harness stops before T1/T2 and reports BLOCKED without reusing old static conclusions.'
}
Save-JsonFile 't0_version_confirm.json' $versionConfirm

if (-not $versionMatches) {
    $summary = [ordered]@{
        test = 'phase_2b_2_3_4_d1_module_api_single_frame'
        run = $RunName
        status = 'BLOCKED_VERSION_MISMATCH'
        startedAt = $startedAt
        finishedAt = (Get-Date).ToString('o')
        t0VersionConfirm = $versionConfirm
        t0StaticReference = 't0_reused_reference.json'
        note = 'Bot.js version/APK hash changed; stopped before T1/T2 per task book.'
    }
    Save-JsonFile 'host_summary.json' $summary
    Write-Output ("BLOCKED_VERSION_MISMATCH versionName={0} apkSize={1} apkSha256={2}" -f $versionName, $apkSize, $apkSha)
    exit 2
}

# ---- 1. Before-T1 snapshot (read-only) ----
$adbDevices = Invoke-Adb @('devices', '-l')
Save-TextFile 'adb_devices.txt' $adbDevices
$snapBeforeT1 = Get-Snapshot 'before_t1'

# ---- 2. Push T1 and run it exactly once ----
$mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot, $deviceOut)
$t1ScriptLocal = Join-Path $diagRoot 't1_module_api_preflight.node.js'
$t2ScriptLocal = Join-Path $diagRoot 't2_module_api_single_frame.node.js'
$pushT1 = Invoke-Adb @('push', $t1ScriptLocal, "$deviceRoot/t1_module_api_preflight.node.js")
Save-TextFile 'push_t1.txt' @($pushT1)
$runT1 = Invoke-McpRunFile "$deviceRoot/t1_module_api_preflight.node.js" $T1TimeoutMs
Save-JsonFile 'mcp_t1_preflight.json' $runT1.result
$t1McpStatus = if ($runT1.result -and $runT1.result.status) { [string]$runT1.result.status } else { 'unknown' }
$t1ExecutionId = if ($runT1.result -and $runT1.result.executionId -ne $null) { $runT1.result.executionId } else { $null }
$t1Wait = Wait-NaturalExit $t1McpStatus $snapBeforeT1.mcpEnginesCount
Save-JsonFile 'mcp_engines_after_t1.json' $t1Wait.enginesAfter

# Pull T1 result (no rerun)
$localT1Result = Join-Path $evidence 't1_module_api_preflight.result.json'
if (Test-Path -LiteralPath $localT1Result) { Remove-Item -LiteralPath $localT1Result -Force }
$pullT1Out = & $Adb -s $Serial pull "$deviceOut/t1_module_api_preflight.result.json" $localT1Result 2>&1
Save-TextFile 'pull_t1_result.txt' @($pullT1Out | ForEach-Object { "$_" })
$t1Result = $null
if (Test-Path -LiteralPath $localT1Result) {
    try { $t1Result = Get-Content -Raw -Encoding utf8 -LiteralPath $localT1Result | ConvertFrom-Json } catch {}
}

# ---- 3. T1 gate: T2 may run ONLY if T1 finished naturally and all preconditions passed ----
$t1ResultPulled = Test-Path -LiteralPath $localT1Result
$t1PreconditionsPassed = $false
$t1BlockedReason = $null
$t1EnabledValue = $null
$t1ServicePresent = $null
$t1ModuleTakeScreenshotType = $null
$t1WriteImageSyncType = $null
$t1ReadImageSyncType = $null
$t1Screen = $null
if ($t1Result) {
    if ($t1Result.preconditions) {
        $t1PreconditionsPassed = [bool]$t1Result.preconditions.allPassed
        $t1BlockedReason = $t1Result.preconditions.blockedReason
    }
    if ($t1Result.instance -and $t1Result.instance.enabled) { $t1EnabledValue = $t1Result.instance.enabled.value }
    if ($t1Result.instance -and $t1Result.instance.service) { $t1ServicePresent = $t1Result.instance.service.present }
    if ($t1Result.modules -and $t1Result.modules.accessibility) { $t1ModuleTakeScreenshotType = $t1Result.modules.accessibility.takeScreenshotType }
    if ($t1Result.modules -and $t1Result.modules.image) {
        $t1WriteImageSyncType = $t1Result.modules.image.writeImageSyncType
        $t1ReadImageSyncType = $t1Result.modules.image.readImageSyncType
    }
    $t1Screen = $t1Result.screen
}
$gateReasons = @()
if (-not $t1ResultPulled) { $gateReasons += 'T1 result JSON not pulled' }
if ($t1McpStatus -ne 'finished') { $gateReasons += "T1 MCP status is $t1McpStatus" }
if ($t1Wait.hang) { $gateReasons += 'T1 did not exit naturally / hung' }
if (-not $t1PreconditionsPassed) { $gateReasons += ('T1 preconditions.allPassed is false' + $(if ($t1BlockedReason) { ': ' + $t1BlockedReason } else { '' })) }
$t2Allowed = ($gateReasons.Count -eq 0)

$snapAfterT1 = Get-Snapshot 'after_t1'
$t1Summary = [ordered]@{
    executionId = $t1ExecutionId
    mcpStatus = $t1McpStatus
    mcpError = $runT1.error
    mcpDurationMs = if ($runT1.result) { $runT1.result.durationMs } else { $null }
    wallMs = $runT1.wallMs
    naturalExit = $t1Wait.naturalExit
    hang = $t1Wait.hang
    enginesBeforeCount = $snapBeforeT1.mcpEnginesCount
    enginesAfterCount = $t1Wait.enginesAfterCount
    resultPulled = $t1ResultPulled
    enabledValue = $t1EnabledValue
    servicePresent = $t1ServicePresent
    moduleTakeScreenshotType = $t1ModuleTakeScreenshotType
    writeImageSyncType = $t1WriteImageSyncType
    readImageSyncType = $t1ReadImageSyncType
    preconditionsAllPassed = $t1PreconditionsPassed
    blockedReason = $t1BlockedReason
    runtimeProcessPid = if ($t1Result -and $t1Result.runtime) { $t1Result.runtime.processPid } else { $null }
    myEngineId = if ($t1Result -and $t1Result.runtime -and $t1Result.runtime.myEngine) { $t1Result.runtime.myEngine.id } else { $null }
    screen = $t1Screen
    hostAdbBeforeT1 = Summarize-SnapshotSystem $snapBeforeT1
    hostAdbAfterT1 = Summarize-SnapshotSystem $snapAfterT1
    nodePidMatchesHostScriptProcess = [bool]($t1Result -and $t1Result.runtime -and $snapAfterT1.scriptPid -and ([string]$t1Result.runtime.processPid -eq [string]$snapAfterT1.scriptPid))
    engineIdMatchesExecutionId = [bool]($t1Result -and $t1ExecutionId -ne $null -and $t1Result.runtime -and $t1Result.runtime.myEngine -and ([string]$t1Result.runtime.myEngine.id -eq [string]$t1ExecutionId))
}
Save-JsonFile 't1_host_summary.json' $t1Summary

# ---- 4. T2: run at most once, only if T1 gate passed ----
$t2Attempted = $false
$t2ExecutionId = $null
$t2McpStatus = 'NOT_RUN'
$t2Run = $null
$t2Wait = $null
$t2Result = $null
$t2ResultPulled = $false
$t2PendingPulled = $false
$pngHostVerification = $null
$snapAfterT2 = $null
if ($t2Allowed) {
    $t2Attempted = $true
    $pushT2 = Invoke-Adb @('push', $t2ScriptLocal, "$deviceRoot/t2_module_api_single_frame.node.js")
    Save-TextFile 'push_t2.txt' @($pushT2)
    $runT2 = Invoke-McpRunFile "$deviceRoot/t2_module_api_single_frame.node.js" $T2TimeoutMs
    Save-JsonFile 'mcp_t2_single_frame.json' $runT2.result
    $t2McpStatus = if ($runT2.result -and $runT2.result.status) { [string]$runT2.result.status } else { 'unknown' }
    $t2ExecutionId = if ($runT2.result -and $runT2.result.executionId -ne $null) { $runT2.result.executionId } else { $null }
    $t2Wait = Wait-NaturalExit $t2McpStatus $snapAfterT1.mcpEnginesCount
    Save-JsonFile 'mcp_engines_after_t2.json' $t2Wait.enginesAfter

    $localT2Result = Join-Path $evidence 't2_module_api_single_frame.result.json'
    if (Test-Path -LiteralPath $localT2Result) { Remove-Item -LiteralPath $localT2Result -Force }
    $pullT2Out = & $Adb -s $Serial pull "$deviceOut/t2_module_api_single_frame.result.json" $localT2Result 2>&1
    Save-TextFile 'pull_t2_result.txt' @($pullT2Out | ForEach-Object { "$_" })
    $t2ResultPulled = Test-Path -LiteralPath $localT2Result
    if ($t2ResultPulled) {
        try { $t2Result = Get-Content -Raw -Encoding utf8 -LiteralPath $localT2Result | ConvertFrom-Json } catch {}
    }

    $localPending = Join-Path $evidence 't2_module_api_single_frame.pending.json'
    if (Test-Path -LiteralPath $localPending) { Remove-Item -LiteralPath $localPending -Force }
    $pullPendingOut = & $Adb -s $Serial pull "$deviceOut/t2_module_api_single_frame.pending.json" $localPending 2>&1
    Save-TextFile 'pull_t2_pending.txt' @($pullPendingOut | ForEach-Object { "$_" })
    $t2PendingPulled = Test-Path -LiteralPath $localPending

    # PNG is pulled ONLY to a directory outside the repository; evidence stores metadata only.
    $hostPng = Join-Path $hostPngDir 'd1_module_api_single_frame.png'
    if (Test-Path -LiteralPath $hostPng) { Remove-Item -LiteralPath $hostPng -Force }
    $pullPngOut = & $Adb -s $Serial pull "$deviceOut/d1_module_api_single_frame.png" $hostPng 2>&1
    Save-TextFile 'pull_png_metadata_only.txt' @(
        ('hostPngDirectoryOutsideRepo=' + $hostPngDir),
        ('pullResult=' + (($pullPngOut | ForEach-Object { "$_" }) -join ' ')),
        ('note=PNG binary is intentionally not copied into repository evidence and must not be committed.')
    )
    if (Test-Path -LiteralPath $hostPng) {
        $st = Get-Item -LiteralPath $hostPng
        $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $hostPng).Hash.ToLowerInvariant()
        $deviceSha = if ($t2Result -and $t2Result.png) { $t2Result.png.sha256 } else { $null }
        $deviceSize = if ($t2Result -and $t2Result.png) { $t2Result.png.fileSizeBytes } else { $null }
        $pngHostVerification = [ordered]@{
            pulled = $true
            hostPngDirectoryOutsideRepo = $hostPngDir
            hostFileSizeBytes = $st.Length
            hostSha256 = $hash
            deviceReportedFileSizeBytes = $deviceSize
            deviceReportedSha256 = $deviceSha
            sizeMatchesDevice = ($null -ne $deviceSize -and [int64]$deviceSize -eq [int64]$st.Length)
            sha256MatchesDevice = [bool]($deviceSha -and ($deviceSha.ToLowerInvariant() -eq $hash))
        }
    } else {
        $pngHostVerification = [ordered]@{ pulled = $false; hostPngDirectoryOutsideRepo = $hostPngDir; note = 'PNG not present on device or pull failed (may be normal if T2 rejected/blocked).' }
    }
    Save-JsonFile 't2_png_host_verification.json' $pngHostVerification
    $snapAfterT2 = Get-Snapshot 'after_t2'
}
$t2Summary = [ordered]@{
    allowedByT1Gate = $t2Allowed
    gateReasons = $gateReasons
    attempted = $t2Attempted
    executionId = $t2ExecutionId
    mcpStatus = $t2McpStatus
    mcpError = if ($t2Run) { $t2Run.error } else { $null }
    mcpDurationMs = if ($t2Run -and $t2Run.result) { $t2Run.result.durationMs } else { $null }
    wallMs = if ($t2Run) { $t2Run.wallMs } else { $null }
    naturalExit = if ($t2Wait) { $t2Wait.naturalExit } else { $null }
    hang = if ($t2Wait) { $t2Wait.hang } else { $null }
    resultPulled = $t2ResultPulled
    pendingPulled = $t2PendingPulled
    screenshotAttempted = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.attempted } else { $false }
    screenshotCallCount = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.callCount } else { 0 }
    screenshotResolved = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.resolved } else { $null }
    screenshotRejected = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.rejected } else { $null }
    screenshotSynchronousThrow = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.synchronousThrow } else { $null }
    screenshotError = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.error } else { $null }
    screenshotCallDurationMs = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.callDurationMs } else { $null }
    imageValid = if ($t2Result -and $t2Result.image) { $t2Result.image.valid } else { $null }
    imageWidth = if ($t2Result -and $t2Result.image) { $t2Result.image.width } else { $null }
    imageHeight = if ($t2Result -and $t2Result.image) { $t2Result.image.height } else { $null }
    pngSaved = if ($t2Result -and $t2Result.png) { $t2Result.png.saved } else { $null }
    pngFileSizeBytes = if ($t2Result -and $t2Result.png) { $t2Result.png.fileSizeBytes } else { $null }
    pngSha256 = if ($t2Result -and $t2Result.png) { $t2Result.png.sha256 } else { $null }
    pngSaveDurationMs = if ($t2Result -and $t2Result.png) { $t2Result.png.saveDurationMs } else { $null }
    rereadSuccess = if ($t2Result -and $t2Result.reread) { $t2Result.reread.success } else { $null }
    rereadDimensionsMatch = if ($t2Result -and $t2Result.reread) { $t2Result.reread.dimensionsMatch } else { $null }
    rereadWidth = if ($t2Result -and $t2Result.reread) { $t2Result.reread.width } else { $null }
    rereadHeight = if ($t2Result -and $t2Result.reread) { $t2Result.reread.height } else { $null }
    rereadDurationMs = if ($t2Result -and $t2Result.reread) { $t2Result.reread.readDurationMs } else { $null }
    release = if ($t2Result) { $t2Result.release } else { $null }
    runtimeProcessPid = if ($t2Result -and $t2Result.runtime) { $t2Result.runtime.processPid } else { $null }
    myEngineId = if ($t2Result -and $t2Result.runtime) { $t2Result.runtime.myEngineId } else { $null }
    errorOccurred = if ($t2Result) { $t2Result.errorOccurred } else { $null }
    errors = if ($t2Result) { @($t2Result.errors) } else { $null }
    pngHostVerification = $pngHostVerification
}
Save-JsonFile 't2_host_summary.json' $t2Summary

# ---- 5. T3 observations: before screenshot = after_t1; after screenshot = after_t2 ----
$beforeScreenshotSnap = $snapAfterT1
$afterScreenshotSnap = $snapAfterT2
$comparison = $null
if ($afterScreenshotSnap) {
    $comparison = [ordered]@{
        virtualDisplayCountBefore = $beforeScreenshotSnap.display.virtualDisplayCount
        virtualDisplayCountAfter = $afterScreenshotSnap.display.virtualDisplayCount
        virtualDisplayIdsBefore = $beforeScreenshotSnap.display.virtualDisplayIds
        virtualDisplayIdsAfter = $afterScreenshotSnap.display.virtualDisplayIds
        virtualDisplayCountDelta = ([int]$afterScreenshotSnap.display.virtualDisplayCount - [int]$beforeScreenshotSnap.display.virtualDisplayCount)
        scriptPidBefore = $beforeScreenshotSnap.scriptPid
        scriptPidAfter = $afterScreenshotSnap.scriptPid
        mainPidBefore = $beforeScreenshotSnap.mainPid
        mainPidAfter = $afterScreenshotSnap.mainPid
        autojs6PidBefore = $beforeScreenshotSnap.autojs6Pid
        autojs6PidAfter = $afterScreenshotSnap.autojs6Pid
        enginesCountBefore = $beforeScreenshotSnap.mcpEnginesCount
        enginesCountAfter = $afterScreenshotSnap.mcpEnginesCount
        accessibilityStatesUnchanged = (
            $beforeScreenshotSnap.accessibilityEnabled -eq $afterScreenshotSnap.accessibilityEnabled -and
            $beforeScreenshotSnap.accessibility.botjsEnabled -eq $afterScreenshotSnap.accessibility.botjsEnabled -and
            $beforeScreenshotSnap.accessibility.botjsBound -eq $afterScreenshotSnap.accessibility.botjsBound -and
            $beforeScreenshotSnap.accessibility.autojs6Enabled -eq $afterScreenshotSnap.accessibility.autojs6Enabled -and
            $beforeScreenshotSnap.accessibility.autojs6Bound -eq $afterScreenshotSnap.accessibility.autojs6Bound
        )
    }
}
$t3 = [ordered]@{
    status = if ($t2Attempted) { 'OBSERVED_AFTER_SINGLE_T2_CALL' } else { 'NOT TESTED — T2 not executed because T1 gate blocked (no screenshot occurred)' }
    beforeScreenshot = [ordered]@{
        snapshotSource = 'after_t1 (immediately before the T2 invocation / no T2 run when blocked)'
        virtualDisplayCount = $beforeScreenshotSnap.display.virtualDisplayCount
        virtualDisplayIds = $beforeScreenshotSnap.display.virtualDisplayIds
        scriptPid = $beforeScreenshotSnap.scriptPid
        mainPid = $beforeScreenshotSnap.mainPid
        autojs6Pid = $beforeScreenshotSnap.autojs6Pid
        mcpEnginesCount = $beforeScreenshotSnap.mcpEnginesCount
        accessibilityEnabled = $beforeScreenshotSnap.accessibilityEnabled
        botjsEnabled = $beforeScreenshotSnap.accessibility.botjsEnabled
        botjsBound = $beforeScreenshotSnap.accessibility.botjsBound
        autojs6Enabled = $beforeScreenshotSnap.accessibility.autojs6Enabled
        autojs6Bound = $beforeScreenshotSnap.accessibility.autojs6Bound
    }
    afterScreenshot = if ($afterScreenshotSnap) {
        [ordered]@{
            snapshotSource = 'after_t2'
            virtualDisplayCount = $afterScreenshotSnap.display.virtualDisplayCount
            virtualDisplayIds = $afterScreenshotSnap.display.virtualDisplayIds
            scriptPid = $afterScreenshotSnap.scriptPid
            mainPid = $afterScreenshotSnap.mainPid
            autojs6Pid = $afterScreenshotSnap.autojs6Pid
            mcpEnginesCount = $afterScreenshotSnap.mcpEnginesCount
            accessibilityEnabled = $afterScreenshotSnap.accessibilityEnabled
            botjsEnabled = $afterScreenshotSnap.accessibility.botjsEnabled
            botjsBound = $afterScreenshotSnap.accessibility.botjsBound
            autojs6Enabled = $afterScreenshotSnap.accessibility.autojs6Enabled
            autojs6Bound = $afterScreenshotSnap.accessibility.autojs6Bound
        }
    } else { $null }
    comparison = $comparison
    note = 'Read-only observations only; no cleanup or stop/kill was invoked. Any VirtualDisplay count/ID change is recorded as an observed fact only and is not attributed as a causal effect of Accessibility Screenshot because existing screen-capture VirtualDisplay entries may come from another backend.'
}
Save-JsonFile 't3_host_observation.json' $t3

# ---- 6. Host summary ----
$finishedAt = (Get-Date).ToString('o')
$summary = [ordered]@{
    test = 'phase_2b_2_3_4_d1_module_api_single_frame'
    run = $RunName
    startedAt = $startedAt
    finishedAt = $finishedAt
    strictBoundary = [ordered]@{
        t0StaticAuditReused = $true
        t0VersionConfirmed = $versionMatches
        singleT2Allowed = $true
        t2Invoked = $t2Attempted
        takeScreenshotCallCountKnownFromT2 = if ($t2Result -and $t2Result.screenshot) { $t2Result.screenshot.callCount } else { 0 }
        stoppedAnyEngine = $false
        killedAnyProcess = $false
        usedAdbSettingsWrite = $false
        usedAdbScreencap = $false
        calledMediaProjection = $false
        calledRequestScreenCapture = $false
        calledEnableService = $false
        calledRequiresServiceDirectly = $false
        calledClearCache = $false
        calledGetServiceAsync = $false
        modifiedFormalCode = $false
        note = 'The module-level public takeScreenshot API internally invokes its own requiresService(); the agent did not call requiresService directly.'
    }
    systemSerial = $Serial
    adbDevices = $adbDevices
    t0 = [ordered]@{
        reusedReference = 't0_reused_reference.json'
        versionConfirm = $versionConfirm
    }
    snapshots = [ordered]@{
        beforeT1 = $snapBeforeT1
        afterT1 = $snapAfterT1
        afterT2 = $snapAfterT2
    }
    t1 = $t1Summary
    gate = [ordered]@{
        t2Allowed = $t2Allowed
        reasons = $gateReasons
        t1ResultPath = 't1_module_api_preflight.result.json'
    }
    t2 = $t2Summary
    t3 = $t3
    t4 = [ordered]@{
        status = if ($t2Attempted) { if ($t2Wait.naturalExit) { 'NATURAL_EXIT_PASS' } else { 'BLOCKED_HANG_OR_NOT_NATURAL' } } else { 'NOT TESTED — T2 not executed; no screenshot engine to exit' }
        t1NaturalExit = $t1Wait.naturalExit
        t1Hang = $t1Wait.hang
        t2NaturalExit = if ($t2Wait) { $t2Wait.naturalExit } else { $null }
        t2Hang = if ($t2Wait) { $t2Wait.hang } else { $null }
        manualStopUsed = $false
    }
    evidenceFiles = @(
        't0_reused_reference.json', 't0_version_confirm.json',
        'version_dumpsys_package_filtered.txt', 'version_pm_path.txt', 'version_apk_stat.txt', 'version_apk_sha256.txt',
        'adb_devices.txt',
        'before_t1_secure_accessibility_settings.txt', 'before_t1_dumpsys_accessibility.txt', 'before_t1_dumpsys_display_virtual.txt', 'before_t1_ps.txt', 'before_t1_dumpsys_activity_relevant.txt', 'before_t1_mcp_engines.json',
        'push_t1.txt', 'mcp_t1_preflight.json', 'mcp_engines_after_t1.json', 'pull_t1_result.txt',
        't1_module_api_preflight.result.json', 't1_host_summary.json',
        'after_t1_secure_accessibility_settings.txt', 'after_t1_dumpsys_accessibility.txt', 'after_t1_dumpsys_display_virtual.txt', 'after_t1_ps.txt', 'after_t1_dumpsys_activity_relevant.txt', 'after_t1_mcp_engines.json',
        't2_host_summary.json', 't3_host_observation.json'
    )
}
if ($t2Attempted) {
    $summary.evidenceFiles += @('push_t2.txt', 'mcp_t2_single_frame.json', 'mcp_engines_after_t2.json', 'pull_t2_result.txt', 'pull_t2_pending.txt', 'pull_png_metadata_only.txt', 't2_png_host_verification.json')
    if ($t2ResultPulled) { $summary.evidenceFiles += @('t2_module_api_single_frame.result.json') }
    if ($t2PendingPulled) { $summary.evidenceFiles += @('t2_module_api_single_frame.pending.json') }
    if ($snapAfterT2) {
        $summary.evidenceFiles += @('after_t2_secure_accessibility_settings.txt', 'after_t2_dumpsys_accessibility.txt', 'after_t2_dumpsys_display_virtual.txt', 'after_t2_ps.txt', 'after_t2_dumpsys_activity_relevant.txt', 'after_t2_mcp_engines.json')
    }
}
Save-JsonFile 'host_summary.json' $summary

Write-Output ("DONE {0} t1Status={1} t1Exec={2} t1Enabled={3} t1ServicePresent={4} moduleTakeScreenshot={5} writeImageSync={6} readImageSync={7} t1AllPassed={8} t1Hang={9} gateT2Allowed={10} t2Attempted={11} screenshotCallCount={12}" -f `
    $RunName, $t1McpStatus, $t1ExecutionId, $t1EnabledValue, $t1ServicePresent, $t1ModuleTakeScreenshotType, $t1WriteImageSyncType, $t1ReadImageSyncType, $t1PreconditionsPassed, $t1Wait.hang, $t2Allowed, $t2Attempted, $summary.strictBoundary.takeScreenshotCallCountKnownFromT2)
if (-not $t2Allowed) { Write-Output ("GATE_REASONS: " + ($gateReasons -join ' | ')) }
if ($t2Attempted) { Write-Output ("T2 status=" + $t2McpStatus + " exec=" + $t2ExecutionId + " screenshot=" + $summary.t2.screenshotAttempted + " resolved=" + $summary.t2.screenshotResolved + " imageValid=" + $summary.t2.imageValid + " pngSaved=" + $summary.t2.pngSaved + " rereadSuccess=" + $summary.t2.rereadSuccess) }