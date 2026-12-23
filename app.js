/**
 * Harvest OMS – Application shell (app.js)
 * UI helpers, authentication (online + offline), router, connectivity,
 * GPS, master data, auto-sync and service-worker wiring.
 * Depends on db.js. forms.js and pages.js register pages into App.routes.
 */
(function () {
  'use strict';
  const S = HARVEST_STATUS;

  // ===========================================================================
  // UI helpers
  // ===========================================================================
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return esc(iso);
    return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(String(iso).length === 10 ? iso + 'T00:00:00' : iso);
    return isNaN(d) ? esc(iso) : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' });
  }
  function timeAgo(iso) {
    if (!iso) return 'never';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }
  function todayLocal() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const STATUS_CLASS = {
    [S.PENDING]: 'badge-amber', [S.SYNCING]: 'badge-blue', [S.SYNCED]: 'badge-green', [S.FAILED]: 'badge-red', [S.REVIEW]: 'badge-orange',
    'Received': 'badge-green', 'Accepted': 'badge-green', 'Approved': 'badge-green', 'Resolved': 'badge-green', 'Accepted with Explanation': 'badge-green',
    'Pending Review': 'badge-amber', 'Pending Approval': 'badge-amber', 'Open': 'badge-amber', 'Unreviewed': 'badge-amber',
    'Under Investigation': 'badge-blue', 'Needs Review': 'badge-orange', 'Rejected': 'badge-red',
    'Valid': 'badge-green', 'Flagged': 'badge-orange', 'Pending Server Validation': 'badge-gray',
    'Uploaded': 'badge-green', 'Failed': 'badge-red', 'Pending': 'badge-amber'
  };
  function badge(status) { return `<span class="badge ${STATUS_CLASS[status] || 'badge-gray'}">${esc(status || '—')}</span>`; }

  function toast(msg, type, ms) {
    const el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.textContent = msg;
    $('#toast-container').appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms || 3800);
  }

  /** modal({title, body, actions:[{label, cls, onClick(close) -> false keeps open}], wide}) */
  function modal(opts) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal ${opts.wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-header"><h3>${esc(opts.title || '')}</h3><button class="modal-close" aria-label="Close">×</button></div>
      <div class="modal-body"></div>
      <div class="modal-footer"></div></div>`;
    const body = $('.modal-body', wrap);
    if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
    const close = () => { wrap.remove(); document.body.classList.remove('modal-open'); if (opts.onClose) opts.onClose(); };
    $('.modal-close', wrap).onclick = close;
    wrap.addEventListener('click', (e) => { if (e.target === wrap && !opts.sticky) close(); });
    const footer = $('.modal-footer', wrap);
    (opts.actions || [{ label: 'Close', cls: 'btn-secondary' }]).forEach((a) => {
      const b = document.createElement('button');
      b.className = 'btn ' + (a.cls || 'btn-secondary');
      b.textContent = a.label;
      b.onclick = async () => {
        if (!a.onClick) return close();
        b.disabled = true;
        try { const r = await a.onClick(close, wrap); if (r !== false) close(); }
        finally { b.disabled = false; }
      };
      footer.appendChild(b);
    });
    if (!(opts.actions || []).length && opts.actions) footer.remove();
    $('#modal-container').appendChild(wrap);
    document.body.classList.add('modal-open');
    return { el: wrap, body, close };
  }
  function confirmBox(title, html, okLabel, okCls) {
    return new Promise((resolve) => {
      modal({ title, body: html, onClose: () => resolve(false), actions: [
        { label: 'Cancel', cls: 'btn-secondary', onClick: () => { resolve(false); } },
        { label: okLabel || 'Confirm', cls: okCls || 'btn-primary', onClick: () => { resolve(true); } }
      ] });
    });
  }
  function loading(show, text) {
    $('#loading-overlay').classList.toggle('show', !!show);
    if (text) $('#loading-text').textContent = text;
  }

  // ===========================================================================
  // App state
  // ===========================================================================
  const App = {
    $, $$, esc, fmtDateTime, fmtDate, timeAgo, todayLocal, badge, toast, modal, confirmBox, loading,
    routes: {},
    state: { session: null, md: null, baseline: null, online: navigator.onLine, lastPosition: null, installPrompt: null },
    get user() { return this.state.session && this.state.session.user; },
    get perms() { return (this.state.session && this.state.session.permissions) || { forms: [] }; },
    get online() { return this.state.online; }
  };
  window.App = App;

  // ===========================================================================
  // Hashing for offline login (PBKDF2 when available)
  // ===========================================================================
  async function offlineHash(userId, pin, salt) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt + ':' + userId.toLowerCase()), iterations: 120000, hash: 'SHA-256' }, key, 256);
    return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // ===========================================================================
  // Authentication
  // ===========================================================================
  async function login(userId, pin) {
    userId = userId.trim();
    const gasUrl = await HarvestDB.getConfig('gasUrl');
    const creds = await HarvestDB.getConfig('offlineCreds', {});
    let session = null, onlineErr = null;
    if (gasUrl && navigator.onLine) {
      try {
        session = await HarvestAPI.call('login', { userId, pin }, { noAuth: true, timeout: 25000 });
        const salt = HarvestIds.rand(16);
        creds[userId.toLowerCase()] = { salt, hash: await offlineHash(userId, pin, salt), user: session.user, permissions: session.permissions, savedAt: new Date().toISOString() };
        await HarvestDB.setConfig('offlineCreds', creds);
        session.mode = 'online';
      } catch (e) {
        if (e.kind !== 'network' && e.kind !== 'badResponse') throw e;   // wrong PIN etc. → stop
        onlineErr = e;
      }
    }
    if (!session) {
      const c = creds[userId.toLowerCase()];
      if (!c) {
        if (!gasUrl) throw new Error('Set the Backend URL first (button below), then sign in online once.');
        throw new Error(onlineErr ? 'Cannot reach the server and this account has never signed in on this device.' : 'You must sign in online once on this device before offline use.');
      }
      if ((await offlineHash(userId, pin, c.salt)) !== c.hash) throw new Error('Incorrect user ID or PIN');
      const prev = await HarvestDB.getConfig('session');
      const token = prev && prev.user && prev.user.userId.toLowerCase() === userId.toLowerCase() ? prev.token : null;
      const lastTokens = await HarvestDB.getConfig('lastTokens', {});
      session = { token: token || lastTokens[userId.toLowerCase()] || null, expiresAt: null, user: c.user, permissions: c.permissions, mode: 'offline' };
    }
    if (session.mode === 'online') {
      const lastTokens = await HarvestDB.getConfig('lastTokens', {});
      lastTokens[userId.toLowerCase()] = session.token;
      await HarvestDB.setConfig('lastTokens', lastTokens);
    }
    session.signedInAt = new Date().toISOString();
    await HarvestDB.setConfig('session', session);
    App.state.session = session;
    return session;
  }
  async function logout() {
    const c = await HarvestDB.counts();
    const unsynced = c[S.PENDING] + c[S.FAILED] + c[S.SYNCING];
    const ok = await confirmBox('Sign out', `<p>Sign out of Harvest OMS?</p>${unsynced ? `<p class="text-warn"><b>${unsynced}</b> record(s) on this device are not yet synced. They stay safely on this device and will sync after you sign in again.</p>` : ''}`, 'Sign out', 'btn-danger');
    if (!ok) return;
    await HarvestDB.delConfig('session');
    App.state.session = null;
    location.hash = '';
    showLogin();
  }
  App.logout = logout;
  App.login = login;

  // ===========================================================================
  // Master data & validation baseline
  // ===========================================================================
  async function loadMasterData(forceOnline) {
    if ((forceOnline || App.online) && App.state.session && App.state.session.token) {
      try {
        const md = await HarvestAPI.call('getMasterData', {}, { timeout: 30000 });
        const val = { items: md.items, version: md.version, downloadedAt: new Date().toISOString(), issues: md.issues || null, inactive: md.inactive || 0 };
        await HarvestDB.setConfig('masterData', val);
        App.state.md = val;
        try {
          const b = await HarvestAPI.call('getValidationBaseline', {}, { timeout: 30000 });
          b.downloadedAt = new Date().toISOString();
          await HarvestDB.setConfig('validationBaseline', b);
          App.state.baseline = b;
        } catch (e) { console.warn('baseline', e); }
        return { source: 'server' };
      } catch (e) {
        if (e.kind === 'auth') sessionExpiredBanner(true);
        if (forceOnline) throw e;
      }
    }
    App.state.md = await HarvestDB.getConfig('masterData');
    App.state.baseline = await HarvestDB.getConfig('validationBaseline');
    return { source: App.state.md ? 'cache' : 'none' };
  }
  App.loadMasterData = loadMasterData;

  /** Renews the token and picks up role/permission changes made by an administrator. */
  async function refreshSession() {
    try {
      const r = await HarvestAPI.call('refreshSession', {}, { timeout: 20000 });
      const s = Object.assign({}, App.state.session, { token: r.token, expiresAt: r.expiresAt, user: r.user, permissions: r.permissions, mode: 'online' });
      await HarvestDB.setConfig('session', s);
      App.state.session = s;
      const creds = await HarvestDB.getConfig('offlineCreds', {});
      const c = creds[r.user.userId.toLowerCase()];
      if (c) { c.user = r.user; c.permissions = r.permissions; await HarvestDB.setConfig('offlineCreds', creds); }
      applyRole();
      return r;
    } catch (e) { if (e.kind === 'auth') sessionExpiredBanner(true); }
  }
  App.refreshSession = refreshSession;
  App.mdList = function (cat) { return (App.state.md && App.state.md.items && App.state.md.items[cat]) || []; };
  /** Is a master-data item inside the signed-in user's area? (municipality → cluster → field, via Master Data parent) */
  App.inScope = function (cat, item) {
    const u = App.user;
    if (!u || u.role === 'Administrator') return true;
    const up = (v) => String(v || '').split(',').map((x) => x.replace(/[\u00A0\u2007\u202F\u200B\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean);
    const F = up(u.assignedFields), Cl = up(u.assignedClusters), M = up(u.assignedMunicipalities);
    if ([F, Cl, M].some((l) => l.includes('ALL') || l.includes('*'))) return true;
    if (!F.length && !Cl.length && !M.length) return !['Supervisor', 'HarvestOfficer'].includes(u.role);   // a supervisor/officer with no area sees no fields
    const clusters = App.mdList('clusters');
    const cItem = (k) => clusters.find((c) => c.key.toUpperCase() === String(k).toUpperCase() || c.value.toUpperCase() === String(k).toUpperCase());
    const clusterOk = (k) => { const ci = cItem(k); const keys = [String(k).toUpperCase()].concat(ci ? [ci.key.toUpperCase(), ci.value.toUpperCase()] : []); return keys.some((x) => Cl.includes(x)) || !!(ci && M.includes(String(ci.parent).toUpperCase())); };
    const fieldOk = (f) => F.includes(String(f.key).toUpperCase()) || (!!f.parent && clusterOk(f.parent));
    if (cat === 'fieldCodes') return fieldOk(item);
    if (cat === 'clusters') return clusterOk(item.key) || App.mdList('fieldCodes').some((f) => F.includes(f.key.toUpperCase()) && cItem(f.parent) === item);
    if (cat === 'municipalities') return M.includes(item.key.toUpperCase()) || clusters.some((c) => String(c.parent).toUpperCase() === item.key.toUpperCase() && App.inScope('clusters', c));
    return true;
  };
  App.mdScoped = function (cat) {
    const l = App.mdList(cat);
    if (['tapperNames', 'caretakerNames', 'farmerNames'].includes(cat)) {
      // people are linked to a field (Parent = field code): keep those in the user's fields, plus anyone not yet linked
      const fields = App.mdList('fieldCodes');
      const fItem = (k) => fields.find((f) => f.key.toUpperCase() === String(k).toUpperCase() || f.value.toUpperCase() === String(k).toUpperCase());
      // a field code that isn't in Master Data → only users who see all areas get that person
      const seesAll = App.inScope('fieldCodes', { key: '\u0000none', parent: '' });
      // a supervisor / Harvest Officer only gets people linked to a field in their area; people with no field go to admins only
      return l.filter((i) => { if (!i.parent) return seesAll; const f = fItem(i.parent); return f ? App.inScope('fieldCodes', f) : seesAll; });
    }
    if (!['fieldCodes', 'clusters', 'municipalities'].includes(cat)) return l;
    return l.filter((i) => App.inScope(cat, i));   // never fall back to the full list – a scoped user only sees their own area
  };
  App.scopeText = function () { const u = App.user || {}; return u.scopeLabel || (u.assignedFields ? 'Fields: ' + u.assignedFields : 'Own records'); };
  App.mdLabel = function (cat, key) { const i = App.mdList(cat).find((x) => x.key === key); return i ? i.value : key; };

  // ===========================================================================
  // Connectivity, GPS
  // ===========================================================================
  function setOnline(on) {
    App.state.online = on;
    $('#connectivity-dot').className = 'status-dot ' + (on ? 'dot-green' : 'dot-red');
    $('#connectivity-label').textContent = on ? 'Online' : 'Offline';
    document.body.classList.toggle('is-offline', !on);
  }
  window.addEventListener('online', () => { setOnline(true); toast('Back online – syncing pending records', 'success'); App.sync({ source: 'reconnect' }); loadMasterData(); });
  window.addEventListener('offline', () => { setOnline(false); toast('You are offline. Submissions are saved on this device.', 'warn'); });

  App.getPosition = function (timeout) {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve({ error: 'Geolocation not supported' });
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const pos = { lat: +p.coords.latitude.toFixed(6), lon: +p.coords.longitude.toFixed(6), accuracy: Math.round(p.coords.accuracy), ts: new Date(p.timestamp).toISOString() };
          App.state.lastPosition = pos;
          HarvestDB.setConfig('lastPosition', pos);
          resolve(pos);
        },
        (err) => resolve({ error: err.code === 1 ? 'Location permission denied' : err.code === 3 ? 'Location timed out' : 'Location unavailable' }),
        { enableHighAccuracy: true, timeout: timeout || 15000, maximumAge: 120000 }
      );
    });
  };

  // ===========================================================================
  // Sync wiring
  // ===========================================================================
  App.sync = async function (opts) {
    opts = opts || {};
    if (!navigator.onLine) { if (opts.manual) toast('Offline – records will sync when the connection returns', 'warn'); return null; }
    if (opts.manual) setSyncSpinning(true);
    const s = await HarvestSync.run(opts);
    setSyncSpinning(false);
    if (opts.manual && s) {
      if (s.skipped) toast(s.skipped, 'info');
      else if (s.error) toast('Sync error: ' + s.error, 'error');
      else if (s.authRequired) toast('Session expired – sign in again to sync. Your records are safe.', 'warn', 6000);
      else toast(`Sync finished: ${s.synced} synced, ${s.failed} failed${s.duplicates ? ', ' + s.duplicates + ' duplicate(s) prevented' : ''}`, s.failed ? 'warn' : 'success');
    }
    if (s && s.authRequired) sessionExpiredBanner(true);
    await App.refreshBadges();
    return s;
  };
  function setSyncSpinning(on) { const b = $('#header-sync-btn'); if (b) b.classList.toggle('spinning', on); }

  function sessionExpiredBanner(show) {
    let el = $('#session-banner');
    if (!show) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'session-banner';
    el.className = 'banner banner-warn';
    el.innerHTML = '🔑 Your online session has expired. Records are safe on this device. <button class="btn btn-sm btn-primary">Sign in to sync</button>';
    $('button', el).onclick = () => reauth();
    $('#content-area').insertBefore(el, $('#content-wrap'));
  }
  async function reauth() {
    const m = modal({
      title: 'Sign in to sync', body: `<p class="muted">Enter your PIN to renew your session. Nothing on this device will be deleted.</p>
        <div class="form-group"><label class="form-label">PIN</label><input type="password" class="form-input" id="reauth-pin" inputmode="numeric" autocomplete="current-password"></div>
        <div class="form-error hidden" id="reauth-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Sign in', cls: 'btn-primary', onClick: async () => {
        try {
          const s = await login(App.user.userId, $('#reauth-pin').value);
          if (s.mode !== 'online') throw new Error('Still offline – try again when connected');
          sessionExpiredBanner(false); toast('Signed in – syncing', 'success'); App.sync({ manual: true });
        } catch (e) { const er = $('#reauth-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }]
    });
    setTimeout(() => $('#reauth-pin', m.el).focus(), 50);
  }
  App.reauth = reauth;

  App.refreshBadges = async function () {
    const c = await HarvestDB.counts();
    const pending = c[S.PENDING] + c[S.FAILED] + c[S.SYNCING];
    const b1 = $('#sync-pending-badge'), b2 = $('#header-pending-badge');
    b1.textContent = pending; b1.classList.toggle('hidden', !pending);
    b2.textContent = pending + ' pending'; b2.classList.toggle('hidden', !pending);
    b2.classList.toggle('has-failed', c[S.FAILED] > 0);
    const stats = await HarvestDB.getConfig('statsCache');
    const unrev = stats && stats.data && stats.data.discrepancyCounts ? (stats.data.discrepancyCounts['Unreviewed'] || 0) : 0;
    const db = $('#discrepancy-badge'); db.textContent = unrev; db.classList.toggle('hidden', !unrev || !App.perms.discrepancies);
    return c;
  };

  try {
    const bc = new BroadcastChannel('harvest-sync');
    bc.onmessage = (ev) => {
      if (ev.data && ev.data.type === 'SYNC_COMPLETE') {
        App.refreshBadges();
        const r = currentRoute().name;
        if (['dashboard', 'sync-center', 'submission-history', 'result'].includes(r) && !document.querySelector('.modal-backdrop') && !document.activeElement.matches('input,textarea,select')) render();
      }
    };
  } catch (e) { /* no BroadcastChannel */ }

  // ===========================================================================
  // Router
  // ===========================================================================
  const TITLES = {
    dashboard: 'Dashboard', 'submission-history': 'Submission History', 'sync-center': 'Synchronization Center',
    'supervisor-dashboard': 'Supervisor Dashboard', 'discrepancy-center': 'Discrepancy Center', 'management-dashboard': 'Management Dashboard',
    settings: 'Settings', result: 'Submission Result', edit: 'Edit Submission', 'sap-production': 'Sap Production', 'tapper-insights': 'Tapper Insights', 'sap-billing': 'Sap Billing', 'tapper-ids': 'Tapper & Caretaker ID Management', messages: 'Messages', 'operational-palms': 'Operational Palm Dashboard', 'ladder-monitoring': 'Ladder Monitoring', 'kubo-monitoring': 'Kubo Monitoring',
    'material-validation': 'Material Validation', 'material-releasing': 'Material Releasing', 'inventory-check': 'Weekly Inventory Check', 'material-history': 'Material History', 'material-inventory': 'Material Inventory'
  };
  function currentRoute() {
    const h = (location.hash || '#dashboard').slice(1);
    const [name, ...rest] = h.split('/');
    return { name: name || 'dashboard', arg: rest.join('/') ? decodeURIComponent(rest.join('/')) : null };
  }
  App.currentRoute = currentRoute;
  App.go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  let renderToken = 0;
  async function render() {
    if (!App.state.session) return;
    const { name, arg } = currentRoute();
    const handler = App.routes[name];
    const wrap = $('#content-wrap');
    const my = ++renderToken;
    $$('.nav-item, .bottom-nav-item').forEach((n) => n.classList.toggle('active', n.dataset.route === '#' + name));
    $('#header-title').textContent = (App.forms && App.forms.titleFor(name)) || TITLES[name] || 'Harvest OMS';
    closeSidebar();
    if (!handler) { wrap.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🧭</span><h3>Page not found</h3><p><a href="#dashboard">Back to dashboard</a></p></div>`; return; }
    try {
      const out = await handler(arg, () => my === renderToken);
      if (my !== renderToken) return;
      if (typeof out === 'string') wrap.innerHTML = out;
      else if (out instanceof Node) { wrap.innerHTML = ''; wrap.appendChild(out); }
      window.scrollTo(0, 0);
      if (window.HarvestFX) HarvestFX.enter(wrap);
    } catch (e) {
      console.error(e);
      if (my === renderToken) wrap.innerHTML = `<div class="card"><h3>Something went wrong</h3><p class="muted">${esc(e.message)}</p><button class="btn btn-secondary" onclick="location.reload()">Reload</button></div>`;
    }
  }
  App.render = render;
  window.addEventListener('hashchange', render);

  // ===========================================================================
  // Sidebar / navigation
  // ===========================================================================
  function openSidebar() { document.body.classList.add('sidebar-open'); $('#menu-toggle').setAttribute('aria-expanded', 'true'); }
  function closeSidebar() { document.body.classList.remove('sidebar-open'); $('#menu-toggle').setAttribute('aria-expanded', 'false'); }
  function wireNav() {
    ['#user-pill', '#header-avatar'].forEach((id) => { const el = $(id); if (!el) return; el.addEventListener('click', () => App.photoDialog()); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') App.photoDialog(); }); });
    $$('[data-route]').forEach((el) => {
      el.addEventListener('click', () => App.go(el.dataset.route));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); App.go(el.dataset.route); } });
    });
    $('#bnav-more').addEventListener('click', openSidebar);
    $('#menu-toggle').addEventListener('click', () => (document.body.classList.contains('sidebar-open') ? closeSidebar() : openSidebar()));
    $('#sidebar-overlay').addEventListener('click', closeSidebar);
    $('#logout-btn').addEventListener('click', logout);
    $('#header-sync-btn').addEventListener('click', () => App.sync({ manual: true, retryFailed: false }));
    $('#header-pending-badge').addEventListener('click', () => App.go('#sync-center'));
    $('#install-btn').addEventListener('click', async () => {
      const p = App.state.installPrompt;
      if (!p) return;
      p.prompt();
      await p.userChoice;
      App.state.installPrompt = null;
      $('#install-btn').classList.add('hidden');
    });
  }
  // ===========================================================================
  // Profile photos
  // ===========================================================================
  App.initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase() || '?';
  App.avatarHtml = (u, cls) => `<div class="user-avatar ${cls || ''}">${u && u.avatar ? `<img src="${u.avatar}" alt="">` : esc(App.initials(u && u.name))}</div>`;
  /** Square-crops and shrinks a photo to 224 px JPEG (≈15 KB) so it fits the Avatars sheet and loads fast on any phone. */
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error('Could not read the photo'));
      r.onload = () => {
        const im = new Image();
        im.onerror = () => reject(new Error('That file is not a photo this phone can open'));
        im.onload = () => {
          const side = Math.min(im.naturalWidth, im.naturalHeight), S = 224;
          const c = document.createElement('canvas'); c.width = S; c.height = S;
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
          g.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 3, side, side, 0, 0, S, S);   // a bit above centre keeps faces in frame
          let q = 0.82, url = c.toDataURL('image/jpeg', q);
          while (url.length > 60000 && q > 0.4) { q -= 0.12; url = c.toDataURL('image/jpeg', q); }
          resolve(url);
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  /** Change / remove a photo. Without `target` it is the signed-in user's own photo; Administrators can pass another user. */
  App.photoDialog = function (target, onDone) {
    const me = App.user, self = !target || target.userId.toLowerCase() === me.userId.toLowerCase();
    const who = self ? me : target;
    let pending = who.avatar || '';
    const m = modal({ title: self ? 'My profile photo' : 'Photo – ' + who.name, body: `
      <div class="avatar-edit"><div id="pd-prev">${App.avatarHtml(Object.assign({}, who, { avatar: pending }), 'avatar-xl')}</div>
        <div><p class="small muted">${self ? 'Your photo is shown next to your name on every phone or computer you sign in on, and to supervisors and administrators in the user list.' : 'Administrators can remove or replace a photo that is not suitable.'}</p>
        <label class="btn btn-secondary"><input type="file" accept="image/*" id="pd-file" hidden>📷 Take or choose a photo</label>
        <button type="button" class="btn btn-ghost" id="pd-remove" ${pending ? '' : 'disabled'}>Remove photo</button>
        <div class="form-error hidden" id="pd-err"></div></div></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
        if (!App.online) { const er = $('#pd-err'); er.textContent = 'Saving a photo needs a connection.'; er.classList.remove('hidden'); return false; }
        try {
          await HarvestAPI.call('setAvatar', { userId: who.userId, avatar: pending });
          if (self) {
            const s = Object.assign({}, App.state.session); s.user = Object.assign({}, s.user, { avatar: pending });
            App.state.session = s; await HarvestDB.setConfig('session', s);
            const creds = await HarvestDB.getConfig('offlineCreds', {}); const c = creds[me.userId.toLowerCase()];
            if (c) { c.user = Object.assign({}, c.user, { avatar: pending }); await HarvestDB.setConfig('offlineCreds', creds); }
            applyRole(); App.render();
          }
          toast(pending ? 'Photo saved' : 'Photo removed', 'success');
          if (onDone) onDone(pending);
        } catch (e) { const er = $('#pd-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] });
    const prev = () => { $('#pd-prev').innerHTML = App.avatarHtml(Object.assign({}, who, { avatar: pending }), 'avatar-xl'); $('#pd-remove').disabled = !pending; };
    $('#pd-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { pending = await shrinkPhoto(f); prev(); } catch (err) { toast(err.message, 'error'); }
      e.target.value = '';
    };
    $('#pd-remove').onclick = () => { pending = ''; prev(); };
    return m;
  };

  function applyRole() {
    const u = App.user, p = App.perms;
    $('#user-display-name').textContent = u.name;
    $('#user-role-display').textContent = roleLabel(u.role) + (App.state.session.mode === 'offline' ? ' • offline sign-in' : '');
    $('#user-avatar-initials').innerHTML = u.avatar ? `<img src="${u.avatar}" alt="">` : esc(App.initials(u.name));
    $('#header-avatar').innerHTML = u.avatar ? `<img src="${u.avatar}" alt="">` : esc(App.initials(u.name));
    const formRoutes = App.forms ? App.forms.routeMap() : {};
    Object.keys(formRoutes).forEach((route) => {
      const allowed = (p.forms || []).includes(formRoutes[route]);
      $$(`[data-route="#${route}"]`).forEach((el) => el.classList.toggle('hidden', !allowed));
    });
    $('#nav-supervisor-dashboard').classList.toggle('hidden', !p.review);
    $('#nav-discrepancy-center').classList.toggle('hidden', !p.discrepancies);
    $('#nav-management-dashboard').classList.toggle('hidden', !p.management);
    $('#nav-sap-production').classList.toggle('hidden', !p.sap);
    $('#nav-tapper-insights').classList.toggle('hidden', !p.sap);
    $('#nav-operational-palms').classList.toggle('hidden', !p.sap);
    $('#nav-ladder-monitoring').classList.toggle('hidden', !(p.sap || p.review));
    $('#nav-kubo-monitoring').classList.toggle('hidden', !(p.sap || p.review));
    const matView = p.inventory || p.review || p.management;
    $('#nav-material-validation').classList.toggle('hidden', !matView);
    $('#nav-material-releasing').classList.toggle('hidden', !(matView || (p.forms || []).includes('material_received')));
    $('#nav-inventory-check').classList.toggle('hidden', !matView);
    $('#nav-material-inventory').classList.toggle('hidden', !matView);
    $('#nav-sap-billing').classList.toggle('hidden', !p.billing);
    $('#nav-tapper-ids').classList.toggle('hidden', !p.printIds);
    // hide empty section labels
    $$('.nav-section-label').forEach((lbl) => {
      let n = lbl.nextElementSibling, any = false;
      while (n && !n.classList.contains('nav-section-label')) { if (!n.classList.contains('hidden')) any = true; n = n.nextElementSibling; }
      lbl.classList.toggle('hidden', !any);
    });
  }
  function roleLabel(r) { return { FieldPersonnel: 'Field Personnel', HarvestOfficer: 'Harvest Officer', InventoryCustodian: 'Inventory Custodian' }[r] || r; }
  App.roleLabel = roleLabel;

  // ===========================================================================
  // Login screen
  // ===========================================================================
  function showLogin() {
    $('#app-shell').classList.add('hidden');
    $('#login-screen').classList.remove('hidden');
    $('#login-pin').value = '';
    setTimeout(() => $('#login-userid').focus(), 50);
  }
  async function showApp() {
    $('#login-screen').classList.add('hidden');
    $('#app-shell').classList.remove('hidden');
    applyRole();
    await App.refreshBadges();
    if (!location.hash) location.hash = '#dashboard';
    render();
    if (App.messages) App.messages.start();
    if (App.assets) App.assets.start();
    if (App.online && App.state.session.token) refreshSession().then(() => loadMasterData()).then(() => App.sync({ source: 'startup' }));
  }
  async function backendDialog(fromLogin) {
    const cur = (await HarvestDB.getConfig('gasUrl')) || '';
    modal({
      title: 'Backend URL', body: `<p class="muted">Paste the Google Apps Script <b>Web app URL</b> (ends with <code>/exec</code>).</p>
        <div class="form-group"><input class="form-input" id="gas-url-input" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(cur)}"></div>
        <div id="gas-test" class="muted small"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Test', cls: 'btn-secondary', onClick: async () => { await testUrl($('#gas-url-input').value.trim()); return false; } },
        { label: 'Save', cls: 'btn-primary', onClick: async () => {
          const v = $('#gas-url-input').value.trim();
          if (v && !/^https?:\/\//.test(v)) { $('#gas-test').textContent = 'URL must start with https://'; return false; }
          await HarvestDB.setConfig('gasUrl', v); toast('Backend URL saved', 'success');
        } }]
    });
  }
  async function testUrl(url) {
    const out = $('#gas-test');
    out.textContent = 'Testing…';
    try { const r = await HarvestAPI.call('healthCheck', {}, { url, noAuth: true, timeout: 20000 }); out.innerHTML = `<span class="text-ok">✓ Connected – server version ${esc(r.version)}</span>`; return true; }
    catch (e) { out.innerHTML = `<span class="text-err">✗ ${esc(e.message)}</span>`; return false; }
  }
  App.backendDialog = backendDialog;
  App.testUrl = testUrl;

  function wireLogin() {
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#login-error');
      err.classList.add('hidden');
      const uid = $('#login-userid').value, pin = $('#login-pin').value;
      if (!uid.trim() || !pin) { err.textContent = 'Enter your user ID and PIN.'; err.classList.remove('hidden'); return; }
      const btn = $('#login-btn');
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const s = await login(uid, pin);
        if (s.mode === 'offline') toast('Signed in offline. Records will sync when you are online and signed in.', 'warn', 6000);
        await loadMasterData();
        showApp();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
      finally { btn.disabled = false; btn.textContent = 'Sign In'; }
    });
    $('#offline-login-hint').addEventListener('click', () => toast('After one online sign-in, you can sign in on this device without internet. Submissions are stored on the device until they sync.', 'info', 6000));
    $('#backend-config-btn').addEventListener('click', () => backendDialog(true));
  }

  // ===========================================================================
  // Service worker & install
  // ===========================================================================
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./service-worker.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('App updated – reload to use the new version', 'info', 8000);
        });
      });
    }).catch((e) => console.warn('SW registration failed', e));
  }
  App.requestBackgroundSync = async function () {
    try { const reg = await navigator.serviceWorker.ready; if (reg.sync) await reg.sync.register('harvest-sync'); } catch (e) { /* unsupported */ }
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); App.state.installPrompt = e; $('#install-btn').classList.remove('hidden'); });

  // ===========================================================================
  // Boot
  // ===========================================================================
  async function boot() {
    setOnline(navigator.onLine);
    wireLogin();
    wireNav();
    registerSW();
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    await HarvestDB.open();
    // A ?api= query parameter pre-fills the backend URL (handy for sharing a setup link)
    const qp = new URLSearchParams(location.search).get('api');
    if (qp && /^https?:\/\//.test(qp)) { await HarvestDB.setConfig('gasUrl', qp); history.replaceState(null, '', location.pathname + location.hash); }
    App.state.lastPosition = await HarvestDB.getConfig('lastPosition');
    const session = await HarvestDB.getConfig('session');
    if (session && session.user) {
      App.state.session = session;
      App.state.md = await HarvestDB.getConfig('masterData');
      App.state.baseline = await HarvestDB.getConfig('validationBaseline');
      showApp();
    } else showLogin();
    loading(false);
    setInterval(() => { if (App.state.session && navigator.onLine) App.sync({ source: 'auto' }); }, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && App.state.session && navigator.onLine) App.sync({ source: 'resume' }); });
  }
  document.addEventListener('DOMContentLoaded', boot);
})();
