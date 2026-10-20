# صورة 4032×3024 بحجم مستهدَف بالميجابايت، للاختبارات.
# يضبط كثافة التفاصيل ثم يبحث عن جودة JPEG التي تصل بالحجم إلى الهدف.
#   .\make-photo-sized.ps1 <الهدف بالميجا> [المسار]
param([double]$TargetMB = 3.0, [string]$Out = "$PSScriptRoot\photo-3mb.jpg")

Add-Type -AssemblyName System.Drawing
$w = 4032; $h = 3024

function New-Scene([int]$dots) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $sky = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$h)),
        [System.Drawing.Color]::FromArgb(150,190,225), [System.Drawing.Color]::FromArgb(225,232,238))
    $g.FillRectangle($sky, 0, 0, $w, $h)
    $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(126,122,112))), 0, [int]($h*0.42), $w, $h)

    # حصى وشروخ: تفاصيل دقيقة تشبه سطح أسفلت حقيقي، وهي ما يرفع حجم JPEG
    $rnd = New-Object System.Random 11
    for ($i = 0; $i -lt $dots; $i++) {
        $x = $rnd.Next(0, $w); $y = $rnd.Next([int]($h*0.42), $h)
        $v = $rnd.Next(55, 215)
        $br = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150, $v, $v, ($v - $rnd.Next(0,18))))
        $g.FillEllipse($br, $x, $y, $rnd.Next(2,14), $rnd.Next(2,14))
        $br.Dispose()
    }
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(50,46,42)), 9
    for ($i = 0; $i -lt 220; $i++) {
        $x = $rnd.Next(0, $w); $y = $rnd.Next([int]($h*0.5), $h)
        $g.DrawLine($pen, $x, $y, $x + $rnd.Next(-160,160), $y + $rnd.Next(-120,120))
    }
    $pen.Dispose(); $g.Dispose()
    return $bmp
}

function Save-At([System.Drawing.Bitmap]$bmp, [string]$path, [long]$q) {
    $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    $p = New-Object System.Drawing.Imaging.EncoderParameters 1
    $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), $q
    $bmp.Save($path, $enc, $p)
    return (Get-Item $path).Length / 1MB
}

$bmp = New-Scene 260000
$best = $null
foreach ($q in 99, 97, 95, 92, 88, 84, 78) {
    $mb = Save-At $bmp $Out $q
    Write-Output ("  جودة {0,3} ->  {1,6:N2} MB" -f $q, $mb)
    if ($null -eq $best -or [math]::Abs($mb - $TargetMB) -lt [math]::Abs($best.mb - $TargetMB)) {
        $best = @{ q = $q; mb = $mb }
    }
    if ($mb -le $TargetMB) { break }
}
$final = Save-At $bmp $Out $best.q
$bmp.Dispose()
Write-Output ""
Write-Output ("النتيجة: {0}x{1}  —  {2:N2} MB  (جودة {3})" -f $w, $h, $final, $best.q)
Write-Output ("المسار : {0}" -f $Out)
