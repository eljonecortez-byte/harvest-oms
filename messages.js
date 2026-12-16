/* Harvest OMS – Messages, tap-to-call and push notifications
 * - Chats: direct (inside each person's area) and group chats that users make themselves, choosing who is inside. Rules are enforced on the server.
 * - The list shows everyone you can reach, with a 📞 call and 💬 chat button on each row.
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
  function groupFor(convId) { return S.contacts && (S.contacts.groups || []).find((x) => x.convId.toUpperCase() === String(convId).toUpperCase()); }
  function convTitle(convId) {
    if (/^grp:/.test(convId)) {
      const g = groupFor(convId) || (S.convs || []).find((x) => x.convId === convId && x.group);
      return g ? (g.name || (g.group && g.group.name)) : 'Group chat';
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
        if (r.groups && S.contacts) { S.contacts.groups = r.groups; HarvestDB.setConfig('msgContacts', S.contacts); }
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
  const FILTERS = [
    ['all', 'All', () => true],
    ['unread', 'Unread', (r) => r.unread > 0],
    ['sup', 'Supervisors', (r) => r.p && r.p.role === 'Supervisor'],
    ['off', 'Officers', (r) => r.p && r.p.role === 'HarvestOfficer'],
    ['mgt', 'Management', (r) => r.p && ['Administrator', 'Management'].includes(r.p.role)],
    ['field', 'Field team', (r) => r.p && ['FieldPersonnel', 'Tapper', 'Caretaker'].includes(r.p.role)],
    ['grp', 'Group chats', (r) => !!r.g]
  ];
  App.routes.messages = async (arg) => {
    S.open = arg || null;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="msg-layout ${S.open ? 'in-chat' : ''}" id="msg-layout">
      <aside class="ch-list mc-panel"><div class="mc-head"><div><h3>💬 Messages &amp; Calls</h3><div class="mc-sub">People and group chats</div></div>
          <button class="mc-newgrp" id="ch-newgrp" title="Make a group chat">👥＋ Group</button></div>
        <div id="push-hint"></div>
        <div class="mc-chips" id="mc-chips"></div>
        <div class="mc-search"><span>🔍</span><input id="ch-q" placeholder="Search name or role" autocomplete="off"></div>
        <div class="ch-items mc-items" id="ch-items"><div class="mc-empty">Loading…</div></div></aside>
      <section class="chat-pane card" id="chat-pane"><div class="cp-empty"><div>💬</div><p>Tap <b>💬</b> to chat or <b>📞</b> to call.<br>Make your own group with <b>👥＋ Group</b>.</p></div></section></div>`;
    setTimeout(async () => {
      $('#ch-newgrp', wrap).onclick = () => groupEditor();
      $('#ch-q', wrap).oninput = () => drawList();
      if (!S.convs) { const c = await HarvestDB.getConfig('msgConvs', null); if (c) { S.convs = c.convs; S.unread = c.unread; } }
      await contacts(true);
      drawList(); pushHint();
      if (S.open) loadConv(S.open);
      await poll(true); schedule();
    }, 0);
    return wrap;
  };
  /** One row per person you can reach and per group you are in; chats with messages first (newest on top), then A–Z. */
  function rows() {
    const byConv = {}; (S.convs || []).forEach((c) => { byConv[c.convId.toUpperCase()] = c; });
    const out = [], seen = {};
    (S.contacts ? S.contacts.people : []).forEach((p) => {
      const id = dmId(me(), p.userId), c = byConv[id.toUpperCase()]; seen[id.toUpperCase()] = 1;
      out.push({ id, p: c && c.with ? Object.assign({}, p, c.with) : p, last: c && c.last, unread: c ? c.unread : 0 });
    });
    (S.contacts ? S.contacts.groups || [] : []).forEach((g) => { const c = byConv[g.convId.toUpperCase()]; seen[g.convId.toUpperCase()] = 1; out.push({ id: g.convId, g, last: c && c.last, unread: c ? c.unread : 0 }); });
    (S.convs || []).forEach((c) => { if (!seen[c.convId.toUpperCase()] && c.with) out.push({ id: c.convId, p: c.with, last: c.last, unread: c.unread }); });   // older chats
    return out.sort((a, b) => (b.last ? b.last.sentAt : '').localeCompare(a.last ? a.last.sentAt : '') || (a.g ? 1 : 0) - (b.g ? 1 : 0) || (a.p || a.g).name.localeCompare((b.p || b.g).name));
  }
  function initials(n) { return App.initials ? App.initials(n) : String(n || '?').slice(0, 2).toUpperCase(); }
  function callBtn(p) {
    return p && p.phone ? `<a class="mc-btn mc-call" href="tel:${esc(p.phone)}" title="Call ${esc(p.name)} (${esc(p.phone)})" aria-label="Call">📞</a>`
      : `<button class="mc-btn mc-call off" data-nophone="${esc(p ? p.name : '')}" title="No mobile number yet" aria-label="No number">📞</button>`;
  }
  function drawList() {
    const box = $('#ch-items'); if (!box) return;
    const q = (($('#ch-q') || {}).value || '').toLowerCase().trim();
    const all = rows();
    const chips = $('#mc-chips');
    if (chips) {
      const shown = FILTERS.filter(([k, , f]) => k === 'all' || k === tab || all.some(f));
      if (!shown.find(([k]) => k === tab)) tab = 'all';
      chips.innerHTML = shown.map(([k, label, f]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${label}${k === 'unread' ? ` <b>${all.filter(f).length}</b>` : ''}</button>`).join('');
      $$('[data-tab]', chips).forEach((b) => b.onclick = () => { tab = b.dataset.tab; drawList(); });
    }
    const f = FILTERS.find(([k]) => k === tab)[2];
    const list = all.filter(f).filter((r) => !q || [r.p ? r.p.name : r.g.name, r.p ? ROLE(r.p.role) : 'group', r.p ? r.p.area : '', r.last ? r.last.text : ''].join(' ').toLowerCase().includes(q));
    box.innerHTML = list.map((r) => {
      const last = r.last;
      const prev = last ? (last.fromId === 'SYSTEM' ? '' : last.fromId.toLowerCase() === me() ? 'You: ' : r.g ? last.fromName.split(' ')[0] + ': ' : '') + (last.text || '📷 Photo') : '';
      if (r.g) {
        return `<div class="mc-row ${S.open === r.id ? 'active' : ''} ${r.unread ? 'unread' : ''}" data-conv="${esc(r.id)}"><div class="mc-av grp">👥</div>
          <div class="mc-main"><b>${esc(r.g.name)}</b><div class="mc-role">Group · ${r.g.members.length} people</div>${prev ? `<div class="mc-last">${esc(prev)}</div>` : ''}</div>
          ${r.unread ? `<span class="mc-badge">${r.unread}</span>` : ''}<button class="mc-btn mc-chat" data-chat="${esc(r.id)}" aria-label="Open chat">💬</button></div>`;
      }
      const p = r.p;
      return `<div class="mc-row ${S.open === r.id ? 'active' : ''} ${r.unread ? 'unread' : ''}" data-conv="${esc(r.id)}"><div class="mc-av">${p.avatar ? `<img src="${p.avatar}" alt="">` : esc(initials(p.name))}${p.online ? '<i class="on-dot"></i>' : ''}</div>
        <div class="mc-main"><b>${esc(p.name)}</b><div class="mc-role">${esc(ROLE(p.role || ''))}</div>${prev ? `<div class="mc-last">${esc(prev)}</div>` : ''}</div>
        ${r.unread ? `<span class="mc-badge">${r.unread}</span>` : ''}${callBtn(p)}<button class="mc-btn mc-chat" data-chat="${esc(r.id)}" aria-label="Chat with ${esc(p.name)}">💬</button></div>`;
    }).join('') || `<div class="mc-empty">${q ? 'No one matches “' + esc(q) + '”.' : tab === 'grp' ? 'No group chats yet.<br><button class="mc-newgrp" id="ch-newgrp2">👥＋ Make a group</button>' : 'No one to show here.'}</div>`;
    $$('[data-conv]', box).forEach((e) => e.onclick = (ev) => { if (ev.target.closest('.mc-call')) return; App.go('#messages/' + encodeURIComponent(e.dataset.conv)); });
    $$('[data-nophone]', box).forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); toast('No mobile number yet – ' + (b.dataset.nophone || '').split(' ')[0] + ' can add it in Settings → Account', 'info'); });
    const n2 = $('#ch-newgrp2'); if (n2) n2.onclick = () => groupEditor();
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
      if (m.fromId === 'SYSTEM') { html += `<div class="sys-msg"><span>${esc(m.text)}</span></div>`; lastFrom = ''; return; }
      const mine = m.fromId.toLowerCase() === me();
      const tick = !mine ? '' : m.status === 'failed' ? `<span class="tick fail" title="${esc(m.error || '')}">⚠ not sent</span>` : m.pending ? '<span class="tick wait">⏱</span>' : (!isGrp && otherRead && otherRead >= m.sentAt) ? '<span class="tick seen">✓✓</span>' : '<span class="tick">✓</span>';
      const who = isGrp && !mine && lastFrom !== m.fromId ? `<div class="b-from">${esc(m.fromName)}</div>` : '';
      html += `<div class="b-row ${mine ? 'me' : 'them'}"><div class="bubble ${mine ? 'me' : 'them'} ${m.photo ? 'photo' : ''}">${who}${m.photo ? `<img src="${m.photo}" alt="Photo" data-zoom>` : ''}${m.text ? `<div class="b-text">${linkify(m.text)}</div>` : ''}<div class="b-meta">${when(m.sentAt)} ${tick}</div></div></div>`;
      lastFrom = m.fromId;
    });
    const head = isGrp
      ? `<div class="ch-av grp-ic">👥</div><div class="cp-who"><b>${esc(convTitle(convId))}</b><div class="small muted cp-members">${esc(groupLine(convId))}</div></div>
         <div class="cp-acts"><button class="icon-btn" id="cp-ginfo" title="Group info and members">ⓘ</button></div>`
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
    if ($('#cp-ginfo', pane)) $('#cp-ginfo', pane).onclick = () => groupInfo(convId);
    if ($('.cp-members', pane)) $('.cp-members', pane).onclick = () => groupInfo(convId);
    const inp = $('#cp-in', pane);
    const go = () => { const t = inp.value; inp.value = ''; send(convId, t); };
    $('#cp-send', pane).onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
    $('#cp-photo', pane).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { send(convId, inp.value, await shrink(f)); inp.value = ''; } catch (err) { toast(err.message, 'error'); } };
    $$('[data-zoom]', pane).forEach((im) => im.onclick = () => modal({ title: 'Photo', wide: true, body: `<img src="${im.src}" style="width:100%;border-radius:12px">` }));
    $$('.tick.fail', pane).forEach((t) => t.onclick = async () => { const q2 = await outbox(); q2.forEach((x) => { if (x.convId === convId && x.status === 'failed') { x.status = 'waiting'; } }); await saveOutbox(q2); poll(true); });
  }
  function groupLine(convId) {
    const g = groupFor(convId); if (!g) return '';
    const names = g.members.filter((m) => m.userId.toLowerCase() !== me()).map((m) => m.name.split(' ')[0]);
    return 'You, ' + names.slice(0, 4).join(', ') + (names.length > 4 ? ' +' + (names.length - 4) + ' more' : '');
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
  /** Make a group chat (no ready-made groups): name it and tick the people to put inside. Also used to edit one. */
  async function groupEditor(convId) {
    const c = await contacts(true);
    const g = convId ? groupFor(convId) : null;
    const chosen = new Set(g ? g.members.map((m) => m.userId.toLowerCase()).filter((x) => x !== me()) : []);
    const people = c.people.slice();
    if (g) g.members.forEach((m) => { if (m.userId.toLowerCase() !== me() && !people.find((p) => p.userId.toLowerCase() === m.userId.toLowerCase())) people.push(m); });
    const groupOf = (p) => ['Administrator', 'Management'].includes(p.role) ? 'Management' : p.role === 'Supervisor' ? 'Supervisors' : p.role === 'HarvestOfficer' ? 'Harvest Officers' : 'Field team';
    const order = ['Supervisors', 'Harvest Officers', 'Management', 'Field team'], by = {};
    people.forEach((p) => (by[groupOf(p)] = by[groupOf(p)] || []).push(p));
    const item = (p) => { const id = p.userId.toLowerCase(); return `<label class="gp-item"><input type="checkbox" value="${esc(id)}" ${chosen.has(id) ? 'checked' : ''}>
      <div class="mc-av sm">${p.avatar ? `<img src="${p.avatar}" alt="">` : esc(initials(p.name))}</div><div class="gp-main"><b>${esc(p.name)}</b><div class="small muted">${esc(ROLE(p.role))}${p.area ? ' · ' + esc(p.area) : ''}</div></div><i class="gp-tick">✓</i></label>`; };
    const m = modal({ title: g ? 'Edit group' : 'New group chat', body: `<div class="form-group"><label class="form-label">Group name</label><input class="form-input" id="gp-name" maxlength="60" placeholder="e.g. Cluster 3 tappers, Sap haulers Tuesday" value="${esc(g ? g.name : '')}"></div>
      <div class="gp-bar"><input class="form-input" id="gp-q" placeholder="🔍 Search name or role"><span class="gp-count" id="gp-count"></span></div>
      <div class="gp-chips">${order.filter((k) => by[k]).map((k) => `<button type="button" data-all="${k}">＋ All ${k}</button>`).join('')}</div>
      <div class="gp-list" id="gp-list">${order.filter((k) => by[k]).map((k) => `<div class="np-group" data-sec="${k}">${k}</div>${by[k].sort((a, b) => a.name.localeCompare(b.name)).map(item).join('')}`).join('')}</div>
      <p class="small muted" style="margin-top:8px">You can add the people you are allowed to message. ${g ? '' : 'You can add or remove people later.'}</p>`,
      actions: [{ label: 'Cancel' }, { label: g ? 'Save' : 'Make group', cls: 'btn-primary', onClick: async () => {
        const name = $('#gp-name', m.el).value.trim(), ids = $$('#gp-list input:checked', m.el).map((x) => x.value);
        if (!name) { toast('Give the group a name', 'warn'); $('#gp-name', m.el).focus(); return false; }
        if (!ids.length) { toast('Tick at least one person', 'warn'); return false; }
        if (!App.online) { toast('Making or changing a group needs a connection', 'warn'); return false; }
        try {
          const r = await HarvestAPI.call('saveChatGroup', { groupId: g ? g.groupId : '', name, members: ids }, { timeout: 30000 });
          const gs = S.contacts.groups || (S.contacts.groups = []); const i = gs.findIndex((x) => x.convId === r.group.convId); if (i >= 0) gs[i] = r.group; else gs.push(r.group);
          await HarvestDB.setConfig('msgContacts', S.contacts);
          toast(g ? 'Group saved' : 'Group “' + name + '” is ready', 'success');
          S.v = ''; App.go('#messages/' + encodeURIComponent(r.group.convId)); poll(true);
        } catch (e) { toast(e.message, 'error'); return false; }
      } }] });
    const count = () => { const n = $$('#gp-list input:checked', m.el).length; $('#gp-count', m.el).textContent = n ? n + ' chosen' : ''; };
    $$('#gp-list input', m.el).forEach((x) => x.onchange = count); count();
    $$('[data-all]', m.el).forEach((b) => b.onclick = () => { let el = $(`[data-sec="${b.dataset.all}"]`, m.el).nextElementSibling; while (el && el.classList.contains('gp-item')) { if (!el.classList.contains('hidden')) el.querySelector('input').checked = true; el = el.nextElementSibling; } count(); });
    $('#gp-q', m.el).oninput = (e) => { const q = e.target.value.toLowerCase(); $$('.gp-item', m.el).forEach((x) => x.classList.toggle('hidden', !!q && !x.textContent.toLowerCase().includes(q))); };
    if (!g) setTimeout(() => { const n = $('#gp-name', m.el); if (n) n.focus(); }, 50);
  }
  function groupInfo(convId) {
    const g = groupFor(convId); if (!g) return;
    const people = (S.contacts && S.contacts.people) || [];
    const mem = g.members.map((x) => Object.assign({}, x, people.find((p) => p.userId.toLowerCase() === x.userId.toLowerCase()) || {})).sort((a, b) => a.name.localeCompare(b.name));
    const m = modal({ title: '👥 ' + g.name, body: `<div class="small muted" style="margin-bottom:8px">${mem.length} people${g.createdBy ? ' · made by ' + esc((mem.find((x) => x.userId.toLowerCase() === g.createdBy) || { name: g.createdBy }).name) : ''}</div>
      <div class="gi-list">${mem.map((p) => `<div class="gi-item"><div class="mc-av sm">${p.avatar ? `<img src="${p.avatar}" alt="">` : esc(initials(p.name))}</div><div class="gp-main"><b>${esc(p.name)}${p.userId.toLowerCase() === me() ? ' (you)' : ''}</b><div class="small muted">${esc(ROLE(p.role))}</div></div>
        ${p.userId.toLowerCase() !== me() ? callBtn(p) : ''}</div>`).join('')}</div>
      <div class="btn-row" style="margin-top:14px">${g.canManage ? '<button class="btn btn-primary" id="gi-edit">✏️ Add / remove people, rename</button>' : ''}<button class="btn btn-secondary" id="gi-leave">Leave group</button>${g.canManage ? '<button class="btn btn-ghost text-bad" id="gi-del">Delete group</button>' : ''}</div>`, actions: [{ label: 'Close' }] });
    $$('[data-nophone]', m.el).forEach((b) => b.onclick = () => toast('No mobile number yet', 'info'));
    const e = $('#gi-edit', m.el); if (e) e.onclick = () => { m.close(); groupEditor(convId); };
    $('#gi-leave', m.el).onclick = async () => {
      if (!(await App.confirmBox('Leave group?', 'Leave “' + esc(g.name) + '”? You will stop getting its messages.', 'Leave'))) return;
      try { await HarvestAPI.call('leaveChatGroup', { groupId: g.groupId }); dropGroup(convId); m.close(); toast('You left the group', 'info'); } catch (er) { toast(er.message, 'error'); }
    };
    const d = $('#gi-del', m.el); if (d) d.onclick = async () => {
      if (!(await App.confirmBox('Delete group?', 'Delete “' + esc(g.name) + '” for everyone in it? The messages will no longer show.', 'Delete', 'btn-danger'))) return;
      try { await HarvestAPI.call('deleteChatGroup', { groupId: g.groupId }); dropGroup(convId); m.close(); toast('Group deleted', 'info'); } catch (er) { toast(er.message, 'error'); }
    };
  }
  async function dropGroup(convId) {
    if (S.contacts) { S.contacts.groups = (S.contacts.groups || []).filter((x) => x.convId !== convId); await HarvestDB.setConfig('msgContacts', S.contacts); }
    S.convs = (S.convs || []).filter((x) => x.convId !== convId); S.v = '';
    App.go('#messages'); poll(true);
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
  App.messages = { start, poll, badges, settingsCard, wireSettings, enablePush, disablePush, profile, groupEditor, state: S };
})();
