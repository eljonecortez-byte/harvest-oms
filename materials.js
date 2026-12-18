/**
 * Harvest OMS – Materials (materials.js)
 *  #material-validation : Inventory Custodian validates Material Requests (approve / edit qty / reject) with history,
 *                         allocation and stock checks; Allocations per field code + item
 *  #material-releasing  : approved requests → delivery date → delivered (waiting time) → received
 *  #inventory-check     : the Weekly Inventory count vs expected (last count + received − damaged ± transfers)
 *  #material-history    : everything about one item in one field
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, fmtDate, timeAgo } = App;
  const n0 = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '—' : Number(v).toLocaleString());
  const fd = (s) => (s ? esc(fmtDate(s)) : '<span class="am-mu">—</span>');
  const days = (n) => (n === null || n === undefined ? '—' : n === 0 ? 'today' : n + ' day' + (n === 1 ? '' : 's'));
  const P = () => App.perms || {};
  const canSee = () => P().inventory || P().review || P().management || (P().forms || []).includes('material_received');

  async function load(action, q, key) {
    if (navigator.onLine) {
      try { const data = await HarvestAPI.call(action, q || {}, { timeout: 60000 }); const at = new Date().toISOString(); await HarvestDB.setConfig(key, { data, at }); return { data, at, fresh: true }; }
      catch (e) { return Object.assign({ error: e.message }, (await HarvestDB.getConfig(key)) || {}); }
    }
    return Object.assign({ offline: true }, (await HarvestDB.getConfig(key)) || {});
  }
  const freshNote = (res) => (res.fresh ? `<span class="muted small">Updated ${timeAgo(res.at)}</span>` : `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – data from ${timeAgo(res.at)}</span>`);
  const notAvail = (res) => `<div class="card"><h3>Data not available</h3><p class="text-err">${esc(res.offline ? 'Offline and not loaded on this device before.' : res.error || '')}</p></div>`;
  const tile = (l, v, s, c, tab) => `<div class="am-tile ${tab ? 'click' : ''}" style="--c:${c}" ${tab ? `data-tab="${tab}"` : ''}><div class="am-tl">${l}</div><div class="am-tv">${v}</div><div class="am-ts">${s || ''}</div></div>`;
  const FLOW = [['material-request', '🧰 Material Request', 'supervisor'], ['material-validation', '✅ Validation', 'inventory custodian'], ['material-releasing', '🚚 Releasing', 'delivery date'], ['material-received', '📥 Material Received', 'supervisor confirms'], ['inventory-check', '📦 Weekly Inventory check', 'count vs expected']];
  function flowBar(on) {
    const forms = App.forms ? App.forms.routeMap() : {};
    const ok = (r) => (forms[r] ? (P().forms || []).includes(forms[r]) : canSee());
    return `<div class="am-flow">${FLOW.map(([r, l, s], i) => `${i ? '<span class="am-arr">➜</span>' : ''}${ok(r) ? `<a class="am-step ${r === on ? 'mt-on' : ''}" href="#${r}">` : '<span class="am-step">'}${l}<small>${s}</small>${ok(r) ? '</a>' : '</span>'}`).join('')}</div>`;
  }
  const histLink = (fc, it, label) => `<a class="mt-hl" href="#material-history/${encodeURIComponent(fc)}|${encodeURIComponent(it)}">${label || '🕘 History'}</a>`;
  const TAG = { new: ['mt-new', '🆕 New request'], repeat: ['mt-rep', '🔁 Repeat request'], over: ['mt-over', '⛔ Over allocation'] };
  const filterBar = (S, list, extra) => {
    const cl = [...new Set(list.map((r) => r.cluster).filter(Boolean))].sort(), fc = [...new Set(list.filter((r) => !S.cluster || r.cluster === S.cluster).map((r) => r.fieldCode))].sort();
    return `<div class="card sap-filters"><div class="filters">
      <select class="form-input" data-mf="cluster"><option value="">All clusters</option>${cl.map((x) => `<option ${S.cluster === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select class="form-input" data-mf="fieldCode"><option value="">All fields</option>${fc.map((x) => `<option ${S.fieldCode === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <input class="form-input" data-mq placeholder="🔍 Ref, item, requester" value="${esc(S.q || '')}">${extra || ''}</div></div>`;
  };
  const match = (S, r) => (!S.cluster || r.cluster === S.cluster) && (!S.fieldCode || r.fieldCode === S.fieldCode) &&
    (!S.q || [r.ref, r.itemName, r.item, r.by, r.requestedBy, r.fieldCode].join(' ').toLowerCase().includes(S.q.toLowerCase()));
  function wireFilters(root, S, redraw) {
    $$('[data-mf]', root).forEach((s) => s.onchange = () => { S[s.dataset.mf] = s.value || ''; if (s.dataset.mf === 'cluster') S.fieldCode = ''; redraw(true); });
    const q = $('[data-mq]', root); if (q) q.oninput = () => { S.q = q.value; redraw(false); };
  }

  // ===========================================================================
  // 1. Validation (Inventory Custodian)
  // ===========================================================================
  const VS = { tab: 'pending', cluster: '', fieldCode: '', q: '' };
  App.routes['material-validation'] = async (arg, isCurrent) => {
    if (!canSee()) return '<div class="card"><h3>Material validation is not available for your role</h3></div>';
    const root = document.createElement('div');
    root.innerHTML = `${flowBar('material-validation')}<div id="mv-body"><div class="loading-inline">Reading material requests…</div></div>`;
    setTimeout(async () => {
      const res = await load('getMaterialData', {}, 'matData');
      if (!isCurrent()) return;
      const body = $('#mv-body', root);
      if (!res.data) { body.innerHTML = notAvail(res); return; }
      drawValidation(body, res.data, res);
    }, 0);
    return root;
  };
  function drawValidation(body, d, res) {
    const R = d.requests, pend = R.filter((r) => r.phase === 'pending'), over = pend.filter((r) => r.check && r.check.tag === 'over');
    const month = new Date().toISOString().slice(0, 7);
    const doneM = R.filter((r) => r.validatedAt && r.validatedAt.slice(0, 7) === month), vd = doneM.filter((r) => r.validateDays !== null);
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">✅ Material Validation</h3>${freshNote(res)}</div>
      ${d.canValidate ? '' : '<div class="banner banner-info">View only – the Inventory Custodian approves, edits the quantity or rejects material requests.</div>'}
      <div class="am-tiles">
        ${tile('Waiting for validation', n0(pend.length), pend.length ? 'oldest ' + days(Math.max(...pend.map((r) => r.ageDays || 0))) : 'nothing waiting', '#E0A526', 'pending')}
        ${tile('Over allocation', n0(over.length), 'of the waiting requests', '#C0392B', 'pending')}
        ${tile('Approved this month', n0(doneM.filter((r) => r.status !== 'Rejected').length), vd.length ? 'avg ' + (Math.round(vd.reduce((a, r) => a + r.validateDays, 0) / vd.length * 10) / 10) + ' day(s) to validate' : '', '#2D8A5E', 'approved')}
        ${tile('Rejected this month', n0(doneM.filter((r) => r.status === 'Rejected').length), '', '#8A8F8C', 'rejected')}
        ${tile('Allocations set', n0(d.allocations.length), 'field + item', '#5B9BD5', 'alloc')}
        ${tile('Avg delivery → received', d.avgLeadDays === null ? '—' : d.avgLeadDays + ' d', 'from the delivery date', '#1B4332')}
      </div>
      <div class="chips-row mt-tabs">${[['pending', '⏳ Waiting (' + pend.length + ')'], ['approved', '✅ Validated'], ['rejected', '❌ Rejected'], ['alloc', '📐 Allocations']].map(([k, l]) => `<button class="seg ${VS.tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div id="mv-filt"></div><div id="mv-list"></div>`;
    $$('[data-tab]', body).forEach((b) => b.onclick = () => { VS.tab = b.dataset.tab; drawValidation(body, d, res); });
    const redraw = (full) => { if (full) $('#mv-filt', body).innerHTML = filterBar(VS, VS.tab === 'alloc' ? d.allocations : R); wireFilters($('#mv-filt', body), VS, redraw); list(); };
    const list = () => {
      const el = $('#mv-list', body);
      if (VS.tab === 'alloc') return drawAlloc(el, d);
      const rows = R.filter((r) => match(VS, r)).filter((r) => VS.tab === 'pending' ? r.phase === 'pending' : VS.tab === 'rejected' ? r.phase === 'rejected' : !['pending', 'rejected'].includes(r.phase));
      if (VS.tab === 'pending') rows.sort((a, b) => ((b.check && b.check.tag === 'over') - (a.check && a.check.tag === 'over')) || a.date.localeCompare(b.date));
      else rows.sort((a, b) => String(b.validatedAt || b.date).localeCompare(String(a.validatedAt || a.date)));
      if (!rows.length) { el.innerHTML = `<div class="empty-state"><span class="empty-state-icon">${VS.tab === 'pending' ? '🎉' : '📭'}</span><h3>${VS.tab === 'pending' ? 'No request waiting' : 'Nothing here'}</h3></div>`; return; }
      el.innerHTML = VS.tab === 'pending' ? rows.map((r) => reqCard(r, d)).join('') : doneTable(rows);
      $$('[data-approve]', el).forEach((b) => b.onclick = () => decide(b.dataset.approve, 'approve', el));
      $$('[data-reject]', el).forEach((b) => b.onclick = () => decide(b.dataset.reject, 'reject', el));
      $$('[data-sugg]', el).forEach((b) => b.onclick = () => { const i = $(`[data-qty="${b.dataset.sugg}"]`, el); i.value = b.dataset.v; i.dispatchEvent(new Event('input')); });
      $$('[data-qty]', el).forEach((i) => i.oninput = () => { const r = R.find((x) => x.txn === i.dataset.qty), c = r.check, q = Number(i.value) || 0, p = c.stock + c.open + q;
        const o = $(`[data-proj="${r.txn}"]`, el); if (o) { o.textContent = p + (c.allocation !== null ? ' / ' + c.allocation : ''); o.className = c.allocation !== null && p > c.allocation ? 'text-err' : 'text-ok'; } });
    };
    redraw(true);
  }
  function reqCard(r, d) {
    const c = r.check || { flags: [] }, t = TAG[c.tag] || TAG.new, overA = c.allocation !== null && c.projected > c.allocation;
    return `<div class="card mt-req ${c.tag === 'over' ? 'mt-req-over' : ''}">
      <div class="mt-rh"><div><b>${esc(r.ref || '—')}</b> <span class="mt-chip ${t[0]}">${t[1]}</span>${r.status === 'Needs Review' ? ' <span class="badge badge-amber">Needs Review</span>' : ''}
        <div class="muted small">${fd(r.date)} · ${days(r.ageDays)} waiting · ${esc(r.requestedBy || r.by)}${r.supervisor ? ' · Sup. ' + esc(r.supervisor) : ''}</div></div>
        <div class="mt-rq"><div class="mt-item">${esc(r.itemName)}</div><div class="muted small">${esc(r.cluster || '')} · ${esc(r.fieldCode)}${r.purpose ? ' · ' + esc(r.purpose) : ''}</div></div>
        <div class="mt-big">${n0(r.qty)}<small>requested</small></div></div>
      <div class="mt-check">
        <div><span>Allocation</span><b>${c.allocation === null ? '<span class="am-mu">not set</span>' : n0(c.allocation)}</b></div>
        <div><span>In the field now</span><b>${n0(c.stock)}</b><small>${c.lastCount ? 'counted wk of ' + fd(c.lastCount) : 'never counted'}</small></div>
        <div><span>Approved, not received</span><b>${n0(c.open)}</b></div>
        <div><span>After this request</span><b class="${overA ? 'text-err' : 'text-ok'}" data-proj="${esc(r.txn)}">${n0(c.projected)}${c.allocation !== null ? ' / ' + n0(c.allocation) : ''}</b></div>
        <div><span>Last request</span><b>${c.last ? days(c.last.days) + ' before' : 'none'}</b><small>${c.last ? esc(c.last.ref) + ' · ' + n0(c.last.qty) + ' · ' + esc(c.last.status) : 'first request for this item'}</small></div>
      </div>
      ${c.flags.length ? `<ul class="mt-flags">${c.flags.map((f) => `<li class="mt-f-${f.level}">${f.level === 'bad' ? '⛔' : f.level === 'warn' ? '⚠️' : 'ℹ️'} ${esc(f.text)}</li>`).join('')}</ul>` : ''}
      <div class="mt-act">${histLink(r.fieldCode, r.item)}
        ${d.canValidate ? `<label class="mt-ql">Approve qty <input type="number" min="1" step="1" class="form-input" data-qty="${esc(r.txn)}" value="${r.qty}"></label>
        ${c.allocation !== null && c.suggested !== r.qty ? `<button class="btn btn-ghost btn-sm" data-sugg="${esc(r.txn)}" data-v="${c.suggested}">Use ${c.suggested} (fits allocation)</button>` : ''}
        <input class="form-input mt-rem" data-rem="${esc(r.txn)}" placeholder="Remarks${overA ? ' (required – over allocation)' : ''}">
        <button class="btn btn-danger btn-sm" data-reject="${esc(r.txn)}">Reject</button><button class="btn btn-primary btn-sm" data-approve="${esc(r.txn)}">Approve</button>` : ''}</div>
    </div>`;
  }
  function doneTable(rows) {
    return `<div class="card"><div class="table-wrap"><table class="table mt-tbl"><thead><tr><th>Ref</th><th>Date</th><th>Field</th><th>Item</th><th>Requested</th><th>Approved</th><th>Validated</th><th>Remarks</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.ref)}</b></td><td>${fd(r.date)}</td><td>${esc(r.fieldCode)}<div class="muted small">${esc(r.cluster || '')}</div></td><td>${esc(r.itemName)}</td><td>${n0(r.qty)}</td>
        <td>${r.status === 'Rejected' ? '—' : n0(r.okQty)}${r.approvedQty !== null && r.approvedQty !== r.qty && r.status !== 'Rejected' ? ' <span class="mt-chip mt-rep">edited</span>' : ''}</td>
        <td>${fd(r.validatedAt)}<div class="muted small">${esc(r.validatedBy)}${r.validateDays !== null ? ' · ' + days(r.validateDays) : ''}</div></td><td class="small">${esc(r.remarks || '')}</td>
        <td>${phaseChip(r)}</td><td>${histLink(r.fieldCode, r.item, '🕘')}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  async function decide(txn, decision, el) {
    const qty = $(`[data-qty="${txn}"]`, el), rem = $(`[data-rem="${txn}"]`, el);
    const remarks = (rem && rem.value || '').trim();
    if (decision === 'reject' && !remarks) { toast('Write the reason for rejecting in Remarks', 'warn'); if (rem) rem.focus(); return; }
    App.loading(true, decision === 'approve' ? 'Approving…' : 'Rejecting…');
    try {
      const r = await HarvestAPI.call('validateMaterialRequest', { txnId: txn, decision, qty: qty ? Number(qty.value) : undefined, remarks });
      toast(decision === 'approve' ? `Approved ${r.approvedQty} – set the delivery date in Material Releasing` : 'Rejected', 'success');
      App.render();
    } catch (e) { toast(e.message, 'error', 7000); }
    finally { App.loading(false); }
  }
  function drawAlloc(el, d) {
    const rows = d.allocations.filter((a) => match(VS, a)).sort((a, b) => (a.cluster + a.fieldCode + a.itemName).localeCompare(b.cluster + b.fieldCode + b.itemName));
    const fields = App.mdScoped('fieldCodes'), items = App.mdList('itemCodes');
    el.innerHTML = `${d.canAllocate ? `<div class="card"><h3 class="card-title">Set an allocation</h3><p class="muted small">The most of an item a field should have (in the field + approved, not yet received). A request that would go over it is flagged. Leave the number empty to remove an allocation.</p>
      <div class="mt-alloc-form"><select class="form-input" id="al-fc"><option value="">Field code…</option>${fields.map((f) => `<option value="${esc(f.key)}">${esc(f.value)}</option>`).join('')}</select>
        <select class="form-input" id="al-it"><option value="">Item…</option>${items.map((i) => `<option value="${esc(i.key)}">${esc(i.value)}</option>`).join('')}</select>
        <input class="form-input" id="al-n" type="number" min="0" step="1" placeholder="Allocation"><input class="form-input" id="al-notes" placeholder="Notes (optional)">
        <label class="small"><input type="checkbox" id="al-all"> all fields of the selected cluster filter</label>
        <button class="btn btn-primary btn-sm" id="al-save">Save</button></div></div>` : ''}
      <div class="card"><div class="table-wrap"><table class="table mt-tbl"><thead><tr><th>Cluster</th><th>Field</th><th>Item</th><th>Allocation</th><th>In the field</th><th>Approved, not received</th><th>Room left</th><th>Notes</th><th>Updated</th><th></th></tr></thead><tbody>
      ${rows.map((a) => { const left = a.allocation - a.stock - a.open; return `<tr><td>${esc(a.cluster || '')}</td><td>${esc(a.fieldCode)}</td><td>${esc(a.itemName)}</td><td><b>${n0(a.allocation)}</b></td><td>${n0(a.stock)}</td><td>${n0(a.open)}</td>
        <td class="${left < 0 ? 'text-err' : 'text-ok'}"><b>${n0(left)}</b></td><td class="small">${esc(a.notes)}</td><td class="small">${esc(a.by)}<div class="muted">${a.at ? timeAgo(a.at) : ''}</div></td>
        <td>${d.canAllocate ? `<button class="btn btn-ghost btn-sm" data-edit="${esc(a.fieldCode)}|${esc(a.itemCode)}|${a.allocation}">Edit</button>` : ''} ${histLink(a.fieldCode, a.itemCode, '🕘')}</td></tr>`; }).join('') || '<tr><td colspan="10" class="muted">No allocations yet.</td></tr>'}</tbody></table></div></div>`;
    $$('[data-edit]', el).forEach((b) => b.onclick = () => { const [fc, it, n] = b.dataset.edit.split('|'); $('#al-fc', el).value = fc; $('#al-it', el).value = it; $('#al-n', el).value = n; $('#al-n', el).focus(); });
    const sv = $('#al-save', el);
    if (sv) sv.onclick = async () => {
      const it = $('#al-it', el).value, n = $('#al-n', el).value, notes = $('#al-notes', el).value;
      let fcs = [$('#al-fc', el).value].filter(Boolean);
      if ($('#al-all', el).checked) {
        if (!VS.cluster) return toast('Choose a cluster in the filter first', 'warn');
        const cl = App.mdList('clusters').find((c) => c.key === VS.cluster || c.value === VS.cluster);
        fcs = fields.filter((f) => [VS.cluster, cl && cl.key, cl && cl.value].includes(f.parent)).map((f) => f.key);
      }
      if (!fcs.length || !it) return toast('Choose the field code and the item', 'warn');
      try { const r = await HarvestAPI.call('saveMaterialAllocations', { rows: fcs.map((fc) => ({ fieldCode: fc, itemCode: it, allocation: n, notes })) }); toast(`Saved ${r.saved} allocation(s)`, 'success'); App.render(); }
      catch (e) { toast(e.message, 'error', 6000); }
    };
  }

  // ===========================================================================
  // 2. Releasing (delivery date → delivered → received)
  // ===========================================================================
  const RS = { cluster: '', fieldCode: '', q: '', recentDays: 30 };
  const PH = { approved: ['mt-ph-a', 'Approved – no delivery date'], scheduled: ['mt-ph-s', 'Scheduled'], delivered: ['mt-ph-d', 'Delivered – waiting receipt'], received: ['mt-ph-r', 'Received'], pending: ['mt-ph-p', 'Waiting validation'], rejected: ['mt-ph-x', 'Rejected'] };
  function phaseChip(r) { const p = PH[r.phase] || ['', r.phase]; return `<span class="mt-chip ${p[0]}">${r.status === 'Partially Received' ? 'Partially received' : p[1]}</span>`; }
  App.routes['material-releasing'] = async (arg, isCurrent) => {
    if (!canSee()) return '<div class="card"><h3>Material releasing is not available for your role</h3></div>';
    const root = document.createElement('div');
    root.innerHTML = `${flowBar('material-releasing')}<div id="mr-body"><div class="loading-inline">Reading releases…</div></div>`;
    setTimeout(async () => {
      const res = await load('getMaterialData', {}, 'matData');
      if (!isCurrent()) return;
      const body = $('#mr-body', root);
      if (!res.data) { body.innerHTML = notAvail(res); return; }
      drawReleasing(body, res.data, res);
    }, 0);
    return root;
  };
  function drawReleasing(body, d, res) {
    const R = d.requests, today = d.today, cut = new Date(Date.parse(today) - RS.recentDays * 86400000).toISOString().slice(0, 10);
    const canRecv = (P().forms || []).includes('material_received');
    const col = (k) => R.filter((r) => match(RS, r) && (k === 'received' ? r.phase === 'received' && (r.receivedAt || r.date) >= cut : r.phase === k));
    const partial = R.filter((r) => match(RS, r) && r.status === 'Partially Received');
    const cols = [['approved', '🗓️ Set delivery date', 'Approved by the custodian'], ['scheduled', '🚚 Scheduled', 'Delivery date ahead'], ['delivered', '⏱️ Delivered – waiting receipt', 'Counting days since the delivery date'], ['received', '📥 Received', `Last ${RS.recentDays} days`]];
    const card = (r) => {
      const left = Math.max(0, r.okQty - r.receivedQty), late = r.phase === 'delivered' && r.waitDays > 3;
      const until = r.phase === 'scheduled' ? Math.round((Date.parse(r.deliveryDate) - Date.parse(today)) / 86400000) : null;
      return `<div class="mt-card ${late ? 'mt-late' : ''}"><div class="mt-ch"><b>${esc(r.ref)}</b>${phaseChip(r)}</div>
        <div class="mt-item">${esc(r.itemName)} <b>× ${n0(r.phase === 'received' ? r.receivedQty : left)}</b>${r.approvedQty !== null && r.approvedQty !== r.qty ? ` <span class="muted small">(req. ${r.qty})</span>` : ''}</div>
        <div class="muted small">${esc(r.cluster || '')} · ${esc(r.fieldCode)} · ${esc(r.requestedBy || r.by)}</div>
        <div class="mt-time">${r.phase === 'approved' ? `Approved ${fd(r.validatedAt)}` : r.phase === 'scheduled' ? `Delivery ${fd(r.deliveryDate)} · in ${days(until)}` : r.phase === 'delivered' ? `Delivered ${fd(r.deliveryDate)} · <b class="${late ? 'text-err' : ''}">${days(r.waitDays)} waiting</b>` : `Received ${fd(r.receivedAt)}${r.leadDays !== null ? ` · <b>${days(r.leadDays)}</b> after delivery` : ''}${r.status === 'Partially Received' ? ` · <span class="text-err">${n0(r.okQty - r.receivedQty)} short</span>` : ''}`}</div>
        <div class="mt-cact">${d.canValidate && ['approved', 'scheduled', 'delivered'].includes(r.phase) ? `<input type="date" class="form-input" data-dd="${esc(r.txn)}" value="${esc(r.deliveryDate || today)}" min="${esc(r.date)}"><button class="btn btn-secondary btn-sm" data-setdd="${esc(r.txn)}">${r.deliveryDate ? 'Move' : 'Set date'}</button>` : ''}
          ${canRecv && (['scheduled', 'delivered'].includes(r.phase) || r.status === 'Partially Received' || r.phase === 'approved') ? `<button class="btn btn-primary btn-sm" data-recv="${esc(r.txn)}">📥 Confirm received</button>` : ''}
          ${histLink(r.fieldCode, r.item, '🕘')}</div></div>`;
    };
    const all = R.filter((r) => match(RS, r));
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">🚚 Material Releasing</h3>${freshNote(res)}</div>
      <div class="am-tiles">
        ${tile('No delivery date yet', n0(col('approved').length), 'approved requests', '#E0A526')}
        ${tile('Scheduled', n0(col('scheduled').length), 'delivery date ahead', '#5B9BD5')}
        ${tile('Waiting receipt', n0(col('delivered').length), (() => { const w = col('delivered'); return w.length ? 'longest ' + days(Math.max(...w.map((r) => r.waitDays))) : 'none'; })(), '#C0392B')}
        ${tile('Partially received', n0(partial.length), 'short deliveries', '#A0693F')}
        ${tile('Received', n0(col('received').length), 'last ' + RS.recentDays + ' days', '#2D8A5E')}
        ${tile('Avg delivery → received', d.avgLeadDays === null ? '—' : d.avgLeadDays + ' d', 'all received', '#1B4332')}
      </div>
      <div id="mr-filt">${filterBar(RS, all.length ? all : R)}</div>
      ${canRecv ? '<p class="muted small">When the materials arrive, tap <b>Confirm received</b> – it opens the Material Received form filled in for that request. Count what arrived and any damaged.</p>' : ''}
      <div class="mt-board">${cols.map(([k, l, s]) => { const list = col(k); return `<div class="mt-col"><div class="mt-colh"><b>${l}</b> <span class="badge badge-gray">${list.length}</span><div class="muted small">${s}</div></div>${list.map(card).join('') || '<div class="muted small mt-empty">Nothing here</div>'}</div>`; }).join('')}</div>`;
    wireFilters($('#mr-filt', body), RS, () => drawReleasing(body, d, res));
    $$('[data-setdd]', body).forEach((b) => b.onclick = async () => {
      const v = $(`[data-dd="${b.dataset.setdd}"]`, body).value;
      try { await HarvestAPI.call('setMaterialDelivery', { txnId: b.dataset.setdd, date: v }); toast('Delivery date set – the supervisor is notified', 'success'); App.render(); } catch (e) { toast(e.message, 'error', 6000); }
    });
    $$('[data-recv]', body).forEach((b) => b.onclick = () => {
      const r = R.find((x) => x.txn === b.dataset.recv);
      App.state.prefill = { type: 'material_received', values: { requestTxn: r.txn, cluster: r.cluster, fieldCode: r.fieldCode, itemCode: r.item, receivedQty: Math.max(0, r.okQty - r.receivedQty), damagedQty: 0, supervisor: r.supervisor } };
      App.go('#material-received');
    });
  }

  // ===========================================================================
  // 3. Weekly inventory check
  // ===========================================================================
  const IS = { week: '', cluster: '', fieldCode: '', q: '', tab: 'all' };
  const IST = { ok: ['mt-ok', '✓ Matches'], missing: ['mt-miss', '⛔ Missing'], extra: ['mt-extra', '⚠ Extra'], 'not counted': ['mt-nc', '⏳ Not counted'], first: ['mt-first', '🆕 First count'] };
  App.routes['inventory-check'] = async (arg, isCurrent) => {
    if (!canSee()) return '<div class="card"><h3>The inventory check is not available for your role</h3></div>';
    const root = document.createElement('div');
    root.innerHTML = `${flowBar('inventory-check')}<div id="ic-body"><div class="loading-inline">Checking the weekly counts…</div></div>`;
    setTimeout(async () => {
      const res = await load('getInventoryCheck', { week: IS.week }, 'invCheck:' + IS.week);
      if (!isCurrent()) return;
      const body = $('#ic-body', root);
      if (!res.data) { body.innerHTML = notAvail(res); return; }
      drawCheck(body, res.data, res);
    }, 0);
    return root;
  };
  function drawCheck(body, d, res) {
    const rows = d.rows.filter((r) => match(IS, r)), S = {}; rows.forEach((r) => { S[r.status] = (S[r.status] || 0) + 1; });
    const shown = rows.filter((r) => IS.tab === 'all' || r.status === IS.tab || (IS.tab === 'flag' && ['missing', 'extra'].includes(r.status)));
    const wkSel = `<select class="form-input" id="ic-week">${d.weeks.map((w) => `<option value="${w.from}" ${w.from === d.week.from ? 'selected' : ''}>Week ${w.no} · ${esc(fmtDate(w.from))}</option>`).join('')}</select>`;
    const mv = (r) => [r.received ? `<span class="text-ok">+${r.received} recv</span>` : '', r.in ? `<span class="text-ok">+${r.in} in</span>` : '', r.damaged ? `<span class="text-err">−${r.damaged} dmg</span>` : '', r.out ? `<span class="text-err">−${r.out} out</span>` : ''].filter(Boolean).join(' ') || '<span class="am-mu">none</span>';
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">📦 Weekly Inventory check · Week ${d.week.no}</h3>${freshNote(res)}</div>
      <div class="am-tiles">
        ${tile('Field items', n0(rows.length), fmtDate(d.week.from) + ' – ' + fmtDate(d.week.to), '#1B4332', 'all')}
        ${tile('Matches', n0(S.ok || 0), 'count = expected', '#2D8A5E', 'ok')}
        ${tile('Missing', n0(S.missing || 0), 'fewer than expected', '#C0392B', 'missing')}
        ${tile('Extra', n0(S.extra || 0), 'more than expected', '#E0A526', 'extra')}
        ${tile('Not counted', n0(S['not counted'] || 0), 'no Weekly Inventory this week', '#8A8F8C', 'not counted')}
        ${tile('First count', n0(S.first || 0), 'starting point', '#5B9BD5', 'first')}
      </div>
      <div id="ic-filt">${filterBar(IS, d.rows, wkSel)}</div>
      <div class="card"><p class="muted small">Expected = last count (usable) + received (less damaged on arrival) + moved in − damage reports − moved out, from the week after the last count up to the end of this week. Lines with a status like Damaged / Missing / For Repair are not counted as usable. A mismatch is flagged in the Discrepancy Center when the Weekly Inventory is submitted.</p>
      <div class="table-wrap"><table class="table mt-tbl"><thead><tr><th>Field</th><th>Item</th><th>Last count</th><th>Movements</th><th>Expected</th><th>Counted</th><th>Not usable</th><th>Diff</th><th>Status</th><th></th></tr></thead><tbody>
      ${shown.map((r) => `<tr class="${['missing', 'extra'].includes(r.status) ? 'mt-row-flag' : ''}"><td><b>${esc(r.fieldCode)}</b><div class="muted small">${esc(r.cluster || '')}</div></td><td>${esc(r.itemName)}${r.allocation !== null ? `<div class="muted small">alloc. ${r.allocation}</div>` : ''}</td>
        <td>${r.prevWeek ? `${n0(r.prevUsable)} <span class="muted small">wk ${r.prevWeekNo}</span>` : '<span class="am-mu">—</span>'}</td><td class="small">${mv(r)}</td><td><b>${r.status === 'first' ? '—' : n0(r.expected)}</b></td>
        <td>${r.counted === null ? '<span class="am-mu">—</span>' : `<b>${n0(r.counted)}</b>`}${r.lines.length ? `<div class="muted small">${r.lines.map((l) => esc(l.ref)).join(', ')}</div>` : ''}</td>
        <td>${r.countedBad ? `<span class="text-err">${n0(r.countedBad)}</span>` : '<span class="am-mu">0</span>'}</td>
        <td>${r.diff === null ? '' : `<b class="${r.diff < 0 ? 'text-err' : r.diff > 0 ? 'text-warn' : 'text-ok'}">${r.diff > 0 ? '+' : ''}${r.diff}</b>`}</td>
        <td><span class="mt-chip ${(IST[r.status] || [''])[0]}">${(IST[r.status] || ['', r.status])[1]}</span>${r.discId ? `<div><a class="small" href="#discrepancy-center">🚩 ${esc(r.discId)}</a></div>` : ''}</td>
        <td>${histLink(r.fieldCode, r.item, '🕘')}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">Nothing to show for this week.</td></tr>'}</tbody></table></div>
      <div class="mt-foot"><button class="btn btn-secondary btn-sm" id="ic-xls">⬇ Excel</button></div></div>`;
    $$('[data-tab]', body).forEach((b) => b.onclick = () => { IS.tab = b.dataset.tab; drawCheck(body, d, res); });
    wireFilters($('#ic-filt', body), IS, () => drawCheck(body, d, res));
    $('#ic-week', body).onchange = (e) => { IS.week = e.target.value; App.render(); };
    $('#ic-xls', body).onclick = () => {
      if (!window.XLSX) return toast('Excel library not loaded – connect once to cache it', 'warn');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(shown.map((r) => ({ Cluster: r.cluster, 'Field code': r.fieldCode, Item: r.itemName, 'Last count week': r.prevWeekNo || '', 'Last count': r.prevUsable, Received: r.received, 'Moved in': r.in, Damaged: r.damaged, 'Moved out': r.out, Expected: r.status === 'first' ? '' : r.expected, Counted: r.counted, 'Not usable': r.countedBad, Difference: r.diff, Status: (IST[r.status] || ['', r.status])[1].replace(/^\W+\s*/, ''), Allocation: r.allocation }))), 'Week ' + d.week.no);
      XLSX.writeFile(wb, `Inventory-Check-Week-${d.week.no}.xlsx`);
    };
  }

  // ===========================================================================
  // 4. History of one field + item
  // ===========================================================================
  const EV = { request: '📝', approved: '✅', rejected: '❌', delivery: '🚚', received: '📥', damage: '💥', out: '↗️', in: '↙️', count: '📦' };
  App.routes['material-history'] = async (arg, isCurrent) => {
    if (!canSee()) return '<div class="card"><h3>Material history is not available for your role</h3></div>';
    const [fc0, it0] = String(arg || '').split('|');
    const fields = App.mdScoped('fieldCodes'), items = App.mdList('itemCodes');
    const root = document.createElement('div');
    root.innerHTML = `${flowBar('')}<div class="card sap-filters"><div class="filters">
      <select class="form-input" id="mh-fc"><option value="">Field code…</option>${fields.map((f) => `<option value="${esc(f.key)}" ${f.key === fc0 ? 'selected' : ''}>${esc(f.value)}</option>`).join('')}</select>
      <select class="form-input" id="mh-it"><option value="">Item…</option>${items.map((i) => `<option value="${esc(i.key)}" ${i.key === it0 ? 'selected' : ''}>${esc(i.value)}</option>`).join('')}</select></div></div>
      <div id="mh-body">${fc0 && it0 ? '<div class="loading-inline">Reading the history…</div>' : '<div class="empty-state"><span class="empty-state-icon">🕘</span><h3>Choose a field code and an item</h3></div>'}</div>`;
    const go = () => { const a = $('#mh-fc', root).value, b = $('#mh-it', root).value; if (a && b) App.go(`#material-history/${encodeURIComponent(a)}|${encodeURIComponent(b)}`); };
    $('#mh-fc', root).onchange = go; $('#mh-it', root).onchange = go;
    if (fc0 && it0) setTimeout(async () => {
      const res = await load('getMaterialHistory', { fieldCode: fc0, itemCode: it0 }, 'matHist:' + arg);
      if (!isCurrent()) return;
      const body = $('#mh-body', root);
      if (!res.data) { body.innerHTML = notAvail(res); return; }
      const h = res.data;
      body.innerHTML = `<div class="section-row"><h3 class="section-title">🕘 ${esc(h.itemName)} · ${esc(h.fieldCode)}</h3>${freshNote(res)}</div>
        <div class="am-tiles">${tile('Allocation', h.allocation === null ? '—' : n0(h.allocation), h.allocation === null ? 'not set' : '', '#5B9BD5')}${tile('In the field now', n0(h.stock), h.lastCount ? 'last count wk of ' + fmtDate(h.lastCount) : 'never counted', '#1B4332')}
          ${tile('Requests', n0(h.requests), 'not rejected', '#E0A526')}${tile('Last request', h.lastRequest ? days(h.daysSinceRequest) + ' ago' : '—', h.lastRequest ? fmtDate(h.lastRequest) : 'none yet', '#A0693F')}</div>
        <div class="card"><div class="mt-tl">${h.events.map((e) => `<div class="mt-ev mt-ev-${e.kind}"><div class="mt-evi">${EV[e.kind] || '•'}</div><div><div><b>${fd(e.date)}</b>${e.ref ? ` · <span class="muted">${esc(e.ref)}</span>` : ''}</div><div>${esc(e.text)}</div></div></div>`).join('') || '<p class="muted">Nothing recorded yet for this item in this field.</p>'}</div></div>`;
    }, 0);
    return root;
  };

  App.materials = { phaseChip };
})();
