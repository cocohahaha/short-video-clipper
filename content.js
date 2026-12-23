/* Runs beside the page. Tells the popup which video and picture files the page offers. */
(() => {
  if (globalThis.__clipContent) return;
  globalThis.__clipContent = true;
  const C = ClipCore;
  let fromPage = {key: '', media: []}, answered = () => {};

  window.addEventListener('message', event => {
    if (event.source === window && event.data?.clip === 'media' && Array.isArray(event.data.media)) {
      fromPage = {key: event.data.key, media: event.data.media.slice(0, 500)};
      answered();
    }
  });

  const onScreen = element => {
    const r = element.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  const absolute = value => { try { return typeof value === 'string' ? new URL(value, location.href).href : ''; } catch { return ''; } };

  // X timeline: posts whose video is on screen, top to bottom.
  function xVideos(info, media) {
    if (info.id) return media;
    const order = [];
    for (const video of document.querySelectorAll('article[data-testid="tweet"] video')) {
      if (!onScreen(video)) continue;
      const article = video.closest('article[data-testid="tweet"]');
      const link = [...article.querySelectorAll('a[href*="/status/"]')].find(a => a.querySelector('time') && a.closest('article[data-testid="tweet"]') === article);
      const id = C.pageInfo(link?.href || '')?.id;
      if (id && !order.includes(id)) order.push(id);
    }
    return media.filter(m => order.includes(m.owner)).sort((a, b) => order.indexOf(a.owner) - order.indexOf(b.owner));
  }

  // LinkedIn: on-screen players first, then data-sources. Posts with neither go to the popup,
  // which reads their public page.
  function linkedInVideos(info, players) {
    const videos = [...document.querySelectorAll('video')], found = [];
    for (const p of players) {
      const video = videos[p.index], owner = video ? C.linkedInActivity(video) : '';
      if (video && onScreen(video) && (!info.id || !owner || owner === info.id)) found.push({owner, variants: p.variants});
    }
    for (const s of C.linkedInSources(document)) {
      if (info.id ? s.owner === info.id : onScreen(s.video)) found.push({owner: s.owner, variants: s.variants});
    }
    const shown = info.id ? [info.id] : [...new Set(videos.filter(onScreen).map(C.linkedInActivity).filter(Boolean))];
    const missing = info.id ? (found.length ? [] : shown) : shown.filter(id => !found.some(m => m.owner === id));
    return {found, missing: missing.slice(0, 5)};
  }

  // Instagram story URLs often name only the reel. The viewer shows the open item's time,
  // centred above the video; neighbouring reels show theirs off to the sides.
  function instagramStory(info, media) {
    if (info.id) return media;
    let taken, distance = Infinity;
    for (const time of document.querySelectorAll('time[datetime]')) {
      const r = time.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - innerWidth / 2);
      if (r.width && d < distance) { distance = d; taken = Date.parse(time.getAttribute('datetime')) / 1000; }
    }
    const open = media.filter(m => m.taken === taken);
    return open.length ? open : media;
  }

  // Any other page: its <video> elements, then video metadata. On a product page, only the
  // videos of the product's own part.
  function pageVideos(region) {
    const found = [];
    for (const video of [...document.querySelectorAll('video')].slice(0, 50)) {
      const r = video.getBoundingClientRect();
      if (!r.width || !r.height || (region && !region.contains(video))) continue;
      const sources = [...video.querySelectorAll('source')].map(s => ({url: s.src, type: s.type}));
      found.push({element: video, variants: C.variants([{url: video.currentSrc || video.src, width: video.videoWidth, height: video.videoHeight}, ...sources], 'web')});
    }
    if (region || found.some(m => m.variants.length)) return found;
    const meta = document.querySelector('meta[property="og:video:secure_url"], meta[property="og:video:url"], meta[property="og:video"]');
    if (meta) found.push({variants: C.variants([{url: absolute(meta.content), type: document.querySelector('meta[property="og:video:type"]')?.content}], 'web')});
    for (const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 10)) {
      try {
        const data = JSON.parse(script.textContent);
        for (const node of [data, ...(Array.isArray(data) ? data : []), ...(Array.isArray(data?.['@graph']) ? data['@graph'] : [])]) {
          if ([].concat(node?.['@type']).includes('VideoObject')) found.push({variants: C.variants([{url: absolute(node.contentUrl), type: node.encodingFormat}], 'web')});
        }
      } catch {}
    }
    return found;
  }

  // The product a shop page describes: its codes in the metadata, and whether it says it is one.
  function productData() {
    const codes = [], pictures = [];
    let product = /product/i.test(document.querySelector('meta[property="og:type"]')?.content || '');
    for (const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20)) {
      try {
        const data = JSON.parse(script.textContent);
        for (const node of [].concat(data, Array.isArray(data?.['@graph']) ? data['@graph'] : [])) {
          if (![].concat(node?.['@type']).some(type => /^Product(Group)?$/.test(type))) continue;
          product = true;
          codes.push(node.sku, node.mpn, node.productID, node.productGroupID);
          for (const image of [].concat(node.image || [])) pictures.push(absolute(typeof image === 'string' ? image : image?.url || image?.contentUrl));
        }
      } catch {}
    }
    return {product, codes: C.productCodes(codes), pictures: pictures.filter(Boolean).slice(0, 40)};
  }

  // Whether a picture stands for another page: inside a link to it, or in a card, a box little
  // larger than the picture, that holds one.
  const leaves = link => {
    if (typeof link.href !== 'string') return false;
    try {
      const u = new URL(link.href, location.href);
      return /^https?:$/.test(u.protocol) && u.host + u.pathname !== location.host + location.pathname && !/\.(jpe?g|png|webp|avif)$/i.test(u.pathname);
    } catch { return false; }
  };
  function linksAway(element, area) {
    const link = element.closest('a[href]');
    if (link) return leaves(link);
    for (let node = element.parentElement; area && node && node !== document.body; node = node.parentElement) {
      const r = node.getBoundingClientRect();
      if (r.width * r.height > area * 1.8) return false;
      if ([...node.querySelectorAll('a[href]')].some(leaves)) return true;
    }
    return false;
  }

  // Every picture of the page, once, with all its files and places. Pictures not loaded yet name
  // their files in data- attributes or in a <noscript> beside them.
  function allPictures() {
    const all = new Map();
    function add(img, element) {
      const raw = [], sets = [img, ...(img.closest('picture')?.querySelectorAll('source') || [])].flatMap(e => [e.getAttribute('srcset'), e.dataset.srcset]);
      const sizes = sets.flatMap(C.srcset);
      for (const f of sizes) raw.push({...f, url: absolute(f.url)});
      const own = sizes.length ? {} : {width: img.naturalWidth, height: img.naturalHeight}; // true only without srcset
      for (const url of [img.currentSrc, img.getAttribute('src')]) if (url) raw.push({url: absolute(url), ...own});
      for (const name of ['src', 'original', 'zoomImage', 'largeImage', 'zoom', 'hires']) if (img.dataset[name]) raw.push({url: absolute(img.dataset[name]), density: name === 'src' ? 1 : 2});
      const key = C.picture(raw)?.key;
      if (!key) return;
      const r = element.getBoundingClientRect(), box = element.parentElement || element; // a picture itself may still be fading in
      const place = {element, side: Math.min(r.width, r.height), area: r.width * r.height, away: linksAway(element, r.width * r.height),
        seen: box.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})};
      if (!all.has(key)) all.set(key, {raw: [], places: []});
      all.get(key).raw.push(...raw);
      all.get(key).places.push(place);
    }
    for (const node of [...document.querySelectorAll('img, noscript')].slice(0, 2000)) {
      if (node.nodeName === 'IMG') add(node, node);
      else if (/<img/i.test(node.textContent) && node.parentElement !== document.body) { // those in <body> itself are counters
        for (const img of new DOMParser().parseFromString(node.textContent, 'text/html').images) if (img.getAttribute('width') !== '1') add(img, node.parentElement);
      }
    }
    return [...all.values()];
  }

  // On a product page, the product's pictures: those named by its code, and the other large ones on
  // view in the same part of the page, which ends where pictures of other products begin. On any
  // other page, every large picture.
  function pagePictures() {
    const all = allPictures(), data = productData(), fromURL = C.pageCodes(location.href);
    const large = p => p.places.some(place => place.side >= 150), away = p => p.places.every(place => place.away);
    const code = (p, codes) => p.raw.map(f => C.codeIn(f.url, codes)).find(Boolean) || '';
    const codes = all.some(p => code(p, fromURL)) ? fromURL : data.codes;
    let named = all.filter(p => code(p, codes));
    const views = named.filter(p => !/thumbnail|swatch/i.test(p.raw[0].url)); // colour chips are no views
    if (views.length) named = views;
    // Without metadata (Gucci), the address must look like a shop's and name a large picture.
    const shop = data.product || (/\/(p|pr|products?|item|goods|shop)\/|-p-/i.test(location.pathname)
      && named.some(p => /[A-Z]/.test(code(p, codes)) && !away(p) && (large(p) || C.picture(p.raw).variants[0].width >= 400)));
    if (!shop) named = [];
    const biggest = places => places.reduce((best, place) => !best || place.area > best.area ? place : best, null);
    const candidates = named.length ? named : data.product ? all.filter(p => large(p) && !away(p)) : [];
    const places = candidates.flatMap(p => p.places), anchor = biggest(places.filter(place => !place.away)) || biggest(places);
    let region = null;
    if (anchor) {
      const others = all.filter(p => !named.includes(p)).flatMap(p => p.places).filter(place => place.away).map(place => place.element);
      region = anchor.element;
      while (region.parentElement && region !== document.body && !others.some(e => region.parentElement.contains(e))) region = region.parentElement;
    }
    const chosen = all.filter(p => named.includes(p) || (large(p) && (!region || (!away(p) && p.places.some(place => place.seen && region.contains(place.element))))));
    const files = chosen.length || !data.product ? chosen : data.pictures.map(url => ({raw: [{url}]}));
    return {region, code: named.length ? code(named[0], codes) : '', media: files.slice(0, 40).map(p => ({kind: 'image', element: p.places?.[0].element, ...C.picture(p.raw)}))};
  }

  // Scene7 says how large the original is. Without an answer, only the listed files are offered.
  async function measured({probe, ...item}) {
    if (!probe) return item;
    let size = null;
    try {
      const response = await fetch(probe, {signal: AbortSignal.timeout(5000)});
      if (response.ok) size = C.pictureProps(await response.text());
    } catch {}
    const [full, ...listed] = item.variants;
    return {...item, variants: size ? [{...full, ...size}, ...listed] : listed};
  }

  // A picture's bytes, fetched as the page itself would. `blocked` means the page may not read them.
  // An original can take minutes on a slow line; only 30 s without any data end it.
  async function pictureData(url) {
    const stop = new AbortController(), parts = [];
    let blob, timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), 30000); };
    try {
      alive();
      const response = await fetch(url, {signal: stop.signal});
      if (!response.ok) return {ok: false};
      const reader = response.body.getReader();
      for (let part; !(part = await reader.read()).done; alive()) parts.push(part.value);
      blob = new Blob(parts, {type: response.headers.get('content-type') || ''});
    } catch { return {ok: false, blocked: true}; } finally { clearTimeout(timer); }
    const ext = C.pictureExt(blob.type);
    if (!ext) return {ok: false};
    if (blob.size > 40e6) return {ok: false, blocked: true}; // too large to pass between scripts
    return new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve({ok: true, ext, data: reader.result});
      reader.onerror = () => resolve({ok: false, blocked: true});
      reader.readAsDataURL(blob);
    });
  }

  async function snapshot() {
    const info = C.pageInfo(location.href);
    if (!info) return {media: [], missing: []};
    const page = fromPage.key !== info.key ? [] : fromPage.media.map(m => ({
      owner: /^\d+$/.test(m?.owner) ? m.owner : '', index: m?.index, taken: Number(m?.taken) || 0, kind: ['image', 'live'].includes(m?.kind) ? m.kind : '',
      variants: C.variants(m?.variants, info.platform)}));
    let media, missing = [], product = '';
    if (info.platform === 'web') {
      // A product page offers its pictures and videos. Elsewhere pictures count only without a video.
      const pictures = pagePictures(), videos = pageVideos(pictures.region);
      product = pictures.code;
      const order = (a, b) => a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      media = pictures.region ? [...pictures.media, ...videos].sort(order) : videos.some(m => m.variants.length) ? videos : pictures.media;
      media = await Promise.all(media.map(measured));
    }
    else if (info.platform === 'x') media = xVideos(info, page);
    else if (info.platform === 'linkedin') ({found: media, missing} = linkedInVideos(info, page));
    else if (info.reel) media = instagramStory(info, page);
    else media = page.some(m => m.variants.length) ? page : pageVideos();
    const seen = new Set();
    media = media.map(m => ({owner: m.owner || '', kind: m.kind || '', thumb: m.thumb || '', variants: m.variants.filter(v => !seen.has(v.url) && seen.add(v.url))}))
      .filter(m => m.variants.length).slice(0, info.platform === 'web' ? 50 : 20);
    return {platform: info.platform, id: info.id, reel: info.reel, host: info.host, product, media, missing};
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type === 'picture') { pictureData(message.url).then(reply); return true; }
    if (message?.type !== 'snapshot') return;
    // page.js answers first. It does not run on other sites.
    new Promise(resolve => {
      if (C.pageInfo(location.href)?.platform === 'web') return resolve();
      answered = resolve;
      setTimeout(resolve, 3000);
      window.postMessage({clip: 'request'}, location.origin);
    }).then(snapshot).catch(() => ({media: [], missing: []})).then(reply);
    return true;
  });
})();
