$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $dir=Join-Path $PSScriptRoot 'astra-taskbar-lyrics'
    $manifest=Get-Content -LiteralPath (Join-Path $dir 'mod.json') -Encoding UTF8 -Raw | ConvertFrom-Json
    if($manifest.id -ne 'astra-taskbar-lyrics' -or $manifest.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$'){throw '清单格式错误'}
    $net=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
    $refs=@('PresentationCore','PresentationFramework','WindowsBase','UIAutomationClient','UIAutomationTypes') | ForEach-Object { "/reference:$net\WPF\$_.dll" }
    & "$net\csc.exe" /nologo /utf8output /reference:System.Xaml.dll /optimize+ /target:winexe /codepage:65001 /platform:x64 /out:astra-taskbar-lyrics\AstraLyrics.exe /reference:System.Web.Extensions.dll @refs Program.cs Shell.cs Overlay.cs
    if($LASTEXITCODE -ne 0){throw '编译失败'}
    $items=@('mod.json','main.cjs','client.mjs','timing.cjs','preview.png','AstraLyrics.exe','LICENSE') | ForEach-Object {Join-Path $dir $_}
    $zip=Join-Path $PSScriptRoot "$($manifest.id)-$($manifest.version).zip"
    Compress-Archive -LiteralPath $items -DestinationPath $zip -CompressionLevel Optimal -Force
    Get-FileHash -LiteralPath $zip -Algorithm SHA256
} finally { Pop-Location }
