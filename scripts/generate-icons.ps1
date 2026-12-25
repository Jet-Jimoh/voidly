Add-Type -AssemblyName System.Drawing

function New-IconFromSource {
    param(
        [string]$SourcePath,
        [int]$Size,
        [string]$OutPath,
        [bool]$Rounded = $false
    )

    $src = [System.Drawing.Image]::FromFile($SourcePath)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    if ($Rounded) {
        # Clip to a rounded-rect badge shape, leaving the four corners
        # transparent. Only for icons shown as-is (favicon, icon-192/512)
        # — NOT the maskable icon or apple-touch-icon, since those platforms
        # apply their own corner mask and a pre-rounded source renders wrong.
        $cornerRadius = $Size * 0.2
        $d = $cornerRadius * 2
        $clipPath = New-Object System.Drawing.Drawing2D.GraphicsPath
        $clipPath.AddArc(0, 0, $d, $d, 180, 90)
        $clipPath.AddArc(($Size - $d), 0, $d, $d, 270, 90)
        $clipPath.AddArc(($Size - $d), ($Size - $d), $d, $d, 0, 90)
        $clipPath.AddArc(0, ($Size - $d), $d, $d, 90, 90)
        $clipPath.CloseFigure()
        $g.SetClip($clipPath)
    }

    $destRect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
    $g.DrawImage($src, $destRect, 0, 0, $src.Width, $src.Height, [System.Drawing.GraphicsUnit]::Pixel)

    if ($Rounded) { $g.ResetClip() }

    $dir = Split-Path $OutPath -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $g.Dispose()
    $bmp.Dispose()
    $src.Dispose()
}

$base = "c:\dev\AI-Games\public\icons"
$normalSource = "$base\new-icon-normal.png"
$maskableSource = "$base\new-icon-maskable.png"

# Rounded badge variants — rendered as-is, so we clip the corners ourselves.
New-IconFromSource -SourcePath $normalSource -Size 512 -OutPath "$base\icon-512.png" -Rounded $true
New-IconFromSource -SourcePath $normalSource -Size 192 -OutPath "$base\icon-192.png" -Rounded $true
New-IconFromSource -SourcePath $normalSource -Size 32 -OutPath "$base\favicon-32.png" -Rounded $true

# Square, uncropped — iOS applies its own corner mask to the apple-touch-icon.
New-IconFromSource -SourcePath $normalSource -Size 180 -OutPath "$base\apple-touch-icon.png" -Rounded $false

# Full-bleed, uncropped — Android applies its own adaptive-icon mask to maskable icons.
New-IconFromSource -SourcePath $maskableSource -Size 512 -OutPath "$base\maskable-icon-512.png" -Rounded $false

Write-Output "Icons generated in $base"
