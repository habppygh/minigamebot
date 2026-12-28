param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [int]$T1TimeoutMs = 15000,
    [int]$T2TimeoutMs = 45000,
    [int]$T3TimeoutMs = 100000,
    [int[]]$PostExitDelaysSec = @(0, 5, 30)
)

# Phase 2B.2.3 — T4/T6 host runner（只读对照 + MCP 运行测试脚本）。
# - 只 push 本审计目录的测试脚本/辅助模块；
# - 不修改 Provider/main/Phase1/Bot.js APK/MCP 配置，不调用 MediaProjection；
# - 不使用 engines.stopAll()/杀进程伪造自然退出；若异常卡住先 ADB 截图再定向回收并记录为非 PASS；
# - 不清理历史遗留 VirtualDisplay。

$ErrorActionPreference = 'Stop'
$auditRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$deviceRoot = '/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit'
$deviceOut = "$deviceRoot/out"
$evidence = Join-Path $auditRoot "evidence\$RunName"
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$helper = 'D:\botjs\verify\mcp.ps1'
. $helper

function Invoke-Adb([string[]]$Arguments) {
    $out = & $Adb -s $Serial @Arguments 2>&1
    return @($out | ForEach-Object { "$_" })
}

function Get-DisplaySnapshot([string]$Phase, [bool]$SaveFull) {
    $text = (Invoke-Adb @('shell', 'dumpsys', 'display')) -join "`n"
    $prefix = Join-Path $evidence $Phase
    if ($SaveFull) {
        [IO.File]::WriteAllText("$prefix.display.full.txt", $text, (New-Object System.Text.UTF8Encoding($false)))
    }
    $devLines = @($text -split "`n" | Where-Object { $_ -match 'DisplayDeviceInfo\{"org\.autojs\.screen_capture"' })
    $ids = @(
        [regex]::Matches($text, 'DisplayInfo\{"org\.autojs\.screen_capture", displayId (\d+)"') |
            ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object -Unique
    )
    $procLines = Invoke-Adb @('shell', 'ps', '-A')
    $scriptPid = $null
    foreach ($line in $procLines) {
        if ($line -match 'org\.botjs\.app:script\s*$') {
            $parts = $line.Trim() -split '\s+'
            if ($parts.Count -ge 2) { $scriptPid = $parts[1] }
        }
    }
    $refreshMatch = [regex]::Match($text, 'mActiveSfDisplayMode=DisplayMode\{[^}]*refreshRate=([0-9.]+)')
    $snap = [ordered]@{
        phase = $Phase
        at = (Get-Date).ToString('o')
        virtualDisplayDeviceInfoCount = $devLines.Count
        virtualDisplayIds = $ids
        scriptPid = $scriptPid
        activeRefreshRate = if ($refreshMatch.Success) { [double]$refreshMatch.Groups[1].Value } else { $null }
        botjsProcesses = @($procLines | Where-Object { $_ -match 'org\.botjs\.app|org\.autojs\.autojs6' })
    }
    $snap | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 -Path "$prefix.snapshot.json"
    return $snap
}

function Get-EnginesList {
    try {
        $s = Mcp-Init -ClientName 'probe'
        $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'list' } -TimeoutSec 20
        $sc = $r.result.structuredContent
        if (-not $sc) { try { $sc = $r.result.content[0].text | ConvertFrom-Json } catch {} }
        if (-not $sc -and $r.content) { try { $sc = $r.content[0].text | ConvertFrom-Json } catch {} }
        return $sc
    } catch {
        return $null
    }
}

function Invoke-AuditScript([string]$ScriptName, [int]$TimeoutMs, [int]$ToolTimeoutSec) {
    $base = [System.IO.Path]::GetFileNameWithoutExtension([System.IO.Path]::GetFileNameWithoutExtension($ScriptName))
    $s = Mcp-Init -ClientName 'probe'
    $r = Mcp-Tool -Session $s -Name 'engines' -Arguments @{ op = 'run_file'; path = "$deviceRoot/$ScriptName"; timeoutMs = $TimeoutMs } -TimeoutSec $ToolTimeoutSec
    $sc = $null
    if ($r -and $r.result) {
        if ($r.result.structuredContent) { $sc = $r.result.structuredContent }
        elseif ($r.result.content -and $r.result.content.Count -gt 0) {
            try { $sc = $r.result.content[0].text | ConvertFrom-Json } catch { $sc = $r.result }
        } else { $sc = $r.result }
    }
    if (-not $sc) { $sc = $r }
    $sc | ConvertTo-Json -Depth 14 | Set-Content -Encoding utf8 -Path (Join-Path $evidence "mcp_$base.json")

    $status = if ($sc -and $sc.status) { [string]$sc.status } else { 'unknown' }
    $executionId = if ($sc -and $sc.executionId -ne $null) { $sc.executionId } else { $null }

    # 等待自然退出（不主动调用 stop）；若超时仍 running，先按用户要求 ADB 截图，再仅做定向清理并标记失败。
    $enginesAfter = $null
    $naturalExit = $false
    for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Milliseconds 300
        $enginesAfter = Get-EnginesList
        $count = if ($enginesAfter -and $enginesAfter.count -ne $null) { [int]$enginesAfter.count } else { -1 }
        if ($status -eq 'finished' -and $count -eq 0) { $naturalExit = $true; break }
    }
    $manualStopUsed = $false
    $manualStopDetail = $null
    if (-not $naturalExit) {
        $stuckPngLocal = Join-Path $evidence ("adb_screenshot_{0}_stuck.png" -f $base)
        $stuckPngDevice = "/sdcard/accessibility_audit_stuck_$RunName`_$base.png"
        Invoke-Adb @('shell', 'screencap', '-p', $stuckPngDevice) | Out-Null
        & $Adb -s $Serial pull $stuckPngDevice $stuckPngLocal 2>&1 | Out-Null
        Invoke-Adb @('shell', 'rm', '-f', $stuckPngDevice) | Out-Null
        $targetExec = $null
        if ($executionId -ne $null) { $targetExec = $executionId }
        elseif ($enginesAfter -and $enginesAfter.executions -and @($enginesAfter.executions).Count -gt 0) {
            $e0 = @($enginesAfter.executions)[0]
            if ($e0.executionId -ne $null) { $targetExec = $e0.executionId } elseif ($e0.id -ne $null) { $targetExec = $e0.id }
        }
        $stopResp = $null
        if ($targetExec -ne $null) {
            try {
                $s2 = Mcp-Init -ClientName 'probe'
                $sr = Mcp-Tool -Session $s2 -Name 'engines' -Arguments @{ op = 'stop'; executionId = $targetExec } -TimeoutSec 20
                $stopResp = $sr.result.structuredContent
                if (-not $stopResp) { $stopResp = $sr.result }
                $manualStopUsed = $true
            } catch { $stopResp = @{ error = $_.Exception.Message } }
        }
        $manualStopDetail = [ordered]@{
            reason = 'MCP run_file not finished or engine still listed after script'
            screenshotLocal = if (Test-Path -LiteralPath $stuckPngLocal) { "adb_screenshot_${base}_stuck.png" } else { $null }
            targetExecutionId = $targetExec
            stopResponse = $stopResp
            enginesAfter = $enginesAfter
        }
        $manualStopDetail | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 -Path (Join-Path $evidence "manual_recovery_$base.json")
    }

    $localResult = Join-Path $evidence "$base.result.json"
    & $Adb -s $Serial pull "$deviceOut/$base.result.json" $localResult 2>&1 | Out-Null
    $scriptResult = $null
    if (Test-Path -LiteralPath $localResult) {
        try { $scriptResult = Get-Content -Raw -Encoding utf8 $localResult | ConvertFrom-Json } catch {}
    }
    $summary = if ($scriptResult) { $scriptResult.summary } else { $null }
    return [ordered]@{
        script = $ScriptName
        base = $base
        mcpStatus = $status
        executionId = $executionId
        mcpDurationMs = if ($sc) { $sc.durationMs } else { $null }
        naturalExit = $naturalExit
        manualStopUsed = $manualStopUsed
        manualStopDetail = $manualStopDetail
        enginesAfter = $enginesAfter
        resultLocal = if (Test-Path -LiteralPath $localResult) { "$base.result.json" } else { $null }
        summary = $summary
    }
}

$startedAt = (Get-Date).ToString('o')
$pushFiles = @('lib\audit_kit.js', 't1_basic.node.js', 't2_image_validity.node.js', 't3_15fps_stability.node.js', 't5_service_state.node.js')
Invoke-Adb @('shell', "mkdir -p $deviceRoot/lib $deviceRoot/out") | Out-Null
foreach ($rel in $pushFiles) {
    $localFile = Join-Path $auditRoot $rel
    if (-not (Test-Path -LiteralPath $localFile)) { throw "Missing audit file: $localFile" }
    $remote = "$deviceRoot/" + ($rel -replace '\\', '/')
    & $Adb -s $Serial push $localFile $remote | Out-Null
}
Invoke-Adb @('shell', "rm -f $deviceOut/t1_basic.result.json $deviceOut/t1_basic.progress.log $deviceOut/t2_image_validity.result.json $deviceOut/t2_image_validity.progress.log $deviceOut/t3_15fps_stability.result.json $deviceOut/t3_15fps_stability.progress.log $deviceOut/t5_service_state.result.json $deviceOut/t5_service_state.progress.log $deviceOut/t2_frame.png") | Out-Null

$pre = Get-DisplaySnapshot -Phase 'pre' -SaveFull $true
$results = @()

$r1 = Invoke-AuditScript -ScriptName 't1_basic.node.js' -TimeoutMs $T1TimeoutMs -ToolTimeoutSec 40
$results += $r1
$afterT1 = Get-DisplaySnapshot -Phase 'after_t1' -SaveFull $false

$r2 = Invoke-AuditScript -ScriptName 't2_image_validity.node.js' -TimeoutMs $T2TimeoutMs -ToolTimeoutSec 70
$results += $r2
$afterT2 = Get-DisplaySnapshot -Phase 'after_t2' -SaveFull $false

$r3 = Invoke-AuditScript -ScriptName 't3_15fps_stability.node.js' -TimeoutMs $T3TimeoutMs -ToolTimeoutSec 130
$results += $r3
$afterT3 = Get-DisplaySnapshot -Phase 'after_t3_natural_exit' -SaveFull $false

$postExitT0 = Get-Date
$postExitSnapshots = @()
foreach ($delay in $PostExitDelaysSec) {
    $target = $postExitT0.AddSeconds($delay)
    while ((Get-Date) -lt $target) { Start-Sleep -Milliseconds 200 }
    $snap = Get-DisplaySnapshot -Phase ("post_exit_{0}s" -f $delay) -SaveFull:($delay -eq 0 -or $delay -eq ($PostExitDelaysSec | Select-Object -Last 1))
    $eng = Get-EnginesList
    $postExitSnapshots += [ordered]@{
        delaySec = $delay
        snapshot = $snap
        enginesList = $eng
    }
}

# T5 在 T4 资源快照之后执行，作为完整套件的一部分（不创建 VirtualDisplay）。
$r5 = Invoke-AuditScript -ScriptName 't5_service_state.node.js' -TimeoutMs $T1TimeoutMs -ToolTimeoutSec 40
$results += $r5
$afterT5 = Get-DisplaySnapshot -Phase 'after_t5' -SaveFull $false

$baselineIds = @($pre.virtualDisplayIds)
$postCounts = @($postExitSnapshots | ForEach-Object { [ordered]@{ delaySec = $_.delaySec; count = $_.snapshot.virtualDisplayDeviceInfoCount; ids = $_.snapshot.virtualDisplayIds } })
$noNewVirtualDisplay = $true
foreach ($entry in @($afterT1, $afterT2, $afterT3, $afterT5)) {
    $ids = @($entry.virtualDisplayIds)
    $same = ($entry.virtualDisplayDeviceInfoCount -eq $pre.virtualDisplayDeviceInfoCount) -and (($ids -join ',') -eq ($baselineIds -join ','))
    if (-not $same) { $noNewVirtualDisplay = $false }
}
foreach ($p in $postExitSnapshots) {
    $ids = @($p.snapshot.virtualDisplayIds)
    $same = ($p.snapshot.virtualDisplayDeviceInfoCount -eq $pre.virtualDisplayDeviceInfoCount) -and (($ids -join ',') -eq ($baselineIds -join ','))
    if (-not $same) { $noNewVirtualDisplay = $false }
}

$allNaturalExit = $true
foreach ($r in $results) { if (-not $r.naturalExit -or $r.manualStopUsed) { $allNaturalExit = $false } }
$executionIds = @($results | ForEach-Object { $_.executionId })
$screenshotCounts = [ordered]@{
    t1 = if ($r1.summary) { if ($r1.summary.pass) { 1 } else { 0 } } else { 0 }
    t2Success = if ($r2.summary -and $r2.summary.successCount -ne $null) { $r2.summary.successCount } else { 0 }
    t3 = if ($r3.summary -and $r3.summary.screenshotCount -ne $null) { $r3.summary.screenshotCount } else { 0 }
    t5 = if ($r5.summary) { if ($r5.summary.pass) { 1 } else { 0 } } else { 0 }
}
$errorCounts = [ordered]@{
    t1 = if ($r1.summary -and $r1.summary.pass -eq $false -and $r1.summary.error) { 1 } else { 0 }
    t2 = if ($r2.summary -and $r2.summary.failureCount -ne $null) { $r2.summary.failureCount } else { 0 }
    t3 = if ($r3.summary -and $r3.summary.errorCount -ne $null) { $r3.summary.errorCount } else { 0 }
    t5 = if ($r5.summary -and $r5.summary.pass -eq $false -and $r5.summary.callError) { 1 } else { 0 }
}
$verdicts = [ordered]@{
    t1 = if ($r1.summary) { $r1.summary.classification } else { 'ERROR' }
    t2 = if ($r2.summary) { $r2.summary.classification } else { 'ERROR' }
    t3 = if ($r3.summary) { $r3.summary.classification } else { 'ERROR' }
    t5 = if ($r5.summary) { $r5.summary.classification } else { 'ERROR' }
}
$resourceTestsBlocked = @($r1, $r2, $r3 | Where-Object { $_.summary -and $_.summary.classification -eq 'BLOCKED' }).Count -gt 0
if (-not $noNewVirtualDisplay -or -not $allNaturalExit) {
    $verdicts.t4 = 'FAIL'
} elseif ($resourceTestsBlocked) {
    # 未实际调用 takeScreenshot 时，不能把“无新增 VirtualDisplay”当作 D1 资源行为已通过；
    # 只能确认 BLOCKED 控制运行未新增条目且引擎自然退出。
    $verdicts.t4 = 'BLOCKED'
} else {
    $verdicts.t4 = 'PASS'
}
$t4Pass = ($verdicts.t4 -eq 'PASS')
$hostSummary = [ordered]@{
    runName = $RunName
    phase = 'Phase 2B.2.3'
    startedAt = $startedAt
    finishedAt = (Get-Date).ToString('o')
    readOnlyIntent = 'No Provider/main/Phase1/Bot.js APK/MCP config modification; no MediaProjection; no stopAll/kill as PASS'
    deviceRoot = $deviceRoot
    baseline = $pre
    afterSnapshots = [ordered]@{ afterT1 = $afterT1; afterT2 = $afterT2; afterT3 = $afterT3; afterT5 = $afterT5 }
    postExitSnapshots = $postExitSnapshots
    virtualDisplayComparison = [ordered]@{
        baselineCount = $pre.virtualDisplayDeviceInfoCount
        baselineIds = $baselineIds
        postCounts = $postCounts
        afterT5Count = $afterT5.virtualDisplayDeviceInfoCount
        afterT5Ids = $afterT5.virtualDisplayIds
        noNewVirtualDisplay = $noNewVirtualDisplay
    }
    scripts = $results
    allNaturalExit = $allNaturalExit
    manualStopUsed = [bool]($results | Where-Object { $_.manualStopUsed -eq $true } | Select-Object -First 1)
    executionIds = $executionIds
    screenshotCounts = $screenshotCounts
    errorCounts = $errorCounts
    verdicts = $verdicts
    resourceTestsBlocked = $resourceTestsBlocked
    t4Pass = $t4Pass
    t4Note = 'T4 PASS 要求实际执行截图且无新增 VirtualDisplay、引擎自然退出；若 T1/T2/T3 BLOCKED，则只记录控制运行无新增条目，T4 记为 BLOCKED。'
    t6RunRecord = [ordered]@{
        runName = $RunName
        executionIds = $executionIds
        screenshotCounts = $screenshotCounts
        errorCounts = $errorCounts
        allNaturalExit = $allNaturalExit
        virtualDisplayBefore = $pre.virtualDisplayDeviceInfoCount
        virtualDisplayAfter = $postExitSnapshots[-1].snapshot.virtualDisplayDeviceInfoCount
        virtualDisplayBeforeIds = $baselineIds
        virtualDisplayAfterIds = $postExitSnapshots[-1].snapshot.virtualDisplayIds
        noNewVirtualDisplay = $noNewVirtualDisplay
    }
}
$hostSummary | ConvertTo-Json -Depth 16 | Set-Content -Encoding utf8 -Path (Join-Path $evidence 'host_summary.json')
Write-Output ("DONE " + $RunName + " t1=" + $verdicts.t1 + " t2=" + $verdicts.t2 + " t3=" + $verdicts.t3 + " t5=" + $verdicts.t5 + " t4=" + $verdicts.t4 + " naturalExit=" + $allNaturalExit + " vdBefore=" + $pre.virtualDisplayDeviceInfoCount + " vdAfter30s=" + $postExitSnapshots[-1].snapshot.virtualDisplayDeviceInfoCount)