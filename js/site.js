// Small behaviours for the static site. No framework, no third-party code.
(function () {
  var doc = document, root = doc.documentElement;
  function on(sel, ev, fn) { doc.querySelectorAll(sel).forEach(function (el) { el.addEventListener(ev, function (e) { fn(e, el); }); }); }

  // light / dark
  on('[data-theme-toggle]', 'click', function () {
    var dark = !root.classList.contains('dark');
    root.classList.toggle('dark', dark); root.style.colorScheme = dark ? 'dark' : 'light';
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
  });

  // dropdowns (language, main navigation)
  on('[data-dropdown] > button', 'click', function (e, btn) {
    var list = btn.parentNode.querySelector('ul'); var open = list.hidden;
    doc.querySelectorAll('[data-dropdown] > ul').forEach(function (l) { l.hidden = true; l.parentNode.querySelector('button').setAttribute('aria-expanded', 'false'); });
    list.hidden = !open; btn.setAttribute('aria-expanded', String(open)); e.stopPropagation();
  });
  doc.addEventListener('click', function () { doc.querySelectorAll('[data-dropdown] > ul').forEach(function (l) { l.hidden = true; }); });

  // mobile / full menu
  on('[data-menu-toggle]', 'click', function (e, btn) {
    var menu = doc.querySelector('[data-menu]'); if (!menu) return;
    menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var m = doc.querySelector('[data-menu]'); if (m) m.hidden = true; } });

  // mark the current section in the main navigation
  var here = location.pathname.split('/')[2] || '';
  var doorOf = { articles: 'community', 'ergo-wallet-app': 'get-erg', ecosystem: 'get-erg', manifesto: 'about', blog: 'about', news: 'about', tags: 'about' };
  doc.querySelectorAll('.x-nav-item').forEach(function (it) { if (here && it.getAttribute('data-section') === (doorOf[here] || here)) { if (!doc.querySelector('.x-nav-item.is-here')) it.classList.add('is-here'); } });

  // search: the build writes /<lang>/search.json; nothing is sent anywhere
  (function () {
    var panel = doc.querySelector('[data-search]'); if (!panel) return;
    var input = panel.querySelector('input'), list = panel.querySelector('ul[data-none]'), data = null, lang = doc.body.getAttribute('data-lang') || 'en';
    function open() { panel.hidden = false; input.value = ''; list.textContent = ''; if (chain) chain.hidden = true; input.focus(); if (!data) fetch('/' + lang + '/search.json').then(function (r) { return r.json(); }).then(function (d) { data = d; run(); }).catch(function () { data = []; }); }
    function close() { panel.hidden = true; }
    function run() {
      var q = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean); list.textContent = '';
      if (!q.length || !data) return;
      var hits = [];
      data.forEach(function (p) {
        var t = (p.t || '').toLowerCase(), x = (p.x || '').toLowerCase(), score = 0;
        for (var i = 0; i < q.length; i++) { if (t.indexOf(q[i]) >= 0) score += 5; else if (x.indexOf(q[i]) >= 0) score += 1; else return; }
        if (!/\/(blog|news|tags)\//.test(p.u)) score += 3;
        hits.push([score, p]);
      });
      hits.sort(function (a, b) { return b[0] - a[0]; });
      if (!hits.length) { var n = doc.createElement('li'); n.className = 'x-none'; n.textContent = list.getAttribute('data-none'); list.appendChild(n); return; }
      hits.slice(0, 12).forEach(function (h) {
        var li = doc.createElement('li'), a = doc.createElement('a'), b = doc.createElement('b'), s = doc.createElement('span');
        a.href = h[1].u; b.textContent = h[1].t || h[1].u; s.textContent = (h[1].x || '').slice(0, 140); a.appendChild(b); a.appendChild(s); li.appendChild(a); list.appendChild(li);
      });
    }
    // community posts live on the blockchain: read them once someone actually types, and show them when they arrive
    var chain = panel.querySelector('[data-search-chain]'), posts = null, asked = false;
    function row(href, title, text) {
      var li = doc.createElement('li'), a = doc.createElement('a'), b = doc.createElement('b'), s = doc.createElement('span');
      a.href = href; b.textContent = title; s.textContent = text; a.appendChild(b); a.appendChild(s); li.appendChild(a); return li;
    }
    function askChain() {
      if (asked || !chain) return; asked = true;
      var go = function () { window.EPC.posts(function () {}).then(function (p) { posts = p; runChain(); }).catch(function () { posts = []; runChain(); }); };
      if (window.EPC && window.EPC.posts) return go();
      var sc = doc.createElement('script'); sc.src = chain.getAttribute('data-src'); sc.onload = go; sc.onerror = function () { posts = []; runChain(); }; doc.head.appendChild(sc);
    }
    function runChain() {
      if (!chain) return;
      var q = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean), ul = chain.querySelector('ul'), wait = chain.querySelector('[data-wait]');
      ul.textContent = '';
      if (q.join('').length < 2) { chain.hidden = true; return; }
      askChain();
      if (!posts) { chain.hidden = false; wait.hidden = false; return; }
      wait.hidden = true;
      var hits = posts.filter(function (h) { var hay = (h.title + ' ' + h.summary + ' ' + h.authorName).toLowerCase(); return q.every(function (w) { return hay.indexOf(w) >= 0; }); });
      chain.hidden = !hits.length;
      hits.slice(0, 6).forEach(function (h) { ul.appendChild(row(chain.getAttribute('data-read') + h.id, h.title, (h.authorName ? h.authorName + ' · ' : '') + (h.summary || '').slice(0, 120))); });
    }
    on('[data-search-open]', 'click', open); on('[data-search-close]', 'click', close);
    panel.addEventListener('click', function (e) { if (e.target === panel) close(); });
    input.addEventListener('input', function () { run(); runChain(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); if (e.key === '/' && panel.hidden && !/input|textarea/i.test((e.target.tagName || ''))) { e.preventDefault(); open(); } });
  })();

  // carousels (markup comes from the original design: .swiper > .swiper-wrapper > .swiper-slide)
  doc.querySelectorAll('.swiper').forEach(function (sw) {
    var wrap = sw.querySelector('.swiper-wrapper'); if (!wrap) return;
    var slides = wrap.children, i = 0, scope = sw.parentNode;
    function go(n) {
      i = (n + slides.length) % slides.length;
      wrap.style.transform = 'translateX(' + (-100 * i) + '%)';
      for (var k = 0; k < slides.length; k++) slides[k].classList.toggle('swiper-slide-active', k === i);
    }
    scope.querySelectorAll('[class*="swiper-prev"], [class*="swiper-button-prev"]').forEach(function (b) { b.classList.remove('swiper-button-disabled'); b.style.cursor = 'pointer'; b.addEventListener('click', function () { go(i - 1); }); });
    scope.querySelectorAll('[class*="swiper-next"], [class*="swiper-button-next"]').forEach(function (b) { b.classList.remove('swiper-button-disabled'); b.style.cursor = 'pointer'; b.addEventListener('click', function () { go(i + 1); }); });
    var x0 = null;
    sw.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    sw.addEventListener('touchend', function (e) { if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1)); x0 = null; });
    go(0);
  });

  // home hero: play the motion video that matches the theme, only in the visible (mobile or desktop) slot
  (function () {
    var vids = doc.querySelectorAll('[data-hero-video]'); if (!vids.length) return;
    var calm = (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || (navigator.connection && navigator.connection.saveData);
    if (calm) return;
    function sync() {
      var dark = doc.documentElement.classList.contains('dark');
      vids.forEach(function (v) {
        if (!v.parentElement.offsetParent && !v.parentElement.offsetHeight) return;
        var src = v.getAttribute(dark ? 'data-dark' : 'data-light');
        if (v.getAttribute('src') === src) return;
        v.classList.remove('is-playing'); v.parentElement.classList.remove('has-video'); v.setAttribute('src', src); v.load();
        var p = v.play(); if (p && p.catch) p.catch(function () {});
      });
    }
    vids.forEach(function (v) { v.addEventListener('playing', function () { v.classList.add('is-playing'); v.parentElement.classList.add('has-video'); }); });
    sync();
    new MutationObserver(sync).observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', sync);
  })();

  // exchanges: filter the cards by tag
  on('[data-ex-filter]', 'click', function (e, btn) {
    var box = btn.closest('.x-ex'), tag = btn.getAttribute('data-ex-filter');
    box.querySelectorAll('[data-ex-filter]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
    box.querySelectorAll('[data-ex-tags]').forEach(function (c) { c.hidden = !!tag && c.getAttribute('data-ex-tags').split('|').indexOf(tag) < 0; });
  });

  // "show more" on long lists
  doc.querySelectorAll('[data-paged]').forEach(function (grid) {
    var step = +grid.getAttribute('data-paged') || 12, shown = step, items = grid.children;
    var btn = grid.parentNode.querySelector('[data-more]');
    function apply() { for (var k = 0; k < items.length; k++) items[k].hidden = k >= shown; if (btn) btn.hidden = shown >= items.length; }
    if (btn) btn.addEventListener('click', function () { shown += step; apply(); });
    apply();
  });

  // contact form: no server here, so hand the message to the visitor's mail program
  doc.querySelectorAll('form').forEach(function (form) {
    if (form.hasAttribute('data-app')) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = [].map.call(form.querySelectorAll('input, textarea'), function (f) { return f.value.trim(); }).filter(Boolean);
      location.href = 'mailto:admin@qxthedeveloper.com?subject=' + encodeURIComponent('Website contact: ' + (v[0] || '')) + '&body=' + encodeURIComponent(v.join('\n\n'));
    });
  });
  // a shared post link (/p/<id>/) that has no static page yet: send the visitor to the post itself
  (function () { var m = /^\/p\/([0-9a-f]{64})\/?$/.exec(location.pathname); if (m && !doc.querySelector('meta[http-equiv="refresh"]')) location.replace('/' + (doc.body.getAttribute('data-lang') || 'en') + '/articles/read/?id=' + m[1]); })();

  // network page: numbers and the latest blocks from the public explorer, refreshed every minute while the tab is visible
  (function () {
    var root = doc.querySelector('[data-network]'); if (!root) return;
    var api = doc.body.getAttribute('data-explorer-api'), ui = doc.body.getAttribute('data-explorer-ui'), lang = doc.body.getAttribute('data-lang') || 'en';
    var set = function (k, v) { var e = root.querySelector('[data-nw="' + k + '"]'); if (e) e.textContent = v; };
    var n = function (v, d) { return v.toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
    var cell = function (text, href) { var td = doc.createElement('td'); if (href) { var a = doc.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = text; td.appendChild(a); } else td.textContent = text; return td; };
    function load() {
      if (doc.hidden) return;
      fetch(api + '/info').then(function (r) { return r.json(); }).then(function (i) { set('hash', n(i.hashRate / 1e12, 2) + ' TH/s'); set('tx', n(i.transactionAverage)); set('supply', n(Math.round(i.supply / 1e9)) + ' ERG'); }).catch(function () {});
      fetch(api + '/api/v1/blocks?limit=20').then(function (r) { return r.json(); }).then(function (b) {
        var items = b.items || []; if (!items.length) return;
        set('height', n(items[0].height)); set('diff', n(items[0].difficulty / 1e12, 2) + ' T'); set('reward', n(items[0].minerReward / 1e9, 2) + ' ERG');
        if (items.length > 1) set('blocktime', n((items[0].timestamp - items[items.length - 1].timestamp) / (items.length - 1) / 1000) + ' s');
        var body = root.querySelector('[data-nw="blocks"]'); body.textContent = '';
        items.slice(0, 12).forEach(function (x) {
          var tr = doc.createElement('tr');
          tr.appendChild(cell(n(x.height), ui + '/en/blocks/' + x.id)); tr.appendChild(cell(new Date(x.timestamp).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : lang)));
          tr.appendChild(cell(n(x.transactionsCount))); tr.appendChild(cell(n(x.size / 1000, 1) + ' kB')); tr.appendChild(cell(x.miner && x.miner.name || '', x.miner && ui + '/en/addresses/' + x.miner.address));
          body.appendChild(tr);
        });
      }).catch(function () {});
    }
    load(); setInterval(load, 60000); doc.addEventListener('visibilitychange', load);
  })();

  // live network numbers (home page) and the mining calculator (get-erg page), from the public explorer API
  var info = doc.getElementById('HomeInfo'), calc = doc.getElementById('MiningCalculator'), net2 = doc.querySelectorAll('[data-net]');
  if (info || calc || net2.length) {
    var api = doc.body.getAttribute('data-explorer-api') || 'https://api-p2p.ergoplatform.com';
    var num = function (n, d) { return n.toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
    var REWARD = 3;   // ERG per block
    fetch(api + '/info').then(function (r) { return r.json(); }).then(function (net) {
      net2.forEach(function (el) { var k = el.getAttribute('data-net'); el.textContent = k === 'hash' ? num(net.hashRate / 1e12, 2) + ' TH/s' : k === 'tx' ? num(net.transactionAverage) : num(Math.round(net.supply / 1e9)); });
      if (info) {
        var values = [null, num(Math.round(net.supply / 1e9)), num(net.transactionAverage), num(net.hashRate / 1e12, 2) + ' TH/s'];
        info.querySelectorAll('.inline-grid').forEach(function (grid, k) {
          var v = values[k % 4]; if (!v) return;
          grid.querySelectorAll('span').forEach(function (sp) { if (!sp.children.length) sp.textContent = v; });
        });
      }
      if (calc) {
        var input = calc.querySelector('input[name="hashrate"]'), out = function (k) { return calc.querySelector('[data-calc="' + k + '"]'); };
        var price = 0;
        var paint = function () {
          var erg = (parseFloat(input.value) || 0) * 1e6 / net.hashRate * 720 * REWARD;
          out('erg').textContent = num(erg, 2) + ' ERG';
          out('usd').textContent = price ? '= $' + num(erg * price, 2) : '';
          out('price').textContent = price ? '1 ERG = $' + num(price, 2) : '\u2013';
          out('reward').textContent = num(REWARD, 2) + ' ERG' + (price ? ' = $' + num(REWARD * price, 2) : '');
          out('hash').textContent = num(net.hashRate / 1e12, 2) + ' TH/s';
        };
        input.addEventListener('input', paint); paint();
        fetch('https://api.coingecko.com/api/v3/simple/price?ids=ergo&vs_currencies=usd').then(function (r) { return r.json(); }).then(function (j) { if (j && j.ergo && j.ergo.usd) { price = j.ergo.usd; paint(); } }).catch(function () {});
      }
    }).catch(function () {});
  }
  // host page: compare this copy's scripts and styles with the official build (hash list on GitHub)
  (function () {
    var btn = doc.querySelector('[data-verify]'); if (!btn) return;
    var out = doc.querySelector('[data-verify-out]'), list = doc.querySelector('[data-verify-list]');
    var say = function (key, a, b) { return btn.getAttribute('data-' + key).replace('{0}', a).replace('{1}', b); };
    var hex = function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); };
    btn.addEventListener('click', function () {
      btn.disabled = true; list.textContent = ''; var stamp = Date.now();
      fetch(btn.getAttribute('data-verify'), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (m) {
        var names = Object.keys(m.files || {}).filter(function (n) { return /^\/(js|css|community)\/[\w.\/-]+$/.test(n) && n.indexOf('..') < 0; }), bad = [];
        out.textContent = say('run', names.length);
        // the query string makes a CDN fetch each file from the host instead of answering from its own cache
        return names.reduce(function (p, n) {
          return p.then(function () { return fetch(n + '?verify=' + stamp, { cache: 'no-store' }); }).then(function (r) { return r.ok ? r.arrayBuffer() : null; })
            .then(function (b) { return b ? crypto.subtle.digest('SHA-256', b) : null; }).then(function (d) { if (!d || hex(d) !== m.files[n]) bad.push(n); }).catch(function () { bad.push(n); });
        }, Promise.resolve()).then(function () {
          out.textContent = bad.length ? say('bad', bad.length, names.length) : say('ok', names.length);
          out.className = 'x-epc-status ' + (bad.length ? 'x-warn' : 'x-good');
          bad.forEach(function (n) { var li = doc.createElement('li'); li.textContent = n; list.appendChild(li); });
        });
      }).catch(function () { out.textContent = say('err'); }).then(function () { btn.disabled = false; });
    });
  })();
})();
