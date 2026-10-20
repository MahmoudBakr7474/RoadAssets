# صورة بأبعاد وحجم صورة iPhone حقيقية (12 ميجابكسل) — لاختبار سعة الأوفلاين.
# الضوضاء مقصودة: الصورة المسطّحة تنضغط إلى حجم غير واقعي.
Add-Type -AssemblyName System.Drawing
$out = if ($args[0]) { $args[0] } else { Join-Path $PSScriptRoot 'big-photo.jpg' }
$w = 4032; $h = 3024

$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

$sky = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$h)),
    [System.Drawing.Color]::FromArgb(150,190,225), [System.Drawing.Color]::FromArgb(225,232,238))
$g.FillRectangle($sky, 0, 0, $w, $h)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(126,122,112))), 0, [int]($h*0.55), $w, $h)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(176,172,165))), 0, [int]($h*0.40), $w, [int]($h*0.14))

# ضوضاء: تمنع الضغط المفرط فيصير الحجم قريباً من صورة كاميرا فعلية
$rnd = New-Object System.Random 7
for ($i = 0; $i -lt 45000; $i++) {
    $x = $rnd.Next(0, $w); $y = $rnd.Next([int]($h*0.40), $h)
    $v = $rnd.Next(70, 200)
    $br = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(110, $v, $v, $v))
    $g.FillEllipse($br, $x, $y, $rnd.Next(4,26), $rnd.Next(4,26))
    $br.Dispose()
}
$crack = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(55,50,45)), 14
for ($i = 0; $i -lt 60; $i++) {
    $x = $rnd.Next(0, $w); $y = $rnd.Next([int]($h*0.60), $h)
    $g.DrawLine($crack, $x, $y, $x + $rnd.Next(-120,120), $y + $rnd.Next(-90,90))
}

$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$pars = New-Object System.Drawing.Imaging.EncoderParameters 1
$pars.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 92L
$bmp.Save($out, $enc, $pars)
$g.Dispose(); $bmp.Dispose()

$mb = [math]::Round((Get-Item $out).Length / 1MB, 2)
Write-Output ("{0}x{1}  —  {2} MB  ->  {3}" -f $w, $h, $mb, $out)
