param(
    [string]$JavaHome = $(if ($env:JAVA_HOME) { $env:JAVA_HOME } else { 'C:\Users\946955300\shuzhi-android-toolchain\jdk' }),
    [string]$AndroidHome = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { 'C:\Users\946955300\shuzhi-android-toolchain\android-sdk' }),
    [string]$GradleBat = 'C:\Users\946955300\shuzhi-android-toolchain\gradle\bin\gradle.bat'
)

$ErrorActionPreference = 'Stop'
$phaseRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$phaseRoot = Split-Path -Parent $phaseRoot
if (-not (Test-Path -LiteralPath $JavaHome)) { throw "JavaHome not found: $JavaHome" }
if (-not (Test-Path -LiteralPath $AndroidHome)) { throw "AndroidHome not found: $AndroidHome" }
if (-not (Test-Path -LiteralPath $GradleBat)) { throw "GradleBat not found: $GradleBat" }

$env:JAVA_HOME = $JavaHome
$env:ANDROID_HOME = $AndroidHome
$env:ANDROID_SDK_ROOT = $AndroidHome

& $GradleBat --no-daemon -p $phaseRoot assembleRelease
if ($LASTEXITCODE -ne 0) { throw "Gradle build failed with exit code $LASTEXITCODE" }

$apk = Join-Path $phaseRoot 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path -LiteralPath $apk)) { throw "APK not found: $apk" }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $apk).Hash.ToLower()
Write-Output "apk=$apk"
Write-Output "sha256=$hash"
Write-Output "bytes=$((Get-Item -LiteralPath $apk).Length)"