#!/bin/bash
# Installs the helper of Short Video Clipper for YouTube and Bilibili for this Mac user: yt-dlp,
# ffmpeg, the helper script and its registration with Chrome. Double-click it, or run: bash install-mac.command
# Remove it all again with: bash install-mac.command uninstall
set -euo pipefail

ID=fcfknmfhblkopdclogmbmfmkojlpamjg # fixed by the "key" in manifest.json
NAME=short_video_clipper
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/Library/Application Support/Short Video Clipper"
HOSTS="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"

say() { printf '%s\n' "$*"; }
fail() { say "安装没有完成：$*"; exit 1; }

if [ "${1:-}" = uninstall ]; then
  rm -rf "$DIR" "$HOSTS/$NAME.json"
  say "已删除本地助手。"
  exit 0
fi

[ -f "$HERE/host.pl" ] || fail "请在扩展文件夹的 helper 里运行本程序。"
[ -x /usr/bin/perl ] || fail "这台 Mac 缺少系统自带的 Perl。"

# Terminal ignores the proxy set in System Settings, which is often all a VPN app sets.
if [ -z "${https_proxy:-}${HTTPS_PROXY:-}${all_proxy:-}${ALL_PROXY:-}" ]; then
  proxy=$(scutil --proxy | awk '
    /HTTPSEnable : 1/ {https = 1} /HTTPSProxy :/ {host = $3} /HTTPSPort :/ {port = $3}
    /SOCKSEnable : 1/ {socks = 1} /SOCKSProxy :/ {shost = $3} /SOCKSPort :/ {sport = $3}
    END { if (https && host) print "http://" host ":" port; else if (socks && shost) print "socks5h://" shost ":" sport }')
  if [ -n "$proxy" ]; then export https_proxy="$proxy"; say "使用系统代理 $proxy"; fi
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
fetch() { curl -fL --retry 3 --connect-timeout 20 --speed-limit 1024 --speed-time 60 --progress-bar -o "$1" -w '%{url_effective}' "$2"; }
check() { [ -n "$2" ] && [ "$(shasum -a 256 "$1" | cut -d ' ' -f 1)" = "$2" ] || fail "$(basename "$1") 校验失败，请重新运行。"; }

# The folder build: the single-file one unpacks Python at every start, which macOS refuses to
# load when Chrome started it. host.pl keeps each release in a folder named after its checksum.
say "1/3 下载 yt-dlp…"
release=https://github.com/yt-dlp/yt-dlp/releases/latest/download
fetch "$work/yt-dlp.zip" "$release/yt-dlp_macos.zip" > /dev/null || fail "下载 yt-dlp 失败，请检查网络或 VPN。"
fetch "$work/sums" "$release/SHA2-256SUMS" > /dev/null || fail "下载 yt-dlp 的校验文件失败。"
sum=$(awk '$2 == "yt-dlp_macos.zip" {print $1}' "$work/sums")
check "$work/yt-dlp.zip" "$sum"
ditto -x -k "$work/yt-dlp.zip" "$work/yt-dlp" || fail "yt-dlp 解压失败。"

# Signed builds by Martin Riedl; FFmpeg itself publishes no macOS binaries.
say "2/3 下载 ffmpeg…"
case "$(uname -m)" in arm64) arch=arm64 ;; *) arch=amd64 ;; esac
for tool in ffmpeg ffprobe; do
  url=$(fetch "$work/$tool.zip" "https://ffmpeg.martin-riedl.de/redirect/latest/macos/$arch/release/$tool.zip") || fail "下载 $tool 失败，请检查网络或 VPN。"
  check "$work/$tool.zip" "$(curl -fsSL --retry 3 "$url.sha256" | cut -d ' ' -f 1)"
  unzip -oq "$work/$tool.zip" "$tool" -d "$work" || fail "$tool 解压失败。"
done

say "3/3 安装…"
mkdir -p "$DIR" "$HOSTS"
ytdlp="$DIR/yt-dlp-${sum:0:12}"
rm -rf "$DIR"/yt-dlp "$DIR"/yt-dlp-* # earlier versions, and the single-file yt-dlp of 0.6 and 0.7
ditto "$work/yt-dlp" "$ytdlp" || fail "yt-dlp 安装失败，请检查磁盘空间。"
printf '%s\n' "$sum" > "$DIR/yt-dlp.sha256"
install -m 755 "$work/ffmpeg" "$work/ffprobe" "$HERE/host.pl" "$DIR/"
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true
touch "$DIR/last-update"
cat > "$HOSTS/$NAME.json" <<EOF
{
  "name": "$NAME",
  "description": "Short Video Clipper helper for YouTube and Bilibili",
  "path": "$DIR/host.pl",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$ID/"]
}
EOF
"$ytdlp/yt-dlp_macos" --version > /dev/null || fail "yt-dlp 无法运行。"
"$DIR/ffmpeg" -version > /dev/null || fail "ffmpeg 无法运行。"

say ""
say "安装完成。回到 Chrome，打开一个 YouTube 或哔哩哔哩视频，点扩展图标即可保存。"
say "这个窗口可以关闭了。"
