# ============================================================
#  سيرفر محلي لتجربة التطبيق على الكمبيوتر
#
#  التشغيل:  powershell -ExecutionPolicy Bypass -File tools\serve.ps1
#  وبعدين افتح:  http://localhost:8080
#
#  ملاحظة مهمة: الكاميرا والـ GPS بيشتغلوا على localhost وعلى https بس.
#  فلو هتجرّب من الموبايل، جرّب من لينك Netlify مش من IP الشبكة المحلية.
# ============================================================

param([int]$Port = 8080)

$webDir = Join-Path $PSScriptRoot '..\web'
$webDir = (Resolve-Path $webDir).Path

$python = (Get-Command python -ErrorAction SilentlyContinue)
if (-not $python) {
    Write-Output 'مش لاقي python على الجهاز. ثبّته أو ارفع الفولدر على Netlify على طول.'
    exit 1
}

Write-Output ''
Write-Output ('بيقدّم الفولدر: ' + $webDir)
Write-Output ('افتح المتصفح على:  http://localhost:' + $Port)
Write-Output 'للإيقاف: Ctrl + C'
Write-Output ''

& $python.Source -m http.server $Port --directory $webDir --bind 127.0.0.1
