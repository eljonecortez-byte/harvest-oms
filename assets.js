/**
 * Harvest OMS – Ladder & Kubo Monitoring (assets.js)
 *  #ladder-monitoring : ladder batches from request → delivery → installation → replacement / transfer, age vs bamboo life
 *  #kubo-monitoring   : nipa for each kubo, age since installation, optional replacement reminder
 *  App.assets         : open requests / deliveries / batches for the link dropdowns on the forms (works offline from cache)
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, fmtDate, timeAgo } = App;
  const num = (v, dp) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 }));
  const d = (s) => (s ? esc(fmtDate(s)) : '<span class="am-mu">—</span>');
  const BAMBOO_CLS = { patong: 'am-pat', kawayan: 'am-kaw', tiring: 'am-tir' };
  const bamboo = (b) => (b ? `<span class="am-chip ${BAMBOO_CLS[String(b).toLowerCase()] || 'am-oth'}">${esc(b)}</span>` : '<span class="am-mu">—</span>');

  // ---------------------------------------------------------------------------
  // Link dropdowns for the forms
  // ---------------------------------------------------------------------------
  const OPEN_KEY = 'assetOpen';
  async function refreshOpen(timeout) {
    if (!navigator.onLine || !App.state.session) return null;
    try { const r = await HarvestAPI.call('getAssetOpen', {}, { timeout: timeout || 30000 }); await HarvestDB.setConfig(OPEN_KEY, r); return r; } catch (e) { return null; }
  }
  async function openData() { return (await HarvestDB.getConfig(OPEN_KEY, null)) || {}; }
  const SRC = { requests: { ladder: 'ladder_request', nipa: 'nipa_request' }, deliveries: { ladder: 'ladder_delivery', nipa: 'nipa_delivery' } };
  /** Options per link ('ladder.requests' …): from the server (cached) plus records still waiting on this phone. */
  async function linkOptions(def) {
    let data = await refreshOpen(5000);
    if (!data) data = await openData();
    const out = {};
    for (const f of def.fields.filter((x) => x.type === 'link')) {
      const [kind, list] = f.link.split('.');
      const opts = ((data[kind] || {})[list] || []).slice();
      const srcType = SRC[list] && SRC[list][kind];
      if (srcType) {
        const local = (await HarvestDB.byIndex('submissions', 'formType', srcType)).filter((r) => !r.serverConfirmed && r.syncStatus !== 'Needs Review');
        local.forEach((r) => {
          if (opts.some((o) => o.key === r.txnId)) return;
          const q = r.data.ladderCount || r.data.quantity || '';
          opts.push({ key: r.txnId, parent: r.data.fieldCode, farmer: r.data.farmerName || '', qty: list === 'deliveries' ? q : '', label: `📱 ${r.refNo} · ${r.data.reqDate || r.data.deliveryDate || ''} · ${q} (on this phone, not synced yet)` });
        });
      }
      out[f.link] = opts;
    }
    return out;
  }
  let labelCache = null;
  function linkLabel(link, value) {
    if (!value) return '—';
    if (!labelCache) { HarvestDB.getConfig(OPEN_KEY, null).then((x) => { labelCache = x || {}; }); return value; }
    const [kind, list] = String(link).split('.');
    const o = ((labelCache[kind] || {})[list] || []).find((x) => x.key === value);
    return o ? o.label : value;
  }

  // ---------------------------------------------------------------------------
  // Monitoring pages
  // ---------------------------------------------------------------------------
  const ST = { ladder: { filters: {}, status: 'active', last: null }, nipa: { filters: {}, status: 'active', last: null } };
  async function load(q, key) {
    if (navigator.onLine) {
      try { const data = await HarvestAPI.call('getAssetMonitor', q, { timeout: 60000 }); const at = new Date().toISOString(); await HarvestDB.setConfig(key, { data, at }); return { data, at, fresh: true }; }
      catch (e) { return Object.assign({ error: e.message }, (await HarvestDB.getConfig(key)) || {}); }
    }
    return Object.assign({ offline: true }, (await HarvestDB.getConfig(key)) || {});
  }
  const freshNote = (res) => (res.fresh ? `<span class="muted small">Updated ${timeAgo(res.at)}</span>` : `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – data from ${timeAgo(res.at)}</span>`);
  const FLOW = {
    ladder: [['ladder-request', '🪜 Ladder Request', 'request'], ['ladder-delivery', '🚚 Ladder Delivery', 'date · bamboo · qty'], ['ladder-installation', '🔧 Ladder Installation', 'age starts here'], ['ladder-replacement', '♻️ Ladder Replacement', 'damage / disposal'], ['ladder-transfer', '↔️ Ladder Transfer', 'field → field']],
    nipa: [['nipa-request', '🍃 Nipa Request', 'request'], ['nipa-delivery', '🚚 Nipa Delivery', 'date · qty'], ['nipa-installation', '🔧 Nipa Installation', 'age starts here'], ['nipa-replacement', '♻️ Nipa Replacement', 'damage / disposal']]
  };
  const STATUS_TABS = [['active', 'In the field'], ['overdue', '⛔ Overdue'], ['due', '⚠ Due'], ['good', '✓ Good'], ['delivered', '📦 Not installed'], ['waiting', '⏳ Waiting delivery'], ['replaced', '♻️ Replaced'], ['all', 'All']];

  function page(kind) {
    return async (arg, isCurrent) => {
      if (!(App.perms.sap || App.perms.review)) return '<div class="card"><h3>Monitoring is not available for your role</h3></div>';
      const S = ST[kind], opts = (S.last && S.last.filterOptions) || {};
      const sel = (key, list, label) => `<select class="form-input" data-f="${key}"><option value="">${label}</option>${(list || []).map((x) => `<option ${S.filters[key] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
      const forms = App.forms ? App.forms.routeMap() : {};
      const root = document.createElement('div');
      root.innerHTML = `<div class="am-flow">${FLOW[kind].map(([r, l, s], i) => `${i ? `<span class="am-arr">${r.endsWith('transfer') ? '·' : '➜'}</span>` : ''}${(App.perms.forms || []).includes(forms[r]) ? `<a class="am-step" href="#${r}">` : '<span class="am-step">'}${l}<small>${s}</small>${(App.perms.forms || []).includes(forms[r]) ? '</a>' : '</span>'}`).join('')}</div>
        <div class="card sap-filters"><div class="filters">${sel('cluster', opts.clusters, 'All clusters')}${sel('fieldCode', opts.fields, 'All fields')}
          <input class="form-input" id="am-q" placeholder="🔍 Farmer, field or ref" value="${esc(S.q || '')}">
          <button class="btn btn-ghost btn-sm" data-reset>Reset</button><button class="btn btn-secondary btn-sm" id="am-xls">⬇ Excel</button></div></div>
        <div id="am-body" class="${S.last ? 'refetching' : ''}"><div class="loading-inline">Reading deliveries and installations…</div></div>`;
      $$('[data-f]', root).forEach((s) => s.onchange = () => { S.filters[s.dataset.f] = s.value || undefined; App.render(); });
      $('[data-reset]', root).onclick = () => { S.filters = {}; S.q = ''; S.status = 'active'; App.render(); };
      setTimeout(async () => {
        const q = { kind, filters: S.filters };
        const res = await load(q, 'amCache:' + JSON.stringify(q));
        if (!isCurrent()) return;
        const body = $('#am-body', root); body.className = '';
        if (!res.data) { body.innerHTML = `<div class="card"><h3>Data not available</h3><p class="text-err">${esc(res.offline ? 'Offline and not loaded on this device before.' : res.error)}</p></div>`; return; }
        const first = !S.last; S.last = res.data;
        if (first && (res.data.filterOptions.fields || []).length) { App.render(); return; }
        $('#am-xls', root).onclick = () => exportXls(kind, res.data);
        $('#am-q', root).oninput = (e) => { S.q = e.target.value; drawTable(body, kind, res.data); };
        draw(body, kind, res.data, res);
      }, 0);
      return root;
    };
  }

  function draw(body, kind, d0, res) {
    const T = d0.tiles, L = kind === 'ladder', unit = L ? 'ladders' : 'nipa';
    const tile = (l, v, s, c, tab) => `<div class="am-tile ${tab ? 'click' : ''}" style="--c:${c}" ${tab ? `data-tab="${tab}"` : ''}><div class="am-tl">${l}</div><div class="am-tv">${v}</div><div class="am-ts">${s}</div></div>`;
    const kOn = !L && d0.life.kubo.on && d0.life.kubo.months;
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">${L ? '🪜 Ladder Monitoring' : '🛖 Kubo Monitoring'}</h3>${freshNote(res)}</div>
      <div class="am-tiles">
        ${tile(L ? 'Ladders in use' : 'Kubos with nipa', num(T.inUse), `${T.inUseFields} field(s)${T.damagedYear || T.disposedYear ? ` · ${T.damagedYear} damaged, ${T.disposedYear} disposed this year` : ''}`, '#1B4332', 'active')}
        ${L || kOn ? tile('Good', num(T.good), `${T.goodBatches} batch(es) · below ${L ? 'minimum' : 'reminder'} age`, '#2D8A5E', 'good') : tile('Average age', T.avgAge === null ? '—' : num(T.avgAge, 1) + ' mo', 'of installed nipa', '#5B9BD5', 'active')}
        ${L || kOn ? tile('Due for replacement', num(T.due), `${T.dueBatches} batch(es)${L ? ' · between min and max' : ''}`, '#E0A526', 'due') : tile('Oldest kubo', T.oldest ? num(T.oldest.age, 1) + ' mo' : '—', T.oldest ? `${esc(T.oldest.fieldCode)} · installed ${esc(fmtDate(T.oldest.installDate))}` : '', '#A0693F', 'active')}
        ${L || kOn ? tile('Overdue', num(T.overdue), `${T.overdueBatches} batch(es) · past ${L ? 'maximum' : 'reminder'} age`, '#C0392B', 'overdue') : tile('Replaced this year', num(T.damagedYear + T.disposedYear), `damage ${T.damagedYear} · disposal ${T.disposedYear}`, '#52B788', 'replaced')}
        ${tile('Delivered, not installed', num(T.delivered), `${T.deliveredBatches} delivery(ies)`, '#5B9BD5', 'delivered')}
        ${tile('Waiting delivery', num(T.waiting), `${T.waitingBatches} open request(s)`, '#8A8F8C', 'waiting')}
      </div>
      <div class="card"><div class="card-header"><h3 class="card-title">${L ? 'Ladder monitoring' : 'Kubo monitoring'}</h3><div class="chips-row">${STATUS_TABS.filter(([k]) => L || kOn || !['overdue', 'due', 'good'].includes(k)).map(([k, l]) => `<button class="seg ${ST[kind].status === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div></div>
        <p class="muted small">One row per delivery batch (and per replacement or transfer). Age counts from the installation date up to today.${L ? ' Bar: green = good · yellow = due (between the minimum and maximum of the bamboo) · red = overdue.' : kOn ? ` Reminder at ${d0.life.kubo.months} months.` : ' No replacement age set yet – only the age is shown.'}</p>
        <div class="table-wrap"><table class="table am-tbl" id="am-tbl"></table></div></div>
      <div class="grid-2">${L ? lifeCard(d0) : kuboCard(d0)}${repCard(kind, d0)}</div>`;
    $$('[data-tab]', body).forEach((b) => b.onclick = () => { ST[kind].status = b.dataset.tab; $$('.chips-row [data-tab]', body).forEach((x) => x.classList.toggle('active', x.dataset.tab === b.dataset.tab)); drawTable(body, kind, d0); });
    drawTable(body, kind, d0);
    const sv = $('#am-life-save', body); if (sv) sv.onclick = () => saveLife(kind, body);
    const tr = $('#am-trigger', body); if (tr) tr.onclick = async () => { try { const r = await HarvestAPI.call('installAssetAlerts', {}); toast(r.message, 'success'); } catch (e) { toast(e.message + ' – or run installAssetAgeTrigger() once in the Apps Script editor.', 'error', 8000); } };
  }

  function ageBar(r, kind) {
    if (r.age === null || r.age === undefined) return '<span class="am-mu">—</span>';
    if (r.max) {
      const top = r.max * 1.3, pos = Math.min(r.age, top) / top * 100;
      return `<div class="am-age"><b>${num(r.age, 1)} mo</b><div class="am-bar"><span class="z" style="left:${r.min / top * 100}%;right:${100 - r.max / top * 100}%"></span><span class="x" style="left:${r.max / top * 100}%"></span><i style="left:calc(${pos}% - 2px)"></i></div></div>`;
    }
    return `<div class="am-age"><b>${num(r.age, 1)} mo</b><div class="am-bar plain"><i style="left:calc(${Math.min(r.age, 30) / 30 * 100}% - 2px)"></i></div></div>`;
  }
  function statusHtml(r, today) {
    const days = (a) => Math.round((Date.parse(today) - Date.parse(a)) / 86400000);
    const part = r.installDate && r.origin === 'delivery' && r.installed < r.qty ? ` <span class="am-mu tiny">${r.installed} of ${r.qty} installed</span>` : '';
    switch (r.status) {
      case 'waiting': return `<span class="am-st wait">⏳ Waiting delivery${/pending|review/i.test(r.requestStatus || '') ? ' · not yet approved' : ''}</span>`;
      case 'delivered': return `<span class="am-st wait">📦 Delivered – ${r.installed ? r.installed + ' of ' + r.qty + ' installed' : 'not installed'} (${days(r.deliveryDate)} d)</span>`;
      case 'good': return `<span class="am-st ok">✓ Good (${num(r.min - r.age, 1)} mo to ${r.min === r.max - 1 ? 'reminder' : 'min.'})</span>${part}`;
      case 'due': return `<span class="am-st due">⚠ Due for replacement (${num(Math.max(0, r.max - r.age), 1)} mo left)</span>${part}`;
      case 'overdue': return `<span class="am-st over">⛔ Overdue – replace now (+${num(r.age - r.max, 1)} mo)</span>${part}`;
      case 'replaced': return '<span class="am-st gray">♻️ All replaced</span>';
      default: return `<span class="am-st ok">Installed</span>${part}`;
    }
  }
  function rowsFor(kind, d0) {
    const S = ST[kind], q = String(S.q || '').toLowerCase();
    return d0.rows.filter((r) => {
      const t = S.status;
      const ok = t === 'all' || (t === 'active' ? r.status !== 'replaced' : t === 'good' ? ['good', 'installed'].includes(r.status) : r.status === t);
      return ok && (!q || [r.fieldCode, r.farmer, r.cluster, r.ref, r.requestRef, r.bamboo].join(' ').toLowerCase().includes(q));
    });
  }
  function drawTable(body, kind, d0) {
    const L = kind === 'ladder', rows = rowsFor(kind, d0);
    const tr = (r) => `<tr class="am-${r.status}"><td class="tiny am-mu">${esc(String(r.ts || '').slice(0, 10))}<br>${esc(String(r.ts || '').slice(11, 16))}</td><td>${esc(r.cluster || '')}</td><td><b>${esc(r.fieldCode || '')}</b>${r.transferIn ? `<div class="tiny am-mu">from ${esc(r.transferIn.from)}</div>` : r.origin === 'replacement' ? '<div class="tiny am-mu">replacement</div>' : ''}</td>
      <td class="am-wrap">${esc(r.farmer || '') || '<span class="am-mu">—</span>'}</td><td class="num"><b>${num(r.status === 'waiting' ? r.qty : r.installDate ? r.active : r.qty)}</b>${r.installDate && r.active !== r.qty ? `<div class="tiny am-mu">of ${num(r.qty)}</div>` : ''}</td>
      ${L ? `<td>${bamboo(r.bamboo)}</td>` : ''}<td>${d(r.requestDate)}</td><td>${d(r.deliveryDate)}</td><td>${d(r.installDate)}</td>
      <td class="num">${r.damage || r.disposal ? `${r.damage ? `<b class="text-err">${r.damage}</b> dmg` : ''}${r.damage && r.disposal ? ' · ' : ''}${r.disposal ? `${r.disposal} disp.` : ''}` : '<span class="am-mu">0</span>'}</td>
      ${L ? `<td class="small">${(r.transfers || []).map((t) => `${esc(t.date)} (${t.qty} → ${esc(t.to)})`).join('<br>') || (r.transferIn ? `<span class="am-mu">in ${esc(r.transferIn.date)}</span>` : '<span class="am-mu">—</span>')}</td>` : ''}
      <td>${ageBar(r, kind)}</td><td>${statusHtml(r, d0.today)}</td></tr>`;
    $('#am-tbl', body).innerHTML = `<thead><tr><th>Timestamp</th><th>Cluster</th><th>Field code</th><th>Farmer name</th><th class="num">${L ? 'Ladder qty' : 'Quantity'}</th>${L ? '<th>Bamboo</th>' : ''}<th>Request date</th><th>${L ? 'Delivery date' : 'Date delivered'}</th><th>${L ? 'Installation date' : 'Date installed'}</th><th class="num">${L ? 'Damaged' : 'Replaced'}</th>${L ? '<th>Transfer date (qty)</th>' : ''}<th>Age (as of today)</th><th>Status</th></tr></thead>
      <tbody>${rows.map(tr).join('') || `<tr><td colspan="${L ? 13 : 10}" class="muted">Nothing here yet. Records appear when a ${L ? 'Ladder' : 'Nipa'} Request, Delivery or Installation is submitted.</td></tr>`}</tbody>`;
  }
  function lifeCard(d0) {
    const E = d0.canEditLife;
    return `<div class="card"><div class="card-header"><h3 class="card-title">⚙️ Bamboo life span</h3>${E ? '<button class="btn btn-primary btn-sm" id="am-life-save">Save</button>' : ''}</div>
      <p class="muted small">When ladders are due for replacement, by type of bamboo. The supervisor and Harvest Officer of the field get a 🔔 notification when a batch turns <b>Due</b> and again when it turns <b>Overdue</b>.</p>
      <div class="am-life">${Object.keys(d0.life.ladder).map((b) => { const L = d0.life.ladder[b], top = L.max * 1.3; return `<div class="am-lf" data-bamboo="${esc(b)}"><h4>${bamboo(b)}</h4>
        <div>Replace between ${E ? `<input type="number" class="form-input am-n" data-mn value="${L.min}" min="0" step="0.5">` : `<b>${L.min}</b>`} and ${E ? `<input type="number" class="form-input am-n" data-mx value="${L.max}" min="1" step="0.5">` : `<b>${L.max}</b>`} months</div>
        <div class="am-scale" style="--a:${L.min / top * 100}%;--b:${L.max / top * 100}%"><span></span></div><div class="tiny am-mu">0 – ${L.min} mo good · ${L.min}–${L.max} due · over ${L.max} overdue</div></div>`; }).join('')}</div>
      ${App.perms.manage ? '<p class="small mt"><button class="btn btn-ghost btn-sm" id="am-trigger">🔔 Turn on the daily reminders</button> <span class="muted">(once – checks every morning)</span></p>' : ''}</div>`;
  }
  function kuboCard(d0) {
    const K = d0.life.kubo, E = d0.canEditLife;
    return `<div class="card"><div class="card-header"><h3 class="card-title">🔔 Kubo replacement reminder</h3>${E ? '<button class="btn btn-primary btn-sm" id="am-life-save">Save</button>' : ''}</div>
      <p class="muted small">Set the age when a kubo needs new nipa. Until it is turned on, the page shows the age only.</p>
      <div class="am-kubo">Due for replacement at ${E ? `<input type="number" class="form-input am-n" id="am-kmonths" value="${K.months || ''}" min="1" step="1" placeholder="—">` : `<b>${K.months || '—'}</b>`} months
        ${E ? `<label class="am-sw"><input type="checkbox" id="am-kon" ${K.on ? 'checked' : ''}> Reminder on</label>` : `<span class="am-st ${K.on ? 'ok' : 'gray'}">${K.on ? '● On' : '○ Off'}</span>`}</div>
      <p class="muted small">When on, a kubo turns <b>⚠ Due</b> ${K.warn || 1} month before that age and <b>⛔ Overdue</b> after it, and the field's supervisor gets a 🔔 notification.</p>
      ${App.perms.manage ? '<p class="small"><button class="btn btn-ghost btn-sm" id="am-trigger">🔔 Turn on the daily reminders</button> <span class="muted">(once – checks every morning)</span></p>' : ''}</div>`;
  }
  function repCard(kind, d0) {
    const L = kind === 'ladder';
    return `<div class="card"><div class="card-header"><h3 class="card-title">♻️ How long they really lasted</h3></div><p class="muted small">From ${L ? 'Ladder' : 'Nipa'} Replacement reports – installation of the old ${L ? 'ladders' : 'nipa'} to installation of the new ones.</p>
      ${d0.replacements.length ? `<div class="table-wrap"><table class="table am-tbl"><thead><tr><th>${L ? 'Bamboo' : ''}</th><th class="num">Replaced</th><th class="num">Damaged</th><th class="num">Disposed</th><th class="num">Avg. lasted</th>${L ? '<th>vs. set life</th>' : ''}</tr></thead><tbody>
        ${d0.replacements.map((r) => `<tr><td>${L ? bamboo(r.type) : 'Nipa'}</td><td class="num">${num(r.qty)}</td><td class="num">${num(r.damage)}</td><td class="num">${num(r.disposal)}</td><td class="num"><b>${r.avgLasted === null ? '—' : num(r.avgLasted, 1) + ' mo'}</b></td>
          ${L ? `<td>${r.min === undefined || r.avgLasted === null ? '' : r.avgLasted < r.min ? `<span class="am-st over">${num(r.min - r.avgLasted, 1)} mo short of ${r.min}</span>` : r.avgLasted > r.max ? `<span class="am-st due">${num(r.avgLasted - r.max, 1)} mo past ${r.max}</span>` : `<span class="am-st ok">within ${r.min}–${r.max}</span>`}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No replacements reported yet.</p>'}
      ${d0.recentReplacements.length ? `<h4 class="am-h4">Latest replacements</h4><div class="table-wrap"><table class="table am-tbl"><thead><tr><th>Field</th><th>Farmer</th><th>Reason</th><th class="num">Qty</th><th>Delivered</th><th>Installed</th><th class="num">Old ones lasted</th></tr></thead><tbody>
        ${d0.recentReplacements.slice(0, 8).map((r) => `<tr><td><b>${esc(r.fieldCode)}</b></td><td>${esc(r.farmer || '')}</td><td><span class="am-st ${r.reason === 'damage' ? 'over' : 'gray'}">${r.reason === 'damage' ? 'Damage' : 'Disposal'}</span></td><td class="num">${num(r.qty)}</td><td>${d(r.deliveryDate)}</td><td>${d(r.installDate)}</td><td class="num"><b>${r.lasted === null ? '—' : num(r.lasted, 1) + ' mo'}</b></td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
  }
  async function saveLife(kind, body) {
    const life = {};
    if (kind === 'ladder') { life.ladder = {}; $$('[data-bamboo]', body).forEach((el) => { life.ladder[el.dataset.bamboo] = { min: Number($('[data-mn]', el).value), max: Number($('[data-mx]', el).value) }; }); }
    else life.kubo = { months: $('#am-kmonths', body).value === '' ? null : Number($('#am-kmonths', body).value), on: $('#am-kon', body).checked };
    if (kind === 'nipa' && life.kubo.on && !life.kubo.months) return toast('Type the number of months first', 'warn');
    try { await HarvestAPI.call('saveAssetLife', { life }); toast('Saved', 'success'); App.render(); } catch (e) { toast(e.message, 'error'); }
  }
  function exportXls(kind, d0) {
    if (!window.XLSX) return toast('Excel library not loaded – connect once to cache it', 'warn');
    const L = kind === 'ladder', label = { waiting: 'Waiting delivery', delivered: 'Delivered, not installed', good: 'Good', due: 'Due for replacement', overdue: 'Overdue', installed: 'Installed', replaced: 'All replaced' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsFor(kind, d0).map((r) => Object.assign({ Timestamp: String(r.ts || '').replace('T', ' ').slice(0, 19), Cluster: r.cluster, 'Field code': r.fieldCode, 'Farmer name': r.farmer,
      [L ? 'Ladder qty' : 'Quantity']: r.qty, 'In use': r.active }, L ? { Bamboo: r.bamboo } : {}, { 'Request date': r.requestDate, 'Delivery date': r.deliveryDate, 'Installation date': r.installDate, Damaged: r.damage, Disposed: r.disposal },
      L ? { 'Transfer date (qty)': (r.transfers || []).map((t) => `${t.date} (${t.qty} → ${t.to})`).join('; ') } : {}, { 'Age (months)': r.age, Status: label[r.status] || r.status }))), L ? 'Ladders' : 'Kubos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d0.replacements.length ? d0.replacements : [{ Note: 'No replacements yet' }]), 'Replacements');
    XLSX.writeFile(wb, `${L ? 'Ladder' : 'Kubo'}-Monitoring-${d0.today}.xlsx`);
  }

  App.routes['ladder-monitoring'] = page('ladder');
  App.routes['kubo-monitoring'] = page('nipa');
  /** Ladders of a field for the Operational Palm checks: batches in use (server, cached) + installations still on this phone. */
  async function ladderInfo() {
    const data = (await refreshOpen(4000)) || (await openData());
    const batches = ((data.ladder || {}).batches || []).map((b) => ({ field: String(b.parent || '').toUpperCase(), installDate: b.installDate, qty: Number(b.qty) || 0 }));
    const local = (await HarvestDB.byIndex('submissions', 'formType', 'ladder_installation')).filter((r) => !r.serverConfirmed);
    local.forEach((r) => batches.push({ field: String(r.data.fieldCode || '').toUpperCase(), installDate: r.data.installDate, qty: Number(r.data.quantity) || 0, local: true }));
    return { known: !!(data.ladder), batches };
  }
  App.assets = { refreshOpen, linkOptions, linkLabel, ladderInfo, start() { HarvestDB.getConfig(OPEN_KEY, null).then((x) => { labelCache = x || {}; }); refreshOpen().then((x) => { if (x) labelCache = x; }); } };
})();
