Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;using System.Text;using System.Runtime.InteropServices;
public class M{
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
 public delegate bool EnumProc(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out RECT p);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,int e);
 public struct RECT{public int L,T,R,B;}
}
"@
# 右键桌宠后截一张右键菜单图，输出到 qa/menu.png
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'release\鲸汐桌宠\鲸汐桌宠.exe'
if (-not (Test-Path $exe)) { Write-Output "release exe not found: $exe"; exit 1 }
$proc = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 5
$ids = (Get-Process | Where-Object { $_.ProcessName -like '*鲸汐*' }).Id
$script:rect = $null
[M]::EnumWindows({ param($h, $p)
    $p2 = 0
    [void][M]::GetWindowThreadProcessId($h, [ref]$p2)
    if ($ids -contains $p2) {
      $r = New-Object M+RECT
      [void][M]::GetWindowRect($h, [ref]$r)
      if (($r.R - $r.L) -gt 100 -and ($r.B - $r.T) -gt 100) { $script:rect = $r }
    }
    return $true
  }, [IntPtr]::Zero) | Out-Null
if (-not $script:rect) { Write-Output 'pet window not found'; exit 1 }
$r = $script:rect
$cx = [int](($r.L + $r.R) / 2)
$cy = [int](($r.T + $r.B) / 2)
$old = New-Object M+RECT
[void][M]::GetCursorPos([ref]$old)
[void][M]::SetCursorPos($cx, $cy)
Start-Sleep -Milliseconds 300
[M]::mouse_event(0x0008, 0, 0, 0, 0)
[M]::mouse_event(0x0010, 0, 0, 0, 0)
Start-Sleep -Milliseconds 900
$left = [Math]::Max(0, $cx - 460)
$top = [Math]::Max(0, $cy - 560)
$w = [Math]::Min(560, [Math]::Max($cx + 120, 600) - $left)
$h2 = [Math]::Min(680, $cy + 90 - $top)
$bmp = New-Object System.Drawing.Bitmap $w, $h2
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($left, $top, 0, 0, (New-Object System.Drawing.Size $w, $h2))
$g.Dispose()
$out = Join-Path $root 'qa\menu.png'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $out) | Out-Null
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
[void][M]::SetCursorPos($old.L, $old.T)
Write-Output "saved $out rect=$($r.L),$($r.T),$($r.R),$($r.B)"
