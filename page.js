/* Runs inside the page so it can see the video data the site itself loads. Read only;
   content.js checks everything it receives from here. */
(() => {
  const C = globalThis.ClipCore, start = C?.pageInfo(location.href);
  if (!start || start.platform === 'web' || globalThis.__clipPage === C.BUILD) return;
  const build = globalThis.__clipPage = C.BUILD;
  const LIMIT = 5 * 1024 * 1024, KEEP = 20 * 1024 * 1024, VIDEO = /video_versions|video_url|video_info|playAddr|play_addr|video_list|videoList|productVideos|masterUrl|image_versions2|display_resources/;
  const API = {x: ['x.com', 'twitter.com'], instagram: ['instagram.com'], tiktok: ['tiktok.com'], pinterest: [location.hostname.replace(/^www\./, '')], zcool: ['zcool.com.cn']};
  const RELAY = '__PWS_RELAY_REGISTER_COMPLETED_REQUEST__(';
  // Responses that mention video, oldest first. Sites load posts and stories before they open,
  // so responses are kept across in-site navigation and searched when the popup asks.
  const kept = [];
  let size = 0;
  function keep(text) {
    if (typeof text !== 'string' || text.length > LIMIT || !VIDEO.test(text)) return;
    kept.push(text);
    for (size += text.length; size > KEEP;) size -= kept.shift().length;
  }
  // Instagram sends its JSON as text/javascript.
  function watched(url, type) {
    if (!/json|javascript/i.test(type || '')) return false;
    try {
      const host = new URL(url).hostname;
      return API[start.platform].some(domain => host === domain || host.endsWith('.' + domain));
    } catch { return false; }
  }

  // X writes the first page's posts into inline scripts that remove themselves once run. The removed
  // elements keep their text; the newest are kept.
  const scripts = [];
  if (start.platform === 'x') {
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) if (node.nodeName === 'SCRIPT' && scripts.push(node) > 300) scripts.shift();
    }).observe(document, {childList: true, subtree: true});
  }

  // X, Instagram, TikTok and Pinterest deliver video addresses in their own JSON responses.
  if (API[start.platform]) {
    const pageFetch = window.fetch;
    window.fetch = function (...args) {
      const request = pageFetch.apply(this, args);
      request.then(response => {
        if (watched(response.url, response.headers.get('content-type'))) return response.clone().text().then(keep);
      }).catch(() => {});
      return request;
    };
    const pageSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        if (!watched(this.responseURL, this.getResponseHeader('content-type'))) return;
        if (this.responseType === 'json') keep(JSON.stringify(this.response));
        else if (!this.responseType || this.responseType === 'text') keep(this.responseText);
      }, {once: true});
      return pageSend.apply(this, args);
    };
  }

  const onScreen = element => {
    const r = element.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  // LinkedIn's <video> plays a blob; the player behind it still lists the MP4 files.
  function linkedInPlayers() {
    const found = [];
    [...document.querySelectorAll('video')].slice(0, 100).forEach((video, index) => {
      if (found.length >= 16 || !onScreen(video)) return;
      try {
        const sources = (video.player || video.parentElement?.player)?.currentSources?.();
        const vv = C.variants(Array.isArray(sources) ? sources.map(s => ({url: s?.src, type: s?.type, bitrate: s?.['data-bitrate'], width: s?.width, height: s?.height})) : [], 'linkedin');
        if (vv.length) found.push({index, variants: vv});
      } catch {}
    });
    return found;
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.clip !== 'request' || globalThis.__clipPage !== build) return;
    const info = C.pageInfo(location.href);
    if (!info) return;
    let media = [];
    if (info.platform === 'linkedin') media = linkedInPlayers();
    else {
      // Instagram, TikTok and Zcool embed the first page's data in the HTML, Pinterest as calls of
      // __PWS_RELAY_REGISTER_COMPLETED_REQUEST__("<request>", <response>). Later responses win.
      const embedded = info.platform === 'x'
        ? [...new Set([...scripts, ...document.scripts])].map(s => s.textContent).filter(text => text.length < LIMIT && VIDEO.test(text)).flatMap(C.scriptJSON)
        : [...document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"]')].slice(0, 100).map(s => s.textContent);
      if (info.platform === 'pinterest') {
        for (const script of [...document.scripts].slice(0, 300)) {
          const at = script.textContent.indexOf(RELAY);
          if (at >= 0) embedded.push(script.textContent.slice(at + RELAY.length).replace(/^"[^"]*",\s*/, '').replace(/\)[;\s]*$/, ''));
        }
      }
      // Xiaohongshu keeps its notes in a live store, which gains each note opened in-site.
      if (info.platform === 'xiaohongshu') {
        try {
          const notes = window.__INITIAL_STATE__?.note?.noteDetailMap, note = (notes?._value || notes)?.[info.id], seen = new WeakSet();
          // The store's objects can refer back to each other; each goes out once.
          if (note) embedded.push(JSON.stringify(note, (key, value) => value && typeof value === 'object' ? (seen.has(value) ? undefined : (seen.add(value), value)) : value));
        } catch {}
      }
      const found = new Map();
      for (const text of [...embedded.filter(text => VIDEO.test(text)), ...kept]) {
        try { for (const m of C.extract(JSON.parse(text.replace(/^for \(;;\);/, '')), info)) found.set(m.key, m); } catch {}
      }
      media = [...found.values()].slice(-500);
    }
    window.postMessage({clip: 'media', key: info.key, media}, location.origin);
  });
})();
