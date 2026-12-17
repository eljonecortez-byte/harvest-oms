/**
 * Harvest OMS – Operational Palm Dashboard (palms.js)
 *  #operational-palms : the 7 palm categories per week, laid out like the Palm Definitions Flow.
 *  Every rented palm is in exactly one category, so each week the categories must add up to the
 *  rented palms of the field. Moves between weeks are worked out along the arrows of the flow.
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, fmtDate, timeAgo } = App;
  const COL = { available: '#5B9BD5', preop: '#E0A526', op: '#1B6B45', active: '#52B788', inactive: '#A0693F', rest: '#8A8F8C', unavail: '#C0392B', rented: '#14342A' };
  const LBL = { available: 'Available', preop: 'Pre-Operational', op: 'Operational', active: 'Active', inactive: 'Inactive', rest: 'Rest', unavail: 'Unavailable', rented: 'Rented' };
  const ORDER = ['available', 'preop', 'op', 'active', 'inactive', 'rest', 'unavail'];      // flow order
  const STACK = ['op', 'active', 'preop', 'available', 'inactive', 'rest', 'unavail'];      // bottom → top in the graph
  // what a palm in each category has (1 = yes, 0 = no, 2 = lead tapper) – from the Palm Definitions Flow
  const REQ = {
    op: [['Tapper', 1], ['Ladder', 1], ['Flower', 1], ['Container', 1]],
    active: [['Tapper', 0], ['Lead tapper', 2], ['Ladder', 1], ['Flower', 1], ['Container', 1]],
    preop: [['Tapper / lead', 1], ['Ladder', 1], ['Flower', 1], ['Container', 0]],
    available: [['Tapper', 0], ['Ladder', 1], ['Flower', 1], ['Container', 0]],
    inactive: [['Tapper', 0], ['Ladder', 1], ['Flower', 0], ['Container', 0]],
    rest: [['Tapper', 0], ['Ladder', 0], ['Flower', 0], ['Container', 0]],
    unavail: [['Tapper', 0], ['Ladder', 0], ['Flower', 1], ['Container', 0]]
  };
  const num = (v, dp) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 }));
  const sgn = (d) => (d > 0 ? '+' + num(d) : d < 0 ? '−' + num(-d) : '±0');
  const chg = (d) => `<b class="${d > 0 ? 'pf-up' : d < 0 ? 'pf-dn' : 'pf-z'}">${sgn(d)}</b>`;
  const tot = (v) => ORDER.reduce((s, k) => s + (Number(v && v[k]) || 0), 0);
  const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);

  // ISO weeks on the device (for the week picker)
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function isoWeek(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()), day = (d.getDay() + 6) % 7;
    const mon = new Date(d); mon.setDate(d.getDate() - day);
    const thu = new Date(mon); thu.setDate(mon.getDate() + 3);
    const jan1 = new Date(thu.getFullYear(), 0, 1), no = 1 + Math.floor(((thu - jan1) / 86400000) / 7);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    return { key: thu.getFullYear() + '-W' + String(no).padStart(2, '0'), no, from: ymd(mon), to: ymd(sun) };
  }
  function weekChoices() { const out = [], t = new Date(); for (let i = 0; i < 52; i++) { const d = new Date(t); d.setDate(t.getDate() - 7 * i); out.push(isoWeek(d)); } return out; }
  const wkRange = (w) => `${fmtShort(w.from)} – ${fmtShort(w.to)}`;
  function fmtShort(s) { const d = new Date(s + 'T00:00:00'); return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + (s.slice(0, 4) !== String(new Date().getFullYear()) ? ', ' + s.slice(0, 4) : ''); }

  async function load(q, cacheKey) {
    if (navigator.onLine) {
      try { const data = await HarvestAPI.call('getPalmFlow', q, { timeout: 60000 }); const at = new Date().toISOString(); await HarvestDB.setConfig(cacheKey, { data, at }); return { data, at, fresh: true }; }
      catch (e) { return Object.assign({ error: e.message }, (await HarvestDB.getConfig(cacheKey)) || {}); }
    }
    return Object.assign({ offline: true }, (await HarvestDB.getConfig(cacheKey)) || {});
  }
  const freshNote = (res) => (res.fresh ? `<span class="muted small">Updated ${timeAgo(res.at)}</span>` : `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – data from ${timeAgo(res.at)}</span>`);

  // ===========================================================================
  // Page
  // ===========================================================================
  const PS = { week: '', weeks: 8, filters: {}, view: 'palms', last: null };
  App.routes['operational-palms'] = async (arg, isCurrent) => {
    if (!App.perms.sap) return '<div class="card"><h3>The palm dashboard is not available for your role</h3></div>';
    if (arg) { PS.filters = { fieldCode: arg }; }
    const opts = (PS.last && PS.last.filterOptions) || {};
    const sel = (key, list, label) => `<select class="form-input" data-f="${key}"><option value="">${label}</option>${(list || []).map((x) => `<option ${PS.filters[key] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    const wk = weekChoices(), cur = PS.week || wk[0].key;
    const root = document.createElement('div');
    root.innerHTML = `<div class="card sap-filters">
        <div class="chips-row">${[[6, '6 weeks'], [8, '8 weeks'], [12, '12 weeks'], [26, '26 weeks']].map(([n, l]) => `<button class="seg ${PS.weeks === n ? 'active' : ''}" data-w="${n}">${l}</button>`).join('')}</div>
        <div class="filters">
          <label class="mini-label">Week<select class="form-input" id="pf-week">${wk.map((w) => `<option value="${w.key}" ${w.key === cur ? 'selected' : ''}>Week ${w.no} · ${wkRange(w)}${w === wk[0] ? ' (this week)' : ''}</option>`).join('')}</select></label>
          ${sel('municipality', opts.municipalities, 'All municipalities')}${sel('cluster', opts.clusters, 'All clusters')}${sel('fieldCode', opts.fields, 'All fields')}
          <button class="btn btn-ghost btn-sm" data-reset>Reset</button>
          <button class="btn btn-secondary btn-sm" id="pf-xls">⬇ Excel</button>
          <button class="btn btn-secondary btn-sm hidden" id="pf-rent">✏️ Rented palms</button>
        </div></div>
      <div id="pf-body" class="${PS.last ? 'refetching' : ''}"><div class="loading-inline">Adding up the palm reports…</div></div>`;
    $$('[data-w]', root).forEach((b) => b.onclick = () => { PS.weeks = +b.dataset.w; App.render(); });
    $('#pf-week', root).onchange = (e) => { PS.week = e.target.value; App.render(); };
    $$('[data-f]', root).forEach((s) => s.onchange = () => { PS.filters[s.dataset.f] = s.value || undefined; if (s.dataset.f !== 'fieldCode') PS.filters.fieldCode = undefined; go(); });
    $('[data-reset]', root).onclick = () => { PS.filters = {}; PS.week = ''; PS.weeks = 8; go(); };
    const go = () => (App.currentRoute().arg ? App.go('#operational-palms') : App.render());
    setTimeout(async () => {
      const q = { week: cur, weeks: PS.weeks, filters: PS.filters };
      const res = await load(q, 'pfCache:' + JSON.stringify(q));
      if (!isCurrent()) return;
      const body = $('#pf-body', root);
      body.className = '';
      if (!res.data) { body.innerHTML = `<div class="card"><h3>Palm data not available</h3><p class="text-err">${esc(res.offline ? 'Offline and not loaded on this device before.' : res.error)}</p></div>`; return; }
      const first = !PS.last; PS.last = res.data;
      if (first && (res.data.filterOptions.fields || []).length) { App.render(); return; }
      if (res.data.canEditRented) { const b = $('#pf-rent', root); b.classList.remove('hidden'); b.textContent = '✏️ Fields: type & rented palms'; b.onclick = () => rentedModal(res.data); }
      $('#pf-xls', root).onclick = () => exportXls(res.data);
      draw(body, res.data, res);
    }, 0);
    return root;
  };

  function draw(body, d, res) {
    const S = d.series, cur = S[S.length - 1], prev = S[S.length - 2];
    const field = PS.filters.fieldCode;
    const scopeName = field || PS.filters.cluster || PS.filters.municipality || 'All fields';
    const curT = tot(cur.vals), prevT = tot(prev.vals), gap = cur.checkedTotal - cur.checkedRented;
    const rentedKnown = cur.rentedFields > 0, allRented = rentedKnown && cur.rentedFields === cur.fields + cur.noData;
    const noRented = d.fields.filter((f) => f.rented === null);
    const P = PS.view === 'pct';
    const show = (v, base) => (P ? num(pct(v, base), 1) + '%' : num(v));
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">🌴 ${esc(scopeName)} · Week ${d.week.no} <span class="muted small">${wkRange(d.week)}</span></h3>${freshNote(res)}</div>
      ${!rentedKnown && d.fields.length ? `<div class="banner banner-info">📌 No rented palms are set yet${field ? ' for ' + esc(field) : ''}, so the weeks can't be checked against the lease. ${d.canEditRented ? '<button class="btn btn-primary btn-sm" data-rent>✏️ Set rented palms</button>' : 'Ask an Administrator or Harvest Officer to set them.'}</div>` : noRented.length && d.canEditRented ? `<div class="banner banner-info small">${noRented.length} field(s) have no rented palms set: ${noRented.slice(0, 6).map((f) => esc(f.field)).join(', ')}${noRented.length > 6 ? ' …' : ''}. <button class="btn btn-ghost btn-sm" data-rent>Set them</button></div>` : ''}
      ${completeHtml(d, cur)}
      <div class="pf-tiles">
        <div class="pf-tile" style="--c:${COL.rented}"><div class="pf-tl">Rented palms</div><div class="pf-tv">${rentedKnown ? num(cur.rented) : '—'}</div><div class="pf-ts">${rentedKnown ? `${cur.rentedFields} field(s)` : 'not set'}${rentedKnown && gap ? ` · <span class="pf-dn">${gap < 0 ? num(-gap) + ' missing' : num(gap) + ' too many'}</span>` : ''}</div></div>
        ${ORDER.map((k) => `<div class="pf-tile" style="--c:${COL[k]}"><div class="pf-tl">${LBL[k]}</div><div class="pf-tv">${show(cur.vals[k], curT)}</div><div class="pf-ts">${P ? num(cur.vals[k]) + ' palms' : num(pct(cur.vals[k], curT), 1) + '%'} · ${chg(cur.vals[k] - prev.vals[k])}</div></div>`).join('')}
      </div>
      <div class="card"><div class="pf-fhead"><div><h3 class="card-title">Palm Definitions Flow · Week ${prev.no} → Week ${cur.no}</h3>
          <p class="muted small">Big number = palms in that category in Week ${cur.no}. Gold arrows = palms that moved this week (number on the arrow). ✓ / ✗ = what a palm in that category has.</p></div>
          <div class="seg-group"><button class="seg ${P ? '' : 'active'}" data-v="palms">Palms</button><button class="seg ${P ? 'active' : ''}" data-v="pct">%</button></div></div>
        <div class="pf-fwrap"><div><p class="pf-swipe muted tiny">↔ Swipe sideways to see the whole flow</p><div class="pf-flow-scroll">${flowSvg(cur, prev, P, rentedKnown ? cur.rented : null, gap)}</div></div>
          <div class="pf-side">${movesHtml(cur, curT, prevT, rentedKnown)}</div></div></div>
      <div class="grid-2 pf-grid">
        <div class="card"><div class="card-header"><h3 class="card-title">Palms by category per week</h3></div>
          <p class="muted small">Only that week's reports. Dashed line = rented palms. ✓ = every field reported and adds up · ⚠ = a field is off · … = not everyone has reported. Tap a week to open it.</p>
          <div id="pf-chart">${chartSvg(S.slice(1), d.week.key)}</div>
          <div class="pf-leg">${STACK.map((k) => `<span><i style="background:${COL[k]}"></i>${LBL[k]}</span>`).join('')}<span><b class="pf-dash">– – –</b> Rented</span></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">${esc(scopeName)} · Week ${prev.no} → ${cur.no}</h3></div>
          <div class="table-wrap"><table class="table pf-tbl"><thead><tr><th>Category</th><th class="num">W${prev.no}</th><th class="num">W${cur.no}</th><th class="num">Change</th><th class="num">%</th></tr></thead><tbody>
          ${ORDER.map((k) => `<tr><td><i class="pf-dot" style="background:${COL[k]}"></i>${LBL[k]}</td><td class="num">${num(prev.vals[k])}</td><td class="num">${num(cur.vals[k])}</td><td class="num">${chg(cur.vals[k] - prev.vals[k])}</td><td class="num muted">${num(pct(cur.vals[k], curT), 1)}%</td></tr>`).join('')}
          <tr class="pf-total"><td>Total of the 7</td><td class="num">${num(prevT)}</td><td class="num">${num(curT)}</td><td class="num">${chg(curT - prevT)}</td><td></td></tr>
          ${rentedKnown ? `<tr class="pf-total ${gap ? 'bad' : 'ok'}"><td>Rented palms${cur.checkedRented !== cur.rented ? ' <span class="tiny">(reported fields)</span>' : ''}</td><td class="num">${num(prev.checkedRented)}</td><td class="num">${num(cur.checkedRented)}</td><td class="num">${!gap ? '✓ adds up' : (gap < 0 ? num(-gap) + ' missing' : num(gap) + ' too many')}</td><td></td></tr>
          ${cur.checkedRented !== cur.rented ? `<tr><td colspan="5" class="muted tiny">${num(cur.rented - cur.checkedRented)} rented palms are in fields with no report yet${cur.checkedTotal !== curT ? ` · ${num(curT - cur.checkedTotal)} reported palms are in fields with no rented number` : ''}.</td></tr>` : ''}` : ''}
          </tbody></table></div>
          ${field ? fieldTrend(d.fields.find((f) => f.field === field)) : ''}</div>
      </div>
      ${field && d.breakdown ? breakdownCard(field, d) : ''}
      <div class="card"><div class="card-header"><h3 class="card-title">Balance check · Week ${cur.no}</h3><span class="muted small">${cur.balanced} balanced · ${cur.off} off · ${cur.partial} partly reported · ${cur.noData} no report${cur.unset ? ` · ${cur.unset} no rented number` : ''}</span></div>
        <p class="muted small">Only the reports filed for Week ${cur.no}, per field, compared with the rented palms. A field is checked once every expected tapper has reported. Off by even 1 palm, or a move that skips a step of the flow, is flagged in the Discrepancy Center. Tap a field to see its own flow.</p>
        <div class="table-wrap"><table class="table pf-tbl"><thead><tr><th>Field</th><th class="num">Rented</th><th class="num">Reported total</th><th class="num">Difference</th><th class="num">Tappers</th><th>Status</th><th>Last report</th></tr></thead><tbody>
        ${d.fields.map((f) => `<tr class="clickable ${f.field === field ? 'row-sel' : ''}" data-field="${esc(f.field)}"><td><b>${esc(f.field)}</b> <span class="pf-ft ${f.fieldType === 'Farm' ? 'farm' : ''}" title="${f.fieldType === 'Farm' ? 'Farm – no ladder needed' : 'Rented – ladders needed'}">${f.fieldType === 'Farm' ? '🌴 Farm' : '🪜 Rented'}</span><div class="muted tiny">${esc(f.cluster || '')}${f.fieldType !== 'Farm' ? ' · ' + num(f.laddersInUse) + ' ladders' : ''}${f.tappers ? ' · ' + f.tappers + ' tapper' + (f.tappers > 1 ? 's' : '') : ''}</div></td>
          <td class="num">${num(f.rented)}</td><td class="num">${num(f.total)}</td><td class="num">${f.rented !== null && f.total !== null && f.status !== 'partial' ? (f.total === f.rented ? '0' : sgn(f.total - f.rented)) : '—'}</td>
          <td class="num">${f.expected ? `${f.expected - f.missingTappers.length} / ${f.expected}` : (f.tappers || '—')}</td><td>${statusBadge(f)}</td><td class="small">${f.lastReport ? esc(fmtDate(f.lastReport)) : '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No fields with palm reports or rented palms in your area.</td></tr>'}
        </tbody></table></div>
        <p class="muted small">Rented = Available + Pre-Operational + Operational + Active + Inactive + Rest + Unavailable. A tapper who left (Resigned, Transferred, AWOL…) stops counting – their palms must be reported by the next tapper or lead tapper.</p></div>`;
    $$('[data-v]', body).forEach((b) => b.onclick = () => { PS.view = b.dataset.v; draw(body, d, res); });
    $$('[data-rent]', body).forEach((b) => b.onclick = () => rentedModal(d));
    $$('[data-field]', body).forEach((tr) => tr.onclick = () => { PS.filters.fieldCode = PS.filters.fieldCode === tr.dataset.field ? undefined : tr.dataset.field; App.render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    $$('[data-wk]', body).forEach((g) => g.onclick = () => { PS.week = g.dataset.wk; App.render(); });
    $$('[data-cl-open]', body).forEach((b) => b.onclick = () => { PS.filters = { cluster: b.dataset.clOpen }; App.render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    $$('[data-remind]', body).forEach((b) => b.onclick = async () => {
      const c = (d.clusters || []).find((x) => x.cluster === b.dataset.remind);
      if (!(await App.confirmBox('Send reminder?', `Send <b>${esc(c.supervisors.map((s) => s.name).join(', '))}</b> a message with the ${c.missing.length} field(s) of <b>${esc(c.name)}</b> that have not reported for Week ${d.week.no}?`, '🔔 Send reminder'))) return;
      b.disabled = true;
      try { const r = await HarvestAPI.call('remindPalmReports', { week: d.week.key, cluster: c.cluster }); toast(`Reminder sent to ${r.sent.join(', ')}${r.failed.length ? ' – not sent: ' + r.failed.join('; ') : ''}`, r.failed.length ? 'warn' : 'success', 6000); App.render(); }
      catch (e) { toast(e.message, 'error'); b.disabled = false; }
    });
    $$('[data-rec]', body).forEach((tr) => tr.onclick = () => { if (App.serverRecordModal) App.serverRecordModal(tr.dataset.rec, 'operational_palm', () => App.render()); });
  }

  /** Week completeness: which fields / tappers have sent their Operational Palm report for this week. */
  function completeHtml(d, cur) {
    const F = d.fields, done = F.filter((f) => ['ok', 'off', 'jump', 'unset'].includes(f.status)), part = F.filter((f) => f.status === 'partial'), none = F.filter((f) => f.status === 'none');
    const pctT = cur.expectedTappers ? Math.round(cur.reportedTappers / cur.expectedTappers * 100) : (F.length ? Math.round(done.length / F.length * 100) : 0);
    const isNow = d.week.key === d.current;
    return `<div class="card pf-done"><div class="card-header"><h3 class="card-title">📋 Week ${d.week.no} – who has reported</h3><span class="muted small">${isNow ? 'this week' : wkRange(d.week)}</span></div>
      <div class="pf-dgrid"><div><div class="pf-dbig ${done.length === F.length && F.length ? 'ok' : ''}">${done.length}<small> / ${F.length} fields complete</small></div>
        <div class="pf-dbar"><span style="width:${F.length ? done.length / F.length * 100 : 0}%"></span><span class="p" style="width:${F.length ? part.length / F.length * 100 : 0}%"></span></div>
        <div class="small muted">${cur.reportedTappers} of ${cur.expectedTappers} expected tappers reported (${pctT}%) · ${part.length} field(s) partly reported · ${none.length} with no report</div></div>
        <div class="pf-dmiss">${part.concat(none).slice(0, 8).map((f) => `<div class="pf-dm" data-field="${esc(f.field)}"><b>${esc(f.field)}</b> <span class="muted tiny">${esc(f.cluster || '')}</span><div class="small ${f.status === 'none' ? 'text-err' : 'text-warn'}">${f.status === 'none' ? 'No report yet' + (f.missingTappers.length ? ': ' + esc(f.missingTappers.join(', ')) : '') : 'Missing: ' + esc(f.missingTappers.join(', '))}</div></div>`).join('') || (F.length ? '<div class="pf-dm ok">✓ Every field has reported for this week.</div>' : '')}
          ${part.length + none.length > 8 ? `<div class="muted small">+ ${part.length + none.length - 8} more in the balance check below</div>` : ''}</div></div>
      ${clusterTable(d)}
      <p class="muted tiny" style="margin:8px 0 0">Expected tappers = tappers listed under the field in Master Data, plus anyone who reported there in the last 8 weeks and has not left. Only reports filed for Week ${d.week.no} count – nothing is carried over from earlier weeks.</p></div>`;
  }
  /** Completeness per cluster with its supervisor and a reminder button. */
  function clusterTable(d) {
    const C = d.clusters || [];
    if (!C.length || (C.length === 1 && PS.filters.cluster && !d.canRemind)) return '';
    return `<h4 class="pf-sub">By cluster</h4><div class="table-wrap"><table class="table pf-tbl pf-cl"><thead><tr><th>Cluster</th><th>Supervisor</th><th>Fields complete</th><th class="num">Tappers</th><th>Still missing</th><th></th></tr></thead><tbody>
      ${C.map((c) => { const pc = c.fields ? Math.round(c.complete / c.fields * 100) : 0; const done = !c.missing.length;
        return `<tr><td><b>${esc(c.name)}</b>${c.off ? `<div class="tiny text-err">${c.off} field(s) don't add up</div>` : ''}</td>
        <td class="small">${c.supervisors.map((s) => esc(s.name)).join(', ') || '<span class="text-warn">no supervisor set</span>'}</td>
        <td><div class="pf-clbar"><span style="width:${pc}%"></span></div><span class="small"><b>${c.complete}</b> / ${c.fields}${c.partial ? ` · ${c.partial} partly` : ''}</span></td>
        <td class="num small">${c.reported} / ${c.expected}</td>
        <td class="small pf-clmiss">${done ? '<span class="text-ok">✓ all reported</span>' : esc(c.missing.slice(0, 3).map((m) => m.field + (m.tappers.length ? ' (' + m.tappers.join(', ') + ')' : '')).join('; ')) + (c.missing.length > 3 ? ` <span class="muted">+${c.missing.length - 3} more</span>` : '')}</td>
        <td class="pf-clact"><button class="btn btn-ghost btn-sm" data-cl-open="${esc(c.cluster)}">Open</button>${d.canRemind && !done && c.supervisors.length ? `<button class="btn btn-secondary btn-sm" data-remind="${esc(c.cluster)}">🔔 Remind</button>` : ''}
          ${c.reminded ? `<div class="tiny muted">reminded ${esc(timeAgo(c.reminded.at))}</div>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>`;
  }
  function statusBadge(f) {
    if (f.status === 'partial') return `<span class="pf-bd wait">⏳ ${f.missingTappers.length} tapper${f.missingTappers.length > 1 ? 's' : ''} not reported: ${esc(f.missingTappers.slice(0, 3).join(', '))}${f.missingTappers.length > 3 ? '…' : ''}</span>`;
    if (f.status === 'ok') return '<span class="pf-bd ok">✓ Balanced</span>';
    if (f.status === 'jump') return `<span class="pf-bd bad">⚠ ${f.jumps.map((j) => `${LBL[j.from]} → ${LBL[j.to]}`).join(', ')} skips steps</span>`;
    if (f.status === 'off') { const d = f.total - f.rented; return `<span class="pf-bd bad">⚠ ${num(Math.abs(d))} palm${Math.abs(d) > 1 ? 's' : ''} ${d < 0 ? 'missing' : 'too many'}</span>`; }
    if (f.status === 'unset') return '<span class="pf-bd wait">No rented number</span>';
    return `<span class="pf-bd bad">⏳ No report yet${f.missingTappers && f.missingTappers.length ? ': ' + esc(f.missingTappers.slice(0, 3).join(', ')) + (f.missingTappers.length > 3 ? '…' : '') : ''}</span>`;
  }
  function movesHtml(cur, curT, prevT, rentedKnown) {
    const mv = Object.keys(cur.moves).map((m) => { const [a, b] = m.split('>'); return { a, b, n: cur.moves[m] }; }).sort((x, y) => y.n - x.n);
    const pill = (k) => `<span class="pf-pill" style="--c:${COL[k]}">${LBL[k]}</span>`;
    const ok = !cur.off && !cur.missing && !cur.extra && !cur.jumps.length && !cur.partial && !cur.noData;
    return `<h4>Moves this week</h4>${mv.map((m) => `<div class="pf-mv">${pill(m.a)}<span>→ <b>${num(m.n)}</b> →</span>${pill(m.b)}</div>`).join('') || '<p class="muted small">No palm changed category this week.</p>'}
      ${cur.jumps.length ? `<h4 class="pf-warn">Skipped steps</h4>${cur.jumps.map((j) => `<div class="pf-mv jump">${pill(j.from)}<span>⇢ <b>${num(j.n)}</b> ⇢</span>${pill(j.to)}<span class="muted tiny">${esc(j.field)}</span></div>`).join('')}` : ''}
      <div class="pf-note ${ok ? '' : 'bad'}">Total before <b>${num(prevT)}</b> · after <b>${num(curT)}</b>${cur.off ? ` · <b>${cur.off}</b> field(s) don't add up` : ''} ${ok ? '✓' : '⚠'}<br>
      ${cur.missing ? `${num(cur.missing)} palm(s) left a category without showing up in another. ` : ''}${cur.extra ? `${num(cur.extra)} palm(s) appeared without leaving another category. ` : ''}${cur.newRented ? `${num(cur.newRented)} newly rented palm(s). ` : ''}${ok ? 'Every move follows an arrow.' : 'See the balance check below.'}${cur.partial || cur.noData ? '<br><span class="muted">Moves are worked out only for fields where every tapper reported in both weeks.</span>' : ''}</div>`;
  }
  /** Which reports make up a field's numbers – one counted report per tapper + category, plus the ones they replaced. */
  function breakdownCard(field, d) {
    const B = d.breakdown, used = B.filter((b) => b.counted), old = B.filter((b) => !b.counted);
    const short = { available: 'Av', preop: 'PO', op: 'Op', active: 'Ac', inactive: 'In', rest: 'Re', unavail: 'Un' };
    const row = (b) => `<tr class="clickable ${b.counted ? '' : 'pf-old'}" data-rec="${esc(b.txnId)}"><td><b>${esc(b.tapper)}</b><div class="muted tiny">${esc(b.tapperStatus || '')}</div></td><td>${esc(b.category)}</td>
      <td>${esc(fmtDate(b.date))}${b.weekNo ? ` <span class="muted tiny">W${b.weekNo}</span>` : ''}</td><td class="mono tiny">${esc(b.refNo)}</td><td class="small">${esc(b.by)}</td>
      <td>${/review/i.test(b.status) ? `<span class="pf-bd wait">${esc(b.status)}</span>` : `<span class="muted small">${esc(b.status)}</span>`}</td>
      ${ORDER.map((k) => `<td class="num ${b.vals[k] ? '' : 'muted'}">${num(b.vals[k])}</td>`).join('')}<td class="num"><b>${num(b.total)}</b></td>
      <td>${b.counted ? '<span class="pf-bd ok">✓ counted</span>' : `<span class="muted tiny">${esc(b.why)}</span>`}</td></tr>`;
    const fx = d.fields.find((x) => x.field === field) || {};
    const miss = (fx.missingTappers || []).length ? `<div class="banner banner-warn small">⏳ Not reported for Week ${d.week.no}: <b>${esc(fx.missingTappers.join(', '))}</b>. Pick Week ${d.week.no} on the Operational Palm form to send a late report.</div>` : '';
    return `<div class="card"><div class="card-header"><h3 class="card-title">🧾 Reports behind ${esc(field)} · Week ${d.week.no}</h3><span class="muted small">${used.length} report(s) counted = ${num(used.reduce((s, b) => s + b.total, 0))} palms</span></div>
      ${miss}<p class="muted small">Only reports filed for Week ${d.week.no} count – nothing from earlier weeks is added. If a tapper sends two reports for the same category in one week, the newer one counts. Tap a report to open it – a supervisor can correct or reject a wrong one, and a rejected report stops counting.</p>
      <div class="table-wrap"><table class="table pf-tbl"><thead><tr><th>Tapper</th><th>Category</th><th>Report for</th><th>Ref</th><th>By</th><th>Status</th>${ORDER.map((k) => `<th class="num" title="${LBL[k]}">${short[k]}</th>`).join('')}<th class="num">Total</th><th></th></tr></thead>
      <tbody>${used.map(row).join('') || `<tr><td colspan="16" class="muted">No report for Week ${d.week.no} yet.</td></tr>`}${old.length ? `<tr><td colspan="16" class="pf-sep">Also sent this week (not counted)</td></tr>${old.map(row).join('')}` : ''}</tbody></table></div></div>`;
  }
  function fieldTrend(f) {
    if (!f) return '';
    return `<h4 class="pf-sub">${esc(f.field)} – total per week</h4><div class="pf-trend">${f.trend.map((t) => `<div class="pf-tr ${t.status}" title="${t.status}"><b>${t.total === null ? '—' : num(t.total)}</b><span>W${esc(t.week.slice(-2))}</span></div>`).join('')}</div>
      <button class="btn btn-ghost btn-sm" data-field="${esc(f.field)}">← Back to all fields</button>`;
  }

  // ---------------------------------------------------------------------------
  // Palm Definitions Flow diagram (same layout as the farm's chart)
  // ---------------------------------------------------------------------------
  const BW = 210, BH = 122;
  const POS = { active: [40, 200], op: [330, 190], inactive: [800, 90], rest: [1060, 90], unavail: [930, 330], preop: [150, 470], available: [620, 500], rented: [1040, 500] };
  const EDGES = [
    ['active', 'op', [150, 200], [260, 110], [420, 188], ['Assign a tapper'], [240, 128], 'middle'],
    ['op', 'active', [380, 312], [280, 400], [170, 324], ['Loss of tapper (lead tapper keeps it)'], [275, 392], 'middle'],
    ['preop', 'active', [150, 520], [-10, 420], [60, 324], ['Container + bending done,', 'no tapper in time'], [80, 442], 'start'],
    ['preop', 'op', [360, 500], [500, 470], [470, 314], ['Container installed', '+ bending complete'], [490, 402], 'start'],
    ['available', 'preop', [640, 622], [470, 700], [270, 594], ['Assign tapper + lead tapper'], [450, 676], 'middle'],
    ['op', 'inactive', [470, 188], [580, 20], [798, 120], ['Loss of flower + reassign tapper'], [600, 58], 'middle'],
    ['inactive', 'rest', [930, 88], [990, 30], [1100, 88], ['Remove ladder'], [1010, 46], 'middle'],
    ['rest', 'inactive', [1100, 214], [1000, 262], [930, 214], ['Install ladder'], [1010, 264], 'middle'],
    ['inactive', 'available', [800, 190], [640, 250], [690, 498], ['Identify a flower'], [640, 330], 'end'],
    ['rest', 'unavail', [1268, 180], [1320, 300], [1140, 360], ['Identify a flower'], [1228, 300], 'end'],
    ['unavail', 'available', [1000, 452], [960, 530], [832, 540], ['Install ladder'], [1016, 478], 'start'],
    ['rented', 'available', [1038, 580], [935, 580], [832, 580], ['Newly rented palms'], [935, 602], 'middle']
  ];
  function flowSvg(cur, prev, P, rented, gap) {
    const curT = tot(cur.vals);
    const moves = Object.assign({}, cur.moves); if (cur.newRented) moves['rented>available'] = (moves['rented>available'] || 0) + cur.newRented;
    const head = (x, y, c) => `<path d="M${x} ${y + 12}a12 12 0 0 1 12-12h${BW - 24}a12 12 0 0 1 12 12v18h-${BW}z" fill="${c}"/>`;
    const box = (k) => {
      const [x, y] = POS[k];
      if (k === 'rented') {
        return `<g><rect x="${x}" y="${y}" width="${BW}" height="${BH}" rx="12" class="pf-bx"/>${head(x, y, COL.rented)}<text x="${x + 12}" y="${y + 21}" class="pf-bt">Rented / Farm Palm</text><text x="${x + BW - 12}" y="${y + 21}" text-anchor="end" class="pf-bn">${rented === null ? '—' : num(rented)}</text>
          ${['Organic certified', 'Tapable (flowering, not too tall)', 'Committed tapper · Contracted · Paid'].map((t, i) => `<text x="${x + 12}" y="${y + 52 + i * 15}" class="pf-rq ok">✓ ${t}</text>`).join('')}
          ${rented !== null && gap ? `<text x="${x + 12}" y="${y + 112}" class="pf-rq no">⚠ ${gap < 0 ? num(-gap) + ' palms missing' : num(gap) + ' palms too many'} in reported fields</text>` : ''}</g>`;
      }
      const v = cur.vals[k], dlt = v - prev.vals[k];
      return `<g><rect x="${x}" y="${y}" width="${BW}" height="${BH}" rx="12" class="pf-bx"/>${head(x, y, COL[k])}
        <text x="${x + 12}" y="${y + 21}" class="pf-bt">${LBL[k]} Palm</text>
        <text x="${x + 12}" y="${y + 62}" class="pf-big">${P ? num(pct(v, curT), 1) + '%' : num(v)}</text>
        <text x="${x + (P ? 104 : 96)}" y="${y + 52}" class="pf-bc"><tspan class="${dlt > 0 ? 'pf-up' : dlt < 0 ? 'pf-dn' : 'pf-z'}">${sgn(dlt)}</tspan> vs W${prev.no}</text>
        <text x="${x + (P ? 104 : 96)}" y="${y + 66}" class="pf-bp">${P ? num(v) + ' palms' : num(pct(v, curT), 1) + '% of total'}</text>
        ${REQ[k].map(([t, s], i) => `<text x="${x + 12 + (i % 2) * 104}" y="${y + 86 + Math.floor(i / 2) * 15}" class="pf-rq ${s === 1 ? 'ok' : s === 2 ? 'lead' : 'no'}">${s ? '✓' : '✗'} ${t}</text>`).join('')}</g>`;
    };
    const eg = EDGES.map(([a, b, s, c, e, lab, lp, anc]) => {
      const n = moves[a + '>' + b] || 0, on = n > 0;
      const mx = 0.25 * s[0] + 0.5 * c[0] + 0.25 * e[0], my = 0.25 * s[1] + 0.5 * c[1] + 0.25 * e[1];
      return `<path d="M${s[0]} ${s[1]} Q${c[0]} ${c[1]} ${e[0]} ${e[1]}" class="pf-ed ${on ? 'on' : ''}" marker-end="url(#pf-ah${on ? '2' : ''})"/>
        <text x="${lp[0]}" y="${lp[1]}" text-anchor="${anc}" class="pf-el">${lab.map((l, i) => (i ? `<tspan x="${lp[0]}" dy="15">${l}</tspan>` : l)).join('')}</text>
        ${on ? `<g transform="translate(${Math.round(mx)},${Math.round(my)})"><rect x="-26" y="-11" width="52" height="22" rx="11" class="pf-mvb"/><text y="4" text-anchor="middle" class="pf-mvn">${num(n)}</text></g>` : ''}`;
    }).join('');
    return `<svg viewBox="-20 0 1360 720" class="pf-flow" role="img" aria-label="Palm Definitions Flow with palm counts per category">
      <defs><marker id="pf-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#B9C2BC"/></marker>
      <marker id="pf-ah2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#D4A017"/></marker>
      <filter id="pf-sh"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-opacity=".14"/></filter></defs>${eg}${Object.keys(POS).map(box).join('')}</svg>`;
  }

  // ---------------------------------------------------------------------------
  // Weekly stacked chart
  // ---------------------------------------------------------------------------
  function chartSvg(S, selKey) {
    const W = 760, H = 300, L = 52, B = 30, T = 24;
    const max = Math.max(1, ...S.map((s) => Math.max(tot(s.vals), s.rented || 0)));
    const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : max / Math.pow(10, Math.floor(Math.log10(max))) > 2 ? 1 : 0.5);
    const top = Math.ceil(max * 1.08 / step) * step;
    const y = (v) => H - B - v / top * (H - B - T);
    const bw = Math.min(70, (W - L - 14) / S.length * 0.62), gap = (W - L - 14 - bw * S.length) / S.length;
    let g = '';
    for (let v = 0; v <= top + 0.001; v += step) g += `<line x1="${L}" x2="${W - 8}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="pf-ax">${num(v)}</text>`;
    const rl = [];
    S.forEach((s, i) => {
      const x = L + gap / 2 + i * (bw + gap), sel = s.week === selKey; let y0 = H - B;
      const t = tot(s.vals);
      g += `<g class="pf-bar ${sel ? 'sel' : ''}" data-wk="${s.week}"><title>Week ${s.no}: ${num(t)} palms${s.rentedFields ? ' · rented ' + num(s.rented) : ''}${s.off ? ' · ' + s.off + ' field(s) off' : ''}\n${STACK.map((k) => LBL[k] + ' ' + num(s.vals[k])).join('\n')}</title><rect x="${(x - gap / 2).toFixed(1)}" y="${T - 14}" width="${(bw + gap).toFixed(1)}" height="${H - T}" fill="transparent"/>`;
      STACK.forEach((k) => { const h = s.vals[k] / top * (H - B - T); if (h <= 0) return; y0 -= h; g += `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${COL[k]}"/>`; if ((k === 'op' || k === 'preop') && h > 15 && bw > 34) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y0 + h / 2 + 4).toFixed(1)}" text-anchor="middle" class="pf-in">${num(s.vals[k])}</text>`; });
      const mark = !s.fields ? '' : s.partial || s.noData ? ' …' : s.off || s.jumps.length ? ' ⚠' : s.rentedFields ? ' ✓' : '';
      g += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y0 - 7).toFixed(1)}" text-anchor="middle" class="pf-tot ${s.off ? 'bad' : ''}">${t ? num(t) : ''}${mark}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${H - B + 18}" text-anchor="middle" class="pf-ax ${sel ? 'hl' : ''}">W${s.no}</text></g>`;
      if (s.rentedFields) rl.push([x - gap / 2, y(s.rented)], [x + bw + gap / 2, y(s.rented)]);
    });
    if (rl.length) g += `<polyline points="${rl.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="${COL.rented}" stroke-width="2" stroke-dasharray="6 5" pointer-events="none"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" class="chart" role="img" aria-label="Palms by category per week">${g}</svg>`;
  }

  // ---------------------------------------------------------------------------
  // Rented palms per field (Administrator / Management / Harvest Officer)
  // ---------------------------------------------------------------------------
  function rentedModal(d) {
    const list = d.rentedList || [];
    const today = ymd(new Date());
    const m = modal({ title: '✏️ Fields: type and rented palms', wide: true, body: `<p class="small muted"><b>Type:</b> <b>Rented</b> – palms that need a ladder can only go up when ladders are installed. <b>Farm</b> – dwarf coconut, no ladder needed. Both must follow the stages (Available → Pre-Operational → Operational).<br><b>Rented palms:</b> the number of palms in the field. Every week the 7 categories must add up to it. Change it only when it changes – set the date the new number starts.</p>
      <div class="filters" style="margin-bottom:8px"><input class="form-input" id="rp-q" placeholder="🔍 Search field or cluster"><label class="mini-label">New numbers start on<input type="date" class="form-input" id="rp-from" value="${today}"></label></div>
      <div class="table-wrap" style="max-height:52vh"><table class="table pf-tbl"><thead><tr><th>Field</th><th>Type</th><th class="num">Rented now</th><th class="num">Reported now</th><th class="num">New rented palms</th></tr></thead><tbody>
      ${list.map((r) => `<tr data-row="${esc(r.field)}" data-type0="${r.fieldTypeSet ? r.fieldType : ''}"><td><b>${esc(r.field)}</b><div class="muted tiny">${esc(r.cluster || '')}${r.since ? ' · since ' + esc(fmtDate(r.since)) : ''}${r.next ? ` · changes to ${num(r.next.n)} on ${esc(fmtDate(r.next.from))}` : ''}</div></td>
        <td><select class="form-input pf-ftype"><option value="Rented" ${r.fieldType === 'Rented' ? 'selected' : ''}>🪜 Rented</option><option value="Farm" ${r.fieldType === 'Farm' ? 'selected' : ''}>🌴 Farm</option></select>${r.fieldTypeSet ? '' : '<div class="tiny muted">not set – Rented</div>'}</td>
        <td class="num">${num(r.rented)}</td><td class="num">${num(r.reportedTotal)}${r.reportedTotal !== null && r.reportedTotal !== r.rented ? ` <button class="btn btn-ghost btn-xs" data-use="${r.reportedTotal}" title="Use the reported total">use</button>` : ''}${r.ladderRequest ? `<div class="muted tiny">Ladder request: ${num(r.ladderRequest)} <button class="btn btn-ghost btn-xs" data-use="${r.ladderRequest}">use</button></div>` : ''}</td>
        <td class="num"><input class="form-input pf-rin" type="number" min="0" step="1" inputmode="numeric" placeholder="${r.rented === null ? 'not set' : num(r.rented)}"></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No fields in your area.</td></tr>'}
      </tbody></table></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
      const from = $('#rp-from', m.el).value;
      const items = $$('[data-row]', m.el).map((tr) => { const t = $('.pf-ftype', tr).value; return { fieldCode: tr.dataset.row, rentedPalms: $('.pf-rin', tr).value.trim(), effectiveFrom: from, fieldType: t !== tr.dataset.type0 && (tr.dataset.type0 || t !== 'Rented') ? t : '' }; })
        .filter((x) => x.rentedPalms !== '' || x.fieldType);
      if (!items.length) { toast('Change a type or type a new number for at least one field', 'warn'); return false; }
      if (!navigator.onLine) { toast('Saving rented palms needs a connection', 'warn'); return false; }
      try { const r = await HarvestAPI.call('saveRentedPalms', { items }); toast(`Saved – ${r.saved} rented number(s), ${r.types} field type(s). Phones get the new types at the next master data refresh.`, 'success', 6000); if (r.types && App.refreshMasterData) App.refreshMasterData(); App.render(); }
      catch (e) { toast(e.message, 'error'); return false; }
    } }] });
    $('#rp-q', m.el).oninput = (e) => { const q = e.target.value.toLowerCase(); $$('[data-row]', m.el).forEach((tr) => tr.classList.toggle('hidden', !!q && !tr.textContent.toLowerCase().includes(q))); };
    $$('[data-use]', m.el).forEach((b) => b.onclick = () => { $('.pf-rin', b.closest('tr')).value = b.dataset.use; });
  }

  function exportXls(d) {
    if (!window.XLSX) return toast('Excel library not loaded – connect once to cache it', 'warn');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.series.slice(1).map((s) => Object.assign({ Week: s.week, From: s.from, To: s.to }, ...ORDER.map((k) => ({ [LBL[k]]: s.vals[k] })), { 'Total of the 7': tot(s.vals), 'Rented palms': s.rentedFields ? s.rented : '', 'Fields balanced': s.balanced, 'Fields off': s.off, 'No report': s.noData }))), 'Per week');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.fields.map((f) => Object.assign({ Field: f.field, Cluster: f.cluster, Municipality: f.municipality, 'Rented palms': f.rented }, ...ORDER.map((k) => ({ [LBL[k]]: f.vals[k] })), { 'Total of the 7': f.total, Difference: f.rented !== null && f.total !== null ? f.total - f.rented : '', Status: f.status, 'Last report': f.lastReport }))), 'Fields W' + d.week.no);
    const mv = []; d.series.slice(1).forEach((s) => { Object.keys(s.moves).forEach((m) => { const [a, b] = m.split('>'); mv.push({ Week: s.week, From: LBL[a], To: LBL[b], Palms: s.moves[m], 'Skipped steps': '' }); }); s.jumps.forEach((j) => mv.push({ Week: s.week, From: LBL[j.from], To: LBL[j.to], Palms: j.n, 'Skipped steps': j.field + ': ' + j.path.map((k) => LBL[k]).join(' → ') })); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mv.length ? mv : [{ Note: 'No moves in this range' }]), 'Moves');
    XLSX.writeFile(wb, `Operational-Palms-${d.week.key}.xlsx`);
  }

  // ---------------------------------------------------------------------------
  // Dashboard mini card
  // ---------------------------------------------------------------------------
  App.palms = {
    async mini(el) {
      if (!el || !App.perms.sap) return;
      const res = await load({ weeks: 2 }, 'palmMini');
      if (!res || !res.data || !el.isConnected || !res.data.fields.length) { el.innerHTML = ''; return; }
      const d = res.data, s = d.series[d.series.length - 1], p = d.series[d.series.length - 2], t = tot(s.vals);
      el.innerHTML = `<div class="card pf-mini" role="button" tabindex="0">
        <div class="card-header"><h3 class="card-title">🌴 Operational palms · Week ${s.no}</h3><span class="muted small">updated ${timeAgo(res.at)} · open ›</span></div>
        <div class="pf-mbar">${ORDER.map((k) => (s.vals[k] ? `<span style="flex:${s.vals[k]};background:${COL[k]}" title="${LBL[k]} ${num(s.vals[k])}"></span>` : '')).join('') || '<span style="flex:1;background:var(--line)"></span>'}</div>
        <div class="pf-mleg">${ORDER.map((k) => `<span><i style="background:${COL[k]}"></i>${LBL[k]} <b>${num(s.vals[k])}</b> ${s.vals[k] !== p.vals[k] ? chg(s.vals[k] - p.vals[k]) : ''}</span>`).join('')}</div>
        <p class="small mt">${s.rentedFields ? `Total <b>${num(t)}</b> · <b>${num(s.rented)}</b> rented · ` : ''}<span class="${s.off ? 'text-err' : 'text-ok'}">${s.off ? `⚠ ${s.off} field(s) don't add up` : `✓ ${s.balanced} field(s) balanced`}</span>${s.partial || s.noData ? ` · <span class="text-warn">${s.reportedTappers} of ${s.expectedTappers} tappers reported</span>` : ''}</p></div>`;
      const c = $('.pf-mini', el); c.onclick = () => App.go('#operational-palms'); c.onkeydown = (e) => { if (e.key === 'Enter') App.go('#operational-palms'); };
    }
  };
})();
