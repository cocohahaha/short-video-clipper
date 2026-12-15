/* Shared helpers, loaded in the page (page.js), beside it (content.js) and in the popup. */
(() => {
  const TYPES = {mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg'};
  const EXTS = Object.fromEntries(Object.entries(TYPES).map(([ext, type]) => [type, ext]));
  // Pictures only where a post's own data lists them: Instagram posts and carousels.
  const PICTURES = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic'}, PICTURE_SITES = ['instagram'];
  // Platform videos must come from the platform's own CDN.
  const CDN = {
    instagram: ['cdninstagram.com', 'fbcdn.net'],
    tiktok: ['tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com', 'tiktokv.com', 'tiktok.com', 'byteoversea.com', 'ibytedtos.com', 'bytefcdn-oversea.com', 'muscdn.com', 'akamaized.net'],
    linkedin: ['licdn.com'],
    pinterest: ['pinimg.com'],
    zcool: ['zcool.cn'],
    xiaohongshu: ['xhscdn.com']
  };
  const under = (host, domain) => host === domain || host.endsWith('.' + domain);
  const mimeOf = value => typeof value === 'string' ? value.split(';')[0].trim().toLowerCase() : '';
  const number = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const list = value => Array.isArray(value) ? value : [];

  // Platform of a page and, on single-post pages, the post ID. Instagram story pages also name
  // their reel: the user, or the highlight. Their ID is the open item, when the URL gives it.
  function pageInfo(href) {
    try {
      const u = new URL(href);
      if (!/^https?:$/.test(u.protocol)) return null;
      const host = u.hostname.replace(/^www\./, ''), path = decodeURIComponent(u.pathname);
      let platform = 'web', id, reel;
      if (host === 'x.com' || host === 'twitter.com') { platform = 'x'; id = path.match(/^\/(?:[^/]+\/status|i\/web\/status)\/(\d+)/)?.[1]; }
      else if (host === 'instagram.com') {
        platform = 'instagram';
        const story = path.match(/^\/stories\/([\w.]+)\/(\d*)/);
        if (story?.[1] === 'highlights') reel = 'highlight:' + story[2];
        else if (story) [, reel, id] = story;
        else id = path.match(/^\/(?:p|reels?)\/([\w-]+)/)?.[1];
      }
      else if (host === 'tiktok.com') { platform = 'tiktok'; id = path.match(/^\/@[^/]+\/video\/(\d+)/)?.[1]; }
      else if (host === 'linkedin.com') { platform = 'linkedin'; id = path.match(/^\/feed\/update\/urn:li:activity:(\d+)/)?.[1] || path.match(/^\/posts\/[^/]+-activity-(\d+)/)?.[1]; }
      else if (/(^|\.)pinterest\.[a-z.]{2,6}$/.test(host)) { platform = 'pinterest'; id = path.match(/^\/pin\/(?:[\w-]+--)?(\d+)/)?.[1]; }
      else if (host === 'zcool.com.cn') { platform = 'zcool'; id = path.match(/^\/work\/([\w=]+)\.html$/)?.[1]; }
      // Xiaohongshu's own routes for a note: from the feed, search, a profile, a board, a share link.
      else if (host === 'xiaohongshu.com') { platform = 'xiaohongshu'; id = path.match(/^\/(?:explore|search_result|discovery\/item(?:\/sgh)?|user\/profile\/[\w-]+|board\/[\w-]+)\/([0-9a-f]{24})\/?$/)?.[1]; }
      else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
        platform = 'youtube';
        id = (host === 'youtu.be' ? path.match(/^\/([\w-]{11})$/) : path.match(/^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/))?.[1]
          || (path === '/watch' && u.searchParams.get('v')?.match(/^[\w-]{11}$/)?.[0]);
        if (id) u.href = `https://www.youtube.com/watch?v=${id}`; // one address per video, without the playlist
      }
      else if (host === 'bilibili.com' || host === 'm.bilibili.com') {
        platform = 'bilibili';
        const video = path.match(/^\/video\/(BV[0-9A-Za-z]{10}|av\d+)\/?$/)?.[1], part = Number(u.searchParams.get('p')) || 1;
        if (video) { id = part > 1 ? `${video}-p${part}` : video; u.href = `https://www.bilibili.com/video/${video}/${part > 1 ? '?p=' + part : ''}`; }
      }
      if (platform !== 'web') u.hash = '';
      return {platform, id: id || '', reel: reel || '', key: u.href, host: u.hostname};
    } catch { return null; }
  }

  // Only complete files: a video extension, or no extension plus a video MIME type. Streams never pass.
  // Pictures pass on the sites that list them.
  function mediaURL(value, platform, type) {
    if (typeof value !== 'string' || value.length > 8192) return null;
    let u;
    try { u = new URL(value); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
    if (platform === 'x') return u.hostname === 'video.twimg.com' && /\.mp4$/i.test(u.pathname) ? u.href : null;
    if (CDN[platform] && !CDN[platform].some(domain => under(u.hostname, domain))) return null;
    const ext = u.pathname.toLowerCase().match(/\.(\w{1,5})$/)?.[1];
    return (ext ? TYPES[ext] || (PICTURE_SITES.includes(platform) && PICTURES[ext]) : EXTS[mimeOf(type)]) ? u.href : null;
  }

  function variant(raw, platform) {
    const type = mimeOf(raw?.type || raw?.content_type);
    const url = mediaURL(raw?.url, platform, type);
    if (!url) return null;
    const path = new URL(url).pathname;
    const ext = path.toLowerCase().match(/\.(\w{1,5})$/)?.[1] || EXTS[type];
    const size = path.match(/\/(\d{2,5})x(\d{2,5})\//); // X: /1280x720/
    const hint = path.match(/\/mp4-(\d{3,4})p-/);       // LinkedIn: /mp4-720p-
    return {url, ext, type: TYPES[ext] || PICTURES[ext], bitrate: number(raw.bitrate),
      width: number(raw.width) || number(size?.[1]), height: number(raw.height) || number(size?.[2]) || number(hint?.[1]),
      note: typeof raw.note === 'string' ? raw.note.slice(0, 40) : ''};
  }

  // Valid versions without duplicates, best first.
  function variants(raw, platform) {
    const unique = new Map();
    for (const item of list(raw).slice(0, 100)) {
      const v = variant(item, platform);
      if (v && !unique.has(v.url)) unique.set(v.url, v);
    }
    return [...unique.values()].sort((a, b) => b.bitrate - a.bitrate || b.width * b.height - a.width * a.height || b.height - a.height);
  }

  function visit(data, onNode) {
    const stack = [data], seen = new Set();
    while (stack.length && seen.size < 30000) {
      const node = stack.pop();
      if (!node || typeof node !== 'object' || seen.has(node)) continue;
      seen.add(node);
      onNode(node);
      for (const child of Object.values(node)) if (child && typeof child === 'object') stack.push(child);
    }
  }

  // A video belongs to the post node that carries it, never to an outer timeline entry.
  function extractX(data) {
    const found = new Map();
    visit(data, node => {
      const owner = String(node.rest_id || node.id_str || ''), legacy = node.legacy || node;
      // Since 2026-12 X lists a post's media in media_entities2, beside a legacy that keeps only links.
      const media = [legacy.extended_entities?.media, node.media_entities2, legacy.entities?.media].find(m => Array.isArray(m) && m.some(x => x?.video_info));
      if (!/^\d+$/.test(owner) || !media) return;
      media.slice(0, 16).forEach((m, i) => {
        if (!m?.video_info || !['video', 'animated_gif'].includes(m.type)) return;
        const key = `x:${owner}:${m.media_key || m.id_str || i}`;
        found.set(key, {key, owner, variants: variants((found.get(key)?.variants || []).concat(m.video_info.variants || []), 'x')});
      });
    });
    return [...found.values()];
  }

  // Posts by shortcode, story items by pk. A story URL without an item opens the whole reel; its
  // items carry their pk and time so content.js can pick the one on screen.
  function extractInstagram(data, {id, reel}) {
    const found = new Map();
    function add(node, index, story) {
      if (!node || typeof node !== 'object') return;
      const width = node.original_width || node.dimensions?.width, height = node.original_height || node.dimensions?.height;
      const raw = list(node.video_versions).map(v => ({width, height, ...v, type: 'video/mp4'}));
      if (typeof node.video_url === 'string') raw.push({url: node.video_url, type: 'video/mp4', width, height});
      const vv = variants(raw, 'instagram'), key = `instagram:${node.id || node.pk || index}`;
      if (vv.length) found.set(key, {key, variants: vv, ...(story && {owner: String(node.pk || ''), taken: number(node.taken_at)})});
      // A post's picture, largest version only, never in place of a video. A carousel shows its
      // first item's picture itself.
      else if (!story && !found.has(key) && !node.is_video && node.media_type !== 2 && !node.carousel_media && !node.edge_sidecar_to_children) {
        const sizes = [...list(node.image_versions2?.candidates), ...list(node.display_resources).map(r => ({url: r?.src, width: r?.config_width, height: r?.config_height}))];
        const best = sizes.filter(s => s && typeof s.url === 'string').sort((a, b) => number(b.width) * number(b.height) - number(a.width) * number(a.height))[0];
        const pictures = variants(best ? [best] : [], 'instagram');
        if (pictures.length) found.set(key, {key, kind: 'image', variants: pictures});
      }
    }
    visit(data, node => {
      if (!id) {
        const highlight = String(node.id).startsWith('highlight:'); // highlights also name their user
        const own = 'reel_type' in node && (highlight ? node.id === reel : node.user?.username === reel);
        if (own) list(node.items).slice(0, 100).forEach((m, i) => add(m, i, true));
        return;
      }
      if (![node.shortcode, node.code, node.pk].some(value => value != null && String(value) === id)) return;
      add(node, 0);
      list(node.carousel_media).slice(0, 20).forEach((m, i) => add(m, i + 1));
      list(node.edge_sidecar_to_children?.edges).slice(0, 20).forEach((e, i) => add(e?.node, i + 1));
    });
    return [...found.values()];
  }

  function extractTikTok(data, id) {
    const found = [];
    visit(data, node => {
      const video = node.video;
      if (found.length || String(node.id || node.aweme_id || '') !== id || !video || typeof video !== 'object') return;
      const raw = [];
      function add(address, extra) {
        if (!address) return;
        const urls = typeof address === 'string' ? [address] : list(address.urlList || address.UrlList || address.url_list);
        for (const url of urls.slice(0, 20)) raw.push({url, type: 'video/mp4', bitrate: video.bitrate || video.bitRate,
          width: address.width || address.Width || video.width, height: address.height || address.Height || video.height, ...extra});
      }
      add(video.playAddr || video.play_addr);
      add(video.downloadAddr || video.download_addr, {note: '下载版，可能带水印'});
      for (const rate of list(video.bitrateInfo || video.bitrate_info || video.bit_rate).slice(0, 50)) {
        add(rate?.PlayAddr || rate?.playAddr || rate?.play_addr, {bitrate: rate?.Bitrate || rate?.bitrate || rate?.bit_rate});
      }
      const vv = variants(raw, 'tiktok');
      if (vv.length) found.push({key: `tiktok:${id}`, variants: vv});
    });
    return found;
  }

  // A pin's files sit under the node whose id, or GraphQL entityId, is the pin. Each video comes
  // in several MP4 encodings of one size, plus HLS: the 720p file is the best, then _720w, then
  // _t4 down to _t1. Story pins hold one video per page, in page order.
  function extractPinterest(data, id) {
    const found = new Map(), tier = url => /\/720p\//.test(url) ? 10 : /_720w\.mp4/.test(url) ? 9 : Number(url.match(/_t(\d)\.mp4/)?.[1] || 0);
    function collect(node, depth) {
      if (!node || typeof node !== 'object' || depth > 40) return;
      const video = typeof node.url === 'string' && node.url.match(/\/([0-9a-f]{32})(?:_\w+)?\.mp4/)?.[1];
      if (video) found.set(video, [...found.get(video) || [], node]);
      for (const child of Object.values(node)) collect(child, depth + 1);
    }
    visit(data, node => { if ([node.id, node.entityId].some(value => value != null && String(value) === id)) collect(node, 0); });
    return [...found].map(([video, files]) => {
      const best = new Map();
      for (const f of files.sort((a, b) => tier(b.url) - tier(a.url))) {
        if (!best.has(`${f.width}x${f.height}`)) best.set(`${f.width}x${f.height}`, {url: f.url, width: f.width, height: f.height, type: 'video/mp4'});
      }
      return {key: `pinterest:${video}`, variants: variants([...best.values()], 'pinterest')};
    }).filter(m => m.variants.length);
  }

  // Zcool: the work's productVideos, in the page's Next.js data. After in-site navigation that
  // data still describes the first page, so the work's ID must match.
  function extractZcool(data, id) {
    const found = [];
    visit(data, node => {
      if (node.id !== id || !Array.isArray(node.productVideos)) return;
      node.productVideos.slice(0, 50).forEach((v, i) => {
        const vv = variants([{url: v?.url, type: 'video/mp4', width: v?.width, height: v?.height}], 'zcool');
        if (vv.length) found.push({key: `zcool:${v.videoId || i}`, variants: vv});
      });
    });
    return found;
  }

  // Xiaohongshu: the open note in the page's own store, its files grouped by codec. EF4 is H.264 and
  // EF5 HEVC (ffprobe on three notes, 2026-11-04); fmp4 comes in pieces. Listed as http, served
  // the same over https, which Chrome downloads without a warning.
  function xiaohongshuStreams(stream) {
    const groups = {h264: [], hevc: [], other: []};
    for (const [key, files] of Object.entries(stream || {})) {
      for (const f of list(files).slice(0, 20)) {
        if ((f?.format && f.format !== 'mp4') || typeof f?.masterUrl !== 'string') continue; // live photos' files name no format
        const codec = `${key} ${f.videoCodec || ''}`, group = /h264|avc|EF4/i.test(codec) ? 'h264' : /h265|hevc|EF5/i.test(codec) ? 'hevc' : 'other';
        groups[group].push({url: f.masterUrl.replace(/^http:/, 'https:'), type: 'video/mp4', width: f.width, height: f.height, bitrate: f.avgBitrate,
          note: group === 'hevc' ? 'HEVC，部分播放器打不开' : group === 'other' ? '部分播放器可能打不开' : ''});
      }
    }
    return Object.values(groups).flatMap(files => variants(files, 'xiaohongshu'));
  }
  // A video note's files, or each live photo's clip in a picture note (H.264, no sound, 2026-11-04).
  function extractXiaohongshu(data, id) {
    const found = [];
    visit(data, node => {
      if (found.length || node.noteId !== id) return;
      const vv = xiaohongshuStreams(node.video?.media?.stream);
      if (vv.length) found.push({key: `xiaohongshu:${id}`, variants: vv});
      list(node.imageList).slice(0, 20).forEach((picture, i) => {
        const live = picture?.livePhoto ? xiaohongshuStreams(picture.stream) : [];
        if (live.length) found.push({key: `xiaohongshu:${id}:${i}`, kind: 'live', variants: live});
      });
    });
    return found;
  }

  // X's web app (2026-12) writes the first page's data into inline scripts, as JavaScript strings
  // that hold JSON: {kind:0,value:"{\"data\":…}"}. The JSON texts in such a script, decoded.
  const ESCAPES = {n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '', '\r': '', '\u2028': '', '\u2029': ''};
  function scriptJSON(text) {
    const found = [], literal = /"((?:[^"\\]+|\\[\s\S])*)"/y;
    if (typeof text !== 'string') return found;
    for (let at = text.indexOf('"{\\"'); at >= 0 && found.length < 50; at = text.indexOf('"{\\"', at + 1)) {
      literal.lastIndex = at;
      const m = literal.exec(text);
      if (!m) continue;
      try { found.push(m[1].replace(/\\(x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]{1,6}\}|u[0-9a-fA-F]{4}|[\s\S])/g, (all, c) =>
        c.length > 1 ? String.fromCodePoint(parseInt(c.replace(/^[xu]\{?|\}$/g, ''), 16)) : c in ESCAPES ? ESCAPES[c] : c)); } catch {} // a code point beyond Unicode
      at = literal.lastIndex - 1;
    }
    return found;
  }

  // Videos in page JSON (X, Instagram, TikTok, Pinterest, Zcool, Xiaohongshu). On a single-post page, only that post's videos.
  function extract(data, info) {
    if (info.platform === 'x') return extractX(data).filter(m => !info.id || m.owner === info.id);
    if (info.platform === 'instagram' && (info.id || info.reel)) return extractInstagram(data, info);
    if (info.platform === 'tiktok' && info.id) return extractTikTok(data, info.id);
    if (info.platform === 'pinterest' && info.id) return extractPinterest(data, info.id);
    if (info.platform === 'zcool' && info.id) return extractZcool(data, info.id);
    if (info.platform === 'xiaohongshu' && info.id) return extractXiaohongshu(data, info.id);
    return [];
  }

  // LinkedIn marks each post with its activity URN and lists file versions in video[data-sources].
  function linkedInActivity(element) {
    const post = element.closest('[data-activity-urn],[data-featured-activity-urn]');
    const urn = post?.getAttribute('data-activity-urn') || post?.getAttribute('data-featured-activity-urn') || '';
    return urn.match(/^urn:li:activity:(\d+)$/)?.[1] || '';
  }
  function linkedInSources(root) {
    const found = [];
    for (const video of [...root.querySelectorAll('video[data-sources]')].slice(0, 50)) {
      let sources;
      try { sources = JSON.parse(video.getAttribute('data-sources')); } catch { continue; }
      const vv = variants(list(sources).map(s => ({url: s?.src, type: s?.type, bitrate: s?.['data-bitrate'], width: s?.width, height: s?.height})), 'linkedin');
      const owner = linkedInActivity(video);
      if (owner && vv.length) found.push({video, owner, variants: vv});
    }
    return found;
  }

  // YouTube and Bilibili send picture and sound apart; the helper on the computer fetches both with
  // yt-dlp and joins them. One choice per height up to 1080p, H.264 where offered, each paired with
  // the main AAC sound track, then the sound alone. Whole files (https) before HLS, which has no size.
  function helperChoices(formats) {
    const all = list(formats).filter(f => f && typeof f.format_id === 'string' && f.protocol !== 'mhtml');
    const has = codec => typeof codec === 'string' && codec !== 'none';
    const size = f => number(f.filesize) || number(f.filesize_approx);
    const rank = (...keys) => (a, b) => { for (const key of keys) { const d = key(b) - key(a); if (d) return d; } return 0; };
    const sound = all.filter(f => !has(f.vcodec) && has(f.acodec)).sort(rank(f => f.language_preference ?? -1,
      f => !/drc/.test(f.format_id), f => f.protocol === 'https', f => f.ext === 'm4a', f => (f.audio_channels || 2) <= 2, f => f.tbr || 0))[0];
    const pictures = all.filter(f => has(f.vcodec) && number(f.height) && number(f.height) <= 1080);
    const h264 = pictures.filter(f => /^avc1/.test(f.vcodec)), best = new Map();
    for (const f of (h264.length ? h264 : pictures).sort(rank(f => has(f.acodec) !== !!sound, f => f.protocol === 'https', f => f.fps || 0, f => f.tbr || 0))) {
      if (!best.has(number(f.height))) best.set(number(f.height), f);
    }
    const choices = [...best.values()].sort((a, b) => b.height - a.height).map(v => {
      const height = number(v.height), joined = has(v.acodec) || !sound;
      const codec = /^avc1/.test(v.vcodec) ? '' : /^vp0?9/.test(v.vcodec) ? 'VP9' : /^av01/.test(v.vcodec) ? 'AV1' : /^(hev1|hvc1)/.test(v.vcodec) ? 'HEVC' : v.vcodec;
      return {
        format: joined ? `${v.format_id}/b[height<=${height}]` : `${v.format_id}+${sound.format_id}/bv*[height<=${height}]+ba/b[height<=${height}]`,
        ext: 'mp4', width: number(v.width), height, fps: number(v.fps), size: joined ? size(v) : size(v) && size(sound) && size(v) + size(sound),
        parts: joined ? {[v.format_id]: size(v)} : {[v.format_id]: size(v), [sound.format_id]: size(sound)},
        note: codec && `${codec}，部分播放器打不开`
      };
    });
    if (sound) choices.push({format: `${sound.format_id}/ba[ext=m4a]/ba`, ext: sound.ext === 'webm' ? 'webm' : 'm4a', audio: true,
      size: size(sound), parts: {[sound.format_id]: size(sound)}, note: ''});
    return choices;
  }

  // yt-dlp's errors, in words a colleague can act on.
  const HELPER_ERRORS = [
    [/not a bot/i, '网站要求验证这台电脑。换一个网络或 VPN 节点后再试。'],
    [/requested format is not available/i, '所选清晰度已不可用，请重新检测。'],
    [/private video/i, '这是私享视频，无法保存。'],
    [/confirm your age|age-restricted|inappropriate for some users/i, '视频有年龄限制，需要登录，目前无法保存。'],
    [/members[- ]only|join this channel|premium member/i, '这是会员专享视频，目前无法保存。'],
    [/live event|is live|premieres? in|live stream/i, '直播和首映无法保存。'],
    [/video unavailable|not available|has been removed|terminated|geo-restricted/i, '视频不可用，可能已删除，或在当前地区无法观看。'],
    [/no space left|disk full/i, '磁盘空间不足。'],
    [/operation not permitted|permission denied|access is denied/i, '系统不允许本地助手写入「下载」文件夹。'],
    [/HTTP Error 403/i, '网站拒绝了下载，请稍后再试。'],
    [/did not get any data blocks|fragment \d+ not found|giving up after/i, '下载中断了，请检查网络或 VPN 后再试。'],
    [/timed? ?out|unable to connect|getaddrinfo|nodename nor servname|network is unreachable|connection (refused|reset)|remote end closed|ssl/i, '连不上网站，请检查网络或 VPN。']
  ];
  function helperError(message) {
    const text = String(message || '').replace(/^ERROR:\s*(\[[^\]]*\]\s*)?/, '').trim();
    return HELPER_ERRORS.find(([pattern]) => pattern.test(text))?.[1] || (text ? `出现未识别的问题，请稍后再试。原因：${text.slice(0, 160)}` : '原因未知。');
  }

  // Headers that some sites' video servers require. Xinpianchang's answer 403 to a plain request
  // (yt-dlp, extractor/xinpianchang.py: "Server returns 403 without the Range header").
  const DOWNLOAD_HEADERS = [[/(^|\.)xinpianchang\.com$/, [{name: 'Range', value: 'bytes=0-'}]]];
  const downloadHeaders = pageHost => DOWNLOAD_HEADERS.find(([host]) => host.test(pageHost || ''))?.[1];

  // This build, as manifest.json names it. page.js stays in a tab across updates; a newer build's
  // page.js takes over from an older one.
  const BUILD = '0.12.0';

  // The helper the installer registers with Chrome, and the oldest helper this build works with.
  const HELPER = Object.freeze({name: 'short_video_clipper', version: 2});

  globalThis.ClipCore = Object.freeze({pageInfo, variants, extract, scriptJSON, linkedInActivity, linkedInSources, helperChoices, helperError, downloadHeaders, BUILD, HELPER});
})();
