# صورة فحص بأبعاد محدّدة، فيها دائرة: التشوّه من مدّ الصورة يظهر فيها بالعين.
#   .\make-shot.ps1 -Width 1512 -Height 2016 -Out shot-portrait.jpg
param([int]$Width = 1512, [int]$Height = 2016, [string]$Out = "$PSScriptRoot\shot.jpg")

Add-Type -AssemblyName System.Drawing

$bmp = New-Object System.Drawing.Bitmap($Width, $Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::FromArgb(236, 240, 244))
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(140,150,160))),
    0, [int]($Height * 0.62), $Width, $Height)

# دائرة: لو طلعت بيضاوية في الجدول فالصورة اتمدّت
$d = [Math]::Min($Width, $Height) * 0.55
$x = ($Width - $d) / 2; $y = ($Height - $d) / 2
$g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200,30,40))), $x, $y, $d, $d)
$g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)), ($x + $d*0.18), ($y + $d*0.18), ($d*0.64), ($d*0.64))
$g.DrawEllipse((New-Object System.Drawing.Pen ([System.Drawing.Color]::Black, [int]($d*0.02))), $x, $y, $d, $d)

$f = New-Object System.Drawing.Font('Arial', [int]($d*0.12), [System.Drawing.FontStyle]::Bold)
$g.DrawString("$Width x $Height", $f, [System.Drawing.Brushes]::Black, ($x + $d*0.22), ($y + $d*0.40))

$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$pars = New-Object System.Drawing.Imaging.EncoderParameters 1
$pars.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, 88)
$bmp.Save($Out, $enc, $pars)
$g.Dispose(); $bmp.Dispose()
