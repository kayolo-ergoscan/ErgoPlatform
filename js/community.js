// Community posts: articles and announcements stored in Ergo tokens.
//
// The format ("EPC 1") is documented in community/README.md. In short:
//   * A post is one token (amount 1) minted by its author.
//   * The minting transaction must SPEND an Ergo Platform Community pass token
//     (ids listed in community/tokens.json) and return it to the author. That is
//     the proof of authorship: nobody can plant a post on a member's wallet.
//   * Output 0 of that transaction holds the new token and the post:
//       R4 name ("EPC: <title>"), R5 summary, R6 "0" (EIP-4 token fields)
//       R7 JSON details, R8 first part of the text
//     Output 1 returns the pass. Outputs 2.. carry further parts of the text in R4.
//   * The post is shown while the token still exists. Burning it unpublishes it.
//
// Everything read from the chain is untrusted text: it is rendered as markdown with
// raw HTML switched off and then sanitised.
(function () {
  'use strict';
  var API = document.body.getAttribute('data-explorer-api') || 'https://api-p2p.ergoplatform.com';
  var UI = document.body.getAttribute('data-explorer-ui') || 'https://explorer.ergoplatform.com';
  var LANG = document.body.getAttribute('data-lang') || 'en';
  var PREFIX = 'EPC: ';
  var VERSION = 1;
  var MAX_TEXT_BYTES = 40000;      // stored size limit (after compression)
  var MAX_RAW_BYTES = 400000;      // refuse to unpack more than this
  var FIRST_BOX_BUDGET = 3500;     // bytes available for all registers of output 0
  var PART_BYTES = 3700;           // text bytes per extra box
  var DATA_BOX_VALUE = '2000000';  // 0.002 ERG: above the minimum for a full 4 KB box
  var enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: false });

  // ---------- small helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') n.textContent = attrs[k]; else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); return s; }
  function unhex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function concat(list) { var n = 0; list.forEach(function (b) { n += b.length; }); var out = new Uint8Array(n), o = 0; list.forEach(function (b) { out.set(b, o); o += b.length; }); return out; }
  function handle(s) { return typeof s === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(s) ? s : ''; }
  function isId(s) { return typeof s === 'string' && /^[0-9a-f]{64}$/.test(s); }
  function shortAddr(a) { return a ? a.slice(0, 6) + '…' + a.slice(-6) : ''; }
  function fmtDate(ms) { try { return new Date(ms).toLocaleDateString(LANG === 'zh' ? 'zh-CN' : LANG, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } }
  // text shown to visitors: /js/strings-<lang>.js (built from site/i18n) fills window.EPC_STR; English is the fallback
  var EN = {"j_too_large": "Post is too large to unpack.", "j_incomplete": "This post is incomplete on chain.", "j_integrity": "This post failed its integrity check.", "j_no_members": "No community members have been added yet.", "j_reading": "Reading posts from the Ergo blockchain…", "j_none": "No posts yet. Be the first to publish one.", "j_reading_one": "Reading the post from the Ergo blockchain…", "j_missing": "This post does not exist, was unpublished, or was not written by a community member.", "j_no_pass": "Your wallet does not hold an Ergo Platform Community token.", "j_not_held": "This wallet does not hold that post.", "j_no_nautilus": "The Nautilus wallet extension was not found. Install Nautilus in a desktop browser and reload this page.", "j_declined": "The wallet connection was declined.", "j_need_body": "Write the text of your post.", "j_bad_image": "The cover image must be an https:// link.", "j_too_long": "This post is too long to store. Shorten the text, title or summary.", "j_connect_first": "Connect your wallet to publish.", "j_cannot_publish": "This wallet holds no Ergo Platform Community token, so it cannot publish here.", "j_unpublishing": "Unpublishing…", "j_building": "Building the transaction…", "j_sign": "Please check and sign the transaction in your wallet…", "j_view_tx": "View the transaction", "j_view_token": "View the token", "j_your_post": "Your post", "j_tx": "Transaction", "j_explorer": "The Ergo explorer answered {0}. Please try again in a moment.", "j_announcement": "Announcement", "j_reading_n": "Reading posts from the Ergo blockchain… ({0}/{1} members)", "j_written": "Written by a community member and stored on the Ergo blockchain.", "j_size": "{0} bytes of text, stored as {1} bytes in {2} box(es) (limit {3}). About {4} ERG stays in your wallet inside those boxes; the network fee is 0.0011 ERG.", "j_connected": "Connected: {0}", "j_member": "community member", "j_confirm_unpublish": "Unpublish “{0}”? This burns the token and cannot be undone.", "j_unpublish_sent": "Unpublish sent: {0}", "j_published": "Published. It appears on the site once the transaction is confirmed (about two minutes).", "j_unpublish": "Unpublish", "j_need_title": "Add a title.", "j_all_langs": "All languages", "j_posts_n": "{0} posts", "j_one_post": "1 post", "j_no_posts_yet": "No posts yet", "j_tip_title": "Tip the author", "j_tip_text": "Send ERG straight to the author's wallet. Nothing passes through this site.", "j_tip_send": "Send {0} ERG", "j_tip_mobile": "Open in a mobile wallet", "j_tip_copy": "Copy address", "j_copied": "Copied", "j_tip_sent": "Sent. Thank you!", "j_share": "Copy link to share", "j_edited": "edited", "j_newer": "There is a newer version of this post.", "j_newer_link": "Read the newest version", "j_tip_total": "{0} ERG tipped so far, in {1} tips", "j_tip_total_one": "{0} ERG tipped so far", "j_bad_handle": "Handles may only contain letters, numbers and underscores.", "j_x_need": "Write a summary: it will be the tweet.", "j_x_over": "The summary is {0} characters too long for a tweet.", "j_x_left": "Your summary will be the tweet. {0} characters left.", "j_edit": "Edit", "j_edit_cancel": "Stop editing", "j_editing": "Editing “{0}”. Publishing creates a new version that replaces it on the site.", "j_profile": "Profile", "j_xq_none": "No posts are waiting. Authors suggest a post by ticking a box when they publish.", "j_xq_post": "Post on X", "j_xq_done": "Mark as done", "j_xq_undo": "Done · undo", "j_edit_this": "Author? Edit this post", "j_edit_connect": "Connect the wallet that holds this post to edit it.", "j_edit_not_yours": "This wallet does not hold that post, so it cannot edit it.", "j_stale": "Your wallet offered a coin that has already been spent, so the network refused the transaction. Nautilus has not caught up with your last transaction yet. Wait a minute or two, reload this page and try again. Nothing was sent."};
  function T(key) { var a = arguments, s = (window.EPC_STR || {})[key] || EN[key] || key; return s.replace(/\{(\d)\}/g, function (m, i) { return a[+i + 1]; }); }
  async function sha256hex(bytes) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))); }
  async function pipe(bytes, stream, limit) {
    var w = stream.writable.getWriter(); w.write(bytes); w.close();
    var r = stream.readable.getReader(), parts = [], total = 0;
    for (;;) { var x = await r.read(); if (x.done) break; total += x.value.length; if (limit && total > limit) { r.cancel(); throw new Error(T('j_too_large')); } parts.push(x.value); }
    return concat(parts);
  }
  function deflate(bytes) { return pipe(bytes, new CompressionStream('deflate-raw')); }
  function inflate(bytes) { return pipe(bytes, new DecompressionStream('deflate-raw'), MAX_RAW_BYTES); }
  async function api(path) {
    var r = await fetch(API + path, { headers: { accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(T('j_explorer', r.status));
    return r.json();
  }
  // Coll[Byte] register as the explorer returns it -> bytes
  function regBytes(reg) {
    if (!reg) return null;
    var s = typeof reg === 'string' ? reg : reg.serializedValue;
    if (!s || !/^0e([0-9a-f]{2})+$/.test(s)) return null;
    var b = unhex(s), i = 1, len = 0, shift = 0;
    for (;;) { var c = b[i++]; len |= (c & 0x7f) << shift; if (!(c & 0x80)) break; shift += 7; if (shift > 28) return null; }
    if (i + len > b.length) return null;
    return b.subarray(i, i + len);
  }

  // ---------- allowlist ----------
  var listsPromise;
  function lists() {
    if (!listsPromise) listsPromise = Promise.all([fetch('/community/tokens.json').then(function (r) { return r.json(); }), fetch('/community/blocklist.json').then(function (r) { return r.json(); })]).then(function (x) {
      var passes = {}; (x[0].tokens || []).forEach(function (t) { if (t && isId(t.id)) passes[t.id] = t; });
      var blocked = {}; (x[1].articles || []).forEach(function (a) { var id = typeof a === 'string' ? a : a && a.id; if (isId(id)) blocked[id] = true; });
      return { passes: passes, blocked: blocked };
    });
    return listsPromise;
  }

  // ---------- reading posts ----------
  // Checks one transaction against the rules and returns the post header (no text yet), or null.
  function headerFromTx(tx, L) {
    if (!tx || !tx.outputs || !tx.outputs.length || !tx.inputs || !tx.inputs.length) return null;
    var out = tx.outputs[0], asset = (out.assets || [])[0];
    if (!asset || asset.tokenId !== tx.inputs[0].boxId || String(asset.amount) !== '1') return null;   // freshly minted, single token
    var passId = null;
    tx.inputs.forEach(function (i) { (i.assets || []).forEach(function (a) { if (L.passes[a.tokenId]) passId = passId || a.tokenId; }); });
    if (!passId) return null;                                                                          // pass was not spent here
    if (!tx.outputs.some(function (o) { return o.address === out.address && (o.assets || []).some(function (a) { return a.tokenId === passId; }); })) return null; // pass must come back to the author
    var R = out.additionalRegisters || {};
    var name = regBytes(R.R4), meta = regBytes(R.R7);
    if (!name || !meta || dec.decode(name).indexOf(PREFIX) !== 0) return null;
    var m; try { m = JSON.parse(dec.decode(meta)); } catch (e) { return null; }
    if (!m || m.epc !== VERSION || typeof m.title !== 'string') return null;
    if (L.blocked[asset.tokenId]) return null;
    return {
      id: asset.tokenId, txId: tx.id, time: tx.timestamp, confirmations: tx.numConfirmations, author: out.address, passId: passId,
      authorName: String(L.passes[passId].name || ''), title: m.title.slice(0, 200), kind: m.kind === 'announcement' || m.kind === 'profile' ? m.kind : 'article',
      lang: typeof m.lang === 'string' ? m.lang.slice(0, 5) : '', forX: m.x === 1, replaces: isId(m.replaces) ? m.replaces : '', xh: handle(m.xh), tg: handle(m.tg), tree: out.ergoTree || '', image: safeImage(m.image), summary: dec.decode(regBytes(R.R5) || new Uint8Array()).slice(0, 600), meta: m, tx: tx
    };
  }
  async function textOf(h) {
    var m = h.meta, parts = [regBytes((h.tx.outputs[0].additionalRegisters || {}).R8) || new Uint8Array()];
    var n = Math.min(+m.parts || 1, 60);
    for (var i = 1; i < n; i++) { var o = h.tx.outputs[i + 1]; var b = o && regBytes((o.additionalRegisters || {}).R4); if (!b) throw new Error(T('j_incomplete')); parts.push(b); }
    var packed = concat(parts);
    if (m.sha256 && (await sha256hex(packed)) !== m.sha256) throw new Error(T('j_integrity'));
    return dec.decode(m.enc === 'deflate' ? await inflate(packed) : packed);
  }
  async function stillExists(tokenId) { var r = await api('/api/v1/boxes/unspent/byTokenId/' + tokenId + '?limit=1'); return !!(r && r.items && r.items.length); }
  async function loadPost(tokenId) {
    var L = await lists(); if (!isId(tokenId) || L.blocked[tokenId]) return null;
    var box = await api('/api/v1/boxes/' + tokenId);            // the token id is the id of the first input of its mint transaction
    if (!box || !box.spentTransactionId) return null;
    var h = headerFromTx(await api('/api/v1/transactions/' + box.spentTransactionId), L);
    if (!h || h.id !== tokenId || !(await stillExists(tokenId))) return null;
    return h;
  }
  // All posts minted with any allowlisted pass, newest first.
  async function loadFeed(onProgress) {
    var L = await lists(), txIds = {}, ids = Object.keys(L.passes);
    for (var p = 0; p < ids.length; p++) {
      for (var offset = 0; offset < 2000; offset += 100) {
        var page = await api('/api/v1/boxes/byTokenId/' + ids[p] + '?limit=100&offset=' + offset);
        if (!page || !page.items) break;
        page.items.forEach(function (b) { if (b.index === 1 && b.mainChain !== false) txIds[b.transactionId] = true; });   // pass returns sit at output 1
        if (offset + 100 >= page.total) break;
      }
      if (onProgress) onProgress(p + 1, ids.length);
    }
    var headers = [], list = Object.keys(txIds);
    for (var i = 0; i < list.length; i += 6) {
      var batch = await Promise.all(list.slice(i, i + 6).map(function (id) { return api('/api/v1/transactions/' + id).catch(function () { return null; }); }));
      batch.forEach(function (tx) { var h = headerFromTx(tx, L); if (h) headers.push(h); });
    }
    return headers.sort(function (a, b) { return b.time - a.time; });
  }

  // Published posts (burned ones left out), remembered in this browser for ten minutes so
  // moving between pages does not ask the explorer again.
  var CACHE_KEY = 'epc-posts-v2', CACHE_MS = 10 * 60 * 1000;
  function forgetPosts() { try { localStorage.removeItem(CACHE_KEY); } catch (e) {} }
  // Sorts what is on chain into what the site shows:
  //   posts      articles and announcements, newest first, without versions that were replaced
  //   profiles   the newest "profile" post of each member, by contributor token id
  //   replacedBy old post id -> id of the version that replaced it
  function shape(list) {
    var profiles = {}, replacedBy = {}, posts = [];
    list.forEach(function (h) {
      if (h.kind === 'profile') { if (!profiles[h.passId] || profiles[h.passId].time < h.time) profiles[h.passId] = h; }
      else if (h.replaces) replacedBy[h.replaces] = h.id;
    });
    list.forEach(function (h) { if (h.kind !== 'profile' && !replacedBy[h.id]) posts.push(h); });
    posts.sort(function (a, b) { return (b.first || b.time) - (a.first || a.time); });
    return { posts: posts, profiles: profiles, replacedBy: replacedBy };
  }
  async function snapshot(onProgress) {
    var L = await lists(), ids = Object.keys(L.passes).sort().join(',');
    var allowed = function (h) { return L.passes[h.passId] && !L.blocked[h.id]; };       // a revoked member or blocked post disappears at once
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && c.ids === ids && Date.now() - c.at < CACHE_MS && Array.isArray(c.posts)) return shape(c.posts.filter(allowed));
    } catch (e) {}
    var all = await loadFeed(onProgress), posts = [], byId = {};
    all.forEach(function (h) { byId[h.id] = h; });
    for (var i = 0; i < all.length; i++) {
      if (!(await stillExists(all[i].id).catch(function () { return true; }))) continue;   // burned = unpublished
      var h = Object.assign({}, all[i]); delete h.tx;
      // An edit is a new post that names the one it replaces. Only the same member can replace a post,
      // and the edited post keeps its place in the list (the date of the first version).
      var old = byId[h.replaces], hops = 0;
      if (h.kind === 'profile' || !old || old.passId !== h.passId || old.kind === 'profile' || old.time > h.time) h.replaces = '';
      else { h.edited = true; while (old && old.passId === h.passId && hops++ < 20) { h.first = old.time; old = byId[old.replaces]; } }
      posts.push(h);
    }
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), ids: ids, posts: posts })); } catch (e) {}
    return shape(posts);
  }
  // Published posts (burned and replaced ones left out), remembered in this browser for ten minutes
  // so moving between pages does not ask the explorer again.
  function publishedPosts(onProgress) { return snapshot(onProgress).then(function (x) { return x.posts; }); }
  // run a task only when its box is about to scroll into view
  function whenNear(node, task) {
    if (!('IntersectionObserver' in window)) return task();
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); task(); } }, { rootMargin: '0px' });
    io.observe(node);
  }

  // ---------- safe rendering ----------
  function safeImage(u) { return typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(u) ? u : ''; }
  function renderMarkdown(md) {
    var escaped = String(md).replace(/&/g, '&amp;').replace(/</g, '&lt;');           // raw HTML in posts is shown as text, never run
    var html = window.marked.parse(escaped, { gfm: true, breaks: false });
    var clean = window.DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'del', 'blockquote', 'ul', 'ol', 'li', 'code', 'pre', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
      ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'align'], ALLOWED_URI_REGEXP: /^(https:|mailto:)/i, RETURN_DOM_FRAGMENT: true
    });
    clean.querySelectorAll('a').forEach(function (a) { a.setAttribute('rel', 'nofollow ugc noopener noreferrer'); a.setAttribute('target', '_blank'); });
    clean.querySelectorAll('img').forEach(function (i) { if (!safeImage(i.getAttribute('src'))) i.remove(); else { i.setAttribute('loading', 'lazy'); i.setAttribute('referrerpolicy', 'no-referrer'); } });
    return clean;
  }
  function byline(h) {
    return el('p', { class: 'x-card-date' }, [fmtDate(h.first || h.time), ' · ', el('a', { href: UI + '/en/addresses/' + h.author, target: '_blank', rel: 'noopener noreferrer', title: h.author, text: h.authorName || shortAddr(h.author) }), h.kind === 'announcement' ? ' · ' + T('j_announcement') : '', h.edited ? ' · ' + T('j_edited') : '']);
  }

  // ---------- page: feed ----------
  async function feedPage(root) {
    var status = $('epc-status'), grid = $('epc-feed');
    try {
      var L = await lists();
      if (!Object.keys(L.passes).length) { status.textContent = T('j_no_members'); return; }
      status.textContent = T('j_reading');
      var posts = await publishedPosts(function (a, b) { status.textContent = T('j_reading_n', a, b); });
      var shown = 0, langs = [];
      posts.forEach(function (h) { if (h.lang && langs.indexOf(h.lang) < 0) langs.push(h.lang); });
      if (langs.length > 1) {
        var bar = el('p', { class: 'x-ex-filters' }), pick = function (v) {
          bar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.value === v ? 'true' : 'false'); });
          grid.querySelectorAll('article').forEach(function (a) { a.hidden = !!v && a.getAttribute('data-lang') !== v; });
        };
        [''].concat(langs.sort()).forEach(function (v) { var b = el('button', { type: 'button', value: v, 'aria-pressed': v ? 'false' : 'true', text: v ? v.toUpperCase() : T('j_all_langs') }); b.addEventListener('click', function () { pick(v); }); bar.appendChild(b); });
        grid.parentNode.insertBefore(bar, grid);
      }
      for (var i = 0; i < posts.length; i++) {
        var h = posts[i];
        var href = '/' + LANG + '/articles/read/?id=' + h.id;
        grid.appendChild(el('article', { class: 'x-card', 'data-lang': h.lang }, [
          h.image ? el('a', { class: 'x-card-img', href: href }, [el('img', { src: h.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })]) : null,
          el('div', { class: 'x-card-body' }, [byline(h), el('h2', {}, [el('a', { href: href, text: h.title })]), el('p', { class: 'x-card-text', text: h.summary })])
        ]));
        shown++;
      }
      status.textContent = shown ? '' : T('j_none');
    } catch (e) { status.textContent = e.message || String(e); }
  }

  // ---------- home page: the three newest posts ----------
  async function latestBox(root) {
    var status = $('epc-status'), grid = $('epc-latest'), note = status.textContent;
    try {
      var L = await lists(); if (!Object.keys(L.passes).length) return;
      var posts = await publishedPosts(function () {}), shown = 0;
      for (var i = 0; i < posts.length && shown < 3; i++) {
        var h = posts[i];
        var who = h.authorName || shortAddr(h.author);
        grid.appendChild(el('a', { href: '/' + LANG + '/articles/read/?id=' + h.id }, [el('small', { text: who }), el('b', { text: h.title }), el('span', { text: h.summary })]));
        shown++;
      }
      status.textContent = shown ? note : T('j_none');
    } catch (e) { status.textContent = note; }
  }

  // ---------- page: read ----------
  async function readPage(root) {
    var status = $('epc-status'), box = $('epc-post');
    try {
      var id = new URLSearchParams(location.search).get('id');
      status.textContent = T('j_reading_one');
      var h = await loadPost(id);
      if (!h) { status.textContent = T('j_missing'); return; }
      var body = renderMarkdown(await textOf(h));
      document.title = h.title + ' | Ergo Platform';
      box.appendChild(el('h1', { class: 'font-vinila-extended x-post-title', text: h.title }));
      box.appendChild(byline(h));
      if (h.image) box.appendChild(el('p', {}, [el('img', { class: 'x-post-hero', src: h.image, alt: '', referrerpolicy: 'no-referrer' })]));
      var prose = el('div', { class: 'mdPage x-prose' }); prose.appendChild(body); box.appendChild(prose);
      box.appendChild(el('p', { class: 'x-epc-note' }, [T('j_written') + ' ', el('a', { href: UI + '/en/transactions/' + h.txId, target: '_blank', rel: 'noopener noreferrer', text: T('j_view_tx') }), ' · ', el('a', { href: UI + '/en/token/' + h.id, target: '_blank', rel: 'noopener noreferrer', text: T('j_view_token') }), ' · ', el('a', { href: '/' + LANG + '/articles/submit/?edit=' + h.id, text: T('j_edit_this') })]));
      box.appendChild(tipBox(h));
      status.textContent = '';
      // the rest needs the list of all posts, so it is added after the text is on screen
      snapshot(function () {}).then(function (S) {
        var newer = S.replacedBy[h.id], cur = S.posts.filter(function (p) { return p.id === h.id; })[0], pro = S.profiles[h.passId];
        if (newer) box.insertBefore(el('p', { class: 'x-epc-newer' }, [T('j_newer') + ' ', el('a', { href: '/' + LANG + '/articles/read/?id=' + newer, text: T('j_newer_link') })]), box.firstChild);
        if (cur && cur.edited) { var old = box.querySelector('.x-card-date'); if (old) old.parentNode.replaceChild(byline(Object.assign({}, h, { edited: true, first: cur.first })), old); }
        if (pro) box.insertBefore(profileBox(pro, true), box.querySelector('.x-tip'));
      }).catch(function () {});
    } catch (e) { status.textContent = e.message || String(e); }
  }
  function copyButton(label, value) {
    var b = el('button', { type: 'button', class: 'x-btn x-btn-ghost', text: label });
    b.addEventListener('click', function () { navigator.clipboard.writeText(value).then(function () { b.textContent = T('j_copied'); setTimeout(function () { b.textContent = label; }, 1500); }).catch(function () {}); });
    return b;
  }
  // Pure function: wallet boxes in, unsigned payment out. Exposed for tests as window.EPC.buildTipTx.
  // With o.postId the payment carries the post id in R4, which is how tips are counted per post.
  function buildTipTx(F, o) {
    var out = new F.OutputBuilder(String(Math.round(o.erg * 1e9)), o.to);
    if (isId(o.postId)) out.setAdditionalRegisters({ R4: F.SColl(F.SByte, unhex(o.postId)).toHex() });
    return new F.TransactionBuilder(o.height).from(o.boxes).to(out).sendChangeTo(o.address).payMinFee().build().toEIP12Object();
  }
  // Adds up the payments to the author that carry this post's id. Works for ordinary wallet addresses.
  async function tipTotal(h) {
    if (!/^0008cd[0-9a-f]{66}$/.test(h.tree || '')) return null;
    var hash = await sha256hex(unhex(h.tree.slice(2))), sum = 0, n = 0;
    for (var offset = 0; offset < 500; offset += 100) {
      var r = await fetch(API + '/api/v1/boxes/search?limit=100&offset=' + offset, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ ergoTreeTemplateHash: hash, registers: { R4: h.id } }) });
      if (!r.ok) return null;
      var page = await r.json(), items = page.items || [];
      items.forEach(function (b) { if (b.address === h.author && b.mainChain !== false) { sum += +b.value; n++; } });
      if (offset + 100 >= (page.total || 0)) break;
    }
    return { erg: sum / 1e9, count: n };
  }
  // A member's own words about themselves, from their newest profile post.
  function profileBox(p, withName) {
    var links = el('p', { class: 'x-pro-links' }, [
      p.xh ? el('a', { href: 'https://x.com/' + p.xh, target: '_blank', rel: 'nofollow ugc noopener noreferrer', text: 'X @' + p.xh }) : null,
      p.tg ? el('a', { href: 'https://t.me/' + p.tg, target: '_blank', rel: 'nofollow ugc noopener noreferrer', text: 'Telegram @' + p.tg }) : null
    ]);
    return el('div', { class: 'x-pro' }, [
      p.image ? el('img', { src: p.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
      el('div', {}, [withName ? el('b', { text: p.title + (p.authorName && p.authorName !== p.title ? ' (' + p.authorName + ')' : '') }) : (p.title !== p.authorName ? el('b', { text: p.title }) : null), p.summary ? el('p', { text: p.summary }) : null, links.children.length ? links : null])
    ]);
  }
  // Tips go from the reader's wallet to the author's address. This site never holds anything.
  function tipBox(h) {
    var status = el('p', { class: 'x-epc-status', role: 'status' }), row = el('p', { class: 'x-tip-row' });
    [0.5, 1, 5].forEach(function (erg) {
      var b = el('button', { type: 'button', class: 'x-btn', text: T('j_tip_send', erg) });
      b.addEventListener('click', async function () {
        try {
          status.textContent = '';
          if (!window.Fleet) await new Promise(function (ok, no) { var sc = el('script', { src: document.body.getAttribute('data-fleet') || '/js/vendor/fleet.js' }); sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
          var wallet = await connectWallet();
          status.textContent = T('j_sign');
          var tx = await fresh(await wallet.get_utxos(), async function (boxes) { return buildTipTx(window.Fleet, { boxes: boxes, address: await wallet.get_change_address(), height: await wallet.get_current_height(), to: h.author, erg: erg, postId: h.id }); });
          var id = await wallet.submit_tx(await wallet.sign_tx(tx));
          status.textContent = ''; status.appendChild(document.createTextNode(T('j_tip_sent') + ' ')); status.appendChild(el('a', { href: UI + '/en/transactions/' + id, target: '_blank', rel: 'noopener noreferrer', text: T('j_tx') }));
        } catch (e) { status.textContent = friendly(e); }
      });
      row.appendChild(b);
    });
    row.appendChild(el('a', { class: 'x-btn x-btn-ghost', href: UI + '/payment-request?address=' + encodeURIComponent(h.author) + '&amount=1&description=' + encodeURIComponent(h.title.slice(0, 60)), target: '_blank', rel: 'noopener noreferrer', text: T('j_tip_mobile') }));
    row.appendChild(copyButton(T('j_tip_copy'), h.author));
    var total = el('p', { class: 'x-tip-total', hidden: '' });
    tipTotal(h).then(function (t) { if (t && t.count) { total.textContent = t.count === 1 ? T('j_tip_total_one', +t.erg.toFixed(2)) : T('j_tip_total', +t.erg.toFixed(2), t.count); total.hidden = false; } }).catch(function () {});
    return el('div', { class: 'x-tip' }, [
      el('h2', { text: T('j_tip_title') }), total, el('p', { text: T('j_tip_text') }), row, status,
      el('p', { class: 'x-tip-share' }, [copyButton(T('j_share'), location.origin + '/p/' + h.id + '/')])
    ]);
  }

  // ---------- page: contributors (cards are written by the build; this adds each member's posts) ----------
  async function membersPage(root) {
    try {
      var S = await snapshot(function () {}), posts = S.posts, by = {};
      posts.forEach(function (h) { (by[h.passId] = by[h.passId] || []).push(h); });
      root.querySelectorAll('[data-member]').forEach(function (card) {
        var list = by[card.getAttribute('data-member')] || [], count = card.querySelector('[data-count]'), ul = card.querySelector('ul'), pro = S.profiles[card.getAttribute('data-member')];
        if (pro) card.insertBefore(profileBox(pro, false), ul);
        count.textContent = !list.length ? T('j_no_posts_yet') : list.length === 1 ? T('j_one_post') : T('j_posts_n', list.length);
        list.slice(0, 4).forEach(function (h) { ul.appendChild(el('li', {}, [el('a', { href: '/' + LANG + '/articles/read/?id=' + h.id, text: h.title })])); });
      });
    } catch (e) {}
  }

  // ---------- building a post ----------
  // Returns everything needed for the transaction, plus sizes for the form.
  async function packPost(f) {
    var raw = enc.encode(f.body), packed = raw, encName = 'plain';
    if (typeof CompressionStream !== 'undefined') { var z = await deflate(raw); if (z.length < raw.length) { packed = z; encName = 'deflate'; } }
    var name = enc.encode((PREFIX + f.title).slice(0, 120)), summary = enc.encode(f.summary);
    var meta = { epc: VERSION, kind: f.kind, title: f.title, lang: f.lang, enc: encName, size: raw.length, parts: 1, sha256: await sha256hex(packed) };
    if (f.image) meta.image = f.image;
    if (f.kind === 'profile') { if (handle(f.xh)) meta.xh = f.xh; if (handle(f.tg)) meta.tg = f.tg; }
    if (f.kind !== 'profile' && isId(f.replaces)) meta.replaces = f.replaces;   // this post is an edit of that one
    if (f.forX && f.kind !== 'profile') meta.x = 1;                                    // author suggests this post for the Ergo X account; a bot can pick these up later
    var metaLen = function () { return enc.encode(JSON.stringify(meta)).length; };
    var room = Math.max(0, FIRST_BOX_BUDGET - name.length - summary.length - metaLen() - 8);
    var parts = [packed.subarray(0, room)];
    for (var o = room; o < packed.length; o += PART_BYTES) parts.push(packed.subarray(o, o + PART_BYTES));
    meta.parts = parts.length;
    return { name: name, summary: summary, meta: enc.encode(JSON.stringify(meta)), parts: parts, rawBytes: raw.length, packedBytes: packed.length, tooBig: packed.length > MAX_TEXT_BYTES || name.length + summary.length + metaLen() > FIRST_BOX_BUDGET };
  }
  // Pure function: wallet boxes in, unsigned transaction out. Exposed for tests as window.EPC.buildMintTx.
  function buildMintTx(F, o) {
    var coll = function (bytes) { return F.SColl(F.SByte, bytes).toHex(); };
    var passBox = o.boxes.find(function (b) { return (b.assets || []).some(function (a) { return a.tokenId === o.passId; }); });
    if (!passBox) throw new Error(T('j_no_pass'));
    var post = new F.OutputBuilder(DATA_BOX_VALUE, o.address).mintToken({ amount: '1', name: dec.decode(o.pack.name), decimals: 0 })
      .setAdditionalRegisters({ R4: coll(o.pack.name), R5: coll(o.pack.summary), R6: coll(enc.encode('0')), R7: coll(o.pack.meta), R8: coll(o.pack.parts[0]) });
    var outputs = [post, new F.OutputBuilder(F.SAFE_MIN_BOX_VALUE, o.address).addTokens({ tokenId: o.passId, amount: '1' })];
    for (var i = 1; i < o.pack.parts.length; i++) outputs.push(new F.OutputBuilder(DATA_BOX_VALUE, o.address).setAdditionalRegisters({ R4: coll(o.pack.parts[i]) }));
    // The pass box goes first so it is certainly spent; the new token id is the id of the first input.
    var rest = o.boxes.filter(function (b) { return b !== passBox; });
    return new F.TransactionBuilder(o.height).from([passBox].concat(rest)).configureSelector(function (s) { return s.ensureInclusion(passBox.boxId); })
      .to(outputs).sendChangeTo(o.address).payMinFee().build().toEIP12Object();
  }
  // Wallets sometimes offer a box that was already spent (their own view of the chain lags). Before asking for a
  // signature, every input of the transaction is checked with the explorer; spent boxes are dropped and the
  // transaction is built again from what is left.
  async function fresh(boxes, make) {
    for (var round = 0; round < 4; round++) {
      var tx; try { tx = await make(boxes); } catch (e) { if (round) throw new Error(T('j_stale')); throw e; }
      var seen = await Promise.all(tx.inputs.map(function (i) { return api('/api/v1/boxes/' + i.boxId).catch(function () { return null; }); }));
      var spent = {}; seen.forEach(function (b, k) { if (b && b.spentTransactionId) spent[tx.inputs[k].boxId] = true; });
      if (!Object.keys(spent).length) return tx;
      boxes = boxes.filter(function (b) { return !spent[b.boxId]; });
    }
    throw new Error(T('j_stale'));
  }
  // The node refuses a transaction that spends a box the wallet's previous, still unconfirmed transaction already used.
  function friendly(e) { var m = e.info || e.message || String(e); return /should be in UTXO|Missing inputs|double.?spend/i.test(m) ? T('j_stale') : m; }
  function buildBurnTx(F, o) {
    var box = o.boxes.find(function (b) { return (b.assets || []).some(function (a) { return a.tokenId === o.tokenId; }); });
    if (!box) throw new Error(T('j_not_held'));
    return new F.TransactionBuilder(o.height).from([box].concat(o.boxes.filter(function (b) { return b !== box; }))).configureSelector(function (s) { return s.ensureInclusion(box.boxId); })
      .burnTokens({ tokenId: o.tokenId, amount: '1' }).sendChangeTo(o.address).payMinFee().build().toEIP12Object();
  }

  // ---------- page: submit ----------
  async function connectWallet() {
    if (!window.ergoConnector || !window.ergoConnector.nautilus) throw new Error(T('j_no_nautilus'));
    if (!(await window.ergoConnector.nautilus.connect())) throw new Error(T('j_declined'));
    var ergo = window.ergo || (await window.ergoConnector.nautilus.getContext());
    return ergo;
  }
  function submitPage(root) {
    var form = $('epc-form'), status = $('epc-status'), preview = $('epc-preview'), size = $('epc-size'), publish = $('epc-publish'), connectBtn = $('epc-connect'), walletInfo = $('epc-wallet'), mine = $('epc-mine');
    var wallet = null, passId = null, timer = null, editing = '', proBox = $('epc-profile'), editNote = $('epc-editing'), xCount = $('epc-xcount');
    // arriving from "Edit this post" on a post page: the wallet proves who you are, so connect first
    var wantEdit = new URLSearchParams(location.search).get('edit') || ''; if (!isId(wantEdit)) wantEdit = '';
    // while the post to edit is being fetched the form stays hidden behind a spinner, so nobody types into empty boxes
    var wait = el('p', { class: 'x-epc-wait', hidden: '' }, [el('span', { class: 'x-spin' }), T('j_reading_one')]); form.parentNode.insertBefore(wait, form);
    if (wantEdit) { form.hidden = true; walletInfo.textContent = T('j_edit_connect'); }
    var clean = function (v) { return String(v || '').trim().replace(/^@/, ''); };
    function fields() { var d = new FormData(form), k = d.get('kind'); return { xh: clean(d.get('xh')), tg: clean(d.get('tg')), replaces: editing, kind: k === 'announcement' || k === 'profile' ? k : 'article', title: String(d.get('title') || '').trim(), summary: String(d.get('summary') || '').trim(), lang: String(d.get('lang') || LANG), image: String(d.get('image') || '').trim(), body: String(d.get('body') || ''), forX: d.get('forx') === 'on' }; }
    function problems(f, pack) {
      if (!f.title) return T('j_need_title');
      if (!f.body.trim() && f.kind !== 'profile') return T('j_need_body');
      if (f.kind === 'profile' && ((f.xh && !handle(f.xh)) || (f.tg && !handle(f.tg)))) return T('j_bad_handle');
      if (f.image && !safeImage(f.image)) return T('j_bad_image');
      if (pack.tooBig) return T('j_too_long');
      return '';
    }
    async function refresh() {
      var f = fields(), pack = await packPost(f), bad = problems(f, pack);
      preview.textContent = ''; preview.appendChild(renderMarkdown(f.body));
      var isPro = f.kind === 'profile';
      proBox.hidden = !isPro; form.querySelectorAll('[data-not-profile]').forEach(function (n) { n.hidden = isPro; });
      // a post suggested for X is tweeted as its summary plus a link (a link counts as 23 characters, plus a line break)
      var room = 280 - 25 - f.summary.length;
      xCount.hidden = !f.forX || isPro; xCount.textContent = !f.summary ? T('j_x_need') : room < 0 ? T('j_x_over', -room) : T('j_x_left', room);
      xCount.classList.toggle('x-warn', !f.summary || room < 0);
      size.textContent = T('j_size', pack.rawBytes.toLocaleString(), pack.packedBytes.toLocaleString(), pack.parts.length, MAX_TEXT_BYTES.toLocaleString(), ((pack.parts.length * 2 + 1) / 1000).toFixed(3));
      publish.disabled = !!bad || !wallet || !passId;
      status.textContent = bad && (f.title || f.body) ? bad : (!wallet ? T(wantEdit ? 'j_edit_connect' : 'j_connect_first') : (!passId ? T('j_cannot_publish') : ''));
      return { f: f, pack: pack, bad: bad };
    }
    form.addEventListener('change', function () { clearTimeout(timer); timer = setTimeout(refresh, 50); });
    form.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    connectBtn.addEventListener('click', async function () {
      try {
        status.textContent = 'Connecting…'; wallet = await connectWallet();
        var L = await lists(), boxes = await wallet.get_utxos(), address = await wallet.get_change_address();
        passId = null; var held = [];
        boxes.forEach(function (b) { (b.assets || []).forEach(function (a) { if (L.passes[a.tokenId]) passId = passId || a.tokenId; held.push(a.tokenId); }); });
        walletInfo.textContent = T('j_connected', shortAddr(address)) + (passId ? ' · ' + T('j_member') + (L.passes[passId].name ? ' “' + L.passes[passId].name + '”' : '') : '');
        connectBtn.hidden = true; if (wantEdit) wait.hidden = false; await refresh(); showMine(held, L);
      } catch (e) { (form.hidden ? walletInfo : status).textContent = e.info || e.message || String(e); }
    });
    // posts held by this wallet, with an unpublish (burn) button
    async function showMine(held, L) {
      mine.textContent = ''; var found = false;
      var lookup = async function (id) {
        var box = await api('/api/v1/boxes/' + id).catch(function () { return null; }); if (!box || !box.spentTransactionId) return null;
        var h = headerFromTx(await api('/api/v1/transactions/' + box.spentTransactionId).catch(function () { return null; }), L);
        return h && h.id === id ? h : null;
      };
      // the post being edited is looked up first; the rest of the wallet's tokens follow, six at a time
      held = held.slice(0, 300); if (wantEdit && held.indexOf(wantEdit) >= 0) held = [wantEdit].concat(held.filter(function (x) { return x !== wantEdit; }));
      var busy = el('p', { class: 'x-epc-wait' }, [el('span', { class: 'x-spin' }), T('j_reading')]); mine.parentNode.parentNode.insertBefore(busy, mine.parentNode); busy.hidden = form.hidden;
      for (var i = 0; i < held.length; i += (i ? 6 : 1)) {
       var got = await Promise.all(held.slice(i, i + (i ? 6 : 1)).map(lookup));
       for (var g = 0; g < got.length; g++) { var h = got[g]; if (!h) continue;
        await (async function (h) {
          var btn = el('button', { type: 'button', class: 'x-btn x-btn-ghost', text: T('j_unpublish') });
          btn.addEventListener('click', async function () {
            if (!confirm(T('j_confirm_unpublish', h.title))) return;
            try { var tx = await fresh(await wallet.get_utxos(), async function (boxes) { return buildBurnTx(window.Fleet, { boxes: boxes, address: await wallet.get_change_address(), height: await wallet.get_current_height(), tokenId: h.id }); }); var id = await wallet.submit_tx(await wallet.sign_tx(tx)); forgetPosts(); btn.disabled = true; btn.textContent = T('j_unpublishing'); status.textContent = T('j_unpublish_sent', id); } catch (e) { status.textContent = friendly(e); }
          });
          var edit = el('button', { type: 'button', class: 'x-btn x-btn-ghost', text: T('j_edit') });
          var startEdit = async function () {
            try {
              var body = await textOf(h), set = function (n, v) { form.elements[n].value = v; };
              set('kind', h.kind); set('title', h.title); set('summary', h.summary); set('image', h.image); set('body', body); set('xh', h.xh); set('tg', h.tg);
              if (h.lang && form.querySelector('select[name=lang] option[value="' + h.lang + '"]')) set('lang', h.lang);
              form.elements.forx.checked = h.forX;
              editing = h.kind === 'profile' ? '' : h.id;                      // a newer profile simply takes over
              editNote.textContent = ''; editNote.hidden = !editing;
              if (editing) { var stop = el('button', { type: 'button', class: 'x-btn x-btn-ghost', text: T('j_edit_cancel') }); stop.addEventListener('click', function () { editing = ''; editNote.hidden = true; refresh(); }); editNote.appendChild(el('span', { text: T('j_editing', h.title) + ' ' })); editNote.appendChild(stop); }
              form.hidden = false; wait.hidden = true; busy.hidden = false;
              await refresh(); form.scrollIntoView({ behavior: 'smooth' });
            } catch (e) { form.hidden = false; wait.hidden = true; status.textContent = e.message || String(e); }
          };
          edit.addEventListener('click', startEdit);
          mine.appendChild(el('li', {}, [h.kind === 'profile' ? el('span', { text: T('j_profile') + ': ' }) : null, h.kind === 'profile' ? el('span', { text: h.title }) : el('a', { href: '/' + LANG + '/articles/read/?id=' + h.id, text: h.title }), ' ', edit, ' ', btn]));
          $('epc-mine-wrap').hidden = false;
          if (h.id === wantEdit) { wantEdit = ''; found = true; await startEdit(); }
        })(h);
       }
      }
      busy.remove(); form.hidden = false; wait.hidden = true;
      $('epc-mine-wrap').hidden = !mine.children.length;
      if (wantEdit && !found) { wantEdit = ''; status.textContent = T('j_edit_not_yours'); }
    }
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var r = await refresh(); if (r.bad || !wallet || !passId) return;
        publish.disabled = true; status.textContent = T('j_building');
        var tx = await fresh(await wallet.get_utxos(), async function (boxes) { return buildMintTx(window.Fleet, { boxes: boxes, address: await wallet.get_change_address(), height: await wallet.get_current_height(), passId: passId, pack: r.pack }); });
        var tokenId = tx.inputs[0].boxId;
        status.textContent = T('j_sign');
        var txId = await wallet.submit_tx(await wallet.sign_tx(tx)); forgetPosts();
        status.textContent = '';
        $('epc-done').hidden = false;
        $('epc-done').appendChild(el('p', {}, [T('j_published') + ' ', r.f.kind === 'profile' ? el('a', { href: '/' + LANG + '/contributors/', text: T('j_profile') }) : el('a', { href: '/' + LANG + '/articles/read/?id=' + tokenId, text: T('j_your_post') }), ' · ', el('a', { href: UI + '/en/transactions/' + txId, target: '_blank', rel: 'noopener noreferrer', text: T('j_tx') })]));
        form.hidden = true;
      } catch (e2) { publish.disabled = false; status.textContent = friendly(e2); }
    });
    refresh();
  }

  // ---------- page: X queue (posts whose authors ticked "suggest for the Ergo X account") ----------
  // Each draft is the author's summary plus a link to the post. Nothing is sent from here: the button
  // opens X with the text filled in, and whoever runs the account presses Post there.
  async function xQueuePage(root) {
    var status = $('epc-status'), listBox = $('epc-xqueue'), KEY = 'epc-x-done';
    var done = {}; try { done = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
    try {
      status.textContent = T('j_reading');
      var posts = (await publishedPosts(function (a, b) { status.textContent = T('j_reading_n', a, b); })).filter(function (h) { return h.forX; });
      status.textContent = posts.length ? '' : T('j_xq_none');
      posts.forEach(function (h) {
        var link = location.origin + '/p/' + h.id + '/';
        var text = el('textarea', { rows: '5' }), count = el('span', { class: 'x-hint' }), go = el('a', { class: 'x-btn', target: '_blank', rel: 'noopener noreferrer', text: T('j_xq_post') });
        var mark = el('button', { type: 'button', class: 'x-btn x-btn-ghost' }), card = el('div', { class: 'x-card x-xq' });
        text.value = (h.summary || h.title) + '\n' + link;
        var paint = function () {
          var n = text.value.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;      // X counts every link as 23 characters
          count.textContent = n + ' / 280'; count.classList.toggle('x-warn', n > 280);
          go.href = 'https://x.com/intent/post?text=' + encodeURIComponent(text.value);
          mark.textContent = done[h.id] ? T('j_xq_undo') : T('j_xq_done'); card.classList.toggle('is-done', !!done[h.id]);
        };
        text.addEventListener('input', paint);
        mark.addEventListener('click', function () { if (done[h.id]) delete done[h.id]; else done[h.id] = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) {} paint(); });
        go.addEventListener('click', function () { done[h.id] = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) {} setTimeout(paint, 300); });
        [byline(h), el('h2', {}, [el('a', { href: '/' + LANG + '/articles/read/?id=' + h.id, text: h.title })]), text, el('p', { class: 'x-tip-row' }, [go, mark, count])].forEach(function (n) { card.appendChild(n); });
        paint(); listBox.appendChild(card);
      });
    } catch (e) { status.textContent = e.message || String(e); }
  }

  window.EPC = { fresh: fresh, posts: publishedPosts, snapshot: snapshot, tipTotal: tipTotal, buildTipTx: buildTipTx, buildMintTx: buildMintTx, buildBurnTx: buildBurnTx, packPost: packPost, headerFromTx: headerFromTx, textOf: textOf, renderMarkdown: renderMarkdown, regBytes: regBytes };
  var app = document.querySelector('[data-epc]');
  if (app) ({ xqueue: xQueuePage, feed: feedPage, read: readPage, submit: submitPage, members: function (root) { whenNear(root, function () { membersPage(root); }); }, latest: function (root) { whenNear(root, function () { latestBox(root); }); } })[app.getAttribute('data-epc')](app);
})();
