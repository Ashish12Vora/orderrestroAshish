(function () {
  'use strict';
  var C = window.Capacitor;
  var native = !!(C && C.isNativePlatform && C.isNativePlatform());
  var P = (C && C.Plugins) || {};
  var KEY = 'orderrestro.recent';
  var form = document.getElementById('f');
  var inLocal = document.getElementById('local');
  var inOnline = document.getElementById('online');
  var warned = '';
  var plainWarned = '';
  var btn = document.getElementById('go');
  var scan = document.getElementById('scan');
  var msg = document.getElementById('msg');
  var list = document.getElementById('recent');

  // The catalogue lookup is installed by the module script (translate.js);
  // before that, or on an English phone, the English key is the text.
  function tr(key, params) {
    return window.ocTr ? window.ocTr(key, params) : key;
  }

  function say(kind, text) {
    msg.className = 'msg ' + kind;
    msg.textContent = text;
    msg.hidden = !text;
  }

  /** "192.168.1.20" -> http://192.168.1.20:1995 ; "pos.example.com" -> https://pos.example.com */
  function normalize(raw, kind) {
    var v = (raw || '').trim().replace(/\s+/g, '');
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) {
      var host = v.split('/')[0].split(':')[0];
      var privateHost = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || /\.(local|lan)$/i.test(host) || host.indexOf('.') === -1;
      // A public domain is https, even when typed in the Local field.
      var lan = kind === 'online' ? false : privateHost;
      v = (lan ? 'http://' : 'https://') + v;
      if (lan && !/^https?:\/\/[^/]+:\d+/.test(v)) v = v.replace(/^(http:\/\/[^/]+)/, '$1:1995');
    }
    return v.replace(/\/+$/, '');
  }

  function recent() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]').map(function (x) { return typeof x === 'string' ? { l: isLocal(x) ? x : '', o: isLocal(x) ? '' : x } : x; });
    } catch (e) { return []; }
  }
  function remember(l, o) {
    var all = [{ l: l, o: o }].concat(recent().filter(function (x) { return x.l !== l || x.o !== o; })).slice(0, 4);
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
  }
  function drawRecent() {
    var all = recent();
    list.innerHTML = '';
    if (!all.length) { list.hidden = true; return; }
    list.hidden = false;
    var h = document.createElement('h2'); h.textContent = tr('Recent'); list.appendChild(h);
    all.forEach(function (x) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = [x.l, x.o].filter(Boolean).join('  +  ');
      b.addEventListener('click', function () { inLocal.value = x.l; inOnline.value = x.o; form.requestSubmit(); });
      list.appendChild(b);
    });
  }

  /** Is this really an OrderRestro server? Uses the native HTTP client, so no CORS. */
  async function check(url) {
    var http = P.CapacitorHttp || (C && C.Plugins && C.Plugins.CapacitorHttp);
    var get = http
      ? function (u) { return http.get({ url: u, connectTimeout: 6000, readTimeout: 6000 }); }
      : function (u) { return fetch(u).then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); }); };
    var r = await get(url + '/api/v1/auth/setup-status');
    if (r.status !== 200 || !r.data || typeof r.data.isSetup !== 'boolean') throw new Error('not-orderrestro');
    return r.data;
  }

  function probe(url) {
    if (!url) return Promise.resolve(null);
    return check(url).then(function (s) { return { ok: true, setup: s.isSetup }; }, function () { return { ok: false }; });
  }

  /** Save one or two addresses of the same restaurant. At least one must answer from here. */
  async function connect(localUrl, onlineUrl) {
    btn.disabled = true; say('', '');
    try {
      // Plain http across the internet would send passwords unencrypted.
      var open = [localUrl, onlineUrl].filter(function (u) { return /^http:\/\//i.test(u) && !isLocal(u); })[0];
      if (open && plainWarned !== open) {
        plainWarned = open;
        say('bad', tr('{address} is not encrypted: anyone on the way can read your password. Use https://, or press Connect again to accept the risk.', { address: open }));
        return;
      }
      var res = await Promise.all([probe(localUrl), probe(onlineUrl)]);
      var l = res[0], o = res[1];
      var reachable = (l && l.ok) || (o && o.ok);
      if (!reachable) {
        say('bad', tr("Couldn't reach an OrderRestro server at {addresses}. Check the address, and that this phone is on the restaurant WiFi (or the server has an https address).", { addresses: [localUrl, onlineUrl].filter(Boolean).join(' or ') }));
        return;
      }
      var seen = res.filter(function (x) { return x && x.ok; });
      if (seen.some(function (x) { return !x.setup; })) { say('bad', tr('This server has no restaurant yet. Finish setup in a browser first.')); return; }
      // An address that does not answer from here may just be the other network. Warn once, then save.
      var key = localUrl + '|' + onlineUrl;
      var missing = [];
      if (l && !l.ok) missing.push(['local', localUrl]);
      if (o && !o.ok) missing.push(['online', onlineUrl]);
      if (missing.length && warned !== key) {
        warned = key;
        say('bad', tr("The {kind} address {address} doesn't answer from here. That is fine if it only works on the other network. Check it for typos, then press Connect again to save both.", { kind: missing[0][0], address: missing[0][1] }));
        return;
      }
      remember(localUrl, onlineUrl);
      var pick = localUrl && l && l.ok ? localUrl : onlineUrl && o && o.ok ? onlineUrl : localUrl || onlineUrl;
      if (native && P.ServerLink) { await P.ServerLink.connect({ localUrl: localUrl || '', externalUrl: onlineUrl || '' }); }
      else { location.href = pick; }
    } catch (e) {
      say('bad', tr('Could not connect. Check the addresses and try again.'));
    } finally { btn.disabled = false; }
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var l = normalize(inLocal.value, 'local');
    var o = normalize(inOnline.value, 'online');
    if (!l && !o) { say('bad', tr('Enter the server address, for example 192.168.1.20')); inLocal.focus(); return; }
    inLocal.value = l; inOnline.value = o;
    connect(l, o);
  });

  /** An address is local when it only works on the restaurant network. */
  function isLocal(u) {
    var h = (u.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0] || '').toLowerCase();
    return /^(10|127)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /\.(local|lan)$/.test(h) || h.indexOf('.') === -1;
  }

  // Scan the QR code shown in the app: Settings > Mobile app.
  if (native && P.BarcodeScanner) {
    scan.hidden = false;
    scan.addEventListener('click', async function () {
      try {
        var perm = await P.BarcodeScanner.requestPermissions();
        if (perm.camera !== 'granted' && perm.camera !== 'limited') { say('bad', tr('Camera permission is needed to scan. You can type the address instead.')); return; }
        var r = await P.BarcodeScanner.scan({ formats: ['QR_CODE'] });
        var code = r.barcodes && r.barcodes[0] && r.barcodes[0].rawValue;
        if (code) {
          // One code can carry both addresses: https://online.example/#local=http://192.168.1.20:1995
          var extra = /#local=([^&]+)/.exec(code);
          if (extra) { code = code.split('#')[0]; inLocal.value = normalize(decodeURIComponent(extra[1]), 'local'); }
          var u = normalize(code, isLocal(code) ? 'local' : 'online'); if (isLocal(u)) inLocal.value = u; else inOnline.value = u; form.requestSubmit();
        }
      } catch (e) { say('bad', tr('Could not scan. You can type the address instead.')); }
    });
  }

  var find = document.getElementById('find');
  if (native && P.ServerLink) {
    find.hidden = false;
    find.addEventListener('click', async function () {
      find.disabled = true; var label = find.textContent; find.textContent = tr('Looking…');
      try {
        var r = await P.ServerLink.discover();
        var found = (r && r.servers) || [];
        var box = document.getElementById('found');
        box.innerHTML = '';
        box.hidden = !found.length;
        found.forEach(function (url) {
          var b = document.createElement('button');
          b.type = 'button'; b.textContent = url;
          b.addEventListener('click', function () { inLocal.value = url; form.requestSubmit(); });
          box.appendChild(b);
        });
        if (!found.length) say('bad', tr('No server found on this WiFi. Check the phone is on the restaurant WiFi, or type the address.'));
        else say('', '');
      } catch (e) { say('bad', tr('Could not search the network. You can type the address instead.')); }
      finally { find.disabled = false; find.textContent = label; }
    });
  }
  drawRecent();
  if (native && P.ServerLink) {
    P.ServerLink.current().then(function (r) {
      // The phone was left in standalone mode: go straight back to the POS.
      if (r.identityMismatch) say('bad', tr('The computer at {address} is not the server this phone was paired with, so it was not opened. Join the restaurant WiFi and reopen the app. If you replaced or reinstalled the server, press Connect again.', { address: r.identityMismatch }));
      if (r.startMode === 'standalone' && !/[?&]stay=1/.test(location.search)) { location.replace('pos/index.html'); return; } document.getElementById('ver').textContent = tr('Version {version}', { version: r.version }); if (r.localUrl && !inLocal.value) inLocal.value = r.localUrl; if (r.externalUrl && !inOnline.value) inOnline.value = r.externalUrl; }).catch(function () {});
  }
  var qs = new URLSearchParams(location.search);
  if (qs.get('server')) { var q = qs.get('server'); if (isLocal(q)) inLocal.value = q; else inOnline.value = q; }

  function useOffline() {
    if (native && P.ServerLink) P.ServerLink.setMode({ mode: 'standalone' });
    else location.href = 'pos/index.html';
  }
  document.getElementById('pick-offline').addEventListener('click', useOffline);

  // Check the connection while the address is typed, so the user knows before pressing Connect.
  var statusEl = document.getElementById('status');
  var timer = 0, seq = 0;
  function show(kind, text) { statusEl.className = 'msg ' + kind; statusEl.textContent = text; statusEl.hidden = !text; }
  async function liveCheck() {
    var l = normalize(inLocal.value, 'local'), o = normalize(inOnline.value, 'online');
    var mine = ++seq;
    if (!l && !o) { show('', ''); return; }
    show('', tr('Checking the connection...'));
    var res = await Promise.all([probe(l), probe(o)]);
    if (mine !== seq) return;
    var good = res.filter(function (x) { return x && x.ok; });
    if (!good.length) { show('bad', tr("Can't reach a server at that address yet. Check it, and that this phone is on the restaurant WiFi.")); return; }
    if (good.some(function (x) { return !x.setup; })) { show('bad', tr('Server found, but it has no restaurant yet. Finish setup in a browser first.')); return; }
    var bad = (l && !res[0].ok) ? 'local' : (o && !res[1].ok) ? 'online' : '';
    show('ok', bad ? tr('Server found. The {kind} address does not answer from here (fine if it only works on the other network).', { kind: bad }) : tr('Connected. This server is ready.'));
  }
  function schedule() { clearTimeout(timer); say('', ''); timer = setTimeout(liveCheck, 700); }
  inLocal.addEventListener('input', schedule);
  inOnline.addEventListener('input', schedule);
  if (inLocal.value || inOnline.value) liveCheck();
})();
