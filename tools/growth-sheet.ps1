Add-Type -AssemblyName System.Drawing
# 把三形态各自的待机/睡觉/生病立绘拼成一张对比图，输出到 qa/growth-compare.png
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'src\assets\pet'
$qa = Join-Path $root 'qa'
New-Item -ItemType Directory -Force -Path $qa > $null
$names = @(
  "loli-idle-01.png", "loli-sleep-01.png", "loli-sick-01.png",
  "idle-01.png", "sleep-01.png", "sick-01.png",
  "lady-idle-01.png", "lady-sleep-01.png", "lady-sick-01.png"
)
$sheet = New-Object System.Drawing.Bitmap 1536, 1536
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.Clear([System.Drawing.Color]::FromArgb(236, 246, 255))
$i = 0
foreach ($name in $names) {
  $img = [System.Drawing.Bitmap]::FromFile((Join-Path $src $name))
  $col = [int][math]::Floor($i / 3)
  $row = $i % 3
  $g.DrawImage($img, ($col * 512), ($row * 512), 512, 512)
  $img.Dispose()
  $i += 1
}
$g.Dispose()
$out = Join-Path $qa 'growth-compare.png'
$sheet.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$sheet.Dispose()
Write-Output "saved $out"
