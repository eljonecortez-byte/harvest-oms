/**
 * Harvest OMS – Tapper Insights & Sap Billing (insights.js)
 *  #tapper-insights : tapper history per field, top tappers (palms, sap, yield), retention / leavers
 *  #sap-billing     : earnings per tapper, top earners, price per kilo by municipality / cluster / field / area / scheme
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, fmtDate, timeAgo } = App;
  const GREEN = '#2A9D6A';
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const num = (v, dp) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: dp || 0, maximumFractionDigits: dp === undefined ? 0 : dp }));
  const peso = (v, dp) => (v === null || v === undefined || isNaN(v) ? '—' : '₱' + num(v, dp === undefined ? 2 : dp));
  const medal = (r) => ['🥇', '🥈', '🥉'][r - 1] || r;

  function range(preset, st) {
    const t = new Date(), today = iso(t), back = (n) => { const d = new Date(t); d.setDate(d.getDate() - n); return iso(d); };
    switch (preset) {
      case 'week': { const d = new Date(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [iso(d), today]; }
      case 'lastweek': { const d = new Date(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7); const e = new Date(d); e.setDate(e.getDate() + 6); return [iso(d), iso(e)]; }
      case 'month': return [today.slice(0, 8) + '01', today];
      case 'lastmonth': { const d = new Date(t.getFullYear(), t.getMonth() - 1, 1); const e = new Date(t.getFullYear(), t.getMonth(), 0); return [iso(d), iso(e)]; }
      case 'last30': return [back(29), today];
      case 'last90': return [back(89), today];
      case 'year': return [today.slice(0, 5) + '01-01', today];
      default: return [st.from || back(29), st.to || today];
    }
  }
  async function load(action, q, cacheKey) {
    if (navigator.onLine) {
      try { const data = await HarvestAPI.call(action, q, { timeout: 60000 }); const at = new Date().toISOString(); await HarvestDB.setConfig(cacheKey, { data, at }); return { data, at, fresh: true }; }
      catch (e) { return Object.assign({ error: e.message }, (await HarvestDB.getConfig(cacheKey)) || {}); }
    }
    return Object.assign({ offline: true }, (await HarvestDB.getConfig(cacheKey)) || {});
  }
  const freshNote = (res) => (res.fresh ? `<span class="muted small">Updated ${timeAgo(res.at)}</span>` : `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – data from ${timeAgo(res.at)}</span>`);

  function filterBar(st, presets, opts, extra) {
    const sel = (key, list, label) => (list && list.length ? `<select class="form-input" data-f="${key}"><option value="">${label}</option>${list.map((x) => `<option ${st.filters[key] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : '');
    const [from, to] = range(st.preset, st);
    return `<div class="card sap-filters">
      <div class="chips-row">${presets.map(([k, l]) => `<button class="seg ${st.preset === k ? 'active' : ''}" data-p="${k}">${l}</button>`).join('')}<button class="seg ${st.preset === 'custom' ? 'active' : ''}" data-p="custom">Custom</button></div>
      <div class="filters">
        <label class="mini-label">From<input type="date" class="form-input" data-d="from" value="${from}"></label>
        <label class="mini-label">To<input type="date" class="form-input" data-d="to" value="${to}"></label>
        ${sel('municipality', opts.municipalities, 'All municipalities')}${sel('cluster', opts.clusters, 'All clusters')}${sel('fieldCode', opts.fields, 'All fields')}${sel('area', opts.areas, 'All areas')}
        ${extra ? extra(sel) : ''}
        <button class="btn btn-ghost btn-sm" data-reset>Reset</button>
      </div></div>`;
  }
  function wireFilters(root, st, defPreset) {
    $$('[data-p]', root).forEach((b) => b.onclick = () => { st.preset = b.dataset.p; App.render(); });
    $$('[data-d]', root).forEach((i) => i.onchange = () => { const [f, t] = range(st.preset, st); st.from = f; st.to = t; st[i.dataset.d] = i.value; st.preset = 'custom'; App.render(); });
    $$('[data-f]', root).forEach((s) => s.onchange = () => { st.filters[s.dataset.f] = s.value || undefined; App.render(); });
    $('[data-reset]', root).onclick = () => { st.filters = {}; st.preset = defPreset; App.render(); };
  }
  function rankCard(title, sub, list, valFn, subFn) {
    if (!list.length) return `<div class="card"><div class="card-header"><h3 class="card-title">${title}</h3></div><p class="muted small">No data for this selection.</p></div>`;
    const max = Math.max(...list.map((x) => Number(valFn(x).raw) || 0)) || 1;
    return `<div class="card"><div class="card-header"><h3 class="card-title">${title}</h3></div><p class="muted small">${sub}</p>
      <div class="rank-list">${list.slice(0, 10).map((x) => { const v = valFn(x); return `
        <div class="rank-row"><span class="rank-no">${medal(x.rank)}</span><span class="rank-name"><b>${esc(x.tapper)}</b><small>${esc(subFn(x))}</small></span>
        <span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, (Number(v.raw) || 0) / max * 100)}%;background:${GREEN}"></span></span>
        <span class="rank-val"><b>${v.text}</b><small>${v.small || ''}</small></span></div>`; }).join('')}</div></div>`;
  }
  const statusBadge = (s, left) => `<span class="badge ${left ? 'badge-red' : /leave/i.test(s || '') ? 'badge-amber' : 'badge-green'}">${esc(s || 'Active')}</span>`;

  // ===========================================================================
  // TAPPER INSIGHTS
  // ===========================================================================
  const TS = { preset: 'last90', from: '', to: '', filters: {}, field: '', search: '', last: null };
  App.routes['tapper-insights'] = async (arg, isCurrent) => {
    if (!App.perms.sap) return '<div class="card"><h3>Tapper insights are not available for your role</h3></div>';
    const [from, to] = range(TS.preset, TS);
    const root = document.createElement('div');
    root.innerHTML = filterBar(TS, [['last30', 'Last 30 days'], ['last90', 'Last 90 days'], ['year', 'This year']], (TS.last && TS.last.filterOptions) || {}) + `<div id="ti-body" class="${TS.last ? 'refetching' : ''}"><div class="loading-inline">Reading sap data and palm reports…</div></div>`;
    wireFilters(root, TS, 'last90');
    setTimeout(async () => {
      const q = { dateFrom: from, dateTo: to, filters: TS.filters };
      const res = await load('getTapperInsights', q, 'tiCache:' + JSON.stringify(q));
      if (!isCurrent()) return;
      const body = $('#ti-body', root);
      body.className = '';
      if (!res.data) { body.innerHTML = `<div class="card"><h3>Tapper data not available</h3><p class="text-err">${esc(res.offline ? 'Offline and not loaded on this device before.' : res.error)}</p></div>`; return; }
      const first = !TS.last;
      TS.last = res.data;
      if (first) { App.render(); return; }
      drawInsights(body, res.data, res);
    }, 0);
    return root;
  };

  function drawInsights(body, d, res) {
    const unit = d.unit, t = d.totals;
    const fields = d.byField;
    if (!TS.field || !fields.find((f) => f.field === TS.field)) TS.field = fields.length ? (fields.slice().sort((a, b) => b.tappersEver - a.tappersEver)[0].field) : '';
    const sel = fields.find((f) => f.field === TS.field);
    const worst = fields.filter((f) => f.leftInPeriod > 0)[0];
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">${esc(fmtDate(d.range.from))} – ${esc(fmtDate(d.range.to))}</h3>${freshNote(res)}</div>
      <div class="stat-grid">
        <div class="stat-card tone-green"><div class="stat-top"><span class="stat-label">Active tappers</span><span class="stat-icon">🧑‍🌾</span></div><div class="stat-value">${num(t.active)}</div><div class="stat-sub">${num(t.tappers)} tappers on record</div></div>
        <div class="stat-card ${t.leftInPeriod ? 'tone-red' : ''}"><div class="stat-top"><span class="stat-label">Left in this period</span><span class="stat-icon">🚪</span></div><div class="stat-value">${num(t.leftInPeriod)}</div><div class="stat-sub">${num(t.left)} left in total</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Retention</span><span class="stat-icon">📌</span></div><div class="stat-value">${num(t.retentionPct, 1)}%</div><div class="stat-sub">active ÷ all tappers on record</div></div>
        <div class="stat-card ${worst ? 'tone-amber' : ''}"><div class="stat-top"><span class="stat-label">Most tappers left</span><span class="stat-icon">⚠️</span></div><div class="stat-value">${worst ? esc(worst.field) : '—'}</div><div class="stat-sub">${worst ? `${worst.leftInPeriod} left this period · ${esc(worst.cluster)}` : 'No tapper left in this period'}</div></div>
      </div>
      <div class="grid-3">
        ${rankCard('🌴 Most operational palms', 'Current palms handled (all fields and categories), from the latest weekly Operational Palm reports.', d.rankings.byPalms, (x) => ({ raw: x.operationalPalms, text: num(x.operationalPalms), small: 'palms' }), (x) => x.fields.join(', '))}
        ${rankCard('💧 Most sap', 'Total sap collected in the selected period.', d.rankings.bySap, (x) => ({ raw: x.kg, text: num(x.kg, 0), small: `${unit} · ${x.daysWithSap} days` }), (x) => x.fields.join(', '))}
        ${rankCard('🏆 Highest yield', `${unit}/palm/day = tapper's sap in a week ÷ their operational palms in that field that week ÷ days collected that week (weeks combined by palm-days).`, d.rankings.byYield, (x) => ({ raw: x.kgPerPalm, text: num(x.kgPerPalm, 3), small: `${unit}/palm/day · ${num(x.yieldPalms)} palms · ${x.yieldWeeks.length} wk${x.weeksNoPalm ? ` · ${x.weeksNoPalm} wk no palm report` : ''}` }), (x) => x.fields.join(', '))}
      </div>
      <div class="card"><div class="card-header"><h3 class="card-title">📌 Retention by field code</h3><span class="muted small">Sorted by tappers who left in this period</span></div>
        <div class="table-wrap"><table class="table sap-tbl"><thead><tr><th>Field code</th><th>Cluster</th><th>Municipality</th><th class="num">Tappers on record</th><th class="num">Active</th><th class="num">Left (period)</th><th class="num">Left (total)</th><th class="num">Retention</th></tr></thead><tbody>
        ${fields.map((f, i) => `<tr class="clickable ${f.field === TS.field ? 'row-sel' : ''}" data-field="${esc(f.field)}"><td><b>${esc(f.field)}</b>${i === 0 && f.leftInPeriod ? ' <span class="badge badge-red">most left</span>' : ''}</td><td>${esc(f.cluster)}</td><td>${esc(f.municipality)}</td><td class="num">${f.tappersEver}</td><td class="num">${f.active}</td><td class="num ${f.leftInPeriod ? 'text-err' : ''}">${f.leftInPeriod}</td><td class="num">${f.left}</td><td class="num"><span class="pct-cell"><span class="mini-bar"><span style="width:${f.retentionPct || 0}%"></span></span>${num(f.retentionPct, 0)}%</span></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No fields</td></tr>'}
        </tbody></table></div><p class="muted small">Tap a field to see its tapper history below. A tapper counts as "left" when their latest Operational Palm report has a status such as Resigned, Transferred, Terminated or AWOL.</p></div>
      <div class="card" id="ti-history"><div class="card-header"><h3 class="card-title">🗂️ Tapper history – <span>${esc(TS.field || '—')}</span></h3>
        <select class="form-input form-input-sm" id="ti-field">${fields.map((f) => `<option ${f.field === TS.field ? 'selected' : ''}>${esc(f.field)}</option>`).join('')}</select></div>
        ${sel ? `<div class="table-wrap"><table class="table sap-tbl"><thead><tr><th>Tapper</th><th>Status</th><th>First sap</th><th>Last sap</th><th class="num">Days (all)</th><th class="num">Sap all time (${unit})</th><th class="num">Sap this period</th><th class="num">Palms now</th><th class="num">Avg brix</th></tr></thead><tbody>
          ${sel.history.map((h) => `<tr class="${h.left ? 'row-left' : ''}"><td><b>${esc(h.tapper)}</b></td><td>${statusBadge(h.status, h.left)}${h.statusDate && h.left ? `<div class="muted tiny">since ${esc(fmtDate(h.statusDate))}</div>` : ''}</td><td>${esc(h.firstSap ? fmtDate(h.firstSap) : '—')}</td><td>${esc(h.lastSap ? fmtDate(h.lastSap) : '—')}</td><td class="num">${num(h.daysAll)}</td><td class="num">${num(h.kgAll, 1)}</td><td class="num">${num(h.kg, 1)}</td><td class="num">${num(h.operationalPalms)}</td><td class="num">${num(h.avgBrix, 1)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">No field selected.</p>'}</div>
      <div class="grid-2">
        <div class="card"><div class="card-header"><h3 class="card-title">🚪 Tappers who left (this period)</h3></div>
          ${d.leavers.length ? `<ul class="activity">${d.leavers.map((l) => `<li><span class="act-icon">🚪</span><div class="act-main"><b>${esc(l.tapper)}</b> <span class="muted small">${esc(l.field)} · ${esc(l.cluster)}</span><div class="muted small">${esc(fmtDate(l.date))} · last sap ${esc(l.lastSap ? fmtDate(l.lastSap) : '—')} · ${num(l.kgAll, 0)} ${unit} collected in total</div></div>${statusBadge(l.status, true)}</li>`).join('')}</ul>` : '<p class="muted small">Nobody left in this period. 🎉</p>'}</div>
        <div class="card"><div class="card-header"><h3 class="card-title">👥 All tappers</h3><input class="form-input form-input-sm" id="ti-search" placeholder="Search name" value="${esc(TS.search)}"></div>
          <div class="table-wrap" style="max-height:420px"><table class="table small" id="ti-all"><thead><tr><th>Tapper</th><th>Field(s)</th><th>Status</th><th class="num">Palms</th><th class="num">Sap (${unit})</th><th class="num">${unit}/palm/day</th><th class="num">${unit}/day</th></tr></thead><tbody></tbody></table></div></div>
      </div>`;
    const drawAll = () => {
      const q = TS.search.toLowerCase();
      $('#ti-all tbody', body).innerHTML = d.tappers.filter((x) => !q || x.tapper.toLowerCase().includes(q)).map((x) => `<tr class="${x.left ? 'row-left' : ''}"><td><b>${esc(x.tapper)}</b></td><td>${esc(x.fields.join(', '))}</td><td>${statusBadge(x.status, x.left)}</td><td class="num">${num(x.operationalPalms)}</td><td class="num">${num(x.kg, 1)}</td><td class="num" title="${esc((x.yieldWeeks || []).map((w) => w.week + ' ' + w.field + ': ' + w.kg + ' ÷ ' + w.palms + ' palms ÷ ' + w.days + ' days = ' + w.perPalmDay).join('\n'))}">${num(x.kgPerPalm, 3)}</td><td class="num">${num(x.kgPerDay, 1)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No match</td></tr>';
    };
    drawAll();
    $('#ti-search', body).oninput = (e) => { TS.search = e.target.value; drawAll(); };
    const pick = (fc) => { TS.field = fc; drawInsights(body, d, res); $('#ti-history', body).scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    $$('[data-field]', body).forEach((tr) => tr.onclick = () => pick(tr.dataset.field));
    $('#ti-field', body).onchange = (e) => pick(e.target.value);
  }

  // ===========================================================================
  // SAP BILLING
  // ===========================================================================
  const BS = { preset: 'last90', from: '', to: '', filters: {}, groupBy: 'municipality', sort: { key: 'amount', dir: -1 }, last: null };
  App.routes['sap-billing'] = async (arg, isCurrent) => {
    if (!App.perms.billing) return '<div class="card"><h3>Sap billing is not available for your role</h3></div>';
    const [from, to] = range(BS.preset, BS);
    const root = document.createElement('div');
    const opts = (BS.last && BS.last.filterOptions) || {};
    root.innerHTML = filterBar(BS, [['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['last90', 'Last 90 days'], ['year', 'This year']], opts,
      (sel) => sel('scheme', opts.schemes, 'All billing schemes') + sel('owner', opts.owners, 'All palm owners') + sel('tapper', opts.tappers, 'All tappers') + '<button class="btn btn-secondary btn-sm" id="bs-rates">💲 Price rates</button>')
      + `<div id="bs-body" class="${BS.last ? 'refetching' : ''}"><div class="loading-inline">Reading billing sheet…</div></div>`;
    wireFilters(root, BS, 'last90');
    $('#bs-rates', root).onclick = () => ratesModal();
    setTimeout(async () => {
      const q = { dateFrom: from, dateTo: to, filters: BS.filters, groupBy: BS.groupBy };
      const res = await load('getBillingSummary', q, 'bsCache:' + JSON.stringify(q));
      if (!isCurrent()) return;
      const body = $('#bs-body', root);
      body.className = '';
      if (!res.data) {
        body.innerHTML = `<div class="card"><h3>Billing data not available</h3><p class="text-err">${esc(res.offline ? 'Offline and not loaded on this device before.' : res.error)}</p>${/No billing data source/.test(res.error || '') && App.perms.manage ? '<a class="btn btn-primary" href="#settings">Open Settings → Data sources</a>' : ''}</div>`;
        return;
      }
      const first = !BS.last;
      BS.last = res.data;
      if (first) { App.render(); return; }
      drawBilling(body, res.data, res);
    }, 0);
    return root;
  };

  function feeText(f) {
    if (!f) return '';
    const parts = [['caretakerFee', 'caretaker'], ['trainingFee', 'training'], ['haulingFee', 'hauling'], ['incentive', 'incentive'], ['additional', 'additional']].filter(([k]) => f[k]).map(([k, l]) => `${l} ${peso(f[k], 0)}`);
    if (f.deduction) parts.push(`− deductions ${peso(f.deduction, 0)}`);
    return parts.join(' · ') || 'incentives, fees, deductions';
  }
  function drawBilling(body, d, res) {
    const t = d.totals, unit = d.unit;
    const ps = d.priceSources;
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">${esc(fmtDate(d.range.from))} – ${esc(fmtDate(d.range.to))}</h3>${freshNote(res)}</div>
      ${t.unpricedKg > 0 ? `<div class="banner banner-warn"><b>${num(t.unpricedKg, 1)} ${unit} has no price</b> (${ps.unpriced} rows) and is not included in the amounts. Add a price rate for these billing schemes/fields with 💲 Price rates.
        <div class="small mt">${d.unpricedSample.map((r) => `${esc(r.date)} · ${esc(r.tapper)} · ${esc(r.field)} · scheme ${esc(r.scheme)} · ${num(r.kg, 1)} ${unit}${r.brix !== null ? ' · brix ' + r.brix : ''}`).join('<br>')}</div></div>` : ''}
      <div class="stat-grid stat-grid-5">
        <div class="stat-card tone-green"><div class="stat-top"><span class="stat-label">Tapper earnings</span><span class="stat-icon">💰</span></div><div class="stat-value">${peso(t.amount, 0)}</div><div class="stat-sub">${num(t.tappers)} tappers · ${t.periods ? t.periods + ' cut-off' + (t.periods > 1 ? 's' : '') : num(t.rows) + ' rows'}</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Sap payable</span><span class="stat-icon">💧</span></div><div class="stat-value">${peso(t.sapPayable, 0)}</div><div class="stat-sub">for ${num(t.kg, 1)} ${unit} of sap</div></div>
        <div class="stat-card tone-amber"><div class="stat-top"><span class="stat-label">Price per ${unit} (overall)</span><span class="stat-icon">⚖️</span></div><div class="stat-value">${peso(t.pricePerKg)}</div><div class="stat-sub">sap payable ÷ ${unit} · range ${peso(t.minPrice)}–${peso(t.maxPrice)}</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Tapper other pay</span><span class="stat-icon">🧾</span></div><div class="stat-value">${peso(t.otherPay, 0)}</div><div class="stat-sub">${feeText(t.fees)}</div></div>
        <div class="stat-card" data-jump="bs-care" role="button"><div class="stat-top"><span class="stat-label">Caretaker earnings</span><span class="stat-icon">🧑‍🔧</span></div><div class="stat-value">${peso(d.caretakers.amount, 0)}</div><div class="stat-sub">${num(d.caretakers.paid)} caretaker${d.caretakers.paid === 1 ? '' : 's'} paid · all pay ${peso(d.grandTotal, 0)}</div></div>
      </div>
      <div class="grid-2">
        ${rankCard('🏆 Top earning tappers', 'Total Amount earned in the selected cut-offs (sap payable + incentives and fees − deductions). Caretakers are listed separately below.', d.topEarners, (x) => ({ raw: x.amount, text: peso(x.amount, 0), small: x.kg ? `${num(x.kg, 0)} ${unit} · ${peso(x.pricePerKg)}/${unit}` : 'fees only' }), (x) => x.fields)}
        <div class="card"><div class="card-header"><h3 class="card-title">📅 Earnings per week</h3></div><p class="muted small">Total Amount paid to tappers per cut-off week (same Week No. as the sheet). Tap a bar for details.</p><div id="bs-chart" class="chart-box"></div>
          <details class="mt"><summary>Show as table</summary><table class="table small"><thead><tr><th>Week</th><th class="num">${unit}</th><th class="num">Sap payable</th><th class="num">Total amount</th><th class="num">₱/${unit}</th><th class="num">People</th></tr></thead><tbody>${d.series.map((s) => `<tr><td>${esc(s.label)} · ${esc(s.period || s.from)}</td><td class="num">${num(s.kg, 1)}</td><td class="num">${peso(s.sapPayable)}</td><td class="num">${peso(s.amount)}</td><td class="num">${peso(s.pricePerKg)}</td><td class="num">${s.tappers}</td></tr>`).join('')}</tbody></table></details></div>
      </div>
      ${caretakerCard(d)}
      <div class="card"><div class="card-header"><h3 class="card-title">⚖️ Price per kilo & earnings by</h3>
        <div class="btn-row tight"><div class="seg-group">${[['municipality', 'Municipality'], ['cluster', 'Cluster'], ['field', 'Field code'], ['area', 'Area'], ['owner', 'Palm owner'], ['scheme', 'Billing scheme'], ['tapper', 'Tapper']].filter(([k]) => k !== 'scheme' || (d.filterOptions.schemes || []).length).filter(([k]) => k !== 'owner' || (d.filterOptions.owners || []).length).map(([k, l]) => `<button class="seg ${BS.groupBy === k ? 'active' : ''}" data-g="${k}">${l}</button>`).join('')}</div>
        <button class="btn btn-ghost btn-sm" id="bs-xls">⬇ Excel</button></div></div>
        <div id="bs-table"></div>
        <p class="muted small">Price per ${unit} = sap payable ÷ ${unit} of sap (weighted average; incentives, fees and deductions are not part of the price). Source: ${[['sapPayableColumn', 'Sap Payable column'], ['priceColumn', 'Price column'], ['amountColumn', 'Amount column'], ['rateTable', 'Price Rates table'], ['noSap', 'fee-only rows'], ['unpriced', 'unpriced']].filter(([k]) => ps[k]).map(([k, l]) => `${ps[k]} rows from ${l}`).join(', ')}.</p></div>`;
    requestAnimationFrame(() => weekChart($('#bs-chart', body), d.series, unit));
    $$('[data-jump]', body).forEach((c) => c.onclick = () => { const el = document.getElementById(c.dataset.jump); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    drawBillingTable(body, d);
    $$('[data-g]', body).forEach((b) => b.onclick = () => { BS.groupBy = b.dataset.g; App.render(); });
    $('#bs-xls', body).onclick = () => exportBilling(d);
  }

  function caretakerCard(d) {
    const C = d.caretakers, unit = d.unit;
    if (!C || !C.count) return '';
    const cols = C.weekCols;
    return `<div class="card" id="bs-care"><div class="card-header"><h3 class="card-title">🧑‍🔧 Caretakers – weekly earnings</h3><span class="muted small">${num(C.count)} caretakers · ${peso(C.amount)} total · fee ${peso(C.feePerKg)}/${unit} on ${num(C.caretakerQty, 1)} ${unit}</span></div>
      <p class="muted small">Caretakers are paid a caretaker fee on the sap of the field they look after (Caretaker Qty × fee). They are not part of the tapper rankings or the price per kilo. ₱0 = no pay that week.${C.weeksHidden ? ` Showing the latest ${cols.length} cut-offs; ${C.weeksHidden} earlier cut-off(s) are included in the totals.` : ''}</p>
      <div class="table-wrap"><table class="table sap-tbl care-tbl"><thead><tr><th class="sticky-col">Caretaker</th><th>Field(s)</th><th class="num">Total</th><th class="num">Avg / week</th>${cols.map((c) => `<th class="num" title="${esc(c.period)}">${esc(c.label)}<div class="tiny muted">${esc(String(c.period).replace(/,?\s*\d{4}$/, ''))}</div></th>`).join('')}<th class="num">${unit} handled</th><th class="num">Caretaker fee</th></tr></thead><tbody>
      ${C.list.map((x) => `<tr><td class="sticky-col"><b>${esc(x.caretaker)}</b></td><td>${esc(x.fields)}</td><td class="num"><b>${peso(x.amount)}</b></td><td class="num">${peso(x.avgPerWeek, 0)}</td>${cols.map((c) => `<td class="num ${x.weeks[c.week] ? '' : 'zero'}">${x.weeks[c.week] ? peso(x.weeks[c.week], 0) : '₱0'}</td>`).join('')}<td class="num">${num(x.caretakerQty, 1)}</td><td class="num">${peso(x.caretakerFee)}</td></tr>`).join('')}
      <tr class="total-row"><td class="sticky-col"><b>Total</b></td><td></td><td class="num"><b>${peso(C.amount)}</b></td><td></td>${cols.map((c) => `<td class="num"><b>${peso(C.weekTotals[c.week], 0)}</b></td>`).join('')}<td class="num"><b>${num(C.caretakerQty, 1)}</b></td><td class="num"><b>${peso(C.caretakerFee)}</b></td></tr>
      </tbody></table></div></div>`;
  }
  function drawBillingTable(body, d) {
    const unit = d.unit, g = d.range.groupBy;
    const name = { municipality: 'Municipality', cluster: 'Cluster', field: 'Field code', area: 'Area', scheme: 'Billing scheme', owner: 'Palm owner', tapper: 'Tapper' }[g];
    const extra = g === 'tapper' ? [['fields', 'Field(s)']] : g === 'field' ? [['cluster', 'Cluster'], ['municipality', 'Municipality']] : g === 'cluster' ? [['municipality', 'Municipality']] : [];
    const cols = [['rank', '#'], ['key', name]].concat(extra).concat([['kg', `Sap (${unit})`], ['sapPayable', 'Sap payable'], ['pricePerKg', `₱ per ${unit}`], ['minPrice', 'Min–max'], ['otherPay', 'Other pay'], ['amount', 'Total amount'], ['tappers', g === 'tapper' ? 'Cut-offs' : 'People']]);
    const rows = d.groups.slice().sort((a, b) => { const k = BS.sort.key; const av = a[k], bv = b[k]; if (av === bv) return 0; if (av === null || av === undefined) return 1; if (bv === null || bv === undefined) return -1; return (av > bv ? 1 : -1) * BS.sort.dir; });
    const cell = (r, k) => {
      if (k === 'rank') return `<td class="rank-no">${g === 'tapper' ? medal(r.rank) : r.rank}</td>`;
      if (k === 'amount') return `<td class="num"><b>${peso(r.amount)}</b></td>`;
      if (k === 'sapPayable') return `<td class="num">${peso(r.sapPayable)}</td>`;
      if (k === 'otherPay') return `<td class="num" title="${esc(feeText(r.fees))}">${peso(r.otherPay)}</td>`;
      if (k === 'tappers' && g === 'tapper') return `<td class="num">${num(r.periods || r.days)}</td>`;
      if (k === 'pricePerKg') return `<td class="num">${peso(r.pricePerKg)}</td>`;
      if (k === 'minPrice') return `<td class="num muted">${r.minPrice === null ? '—' : r.minPrice === r.maxPrice ? peso(r.minPrice) : peso(r.minPrice) + '–' + peso(r.maxPrice)}</td>`;
      if (k === 'kg') return `<td class="num">${num(r.kg, 1)}${r.unpricedKg > 0 ? ` <span class="text-warn tiny" title="unpriced">(${num(r.unpricedKg, 1)} unpriced)</span>` : ''}</td>`;
      if (typeof r[k] === 'number') return `<td class="num">${num(r[k])}</td>`;
      return `<td>${k === 'key' ? '<b>' : ''}${esc(r[k] === undefined || r[k] === '' ? '—' : r[k])}${k === 'key' ? '</b>' : ''}</td>`;
    };
    const t = d.totals;
    $('#bs-table', body).innerHTML = rows.length ? `<div class="table-wrap"><table class="table sap-tbl"><thead><tr>${cols.map(([k, l]) => `<th data-s="${k}" class="${['kg', 'amount', 'pricePerKg', 'minPrice', 'tappers', 'days'].includes(k) ? 'num' : ''}">${esc(l)}${BS.sort.key === k ? (BS.sort.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((r) => `<tr ${g !== 'tapper' && g !== 'scheme' ? `class="clickable" data-drill="${esc(r.key)}"` : ''}>${cols.map(([k]) => cell(r, k)).join('')}</tr>`).join('')}
      <tr class="total-row"><td></td><td><b>Overall</b></td>${extra.map(() => '<td></td>').join('')}<td class="num"><b>${num(t.kg, 1)}</b></td><td class="num"><b>${peso(t.sapPayable)}</b></td><td class="num"><b>${peso(t.pricePerKg)}</b></td><td class="num muted">${peso(t.minPrice)}–${peso(t.maxPrice)}</td><td class="num"><b>${peso(t.otherPay)}</b></td><td class="num"><b>${peso(t.amount)}</b></td><td class="num"><b>${num(g === 'tapper' ? t.periods : t.tappers)}</b></td></tr>
      </tbody></table></div>` : '<p class="muted">No billing rows for this selection.</p>';
    $$('[data-s]', body).forEach((th) => th.onclick = () => { const k = th.dataset.s; BS.sort = { key: k, dir: BS.sort.key === k ? -BS.sort.dir : -1 }; drawBillingTable(body, d); });
    $$('[data-drill]', body).forEach((tr) => tr.onclick = () => {
      const k = tr.dataset.drill;
      const map = { municipality: ['municipality', 'cluster'], cluster: ['cluster', 'field'], field: ['fieldCode', 'tapper'], area: ['area', 'field'], owner: ['owner', 'tapper'] }[g];
      if (!map) return;
      BS.filters = Object.assign({}, BS.filters, { [map[0]]: k }); BS.groupBy = map[1]; App.render();
    });
  }

  function weekChart(el, series, unit) {
    if (!el) return;
    if (!series.length) { el.innerHTML = '<p class="muted small chart-empty">No data</p>'; return; }
    const W = Math.max(300, el.clientWidth || 500), H = 210, ml = 58, mr = 12, mt = 16, mb = 26;
    const band = (W - ml - mr) / series.length, bw = Math.max(2, Math.min(56, band - 2));
    const maxV = Math.max(...series.map((s) => s.amount)) || 1;
    const p10 = Math.pow(10, Math.floor(Math.log10(maxV))); const max = Math.ceil(maxV * 1.1 / p10) * p10;
    const y = (v) => mt + (H - mt - mb) * (1 - v / max);
    let g = '';
    [0, 0.5, 1].forEach((f) => { g += `<line x1="${ml}" x2="${W - mr}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#ECE7DA"/><text x="${ml - 8}" y="${y(max * f) + 4}" text-anchor="end" class="ax">₱${num(max * f / 1000, max >= 10000 ? 0 : 1)}k</text>`; });
    const step = Math.max(1, Math.ceil(series.length / Math.floor((W - ml - mr) / 54)));
    series.forEach((s, i) => {
      const x = ml + band * i + (band - bw) / 2, top = y(s.amount), base = y(0), r = Math.min(4, bw / 2, base - top);
      g += `<path class="bar" data-i="${i}" fill="${GREEN}" d="M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${base} Z"/>`;
      g += `<rect class="hit" data-i="${i}" x="${ml + band * i}" y="${mt}" width="${band}" height="${H - mt - mb}" fill="transparent"/>`;
      if (i % step === 0) g += `<text x="${ml + band * i + band / 2}" y="${H - 8}" text-anchor="middle" class="ax">${esc(s.label)}</text>`;
    });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="chart" role="img" aria-label="Earnings per week">${g}</svg>`;
    let tip = document.querySelector('.chart-tip'); if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; document.body.appendChild(tip); }
    const svg = $('svg', el);
    svg.addEventListener('pointermove', (e) => {
      const hit = e.target.closest('[data-i]'); if (!hit) return;
      const s = series[Number(hit.dataset.i)];
      $$('.bar', svg).forEach((b) => b.classList.toggle('dim', b.dataset.i !== hit.dataset.i));
      tip.innerHTML = `<div class="tip-head">${esc(s.label)} · ${esc(s.period || (fmtDate(s.from) + ' – ' + fmtDate(s.to)))}</div><div class="tip-row"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="${GREEN}" stroke-width="3"/></svg><b>${peso(s.amount)}</b><span>total paid</span></div><div class="tip-row plain"><b>${peso(s.sapPayable)}</b><span>sap payable</span></div><div class="tip-row plain"><b>${num(s.kg, 1)} ${unit}</b><span>billed</span></div><div class="tip-row plain"><b>${peso(s.pricePerKg)}</b><span>per ${unit}</span></div><div class="tip-row plain"><b>${s.tappers}</b><span>people paid</span></div>`;
      tip.style.display = 'block';
      const tw = tip.offsetWidth; let left = e.clientX + 14; if (left + tw > innerWidth - 8) left = e.clientX - tw - 14;
      tip.style.left = left + 'px'; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 10) + 'px';
    });
    svg.addEventListener('pointerleave', () => { tip.style.display = 'none'; $$('.bar', svg).forEach((b) => b.classList.remove('dim')); });
  }

  async function exportBilling(d) {
    if (!window.XLSX) return toast('Excel library not loaded – connect once to cache it', 'warn');
    let earners = d.topEarners;
    if (d.range.groupBy !== 'tapper') {
      try { const r = await HarvestAPI.call('getBillingSummary', { dateFrom: d.range.from, dateTo: d.range.to, filters: BS.filters, groupBy: 'tapper' }); earners = r.groups; } catch (e) { /* use top earners */ }
    }
    const wb = XLSX.utils.book_new();
    const t = d.totals;
    const feeCols = (x) => ({ 'Caretaker fee': x.fees.caretakerFee, 'Training fee': x.fees.trainingFee, 'Hauling fee': x.fees.haulingFee, Incentive: x.fees.incentive, Additional: x.fees.additional, Deduction: x.fees.deduction });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Sap billing summary', `${d.range.from} to ${d.range.to}`], ['Filters', JSON.stringify(BS.filters)], [], ['Tapper total amount (₱)', t.amount], ['Caretaker total (₱)', d.caretakers ? d.caretakers.amount : 0], ['All pay (₱)', d.grandTotal], ['Sap payable (₱)', t.sapPayable], ['Other pay (₱)', t.otherPay], [`Sap billed (${d.unit})`, t.kg], [`Price per ${d.unit} (₱)`, t.pricePerKg], ['People paid', t.tappers]]), 'Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(earners.map((x) => Object.assign({ Rank: x.rank, Tapper: x.tapper || x.key, 'Field(s)': x.fields, [`Sap (${d.unit})`]: x.kg, 'Sap payable (₱)': x.sapPayable, [`Price per ${d.unit}`]: x.pricePerKg }, feeCols(x), { 'Total amount (₱)': x.amount, 'Cut-offs': x.periods }))), 'Per tapper');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.groups.map((x) => Object.assign({ Rank: x.rank, [d.range.groupBy]: x.key, Cluster: x.cluster, Municipality: x.municipality, [`Sap (${d.unit})`]: x.kg, 'Sap payable (₱)': x.sapPayable, [`Price per ${d.unit}`]: x.pricePerKg, 'Min price': x.minPrice, 'Max price': x.maxPrice }, feeCols(x), { 'Total amount (₱)': x.amount, People: x.tappers }))), ('By ' + d.range.groupBy).slice(0, 31));
    if (d.caretakers && d.caretakers.count) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.caretakers.list.map((x) => Object.assign({ Caretaker: x.caretaker, 'Field(s)': x.fields }, d.caretakers.weekCols.reduce((o, c) => { o[c.label + ' (' + c.period + ')'] = x.weeks[c.week]; return o; }, {}), { [`${d.unit} handled`]: x.caretakerQty, 'Caretaker fee (₱)': x.caretakerFee, 'Total (₱)': x.amount }))), 'Caretakers');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.series.map((s) => ({ Week: s.label, 'Cut-off': s.period, From: s.from, To: s.to, [`Sap (${d.unit})`]: s.kg, 'Sap payable (₱)': s.sapPayable, 'Total amount (₱)': s.amount, [`Price per ${d.unit}`]: s.pricePerKg, People: s.tappers }))), 'Per week');
    XLSX.writeFile(wb, `sap-billing-${d.range.from}-to-${d.range.to}.xlsx`);
  }

  async function ratesModal() {
    if (!navigator.onLine) return toast('Price rates need a connection', 'warn');
    App.loading(true, 'Loading price rates…');
    let r; try { r = await HarvestAPI.call('getPriceRates', {}); } catch (e) { App.loading(false); return toast(e.message, 'error'); }
    App.loading(false);
    const list = r.rates.slice().sort((a, b) => (a.level + a.key).localeCompare(b.level + b.key));
    const m = modal({
      title: '💲 Sap price rates', wide: true,
      body: `<p class="muted small">Used when the billing sheet has no Price or Amount column. The most specific matching rate wins: <b>tapper → field → cluster → area → billing scheme → all</b>. Optional brix range for quality-based prices (e.g. ₱32 when brix ≥ 16). Add a new rate with a later “effective from” date when prices change – older dates keep the old price.</p>
        ${r.options.error ? `<div class="banner banner-warn small">${esc(r.options.error)}</div>` : ''}
        <div class="table-wrap"><table class="table small"><thead><tr><th>Level</th><th>For</th><th class="num">₱ per kg</th><th>Brix</th><th>Effective</th><th>Active</th><th>Notes</th><th></th></tr></thead><tbody>
        ${list.map((x) => `<tr><td>${esc(x.level)}</td><td><b>${esc(x.key)}</b></td><td class="num">${peso(x.pricePerKg)}</td><td>${x.minBrix !== '' || x.maxBrix !== '' ? `${esc(x.minBrix || 'any')}–${esc(x.maxBrix || 'any')}` : 'any'}</td><td class="nowrap">${esc(x.effectiveFrom || '—')} → ${esc(x.effectiveTo || 'open')}</td><td>${x.isActive ? '✓' : '✗'}</td><td>${esc(x.notes || '')}</td><td>${r.canEdit ? `<button class="btn btn-ghost btn-sm" data-edit-r="${esc(x.rateId)}">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No price rates yet – add one per billing scheme (e.g. Bataraza, Rizal).</td></tr>'}
        </tbody></table></div>${r.canEdit ? '' : '<p class="muted small">Only Administrators and Management can change prices.</p>'}`,
      actions: [{ label: 'Close' }].concat(r.canEdit ? [{ label: '＋ Add price', cls: 'btn-primary', onClick: () => { rateForm(null, r); } }] : [])
    });
    $$('[data-edit-r]', m.el).forEach((b) => b.onclick = () => { m.close(); rateForm(list.find((x) => x.rateId === b.dataset.editR), r); });
  }
  function rateForm(x, r) {
    x = x || { level: 'scheme', isActive: true, effectiveFrom: iso(new Date()).slice(0, 8) + '01' };
    const keyOpts = (lvl) => ((r.options && r.options[lvl]) || []).map((k) => `<option ${k === x.key ? 'selected' : ''}>${esc(k)}</option>`).join('');
    modal({
      title: x.rateId ? 'Edit price' : 'Add price', body: `<div class="form-grid">
        <div class="form-group"><label class="form-label">Level</label><select class="form-input" id="rf-level">${r.levels.map((l) => `<option ${l === x.level ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">For</label><select class="form-input" id="rf-key">${keyOpts(x.level)}</select></div>
        <div class="form-group"><label class="form-label">Price per kg (₱) *</label><input class="form-input" type="number" step="0.01" min="0" id="rf-price" value="${esc(x.pricePerKg ?? '')}"></div>
        <div class="form-group"><label class="form-label">Status</label><select class="form-input" id="rf-active"><option value="1">Active</option><option value="0" ${x.isActive === false ? 'selected' : ''}>Inactive</option></select></div>
        <div class="form-group"><label class="form-label">Min brix (optional)</label><input class="form-input" type="number" step="0.1" id="rf-minb" value="${esc(x.minBrix ?? '')}"></div>
        <div class="form-group"><label class="form-label">Max brix (optional)</label><input class="form-input" type="number" step="0.1" id="rf-maxb" value="${esc(x.maxBrix ?? '')}"></div>
        <div class="form-group"><label class="form-label">Effective from</label><input class="form-input" type="date" id="rf-from" value="${esc(x.effectiveFrom || '')}"></div>
        <div class="form-group"><label class="form-label">Effective to (optional)</label><input class="form-input" type="date" id="rf-to" value="${esc(x.effectiveTo || '')}"></div>
        <div class="form-group span-2"><label class="form-label">Notes</label><input class="form-input" id="rf-notes" value="${esc(x.notes || '')}"></div></div><div class="form-error hidden" id="rf-err"></div>`,
      actions: [{ label: 'Cancel', onClick: () => { ratesModal(); } }, { label: 'Save price', cls: 'btn-primary', onClick: async () => {
        try {
          await HarvestAPI.call('savePriceRate', { rate: { rateId: x.rateId, level: $('#rf-level').value, key: $('#rf-key').value, pricePerKg: $('#rf-price').value, minBrix: $('#rf-minb').value, maxBrix: $('#rf-maxb').value, effectiveFrom: $('#rf-from').value, effectiveTo: $('#rf-to').value, isActive: $('#rf-active').value === '1', notes: $('#rf-notes').value } });
          toast('Price saved', 'success'); App.render(); setTimeout(ratesModal, 300);
        } catch (e) { const er = $('#rf-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }]
    });
    $('#rf-level').onchange = (e) => { x.level = e.target.value; $('#rf-key').innerHTML = keyOpts(x.level); };
  }
})();
