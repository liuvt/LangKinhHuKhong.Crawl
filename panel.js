'use strict';
const $ = id => document.getElementById(id), STORE = 'lkh_crawl_v4';
let books = {}, key = '', running = false, paused = false, stopped = false, worker = null, activeJob = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function log(s) {
  $('status').textContent = s;
  $('log').textContent += `[${new Date().toLocaleTimeString()}] ${s}\n`;
  $('log').scrollTop = $('log').scrollHeight;
}

function normUrlPath(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).pathname.replace(/\/+$/, '');
  } catch {
    return String(rawUrl).trim();
  }
}

function ensureChapterIndices(b) {
  if (!b || !Array.isArray(b.chapters)) return;
  for (let i = 0; i < b.chapters.length; i++) {
    if (b.chapters[i]) b.chapters[i].index = i;
  }
}

function findChapterIndex(b, target) {
  if (!b || !Array.isArray(b.chapters)) return -1;
  if (typeof target === 'number') {
    return target >= 0 && target < b.chapters.length ? target : -1;
  }
  if (!target) return -1;
  const byRef = b.chapters.indexOf(target);
  if (byRef !== -1) return byRef;
  const targetPath = normUrlPath(target.url);
  if (targetPath) {
    const byUrl = b.chapters.findIndex(c => normUrlPath(c?.url) === targetPath);
    if (byUrl !== -1) return byUrl;
  }
  if (typeof target.index === 'number' && target.index >= 0 && target.index < b.chapters.length) {
    const candidate = b.chapters[target.index];
    if (candidate && (candidate.title === target.title || normUrlPath(candidate.url) === targetPath)) {
      return target.index;
    }
  }
  return b.chapters.findIndex(c => c && c.title === target.title && c.url === target.url);
}

function updateChapterAtPosition(b, target, patch) {
  const idx = findChapterIndex(b, target);
  if (idx === -1) return -1;
  b.chapters[idx] = {
    ...b.chapters[idx],
    ...patch,
    index: idx
  };
  return idx;
}

const ALL_SITES = ['novel543', 'ixdzs', 'twkan', 'wfxs', 'kiemhiep', '18mh'];
const IXDZS_HOSTS = ['ixdzs.tw', 'ixdzs8.com', 'ixdzs.hk', 'ixdzs8.tw'];

function parseUrl(raw, site) {
  const u = new URL(raw);
  if (!['https:', 'http:'].includes(u.protocol)) throw Error('URL không hợp lệ');
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (site === 'novel543') {
    const n543Host = u.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
    if (n543Host !== 'novel543.com') throw Error('Địa chỉ không thuộc Novel543');
    const m = u.pathname.match(/^\/((?!bookstack|shudan|shelf|auth|site|min|search)[^/.]+)(?:\/(?:dir|[^/]+))?\/?$/i);
    if (!m) throw Error('URL Novel543 không hợp lệ');
    return { site, id: m[1], url: `https://www.novel543.com/${m[1]}/dir`, key: `novel543:${m[1]}` };
  }
  if (site === 'twkan') {
    if (host !== 'twkan.com') throw Error('Địa chỉ không thuộc TWKan');
    const m = u.pathname.match(/^\/(?:book\/(\d+)(?:\.html|\/index\.html|\/)?|txt\/(\d+)\/\d+\/?)$/);
    if (!m) throw Error('URL TWKan phải là /book/82888.html hoặc /book/82888/index.html');
    const id = m[1] || m[2];
    return { site, id, url: `https://twkan.com/book/${id}/index.html`, key: `twkan:${id}` };
  }
  if (site === 'wfxs') {
    if (host !== 'wfxs.tw') throw Error('Địa chỉ không thuộc WFXS');
    const m = u.pathname.match(/^\/(?:booklist\/(\d+)\.html|xiaoshuo\/(\d+)(?:\/\d+)?\/?)$/);
    if (!m) throw Error('URL WFXS phải là /booklist/26421.html hoặc /xiaoshuo/26421/');
    const id = m[1] || m[2];
    return { site, id, url: `https://wfxs.tw/booklist/${id}.html`, key: `wfxs:${id}` };
  }
  if (site === 'kiemhiep') {
    if (host !== 'kiemhiep.net') throw Error('Địa chỉ không thuộc KiemHiep');
    const m = u.pathname.match(/^\/truyen\/([^/]+?)(?:\/(?:trang-\d+|chuong-\d+))?\/?$/);
    if (!m) throw Error('URL KiemHiep phải là /truyen/ten-truyen');
    return { site, id: m[1], url: `https://kiemhiep.net/truyen/${m[1]}`, key: `kiemhiep:${m[1]}` };
  }
  if (site === '18mh') {
    if (host !== '18mh.net') throw Error('Địa chỉ không thuộc 18MH (18mh.net)');
    const m = u.pathname.match(/^\/(?:novel\/detail\/(\d+)\/?|novel_chapter\/(\d+)\/\d+\.html\/?)$/);
    if (!m) throw Error('URL 18MH phải là /novel/detail/2160 hoặc /novel_chapter/2160/1.html');
    const id = m[1] || m[2];
    return { site, id, url: `https://18mh.net/novel/detail/${id}`, key: `18mh:${id}` };
  }
  if (!IXDZS_HOSTS.includes(host)) throw Error('Địa chỉ không thuộc IXDZS (ixdzs.tw / ixdzs8.com)');
  const m = u.pathname.match(/^\/read\/(\d+)(?:\/p\d+\.html)?\/?$/);
  if (!m) throw Error('URL IXDZS phải là /read/338815/');
  const storageKey = host === 'ixdzs.tw' ? `ixdzs:${m[1]}` : `ixdzs:${host}:${m[1]}`;
  return { site, id: m[1], host, url: `https://${host}/read/${m[1]}/`, key: storageKey };
}

function detectSiteUrl(raw) {
  if (!raw) return null;
  for (const s of ALL_SITES) {
    try {
      return parseUrl(raw, s);
    } catch {}
  }
  return null;
}

function resolveInputUrl(raw, preferredSite) {
  try {
    return parseUrl(raw, preferredSite);
  } catch (err) {
    const detected = detectSiteUrl(raw);
    if (detected) {
      $('site').value = detected.site;
      return detected;
    }
    throw err;
  }
}

const current = () => books[key];
async function save() {
  const b = current();
  if (b) ensureChapterIndices(b);
  await chrome.storage.local.set({ [STORE]: books });
}

function chapterState(c) {
  return c.status === 'done' ? 'Đã tải' : c.status === 'error' ? 'Lỗi' : c.status === 'loading' ? 'Đang tải' : 'Chưa tải';
}

function visibleChapterEntries() {
  const b = current();
  if (!b || !Array.isArray(b.chapters)) return [];
  ensureChapterIndices(b);
  const q = $('filter').value.toLowerCase().trim();
  const status = $('statusFilter').value;
  const result = [];
  for (let i = 0; i < b.chapters.length; i++) {
    const c = b.chapters[i];
    if (!c) continue;
    const matches = !q || (c.title || '').toLowerCase().includes(q) || String(i + 1).includes(q);
    const statusOk = status === 'all' || (status === 'pending' ? c.status !== 'done' && c.status !== 'error' : c.status === status);
    if (matches && statusOk) {
      result.push({ chapter: c, index: i });
    }
  }
  return result;
}

function visibleChapters() {
  return visibleChapterEntries().map(x => x.chapter);
}

function render() {
  const b = current();
  if (b) ensureChapterIndices(b);
  const cs = b?.chapters || [];
  const done = cs.filter(c => c.status === 'done').length;
  const errorEntries = [];
  for (let i = 0; i < cs.length; i++) {
    if (cs[i]?.status === 'error') errorEntries.push({ chapter: cs[i], index: i });
  }
  const errors = errorEntries.length;
  const selected = cs.filter(c => c.selected).length;

  $('bookTitle').textContent = b?.title || 'Chưa có danh sách chương';
  $('counts').textContent = `${cs.length} chương · ${done} đã tải · ${errors} lỗi`;
  $('selectedCount').textContent = `Đã chọn ${selected}/${cs.length} chương`;
  $('siteTag').textContent = b?.site === 'novel543' ? 'NOVEL543' : b?.site === 'ixdzs' ? 'IXDZS' : b?.site === 'twkan' ? 'TWKAN' : b?.site === 'wfxs' ? 'WFXS' : b?.site === 'kiemhiep' ? 'KIEMHIEP' : b?.site === '18mh' ? '18MH' : '—';
  $('progress').value = cs.length ? (100 * done / cs.length) : 0;

  const root = $('chapters');
  const frag = document.createDocumentFragment();
  for (const { chapter: c, index: idx } of visibleChapterEntries()) {
    const row = document.createElement('div');
    row.className = 'chapter' + (c.status === 'error' ? ' is-error-row' : '');
    row.setAttribute('role', 'listitem');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!c.selected;
    cb.disabled = running;
    cb.addEventListener('change', async () => {
      c.selected = cb.checked;
      await save();
      render();
    });

    const body = document.createElement('div');
    body.className = 'body';
    body.addEventListener('click', async () => {
      if (running) return;
      cb.checked = !cb.checked;
      c.selected = cb.checked;
      await save();
      render();
    });

    const title = document.createElement('div');
    title.className = 'name';
    const idxBadge = document.createElement('span');
    idxBadge.className = 'idx-badge';
    idxBadge.textContent = `#${idx + 1}`;
    title.append(idxBadge, document.createTextNode(c.title || `Chương ${idx + 1}`));

    const meta = document.createElement('div');
    const isErr = c.status === 'error' || Boolean(c.error);
    meta.className = 'meta' + (isErr ? ' is-error' : '');
    meta.textContent = isErr
      ? `⚠ Cảnh báo lỗi (vị trí mảng #${idx + 1}): ${c.error || 'Tải chương thất bại'}`
      : `${c.pages || 0} page · ${(c.text || '').length.toLocaleString()} ký tự · Vị trí mảng #${idx + 1}`;
    body.append(title, meta);

    const right = document.createElement('div');
    right.className = 'chapter-right';

    const state = document.createElement('span');
    state.className = 'state ' + c.status;
    state.textContent = chapterState(c);
    right.append(state);

    if (c.status === 'error' || c.error) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'retry-inline-btn';
      retryBtn.textContent = '↻ Tải lại';
      retryBtn.title = `Tải lại chương này và gắn vào đúng vị trí #${idx + 1} trong mảng chương`;
      retryBtn.disabled = running;
      retryBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        retrySingleChapter(idx);
      });
      right.append(retryBtn);
    }

    row.append(cb, body, right);
    frag.append(row);
  }
  root.replaceChildren(frag);
  if (!root.children.length) root.textContent = 'Không có chương phù hợp bộ lọc';

  const alertBox = $('errorAlertBox');
  const alertList = $('errorAlertList');
  if (alertBox && alertList) {
    alertList.replaceChildren();
    if (errors > 0) {
      alertBox.classList.remove('hidden');
      $('errorAlertTitle').textContent = `⚠ Cảnh báo: ${errors} chương lỗi (bấm Tải lại để chèn đúng vị trí mảng)`;
      $('retryAllErrors').disabled = running;
      for (const { chapter: ec, index: errIdx } of errorEntries) {
        const item = document.createElement('div');
        item.className = 'error-alert-item';

        const info = document.createElement('div');
        info.className = 'error-alert-info';

        const itemTitle = document.createElement('div');
        itemTitle.className = 'error-alert-title';
        itemTitle.textContent = `[Vị trí #${errIdx + 1}] ${ec.title}`;

        const itemMsg = document.createElement('div');
        itemMsg.className = 'error-alert-msg';
        itemMsg.textContent = `⚠ ${ec.error || 'Lỗi khi tải chương'}`;

        info.append(itemTitle, itemMsg);

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'retry-inline-btn';
        retryBtn.textContent = '↻ Tải lại';
        retryBtn.title = `Tải lại và cập nhật đúng vị trí index #${errIdx + 1} trong mảng chương`;
        retryBtn.disabled = running;
        retryBtn.addEventListener('click', () => retrySingleChapter(errIdx));

        item.append(info, retryBtn);
        alertList.append(item);
      }
    } else {
      alertBox.classList.add('hidden');
    }
  }

  for (const id of ['scan', 'download', 'redownload', 'reset', 'site', 'url', 'open', 'selectAll', 'selectVisible', 'clearSelection', 'export', 'exportMd']) {
    if ($(id)) $(id).disabled = running;
  }
  $('download').disabled = running || !selected;
  $('redownload').disabled = running || !selected;
  $('pause').disabled = !running;
  $('stop').disabled = !running;
  $('pause').textContent = paused ? '▶ Tiếp tục' : 'Ⅱ Tạm dừng';
}

async function readTab(id, fn, args = []) {
  const r = await chrome.scripting.executeScript({ target: { tabId: id }, func: fn, args });
  return r[0]?.result;
}

async function waitTab(id, expected, prevUrl = '', allowRedirect = false) {
  const startTime = Date.now();
  const deadline = startTime + 55000;
  const normHost = h => h.toLowerCase().replace(/^(?:www|m)\./, '');
  while (Date.now() < deadline) {
    if (stopped) throw Error('Đã dừng');
    const t = await chrome.tabs.get(id);
    if (t.status !== 'complete' || t.pendingUrl || !t.url || t.url === 'about:blank') {
      await sleep(300);
      continue;
    }
    if (prevUrl && prevUrl !== expected && t.url === prevUrl && Date.now() - startTime < 3000) {
      await sleep(220);
      continue;
    }
    if (!t.url.startsWith('http')) throw Error('Trình duyệt không mở được trang: ' + (t.url || ''));
    if (!allowRedirect) {
      const a = new URL(t.url), b = new URL(expected);
      if (normHost(a.hostname) !== normHost(b.hostname) || a.pathname.replace(/\/+$/, '') !== b.pathname.replace(/\/+$/, ''))
        throw Error('Trang chuyển hướng bất thường: ' + t.url);
    }
    await sleep(450);
    return;
  }
  throw Error('Timeout tải trang ' + expected);
}

async function visit(url, allowRedirect = false) {
  let prevUrl = '';
  if (worker !== null) {
    try {
      const existing = await chrome.tabs.get(worker);
      prevUrl = existing?.url || '';
    } catch {
      worker = null;
    }
  }
  if (worker === null) {
    const t = await chrome.tabs.create({ url, active: false });
    worker = t.id;
    await waitTab(worker, url, 'about:blank', allowRedirect);
    return worker;
  }
  await chrome.tabs.update(worker, { url });
  await waitTab(worker, url, prevUrl, allowRedirect);
  return worker;
}

async function findOpenTab(targetUrl) {
  try {
    const target = new URL(targetUrl);
    const normHost = h => h.toLowerCase().replace(/^(?:www|m)\./, '');
    const targetHost = normHost(target.hostname);
    const targetPath = target.pathname.replace(/\/+$/, '');
    const tabs = await chrome.tabs.query({});
    const match = tabs.find(t => {
      if (!t.url || t.status !== 'complete' || t.id === worker) return false;
      try {
        const u = new URL(t.url);
        return normHost(u.hostname) === targetHost && u.pathname.replace(/\/+$/, '') === targetPath;
      } catch {
        return false;
      }
    });
    return match ? match.id : null;
  } catch {
    return null;
  }
}

async function scanKiemHiep(d, tabId) {
  const readPage = id => readTab(id, ({ slug }) => {
    const body = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable/i.test(body.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc giới hạn truy cập' };
    const re = new RegExp('^/truyen/' + slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/chuong-(\\d+)/?$');
    const grid = document.querySelector('[class*="chaptersGrid"],[class*="chaptersSection"]') || document;
    const links = [...grid.querySelectorAll('a[href]')].map(a => {
      try {
        const u = new URL(a.href);
        const m = u.pathname.match(re);
        if (!m) return null;
        const numEl = a.querySelector('[class*="chapterNumber"]'), nameEl = a.querySelector('[class*="chapterName"]');
        let title = '';
        if (numEl || nameEl) {
          const num = (numEl?.textContent || '').trim().replace(/\s+/g, ' '), name = (nameEl?.textContent || '').trim().replace(/\s+/g, ' ');
          title = name ? `${num}: ${name}` : num;
        } else {
          title = (a.textContent || '').trim().replace(/\s+/g, ' ');
        }
        return { num: Number(m[1]), title: title || `Chương ${m[1]}`, url: `https://kiemhiep.net/truyen/${slug}/chuong-${m[1]}` };
      } catch { return null; }
    }).filter(Boolean);
    const pageRe = new RegExp('^/truyen/' + slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/trang-(\\d+)/?$');
    const maxPage = [...document.querySelectorAll('a[href]')].reduce((max, a) => {
      try { const m = new URL(a.href).pathname.match(pageRe); return m ? Math.max(max, Number(m[1])) : max; } catch { return max; }
    }, 1);
    const totalMatch = body.match(/Tổng cộng\s*(\d+)\s*chương/i);
    const title = document.querySelector('h1')?.textContent?.trim() || document.title.split('|')[0].replace(/^Truyện\s+/i, '').trim();
    return { title, chapters: links, maxPage, expected: totalMatch ? Number(totalMatch[1]) : null };
  }, [{ slug: d.id }]);
  const first = await readPage(tabId);
  if (!first || first.error) throw Error(first?.error || 'Không đọc được trang mục lục KiemHiep');
  if (!first.chapters.length) throw Error('Không tìm thấy danh sách chương KiemHiep');
  const all = [...first.chapters];
  const totalPages = first.maxPage || 1;
  log(`KiemHiep: trang 1/${totalPages} (${first.chapters.length} chương${first.expected ? ' · tổng ' + first.expected + ' chương' : ''})`);
  for (let p = 2; p <= totalPages; p++) {
    const pageUrl = `https://kiemhiep.net/truyen/${d.id}/trang-${p}`;
    log(`Crawl mục lục trang ${p}/${totalPages}: ${pageUrl}`);
    const pid = await visit(pageUrl);
    const res = await readPage(pid);
    if (!res || res.error) throw Error(res?.error || `Lỗi đọc mục lục trang ${p}`);
    if (!res.chapters.length) throw Error(`Trang mục lục ${p} không có chương nào`);
    all.push(...res.chapters);
    await sleep(350);
  }
  const seen = new Set();
  const chapters = all.sort((a, b) => a.num - b.num).filter(c => {
    const path = new URL(c.url).pathname;
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  }).map(({ title, url }) => ({ title, url }));
  return { title: first.title, chapters };
}

async function scan() {
  if (running) return;
  const d = resolveInputUrl($('url').value.trim(), $('site').value);
  $('url').value = d.url;
  log('Crawl mục lục ' + d.url);
  const existingTabId = await findOpenTab(d.url);
  const tabId = existingTabId ?? await visit(d.url);
  if (d.site === 'kiemhiep') {
    const result = await scanKiemHiep(d, tabId);
    const old = new Map((books[d.key]?.chapters || []).map(c => [normUrlPath(c.url), c]));
    books[d.key] = {
      site: d.site,
      id: d.id,
      url: d.url,
      title: result.title,
      chapters: result.chapters.map((c, idx) => {
        const previous = old.get(normUrlPath(c.url));
        return {
          ...c,
          index: idx,
          status: previous?.status === 'done' ? 'done' : previous?.status === 'error' ? 'error' : 'pending',
          selected: previous?.selected ?? false,
          pages: previous?.pages || 0,
          text: previous?.text || '',
          error: previous?.error || ''
        };
      })
    };
    key = d.key;
    await save();
    render();
    log(`Đã tìm thấy ${result.chapters.length} chương (đã đánh chỉ mục vị trí #1 → #${result.chapters.length}). Tick các chương muốn tải.`);
    return;
  }
  if (d.site === 'twkan') {
    log('TWKan: kiểm tra #loadmore và mở rộng danh sách chương...');
    const expansion = await readTab(tabId, async ({ id }) => {
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      const getLinks = () => [...document.querySelectorAll('#allchapter a[href], #allchapter li a[href]')].filter(a => {
        try { return new URL(a.href).pathname.match(new RegExp('^/txt/' + id + '/\\d+/?$')); } catch { return false; }
      });
      const before = getLinks().length;
      const btn = document.querySelector('#loadmore');
      if (!btn) return { before, after: before, clicked: false };
      const label = btn.textContent || '';
      const match = label.match(/(?:全部|全)([\d,]+)章/);
      const expected = match ? Number(match[1].replace(/,/g, '')) : null;
      if (btn.offsetParent === null && getLinks().length > 0) return { before, after: getLinks().length, expected, clicked: false };
      try { btn.click(); } catch (e) { return { error: 'Không kích hoạt được LoadMore(): ' + e.message }; }
      let last = -1, stable = 0;
      for (let i = 0; i < 90; i++) {
        await delay(500);
        const count = getLinks().length;
        if (count === last) stable++; else stable = 0;
        last = count;
        const visible = document.querySelector('#loadmore');
        const hidden = !visible || visible.hidden || getComputedStyle(visible).display === 'none';
        if (expected && count >= expected) break;
        if (count > before && stable >= 5 && (hidden || !expected)) break;
      }
      const after = getLinks().length;
      if (after === 0) return { error: 'TWKan không trả về danh sách chương sau LoadMore()' };
      if (expected && after < expected) return { error: `LoadMore() mới có ${after}/${expected} chương. Không lưu mục lục thiếu; hãy thử lại.`, before, after, expected };
      if (after <= before && btn.offsetParent !== null) return { error: `LoadMore() không mở rộng danh sách (${before} → ${after}).`, before, after, expected };
      return { before, after, expected, clicked: true };
    }, [{ id: d.id }]);
    if (expansion?.error) throw Error(expansion.error);
    log(`TWKan: ${expansion?.before ?? 0} → ${expansion?.after ?? 0} liên kết chương${expansion?.expected ? ' / dự kiến ' + expansion.expected : ''}.`);
  }
  if (d.site === 'ixdzs') {
    log('IXDZS: kiểm tra và tải toàn bộ danh sách chương (/novel/html)...');
    const expansion = await readTab(tabId, async ({ id }) => {
      const pathRe = new RegExp('^/read/' + id + '/p(\\d+)\\.html$');
      const isIxHost = h => /^(?:www\.)?(?:ixdzs\.tw|ixdzs8\.com|ixdzs\.hk|ixdzs8\.tw)$/i.test(h);
      const skipTitle = /^(?:立即閱讀|立即阅读|继续阅读|繼續閱讀|TXT下載|TXT下载)$/i;
      const getCount = () => {
        const s = new Set();
        for (const a of document.querySelectorAll('a[href]')) {
          try {
            const u = new URL(a.href, location.origin);
            if (isIxHost(u.hostname) && pathRe.test(u.pathname) && !skipTitle.test((a.textContent || '').trim()))
              s.add(u.pathname);
          } catch {}
        }
        return s.size;
      };
      const before = getCount();
      const ul = document.querySelector('.clist .u-chapter');
      if (!ul) return { before, after: before, loaded: false };
      try {
        const r = await fetch('/novel/html', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: 'bid=' + encodeURIComponent(id)
        });
        if (!r.ok) return { error: 'IXDZS /novel/html trả về HTTP ' + r.status };
        const html = await r.text();
        if (html && html.includes('/read/' + id + '/')) ul.innerHTML = html;
      } catch (e) {
        return { error: 'Không tải được mục lục đầy đủ IXDZS: ' + e.message };
      }
      const after = getCount();
      return { before, after, loaded: true };
    }, [{ id: d.id }]);
    if (expansion?.error) throw Error(expansion.error);
    log(`IXDZS: ${expansion?.before ?? 0} → ${expansion?.after ?? 0} liên kết chương.`);
  }
  if (d.site === '18mh') {
    log('18MH: kiểm tra nút 全部展开 và mở rộng toàn bộ danh sách chương...');
    const expansion = await readTab(tabId, async ({ id }) => {
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      const pathRe = new RegExp('^/novel_chapter/' + id + '/(\\d+)\\.html$');
      const panel = document.querySelector('[data-jm-dt-panel="chap"]') || document;
      const getVisibleCount = () => [...panel.querySelectorAll('a.jm-dt-ch[href], a[href*="/novel_chapter/"]')].filter(a => {
        try {
          return !a.classList.contains('is-hidden') && pathRe.test(new URL(a.href, location.origin).pathname);
        } catch {
          return false;
        }
      }).length;
      const getTotalCount = () => [...panel.querySelectorAll('a.jm-dt-ch[href], a[href*="/novel_chapter/"]')].filter(a => {
        try {
          return pathRe.test(new URL(a.href, location.origin).pathname);
        } catch {
          return false;
        }
      }).length;
      const beforeVisible = getVisibleCount();
      const expectedText = document.querySelector('[data-jm-dt-tab="chap"] .jm-dt-tabn')?.textContent?.trim() || '';
      const expected = /^\d+$/.test(expectedText) ? Number(expectedText) : null;
      const btn = document.querySelector('[data-jm-dt-expand], .jm-dt-expand__btn');
      let clicked = false;
      if (btn && /全部展开|展開/.test(btn.textContent || '')) {
        try {
          btn.click();
          clicked = true;
          await delay(300);
        } catch (e) {
          return { error: 'Không bấm được nút 全部展开 trên 18MH: ' + e.message };
        }
      }
      for (const vol of panel.querySelectorAll('[data-jm-dt-vol]:not(.is-open) .jm-dt-vol__h')) {
        try { vol.click(); } catch {}
      }
      if (clicked) await delay(150);
      const afterVisible = getVisibleCount();
      const total = getTotalCount();
      return { beforeVisible, afterVisible, total, expected, clicked };
    }, [{ id: d.id }]);
    if (expansion?.error) throw Error(expansion.error);
    log(`18MH: hiển thị ${expansion?.beforeVisible ?? 0} → ${expansion?.afterVisible ?? 0} (tổng DOM: ${expansion?.total ?? 0}${expansion?.expected ? ' / dự kiến ' + expansion.expected : ''} chương).`);
  }
  const result = await readTab(tabId, ({ site, id }) => {
    const body = document.body?.innerText || '';
    const isCfGate = /^(?:Just a moment|請稍候|请稍候|Attention Required)/i.test(document.title || '')
      || Boolean(document.querySelector('#challenge-running, #challenge-stage, #challenge-error-text, iframe[src*="challenges.cloudflare.com"]'));
    if (isCfGate)
      return { error: 'Website đang yêu cầu xác minh Cloudflare trên trình duyệt. Hãy bấm "↗ Mở trang", hoàn tất xác minh trên tab vừa mở rồi bấm Crawl lại.' };
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable/i.test(body.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc giới hạn truy cập' };
    let links = [];
    let title = '';
    if (site === 'novel543') {
      const list = document.querySelector('.chaplist ul.all, ul.all')
        || [...document.querySelectorAll('.chaplist ul')].filter(u => u.querySelectorAll('li a[href]').length > 15).sort((a, b) => b.querySelectorAll('li a[href]').length - a.querySelectorAll('li a[href]').length)[0];
      if (!list) return { error: 'Không tìm thấy danh sách chương Novel543 (.chaplist ul.all)' };
      const chapRe = new RegExp('^/' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^/]+\\.html$', 'i');
      links = [...list.querySelectorAll('li a[href], a[href]')]
        .map(a => ({ title: (a.textContent || '').trim().replace(/\s+/g, ' '), url: a.href }))
        .filter(c => {
          try {
            return chapRe.test(new URL(c.url, location.origin).pathname) && c.title.length > 0;
          } catch {
            return false;
          }
        });
      const rawTitle = document.querySelector('section.info h1, .info h1, h1')?.textContent?.trim() || document.title.split(/[|-]/)[0].trim();
      title = rawTitle.replace(/\s*(?:章節列表|章节列表|最新章節|最新章节|全文閱讀|全文阅读|目錄|目录)\s*$/, '').trim() || rawTitle;
    } else if (site === 'twkan') {
      const matches = [...document.querySelectorAll('#allchapter a[href]')].map(a => ({ title: (a.textContent || '').trim().replace(/\s+/g, ' '), url: a.href })).filter(c => {
        try {
          const u = new URL(c.url);
          return /(?:^|\.)twkan\.com$/.test(u.hostname) && new RegExp('^/txt/' + id + '/\\d+/?$').test(u.pathname) && c.title.length > 1;
        } catch { return false; }
      });
      links = matches;
      title = document.querySelector('h1')?.textContent?.trim() || document.querySelector('meta[property="og:novel:book_name"]')?.content || document.title.split(/[|_－-]/)[0];
      const extra = [...document.querySelectorAll('a[href]')].filter(a => /展開|展开|全部章節|全部章节|顯示全部|显示全部|更多章節|更多章节/.test(a.textContent || ''));
      if (extra.length && links.length < 100)
        return { error: 'Mục lục có thể đang thu gọn: hãy mở trang mục lục, bấm hiển thị tất cả chương rồi Crawl lại.' };
    } else if (site === 'wfxs') {
      const pattern = new RegExp('^/xiaoshuo/' + id + '/\\d+/?$');
      const roots = ['.chapter-list', '.chapterlist', '#chapterlist', '.listmain', '.booklist', '.catalog', '.list', 'main', 'article'];
      const candidates = roots.flatMap(sel => [...document.querySelectorAll(sel)]).filter(e => [...e.querySelectorAll('a[href]')].filter(a => {
        try { return pattern.test(new URL(a.href).pathname); } catch { return false; }
      }).length > 5);
      const root = candidates.sort((a, b) => {
        const count = e => [...e.querySelectorAll('a[href]')].filter(x => {
          try { return pattern.test(new URL(x.href).pathname); } catch { return false; }
        }).length;
        return count(b) - count(a);
      })[0] || document;
      links = [...root.querySelectorAll('a[href]')].map(a => ({ title: a.textContent.trim().replace(/\s+/g, ' '), url: a.href })).filter(c => {
        try {
          const u = new URL(c.url);
          return /^(?:www\.)?wfxs\.tw$/.test(u.hostname) && pattern.test(u.pathname) && c.title.length > 1;
        } catch { return false; }
      });
      title = document.querySelector('h1')?.textContent?.trim() || document.title.split(/[－_-]/)[0];
      if (links.length < 5) return { error: 'Không lấy được danh sách chương WFXS; kiểm tra /booklist/' + id + '.html' };
    } else if (site === '18mh') {
      const pathRe = new RegExp('^/novel_chapter/' + id + '/(\\d+)\\.html$');
      const panel = document.querySelector('[data-jm-dt-panel="chap"]') || document;
      const rawAnchors = [...panel.querySelectorAll('a.jm-dt-ch[href], a[href*="/novel_chapter/"]')];
      const items = [];
      for (const a of rawAnchors) {
        try {
          const u = new URL(a.href, location.origin);
          if (!/^(?:www\.)?18mh\.net$/i.test(u.hostname)) continue;
          const m = u.pathname.match(pathRe);
          if (!m) continue;
          const num = Number(a.getAttribute('data-chapter-no') || m[1]);
          const noText = (a.querySelector('.jm-dt-ch__no')?.textContent || '').trim().replace(/\s+/g, ' ');
          const nameText = (a.querySelector('.jm-dt-ch__t')?.textContent || '').trim().replace(/\s+/g, ' ');
          let chTitle = '';
          if (noText && nameText) {
            chTitle = nameText.startsWith(noText) ? nameText : `${noText} ${nameText}`;
          } else if (nameText || noText) {
            chTitle = nameText || noText;
          } else {
            const clone = a.cloneNode(true);
            clone.querySelectorAll('.jm-dt-ch__d,.jm-dt-ch__new,svg').forEach(el => el.remove());
            chTitle = (clone.textContent || '').trim().replace(/\s+/g, ' ');
          }
          items.push({ num, title: chTitle || `第 ${num} 章`, url: `https://18mh.net/novel_chapter/${id}/${m[1]}.html` });
        } catch {}
      }
      links = items.sort((a, b) => a.num - b.num).map(({ title: t, url: u }) => ({ title: t, url: u }));
      let metaTitle = '';
      try {
        metaTitle = JSON.parse(document.querySelector('main[data-novel-info]')?.getAttribute('data-novel-info') || '{}')?.novel_title || '';
      } catch {}
      title = document.querySelector('h1.jm-dt-title, .jm-dt-info h1, h1')?.textContent?.trim() || metaTitle || document.title.split('|')[0].trim();
    } else {
      const pathRe = new RegExp('^/read/' + id + '/p(\\d+)\\.html$');
      const isIxHost = h => /^(?:www\.)?(?:ixdzs\.tw|ixdzs8\.com|ixdzs\.hk|ixdzs8\.tw)$/i.test(h);
      const skipTitle = /^(?:立即閱讀|立即阅读|继续阅读|繼續閱讀|TXT下載|TXT下载)$/i;
      const clist = document.querySelector('.clist .u-chapter');
      const root = (clist && clist.querySelectorAll('a[href]').length > 0) ? clist : document;
      links = [...root.querySelectorAll('a[href]')]
        .map(a => ({ title: (a.textContent || '').trim().replace(/\s+/g, ' '), url: a.href }))
        .filter(x => {
          try {
            const u = new URL(x.url);
            return isIxHost(u.hostname) && pathRe.test(u.pathname) && x.title && !skipTitle.test(x.title);
          } catch {
            return false;
          }
        })
        .sort((a, b) => Number(new URL(a.url).pathname.match(/\/p(\d+)\.html$/)[1]) - Number(new URL(b.url).pathname.match(/\/p(\d+)\.html$/)[1]));
      title = document.querySelector('h1')?.textContent?.trim() || document.title.split(/[－_|-]/)[0].trim();
    }
    const seen = new Set();
    links = links.filter(c => {
      if (!c.title || !c.url) return false;
      const path = new URL(c.url).pathname.replace(/\/+$/, '');
      if (seen.has(path)) return false;
      seen.add(path);
      return true;
    });
    return { title, chapters: links };
  }, [{ site: d.site, id: d.id }]);
  if (!result || result.error) throw Error(result?.error || 'Không đọc được trang mục lục');
  if (!result.chapters.length) throw Error('Không tìm thấy chương trong mục lục');

  const old = new Map((books[d.key]?.chapters || []).map(c => [normUrlPath(c.url), c]));
  books[d.key] = {
    site: d.site,
    id: d.id,
    url: d.url,
    title: result.title,
    chapters: result.chapters.map((c, idx) => {
      const previous = old.get(normUrlPath(c.url));
      return {
        ...c,
        index: idx,
        status: previous?.status === 'done' ? 'done' : previous?.status === 'error' ? 'error' : 'pending',
        selected: previous?.selected ?? false,
        pages: previous?.pages || 0,
        text: previous?.text || '',
        error: previous?.error || ''
      };
    })
  };
  key = d.key;
  await save();
  render();
  log(`Đã tìm thấy ${result.chapters.length} chương (đã đánh chỉ mục vị trí #1 → #${result.chapters.length}). Tick các chương muốn tải.`);
}

const norm = s => (s || '').normalize('NFKC').replace(/\s+/g, '').replace(/[，。！？、；：,.!?;:'"“”‘’「」『』（）()[\]{}—–\-]/g, '');

function clean(text, title) {
  return (text || '').split('\n').map(x => x.trim()).filter(Boolean).map(line => {
    if (norm(line) === norm(title)) return '';
    if (line.startsWith(title)) return line.slice(title.length).trim();
    return line;
  }).filter(Boolean).join('\n');
}

function repeated(candidate, prior) {
  const a = norm(candidate);
  if (!a) return true;
  return prior.some(s => {
    const b = norm(s);
    if (!b) return false;
    return a === b || (Math.min(a.length, b.length) >= 110 && a.slice(0, Math.min(220, a.length, b.length)) === b.slice(0, Math.min(220, a.length, b.length))) || (a.length >= 120 && b.includes(a));
  });
}

function removeOverlap(parts, text) {
  const prev = parts.join('\n').split('\n').filter(Boolean), next = text.split('\n').filter(Boolean);
  for (let n = Math.min(prev.length, next.length); n >= 1; n--) {
    if (prev.slice(-n).every((s, i) => norm(s) === norm(next[i]))) return next.slice(n).join('\n');
  }
  return text;
}

async function extractNovel(url, allowRedirect = false) {
  const tab = await visit(url, allowRedirect);
  return await readTab(tab, () => {
    const pageText = document.body?.innerText || '';
    const isCfGate = /^(?:Just a moment|請稍候|请稍候|Attention Required)/i.test(document.title || '')
      || Boolean(document.querySelector('#challenge-running, #challenge-stage, #challenge-error-text, iframe[src*="challenges.cloudflare.com"]'));
    if (isCfGate)
      return { error: 'Novel543 đang yêu cầu xác minh Cloudflare. Hãy mở trang trên trình duyệt để xác minh rồi bấm Tiếp tục.' };
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable/i.test(pageText.slice(0, 850)))
      return { error: 'Website lỗi HTTP hoặc hạn chế truy cập' };
    const root = document.querySelector('.chapter-content.px-3,.chapter-content');
    if (!root) return { found: false, actual: location.href };
    const node = root.cloneNode(true);
    node.querySelectorAll('h1,script,style,iframe,ins,nav,footer,button,.ad,.ads,.adBlock,[class*="advert"],[id*="advert"]').forEach(e => e.remove());
    const junk = /^(溫馨提示|温馨提示|登錄用戶|登录用户|優化了VIP|优化了VIP|大家遇到|iphone手機下|如果覺得本書不錯|如果觉得本书不错|應廣大讀者|应广大读者|本站已經|本站已经|點按屏幕中間|点按屏幕中间)/;
    for (const e of [...node.querySelectorAll('div,p,span')].reverse()) {
      if (junk.test((e.textContent || '').trim().slice(0, 35))) e.remove();
    }
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x));
    const pagination = [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => /^https?:\/\/(?:www\.|m\.)?novel543\.com\//i.test(h));
    return { found: true, text: lines.join('\n'), heading: document.querySelector('h1')?.textContent?.trim() || '', actual: location.href, pagination };
  }, []);
}

function pageUrl(url, n) {
  return n === 1 ? url : url.replace(/\.html(?:\?.*)?$/i, `_${n}.html`);
}

async function downloadNovel(c) {
  const parts = [];
  let reason = '';
  for (let n = 1; n <= 40; n++) {
    await checkpoint();
    const u = pageUrl(c.url, n);
    log(`${c.title} · page ${n}`);
    const page = await extractNovel(u, n > 1);
    if (page?.error) throw Error(page.error);
    if (!page?.found || !page.text) {
      if (n === 1) throw Error('Không tìm thấy nội dung page 1');
      reason = 'Hết trang';
      break;
    }
    if (new URL(page.actual).pathname !== new URL(u).pathname) {
      if (n === 1) throw Error('Sai URL chương');
      reason = 'Trang tiếp theo chuyển hướng';
      break;
    }
    const expected = c.title.match(/第\s*(\d+)\s*章/)?.[1], actual = page.heading.match(/第\s*(\d+)\s*章/)?.[1];
    if (expected && actual && expected !== actual) {
      if (n === 1) throw Error('Nội dung thuộc chương khác');
      reason = 'Trang tiếp theo thuộc chương khác';
      break;
    }
    const cleaned = clean(page.text, c.title);
    if (!cleaned) {
      if (n === 1) throw Error('Nội dung rỗng');
      reason = 'Trang rỗng';
      break;
    }
    if (n > 1 && repeated(cleaned, parts)) {
      reason = 'Trang lặp, không lưu';
      break;
    }
    const unique = removeOverlap(parts, cleaned);
    if (n > 1 && (!unique || norm(unique).length < Math.min(100, norm(cleaned).length * 0.1))) {
      reason = 'Nội dung trùng, không lưu';
      break;
    }
    parts.push(unique);
    const nextPath = new URL(pageUrl(c.url, n + 1)).pathname;
    const hasNextLink = (page.pagination || []).some(h => {
      try { return new URL(h).pathname === nextPath; } catch { return false; }
    });
    if (!hasNextLink && (page.pagination || []).length > 0) {
      reason = 'Hết trang';
      break;
    }
    await sleep(1100);
  }
  if (!parts.length) throw Error('Chương không có nội dung');
  if (!reason) throw Error('Đạt giới hạn 40 page, cần kiểm tra');
  return { text: parts.join('\n\n'), pages: parts.length };
}

async function extractIX(url) {
  const tab = await visit(url);
  return await readTab(tab, () => {
    const pageText = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable/i.test(pageText.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc giới hạn truy cập' };
    const headings = [...document.querySelectorAll('h1,h2,h3')];
    const heading = document.querySelector('article.page-content h2')?.textContent?.trim()
      || headings.find(e => /^第\s*\d+\s*章/.test(e.textContent.trim()))?.textContent?.trim()
      || '';
    const bad = 'header,footer,nav,aside,script,style,iframe,button,form,ins,h1,h2,.chapter-meta,.gn-ad-slot,#cf-top-feed-box,[class*="ad-slot"],.ads,.ad,.advertisement,[class*="advert"],[id*="advert"]';
    const directSection = document.querySelector('article.page-content section');
    let root = (directSection && directSection.innerText && directSection.innerText.trim().length >= 60) ? directSection : null;
    if (!root) {
      const selectors = ['#content', '#chaptercontent', '.chapter-content', '.read-content', '.page-content', '.content', '#nr1', '.article-content', 'article', 'main'];
      const candidates = selectors.flatMap(s => [...document.querySelectorAll(s)]).filter(e => e.innerText && e.innerText.length > 180);
      root = candidates.sort((a, b) => b.innerText.length - a.innerText.length)[0];
    }
    if (!root) {
      const ps = [...document.querySelectorAll('p')].filter(p => p.innerText.trim().length > 25);
      const counts = new Map();
      for (const p of ps) {
        if (p.parentElement) counts.set(p.parentElement, (counts.get(p.parentElement) || 0) + 1);
      }
      root = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (!root) return { error: 'Không xác định được vùng nội dung, tránh lưu nhầm quảng cáo' };
    const node = root.cloneNode(true);
    node.querySelectorAll(bad).forEach(e => e.remove());
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const junk = /^(下一章|上一章|返回書籍詳情|返回书籍详情|加入書架|加入书架|目錄|目录|章節目錄|章节目录|設置|设置|夜間|夜间|進度|进度|本章完|\(本章完\)|（本章完）)$/;
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x) && !/^第\s*\d+\s*章\s*\S{0,50}$/.test(x));
    return { text: lines.join('\n'), actual: location.href, heading };
  });
}

async function downloadIX(c) {
  const p = await extractIX(c.url);
  if (!p || p.error) throw Error(p?.error || 'Không đọc được chương');
  if (new URL(p.actual).pathname !== new URL(c.url).pathname) throw Error('Sai URL chương');
  let content = clean(p.text, c.title);
  if (p.heading) content = clean(content, p.heading);
  if (content.length < 100) throw Error('Nội dung quá ngắn (' + content.length + ' ký tự), không lưu');
  return { text: content, pages: 1 };
}

async function extractTW(url) {
  const tab = await visit(url);
  return await readTab(tab, () => {
    const text = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable|访问过于频繁|訪問過於頻繁/i.test(text.slice(0, 1000)))
      return { error: 'Website lỗi HTTP hoặc hạn chế truy cập' };
    const selectors = ['#content', '#chaptercontent', '#txt_content', '.txt-content', '.chapter-content', '.read-content', '.readContent', '.content', '.article-content', 'article', 'main'];
    const candidates = selectors.flatMap(s => [...document.querySelectorAll(s)]).filter(e => e.innerText?.trim().length > 180);
    const score = e => {
      const t = e.innerText || '';
      return t.length - ((e.querySelectorAll('a').length) * 90) - ((e.querySelectorAll('li').length) * 35);
    };
    let root = candidates.sort((a, b) => score(b) - score(a))[0];
    if (!root) {
      const ps = [...document.querySelectorAll('p')].filter(e => e.innerText.trim().length > 35);
      const counts = new Map();
      for (const p of ps) {
        const par = p.parentElement;
        if (par) counts.set(par, (counts.get(par) || 0) + 1);
      }
      root = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (!root) return { error: 'Không xác định được vùng nội dung TWKan' };
    const node = root.cloneNode(true);
    node.querySelectorAll('script,style,iframe,ins,nav,footer,header,aside,button,form,.ad,.ads,.advertisement,[class*="advert"],[id*="advert"],.read-ad,.google-auto-placed').forEach(e => e.remove());
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const junk = /^(?:本章未完|上一章|下一章|返回目錄|返回目录|加入書架|加入书架|章節目錄|章节目录|請記住本站|请记住本站|手機用戶|手机用户|喜歡.*請收藏|喜欢.*请收藏|本站域名|twkan\.com|台灣小說網|台湾小说网|溫馨提示|温馨提示|最新網址|最新网址|記住網址|记住网址|推薦閱讀|推荐阅读)/i;
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x) && !/(?:twkan\.com|臺灣小說網|台湾小说网).*(?:最新|網址|网址|收藏|閱讀|阅读)/i.test(x));
    const heading = document.querySelector('h1')?.textContent?.trim() || '';
    return { text: lines.join('\n'), heading, actual: location.href };
  }, []);
}

async function downloadTW(c) {
  const p = await extractTW(c.url);
  if (!p || p.error) throw Error(p?.error || 'Không đọc được chương TWKan');
  if (new URL(p.actual).pathname.replace(/\/$/, '') !== new URL(c.url).pathname.replace(/\/$/, '')) throw Error('URL chương bị chuyển hướng');
  const content = clean(p.text, c.title);
  if (content.length < 100) throw Error('Nội dung quá ngắn (' + content.length + ' ký tự), không lưu');
  return { text: content, pages: 1 };
}

async function extractWFXS(url) {
  const tab = await visit(url);
  return await readTab(tab, () => {
    const body = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable|訪問過於頻繁|访问过于频繁/i.test(body.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc hạn chế truy cập' };
    const bad = 'script,style,iframe,nav,footer,header,aside,button,form,ins,.ad,.ads,.advertisement,[class*="advert"],[id*="advert"],.read-setting,.read-nav,.chapter-nav';
    const selectors = ['#content', '#chaptercontent', '#chapter-content', '#read-content', '#txt_content', '.chapter-content', '.read-content', '.readContent', '.content', '.article-content', '.book-content', '.readbox', 'article', 'main'];
    const candidates = selectors.flatMap(sel => [...document.querySelectorAll(sel)]).filter(e => e.innerText?.trim().length > 180);
    const score = e => {
      const t = e.innerText || '';
      const nav = e.querySelectorAll('a,li,button').length;
      return t.length - nav * 110;
    };
    let root = candidates.sort((a, b) => score(b) - score(a))[0];
    if (!root) {
      const ps = [...document.querySelectorAll('p')].filter(e => e.innerText.trim().length > 35);
      const counts = new Map();
      for (const p of ps) {
        const par = p.parentElement;
        if (par) counts.set(par, (counts.get(par) || 0) + 1);
      }
      root = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (!root) return { error: 'Không xác định được vùng nội dung WFXS' };
    const node = root.cloneNode(true);
    node.querySelectorAll(bad).forEach(e => e.remove());
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const junk = /^(?:上一章|下一章|目錄|目录|設置|设置|返回首頁|返回首页|書籍詳情|书籍详情|章節目錄|章节目录|加入書架|加入书架|我的書架|網頁朗讀|网页朗读|主題模式|主题模式|字體大小|字体大小|恢復默認|恢复默认|確定|确定|收藏本站|微風小說網|微风小说网|本章完)$/;
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x) && !/(?:wfxs\.tw|微風小說網|微风小说网).*(?:收藏|閱讀|阅读|最新|網址|网址)/i.test(x));
    const heading = document.querySelector('h1')?.textContent?.trim() || '';
    return { text: lines.join('\n'), heading, actual: location.href };
  }, []);
}

async function downloadWFXS(c) {
  const p = await extractWFXS(c.url);
  if (!p || p.error) throw Error(p?.error || 'Không đọc được chương WFXS');
  if (new URL(p.actual).pathname.replace(/\/$/, '') !== new URL(c.url).pathname.replace(/\/$/, '')) throw Error('URL chương bị chuyển hướng');
  let content = clean(p.text, c.title);
  const lines = content.split('\n');
  while (lines.length && (/^(?:.{0,80}[-—–]\s*)?第\s*[零一二三四五六七八九十百千\d]+(?:[-－—–]\d+)?\s*章/.test(lines[0]) || lines[0].includes(c.title)))
    lines.shift();
  content = lines.join('\n').trim();
  if (content.length < 100) throw Error('Nội dung quá ngắn (' + content.length + ' ký tự), không lưu');
  return { text: content, pages: 1 };
}

async function extractKH(url) {
  const tab = await visit(url);
  return await readTab(tab, () => {
    const body = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable/i.test(body.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc hạn chế truy cập' };
    const bad = 'script,style,iframe,nav,footer,header,aside,button,form,ins,.ad,.ads,.advertisement,[class*="advert"],[id*="advert"],[class*="navigation"],[class*="bottomNavigation"],[class*="actions"],[class*="RelatedStories"]';
    const selectors = ['[class*="__content"]', '[class*="chapterContent"]', '#content', '#chapter-content', '.chapter-content', '.content', 'article', 'main'];
    const candidates = selectors.flatMap(sel => [...document.querySelectorAll(sel)]).filter(e => e.innerText?.trim().length > 180);
    const score = e => {
      const t = e.innerText || '';
      const nav = e.querySelectorAll('a,li,button').length;
      return t.length - nav * 120;
    };
    let root = candidates.sort((a, b) => score(b) - score(a))[0];
    if (!root) return { error: 'Không xác định được vùng nội dung KiemHiep' };
    const node = root.cloneNode(true);
    node.querySelectorAll(bad).forEach(e => e.remove());
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const junk = /^(?:Chương trước|Chương sau|Danh sách|Danh sách chương|Thích chương|Truyện khác cùng thể loại)$/i;
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x));
    const heading = document.querySelector('h2[class*="chapterTitle"],h2,h1')?.textContent?.trim() || '';
    return { text: lines.join('\n'), heading, actual: location.href };
  }, []);
}

async function downloadKH(c) {
  const p = await extractKH(c.url);
  if (!p || p.error) throw Error(p?.error || 'Không đọc được chương KiemHiep');
  if (new URL(p.actual).pathname.replace(/\/$/, '') !== new URL(c.url).pathname.replace(/\/$/, '')) throw Error('URL chương bị chuyển hướng');
  let content = clean(p.text, c.title);
  if (p.heading) content = clean(content, p.heading);
  if (content.length < 100) throw Error('Nội dung quá ngắn (' + content.length + ' ký tự), không lưu');
  return { text: content, pages: 1 };
}

async function extract18MH(url) {
  const tab = await visit(url);
  return await readTab(tab, () => {
    const body = document.body?.innerText || '';
    if (/HTTP ERROR (?:500|403|429)|This page isn.t working|502 Bad Gateway|503 Service Unavailable|访问过于频繁|訪問過於頻繁/i.test(body.slice(0, 900)))
      return { error: 'Website lỗi HTTP hoặc hạn chế truy cập' };
    const lockedEl = document.querySelector('[data-rd-text][data-read-locked="1"], .article[data-read-locked="1"]');
    if (lockedEl) return { error: 'Chương bị khóa trên 18MH (cần đăng nhập / mở khóa chương này)' };
    const root = document.querySelector('[data-rd-text], .article.jm-rd-text, .jm-rd-text, .jm-rd-stage .article');
    if (!root) return { error: 'Không xác định được vùng nội dung 18MH (.jm-rd-text)' };
    const bad = 'script,style,iframe,svg,button,nav,footer,header,aside,form,ins,.ad,.ads,.advertisement,[class*="advert"],[id*="advert"],[data-ssp-slot-key],[data-ssp-pilot-group],.jm-admid,.nv2-ad,.jm-rd-bar,.jm-rd-toc';
    const node = root.cloneNode(true);
    node.querySelectorAll(bad).forEach(e => e.remove());
    node.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
    node.querySelectorAll('p,div').forEach(e => e.append('\n'));
    const junk = /^(?:前一章|上一章|下一章|返回书页|返回書頁|返回目录|返回目錄|目录|目錄|本章完|\(本章完\)|（本章完）)$/;
    const lines = (node.textContent || '').split(/\n/).map(x => x.trim()).filter(x => x && !junk.test(x));
    const heading = document.querySelector('h2.jm-rd-ttl, .jm-rd-ttl')?.textContent?.trim() || '';
    return { text: lines.join('\n'), heading, actual: location.href };
  }, []);
}

async function download18MH(c) {
  let p;
  try {
    p = await extract18MH(c.url);
  } catch (e) {
    if (/Trang chuyển hướng bất thường:.*\/novel\/detail\//i.test(e.message))
      throw Error('Chương bị khóa trên 18MH (cần đăng nhập / mở khóa chương này trên trình duyệt)');
    throw e;
  }
  if (!p || p.error) throw Error(p?.error || 'Không đọc được chương 18MH');
  if (new URL(p.actual).pathname.replace(/\/$/, '') !== new URL(c.url).pathname.replace(/\/$/, ''))
    throw Error('URL chương bị chuyển hướng');
  let content = clean(p.text, c.title);
  if (p.heading) content = clean(content, p.heading);
  if (content.length < 80) throw Error('Nội dung quá ngắn (' + content.length + ' ký tự), không lưu');
  return { text: content, pages: 1 };
}

async function downloadChapterBySite(site, chapter) {
  if (site === 'novel543') return await downloadNovel(chapter);
  if (site === 'twkan') return await downloadTW(chapter);
  if (site === 'wfxs') return await downloadWFXS(chapter);
  if (site === 'kiemhiep') return await downloadKH(chapter);
  if (site === '18mh') return await download18MH(chapter);
  return await downloadIX(chapter);
}

async function checkpoint() {
  while (paused && !stopped) await sleep(300);
  if (stopped) throw Error('Đã dừng');
}

// Tải lại 1 chương lỗi cụ thể và ghi trực tiếp vào đúng vị trí index trong mảng b.chapters
async function retrySingleChapter(target) {
  if (running) return;
  const b = current();
  if (!b) return log('Hãy Crawl mục lục trước');
  ensureChapterIndices(b);
  const idx = findChapterIndex(b, target);
  if (idx === -1 || !b.chapters[idx]) return log('Không tìm thấy vị trí chương trong mảng');

  running = true;
  stopped = false;
  paused = false;
  activeJob = key;
  const ch = b.chapters[idx];
  updateChapterAtPosition(b, idx, { status: 'loading', error: '' });
  render();

  try {
    log(`↻ Đang tải lại chương lỗi [Vị trí #${idx + 1}/${b.chapters.length}]: ${ch.title}`);
    const result = await downloadChapterBySite(b.site, b.chapters[idx]);
    const insertedIdx = updateChapterAtPosition(b, ch, {
      text: result.text,
      pages: result.pages,
      status: 'done',
      error: ''
    });
    await save();
    render();
    log(`✓ Đã tải lại & gắn đúng vị trí mảng [#${insertedIdx + 1}/${b.chapters.length}] ${ch.title} (${result.pages} page, ${result.text.length} ký tự)`);
  } catch (e) {
    const cur = b.chapters[idx];
    updateChapterAtPosition(b, ch, {
      status: cur?.text ? 'done' : 'error',
      error: stopped ? '' : e.message
    });
    await save();
    render();
    log(`✗ Tải lại thất bại [#${idx + 1}] ${ch.title}: ${e.message}`);
  } finally {
    running = false;
    paused = false;
    activeJob = '';
    await save();
    render();
    if (worker !== null) {
      try { await chrome.tabs.remove(worker); } catch {}
      worker = null;
    }
  }
}

// Tải lại toàn bộ các chương đang bị lỗi và gắn từng chương vào đúng vị trí index tương ứng trong mảng
async function retryAllErrorChapters() {
  if (running) return;
  const b = current();
  if (!b) return log('Hãy Crawl mục lục trước');
  ensureChapterIndices(b);
  const errorIndices = [];
  for (let i = 0; i < b.chapters.length; i++) {
    if (b.chapters[i]?.status === 'error') errorIndices.push(i);
  }
  if (!errorIndices.length) return log('Không có chương lỗi cần tải lại');

  running = true;
  stopped = false;
  paused = false;
  activeJob = key;
  render();
  let count = 0;

  try {
    for (const idx of errorIndices) {
      await checkpoint();
      const c = b.chapters[idx];
      if (!c) continue;
      updateChapterAtPosition(b, idx, { status: 'loading', error: '' });
      render();
      try {
        const result = await downloadChapterBySite(b.site, b.chapters[idx]);
        const insertedIdx = updateChapterAtPosition(b, c, {
          text: result.text,
          pages: result.pages,
          status: 'done',
          error: ''
        });
        count++;
        log(`✓ [#${insertedIdx + 1}/${b.chapters.length}] ${c.title} (${result.pages} page, ${result.text.length} ký tự)`);
      } catch (e) {
        if (stopped) {
          updateChapterAtPosition(b, c, {
            status: b.chapters[idx]?.text ? 'done' : 'error',
            error: b.chapters[idx]?.error || 'Đã dừng'
          });
          break;
        }
        updateChapterAtPosition(b, c, {
          status: b.chapters[idx]?.text ? 'done' : 'error',
          error: e.message
        });
        log(`✗ [#${idx + 1}] ${c.title}: ${e.message}`);
        if (/HTTP|giới hạn|hạn chế|Timeout|trình duyệt không mở|Cloudflare|xác minh/i.test(e.message)) {
          paused = true;
          log('Đã tạm dừng do lỗi truy cập. Bấm Tiếp tục khi website ổn định.');
        }
      }
      await save();
      render();
      await sleep(1700 + Math.floor(Math.random() * 1300));
    }
  } catch (e) {
    log('Dừng: ' + e.message);
  } finally {
    running = false;
    paused = false;
    activeJob = '';
    await save();
    render();
    if (worker !== null) {
      try { await chrome.tabs.remove(worker); } catch {}
      worker = null;
    }
    log(stopped ? 'Đã dừng lượt tải lại chương lỗi' : `Kết thúc tải lại lỗi: ${count}/${errorIndices.length} chương thành công`);
  }
}

async function run(force) {
  if (running) return;
  const b = current();
  if (!b) return log('Hãy Crawl mục lục trước');
  ensureChapterIndices(b);

  const targetIndices = [];
  for (let i = 0; i < b.chapters.length; i++) {
    const c = b.chapters[i];
    if (c && c.selected && (force || c.status !== 'done')) {
      targetIndices.push(i);
    }
  }
  if (!targetIndices.length) return log(force ? 'Hãy tick chương cần tải lại' : 'Không có chương đã chọn cần tải mới');
  if (force && !confirm(`Tải lại ${targetIndices.length} chương đã chọn? Bản cũ chỉ bị thay khi tải mới thành công.`)) return;

  running = true;
  stopped = false;
  paused = false;
  activeJob = key;
  render();
  let count = 0;

  try {
    for (const idx of targetIndices) {
      await checkpoint();
      const c = b.chapters[idx];
      if (!c) continue;
      updateChapterAtPosition(b, idx, { status: 'loading', error: '' });
      render();
      try {
        const result = await downloadChapterBySite(b.site, b.chapters[idx]);
        const insertedIdx = updateChapterAtPosition(b, c, {
          text: result.text,
          pages: result.pages,
          status: 'done',
          error: ''
        });
        count++;
        log(`✓ [#${insertedIdx + 1}/${b.chapters.length}] ${c.title} (${result.pages} page, ${result.text.length} ký tự)`);
      } catch (e) {
        if (stopped) {
          updateChapterAtPosition(b, c, {
            status: b.chapters[idx]?.text ? 'done' : 'pending',
            error: ''
          });
          break;
        }
        updateChapterAtPosition(b, c, {
          status: b.chapters[idx]?.text ? 'done' : 'error',
          error: e.message
        });
        log(`✗ [#${idx + 1}] ${c.title}: ${e.message}`);
        if (/HTTP|giới hạn|hạn chế|Timeout|trình duyệt không mở|Cloudflare|xác minh/i.test(e.message)) {
          paused = true;
          log('Đã tạm dừng do lỗi truy cập. Bấm Tiếp tục khi website ổn định.');
        }
      }
      await save();
      render();
      await sleep(1700 + Math.floor(Math.random() * 1300));
    }
  } catch (e) {
    log('Dừng: ' + e.message);
  } finally {
    running = false;
    paused = false;
    activeJob = '';
    await save();
    render();
    if (worker !== null) {
      try { await chrome.tabs.remove(worker); } catch {}
      worker = null;
    }
    log(stopped ? 'Đã dừng lượt tải' : `Kết thúc: ${count} chương tải thành công (đã lưu đúng thứ tự mảng)`);
  }
}

function downloadBlobFile(content, name, ext = 'txt') {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() === 'md' ? 'md' : 'txt';
  const mime = cleanExt === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
  const blob = new Blob(['\uFEFF', content], { type: mime });
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u;
  a.download = name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 100) + '.' + cleanExt;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 15000);
}

// Chỉ khi bấm Export mới duyệt mảng chương theo đúng thứ tự index (0 -> N-1) để xuất ra .txt hoặc .md
function exportBook(format = 'txt') {
  const b = current();
  if (!b || !Array.isArray(b.chapters) || !b.chapters.length) return log('Chưa có dữ liệu');
  ensureChapterIndices(b);

  // Sắp xếp nghiêm ngặt theo index vị trí mục lục trong mảng để tuyệt đối không lệch chương
  const ordered = [...b.chapters].sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
  const selected = ordered.filter(c => c.selected);
  const target = selected.length ? selected : ordered;
  const done = target.filter(c => c.status === 'done' && c.text);

  if (!done.length) return log('Không có chương hoàn thành để xuất');
  const extLabel = format === 'md' ? 'MD (.md)' : 'TXT (.txt)';
  if (done.length < target.length && !confirm(`Chỉ có ${done.length}/${target.length} chương hoàn thành (còn ${target.length - done.length} chương chưa tải hoặc lỗi). Vẫn xuất ${extLabel}?`))
    return;

  if (format === 'md') {
    const mdChapters = done.map(c => {
      const bodyLines = clean(c.text, c.title)
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .join('\n\n');
      return `## ${c.title}\n\n${bodyLines}`;
    }).join('\n\n---\n\n');
    const mdContent = `# ${b.title || 'Truyện'}\n\n${mdChapters}\n`;
    downloadBlobFile(mdContent, b.title + (selected.length ? '_da_chon' : ''), 'md');
    log(`Đã xuất ${done.length} chương theo đúng thứ tự mảng ra file .MD`);
  } else {
    const txtContent = done.map(c => c.title + '\n\n' + clean(c.text, c.title)).join('\n\n\n');
    downloadBlobFile(txtContent, b.title + (selected.length ? '_da_chon' : ''), 'txt');
    log(`Đã xuất ${done.length} chương theo đúng thứ tự mảng ra file .TXT`);
  }
}

$('site').onchange = () => {
  const site = $('site').value;
  const currentUrl = $('url').value.trim();
  try {
    const d = parseUrl(currentUrl, site);
    key = books[d.key] ? d.key : '';
    render();
    return;
  } catch {}
  const found = Object.entries(books).find(([, b]) => b.site === site);
  key = found?.[0] || '';
  $('url').value = found?.[1]?.url || '';
  render();
};

$('url').addEventListener('input', () => {
  const d = detectSiteUrl($('url').value.trim());
  if (d) {
    if ($('site').value !== d.site) $('site').value = d.site;
    if (books[d.key] && key !== d.key) {
      key = d.key;
      render();
    }
  }
});

$('open').onclick = async () => {
  try {
    const d = resolveInputUrl($('url').value.trim(), $('site').value);
    $('url').value = d.url;
    await chrome.tabs.create({ url: d.url, active: true });
  } catch (e) {
    log(e.message);
  }
};

$('scan').onclick = async () => {
  try {
    await scan();
  } catch (e) {
    log('Lỗi Crawl: ' + e.message);
  } finally {
    if (worker !== null && !running) {
      try { await chrome.tabs.remove(worker); } catch {}
      worker = null;
    }
  }
};

$('filter').oninput = render;
$('statusFilter').onchange = render;

async function selection(mode) {
  const b = current();
  if (!b) return;
  const cs = mode === 'visible' ? visibleChapters() : b.chapters;
  for (const c of cs) c.selected = mode !== 'none';
  await save();
  render();
}

$('selectAll').onclick = () => selection('all');
$('selectVisible').onclick = () => selection('visible');
$('clearSelection').onclick = () => selection('none');
$('download').onclick = () => run(false);
$('redownload').onclick = () => run(true);
$('retryAllErrors').onclick = () => retryAllErrorChapters();
$('pause').onclick = () => {
  paused = !paused;
  render();
  log(paused ? 'Đã tạm dừng' : 'Tiếp tục tải');
};
$('stop').onclick = () => {
  stopped = true;
  paused = false;
  log('Đang dừng sau thao tác hiện tại...');
};
$('export').onclick = () => exportBook('txt');
$('exportMd').onclick = () => exportBook('md');
$('errors').onclick = () => {
  const b = current();
  if (!b) return;
  ensureChapterIndices(b);
  const list = b.chapters.filter(c => c.status === 'error');
  if (!list.length) return log('Không có chương lỗi');
  downloadBlobFile(list.map(c => `#${(c.index ?? 0) + 1}\t${c.title}\t${c.error}\t${c.url}`).join('\n'), b.title + '_bao_cao_loi', 'txt');
};
$('reset').onclick = async () => {
  if (!key || running) return;
  if (!confirm('XÓA TOÀN BỘ dữ liệu đã lưu của truyện này? Không thể khôi phục.')) return;
  delete books[key];
  key = '';
  await save();
  render();
  log('Đã xóa dữ liệu truyện');
};
$('clearLog').onclick = () => { $('log').textContent = ''; };

(async () => {
  try {
    books = (await chrome.storage.local.get(STORE))[STORE] || {};
    for (const b of Object.values(books)) {
      ensureChapterIndices(b);
      for (const c of b.chapters || []) {
        if (c.status === 'loading') c.status = c.text ? 'done' : 'pending';
      }
    }
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const detected = detectSiteUrl(tabs[0]?.url || '');
    if (detected) {
      $('site').value = detected.site;
      $('url').value = detected.url;
      key = books[detected.key] ? detected.key : '';
    } else {
      const first = Object.entries(books)[0];
      if (first) {
        key = first[0];
        $('site').value = first[1].site;
        $('url').value = first[1].url;
      }
    }
    render();
  } catch (e) {
    log('Khởi tạo lỗi: ' + e.message);
  }
})();
