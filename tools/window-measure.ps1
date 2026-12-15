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
# 逐帧采样桌宠窗口的平均亮度与深色像素占比，用于定位发黑/发白突变
$ids = (Get-Process | Where-Object { $_.ProcessName -like '*鲸汐*' }).Id
if (-not $ids) { Write-Output 'pet process not running'; exit 1 }
$script:r = $null
[W2]::EnumWindows({ param($h, $p) $sb = New-Object System.Text.StringBuilder 256; [void][W2]::GetWindowTextW($h, $sb, 256); $pid2 = 0; [void][W2]::GetWindowThreadProcessId($h, [ref]$pid2); if ($ids -contains [int]$pid2) { $rect = New-Object W2+RECT; [void][W2]::GetWindowRect($h, [ref]$rect); $w = $rect.R - $rect.L; $hh = $rect.B - $rect.T; if ($w -gt 100 -and $w -lt 400 -and $hh -gt 100 -and $hh -lt 400) { $script:r = $rect } }; return $true }, [IntPtr]::Zero) | Out-Null
if (-not $r) { 'NO WINDOW'; exit 1 }
$L = $r.L; $T = $r.T; $W = $r.R - $r.L; $H = $r.B - $r.T
"win=$L,$T ${W}x${H}"
$frames = @()
for ($i = 0; $i -lt 70; $i++) {
  $bmp = New-Object System.Drawing.Bitmap $W, $H
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($L, $T, 0, 0, (New-Object System.Drawing.Size $W, $H))
  $g.Dispose()
  $lum = 0.0; $dark = 0; $n = 0
  for ($y = 0; $y -lt $H; $y += 4) { for ($x = 0; $x -lt $W; $x += 4) { $c = $bmp.GetPixel($x, $y); $lum += (0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B); if ($c.R -lt 60 -and $c.G -lt 60 -and $c.B -lt 100) { $dark++ }; $n++ } }
  $frames += [pscustomobject]@{ i = $i; lum = [math]::Round($lum / $n, 1); dark = [math]::Round($dark * 100 / $n, 1) }
  $bmp.Dispose()
  Start-Sleep -Milliseconds 55
}
$frames | ForEach-Object { "{0,2}: lum={1,6} dark%={2,5}" -f $_.i, $_.lum, $_.dark }
