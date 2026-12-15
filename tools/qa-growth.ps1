param([int]$Level = 1, [string]$CaptureDir, [string]$GrowthSeen = '')
# 改存档等级后跑一次自动截图，用于核对三形态界面
$root = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $env:APPDATA '鲸汐桌宠\care-state.json'
if (-not (Test-Path $statePath)) { Write-Output "save not found: $statePath"; exit 1 }
$state = Get-Content $statePath -Raw | ConvertFrom-Json
$state.level = $Level
$state.exp = 10
foreach ($pair in @(
    @('illness', 'none'), @('illnessSeverity', 0), @('illnessHours', 0), @('diagnosed', $false),
    @('prescription', $null), @('activity', $null), @('sleepMode', 'auto'), @('awakeUntil', 0),
    @('health', 90), @('satiety', 85), @('mood', 88), @('cleanliness', 88), @('energy', 90)
  )) {
  $state | Add-Member -NotePropertyName $pair[0] -NotePropertyValue $pair[1] -Force
}
if ($GrowthSeen -ne '') { $state | Add-Member -NotePropertyName growthSeen -NotePropertyValue $GrowthSeen -Force }
if (-not ($state.PSObject.Properties.Name -contains 'growthSeen')) { $state | Add-Member -NotePropertyName growthSeen -NotePropertyValue 'loli' -Force }
$state | ConvertTo-Json -Depth 6 | Set-Content $statePath -Encoding UTF8
$env:JINGXI_CAPTURE = $CaptureDir
$exe = Join-Path $root 'release\鲸汐桌宠\鲸汐桌宠.exe'
if (-not (Test-Path $exe)) { Write-Output "release exe not found: $exe"; exit 1 }
$proc = Start-Process -FilePath $exe -PassThru
$proc.WaitForExit(90000) | Out-Null
if (-not $proc.HasExited) { $proc.Kill() }
Write-Output ("level={0} done, exited={1}" -f $Level, $proc.HasExited)
