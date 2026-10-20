# صورة جسر اصطناعية لاختبارات الواجهة — بأبعاد صورة هاتف حقيقية
Add-Type -AssemblyName System.Drawing
$out = if ($args[0]) { $args[0] } else { Join-Path $PSScriptRoot 'test-bridge.jpg' }
$w = 2016; $h = 1512
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$sky = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$h)),
    [System.Drawing.Color]::FromArgb(150,190,225), [System.Drawing.Color]::FromArgb(225,232,238))
$g.FillRectangle($sky, 0, 0, $w, $h)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(126,122,112))), 0, [int]($h*0.62), $w, $h)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(176,172,165))), 0, [int]($h*0.42), $w, [int]($h*0.12))
$pier = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150,146,139))
foreach ($x in 260, 900, 1540) { $g.FillRectangle($pier, $x, [int]($h*0.54), 150, [int]($h*0.14)) }
$crack = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(60,55,50)), 7
$g.DrawLines($crack, @(
  (New-Object System.Drawing.Point(980,  [int]($h*0.44))),
  (New-Object System.Drawing.Point(1010, [int]($h*0.48))),
  (New-Object System.Drawing.Point(985,  [int]($h*0.51))),
  (New-Object System.Drawing.Point(1025, [int]($h*0.54)))))
$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$pars = New-Object System.Drawing.Imaging.EncoderParameters 1
$pars.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 92L
$bmp.Save($out, $enc, $pars)
$g.Dispose(); $bmp.Dispose()
Write-Output ("test photo: {0} KB  ->  {1}" -f [math]::Round((Get-Item $out).Length/1KB), $out)
