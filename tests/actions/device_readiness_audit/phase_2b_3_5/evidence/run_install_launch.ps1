param(
    [string]$RunName = 'run1',
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = '127.0.0.1:7555'
)

# Phase 2B.3.5 — pre-install guard, install ONLY the approved test APK, start ONLY the approved Activity,
# and collect read-only evidence. No input, no settings writes, no uninstall, no other app changes.

$ErrorActionPreference = 'Stop'
$phaseRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$apk = Join-Path $phaseRoot 'app\build\outputs\apk\release\app-release.apk'
$expectedSha = '3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666'
$pkg = 'org.minigamebot.testui'
$activity = 'org.minigamebot.testui/.SafetyTestActivity'
$out = Join-Path $phaseRoot "evidence\device\$RunName"
New-Item -ItemType Directory -Force -Path $out | Out-Null

function Invoke-Adb([string[]]$Arguments) {
    $res = & $Adb -s $Serial @Arguments 2>&1
    return @($res | ForEach-Object { "$_" })
}
function Save-Text([string]$Name, [string[]]$Lines) {
    $p = Join-Path $out $Name
    [IO.File]::WriteAllText($p, (($Lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
}
function Save-Json([string]$Name, $Obj) {
    $p = Join-Path $out $Name
    $Obj | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 -Path $p
}
function Get-FocusLines([string[]]$Lines) {
    return @($Lines | Where-Object { $_ -match 'mCurrentFocus|mFocusedApp|mShowingDream|mDreamingLockscreen|mTopFullscreenOpaqueWindowState' } | Select-Object -First 20)
}
function Get-ResumedLines([string[]]$Lines) {
    return @($Lines | Where-Object { $_ -match 'topResumedActivity|mResumedActivity|ResumedActivity:' } | Select-Object -First 20)
}

if (-not (Test-Path -LiteralPath $apk)) { throw "Approved APK not found: $apk" }
$localHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $apk).Hash.ToLower()
if ($localHash -ne $expectedSha) { throw "APK SHA-256 mismatch: actual=$localHash expected=$expectedSha" }
Save-Text 'local_apk_sha256.txt' @("path=app/build/outputs/apk/release/app-release.apk", "sha256=$localHash", "bytes=$((Get-Item -LiteralPath $apk).Length)")

Save-Text 'adb_devices.txt' (Invoke-Adb @('devices', '-l'))
$prePkgPath = Invoke-Adb @('shell', 'pm', 'path', $pkg)
Save-Text 'pre_install_pm_path.txt' $prePkgPath
if (($prePkgPath -join '').Trim() -ne '') {
    Save-Json 'install_launch_summary.json' @{ phase = '2B.3.5'; runName = $RunName; status = 'BLOCKED'; reason = 'same package already exists'; preInstallPmPath = $prePkgPath }
    throw "Package already exists on device; refusing to overwrite/install: $pkg"
}

$preWindow = Invoke-Adb @('shell', 'dumpsys', 'window')
$preActivity = Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities')
Save-Text 'pre_install_window_focus.txt' (Get-FocusLines $preWindow)
Save-Text 'pre_install_activity_resumed.txt' (Get-ResumedLines $preActivity)
Save-Text 'pre_install_accessibility_settings.txt' @(
    ('accessibility_enabled=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()),
    ('enabled_accessibility_services=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim())
)
Save-Text 'pre_install_wm_size.txt' (Invoke-Adb @('shell', 'wm', 'size'))
Save-Text 'pre_install_wm_density.txt' (Invoke-Adb @('shell', 'wm', 'density'))

$installLines = Invoke-Adb @('install', $apk)
Save-Text 'adb_install_output.txt' $installLines
$installSuccess = (($installLines -join "`n") -match 'Success')
if (-not $installSuccess) {
    Save-Json 'install_launch_summary.json' @{ phase = '2B.3.5'; runName = $RunName; status = 'FAIL'; stage = 'install'; installOutput = $installLines; localApkSha256 = $localHash }
    throw "ADB install did not report Success: $($installLines -join '; ')"
}

$postPkgPath = Invoke-Adb @('shell', 'pm', 'path', $pkg)
Save-Text 'post_install_pm_path.txt' $postPkgPath
if (($postPkgPath -join '').Trim() -eq '') {
    Save-Json 'install_launch_summary.json' @{ phase = '2B.3.5'; runName = $RunName; status = 'FAIL'; stage = 'pm_path_after_install'; installOutput = $installLines }
    throw "Package not found after install: $pkg"
}

$pkgDump = Invoke-Adb @('shell', 'dumpsys', 'package', $pkg)
Save-Text 'post_install_package_dump_relevant.txt' @($pkgDump | Where-Object {
    $_ -match 'versionName=|versionCode=|codePath=|resourcePath=|lastUpdateTime=|firstInstallTime=|userId=|targetSdk=|minSdk=|requested permissions|install permissions|runtime permissions|pkgFlags=|privateFlags=|enabled='
} | Select-Object -First 80)

$installedApkPath = (($postPkgPath | Where-Object { $_ -match '^package:' }) -join '').Trim()
$installedApkPath = $installedApkPath -replace '^package:', ''
$tempInstalled = Join-Path $env:TEMP 'minigamebot_testui_installed_base.apk'
if (Test-Path -LiteralPath $tempInstalled) { Remove-Item -LiteralPath $tempInstalled -Force }
$pullLines = & $Adb -s $Serial pull $installedApkPath $tempInstalled 2>&1
Save-Text 'pull_installed_apk_output.txt' @($pullLines | ForEach-Object { "$_" })
$installedHash = if (Test-Path -LiteralPath $tempInstalled) { (Get-FileHash -Algorithm SHA256 -LiteralPath $tempInstalled).Hash.ToLower() } else { $null }
$installedBytes = if (Test-Path -LiteralPath $tempInstalled) { (Get-Item -LiteralPath $tempInstalled).Length } else { -1 }
if ($installedHash -ne $localHash) {
    Save-Json 'install_launch_summary.json' @{ phase = '2B.3.5'; runName = $RunName; status = 'FAIL'; stage = 'installed_apk_sha256'; localApkSha256 = $localHash; installedApkSha256 = $installedHash; installedApkPath = $installedApkPath }
    throw "Installed APK SHA-256 mismatch: local=$localHash installed=$installedHash"
}

$startLines = Invoke-Adb @('shell', 'am', 'start', '-W', '-n', $activity)
Save-Text 'am_start_output.txt' $startLines
Start-Sleep -Milliseconds 1200

$postWindow = Invoke-Adb @('shell', 'dumpsys', 'window')
$postActivity = Invoke-Adb @('shell', 'dumpsys', 'activity', 'activities')
$postFocus = Get-FocusLines $postWindow
$postResumed = Get-ResumedLines $postActivity
Save-Text 'post_launch_window_focus.txt' $postFocus
Save-Text 'post_launch_activity_resumed.txt' $postResumed
Save-Text 'post_launch_accessibility_settings.txt' @(
    ('accessibility_enabled=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'accessibility_enabled')) -join "`n").Trim()),
    ('enabled_accessibility_services=' + ((Invoke-Adb @('shell', 'settings', 'get', 'secure', 'enabled_accessibility_services')) -join "`n").Trim())
)
Save-Text 'post_launch_wm_size.txt' (Invoke-Adb @('shell', 'wm', 'size'))
Save-Text 'post_launch_wm_density.txt' (Invoke-Adb @('shell', 'wm', 'density'))

$startOk = (($startLines -join "`n") -match 'Status:\s*ok')
$foregroundOk = (($postFocus -join "`n") -match 'mCurrentFocus=.*org\.minigamebot\.testui/org\.minigamebot\.testui\.SafetyTestActivity' -and
                 ($postFocus -join "`n") -match 'mFocusedApp=.*org\.minigamebot\.testui/\.SafetyTestActivity')
$resumedOk = (($postResumed -join "`n") -match 'topResumedActivity=.*org\.minigamebot\.testui/\.SafetyTestActivity')
$preAccRaw = (Get-Content -Raw (Join-Path $out 'pre_install_accessibility_settings.txt')).Trim()
$postAccRaw = (Get-Content -Raw (Join-Path $out 'post_launch_accessibility_settings.txt')).Trim()
$accSame = ($preAccRaw -eq $postAccRaw)
$wmSame = ((Get-Content -Raw (Join-Path $out 'pre_install_wm_size.txt')) -eq (Get-Content -Raw (Join-Path $out 'post_launch_wm_size.txt')) -and
           (Get-Content -Raw (Join-Path $out 'pre_install_wm_density.txt')) -eq (Get-Content -Raw (Join-Path $out 'post_launch_wm_density.txt')))

$status = if ($startOk -and $foregroundOk -and $resumedOk -and $accSame -and $wmSame) { 'PASS' } else { 'FAIL' }
$summary = [ordered]@{
    phase = '2B.3.5'
    runName = $RunName
    status = $status
    adbSerial = $Serial
    packageName = $pkg
    activity = $activity
    localApkSha256 = $localHash
    installedApkSha256 = $installedHash
    installedApkBytes = $installedBytes
    installedApkPath = $installedApkPath
    installOutput = $installLines
    amStartOutput = $startLines
    checks = [ordered]@{
        preInstallPackageAbsent = $true
        installSuccess = $installSuccess
        installedApkHashMatches = ($installedHash -eq $localHash)
        startStatusOk = $startOk
        foregroundIsTestActivity = $foregroundOk
        resumedIsTestActivity = $resumedOk
        accessibilitySettingsUnchanged = $accSame
        screenSizeDensityUnchanged = $wmSame
    }
    postFocus = $postFocus
    postResumed = $postResumed
    safety = [ordered]@{
        adbInputUsed = $false
        settingsModified = $false
        otherAppsModified = $false
        uninstallCalled = $false
        screenshotCalled = $false
        onlyApprovedActivityStarted = $true
    }
}
Save-Json 'install_launch_summary.json' $summary
Write-Output ("[2B.3.5] status=$status startOk=$startOk foregroundOk=$foregroundOk resumedOk=$resumedOk accSame=$accSame wmSame=$wmSame sha=$installedHash")
if ($status -ne 'PASS') { throw "Install/launch verification failed; see $out" }