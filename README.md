# Short Video Clipper

Chrome 扩展，把网页上的视频保存为文件。支持 X、LinkedIn、Instagram（含快拍、精选快拍和帖子里的图片）、TikTok、Pinterest、站酷、小红书（含图文笔记里的实况图）、YouTube、哔哩哔哩和普通网页。YouTube 和哔哩哔哩需要另装本地助手，见[下文](#youtube-和哔哩哔哩)。

## 安装

1. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
2. 点「加载已解压的扩展程序」，选择本文件夹（从 GitHub 下载的 ZIP 需先解压）。
3. 在工具栏的扩展菜单里固定 Short Video Clipper，再刷新已经打开的视频页面。

从 0.5 升级到 0.6：扩展的 ID 改为固定值，需要先在 `chrome://extensions` 里移除旧的 Short Video Clipper，再按第 2 步重新加载。

## 使用

1. 让视频出现在屏幕中，播放几秒。
2. 点工具栏图标，选择内容和质量，点「保存」。

帖子或笔记里有多项内容时，可以逐项保存，也可以点「全部保存」，每项取最好的版本，一次存进「下载」文件夹。

只有页面提供完整视频文件时才能保存。只用分段流（HLS、DASH）、直播或加密播放的视频无法保存。YouTube 和哔哩哔哩例外，由本地助手处理。

Pinterest 需要先点开一个 Pin，首页和画板的瀑布流里不能直接保存。小红书同样需要先点开一条笔记。视频笔记有 H.264 时排在前面，HEVC 版本体积更小，但部分播放器打不开；图文笔记保存其中实况图的动态部分，没有声音。Instagram 的帖子图片取最大的尺寸，快拍里的图片暂不保存。

扩展在 X、LinkedIn、Instagram、TikTok 和 Pinterest 上常驻读取视频地址，在其他网站只在点击图标时读取一次，不上传任何数据。请只保存你有权下载和使用的视频。

## YouTube 和哔哩哔哩

YouTube 和哔哩哔哩（B 站）把画面和声音分开传输，扩展自己无法保存。电脑上的本地助手用 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 下载画面和声音，用 ffmpeg 合成一个 MP4，存到「下载」文件夹。每台电脑安装一次。本地助手只登记在 Google Chrome 里，Edge、Arc 等其他浏览器用不了这两个网站的保存。

从 0.7 及更早的版本升级到 0.8：请重新运行一次安装程序。Mac 上旧版安装的 yt-dlp 由 Chrome 启动时无法运行。

### 安装本地助手

Mac：

1. 在本文件夹的 `helper` 里双击 `install-mac.command`。
2. 如果系统提示无法验证开发者，打开「系统设置」中的「隐私与安全性」，在页面下方点「仍要打开」，再双击一次。也可以打开「终端」，输入 `bash` 和一个空格，把 `install-mac.command` 拖进窗口，按回车。
3. 看到「安装完成」后关闭窗口。

Windows：

1. 在本文件夹的 `helper` 里双击 `install-windows.cmd`。
2. 如果出现安全警告，点「运行」。
3. 看到「安装完成」后按任意键关闭窗口。

安装程序从 GitHub 下载 yt-dlp（Mac 上是目录版 `yt-dlp_macos.zip`）和 Windows 版 ffmpeg（yt-dlp 项目发布的版本），从 [ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de/) 下载 Mac 版 ffmpeg，每个文件都核对 SHA-256 校验值。Mac 上如果在「系统设置」里配置了代理，安装程序会使用它。

### 使用

打开 YouTube 或哔哩哔哩的视频页，点工具栏图标，选清晰度，点「保存」。哔哩哔哩的分 P 视频保存当前这一 P。可选的清晰度最高为 1080p，H.264 画面加 AAC 声音；也可以只存声音。下载在后台进行，可以关掉弹窗，工具栏图标上会显示进度，完成后显示 ✓。

直播、首映、私享视频和会员专享视频无法保存，哔哩哔哩的番剧和大会员内容也无法保存。如果提示「网站要求验证这台电脑」，换一个网络或 VPN 节点再试。

### 本地助手做什么

- 文件位置：Mac 在 `~/Library/Application Support/Short Video Clipper`，Windows 在 `%LOCALAPPDATA%\Short Video Clipper`。
- 在 Chrome 中登记为本地程序 `short_video_clipper`，只接受本扩展调用。
- 每天检查一次 yt-dlp 更新；下载失败时先更新再重试一次。网站经常调整，旧版 yt-dlp 会被拒绝下载。Mac 上新版本先下载到单独的文件夹，核对校验值并试运行成功后才启用。
- 不读取 Chrome 的登录信息，不上传任何数据。

### 卸载

Mac：打开「终端」，输入 `bash`、一个空格，把 `install-mac.command` 拖进窗口，再输入一个空格和 `uninstall`，按回车。Windows：在 `helper` 文件夹的地址栏输入 `cmd` 打开命令提示符，运行 `install-windows.cmd uninstall`。

YouTube 的服务条款不允许未经许可下载内容。请只保存你有权使用的视频，存下的文件不要再发布。
