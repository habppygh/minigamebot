param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [int]$T2TimeoutMs = 15000
)

# Phase 2B.2.3.1 — read-only host runner for accessibility service binding diagnostic.
# Boundary:
# - Read-only device collection + one independent Node T2 diagnostic script via MCP.
# - NO takeScreenshot / requestScreenCapture / MediaProjection / enableService /
#   clearCache / requiresService calls.
# - NO settings changes, service toggle/restart, botjs restart, kill, stopAll, or
#   engines.stop (this script waits for natural exit only).
# - If the script unexpectedly stalls, capture an ADB diagnostic screenshot first
#   (host-side screencap only) and record non-natural exit without killing processes.

$ErrorActionPreference = 'Stop'
$diagRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic'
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
    $Object | ConvertTo-Json -Depth 14 | Set-Content -Encoding utf8 -Path $p
}

function Get-EnginesList {
    try {
        $s = Mcp-Init -ClientName 'probe'
        $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'list' } -TimeoutSec 20
        $sc = $null
        if ($r -and $r.result) {
            if ($r.result.structuredContent) { $sc = $r.result.structuredContent }
            elseif ($r.result.content -and $r.result.content.Count -gt 0) {
                try { $sc = $r.result.content[0].text | ConvertFrom-Json } catch { $sc = $r.result }
            } else { $sc = $r.result }
        } elseif ($r -and $r.content) {
            try { $sc = $r.content[0].text | ConvertFrom-Json } catch { $sc = $r }
        } else { $sc = $r }
        return $sc
    } catch {
        return @{ error = $_.Exception.Message }
    }
}

function Invoke-McpToolCapture([string]$ToolName, [hashtable]$Arguments, [string]$OutFile, [int]$TimeoutSec = 20) {
    try {
        $s = Mcp-Init -ClientName 'probe'
        $r = Mcp-Tool -Session $s -Name $ToolName -Arguments $Arguments -TimeoutSec $TimeoutSec
        $sc = $null
        if ($r -and $r.result) {
            if ($r.result.structuredContent) { $sc = $r.result.structuredContent }
            elseif ($r.result.content -and $r.result.content.Count -gt 0) {
                try { $sc = $r.result.content[0].text | ConvertFrom-Json } catch { $sc = $r.result }
            } else { $sc = $r.result }
        } elseif ($r -and $r.content) {
            try { $sc = $r.content[0].text | ConvertFrom-Json } catch { $sc = $r }
        } else { $sc = $r }
        Save-JsonFile $OutFile $sc
        return $sc
    } catch {
        $errObj = [ordered]@{ error = $_.Exception.Message; tool = $ToolName }
        Save-JsonFile $OutFile $errObj
        return $errObj
    }
}

$startedAt = (Get-Date).ToString('o')

# --- 1. Host-side read-only device collection (T3) ---
$adbDevices = Invoke-Adb @('devices', '-l')
Save-TextFile 'adb_devices.txt' $adbDevices

$enabledServices = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n"
$accessibilityEnabled = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n"
Save-TextFile 'secure_accessibility_settings.txt' @(
    ('enabled_accessibility_services=' + $enabledServices.Trim()),
    ('accessibility_enabled=' + $accessibilityEnabled.Trim())
)

$dumpsysAccessibilityText = (Invoke-Adb @('shell', 'dumpsys', 'accessibility')) -join "`n"
Save-TextFile 'dumpsys_accessibility.txt' @($dumpsysAccessibilityText)

$psAll = Invoke-Adb @('shell', 'ps', '-A')
$psRelevant = @($psAll | Where-Object { $_ -match 'org\.botjs\.app|org\.autojs\.autojs6|shuzhi' })
Save-TextFile 'ps_relevant.txt' $psRelevant

$activityProcessesAll = Invoke-Adb @('shell', 'dumpsys', 'activity', 'processes')
$activityProcessesRelevant = @($activityProcessesAll | Where-Object {
    $_ -match 'SelectToSpeakService|AccessibilityServiceUsher|org\.botjs\.app:script|McpService|FloatyService|org\.botjs\.app:remote|org\.autojs\.autojs6'
} | Select-Object -First 80)
Save-TextFile 'dumpsys_activity_processes_relevant.txt' $activityProcessesRelevant

$pkgBotjs = Invoke-Adb @('shell', 'dumpsys', 'package', 'org.botjs.app')
$pkgBotjsRelevant = @($pkgBotjs | Where-Object {
    $_ -match 'versionName=|versionCode=|SelectToSpeakService|BIND_ACCESSIBILITY_SERVICE|McpService|android\.accessibilityservice\.AccessibilityService'
} | Select-Object -First 120)
Save-TextFile 'dumpsys_package_botjs_relevant.txt' $pkgBotjsRelevant

$pkgAutojs6 = Invoke-Adb @('shell', 'dumpsys', 'package', 'org.autojs.autojs6')
$pkgAutojs6Relevant = @($pkgAutojs6 | Where-Object {
    $_ -match 'versionName=|versionCode=|AccessibilityServiceUsher|BIND_ACCESSIBILITY_SERVICE|android\.accessibilityservice\.AccessibilityService'
} | Select-Object -First 120)
Save-TextFile 'dumpsys_package_autojs6_relevant.txt' $pkgAutojs6Relevant

$deviceInfo = @(
    'ro.build.version.release=' + ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')) -join ''),
    'ro.build.version.sdk=' + ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk')) -join ''),
    'wm_size=' + ((Invoke-Adb @('shell', 'wm', 'size')) -join ' '),
    'wm_density=' + ((Invoke-Adb @('shell', 'wm', 'density')) -join ' ')
)
Save-TextFile 'device_info.txt' $deviceInfo

# Parse selected system facts from the captured read-only text.
$boundServicesLines = @($dumpsysAccessibilityText -split "`n" | Where-Object { $_ -match '^\s*Bound services:' } | ForEach-Object { $_.Trim() })
$enabledServicesLines = @($dumpsysAccessibilityText -split "`n" | Where-Object { $_ -match '^\s*Enabled services:' } | ForEach-Object { $_.Trim() })
$bindingServicesLines = @($dumpsysAccessibilityText -split "`n" | Where-Object { $_ -match '^\s*Binding services:' } | ForEach-Object { $_.Trim() })
$crashedServicesLines = @($dumpsysAccessibilityText -split "`n" | Where-Object { $_ -match '^\s*Crashed services:' } | ForEach-Object { $_.Trim() })
$registeredClientsLines = @($dumpsysAccessibilityText -split "`n" | Where-Object { $_ -match '^\s*Registered clients:' -or $_ -match '^\s*\[org\.botjs\.app\]' } | ForEach-Object { $_.Trim() })

$processes = @()
foreach ($line in $psRelevant) {
    $t = $line.Trim()
    if ($t -match 'org\.botjs\.app|org\.autojs\.autojs6|shuzhi') {
        $parts = $t -split '\s+'
        $pidVal = if ($parts.Count -ge 2) { $parts[1] } else { $null }
        $procName = $parts[-1]
        $processes += [ordered]@{ raw = $t; pid = $pidVal; name = $procName }
    }
}

# --- 2. MCP read-only before state ---
$enginesBefore = Get-EnginesList
Save-JsonFile 'mcp_engines_before.json' $enginesBefore

$mcpAccessibilityStatusBefore = Invoke-McpToolCapture 'accessibility' @{ op = 'status' } 'mcp_accessibility_status_before.json' 20

# --- 3. Push T2 script and run via MCP (read-only; no stop/kill) ---
$t2ScriptLocal = Join-Path $diagRoot 't2_runtime_readonly.node.js'
$mkdirOut = Invoke-Adb @('shell', 'mkdir', '-p', $deviceRoot, $deviceOut)
$pushOut = Invoke-Adb @('push', $t2ScriptLocal, "$deviceRoot/t2_runtime_readonly.node.js")
Save-TextFile 'push_t2.txt' @($pushOut)

$sRun = Mcp-Init -ClientName 'probe'
$rRun = Mcp-Tool -Session $sRun -Name 'engines' -Arguments @{
    op = 'run_file';
    path = "$deviceRoot/t2_runtime_readonly.node.js";
    timeoutMs = $T2TimeoutMs
} -TimeoutSec ([int]($T2TimeoutMs / 1000) + 25)
$mcpRun = $null
if ($rRun -and $rRun.result) {
    if ($rRun.result.structuredContent) { $mcpRun = $rRun.result.structuredContent }
    elseif ($rRun.result.content -and $rRun.result.content.Count -gt 0) {
        try { $mcpRun = $rRun.result.content[0].text | ConvertFrom-Json } catch { $mcpRun = $rRun.result }
    } else { $mcpRun = $rRun.result }
} elseif ($rRun -and $rRun.content) {
    try { $mcpRun = $rRun.content[0].text | ConvertFrom-Json } catch { $mcpRun = $rRun }
} else { $mcpRun = $rRun }
Save-JsonFile 'mcp_t2_runtime_readonly.json' $mcpRun

$mcpStatus = if ($mcpRun -and $mcpRun.status) { [string]$mcpRun.status } else { 'unknown' }
$executionId = if ($mcpRun -and $mcpRun.executionId -ne $null) { $mcpRun.executionId } else { $null }

# Wait for natural exit only; do not call engines.stop/stopAll or kill process.
$enginesAfter = $null
$naturalExit = $false
$enginesAfterCount = -1
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    $enginesAfter = Get-EnginesList
    $count = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
    $enginesAfterCount = $count
    if ($mcpStatus -eq 'finished' -and $count -eq 0) { $naturalExit = $true; break }
}
Save-JsonFile 'mcp_engines_after.json' $enginesAfter

$stuckScreenshot = $null
if (-not $naturalExit) {
    # User preference: if stuck, first take an ADB diagnostic screenshot to see UI.
    $devicePng = '/sdcard/accessibility_binding_diag_stuck.png'
    $localPng = Join-Path $evidence 'adb_screenshot_stuck.png'
    Invoke-Adb @('shell', 'screencap', '-p', $devicePng) | Out-Null
    & $Adb -s $Serial pull $devicePng $localPng 2>&1 | Out-Null
    Invoke-Adb @('shell', 'rm', '-f', $devicePng) | Out-Null
    if (Test-Path -LiteralPath $localPng) { $stuckScreenshot = 'adb_screenshot_stuck.png' }
}

# --- 4. Pull T2 result and capture post state ---
$localT2 = Join-Path $evidence 't2_runtime_readonly.result.json'
& $Adb -s $Serial pull "$deviceOut/t2_runtime_readonly.result.json" $localT2 2>&1 | Out-Null
$t2Result = $null
if (Test-Path -LiteralPath $localT2) {
    try { $t2Result = Get-Content -Raw -Encoding utf8 -LiteralPath $localT2 | ConvertFrom-Json } catch {}
}

$mcpAccessibilityStatusAfter = Invoke-McpToolCapture 'accessibility' @{ op = 'status' } 'mcp_accessibility_status_after.json' 20

$finishedAt = (Get-Date).ToString('o')
$summary = [ordered]@{
    diagnostic = 'phase-2b-2-3-1-accessibility-binding-diagnostic'
    run = $RunName
    startedAt = $startedAt
    finishedAt = $finishedAt
    readOnly = $true
    forbiddenActions = [ordered]@{
        takeScreenshot = $false
        requestScreenCapture = $false
        mediaProjection = $false
        enableService = $false
        clearCache = $false
        requiresServiceCalled = $false
        systemSettingsWrite = $false
        accessibilityServiceToggle = $false
        botjsRestart = $false
        processKill = $false
        enginesStop = $false
        enginesStopAll = $false
    }
    device = [ordered]@{
        serial = $Serial
        adbDevices = $adbDevices
        enabledAccessibilityServices = $enabledServices.Trim()
        accessibilityEnabled = $accessibilityEnabled.Trim()
        boundServicesLines = $boundServicesLines
        enabledServicesLines = $enabledServicesLines
        bindingServicesLines = $bindingServicesLines
        crashedServicesLines = $crashedServicesLines
        registeredClientsLines = $registeredClientsLines
        processes = $processes
        deviceInfo = $deviceInfo
    }
    t2 = [ordered]@{
        executionId = $executionId
        mcpStatus = $mcpStatus
        mcpDurationMs = if ($mcpRun) { $mcpRun.durationMs } else { $null }
        naturalExit = $naturalExit
        enginesAfterCount = $enginesAfterCount
        manualStopUsed = $false
        stuckScreenshot = $stuckScreenshot
        resultPulled = (Test-Path -LiteralPath $localT2)
        resultFile = 't2_runtime_readonly.result.json'
        runtime = if ($t2Result) { $t2Result.runtime } else { $null }
        summary = if ($t2Result) {
            [ordered]@{
                namespaceEnabledRaw = $t2Result.moduleNamespace.enabled_raw
                namespaceServiceRaw = $t2Result.moduleNamespace.service_raw
                namespaceHasOwnEnabled = $t2Result.moduleNamespace.hasOwn_enabled
                namespaceHasOwnService = $t2Result.moduleNamespace.hasOwn_service
                instancePresent = $t2Result.accessibilityInstance.present
                instanceEnabled = $t2Result.accessibilityInstance.enabled
                instanceServicePresent = $t2Result.accessibilityInstance.servicePresent
                instanceRequiresServiceCallable = $t2Result.accessibilityInstance.requiresServiceCallable
                instanceRequiresServiceCalled = $t2Result.accessibilityInstance.requiresServiceCalled
                myEngineId = if ($t2Result.runtime.myEngine) { $t2Result.runtime.myEngine.id } else { $null }
                pid = $t2Result.runtime.pid
            }
        } else { $null }
    }
    mcpAccessibilityStatusBefore = $mcpAccessibilityStatusBefore
    mcpAccessibilityStatusAfter = $mcpAccessibilityStatusAfter
    enginesBefore = $enginesBefore
    enginesAfter = $enginesAfter
    t4OtherRuntimeContext = [ordered]@{
        classification = 'NOT TESTED'
        reason = '未发现已存在的其他合法 Bot.js 脚本运行上下文；未启动、停止或重启任何上下文/服务，仅观察当前唯一 Node 脚本运行环境。'
        enginesBeforeCount = if ($enginesBefore -and $enginesBefore.count -ne $null) { $enginesBefore.count } else { $null }
        enginesAfterCount = $enginesAfterCount
    }
    evidenceFiles = @(
        'adb_devices.txt', 'secure_accessibility_settings.txt', 'dumpsys_accessibility.txt',
        'ps_relevant.txt', 'dumpsys_activity_processes_relevant.txt',
        'dumpsys_package_botjs_relevant.txt', 'dumpsys_package_autojs6_relevant.txt',
        'device_info.txt', 'mcp_engines_before.json', 'mcp_accessibility_status_before.json',
        'push_t2.txt', 'mcp_t2_runtime_readonly.json', 'mcp_engines_after.json',
        't2_runtime_readonly.result.json', 'mcp_accessibility_status_after.json'
    )
}
Save-JsonFile 'host_summary.json' $summary

Write-Output ("DONE {0} t2Status={1} executionId={2} naturalExit={3} instanceEnabled={4} servicePresent={5} namespaceEnabled={6} namespaceService={7}" -f `
    $RunName, $mcpStatus, $executionId, $naturalExit, `
    $summary.t2.summary.instanceEnabled, $summary.t2.summary.instanceServicePresent, `
    $summary.t2.summary.namespaceEnabledRaw.type, $summary.t2.summary.namespaceServiceRaw.type)
Write-Output ("MCP accessibility status before/after: " + (($mcpAccessibilityStatusBefore | ConvertTo-Json -Compress -Depth 5)) + " | " + (($mcpAccessibilityStatusAfter | ConvertTo-Json -Compress -Depth 5)))