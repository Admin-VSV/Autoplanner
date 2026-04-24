Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath(
  [float]$x,
  [float]$y,
  [float]$width,
  [float]$height,
  [float]$radius
) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $radius * 2

  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
  $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()

  return $path
}

function Set-CanvasQuality($graphics) {
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
}

function Get-Color([string]$hex, [int]$alpha = 255) {
  $color = [System.Drawing.ColorTranslator]::FromHtml($hex)
  return [System.Drawing.Color]::FromArgb($alpha, $color.R, $color.G, $color.B)
}

function Draw-StudyPlannerMark(
  $graphics,
  [bool]$withBackground
) {
  $ink = Get-Color '#21352C'
  $paper = Get-Color '#FCFAF6'
  $paperShade = Get-Color '#F3EBDF'
  $sage = Get-Color '#AFC2B4'
  $sand = Get-Color '#E5D9C8'
  $coral = Get-Color '#DB7D58'
  $coralShadow = Get-Color '#BC6544' 90

  if ($withBackground) {
    $gradientBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
      ([System.Drawing.PointF]::new(0, 0)),
      ([System.Drawing.PointF]::new(1024, 1024)),
      (Get-Color '#2A4B3F'),
      (Get-Color '#14261F')
    )
    $graphics.FillRectangle($gradientBrush, 0, 0, 1024, 1024)
    $gradientBrush.Dispose()

    $glowBrush = New-Object System.Drawing.SolidBrush (Get-Color '#F7E4BF' 34)
    $graphics.FillEllipse($glowBrush, 96, 84, 604, 604)
    $glowBrush.Dispose()

    $depthBrush = New-Object System.Drawing.SolidBrush (Get-Color '#0E1814' 36)
    $graphics.FillEllipse($depthBrush, 610, 600, 360, 360)
    $depthBrush.Dispose()
  }

  $shadowPath = New-RoundedRectPath 322 242 424 548 94
  $shadowBrush = New-Object System.Drawing.SolidBrush ($sage)
  $graphics.FillPath($shadowBrush, $shadowPath)
  $shadowBrush.Dispose()
  $shadowPath.Dispose()

  $pagePath = New-RoundedRectPath 248 182 456 580 96
  $pageBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    ([System.Drawing.PointF]::new(248, 182)),
    ([System.Drawing.PointF]::new(704, 762)),
    $paper,
    $paperShade
  )
  $graphics.FillPath($pageBrush, $pagePath)
  $pageBrush.Dispose()

  $pageStroke = New-Object System.Drawing.Pen ($sand, 7)
  $pageStroke.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawPath($pageStroke, $pagePath)

  $sheenPath = New-RoundedRectPath 276 214 220 196 54
  $sheenBrush = New-Object System.Drawing.SolidBrush (Get-Color '#FFFFFF' 54)
  $graphics.SetClip($pagePath)
  $graphics.FillPath($sheenBrush, $sheenPath)
  $graphics.ResetClip()
  $sheenBrush.Dispose()
  $sheenPath.Dispose()

  $tabPath = New-RoundedRectPath 346 232 260 44 22
  $tabBrush = New-Object System.Drawing.SolidBrush ($ink)
  $graphics.FillPath($tabBrush, $tabPath)
  $tabBrush.Dispose()
  $tabPath.Dispose()

  $dotBrush = New-Object System.Drawing.SolidBrush ($ink)
  $linePen = New-Object System.Drawing.Pen ((Get-Color '#758D82'), 20)
  $linePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $linePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

  $rows = @(
    @{ Y = 372; Width = 238 },
    @{ Y = 470; Width = 188 }
  )

  foreach ($row in $rows) {
    $graphics.FillEllipse($dotBrush, 336, $row.Y - 14, 28, 28)
    $graphics.DrawLine($linePen, 402, $row.Y, 402 + $row.Width, $row.Y)
  }

  $dotBrush.Dispose()
  $linePen.Dispose()

  $checkShadowPen = New-Object System.Drawing.Pen ($coralShadow, 78)
  $checkShadowPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkShadowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkShadowPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawLines(
    $checkShadowPen,
    @(
      [System.Drawing.Point]::new(396, 590),
      [System.Drawing.Point]::new(494, 688),
      [System.Drawing.Point]::new(690, 446)
    )
  )
  $checkShadowPen.Dispose()

  $checkPen = New-Object System.Drawing.Pen ($coral, 74)
  $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawLines(
    $checkPen,
    @(
      [System.Drawing.Point]::new(386, 576),
      [System.Drawing.Point]::new(480, 670),
      [System.Drawing.Point]::new(676, 428)
    )
  )
  $checkPen.Dispose()

  $pageStroke.Dispose()
  $pagePath.Dispose()
}

function Save-BrandBitmap(
  [string]$path,
  [int]$size,
  [bool]$withBackground
) {
  $bitmap = New-Object System.Drawing.Bitmap $size, $size
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  Set-CanvasQuality $graphics
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $scale = $size / 1024.0
  $graphics.ScaleTransform($scale, $scale)
  Draw-StudyPlannerMark $graphics $withBackground

  $directory = Split-Path -Parent $path
  if (-not (Test-Path $directory)) {
    New-Item -ItemType Directory -Path $directory | Out-Null
  }

  $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
}

function Write-LogoSvg(
  [string]$path,
  [bool]$withBackground
) {
  $background = if ($withBackground) {
@"
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2A4B3F" />
      <stop offset="100%" stop-color="#14261F" />
    </linearGradient>
    <linearGradient id="page" x1="30%" y1="18%" x2="70%" y2="92%">
      <stop offset="0%" stop-color="#FCFAF6" />
      <stop offset="100%" stop-color="#F3EBDF" />
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)" />
  <circle cx="398" cy="386" r="302" fill="#F7E4BF" fill-opacity="0.16" />
  <circle cx="790" cy="780" r="180" fill="#0E1814" fill-opacity="0.14" />
"@
  } else {
    ''
  }

  $svg = @"
<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg">
$background
  <rect x="322" y="242" width="424" height="548" rx="94" fill="#AFC2B4" />
  <rect x="248" y="182" width="456" height="580" rx="96" fill="url(#page)" stroke="#E5D9C8" stroke-width="7" />
  <path d="M276 268C276 238.177 300.177 214 330 214H496V410H330C300.177 410 276 385.823 276 356V268Z" fill="white" fill-opacity="0.21" />
  <rect x="346" y="232" width="260" height="44" rx="22" fill="#21352C" />
  <circle cx="350" cy="372" r="14" fill="#21352C" />
  <circle cx="350" cy="470" r="14" fill="#21352C" />
  <path d="M402 372H640" stroke="#758D82" stroke-width="20" stroke-linecap="round" />
  <path d="M402 470H590" stroke="#758D82" stroke-width="20" stroke-linecap="round" />
  <path d="M396 590L494 688L690 446" stroke="#BC6544" stroke-opacity="0.35" stroke-width="78" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M386 576L480 670L676 428" stroke="#DB7D58" stroke-width="74" stroke-linecap="round" stroke-linejoin="round" />
</svg>
"@

  $directory = Split-Path -Parent $path
  if (-not (Test-Path $directory)) {
    New-Item -ItemType Directory -Path $directory | Out-Null
  }

  Set-Content -Path $path -Value $svg -NoNewline
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$assets = Join-Path $root 'assets'
$brand = Join-Path $assets 'brand'

Save-BrandBitmap (Join-Path $assets 'icon.png') 1024 $true
Save-BrandBitmap (Join-Path $brand 'logo-tile.png') 1024 $true
Save-BrandBitmap (Join-Path $assets 'favicon.png') 256 $true
Save-BrandBitmap (Join-Path $assets 'adaptive-icon.png') 1024 $false
Save-BrandBitmap (Join-Path $assets 'splash-icon.png') 1024 $false
Save-BrandBitmap (Join-Path $brand 'logo-mark.png') 1024 $false
Save-BrandBitmap (Join-Path $brand 'logo-mark@512.png') 512 $false

Write-LogoSvg (Join-Path $brand 'logo-tile.svg') $true
Write-LogoSvg (Join-Path $brand 'logo-mark.svg') $false
