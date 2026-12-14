/* Harvest OMS – Messages, tap-to-call and push notifications
 * - Chats: direct (inside each person's area) and one group per cluster. Rules are enforced on the server.
 * - Offline: messages wait in an outbox on the phone (⏱) and are sent when signal returns; chats are cached for reading offline.
 * - New messages arrive by polling while the app is open (cheap "anything new?" check) and by push notifications when it is closed.
 * - Calls / SMS / Viber / WhatsApp use the phone's own apps (tel:, sms:, viber:, wa.me).
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal } = App;
  const S = { v: '', convs: null, unread: 0, contacts: null, open: null, msgs: {}, otherRead: {}, timer: 0, busy: false, lastPoll: 0 };
  const OUTBOX = 'msgOutbox';
  const me = () => (App.user ? App.user.userId.toLowerCase() : '');
  const dmId = (a, b) => 'dm:' + [String(a).toLowerCase(), String(b).toLowerCase()].sort().join('|');
  const newId = () => 'MSG' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 8).toUpperCase();
  const ROLE = (r) => App.roleLabel ? App.roleLabel(r) : r;

  // ---------------------------------------------------------------------------
  // Formatting helpers
  // ---------------------------------------------------------------------------
  function when(iso, long) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return t;
    if (d.toDateString() === y.toDateString()) return long ? 'Yesterday ' + t : 'Yesterday';
    if (now - d < 6 * 86400000) return d.toLocaleDateString([], { weekday: 'short' }) + (long ? ' ' + t : '');
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + (long ? ' ' + t : '');
  }
  function dayLabel(iso) {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function seenText(p) {
    if (p.online) return '<span class="text-ok">● Online</span>';
    if (!p.lastSeen) return '<span class="muted">offline</span>';
    const m = Math.round((Date.now() - new Date(p.lastSeen)) / 60000);
    return '<span class="muted">seen ' + (m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : when(p.lastSeen)) + '</span>';
  }
  const avatar = (p, cls) => App.avatarHtml(p || {}, cls);
  /** PH mobile number → international digits (63917…) for Viber / WhatsApp */
  function intl(phone) { const d = String(phone || '').replace(/\D/g, ''); if (/^0\d{10}$/.test(d)) return '63' + d.slice(1); if (/^63\d{10}$/.test(d)) return d; return d; }
  function linkify(t) { return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>'); }

  // ---------------------------------------------------------------------------
  // Data: contacts, inbox, messages, outbox
  // ---------------------------------------------------------------------------
  async function contacts(force) {
    if (S.contacts && !force) return S.contacts;
    if (App.online) {
      try { S.contacts = await HarvestAPI.call('getContacts', {}); await HarvestDB.setConfig('msgContacts', S.contacts); return S.contacts; }
      catch (e) { /* fall back to cache */ }
    }
    S.contacts = S.contacts || await HarvestDB.getConfig('msgContacts', { people: [], groups: [] });
    return S.contacts;
  }
  function personFor(userId) {
    const id = String(userId || '').toLowerCase();
    const cv = (S.convs || []).find((x) => x.with && x.with.userId.toLowerCase() === id);   // refreshed on every poll
    const c = S.contacts && S.contacts.people.find((p) => p.userId.toLowerCase() === id);
    return cv ? Object.assign({}, c || {}, cv.with) : c || { userId: userId, name: userId, role: '' };
  }
  function convTitle(convId) {
    if (/^grp:/.test(convId)) {
      const g = (S.contacts && S.contacts.groups.find((x) => x.convId.toUpperCase() === convId.toUpperCase())) || (S.convs || []).find((x) => x.convId === convId && x.group);
      return g ? (g.name || (g.group && g.group.name)) : convId.slice(4) + ' – Team';
    }
    const other = convId.slice(3).split('|').find((x) => x !== me()) || '';
    return personFor(other).name;
  }
  async function poll(force) {
    if (!App.state.session || !App.online || S.busy) return;
    S.busy = true; S.lastPoll = Date.now();
    try {
      await flush();
      const r = await HarvestAPI.call('pollInbox', { v: force ? '' : S.v }, { timeout: 25000 });
      if (r.changed) {
        S.v = r.v; S.convs = r.convs; S.unread = r.unread;
        await HarvestDB.setConfig('msgConvs', { convs: r.convs, unread: r.unread });
        badges();
        if (onMessagesPage()) { drawList(); if (S.open) await loadConv(S.open, true); }
      }
    } catch (e) { /* offline or server busy – try again later */ }
    finally { S.busy = false; }
  }
  function onMessagesPage() { return App.currentRoute().name === 'messages' && document.getElementById('msg-layout'); }
  function schedule() {
    clearTimeout(S.timer);
    if (!App.state.session) return;
    const ms = document.hidden ? 120000 : onMessagesPage() ? (S.open ? 10000 : 15000) : 45000;
    S.timer = setTimeout(async () => { await poll(); schedule(); }, ms);
  }
  async function outbox() { return HarvestDB.getConfig(OUTBOX, []); }
  async function saveOutbox(q) { await HarvestDB.setConfig(OUTBOX, q); }
  /** Sends waiting messages in order. Network errors keep them; a refusal (no permission) marks them failed. */
  async function flush() {
    if (!App.online) return;
    let q = await outbox(); if (!q.length) return;
    for (const m of q.slice()) {
      if (m.status === 'failed') continue;
      try {
        const r = await HarvestAPI.call('sendMessage', { msgId: m.msgId, convId: m.toId ? '' : m.convId, toId: m.toId || '', text: m.text, photo: m.photo, deviceTs: m.deviceTs }, { timeout: 30000 });
        q = (await outbox()).filter((x) => x.msgId !== m.msgId); await saveOutbox(q);
        const list = S.msgs[m.convId] || (S.msgs[m.convId] = []);
        if (!list.find((x) => x.msgId === r.message.msgId)) list.push(r.message);
      } catch (e) {
        if (e.kind === 'network' || e.kind === 'busy' || e.kind === 'server') break;
        q = await outbox(); const x = q.find((y) => y.msgId === m.msgId); if (x) { x.status = 'failed'; x.error = e.message; } await saveOutbox(q);
      }
    }
  }
  async function loadConv(convId, quiet) {
    if (!S.msgs[convId]) S.msgs[convId] = await HarvestDB.getConfig('msgCache:' + convId, []);
    if (!quiet) drawConv();
    if (App.online) {
      try {
        const r = await HarvestAPI.call('getMessages', { convId }, { timeout: 25000 });
        S.msgs[convId] = r.messages; S.otherRead[convId] = r.otherReadAt;
        await HarvestDB.setConfig('msgCache:' + convId, r.messages.slice(-200));
        const c = (S.convs || []).find((x) => x.convId === convId); if (c && c.unread) { S.unread = Math.max(0, S.unread - c.unread); c.unread = 0; badges(); }
      } catch (e) { /* show cached */ }
    }
    if (S.open === convId) drawConv();
  }
  async function send(convId, text, photo) {
    text = String(text || '').trim();
    if (!text && !photo) return;
    const toId = /^dm:/.test(convId) ? convId.slice(3).split('|').find((x) => x !== me()) : '';
    const m = { msgId: newId(), convId, toId, text, photo: photo || '', deviceTs: new Date().toISOString(), status: 'waiting' };
    const q = await outbox(); q.push(m); await saveOutbox(q);
    drawConv();
    if (App.online) { await flush(); S.v = ''; await poll(true); drawConv(); }
    else toast('Saved on this phone – it will be sent when you are back online', 'info');
  }

  // ---------------------------------------------------------------------------
  // Badges (menu, header)
  // ---------------------------------------------------------------------------
  function badges() {
    const n = S.unread || 0;
    const nb = $('#nav-messages .nav-badge'), hb = $('#hdr-msg span');
    if (nb) { nb.textContent = n; nb.classList.toggle('hidden', !n); }
    if (hb) { hb.textContent = n > 99 ? '99+' : n; hb.classList.toggle('hidden', !n); }
    try { if (navigator.setAppBadge) { if (n) navigator.setAppBadge(n); else navigator.clearAppBadge(); } } catch (e) { /* unsupported */ }
  }

  // ---------------------------------------------------------------------------
  // Page
  // ---------------------------------------------------------------------------
  let tab = 'all';
  App.routes.messages = async (arg) => {
    S.open = arg || null;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="msg-layout ${S.open ? 'in-chat' : ''}" id="msg-layout">
      <aside class="ch-list card"><div class="ch-head"><h3 class="card-title">💬 Messages</h3><button class="btn btn-primary btn-sm" id="ch-new">＋ New</button></div>
        <div id="push-hint"></div>
        <input class="form-input ch-search" id="ch-q" placeholder="Search people or messages">
        <div class="ch-tabs"><button data-tab="all" class="on">All</button><button data-tab="unread">Unread</button><button data-tab="groups">Groups</button></div>
        <div class="ch-items" id="ch-items"><div class="muted small" style="padding:14px">Loading…</div></div></aside>
      <section class="chat-pane card" id="chat-pane"><div class="cp-empty"><div>💬</div><p>Choose a chat, or tap <b>＋ New</b> to message someone.</p></div></section></div>`;
    setTimeout(async () => {
      $('#ch-new', wrap).onclick = newChat;
      $('#ch-q', wrap).oninput = () => drawList();
      $$('[data-tab]', wrap).forEach((b) => b.onclick = () => { tab = b.dataset.tab; $$('[data-tab]', wrap).forEach((x) => x.classList.toggle('on', x === b)); drawList(); });
      if (!S.convs) { const c = await HarvestDB.getConfig('msgConvs', null); if (c) { S.convs = c.convs; S.unread = c.unread; } }
      await contacts(true);
      drawList(); pushHint();
      if (S.open) loadConv(S.open);
      await poll(true); schedule();
    }, 0);
    return wrap;
  };
  function drawList() {
    const box = $('#ch-items'); if (!box) return;
    const q = ($('#ch-q') || {}).value ? $('#ch-q').value.toLowerCase() : '';
    let list = (S.convs || []).slice();
    // groups you belong to always show, even before the first message
    (S.contacts ? S.contacts.groups : []).forEach((g) => { if (!list.find((c) => c.convId.toUpperCase() === g.convId.toUpperCase())) list.push({ convId: g.convId, group: { name: g.name }, unread: 0, last: null, members: g.members }); });
    list = list.filter((c) => (tab !== 'unread' || c.unread) && (tab !== 'groups' || c.group)
      && (!q || (c.group ? c.group.name : (c.with || {}).name || '').toLowerCase().includes(q) || (c.last && c.last.text.toLowerCase().includes(q))));
    box.innerHTML = list.map((c) => {
      const p = c.with || {}; const last = c.last;
      const lastTxt = last ? (last.fromId.toLowerCase() === me() ? 'You: ' : c.group ? last.fromName.split(' ')[0] + ': ' : '') + (last.text || '📷 Photo') : (c.group ? 'Group chat for everyone in this cluster' : '');
      const av = c.group ? `<div class="ch-av grp-ic">👥</div>` : `<div class="ch-av">${avatar(p)}${p.online ? '<i class="on-dot"></i>' : ''}</div>`;
      return `<div class="ch-item ${S.open === c.convId ? 'active' : ''} ${c.unread ? 'unread' : ''}" data-conv="${esc(c.convId)}">${av}
        <div class="ch-main"><div class="ch-top"><b>${esc(c.group ? c.group.name : p.name || '')}</b><span class="ch-time">${last ? when(last.sentAt) : ''}</span></div>
        <div class="ch-bot"><span class="ch-last">${esc(lastTxt)}</span>${c.unread ? `<span class="ch-badge">${c.unread}</span>` : ''}</div>
        <div>${c.group ? '<span class="role-chip grp">Group</span>' : `<span class="role-chip">${esc(ROLE(p.role || ''))}</span>`}</div></div></div>`;
    }).join('') || `<div class="cp-empty small"><p>No chats yet.</p><button class="btn btn-secondary btn-sm" id="ch-new2">＋ Start a chat</button></div>`;
    $$('[data-conv]', box).forEach((e) => e.onclick = () => App.go('#messages/' + encodeURIComponent(e.dataset.conv)));
    const n2 = $('#ch-new2'); if (n2) n2.onclick = newChat;
  }
  async function drawConv() {
    const pane = $('#chat-pane'); if (!pane || !S.open) return;
    const convId = S.open, isGrp = /^grp:/.test(convId);
    const other = isGrp ? null : personFor(convId.slice(3).split('|').find((x) => x !== me()));
    const q = (await outbox()).filter((m) => m.convId === convId);
    const msgs = (S.msgs[convId] || []).concat(q.filter((m) => !(S.msgs[convId] || []).find((x) => x.msgId === m.msgId)).map((m) => Object.assign({ fromId: App.user.userId, fromName: App.user.name, sentAt: m.deviceTs, pending: true }, m)));
    const otherRead = S.otherRead[convId] || '';
    let html = '', lastDay = '', lastFrom = '';
    msgs.forEach((m) => {
      const d = dayLabel(m.sentAt); if (d !== lastDay) { html += `<div class="day-sep"><span>${d}</span></div>`; lastDay = d; lastFrom = ''; }
      const mine = m.fromId.toLowerCase() === me();
      const tick = !mine ? '' : m.status === 'failed' ? `<span class="tick fail" title="${esc(m.error || '')}">⚠ not sent</span>` : m.pending ? '<span class="tick wait">⏱</span>' : (!isGrp && otherRead && otherRead >= m.sentAt) ? '<span class="tick seen">✓✓</span>' : '<span class="tick">✓</span>';
      const who = isGrp && !mine && lastFrom !== m.fromId ? `<div class="b-from">${esc(m.fromName)}</div>` : '';
      html += `<div class="b-row ${mine ? 'me' : 'them'}"><div class="bubble ${mine ? 'me' : 'them'} ${m.photo ? 'photo' : ''}">${who}${m.photo ? `<img src="${m.photo}" alt="Photo" data-zoom>` : ''}${m.text ? `<div class="b-text">${linkify(m.text)}</div>` : ''}<div class="b-meta">${when(m.sentAt)} ${tick}</div></div></div>`;
      lastFrom = m.fromId;
    });
    const head = isGrp
      ? `<div class="ch-av grp-ic">👥</div><div class="cp-who"><b>${esc(convTitle(convId))}</b><div class="small muted">Everyone in this cluster</div></div>`
      : `<div class="ch-av">${avatar(other)}${other.online ? '<i class="on-dot"></i>' : ''}</div><div class="cp-who"><b>${esc(other.name)}</b><div class="small"><span class="role-chip">${esc(ROLE(other.role || ''))}</span> <span class="muted">${esc(other.area || '')}</span> · ${seenText(other)}</div></div>
         <div class="cp-acts">${other.phone ? '<button class="icon-btn call" id="cp-call" title="Call">📞</button>' : ''}<button class="icon-btn" id="cp-info" title="Profile">ⓘ</button></div>`;
    pane.innerHTML = `<div class="cp-head"><button class="btn btn-ghost btn-sm cp-back" id="cp-back" aria-label="Back">‹</button>${head}</div>
      ${App.online ? '' : '<div class="offline-bar">You are offline – new messages wait on this phone and are sent when you reconnect.</div>'}
      <div class="cp-body" id="cp-body">${html || '<div class="cp-empty small"><p>Say hello 👋</p></div>'}</div>
      <div class="cp-compose"><label class="icon-btn" title="Send a photo"><input type="file" accept="image/*" id="cp-photo" hidden>📷</label>
        <textarea class="form-input" id="cp-in" rows="1" placeholder="Type a message…" maxlength="2000"></textarea><button class="btn btn-primary" id="cp-send">Send</button></div>`;
    const body = $('#cp-body', pane); body.scrollTop = body.scrollHeight;
    $('#cp-back', pane).onclick = () => App.go('#messages');
    if ($('#cp-call', pane)) $('#cp-call', pane).onclick = () => profile(other);
    if ($('#cp-info', pane)) $('#cp-info', pane).onclick = () => profile(other);
    const inp = $('#cp-in', pane);
    const go = () => { const t = inp.value; inp.value = ''; send(convId, t); };
    $('#cp-send', pane).onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
    $('#cp-photo', pane).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { send(convId, inp.value, await shrink(f)); inp.value = ''; } catch (err) { toast(err.message, 'error'); } };
    $$('[data-zoom]', pane).forEach((im) => im.onclick = () => modal({ title: 'Photo', wide: true, body: `<img src="${im.src}" style="width:100%;border-radius:12px">` }));
    $$('.tick.fail', pane).forEach((t) => t.onclick = async () => { const q2 = await outbox(); q2.forEach((x) => { if (x.convId === convId && x.status === 'failed') { x.status = 'waiting'; } }); await saveOutbox(q2); poll(true); });
  }
  /** Photo for a chat: max 640 px JPEG, small enough for one sheet cell (< 46,000 characters). */
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error('Could not read the photo'));
      r.onload = () => { const im = new Image(); im.onerror = () => reject(new Error('That file is not a photo this phone can open'));
        im.onload = () => { let S2 = 640, q = 0.7, url = '';
          for (let i = 0; i < 8; i++) {
            const k = Math.min(1, S2 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
            c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            url = c.toDataURL('image/jpeg', q); if (url.length < 46000) return resolve(url);
            if (q > 0.45) q -= 0.1; else S2 = Math.round(S2 * 0.8);
          }
          resolve(url);
        };
        im.src = r.result; };
      r.readAsDataURL(file);
    });
  }

  // ---------------------------------------------------------------------------
  // Profile sheet with call buttons, new chat picker
  // ---------------------------------------------------------------------------
  function profile(p) {
    const ph = p.phone || '', i = intl(ph);
    modal({ title: '', body: `<div class="pf">${avatar(p, 'avatar-xl')}<h3>${esc(p.name)}</h3><div><span class="role-chip">${esc(ROLE(p.role || ''))}</span> <span class="small muted">${esc(p.area || '')}</span></div>
      <div class="small">${seenText(p)}</div>
      ${ph ? `<div class="phone">📱 ${esc(ph)}</div>
      <div class="pf-acts"><a class="pf-call" href="tel:${esc(ph)}">📞 Call</a><a class="pf-sms" href="sms:${esc(ph)}">✉️ Text (SMS)</a>
        <a class="pf-viber" href="viber://chat?number=%2B${esc(i)}">Viber</a><a class="pf-wa" href="https://wa.me/${esc(i)}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="pf-msg" href="#messages/${encodeURIComponent(dmId(App.user.userId, p.userId))}" data-close>💬 Message in Harvest OMS</a></div>
      <div class="pf-note">📞 Call and SMS use your phone's own dialer – they work even without mobile data. Normal rates apply.</div>`
      : `<p class="muted small" style="margin:14px 0">No mobile number yet. ${esc(p.name.split(' ')[0])} can add it in Settings → Account.</p>
      <div class="pf-acts"><a class="pf-msg" href="#messages/${encodeURIComponent(dmId(App.user.userId, p.userId))}" data-close>💬 Message in Harvest OMS</a></div>`}</div>`,
      actions: [] });
    $$('[data-close]').forEach((a) => a.addEventListener('click', () => { const m = a.closest('.modal-backdrop'); if (m) setTimeout(() => m.remove(), 0); document.body.classList.remove('modal-open'); }));
  }
  async function newChat() {
    const c = await contacts(true);
    const groupOf = (p) => ['Administrator', 'Management'].includes(p.role) ? 'Management' : ['Supervisor', 'HarvestOfficer'].includes(p.role) ? 'Supervisors & Harvest Officers' : 'Field team';
    const order = ['Supervisors & Harvest Officers', 'Management', 'Field team'];
    const groups = {}; c.people.forEach((p) => (groups[groupOf(p)] = groups[groupOf(p)] || []).push(p));
    const item = (p) => `<div class="np-item" data-to="${esc(p.userId)}">${avatar(p)}<div class="np-main"><b>${esc(p.name)}</b><div class="small muted">${esc(ROLE(p.role))} · ${esc(p.area || '')}</div></div>${p.phone ? `<button class="icon-btn call" data-call="${esc(p.userId)}" title="Call">📞</button>` : ''}</div>`;
    const m = modal({ title: 'New message', body: `<input class="form-input" id="np-q" placeholder="Search name or ID">
      <div id="np-list">${c.groups.length ? `<div class="np-group">Groups</div>${c.groups.map((g) => `<div class="np-item" data-grp="${esc(g.convId)}"><div class="user-avatar grp-ic">👥</div><div class="np-main"><b>${esc(g.name)}</b><div class="small muted">${g.members} people</div></div></div>`).join('')}` : ''}
      ${order.filter((k) => groups[k]).map((k) => `<div class="np-group">${k}</div>${groups[k].sort((a, b) => a.name.localeCompare(b.name)).map(item).join('')}`).join('')}</div>
      <p class="small muted" style="margin-top:10px">You can message people in your own area, your supervisor / Harvest Officer and management.</p>`, actions: [{ label: 'Close' }] });
    const close = () => { m.close(); };
    $$('[data-to]', m.el).forEach((e) => e.onclick = (ev) => { if (ev.target.closest('[data-call]')) return; close(); App.go('#messages/' + encodeURIComponent(dmId(App.user.userId, e.dataset.to))); });
    $$('[data-grp]', m.el).forEach((e) => e.onclick = () => { close(); App.go('#messages/' + encodeURIComponent(e.dataset.grp)); });
    $$('[data-call]', m.el).forEach((b) => b.onclick = () => profile(c.people.find((p) => p.userId === b.dataset.call)));
    $('#np-q', m.el).oninput = (e) => { const q = e.target.value.toLowerCase(); $$('.np-item', m.el).forEach((x) => x.classList.toggle('hidden', q && !x.textContent.toLowerCase().includes(q))); };
  }

  // ---------------------------------------------------------------------------
  // Push notifications (Firebase Cloud Messaging)
  // ---------------------------------------------------------------------------
  const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
  function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the notification service – check the connection')); document.head.appendChild(s); }); }
  const isiOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const pushState = {
    supported: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    on: () => { try { return !!localStorage.getItem('harvest.pushToken') && Notification.permission === 'granted'; } catch (e) { return false; } }
  };
  async function messaging(cfg) {
    await loadScript(FB + 'firebase-app-compat.js'); await loadScript(FB + 'firebase-messaging-compat.js');
    if (!firebase.apps.length) firebase.initializeApp(cfg.firebase);
    return firebase.messaging();
  }
  async function enablePush() {
    if (!pushState.supported()) throw new Error(isiOS() && !standalone() ? 'On iPhone: tap Share → Add to Home Screen, open Harvest OMS from the Home Screen, then turn notifications on.' : 'This browser cannot show notifications.');
    if (!App.online) throw new Error('Turning on notifications needs a connection.');
    const cfg = await HarvestAPI.call('getPushConfig', {});
    if (!cfg.enabled) throw new Error('Notifications are not set up yet – an Administrator needs to finish Settings → Administration → Notifications.');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in the browser / phone settings for this site, then try again.');
    const msg = await messaging(cfg);
    const reg = await navigator.serviceWorker.ready;
    const token = await msg.getToken({ vapidKey: cfg.vapidKey, serviceWorkerRegistration: reg });
    if (!token) throw new Error('The phone did not give a notification token – try again.');
    await HarvestAPI.call('registerPush', { pushToken: token, platform: (navigator.userAgentData && navigator.userAgentData.platform) || (isiOS() ? 'iOS' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computer') });
    try { localStorage.setItem('harvest.pushToken', token); } catch (e) { /* ignore */ }
    return token;
  }
  async function disablePush() {
    let token = ''; try { token = localStorage.getItem('harvest.pushToken') || ''; localStorage.removeItem('harvest.pushToken'); } catch (e) { /* ignore */ }
    if (token && App.online) { try { await HarvestAPI.call('unregisterPush', { pushToken: token }); } catch (e) { /* ignore */ } }
    try { if (window.firebase && firebase.apps.length) await firebase.messaging().deleteToken(); } catch (e) { /* ignore */ }
  }
  async function pushHint() {
    const box = $('#push-hint'); if (!box || pushState.on()) return;
    try { if (localStorage.getItem('harvest.pushHintHidden')) return; } catch (e) { /* ignore */ }
    if (!App.online) return;
    let cfg; try { cfg = await HarvestAPI.call('getPushConfig', {}); } catch (e) { return; }
    if (!cfg.enabled || !pushState.supported() || Notification.permission === 'denied') return;
    box.innerHTML = `<div class="push-hint">🔔 Get notified when a message arrives, even when the app is closed. <button class="btn btn-primary btn-sm" id="ph-on">Turn on</button> <button class="btn btn-ghost btn-sm" id="ph-x">Later</button></div>`;
    $('#ph-on', box).onclick = async () => { try { await enablePush(); toast('Notifications are on for this device', 'success'); box.innerHTML = ''; } catch (e) { toast(e.message, 'error'); } };
    $('#ph-x', box).onclick = () => { try { localStorage.setItem('harvest.pushHintHidden', '1'); } catch (e) { /* ignore */ } box.innerHTML = ''; };
  }
  /** Settings card: works for every user. */
  function settingsCard() {
    const on = pushState.on();
    const ios = isiOS() && !standalone();
    return `<div class="card" id="notif-card"><div class="card-header"><h3 class="card-title">🔔 Notifications</h3><span class="small ${on ? 'text-ok' : 'muted'}">${on ? '● On for this device' : 'Off on this device'}</span></div>
      <p class="small muted">Get a notification with sound for new messages${['Supervisor', 'HarvestOfficer', 'Administrator', 'Management'].includes(App.user.role) ? ', new discrepancies and requests waiting for review' : ''} – even when the app is closed.</p>
      ${ios ? '<div class="banner banner-info small">iPhone: first tap <b>Share → Add to Home Screen</b>, open Harvest OMS from the Home Screen, then turn notifications on here.</div>' : ''}
      <div class="btn-row">${on ? '<button class="btn btn-secondary" id="nt-test">Send me a test</button><button class="btn btn-ghost" id="nt-off">Turn off</button>' : '<button class="btn btn-primary" id="nt-on">🔔 Turn on notifications</button>'}</div>
      <details class="small mt"><summary>Not getting notifications?</summary><ul class="small">
        <li>Allow notifications for this app in the phone's settings.</li><li>Xiaomi / Oppo / Vivo / Realme: Settings → Battery → set <b>Chrome</b> (or Harvest OMS) to <b>No restrictions</b>, and allow <b>Autostart</b>.</li>
        <li>Notifications need mobile data or Wi-Fi; they arrive as soon as the phone is back online.</li></ul></details></div>`;
  }
  function wireSettings(root, rerender) {
    const on = $('#nt-on', root), off = $('#nt-off', root), test = $('#nt-test', root);
    if (on) on.onclick = async () => { on.disabled = true; try { await enablePush(); toast('Notifications are on for this device', 'success'); rerender(); } catch (e) { toast(e.message, 'error'); on.disabled = false; } };
    if (off) off.onclick = async () => { await disablePush(); toast('Notifications turned off on this device', 'info'); rerender(); };
    if (test) test.onclick = async () => { try { const r = await HarvestAPI.call('testAlert', { channel: 'push' }); toast(r.sent ? 'Test sent – it should arrive in a few seconds' : 'Nothing was sent – turn notifications off and on again', r.sent ? 'success' : 'warn'); } catch (e) { toast(e.message, 'error'); } };
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------
  function start() {
    const hb = $('#hdr-msg'); if (hb) hb.onclick = () => App.go('#messages');
    poll(true).then(schedule);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && App.state.session) { poll(); schedule(); } else schedule(); });
  window.addEventListener('online', () => setTimeout(() => { poll(true); schedule(); }, 2000));
  window.addEventListener('hashchange', () => { if (App.currentRoute().name !== 'messages') S.open = null; schedule(); });
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (ev) => {
    const d = ev.data || {};
    if (d.type === 'PUSH') { S.v = ''; poll(true); }
    if (d.type === 'OPEN' && d.link) App.go(d.link);
  });
  App.messages = { start, poll, badges, settingsCard, wireSettings, enablePush, disablePush, profile, state: S };
})();
