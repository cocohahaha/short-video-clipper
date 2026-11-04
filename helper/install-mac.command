#!/bin/bash
# Installs the YouTube helper of Short Video Clipper for this Mac user: yt-dlp, ffmpeg, the helper
# script and its registration with Chrome. Double-click it, or run: bash install-mac.command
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
  say "已删除 YouTube 本地助手。"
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
fetch() { curl -fL --retry 3 --connect-timeout 20 --progress-bar -o "$1" -w '%{url_effective}' "$2"; }
check() { [ -n "$2" ] && [ "$(shasum -a 256 "$1" | cut -d ' ' -f 1)" = "$2" ] || fail "$(basename "$1") 校验失败，请重新运行。"; }

say "1/3 下载 yt-dlp…"
release=https://github.com/yt-dlp/yt-dlp/releases/latest/download
fetch "$work/yt-dlp" "$release/yt-dlp_macos" > /dev/null || fail "下载 yt-dlp 失败，请检查网络或 VPN。"
fetch "$work/sums" "$release/SHA2-256SUMS" > /dev/null || fail "下载 yt-dlp 的校验文件失败。"
check "$work/yt-dlp" "$(awk '$2 == "yt-dlp_macos" {print $1}' "$work/sums")"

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
install -m 755 "$work/yt-dlp" "$work/ffmpeg" "$work/ffprobe" "$HERE/host.pl" "$DIR/"
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true
touch "$DIR/last-update"
cat > "$HOSTS/$NAME.json" <<EOF
{
  "name": "$NAME",
  "description": "Short Video Clipper YouTube helper",
  "path": "$DIR/host.pl",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$ID/"]
}
EOF
"$DIR/yt-dlp" --version > /dev/null || fail "yt-dlp 无法运行。"
"$DIR/ffmpeg" -version > /dev/null || fail "ffmpeg 无法运行。"

say ""
say "安装完成。回到 Chrome，打开一个 YouTube 视频，点扩展图标即可保存。"
say "这个窗口可以关闭了。"
