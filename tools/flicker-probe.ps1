Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;using System.Text;using System.Runtime.InteropServices;
public class W2{
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
 public delegate bool EnumProc(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 public struct RECT{public int L,T,R,B;}
}
"@
# 采样桌宠窗口的亮度波动，用来确认待机时不闪烁
$ids = (Get-Process | Where-Object { $_.ProcessName -like '*鲸汐*' }).Id
if (-not $ids) { Write-Output 'pet process not running'; exit 1 }
$script:r = $null
[W2]::EnumWindows({ param($h, $p) $sb = New-Object System.Text.StringBuilder 256; [void][W2]::GetWindowTextW($h, $sb, 256); $pid2 = 0; [void][W2]::GetWindowThreadProcessId($h, [ref]$pid2); if ($ids -contains [int]$pid2) { $rect = New-Object W2+RECT; [void][W2]::GetWindowRect($h, [ref]$rect); $w = $rect.R - $rect.L; $hh = $rect.B - $rect.T; if ($w -gt 100 -and $w -lt 400 -and $hh -gt 100 -and $hh -lt 400) { $script:r = $rect } }; return $true }, [IntPtr]::Zero) | Out-Null
if (-not $r) { 'NO WINDOW'; exit 1 }
$L = $r.L; $T = $r.T; $W = $r.R - $r.L; $H = $r.B - $r.T
$vals = @()
for ($i = 0; $i -lt 80; $i++) {
  $bmp = New-Object System.Drawing.Bitmap $W, $H
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($L, $T, 0, 0, (New-Object System.Drawing.Size $W, $H))
  $g.Dispose()
  $lum = 0.0; $n = 0
  for ($y = 0; $y -lt $H; $y += 4) { for ($x = 0; $x -lt $W; $x += 4) { $c = $bmp.GetPixel($x, $y); $lum += (0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B); $n++ } }
  $vals += [math]::Round($lum / $n, 2)
  $bmp.Dispose()
  Start-Sleep -Milliseconds 45
}
$max = ($vals | Measure-Object -Maximum).Maximum
$min = ($vals | Measure-Object -Minimum).Minimum
$diff = @(); for ($i = 1; $i -lt $vals.Count; $i++) { $diff += [math]::Round([math]::Abs($vals[$i] - $vals[$i - 1]), 2) }
$spikes = ($diff | Where-Object { $_ -gt 1.2 }).Count
"win=${W}x${H} lum_min=$min lum_max=$max range=$([math]::Round($max - $min, 2)) step_max=$(($diff | Measure-Object -Maximum).Maximum) spikes_gt1.2=$spikes / $($diff.Count)"
$vals -join ','
