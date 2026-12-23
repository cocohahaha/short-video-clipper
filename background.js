importScripts('core.js');

// Downloads start here rather than in the popup, which closes as soon as a Save As dialog opens.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('popup.html')) return;
  if (message?.type === 'download') { download(message).then(reply); return true; }
  if (message?.type === 'picture') {
    const lane = turn++ % lanes.length, saving = lanes[lane].then(() => savePicture(message));
    lanes[lane] = saving.catch(() => {});
    saving.then(reply, error => reply({ok: false, error: error.message}));
    return true;
  }
  if (message?.type === 'helper-save') saveWithHelper(message);
  if (message?.type === 'helper-cancel') ports[message.id]?.postMessage({cmd: 'cancel'});
  if (message?.type === 'helper-seen') ready.then(() => { for (const job of Object.values(jobs)) if (job.state !== 'running') job.seen = true; publish(); });
});

const download = ({url, filename, saveAs, headers}) =>
  chrome.downloads.download({url, filename, saveAs, conflictAction: 'uniquify', ...(headers && {headers})})
    .then(id => ({ok: true, id}), error => ({ok: false, error: error.message}));

// Pictures of ordinary pages, three at a time, also after the popup has closed. The page fetches
// each: shops' servers may refuse a request that does not come from their own page, and the answer
// tells the real format. A version the server refuses gives way to the next; one the page may show
// but not read goes to Chrome's own download.
const lanes = Array(3).fill(Promise.resolve());
let turn = 0;
async function savePicture({tab, versions, name, saveAs}) {
  const awake = setInterval(chrome.runtime.getPlatformInfo, 20000); // a worker without events stops after 30 s
  try {
    for (const [version, v] of versions.entries()) {
      const got = await chrome.tabs.sendMessage(tab, {type: 'picture', url: v.url}).catch(() => ({blocked: true}));
      if (got?.ok) return {...await download({url: got.data, filename: `${name}.${got.ext}`, saveAs}), version};
      if (got?.blocked) return {...await download({url: v.url, filename: `${name}.${v.ext || 'jpg'}`, saveAs}), version};
    }
    return {ok: false, error: 'SERVER_FORBIDDEN'};
  } finally { clearInterval(awake); }
}

// Per-site scripts registered by earlier builds are no longer used.
chrome.runtime.onInstalled.addListener(() => chrome.scripting.unregisterContentScripts().catch(() => {}));

// YouTube and Bilibili videos are saved by the helper on the computer. Its port stays open for
// the whole download, which also keeps this worker running. Jobs, keyed by video ID, go to session
// storage for the popup; the toolbar badge shows the progress, then a mark until the popup is opened.
const jobs = {}, ports = {};
const ready = chrome.storage.session.get('helper').then(({helper}) => {
  for (const [id, job] of Object.entries(helper || {})) jobs[id] = job.state === 'running' ? {...job, state: 'error', code: 'interrupted'} : job;
});

function publish() {
  chrome.storage.session.set({helper: jobs});
  const all = Object.values(jobs), running = all.filter(job => job.state === 'running');
  const text = running.length ? `${running.at(-1).percent}%` : all.some(job => !job.seen && job.state === 'error') ? '!' : all.some(job => !job.seen && job.state === 'done') ? '✓' : '';
  chrome.action.setBadgeBackgroundColor({color: '#066374'});
  chrome.action.setBadgeText({text});
}
const record = (id, change) => { jobs[id] = {...jobs[id], ...change}; publish(); };

async function saveWithHelper({id, url, format, ext, name, parts}) {
  await ready;
  if (ports[id]) return;
  const port = ports[id] = chrome.runtime.connectNative(ClipCore.HELPER.name), got = {};
  let shown = 0;
  record(id, {state: 'running', stage: 'start', percent: 0, name: `${name}.${ext}`, file: '', error: '', code: '', seen: false});
  const finish = change => { delete ports[id]; port.disconnect(); record(id, change); };
  port.onMessage.addListener(message => {
    if (message.type === 'progress') {
      got[message.format] = message;
      let done = 0, total = 0;
      for (const key of new Set([...Object.keys(parts), ...Object.keys(got)])) {
        done += got[key]?.downloaded || 0;
        total += got[key]?.total || parts[key] || 0;
      }
      // Both parts in: ffmpeg now joins them.
      const merging = Object.keys(parts).length > 1 && Object.keys(parts).every(key => got[key]?.total && got[key].downloaded >= got[key].total);
      if (Date.now() - shown < 500 && !merging) return;
      shown = Date.now();
      record(id, {stage: merging ? 'merge' : 'download', percent: total ? Math.min(99, Math.floor(done * 100 / total)) : 0});
    }
    if (message.type === 'stage') record(id, {stage: message.stage});
    if (message.type === 'done') finish({state: 'done', percent: 100, file: message.file});
    if (message.type === 'error') finish({state: message.code === 'cancelled' ? 'cancelled' : 'error', error: message.error || '', code: message.code || ''});
  });
  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message || '';
    delete ports[id];
    if (jobs[id]?.state === 'running') record(id, {state: 'error', code: 'helper', error: reason});
  });
  port.postMessage({cmd: 'save', url, format, ext, name});
}
