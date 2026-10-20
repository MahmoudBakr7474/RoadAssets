# ============================================================
#  توليد أيقونات التطبيق — من غير أي برنامج أو مكتبة خارجية
#  الطريقة: System.Drawing اللي جاي مع ويندوز
#
#  التشغيل:  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
# ============================================================

Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\web\icons'
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }

function New-RoadIcon {
    param([int]$Size, [string]$Path)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g   = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

    $navy   = [System.Drawing.ColorTranslator]::FromHtml('#1a1f71')
    $asph   = [System.Drawing.ColorTranslator]::FromHtml('#eef1f8')
    $orange = [System.Drawing.ColorTranslator]::FromHtml('#f97316')

    $g.Clear($navy)

    # معامل التحجيم — التصميم متظبط على 512
    $s = $Size / 512.0
    $cx = 256.0 * $s

    # الطريق: شبه منحرف بيضيق لفوق (منظور)
    $road = New-Object 'System.Drawing.PointF[]' 4
    $road[0] = New-Object System.Drawing.PointF ([single](146*$s)), ([single](468*$s))
    $road[1] = New-Object System.Drawing.PointF ([single](366*$s)), ([single](468*$s))
    $road[2] = New-Object System.Drawing.PointF ([single](298*$s)), ([single](104*$s))
    $road[3] = New-Object System.Drawing.PointF ([single](214*$s)), ([single](104*$s))

    $brushRoad = New-Object System.Drawing.SolidBrush $asph
    $g.FillPolygon($brushRoad, $road)

    # الشرط البرتقالي في النص، بيصغّر كل ما يبعد
    $segs = @(
        @{ y0=442; y1=384; w0=21; w1=18 },
        @{ y0=346; y1=296; w0=17; w1=14 },
        @{ y0=262; y1=220; w0=13; w1=11 },
        @{ y0=190; y1=152; w0=10; w1=8  }
    )
    $brushDash = New-Object System.Drawing.SolidBrush $orange
    foreach ($seg in $segs) {
        $p = New-Object 'System.Drawing.PointF[]' 4
        $p[0] = New-Object System.Drawing.PointF ([single](($cx - $seg.w0*$s))), ([single]($seg.y0*$s))
        $p[1] = New-Object System.Drawing.PointF ([single](($cx + $seg.w0*$s))), ([single]($seg.y0*$s))
        $p[2] = New-Object System.Drawing.PointF ([single](($cx + $seg.w1*$s))), ([single]($seg.y1*$s))
        $p[3] = New-Object System.Drawing.PointF ([single](($cx - $seg.w1*$s))), ([single]($seg.y1*$s))
        $g.FillPolygon($brushDash, $p)
    }

    # قوس الجسر فوق الطريق
    $penArc = New-Object System.Drawing.Pen $orange, ([single](26*$s))
    $penArc.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $penArc.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawArc($penArc, [single](118*$s), [single](54*$s), [single](276*$s), [single](168*$s), 180, 180)

    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)

    $penArc.Dispose(); $brushRoad.Dispose(); $brushDash.Dispose()
    $g.Dispose(); $bmp.Dispose()

    $kb = [math]::Round((Get-Item $Path).Length / 1KB, 1)
    Write-Output ("  {0,-24} {1}x{1}  {2} KB" -f (Split-Path $Path -Leaf), $Size, $kb)
}

Write-Output 'بيولّد الأيقونات...'
New-RoadIcon -Size 192 -Path (Join-Path $outDir 'icon-192.png')
New-RoadIcon -Size 512 -Path (Join-Path $outDir 'icon-512.png')
New-RoadIcon -Size 180 -Path (Join-Path $outDir 'apple-touch-icon.png')
Write-Output ('تمام — الأيقونات في: ' + (Resolve-Path $outDir))
