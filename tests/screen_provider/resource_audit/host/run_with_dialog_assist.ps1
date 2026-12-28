param(
  [Parameter(Mandatory=$true)][string]$ScriptName,
  [Parameter(Mandatory=$true)][string]$RunName,
  [int]$RunTimeoutMs = 90000,
  [int]$ToolTimeoutSec = 120,
  [int]$CheckpointTimeoutSec = 60,
  [int[]]$PostExitDelaysSec = @(0, 5, 30)
)

# Phase 2B.2.1 测试编排辅助（可选）：
# 当 Bot.js 脚本进程崩溃重启后，无障碍代理可能返回 null，Provider 的自动点击无法识别弹窗。
# 本脚本仅作为宿主人工作用：在系统 MediaProjectionPermissionActivity 仍显示 >900ms 时，
# 通过 ADB 点击已由无障碍 bounds 验证过的“立即开始”按钮，并逐次记录到 host_dialog_assist.log.jsonl。
# 它不修改 Provider、不吞掉错误；使用了该兜底的测试会在报告中明确标注。

$ErrorActionPreference = 'Stop'
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
$evidenceDir = Join-Path $PSScriptRoot '..\evidence'
$out = Join-Path $PSScriptRoot "..\evidence\$RunName"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$flag = Join-Path $env:TEMP ("audit_dialog_assist_stop_{0}.flag" -f $PID)
$log = Join-Path $out 'host_dialog_assist.log.jsonl'
Remove-Item -LiteralPath $flag -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $log -ErrorAction SilentlyContinue

$job = Start-Job -ScriptBlock {
  param($adb, $flag, $log)
  while (-not (Test-Path -LiteralPath $flag)) {
    try {
      $f = (& $adb -s emulator-5554 shell 'dumpsys window | grep mCurrentFocus | tail -1' 2>$null | Out-String).Trim()
      if ($f -match 'MediaProjectionPermissionActivity') {
        Start-Sleep -Milliseconds 900
        $f2 = (& $adb -s emulator-5554 shell 'dumpsys window | grep mCurrentFocus | tail -1' 2>$null | Out-String).Trim()
        if ($f2 -match 'MediaProjectionPermissionActivity') {
          $msg = [pscustomobject]@{
            at = (Get-Date).ToString('o'); action = 'input_tap'; x = 566; y = 831; focus = $f2
          }
          & $adb -s emulator-5554 shell 'input tap 566 831' | Out-Null
          ($msg | ConvertTo-Json -Compress) | Add-Content -LiteralPath $log -Encoding utf8
          Start-Sleep -Milliseconds 600
        }
      }
    } catch { }
    Start-Sleep -Milliseconds 250
  }
} -ArgumentList $adb, $flag, $log

try {
  & (Join-Path $PSScriptRoot 'run_resource_audit.ps1') -ScriptName $ScriptName -RunName $RunName `
    -RunTimeoutMs $RunTimeoutMs -ToolTimeoutSec $ToolTimeoutSec -CheckpointTimeoutSec $CheckpointTimeoutSec `
    -PostExitDelaysSec $PostExitDelaysSec
} finally {
  New-Item -ItemType File -Path $flag -Force | Out-Null
  Wait-Job $job -Timeout 5 | Out-Null
  Stop-Job $job -ErrorAction SilentlyContinue
  Remove-Job $job -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $flag -ErrorAction SilentlyContinue
}

if (Test-Path -LiteralPath $log) {
  $lines = @(Get-Content -LiteralPath $log)
  Write-Output ("HOST_DIALOG_ASSIST taps=" + $lines.Count + " log=" + $log)
} else {
  Write-Output 'HOST_DIALOG_ASSIST taps=0'
}