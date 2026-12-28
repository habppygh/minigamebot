param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [int]$T2TimeoutMs = 15000
)

# Phase 2B.2.3.2 — read-only validation after the user manually enabled Bot.js's
# accessibility service.
#
# Boundary:
# - Read-only ADB collection (settings/dumpsys/ps).
# - Exactly one independent read-only Node T2 script execution via MCP.
# - NO takeScreenshot / requestScreenCapture / MediaProjection / enableService /
#   requiresService / clearCache / getServiceAsync.
# - NO ADB settings writes, service enable/disable/restart, Bot.js/OS restart,
#   kill, engines.stop, or engines.stopAll; no screenshot even if the script hangs.
# - If the script hangs, record and mark BLOCKED; do not stop/kill/retry.

$ErrorActionPreference = 'Stop'
$diagRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/recovery_verification'
$deviceOut = "$deviceRoot/out"
$evidence = Join-Path $diagRoot "evidence\$RunName"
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
    $Object | ConvertTo-Json -Depth 16 | Set-Content -Encoding utf8 -Path $p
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

function Get-DumpsysAccessibilitySummary([string[]]$Lines) {
    $enabled = @()
    $bound = @()
    $binding = @()
    $crashed = @()
    $clients = @()
    foreach ($line in $Lines) {
        $t = $line.Trim()
        if ($t -match '^Enabled services:') { $enabled += $t }
        elseif ($t -match '^Bound services:') { $bound += $t }
        elseif ($t -match '^Service\[label=') { $bound += $t }
        elseif ($t -match '^Binding services:') { $binding += $t }
        elseif ($t -match '^Crashed services:') { $crashed += $t }
        elseif ($t -match '^Registered clients:') { $clients += $t }
    }
    return [ordered]@{
        enabledServicesLines = $enabled
        boundServicesLines = $bound
        bindingServicesLines = $binding
        crashedServicesLines = $crashed
        registeredClientsLines = $clients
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

$startedAt = (Get-Date).ToString('o')

# --- 1. T1: Android system read-only collection (before T2) ---
$adbDevices = Invoke-Adb @('devices', '-l')
Save-TextFile 'adb_devices.txt' $adbDevices

$enabledServices = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim()
$accessibilityEnabled = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()
Save-TextFile 'secure_accessibility_settings.txt' @(
    ('enabled_accessibility_services=' + $enabledServices),
    ('accessibility_enabled=' + $accessibilityEnabled)
)

$dumpsysAccessibilityBeforeLines = Invoke-Adb @('shell', 'dumpsys', 'accessibility')
$dumpsysAccessibilityBeforeText = ($dumpsysAccessibilityBeforeLines -join "`n")
Save-TextFile 'dumpsys_accessibility.txt' $dumpsysAccessibilityBeforeLines
$accessibilityBeforeSummary = Get-DumpsysAccessibilitySummary $dumpsysAccessibilityBeforeLines

$psBeforeAll = Invoke-Adb @('shell', 'ps', '-A')
$psBeforeFiltered = @($psBeforeAll | Where-Object { $_ -match 'org\.botjs\.app|org\.autojs\.autojs6' })
Save-TextFile 'ps_before.txt' $psBeforeFiltered
$processesBefore = @(Get-FilteredProcesses $psBeforeFiltered)

$activityBeforeAll = Invoke-Adb @('shell', 'dumpsys', 'activity', 'processes')
$activityBeforeRel = @($activityBeforeAll | Where-Object {
    $_ -match 'SelectToSpeakService|AccessibilityServiceUsher|org\.botjs\.app:script|McpService|FloatyService|org\.botjs\.app:remote|org\.autojs\.autojs6'
} | Select-Object -First 120)
Save-TextFile 'dumpsys_activity_processes_relevant.txt' $activityBeforeRel
$connectionsBefore = @(Get-ActivityConnectionLines $activityBeforeRel)

# --- 2. T3 before-state: MCP engines ---
$enginesBefore = Get-EnginesList
Save-JsonFile 'mcp_engines_before.json' $enginesBefore
$enginesBeforeCount = if ($enginesBefore -and $enginesBefore.count -ne $null) { [int]$enginesBefore.count } else { -1 }

# --- 3. Push and run T2 exactly once (no retry, no stop/kill) ---
$t2ScriptLocal = Join-Path $diagRoot 't2_runtime_readonly.node.js'
$mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot, $deviceOut)
$pushOut = Invoke-Adb @('push', $t2ScriptLocal, "$deviceRoot/t2_runtime_readonly.node.js")
Save-TextFile 'push_t2.txt' @($pushOut)

$runStartedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$mcpRun = $null
$mcpRunError = $null
try {
    $sRun = Mcp-Init -ClientName 'probe'
    $rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{
        op = 'run_file';
        path = "$deviceRoot/t2_runtime_readonly.node.js";
        timeoutMs = $T2TimeoutMs
    } -TimeoutSec ([int]($T2TimeoutMs / 1000) + 25)
    $mcpRun = Unwrap-McpResult $rRun
} catch {
    $mcpRunError = $_.Exception.Message
    $mcpRun = [ordered]@{ error = $mcpRunError }
}
$runFinishedMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Save-JsonFile 'mcp_t2_runtime_readonly.json' $mcpRun

$mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
$executionId = if ($mcpRun -and $mcpRun.executionId -ne $null) { $mcpRun.executionId } else { $null }

# Wait for natural exit; do not call engines.stop/stopAll or kill.
$enginesAfter = $null
$enginesAfterCount = -1
$naturalExit = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    $enginesAfter = Get-EnginesList
    $enginesAfterCount = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
    if ($mcpStatus -eq 'finished' -and $enginesAfterCount -eq $enginesBeforeCount) { $naturalExit = $true; break }
}
Save-JsonFile 'mcp_engines_after.json' $enginesAfter
$hang = -not $naturalExit

# --- 4. Pull T2 result (no rerun) ---
$localT2 = Join-Path $evidence 't2_runtime_readonly.result.json'
if (Test-Path -LiteralPath $localT2) { Remove-Item -LiteralPath $localT2 -Force }
$pullOut = & $Adb -s $Serial pull "$deviceOut/t2_runtime_readonly.result.json" $localT2 2>&1
Save-TextFile 'pull_t2.txt' @($pullOut | ForEach-Object { "$_" })
$t2Result = $null
if (Test-Path -LiteralPath $localT2) {
    try { $t2Result = Get-Content -Raw -Encoding utf8 -LiteralPath $localT2 | ConvertFrom-Json } catch {}
}

# --- 5. T1 after snapshot + T3 after processes ---
$enabledServicesAfter = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim()
$accessibilityEnabledAfter = ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()
Save-TextFile 'secure_accessibility_settings_after.txt' @(
    ('enabled_accessibility_services=' + $enabledServicesAfter),
    ('accessibility_enabled=' + $accessibilityEnabledAfter)
)

$dumpsysAccessibilityAfterLines = Invoke-Adb @('shell', 'dumpsys', 'accessibility')
Save-TextFile 'dumpsys_accessibility_after.txt' $dumpsysAccessibilityAfterLines
$accessibilityAfterSummary = Get-DumpsysAccessibilitySummary $dumpsysAccessibilityAfterLines

$psAfterAll = Invoke-Adb @('shell', 'ps', '-A')
$psAfterFiltered = @($psAfterAll | Where-Object { $_ -match 'org\.botjs\.app|org\.autojs\.autojs6' })
Save-TextFile 'ps_after.txt' $psAfterFiltered
$processesAfter = @(Get-FilteredProcesses $psAfterFiltered)

$activityAfterAll = Invoke-Adb @('shell', 'dumpsys', 'activity', 'processes')
$activityAfterRel = @($activityAfterAll | Where-Object {
    $_ -match 'SelectToSpeakService|AccessibilityServiceUsher|org\.botjs\.app:script|McpService|FloatyService|org\.botjs\.app:remote|org\.autojs\.autojs6'
} | Select-Object -First 120)
Save-TextFile 'dumpsys_activity_processes_relevant_after.txt' $activityAfterRel
$connectionsAfter = @(Get-ActivityConnectionLines $activityAfterRel)

# --- 6. T3/T4 comparisons ---
$scriptPidBefore = Get-PidByName $processesBefore 'org.botjs.app:script'
$scriptPidAfter = Get-PidByName $processesAfter 'org.botjs.app:script'
$mainPidBefore = Get-PidByName $processesBefore 'org.botjs.app'
$mainPidAfter = Get-PidByName $processesAfter 'org.botjs.app'
$autojsPidBefore = Get-PidByName $processesBefore 'org.autojs.autojs6'
$autojsPidAfter = Get-PidByName $processesAfter 'org.autojs.autojs6'

$pidChanges = @()
foreach ($name in @('org.botjs.app', 'org.botjs.app:script', 'org.autojs.autojs6')) {
    $b = Get-PidByName $processesBefore $name
    $a = Get-PidByName $processesAfter $name
    if ($b -ne $a) { $pidChanges += [ordered]@{ name = $name; before = $b; after = $a } }
}
$unexpectedProcessRestart = ($pidChanges.Count -gt 0)

$nodePid = $null
$androidPid = $null
$engineId = $null
$enabledType = $null
$enabledValue = $null
$serviceIsNull = $null
$serviceIsUndefined = $null
$serviceType = $null
$servicePresent = $null
$serviceConstructor = $null
$t2ErrorsCount = $null
$t2ErrorOccurred = $null
if ($t2Result) {
    $nodePid = if ($t2Result.runtime) { $t2Result.runtime.processPid } else { $null }
    $androidPid = if ($t2Result.runtime -and $t2Result.runtime.androidProcess) { $t2Result.runtime.androidProcess.pid } else { $null }
    $engineId = if ($t2Result.runtime -and $t2Result.runtime.myEngine) { $t2Result.runtime.myEngine.id } else { $null }
    $enabledType = if ($t2Result.instance -and $t2Result.instance.enabled) { $t2Result.instance.enabled.typeOf } else { $null }
    $enabledValue = if ($t2Result.instance -and $t2Result.instance.enabled) { $t2Result.instance.enabled.value } else { $null }
    $serviceIsNull = if ($t2Result.instance -and $t2Result.instance.service) { $t2Result.instance.service.isNull } else { $null }
    $serviceIsUndefined = if ($t2Result.instance -and $t2Result.instance.service) { $t2Result.instance.service.isUndefined } else { $null }
    $serviceType = if ($t2Result.instance -and $t2Result.instance.service) { $t2Result.instance.service.typeOf } else { $null }
    $servicePresent = if ($t2Result.instance -and $t2Result.instance.service) { $t2Result.instance.service.present } else { $null }
    $serviceConstructor = if ($t2Result.instance -and $t2Result.instance.service) { $t2Result.instance.service.constructorName } else { $null }
    $t2ErrorsCount = if ($null -ne $t2Result.errors) { @($t2Result.errors).Count } else { $null }
    $t2ErrorOccurred = $t2Result.errorOccurred
}

$nodePidStr = if ($nodePid -ne $null) { [string]$nodePid } else { $null }
$androidPidStr = if ($androidPid -ne $null) { [string]$androidPid } else { $null }
$engineIdStr = if ($engineId -ne $null) { [string]$engineId } else { $null }
$execIdStr = if ($executionId -ne $null) { [string]$executionId } else { $null }
$nodePidMatchesHost = ($nodePidStr -ne $null -and ($nodePidStr -eq $scriptPidAfter -or $nodePidStr -eq $scriptPidBefore))
$androidPidMatchesHost = ($androidPidStr -ne $null -and ($androidPidStr -eq $scriptPidAfter -or $androidPidStr -eq $scriptPidBefore))
$engineIdMatchesExecutionId = ($engineIdStr -ne $null -and $execIdStr -ne $null -and $engineIdStr -eq $execIdStr)

$finishedAt = (Get-Date).ToString('o')
$summary = [ordered]@{
    test = 'phase_2b_2_3_2_recovery_verification'
    run = $RunName
    startedAt = $startedAt
    finishedAt = $finishedAt
    readOnly = $true
    forbiddenActions = [ordered]@{
        takeScreenshot = $false
        requestScreenCapture = $false
        mediaProjection = $false
        enableService = $false
        requiresService = $false
        clearCache = $false
        getServiceAsync = $false
        adbSettingsWrite = $false
        accessibilityServiceToggleOrRestart = $false
        botjsOrOsRestart = $false
        processKill = $false
        enginesStop = $false
        enginesStopAll = $false
        createdOrStoppedOtherContexts = $false
        adbScreenshot = $false
    }
    system = [ordered]@{
        serial = $Serial
        adbDevices = $adbDevices
        accessibilityEnabled = $accessibilityEnabled
        enabledAccessibilityServices = $enabledServices
        accessibilityEnabledAfter = $accessibilityEnabledAfter
        enabledAccessibilityServicesAfter = $enabledServicesAfter
        enabledServicesLines = $accessibilityBeforeSummary.enabledServicesLines
        boundServicesLines = $accessibilityBeforeSummary.boundServicesLines
        bindingServicesLines = $accessibilityBeforeSummary.bindingServicesLines
        crashedServicesLines = $accessibilityBeforeSummary.crashedServicesLines
        registeredClientsLines = $accessibilityBeforeSummary.registeredClientsLines
        enabledServicesLinesAfter = $accessibilityAfterSummary.enabledServicesLines
        boundServicesLinesAfter = $accessibilityAfterSummary.boundServicesLines
        bindingServicesLinesAfter = $accessibilityAfterSummary.bindingServicesLines
        crashedServicesLinesAfter = $accessibilityAfterSummary.crashedServicesLines
        activityConnectionRecords = $connectionsBefore
        activityConnectionRecordsAfter = $connectionsAfter
    }
    processesBefore = $processesBefore
    processesAfter = $processesAfter
    enginesBefore = $enginesBefore
    enginesAfter = $enginesAfter
    t2 = [ordered]@{
        executionId = $executionId
        mcpStatus = $mcpStatus
        mcpError = $mcpRunError
        mcpDurationMs = if ($mcpRun) { $mcpRun.durationMs } else { $null }
        wallMs = ($runFinishedMs - $runStartedMs)
        naturalExit = $naturalExit
        hang = $hang
        enginesBeforeCount = $enginesBeforeCount
        enginesAfterCount = $enginesAfterCount
        resultPulled = (Test-Path -LiteralPath $localT2)
        runtimeProcessPid = $nodePid
        androidProcessPid = $androidPid
        engineId = $engineId
        enabledType = $enabledType
        enabledValue = $enabledValue
        serviceIsNull = $serviceIsNull
        serviceIsUndefined = $serviceIsUndefined
        serviceType = $serviceType
        servicePresent = $servicePresent
        serviceConstructor = $serviceConstructor
        errorOccurred = $t2ErrorOccurred
        errorsCount = $t2ErrorsCount
        nodePidMatchesHostScriptProcess = $nodePidMatchesHost
        androidPidMatchesHostScriptProcess = $androidPidMatchesHost
        engineIdMatchesExecutionId = $engineIdMatchesExecutionId
    }
    t3 = [ordered]@{
        scriptPidBefore = $scriptPidBefore
        scriptPidAfter = $scriptPidAfter
        mainPidBefore = $mainPidBefore
        mainPidAfter = $mainPidAfter
        autojs6PidBefore = $autojsPidBefore
        autojs6PidAfter = $autojsPidAfter
        pidChanges = $pidChanges
        unexpectedProcessRestart = $unexpectedProcessRestart
        note = 'Scanned one new executionId for this diagnostic; it is a new execution instance and is not claimed to be the prior executionId 21.'
    }
    t4 = [ordered]@{
        naturalExit = $naturalExit
        manualStopUsed = $false
        hang = $hang
        enginesRestored = ($enginesAfterCount -eq $enginesBeforeCount -and $enginesAfterCount -ge 0)
        finalMcpStatus = $mcpStatus
    }
    evidenceFiles = @(
        'adb_devices.txt', 'secure_accessibility_settings.txt', 'secure_accessibility_settings_after.txt',
        'dumpsys_accessibility.txt', 'dumpsys_accessibility_after.txt',
        'ps_before.txt', 'ps_after.txt',
        'dumpsys_activity_processes_relevant.txt', 'dumpsys_activity_processes_relevant_after.txt',
        'mcp_engines_before.json', 'push_t2.txt', 'mcp_t2_runtime_readonly.json',
        'mcp_engines_after.json', 'pull_t2.txt', 't2_runtime_readonly.result.json'
    )
}
Save-JsonFile 'host_summary.json' $summary

Write-Output ("DONE {0} t2Status={1} executionId={2} naturalExit={3} enabled={4}({5}) serviceIsNull={6} serviceType={7} servicePresent={8} nodePid={9} hostPidBefore={10} hostPidAfter={11} engineId={12} engineIdMatch={13} pidMatch={14}" -f `
    $RunName, $mcpStatus, $executionId, $naturalExit, $enabledValue, $enabledType, $serviceIsNull, $serviceType, $servicePresent, `
    $nodePid, $scriptPidBefore, $scriptPidAfter, $engineId, $engineIdMatchesExecutionId, $nodePidMatchesHost)
Write-Output ("Bound(before): " + (($summary.system.boundServicesLines) -join ' | '))
Write-Output ("Bound(after): " + (($summary.system.boundServicesLinesAfter) -join ' | '))