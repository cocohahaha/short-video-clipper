# Installs the helper of Short Video Clipper for YouTube and Bilibili for this Windows user: yt-dlp,
# ffmpeg, the helper script and its registration with Chrome. Run it through install-windows.cmd.
# Remove it all again with: install-windows.cmd uninstall
param([string]$Action = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar slows downloads in Windows PowerShell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Id = 'fcfknmfhblkopdclogmbmfmkojlpamjg' # fixed by the "key" in manifest.json
$Name = 'short_video_clipper'
$Dir = Join-Path $env:LOCALAPPDATA 'Short Video Clipper'
$Key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$Name"

function Fail([string]$text) { Write-Host "安装没有完成：$text"; exit 1 }

if ($Action -eq 'uninstall') {
  Remove-Item -LiteralPath $Dir -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -Path $Key -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host '已删除本地助手。'
  exit 0
}
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'host.ps1'))) { Fail '请在扩展文件夹的 helper 里运行本程序。' }

$arm = $env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64'
$ytAsset = if ($arm) { 'yt-dlp_arm64.exe' } else { 'yt-dlp.exe' }
$ffAsset = if ($arm) { 'ffmpeg-master-latest-winarm64-gpl-shared.zip' } else { 'ffmpeg-master-latest-win64-gpl-shared.zip' }
$work = Join-Path ([IO.Path]::GetTempPath()) ('svc-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $work | Out-Null

# Downloads $asset from $release and checks it against the release's list of SHA-256 sums.
function Get-Checked([string]$release, [string]$asset, [string]$sums, [string]$file) {
  Invoke-WebRequest -UseBasicParsing -Uri "$release/$asset" -OutFile $file
  Invoke-WebRequest -UseBasicParsing -Uri "$release/$sums" -OutFile "$file.sums"
  $line = Get-Content "$file.sums" | Where-Object { $_ -match "\s\*?$([regex]::Escape($asset))$" } | Select-Object -First 1
  $want = "$line".Split(' ')[0]
  if (-not $want -or (Get-FileHash -Algorithm SHA256 $file).Hash -ne $want.ToUpper()) { Fail "$asset 校验失败，请重新运行。" }
}

try {
  Write-Host '1/3 下载 yt-dlp…'
  Get-Checked 'https://github.com/yt-dlp/yt-dlp/releases/latest/download' $ytAsset 'SHA2-256SUMS' "$work\yt-dlp.exe"
  # The FFmpeg builds the yt-dlp project publishes for it.
  Write-Host '2/3 下载 ffmpeg（约 90 MB）…'
  Get-Checked 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest' $ffAsset 'checksums.sha256' "$work\ffmpeg.zip"
  Expand-Archive -LiteralPath "$work\ffmpeg.zip" -DestinationPath "$work\ffmpeg"
  Write-Host '3/3 安装…'
  New-Item -ItemType Directory -Force $Dir | Out-Null
  Copy-Item -LiteralPath "$work\yt-dlp.exe" -Destination $Dir -Force
  $bin = Get-ChildItem -LiteralPath "$work\ffmpeg" -Recurse -Directory -Filter bin | Select-Object -First 1
  Get-ChildItem -LiteralPath $bin.FullName | Where-Object { $_.Name -notlike 'ffplay*' } | Copy-Item -Destination $Dir -Force
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'host.ps1'), (Join-Path $PSScriptRoot 'host.bat') -Destination $Dir -Force
  Get-ChildItem -LiteralPath $Dir | Unblock-File
  Set-Content -LiteralPath (Join-Path $Dir 'last-update') ''
  $manifest = ConvertTo-Json @{name = $Name; description = 'Short Video Clipper helper for YouTube and Bilibili'; path = (Join-Path $Dir 'host.bat'); type = 'stdio'; allowed_origins = @("chrome-extension://$Id/")}
  [IO.File]::WriteAllText((Join-Path $Dir "$Name.json"), $manifest)
  New-Item -Path $Key -Force | Out-Null
  Set-Item -Path $Key -Value (Join-Path $Dir "$Name.json")
  & (Join-Path $Dir 'yt-dlp.exe') --version | Out-Null
  if ($LASTEXITCODE) { Fail 'yt-dlp 无法运行。' }
  & (Join-Path $Dir 'ffmpeg.exe') -version | Out-Null
  if ($LASTEXITCODE) { Fail 'ffmpeg 无法运行。' }
} catch {
  Fail "$($_.Exception.Message) 请检查网络或 VPN 后重新运行。"
} finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host '安装完成。回到 Chrome，打开一个 YouTube 或哔哩哔哩视频，点扩展图标即可保存。'
Write-Host '这个窗口可以关闭了。'
