param(
    [string]$Adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe',
    [string]$Serial = 'emulator-5554',
    [string]$Package = 'org.botjs.app',
    [string]$Out = ''
)

# Read-only device state collector for Phase 2B.2.2.
# It only runs dumpsys/pm/sha256sum/pidof style queries. It does NOT start a
# capture session, click dialogs, stop engines, or modify any device state.

if (-not $Out) {
    $Out = Join-Path $PSScriptRoot 'evidence\readonly_device_state.json'
}

function Invoke-AdbText([string[]]$Arguments) {
    $out = & $Adb -s $Serial @Arguments 2>&1
    return ($out | Out-String)
}

$packageDump = Invoke-AdbText @('shell', 'dumpsys', 'package', $Package)
$pmPath = Invoke-AdbText @('shell', 'pm', 'path', $Package)
$displayDump = Invoke-AdbText @('shell', 'dumpsys', 'display')
$psOut = Invoke-AdbText @('shell', 'ps', '-A')
$scriptPid = (Invoke-AdbText @('shell', 'pidof', "$Package`:script")).Trim()

$versionName = if ($packageDump -match 'versionName=([^\s]+)') { $Matches[1] } else { $null }
$versionCode = if ($packageDump -match 'versionCode=(\d+)') { $Matches[1] } else { $null }
$firstInstall = if ($packageDump -match 'firstInstallTime=([^\r\n]+)') { $Matches[1].Trim() } else { $null }
$lastUpdate = if ($packageDump -match 'lastUpdateTime=([^\r\n]+)') { $Matches[1].Trim() } else { $null }
$apkPaths = @($pmPath -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^package:' } | ForEach-Object { $_ -replace '^package:', '' })

$devInfoCount = [regex]::Matches($displayDump, 'DisplayDeviceInfo\{"org\.autojs\.screen_capture"').Count
$displayIds = @(
    [regex]::Matches($displayDump, 'DisplayInfo\{"org\.autojs\.screen_capture", displayId (\d+)"') |
        ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object -Unique
)

$stateIds = @()
$inStates = $false
foreach ($line in ($displayDump -split "`r?`n")) {
    if ($line -match '^\s*Display States:') { $inStates = $true; continue }
    if ($line -match '^\s*Display Adapters:') { $inStates = $false; continue }
    if ($inStates -and $line -match '^\s*Display Id=(\d+)') { $stateIds += [int]$Matches[1] }
}
$stateIds = @($stateIds | Sort-Object -Unique)

$scriptProcesses = @(
    $psOut -split "`r?`n" |
        Where-Object { $_ -match [regex]::Escape($Package) } |
        ForEach-Object { $_.Trim() } |
        Where-Object { $_ -ne '' }
)

$apkSha256 = $null
$apkSize = $null
if ($apkPaths.Count -gt 0) {
    $apkPath = $apkPaths[0]
    $statOut = Invoke-AdbText @('shell', 'stat', '-c', '%s', $apkPath)
    if ($statOut -match '(\d+)') { $apkSize = [int64]$Matches[1] }
    $shaOut = Invoke-AdbText @('shell', 'sha256sum', $apkPath)
    if ($shaOut -match '^([0-9a-fA-F]{64})') { $apkSha256 = $Matches[1].ToLowerInvariant() }
}

$result = [ordered]@{
    collected_at = (Get-Date).ToString('o')
    read_only = $true
    capture_session_started = $false
    device_serial = $Serial
    package = $Package
    version_name = $versionName
    version_code = $versionCode
    first_install_time = $firstInstall
    last_update_time = $lastUpdate
    apk_paths = $apkPaths
    apk_size_bytes = $apkSize
    apk_sha256 = $apkSha256
    virtual_display_device_info_count = $devInfoCount
    virtual_display_ids = $displayIds
    display_states_count_including_primary = $stateIds.Count
    display_state_ids = $stateIds
    script_pid = if ($scriptPid) { $scriptPid } else { $null }
    botjs_processes = $scriptProcesses
    note = 'Read-only dumpsys/pm/stat/sha256sum observation; no capture request or stop was invoked by this script.'
}

$dir = Split-Path -Parent $Out
if ($dir -and -not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
}
[IO.File]::WriteAllText($Out, ($result | ConvertTo-Json -Depth 8), (New-Object System.Text.UTF8Encoding($false)))
Write-Output ($result | ConvertTo-Json -Depth 8)