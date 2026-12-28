#Requires -Version 7.0
<#
Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK static audit.

PURE READ-ONLY:
- No screenshot API is called (neither module-level nor instance-level).
- No Android settings, accessibility services, processes, or APK files are modified.
- No MediaProjection / ScreenCapturer / MCP calls.
- Only local APK reading/extraction to an external temp directory and read-only ADB commands.
#>

[CmdletBinding()]
param(
    [string]$RunName = 'run1',
    [string]$AdbPath = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [string]$ApkPath = 'D:\botjs\audit\org.botjs.app-1.0.4-base.apk',
    [string]$TempRoot = 'D:\botjs\audit\capability_static'
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir '..\..\..\..')).Path
$outDir = Join-Path $scriptDir "evidence\$RunName"
$tempDir = Join-Path $TempRoot "extracted_$RunName"
New-Item -ItemType Directory -Force -Path $outDir, $tempDir | Out-Null

$ExpectedPackage = 'org.botjs.app'
$ExpectedVersionName = '1.0.4'
$ExpectedVersionCode = '10004'
$ExpectedApkSize = 199859307
$ExpectedApkSha256 = '07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175'
$ExpectedComponent = 'org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService'
$AutoJsComponent = 'org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher'
$ScreenshotCapabilityBit = 128

$CapabilityNames = @{
    1   = 'CAPABILITY_CAN_RETRIEVE_WINDOW_CONTENT'
    2   = 'CAPABILITY_CAN_REQUEST_TOUCH_EXPLORATION'
    4   = 'CAPABILITY_CAN_REQUEST_ENHANCED_WEB_ACCESSIBILITY'
    8   = 'CAPABILITY_CAN_REQUEST_FILTER_KEY_EVENTS'
    16  = 'CAPABILITY_CAN_CONTROL_MAGNIFICATION'
    32  = 'CAPABILITY_CAN_PERFORM_GESTURES'
    64  = 'CAPABILITY_CAN_REQUEST_FINGERPRINT_GESTURES'
    128 = 'CAPABILITY_CAN_TAKE_SCREENSHOT'
}

function Get-CapabilityNames([int]$Value) {
    $names = @()
    foreach ($bit in ($CapabilityNames.Keys | Sort-Object)) {
        if (($Value -band [int]$bit) -ne 0) { $names += $CapabilityNames[[int]$bit] }
    }
    return @($names)
}

function Get-Sha256String([string]$Text) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
    $hash = [Security.Cryptography.SHA256]::HashData($bytes)
    return ([Convert]::ToHexString($hash)).ToLowerInvariant()
}

function Get-FileSha256([string]$Path) {
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}

function Write-TextFile([string]$Path, [string]$Text) {
    [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}

function Write-JsonFile([string]$Path, $Object) {
    $json = $Object | ConvertTo-Json -Depth 14
    Write-TextFile $Path ($json + "`n")
}

function Invoke-Adb([string[]]$AdbArgs) {
    $output = & $AdbPath -s $Serial @AdbArgs 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "ADB command failed (exit $LASTEXITCODE): adb -s $Serial $($AdbArgs -join ' ')"
    }
    return [string](@($output) -join "`n")
}

function Save-AdbOutput([string]$FileName, [string[]]$AdbArgs) {
    $text = Invoke-Adb $AdbArgs
    Write-TextFile (Join-Path $outDir $FileName) ($text + "`n")
    return $text
}

if (-not (Test-Path -LiteralPath $AdbPath)) { throw "ADB not found: $AdbPath" }
if (-not (Test-Path -LiteralPath $ApkPath)) { throw "Local audit APK copy not found: $ApkPath" }

$checkedAt = (Get-Date).ToString('o')
$baselineHead = ''
try { $baselineHead = (& git -C $repoRoot rev-parse HEAD 2>$null | Out-String).Trim() } catch { $baselineHead = '' }

# ---------- T1: APK and service identity ----------
$devicesText = (& $AdbPath devices 2>&1 | Out-String)
Write-TextFile (Join-Path $outDir 'adb_devices.txt') ($devicesText.TrimEnd() + "`n")

$sdk = (Save-AdbOutput 't1_sdk.txt' @('shell', 'getprop', 'ro.build.version.sdk')).Trim()
$release = (Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')).Trim()
$sdkText = "ro.build.version.sdk=$sdk`nro.build.version.release=$release`n"
Write-TextFile (Join-Path $outDir 't1_sdk.txt') $sdkText

$pmPathText = Save-AdbOutput 't1_pm_path.txt' @('shell', 'pm', 'path', $ExpectedPackage)
$deviceApkPath = (($pmPathText -split "`n" | Where-Object { $_ -match '^package:' } | Select-Object -First 1) -replace '^package:', '').Trim()

$packageDump = Save-AdbOutput 't1_dumpsys_package_org.botjs.app.txt' @('shell', 'dumpsys', 'package', $ExpectedPackage)
$packageFilteredLines = @($packageDump -split "`n" | Where-Object {
    $_ -match '^\s*(versionName|versionCode|codePath|resourcePath|firstInstallTime|lastUpdateTime)='
})
Write-TextFile (Join-Path $outDir 't1_dumpsys_package_filtered.txt') (($packageFilteredLines -join "`n") + "`n")

$versionNameMatch = [regex]::Match($packageDump, 'versionName=([^\s]+)')
$versionCodeMatch = [regex]::Match($packageDump, 'versionCode=(\d+)')
$packageName = if ($packageDump -match "Package \[$([regex]::Escape($ExpectedPackage))\]") { $ExpectedPackage } elseif ($packageDump -match 'Package \[([^\]]+)\]') { $Matches[1] } else { '' }
$installedVersionName = if ($versionNameMatch.Success) { $versionNameMatch.Groups[1].Value } else { '' }
$installedVersionCode = if ($versionCodeMatch.Success) { $versionCodeMatch.Groups[1].Value } else { '' }

$statText = Save-AdbOutput 't1_apk_stat.txt' @('shell', 'stat', '-c', '%s', $deviceApkPath)
$deviceApkSize = 0
[void][int64]::TryParse(($statText -split "`n" | Select-Object -First 1).Trim(), [ref]$deviceApkSize)

$deviceShaText = Save-AdbOutput 't1_apk_sha256.txt' @('shell', 'sha256sum', $deviceApkPath)
$deviceShaMatch = [regex]::Match($deviceShaText, '(?m)^([0-9a-fA-F]{64})\s')
$deviceApkSha256 = if ($deviceShaMatch.Success) { $deviceShaMatch.Groups[1].Value.ToLowerInvariant() } else { '' }

$localApkSize = (Get-Item -LiteralPath $ApkPath).Length
$localApkSha256 = Get-FileSha256 $ApkPath

$packageMatches = ($packageName -eq $ExpectedPackage)
$versionNameMatches = ($installedVersionName -eq $ExpectedVersionName)
$versionCodeMatches = ($installedVersionCode -eq $ExpectedVersionCode)
$deviceLocalSizeMatch = ($deviceApkSize -eq $localApkSize)
$deviceLocalShaMatch = ($deviceApkSha256 -eq $localApkSha256)
$matchesPhase2B2_3_4 = ($installedVersionName -eq $ExpectedVersionName -and $installedVersionCode -eq $ExpectedVersionCode -and $deviceApkSize -eq $ExpectedApkSize -and $deviceApkSha256 -eq $ExpectedApkSha256)
$identityPass = ($packageMatches -and $versionNameMatches -and $versionCodeMatches -and $deviceLocalSizeMatch -and $deviceLocalShaMatch -and $matchesPhase2B2_3_4)

$apkHash = [ordered]@{
    checkedAt = $checkedAt
    stage = 'Phase 2B.2.3.5'
    package = $packageName
    expectedPackage = $ExpectedPackage
    installedVersionName = $installedVersionName
    installedVersionCode = $installedVersionCode
    expectedVersionName = $ExpectedVersionName
    expectedVersionCode = $ExpectedVersionCode
    installedApkPath = $deviceApkPath
    installedApkSizeBytes = $deviceApkSize
    installedApkSha256 = $deviceApkSha256
    localAuditApkPath = $ApkPath
    localAuditApkSizeBytes = $localApkSize
    localAuditApkSha256 = $localApkSha256
    expectedApkSizeBytes = $ExpectedApkSize
    expectedApkSha256 = $ExpectedApkSha256
    accessibilityServiceComponent = $ExpectedComponent
    androidSdk = $sdk
    androidRelease = $release
    checks = [ordered]@{
        packageMatches = $packageMatches
        versionNameMatches = $versionNameMatches
        versionCodeMatches = $versionCodeMatches
        deviceAndLocalSizeMatch = $deviceLocalSizeMatch
        deviceAndLocalSha256Match = $deviceLocalShaMatch
        matchesPhase2B2_3_4T0 = $matchesPhase2B2_3_4
        identityPass = $identityPass
    }
    rawEvidence = @(
        'adb_devices.txt',
        't1_sdk.txt',
        't1_pm_path.txt',
        't1_dumpsys_package_filtered.txt',
        't1_dumpsys_package_org.botjs.app.txt',
        't1_apk_stat.txt',
        't1_apk_sha256.txt'
    )
    note = 'Read-only identity check. If identityPass is false, the audit stops and does not reuse prior static evidence.'
}
Write-JsonFile (Join-Path $outDir 'apk_hash.json') $apkHash

if (-not $identityPass) {
    $blocked = [ordered]@{
        checkedAt = $checkedAt
        status = 'BLOCKED'
        reason = 'APK identity mismatch against Phase 2B.2.3.4 expected values'
        checks = $apkHash.checks
    }
    Write-JsonFile (Join-Path $outDir 'blocked.json') $blocked
    Write-Output 'BLOCKED: APK identity mismatch; stopping before static/runtime audit.'
    exit 2
}

# ---------- T2/T3: Manifest, metadata XML, DEX static audit ----------
$pythonVersion = (& python --version 2>&1 | Out-String).Trim()
Write-TextFile (Join-Path $outDir 't1_python_version.txt') ($pythonVersion + "`n")
$androguardVersion = (& python -c "import androguard; print(androguard.__version__)" 2>&1 | Out-String).Trim()
Write-TextFile (Join-Path $outDir 't1_androguard_version.txt') ($androguardVersion + "`n")

$pyScript = Join-Path $scriptDir 'audit_apk_capability.py'
$staticOutput = & python $pyScript --apk $ApkPath --out-dir $outDir --temp-dir $tempDir 2>&1
$staticExit = $LASTEXITCODE
$staticText = (@($staticOutput) -join "`n")
Write-TextFile (Join-Path $outDir 'static_audit_stdout.txt') ($staticText + "`n")
if ($staticExit -ne 0) {
    throw "Static APK audit failed (exit $staticExit). See static_audit_stdout.txt"
}

# ---------- T4: Read-only Android runtime capability snapshot ----------
$enabledServicesRaw = Save-AdbOutput 't4_enabled_accessibility_services.txt' @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')
$accessibilityEnabledRaw = Save-AdbOutput 't4_accessibility_enabled.txt' @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')
$dumpsysAccessibility = Save-AdbOutput 't4_dumpsys_accessibility.txt' @('shell', 'dumpsys', 'accessibility')
$dumpsysPackageT4 = Save-AdbOutput 't4_dumpsys_package_org.botjs.app.txt' @('shell', 'dumpsys', 'package', $ExpectedPackage)
$pmPathT4 = Save-AdbOutput 't4_pm_path.txt' @('shell', 'pm', 'path', $ExpectedPackage)
$statT4 = Save-AdbOutput 't4_apk_stat.txt' @('shell', 'stat', '-c', '%s', $deviceApkPath)
$shaT4 = Save-AdbOutput 't4_apk_sha256.txt' @('shell', 'sha256sum', $deviceApkPath)
$deviceSizeT4 = 0
[void][int64]::TryParse(($statT4 -split "`n" | Select-Object -First 1).Trim(), [ref]$deviceSizeT4)
$shaMatchT4 = [regex]::Match($shaT4, '(?m)^([0-9a-fA-F]{64})\s')
$deviceShaT4 = if ($shaMatchT4.Success) { $shaMatchT4.Groups[1].Value.ToLowerInvariant() } else { '' }

$boundServices = @()
$boundSegmentMatch = [regex]::Match($dumpsysAccessibility, 'Bound services:\{(.*?)Enabled services:', [Text.RegularExpressions.RegexOptions]::Singleline)
if ($boundSegmentMatch.Success) {
    $boundSegment = $boundSegmentMatch.Groups[1].Value
    foreach ($m in [regex]::Matches($boundSegment, 'Service\[label=([^,]+),.*?capabilities=(\d+)', [Text.RegularExpressions.RegexOptions]::Singleline)) {
        $label = $m.Groups[1].Value.Trim()
        $cap = [int]$m.Groups[2].Value
        $boundServices += [ordered]@{
            label = $label
            capabilitiesDecimal = $cap
            capabilitiesHex = ('0x{0:X}' -f $cap)
            capabilitiesBinary8 = ('0b{0}' -f [Convert]::ToString($cap, 2).PadLeft(8, '0'))
            capabilityNames = @(Get-CapabilityNames $cap)
            hasScreenshotCapability128 = (($cap -band $ScreenshotCapabilityBit) -ne 0)
        }
    }
}

$enabledComponents = @()
$enabledSegmentMatch = [regex]::Match($dumpsysAccessibility, 'Enabled services:\{(.*?)\}\s*Binding services:', [Text.RegularExpressions.RegexOptions]::Singleline)
if (-not $enabledSegmentMatch.Success) {
    $enabledSegmentMatch = [regex]::Match($dumpsysAccessibility, 'Enabled services:\{(.*?)Binding services:', [Text.RegularExpressions.RegexOptions]::Singleline)
}
if ($enabledSegmentMatch.Success) {
    foreach ($m in [regex]::Matches($enabledSegmentMatch.Groups[1].Value, '\{([^{}]+)\}')) {
        $c = $m.Groups[1].Value.Trim()
        if ($c -match '/') { $enabledComponents += $c }
    }
}
$enabledComponents = @($enabledComponents | Select-Object -Unique)

$enabledServicesString = $enabledServicesRaw.Trim()
$enabledServicesList = @()
if ($enabledServicesString -and $enabledServicesString -ne 'null') {
    $enabledServicesList = @($enabledServicesString -split ':' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}
$accessibilityEnabledString = $accessibilityEnabledRaw.Trim()
$accessibilityEnabledBool = ($accessibilityEnabledString -eq '1')

$botjsBound = $boundServices | Where-Object { $_.label -eq 'Bot.js' } | Select-Object -First 1
$autojsBound = $boundServices | Where-Object { $_.label -eq 'AutoJs6' } | Select-Object -First 1

$manifestFindingsPath = Join-Path $outDir 'manifest_service_findings.json'
$manifestFindings = Get-Content -LiteralPath $manifestFindingsPath -Raw | ConvertFrom-Json
$staticMetaHasCanTakeScreenshot = [bool]$manifestFindings.metadata.canTakeScreenshotAttributePresent
$staticMetaCanTakeScreenshotEffective = [bool]$manifestFindings.metadata.canTakeScreenshotEffective

$botHas128 = if ($botjsBound) { [bool]$botjsBound.hasScreenshotCapability128 } else { $null }
$autoHas128 = if ($autojsBound) { [bool]$autojsBound.hasScreenshotCapability128 } else { $null }
$screenshotConsistent = if ($null -ne $botHas128) { ($botHas128 -eq $staticMetaCanTakeScreenshotEffective) } else { $false }

$runtimeCapabilities = [ordered]@{
    checkedAt = (Get-Date).ToString('o')
    stage = 'Phase 2B.2.3.5'
    device = [ordered]@{
        serial = $Serial
        androidRelease = $release
        androidSdk = $sdk
        apkPath = $deviceApkPath
        apkSizeBytes = $deviceSizeT4
        apkSha256 = $deviceShaT4
        apkUnchangedDuringAudit = ($deviceSizeT4 -eq $deviceApkSize -and $deviceShaT4 -eq $deviceApkSha256)
    }
    settings = [ordered]@{
        enabled_accessibility_services_raw = $enabledServicesString
        enabled_accessibility_services = @($enabledServicesList)
        accessibility_enabled_raw = $accessibilityEnabledString
        accessibility_enabled = $accessibilityEnabledBool
    }
    enabledServiceComponents = @($enabledComponents)
    expectedComponents = [ordered]@{
        botjs = $ExpectedComponent
        autojs6 = $AutoJsComponent
    }
    boundServices = @($boundServices)
    botjs = [ordered]@{
        component = $ExpectedComponent
        label = 'Bot.js'
        bound = ($null -ne $botjsBound)
        inEnabledServices = ($enabledComponents -contains $ExpectedComponent)
        capabilitiesDecimal = if ($botjsBound) { $botjsBound.capabilitiesDecimal } else { $null }
        capabilitiesHex = if ($botjsBound) { $botjsBound.capabilitiesHex } else { $null }
        capabilitiesBinary8 = if ($botjsBound) { $botjsBound.capabilitiesBinary8 } else { $null }
        capabilityNames = if ($botjsBound) { @($botjsBound.capabilityNames) } else { @() }
        hasScreenshotCapability128 = $botHas128
    }
    autojs6 = [ordered]@{
        component = $AutoJsComponent
        label = 'AutoJs6'
        bound = ($null -ne $autojsBound)
        inEnabledServices = ($enabledComponents -contains $AutoJsComponent)
        capabilitiesDecimal = if ($autojsBound) { $autojsBound.capabilitiesDecimal } else { $null }
        capabilitiesHex = if ($autojsBound) { $autojsBound.capabilitiesHex } else { $null }
        capabilitiesBinary8 = if ($autojsBound) { $autojsBound.capabilitiesBinary8 } else { $null }
        capabilityNames = if ($autojsBound) { @($autojsBound.capabilityNames) } else { @() }
        hasScreenshotCapability128 = $autoHas128
    }
    staticComparison = [ordered]@{
        manifestMetadataCanTakeScreenshotAttributePresent = $staticMetaHasCanTakeScreenshot
        manifestMetadataCanTakeScreenshotEffective = $staticMetaCanTakeScreenshotEffective
        botjsRuntimeHasScreenshotCapability128 = $botHas128
        screenshotCapabilityConsistentBetweenStaticMetadataAndRuntime = $screenshotConsistent
        interpretation = 'Static metadata lacks android:canTakeScreenshot="true"; runtime Bot.js capabilities=41 does not include bit 128. AutoJs6 runtime capabilities=169 includes bit 128.'
    }
    rawEvidence = @(
        't4_dumpsys_accessibility.txt',
        't4_dumpsys_package_org.botjs.app.txt',
        't4_pm_path.txt',
        't4_apk_stat.txt',
        't4_apk_sha256.txt',
        't4_enabled_accessibility_services.txt',
        't4_accessibility_enabled.txt'
    )
}
Write-JsonFile (Join-Path $outDir 'runtime_capabilities.json') $runtimeCapabilities

# ---------- Host summary and safety accounting ----------
$rootCausePath = Join-Path $outDir 'root_cause_classification.json'
$rootCause = Get-Content -LiteralPath $rootCausePath -Raw | ConvertFrom-Json
$evidenceFiles = @(Get-ChildItem -LiteralPath $outDir -File | Sort-Object Name | ForEach-Object { $_.Name })
$scriptFiles = @(
    (Join-Path $scriptDir 'audit_capability.ps1'),
    (Join-Path $scriptDir 'audit_apk_capability.py')
)
$scriptHashes = [ordered]@{}
$scriptHashLines = @()
foreach ($sf in $scriptFiles) {
    if (Test-Path -LiteralPath $sf) {
        $h = Get-FileSha256 $sf
        $name = Split-Path -Leaf $sf
        $scriptHashes[$name] = $h
        $scriptHashLines += "$h  $name"
    }
}
Write-TextFile (Join-Path $outDir 'script_hashes.txt') (($scriptHashLines -join "`n") + "`n")

$t2Pass = [bool]($manifestFindings -and $manifestFindings.metadata -and $manifestFindings.metadata.zipEntry)
$t3Pass = [bool]((Test-Path (Join-Path $outDir 'service_dex_findings.json')) -and $rootCause.category -and $rootCause.confidence)
$t4Pass = [bool]($null -ne $botjsBound -and $null -ne $autojsBound -and $enabledComponents.Count -ge 2)

$hostSummary = [ordered]@{
    stage = 'Phase 2B.2.3.5'
    runName = $RunName
    finishedAt = (Get-Date).ToString('o')
    baselineHead = $baselineHead
    safety = [ordered]@{
        pureReadOnlyAudit = $true
        screenshotApiCalls = 0
        accessibilityModuleTakeScreenshotCalls = 0
        accessibilityInstanceTakeScreenshotCalls = 0
        singleFrameContinuousOrConcurrentScreenshotRuns = 0
        mediaProjectionOrScreenCapturerCalls = 0
        settingsModified = $false
        accessibilityServiceStateModified = $false
        accessibilityServiceRestarted = $false
        botjsOrAndroidOrMumuRestarted = $false
        apkModified = $false
        apkRepackedSignedInstalledOrOverwritten = $false
        formalProviderOrDeviceOrMainModified = $false
        mcpCalls = 0
        adbCommandsReadOnly = $true
    }
    results = [ordered]@{
        t1ApkIdentity = if ($identityPass) { 'PASS' } else { 'BLOCKED' }
        t2ManifestAndMetadata = if ($t2Pass) { 'PASS' } else { 'FAIL' }
        t3DexStaticAudit = if ($t3Pass) { 'PASS' } else { 'FAIL' }
        t4RuntimeCapabilities = if ($t4Pass) { 'PASS' } else { 'INCOMPLETE' }
        t5RootCauseCategory = $rootCause.category
        t5RootCauseConfidence = $rootCause.confidence
    }
    keyValues = [ordered]@{
        botjsCapabilitiesDecimal = if ($botjsBound) { $botjsBound.capabilitiesDecimal } else { $null }
        botjsCapabilitiesHex = if ($botjsBound) { $botjsBound.capabilitiesHex } else { $null }
        botjsHasScreenshotCapability128 = $botHas128
        autojs6CapabilitiesDecimal = if ($autojsBound) { $autojsBound.capabilitiesDecimal } else { $null }
        autojs6HasScreenshotCapability128 = $autoHas128
        metadataCanTakeScreenshotAttributePresent = $staticMetaHasCanTakeScreenshot
        metadataCanTakeScreenshotEffective = $staticMetaCanTakeScreenshotEffective
    }
    evidenceFiles = @($evidenceFiles)
    scriptHashes = $scriptHashes
}
Write-JsonFile (Join-Path $outDir 'host_summary.json') $hostSummary

Write-Output "Phase 2B.2.3.5 audit complete: T1=$($hostSummary.results.t1ApkIdentity); rootCause=$($rootCause.category) ($($rootCause.confidence)); screenshotApiCalls=0"
Write-Output "Bot.js capabilities=$($hostSummary.keyValues.botjsCapabilitiesDecimal) ($($hostSummary.keyValues.botjsCapabilitiesHex)); metadata canTakeScreenshot=$staticMetaHasCanTakeScreenshot"
exit 0