param(
  [string]$Version = '0.4.1'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $root 'dist\build'
$releaseDir = Join-Path $root 'dist\release'
$payloadDir = Join-Path $buildDir 'payload'
$payloadApp = Join-Path $payloadDir 'app'
$payloadRuntime = Join-Path $payloadDir 'runtime'
$makensis = 'C:\Program Files (x86)\NSIS\makensis.exe'
$nsisScript = Join-Path $root 'installer\setup.nsi'
$releaseExe = Join-Path $releaseDir ("copilot-zh-setup-$Version.exe")

if (-not (Test-Path -LiteralPath $makensis)) { throw "找不到 NSIS：$makensis" }
if (-not (Test-Path -LiteralPath $nsisScript)) { throw "找不到 NSIS 脚本：$nsisScript" }

Write-Host "清理 dist..."
if (Test-Path -LiteralPath $buildDir) { Remove-Item -LiteralPath $buildDir -Recurse -Force }
if (Test-Path -LiteralPath $releaseDir) { Remove-Item -LiteralPath $releaseDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $payloadApp, $payloadRuntime, $releaseDir | Out-Null

Write-Host "收集应用源码..."
Copy-Item -LiteralPath (Join-Path $root 'src') -Destination (Join-Path $payloadApp 'src') -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'dict') -Destination (Join-Path $payloadApp 'dict') -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'package.json') -Destination (Join-Path $payloadApp 'package.json') -Force
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination (Join-Path $payloadApp 'README.md') -Force
Copy-Item -LiteralPath (Join-Path $root 'installer\config.json') -Destination (Join-Path $payloadDir 'config.json') -Force

$iconPath = Join-Path $env:LOCALAPPDATA 'Programs\GitHub Copilot\icons\icon.ico'
$iconArg = @()
$buildIcon = $null
if (Test-Path -LiteralPath $iconPath) {
  $buildIcon = Join-Path $buildDir 'icon.ico'
  Copy-Item -LiteralPath $iconPath -Destination $buildIcon -Force
  $iconArg = @("/DICON=$buildIcon")
}

Write-Host "编译 Rust 启动器..."
$cargo = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'
if (-not (Test-Path -LiteralPath $cargo)) {
  $cargoCommand = Get-Command cargo -ErrorAction SilentlyContinue
  if ($cargoCommand) { $cargo = $cargoCommand.Source }
}
if (-not (Test-Path -LiteralPath $cargo)) { throw "找不到 cargo；请先安装 Rust GNU 工具链" }
$launcherManifest = Join-Path $root 'launcher\Cargo.toml'
& $cargo build --release --target x86_64-pc-windows-gnu --manifest-path $launcherManifest
if ($LASTEXITCODE -ne 0) { throw "Rust 启动器编译失败：$LASTEXITCODE" }
$launcherExe = Join-Path $root 'launcher\target\x86_64-pc-windows-gnu\release\launcher.exe'
if (-not (Test-Path -LiteralPath $launcherExe)) { throw "Rust 启动器未生成：$launcherExe" }

Write-Host "写入启动器版本信息与图标..."
$rcedit = Join-Path $env:LOCALAPPDATA 'copilot-zh-build\rcedit-x64.exe'
$rceditHash = '3E7801DB1A5EDBEC91B49A24A094AAD776CB4515488EA5A4CA2289C400EADE2A'
$rceditUrl = 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $rcedit) | Out-Null
if (-not (Test-Path -LiteralPath $rcedit) -or (Get-FileHash -LiteralPath $rcedit -Algorithm SHA256).Hash -ne $rceditHash) {
  Invoke-WebRequest -Uri $rceditUrl -OutFile $rcedit -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $rcedit -Algorithm SHA256).Hash -ne $rceditHash) { throw "rcedit 校验失败" }
$rceditArgs = @(
  $launcherExe,
  '--set-file-version', "$Version.0",
  '--set-product-version', "$Version.0",
  '--set-version-string', 'FileDescription', 'GitHub Copilot 中文版启动器',
  '--set-version-string', 'ProductName', 'GitHub Copilot 中文版',
  '--set-version-string', 'CompanyName', 'copilot-zh',
  '--set-version-string', 'InternalName', 'copilot-zh-launcher',
  '--set-version-string', 'OriginalFilename', 'launcher.exe',
  '--set-version-string', 'LegalCopyright', 'MIT'
)
if ($buildIcon) { $rceditArgs += @('--set-icon', $buildIcon) }
& $rcedit @rceditArgs
if ($LASTEXITCODE -ne 0) { throw "rcedit 写入失败：$LASTEXITCODE" }
Copy-Item -LiteralPath $launcherExe -Destination (Join-Path $payloadDir 'launcher.exe') -Force

Write-Host "收集 Node 运行时..."
$nodeExe = (Get-Command node).Source
if (-not $nodeExe) { throw "找不到 node.exe" }
Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $payloadRuntime 'node.exe') -Force
$nodeLicense = Join-Path (Split-Path -Parent $nodeExe) 'LICENSE'
if (Test-Path -LiteralPath $nodeLicense) {
  Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $payloadRuntime 'node.LICENSE.txt') -Force
}

Write-Host "编译 NSIS 安装包..."
Push-Location (Join-Path $root 'installer')
try {
  & $makensis /V2 "/DVERSION=$Version" "/DPAYLOAD=$payloadDir" "/DOUTFILE=$releaseExe" @iconArg 'setup.nsi'
  if ($LASTEXITCODE -ne 0) { throw "NSIS 编译失败：$LASTEXITCODE" }
} finally {
  Pop-Location
}
if (-not (Test-Path -LiteralPath $releaseExe)) { throw "安装包未生成：$releaseExe" }

$releaseConfig = Get-Content -LiteralPath (Join-Path $root 'installer\config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$info = @(
  "GitHub Copilot 中文版 $Version",
  "",
  "官方最新版页面：",
  $releaseConfig.official.latest,
  "",
  "官方最新版下载：",
  $releaseConfig.official.downloadUrl,
  "",
  "安装包会自动下载并静默安装官方最新版，然后部署汉化运行时并创建开始菜单快捷方式。",
  "源码由 GitHub Release 自动附带，不再单独打包 source zip。"
) -join [Environment]::NewLine
Set-Content -LiteralPath (Join-Path $releaseDir 'release-info.txt') -Value $info -Encoding UTF8

$hashLines = Get-ChildItem -LiteralPath $releaseDir -File |
  Where-Object { $_.Name -ne 'SHA256SUMS.md' } |
  ForEach-Object {
    $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $($_.Name)"
  }
Set-Content -LiteralPath (Join-Path $releaseDir 'SHA256SUMS.md') -Value $hashLines -Encoding ASCII

Write-Host ""
Write-Host "Release 产物：" -ForegroundColor Green
Get-ChildItem -LiteralPath $releaseDir -File | Select-Object Name, Length | Format-Table -AutoSize