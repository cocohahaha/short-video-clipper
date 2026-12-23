const C = ClipCore, $ = id => document.getElementById(id);
const say = text => { $('status').textContent = text; };
const ERRORS = {
  NETWORK_FAILED: '网络连接失败。', NETWORK_TIMEOUT: '网络超时。', SERVER_FORBIDDEN: '服务器拒绝访问，地址可能已过期，请重新检测。',
  SERVER_UNAUTHORIZED: '服务器要求登录，无法直接保存。', SERVER_BAD_CONTENT: '服务器没有返回文件。',
  FILE_NO_SPACE: '磁盘空间不足。', FILE_ACCESS_DENIED: '无法写入所选位置。'
};
const reason = code => /cancel/i.test(code) ? '已取消。' : ERRORS[code] || code || '原因未知。';
const HELP = 'https://github.com/cocohahaha/short-video-clipper#youtube-和哔哩哔哩';
let videos = [], watching = ''; // watching: the video on screen the helper saves, whose saving the popup follows

const amount = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
function describe(v) {
  const size = v.audio ? '仅声音' : v.width && v.height ? `${v.width} × ${v.height}` : v.height ? `${v.height}p` : v.width ? `宽 ${v.width}` : '尺寸未知';
  return [size, v.fps > 30 && `${v.fps} 帧`, v.bitrate && `${(v.bitrate / 1e6).toFixed(1)} Mbps`, v.ext && v.ext !== 'mp4' && v.ext.toUpperCase(),
    v.size && `约 ${amount(v.size)}`, v.note].filter(Boolean).join(' · ');
}

function basename(name, fallback) {
  const clean = value => [...String(value || '').normalize('NFC').replace(/\.(mp4|m4v|m4a|webm|mov|ogv|jpe?g|png|webp|avif)$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-').trim()].slice(0, 100).join('').replace(/^[.\s]+|[.\s]+$/g, '');
  let base = clean(name) || clean(fallback) || 'video';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) base = '_' + base; // Windows device names
  return base;
}
const filename = (name, fallback, ext) => `${basename(name, fallback)}.${ext}`;

// Pictures of ordinary pages go through the page (background.js); all other files download directly.
const start = (item, from, name, saveAs) => chrome.runtime.sendMessage(item.tab
  ? {type: 'picture', tab: item.tab, versions: item.variants.slice(from).map(({url, ext}) => ({url, ext})), name: basename(name, item.name), saveAs}
  : {type: 'download', url: item.variants[from].url, filename: filename(name, item.name, item.variants[from].ext), saveAs, headers: item.headers});
const downloads = async ids => (await Promise.all(ids.map(id => chrome.downloads.search({id})))).flat();

// A LinkedIn post's public page lists its MP4 files. Read without cookies.
async function linkedInPublic(id) {
  try {
    const response = await fetch(`https://www.linkedin.com/feed/update/urn:li:activity:${id}/`, {credentials: 'omit', signal: AbortSignal.timeout(10000)});
    if (!response.ok) return [];
    const html = new DOMParser().parseFromString(await response.text(), 'text/html');
    return C.linkedInSources(html).filter(s => s.owner === id).map(s => ({owner: id, variants: s.variants}));
  } catch { return []; }
}

// What each found item is, in the list and in the counts.
const KINDS = {'': ['视频', '个'], image: ['图片', '张'], live: ['实况图', '张']};
const kind = item => KINDS[item.kind] || KINDS[''];
function counted(items) {
  if (items.length === 1) return `找到 1 ${kind(items[0])[1]}${kind(items[0])[0]}。`;
  const counts = new Map(items.map(m => [kind(m), 0]));
  for (const m of items) counts.set(kind(m), counts.get(kind(m)) + 1);
  return `找到 ${[...counts].map(([[name, unit], n]) => `${n} ${unit}${name}`).join('和 ')}，按页面顺序排列。`;
}

const chosen = () => videos[$('media').value];
const version = () => chosen().variants[$('quality').value];
function showExt() { $('ext').textContent = version().ext && '.' + version().ext; }
function showVideo() {
  for (const input of $('thumbs').querySelectorAll('input')) input.checked = input.value === $('media').value;
  $('quality').replaceChildren(...chosen().variants.map((v, i) => new Option(describe(v), i)));
  $('filename').value = chosen().name;
  showExt();
}

// Items as small pictures to choose from, where the page has pictures of them. A server that
// refuses the popup still answers the page.
function showThumbs() {
  const shown = videos.length > 1 && videos.some(v => v.thumb);
  $('thumbs').hidden = !shown;
  $('mediaRow').hidden = shown || videos.length < 2;
  $('thumbs').replaceChildren(...(shown ? videos : []).map((v, i) => {
    const label = document.createElement('label'), input = Object.assign(document.createElement('input'), {type: 'radio', name: 'item', value: i});
    const words = `${kind(v)[0]} ${i + 1}`, text = Object.assign(document.createElement('span'), {textContent: words});
    input.setAttribute('aria-label', words);
    label.append(input, text);
    if (v.thumb) {
      const img = Object.assign(document.createElement('img'), {alt: '', src: v.thumb}); // the words stay until it has loaded
      img.onload = () => text.replaceWith(img);
      img.onerror = async () => {
        img.onerror = null;
        const got = await chrome.tabs.sendMessage(v.tab, {type: 'picture', url: v.thumb}).catch(() => null);
        if (got?.ok) img.src = got.data;
      };
    }
    return label;
  }));
}

// YouTube and Bilibili: the helper on the computer lists the formats. Saving runs in background.js,
// which reports in session storage. The names sit between Chinese words; Latin ones bring spaces.
const HELPED = {youtube: ' YouTube ', bilibili: '哔哩哔哩'};
async function helped(info) {
  if (!info.id) throw Error(`请先打开一个${HELPED[info.platform]}视频。`);
  say('正在读取视频信息…');
  let reply;
  try {
    reply = await chrome.runtime.sendNativeMessage(C.HELPER.name, {cmd: 'info', url: info.key});
  } catch (e) {
    $('help').hidden = false;
    throw Error(/not found|forbidden/i.test(e.message) ? `保存${HELPED[info.platform]}视频需要先在电脑上安装本地助手，装一次即可。` : `本地助手没有正常运行，请重新运行安装程序。原因：${e.message}`);
  }
  if ((reply?.version || 0) < C.HELPER.version) { $('help').hidden = false; throw Error('本地助手版本过旧，请重新运行安装程序。'); }
  if (!reply.ok) throw Error(C.helperError(reply.error));
  if (/^(is_live|is_upcoming|post_live)$/.test(reply.info?.live_status)) throw Error('直播和首映无法保存。');
  const variants = C.helperChoices(reply.formats);
  if (!variants.length) throw Error('没有找到可保存的清晰度。');
  videos = [{variants, name: reply.info.title || `${info.platform}-${info.id}`, helper: {id: info.id, url: info.key}}];
  watching = info.id;
  $('saveAsRow').hidden = true;
  return `找到视频：${reply.info.title}。保存到「下载」文件夹。`;
}

function show(job) {
  const running = job?.state === 'running';
  $('save').disabled = running;
  $('cancel').hidden = !running;
  $('reveal').hidden = job?.state !== 'done';
  if (running) say(job.stage === 'merge' ? '正在合成画面和声音…' : job.stage === 'update' ? '正在更新 yt-dlp…' : job.stage === 'download' ? `正在下载 ${job.percent}%` : '正在准备下载…');
  else if (job?.state === 'done') say(`已保存到「下载」文件夹：${job.file.split(/[\\/]/).pop() || job.name}`);
  else if (job?.state === 'cancelled') say('已取消。');
  else if (job) say(`未能保存：${job.code === 'helper' ? '本地助手意外退出。' : job.code === 'interrupted' ? '下载被中断。' : C.helperError(job.error)}`);
}
const saved = async () => (await chrome.storage.session.get('helper')).helper?.[watching];

async function scan() {
  $('form').hidden = true;
  $('thumbs').replaceChildren();
  $('rescan').disabled = true;
  for (const id of ['help', 'cancel', 'reveal', 'saveAll']) $(id).hidden = true;
  $('saveAsRow').hidden = false;
  watching = '';
  say('正在检测…');
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const info = C.pageInfo(tab?.url || '');
    if (!info) throw Error('此页面不支持，请在普通网页上使用。');
    const found = HELPED[info.platform] ? await helped(info) : await pageVideos(tab, info);
    $('media').replaceChildren(...videos.map((v, i) => new Option(`${kind(v)[0]} ${i + 1}`, i)));
    showThumbs();
    $('saveAll').hidden = videos.length < 2 || !!chosen()?.helper;
    $('saveAll').textContent = `全部保存（${videos.length} 项）`;
    showVideo();
    $('form').hidden = false;
    say(found);
    if (watching) show(await saved());
  } catch (e) {
    say(/Cannot access|cannot be scripted|Receiving end/i.test(e.message) ? 'Chrome 不允许读取此页面，或页面尚未加载完成。请刷新页面后再试。' : e.message);
  } finally {
    $('rescan').disabled = false;
  }
}

// Everywhere else the page's own data and players name the files.
async function pageVideos(tab, info) {
  if (info.platform === 'pinterest' && !info.id) throw Error('请先点开一个视频 Pin。');
  if (info.platform === 'xiaohongshu' && !info.id) throw Error('请先点开一条笔记。');
  // On the five platforms page.js is already running from page load; elsewhere it starts now.
  await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', files: ['core.js', 'page.js']});
  await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['core.js', 'content.js']});
  const page = await chrome.tabs.sendMessage(tab.id, {type: 'snapshot'});
  const media = [...page.media, ...(await Promise.all(page.missing.map(linkedInPublic))).flat()];
  const site = page.product ? `${page.host.replace(/^www\./, '')}-${page.product}` : page.host;
  const prefix = [page.platform === 'web' ? site : page.platform, page.reel?.replace(':', '-')].filter(Boolean).join('-');
  const name = (m, i) => [prefix, m.owner || page.id || (!page.product && (m.kind || 'video')), media.length > 1 && !m.owner && i + 1].filter(Boolean).join('-');
  const headers = C.downloadHeaders(info.host);
  videos = media.map((m, i) => ({...m, name: name(m, i), ...(headers && {headers}), ...(info.platform === 'web' && m.kind === 'image' && {tab: tab.id})}));
  if (!videos.length && info.platform === 'xiaohongshu') throw Error('这条笔记没有视频或实况图。');
  if (!videos.length) throw Error(`没有找到可保存的视频${info.platform === 'web' ? '或图片' : '文件'}。请让${info.platform === 'web' ? '它' : '视频'}出现在屏幕中，视频需播放几秒，再重新检测。分段流、直播和加密视频无法保存。`);
  return counted(videos);
}

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  const v = version();
  if (chosen().helper) {
    const name = filename($('filename').value, chosen().name, v.ext).slice(0, -(v.ext.length + 1));
    chrome.runtime.sendMessage({type: 'helper-save', ...chosen().helper, format: v.format, ext: v.ext, parts: v.parts, name}).catch(() => {});
    return;
  }
  localStorage.saveAs = $('saveAs').checked ? 'yes' : 'no';
  $('save').disabled = true;
  try {
    const item = chosen(), from = Number($('quality').value);
    if (item.tab) say('正在取图…');
    const result = await start(item, from, $('filename').value, $('saveAs').checked);
    if (!result?.ok) throw Error(result?.error);
    const smaller = result.version ? `所选尺寸无法取得，改存 ${describe(item.variants[from + result.version])}。` : '';
    const report = async () => {
      const [d] = await downloads([result.id]);
      say(smaller + (d?.state === 'complete' ? '下载完成。' : d?.error ? `下载未完成：${reason(d.error)}` : '已开始下载。'));
    };
    chrome.downloads.onChanged.addListener(delta => { if (delta.id === result.id && (delta.state || delta.error)) report(); });
    report();
  } catch (e) {
    say(`无法下载：${reason(e.message)}`);
  } finally {
    $('save').disabled = false;
  }
});
// Every item at its first (best) version, under its own name, into the Downloads folder.
$('saveAll').addEventListener('click', async () => {
  $('saveAll').disabled = $('save').disabled = true;
  const ids = [], refused = [];
  let got = 0;
  const step = () => { if (videos.some(item => item.tab)) say(`正在取图 ${got} / ${videos.length}`); };
  step();
  // All asked for at once, so closing the popup stops none of them.
  for (const result of await Promise.all(videos.map(item => start(item, 0, item.name, false).catch(e => ({ok: false, error: e.message})).finally(() => { got++; step(); })))) {
    if (result?.ok) ids.push(result.id); else refused.push(reason(result?.error));
  }
  $('saveAll').disabled = $('save').disabled = false;
  const report = async () => {
    const items = await downloads(ids);
    const done = items.filter(d => d.state === 'complete').length, broken = [...refused, ...items.filter(d => d.state === 'interrupted').map(d => reason(d.error))];
    say(broken.length ? `${videos.length} 个文件中有 ${broken.length} 个未完成：${broken[0]}` : done === videos.length ? `${done} 个文件已下载完成。` : `已开始下载 ${videos.length} 个文件。`);
  };
  chrome.downloads.onChanged.addListener(delta => { if (ids.includes(delta.id) && (delta.state || delta.error)) report(); });
  report();
});
$('media').addEventListener('change', showVideo);
$('thumbs').addEventListener('change', event => { $('media').value = event.target.value; showVideo(); });
$('quality').addEventListener('change', showExt);
$('rescan').addEventListener('click', scan);
$('cancel').addEventListener('click', () => chrome.runtime.sendMessage({type: 'helper-cancel', id: watching}).catch(() => {}));
$('reveal').addEventListener('click', async () => {
  const reply = await chrome.runtime.sendNativeMessage(C.HELPER.name, {cmd: 'reveal', file: (await saved())?.file}).catch(() => null);
  if (!reply?.ok) say('没有找到这个文件，可能已被移动或删除。');
});
$('help').addEventListener('click', () => chrome.tabs.create({url: HELP}));
chrome.storage.session.onChanged.addListener(changes => { if (watching && changes.helper) show(changes.helper.newValue?.[watching]); });
$('reveal').textContent = /mac/i.test(navigator.userAgentData?.platform || navigator.platform) ? '在访达中显示' : '在文件夹中显示';
$('saveAs').checked = localStorage.saveAs !== 'no';
chrome.runtime.sendMessage({type: 'helper-seen'}).catch(() => {}); // the badge mark has done its job
scan();
