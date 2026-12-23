/**
 * Harvest OMS – Pages (pages.js)
 * Dashboard, submission result, history, sync center, supervisor dashboard,
 * discrepancy center, management dashboard (with CSV/Excel export) and settings.
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, confirmBox, fmtDateTime, fmtDate, timeAgo, badge } = App;
  const S = HARVEST_STATUS;
  const F = () => App.forms;

  // ===========================================================================
  // Shared helpers
  // ===========================================================================
  const n = (v) => (v === undefined || v === null || v === '' ? '—' : Number(v).toLocaleString());
  function stat(label, value, opts) {
    opts = opts || {};
    return `<div class="stat-card ${opts.tone ? 'tone-' + opts.tone : ''}" ${opts.href ? `data-href="${opts.href}" role="button" tabindex="0"` : ''}>
      <div class="stat-top"><span class="stat-label">${esc(label)}</span>${opts.icon ? `<span class="stat-icon">${opts.icon}</span>` : ''}</div>
      <div class="stat-value">${typeof value === 'number' ? value.toLocaleString() : esc(value)}</div>
      ${opts.sub ? `<div class="stat-sub">${opts.sub}</div>` : ''}</div>`;
  }
  function bars(obj, opts) {
    opts = opts || {};
    const entries = Object.entries(obj || {}).filter(([k]) => k && k !== 'undefined').sort((a, b) => (opts.keepOrder ? 0 : b[1] - a[1])).slice(0, opts.limit || 12);
    if (!entries.length) return '<p class="muted small">No data for the selected filters.</p>';
    const max = Math.max(...entries.map((e) => e[1]), 1);
    return `<div class="bars">${entries.map(([k, v]) => `<div class="bar-row"><span class="bar-label" title="${esc(k)}">${esc(opts.label ? opts.label(k) : k)}</span><span class="bar-track"><span class="bar-fill ${opts.tone || ''}" style="width:${Math.max(2, (v / max) * 100)}%"></span></span><span class="bar-val">${Number(v).toLocaleString()}</span></div>`).join('')}</div>`;
  }
  function wireHrefs(root) { $$('[data-href]', root).forEach((el) => { el.addEventListener('click', () => App.go(el.dataset.href)); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') App.go(el.dataset.href); }); }); }
  function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d; }
  const formLabel = (t) => (F().DEFS[t] ? F().DEFS[t].label : t);
  const formIcon = (t) => (F().DEFS[t] ? F().DEFS[t].icon : '📄');

  /** Calls the server when online and caches the result; falls back to the cache offline. */
  async function cached(key, fn) {
    if (navigator.onLine && App.state.session && App.state.session.token) {
      try { const data = await fn(); await HarvestDB.setConfig(key, { data, at: new Date().toISOString() }); return { data, at: new Date().toISOString(), fresh: true }; }
      catch (e) {
        if (e.kind === 'auth') App.toast('Session expired – sign in again to load server data', 'warn');
        const c = await HarvestDB.getConfig(key);
        return Object.assign({ error: e.message, kind: e.kind }, c || {});
      }
    }
    const c = await HarvestDB.getConfig(key);
    return Object.assign({ offline: true }, c || {});
  }
  function staleNote(res) {
    if (res.fresh) return `<span class="muted small">Server data • updated ${timeAgo(res.at)}</span>`;
    if (res.data) return `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – showing data from ${timeAgo(res.at)}</span>`;
    return `<span class="text-warn small">⚠ ${res.offline ? 'Offline' : esc(res.error || 'Server unreachable')} – no server data cached yet</span>`;
  }
  function mdOptions(cat, selected, allLabel) {
    return `<option value="">${esc(allLabel || 'All')}</option>` + App.mdScoped(cat).map((o) => `<option value="${esc(o.key)}" ${o.key === selected ? 'selected' : ''}>${esc(o.value)}</option>`).join('');
  }
  function formTypeOptions(selected, allowed) {
    return '<option value="">All report types</option>' + Object.values(F().DEFS).filter((d) => !allowed || allowed.includes(d.type)).map((d) => `<option value="${d.type}" ${d.type === selected ? 'selected' : ''}>${esc(d.label)}</option>`).join('');
  }
  function readFilters(root) { const o = {}; $$('[data-filter]', root).forEach((i) => { if (i.value) o[i.dataset.filter] = i.value; }); return o; }
  function mapsLink(gps) { return gps ? `<a href="https://maps.google.com/?q=${gps.lat},${gps.lon}" target="_blank" rel="noopener">${gps.lat}, ${gps.lon}</a>${gps.accuracy ? ` <span class="muted">±${gps.accuracy} m</span>` : ''}` : '<span class="muted">Not captured</span>'; }
  function weatherText(w) { return w ? `${esc(w.condition)} • ${w.temperature}°C • rain ${w.rainfall} mm • wind ${w.windSpeed} km/h${w.humidity !== undefined ? ` • humidity ${w.humidity}%` : ''}` : ''; }

  // ===========================================================================
  // Weather widget
  // ===========================================================================
  async function weatherWidget(container) {
    const pos = App.state.lastPosition;
    const cache = await HarvestDB.getConfig('weatherCache');
    const draw = (w, note) => {
      container.innerHTML = w ? `
        <div class="wx-main"><div class="wx-temp">${Math.round(w.temperature)}°C</div><div><div class="wx-cond">${esc(w.condition)}</div><div class="muted small">📍 ${w.lat.toFixed(4)}, ${w.lon.toFixed(4)}</div></div></div>
        <div class="wx-grid"><div><span>Rainfall</span><b>${w.rainfall} mm</b></div><div><span>Wind</span><b>${w.windSpeed} km/h</b></div><div><span>Humidity</span><b>${w.humidity ?? '—'}%</b></div></div>
        <div class="muted small">Retrieved ${fmtDateTime(w.retrievedAt)} • Open-Meteo ${note ? '• ' + note : ''}</div>`
        : `<div class="muted">${note || 'No weather data yet.'}</div>`;
    };
    if (cache && cache.data) draw(cache.data, navigator.onLine ? 'refreshing…' : 'offline – last known');
    else draw(null, navigator.onLine ? 'Getting location…' : 'Offline – weather is not available and is never estimated.');
    if (!navigator.onLine) return;
    let p = pos;
    if (!p || Date.now() - Date.parse(p.ts) > 15 * 60000) { const fresh = await App.getPosition(12000); if (fresh && !fresh.error) p = fresh; else if (!p) { draw(cache && cache.data, (fresh && fresh.error) + ' – allow location access to see local weather'); return; } }
    if (cache && cache.data && Date.now() - Date.parse(cache.data.retrievedAt) < 15 * 60000 && Math.abs(cache.data.lat - p.lat) < 0.02) { draw(cache.data); return; }
    try { const w = await HarvestWeather.fetch(p.lat, p.lon); await HarvestDB.setConfig('weatherCache', { data: w }); draw(w); }
    catch (e) { draw(cache && cache.data, 'Weather service unreachable'); }
  }

  // ===========================================================================
  // Dashboard
  // ===========================================================================
  App.routes.dashboard = async (arg, isCurrent) => {
    const u = App.user, p = App.perms;
    const c = await HarvestDB.counts();
    const last = await HarvestDB.getConfig('lastSync');
    const local = (await HarvestDB.all('submissions')).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const statsC = await HarvestDB.getConfig('statsCache');
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const root = el(`
      <section class="hero card">
        <div class="hero-who">${App.avatarHtml(u, 'avatar-hero')}<div><h2>${greet}, ${esc(u.name.split(' ')[0])}</h2>
          <p class="muted">${esc(App.roleLabel(u.role))} • ${esc(App.scopeText())} • ${App.online ? '<span class="text-ok">● Online</span>' : '<span class="text-warn">● Offline – saving to device</span>'}</p>
          <p class="muted small">Last sync: ${last && last.finishedAt ? `${timeAgo(last.finishedAt)} (${last.synced} sent${last.failed ? `, ${last.failed} failed` : ''})` : 'not yet'}</p></div></div>
        <button class="btn btn-primary" id="dash-sync">⟳ Sync now</button>
      </section>
      <h3 class="section-title">This device</h3>
      <div class="stat-grid">
        ${stat('Total submissions', c.total, { icon: '🗂️', href: '#submission-history' })}
        ${stat('Pending sync', c[S.PENDING] + c[S.SYNCING], { icon: '⏳', tone: c[S.PENDING] ? 'amber' : '', href: '#sync-center' })}
        ${stat('Synced', c[S.SYNCED], { icon: '✅', tone: 'green', href: '#sync-center' })}
        ${stat('Failed', c[S.FAILED], { icon: '⛔', tone: c[S.FAILED] ? 'red' : '', href: '#sync-center', sub: c[S.REVIEW] ? `${c[S.REVIEW]} need review` : '' })}
      </div>
      <div class="section-row"><h3 class="section-title">Operations</h3><span id="ops-note"></span></div>
      <div class="stat-grid" id="ops-stats"></div>
      <div id="palm-mini"></div>
      <div id="sap-mini"></div>
      <div class="grid-2">
        <div class="card"><div class="card-header"><h3 class="card-title">🌤️ Current weather</h3></div><div id="wx-box" class="weather-widget"></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">Quick actions</h3></div>
          <div class="quick-grid">${Object.values(F().DEFS).filter((d) => (p.forms || []).includes(d.type)).map((d) => `<a class="quick-tile" href="#${d.route}"><span>${d.icon}</span>${esc(d.label)}</a>`).join('') || '<p class="muted small">Your role has view-only access.</p>'}</div></div>
      </div>
      <div class="card"><div class="card-header"><h3 class="card-title">Recent activity</h3><a href="#submission-history" class="small">View all</a></div><div id="recent-box"></div></div>`);

    function drawOps(res) {
      const d = res && res.data;
      $('#ops-note', root).innerHTML = res ? staleNote(res) : '';
      $('#ops-stats', root).innerHTML = [
        stat('Registered tappers', d ? d.personnel.tappers : '—', { icon: '🧑‍🌾', sub: d ? `${d.personnel.caretakers} caretakers` : '' }),
        stat('Operational palms', d ? d.palms.operational : '—', { icon: '🌴', sub: d ? `${d.palms.week ? 'Week ' + d.palms.week + ' · ' : ''}${d.palms.fieldsReported} field(s) reported` : '' }),
        stat('Active palms', d ? d.palms.active : '—', { icon: '💧', tone: 'green' }),
        stat('Available palms', d ? d.palms.available : '—', { icon: '🟢', sub: d ? `${n(d.palms.unavailable)} unavailable` : '' })
      ].join('');
      const recentServer = d ? d.recent : [];
      const items = local.slice(0, 8).map((r) => ({ ts: r.createdAt, ref: r.refNo, type: r.formType, who: r.userName, field: r.data.fieldCode, status: r.syncStatus, href: '#result/' + encodeURIComponent(r.txnId), where: 'device' }))
        .concat(recentServer.filter((s) => !local.some((l) => l.txnId === s.txnId)).map((s) => ({ ts: s.submissionTs, ref: s.refNo, type: s.formType, who: s.userName, field: s.fieldCode, status: s.status, where: 'server', txnId: s.txnId })))
        .sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 10);
      $('#recent-box', root).innerHTML = items.length ? `<ul class="activity">${items.map((i) => `<li ${i.href ? `data-href="${i.href}"` : `data-server="${esc(i.txnId)}|${esc(i.type)}"`}><span class="act-icon">${formIcon(i.type)}</span><div class="act-main"><b>${esc(formLabel(i.type))}</b> <span class="muted small">${esc(i.ref || '')}</span><div class="muted small">${esc(i.who || '')}${i.field ? ' • ' + esc(i.field) : ''} • ${timeAgo(i.ts)} • ${i.where === 'device' ? '📱 device' : '☁️ server'}</div></div>${badge(i.status)}</li>`).join('')}</ul>` : '<div class="empty-state small"><p>No activity yet. Submit your first report from Quick actions.</p></div>';
      wireHrefs($('#recent-box', root));
      $$('[data-server]', root).forEach((li) => li.addEventListener('click', () => { const [t, f] = li.dataset.server.split('|'); serverRecordModal(t, f); }));
    }
    drawOps(statsC ? Object.assign({ offline: !App.online }, statsC) : null);
    wireHrefs(root);
    $('#dash-sync', root).onclick = async () => { await App.sync({ manual: true }); if (isCurrent()) App.render(); };
    setTimeout(async () => {
      weatherWidget($('#wx-box', root));
      if (App.palms) App.palms.mini($('#palm-mini', root));
      if (App.sap) App.sap.mini($('#sap-mini', root));
      if (App.online) {
        const res = await cached('statsCache', () => HarvestAPI.call('getDashboardStats', {}));
        if (isCurrent()) { drawOps(res); App.refreshBadges(); }
      }
    }, 0);
    return root;
  };

  // ===========================================================================
  // Local record detail (used by result page and history)
  // ===========================================================================
  async function localRecordHtml(rec) {
    const atts = await HarvestDB.byIndex('attachments', 'txnId', rec.txnId);
    const type = rec.formType;
    const confirmed = rec.serverConfirmed;
    const discs = confirmed && rec.serverDiscrepancies && rec.serverDiscrepancies.length ? rec.serverDiscrepancies : (rec.validation && rec.validation.discrepancies) || [];
    const banner = confirmed
      ? (rec.syncStatus === S.REVIEW ? `<div class="result-banner tone-orange"><span>⚑</span><div><b>Received by the server – flagged for supervisor review</b><p>${discs.length} discrepancy(ies) were recorded. Your original values are preserved.</p></div></div>`
        : `<div class="result-banner tone-green"><span>✓</span><div><b>Received and confirmed by the server</b><p>Server time ${fmtDateTime(rec.serverTs)}${rec.recordStatus ? ' • status ' + esc(rec.recordStatus) : ''}</p></div></div>`)
      : rec.syncStatus === S.FAILED ? `<div class="result-banner tone-red"><span>!</span><div><b>Saved on this device – sync failed</b><p>${esc(rec.lastError || '')}. The record is safe; tap Retry.</p></div></div>`
        : rec.syncStatus === S.REVIEW ? `<div class="result-banner tone-orange"><span>!</span><div><b>Server refused this record – please correct it</b><p>${esc(rec.lastError || '')}</p></div></div>`
          : rec.syncStatus === S.SYNCING ? `<div class="result-banner tone-blue"><span>⟳</span><div><b>Sending to server…</b><p>Do not worry if you lose signal – the record stays on this device.</p></div></div>`
            : `<div class="result-banner tone-amber"><span>📱</span><div><b>Saved on this device – waiting to sync</b><p>${App.online ? 'It will be sent automatically.' : 'You are offline. It will be sent automatically when the connection returns.'} Supervisors cannot see it until it syncs.</p></div></div>`;
    const dataRows = Object.keys(rec.data).map((k) => `<tr><th>${esc(F().labelFor(type, k))}</th><td>${esc(F().displayValue(type, k, rec.data[k]))}${rec.originalData && String(rec.originalData[k]) !== String(rec.data[k]) ? ` <span class="muted small">(originally ${esc(rec.originalData[k])})</span>` : ''}</td></tr>`).join('');
    return `
      ${banner}
      <div class="card">
        <div class="card-header"><h3 class="card-title">${formIcon(type)} ${esc(formLabel(type))}</h3>${badge(rec.syncStatus)}</div>
        <table class="kv">
          <tr><th>Reference no.</th><td><b class="mono">${esc(rec.refNo)}</b>${rec.serverRefNo && rec.serverRefNo !== rec.refNo ? ` (server: ${esc(rec.serverRefNo)})` : ''}</td></tr>
          <tr><th>Transaction ID</th><td class="mono small">${esc(rec.txnId)}</td></tr>
          <tr><th>Submitted by</th><td>${esc(rec.userName)} (${esc(rec.userId)})</td></tr>
          <tr><th>Submission time</th><td>${fmtDateTime(rec.createdAt)} <span class="muted small">device time, never changed</span></td></tr>
          <tr><th>Server received</th><td>${confirmed ? fmtDateTime(rec.serverTs) : '<span class="muted">Not yet – on this device only</span>'}</td></tr>
          <tr><th>Validation</th><td>${badge(rec.validation ? rec.validation.status : '—')}${rec.validation && rec.validation.note ? ` <span class="muted small">${esc(rec.validation.note)}</span>` : ''}</td></tr>
          <tr><th>Sync attempts</th><td>${rec.attempts || 0}${rec.lastError && !confirmed ? ` • <span class="text-err small">${esc(rec.lastError)}</span>` : ''}</td></tr>
          ${rec.batchId ? `<tr><th>Batch</th><td class="mono small">${esc(rec.batchId)} • line ${rec.lineNo}</td></tr>` : ''}
        </table>
      </div>
      <div class="card"><div class="card-header"><h3 class="card-title">Submitted information</h3></div><table class="kv">${dataRows}</table></div>
      ${atts.length ? `<div class="card"><div class="card-header"><h3 class="card-title">Pictures & signatures</h3></div><div class="att-grid">${atts.map((a) => `<figure class="att"><img src="${a.dataUrl}" alt="${esc(a.field)}"><figcaption>${esc(F().labelFor(type, a.field))} ${badge(a.uploadStatus === 'Uploaded' ? 'Uploaded' : a.uploadStatus === 'Failed' ? 'Failed' : 'Pending')}${a.viewUrl ? ` <a href="${esc(a.viewUrl)}" target="_blank" rel="noopener" class="small">Drive ↗</a>` : ''}</figcaption></figure>`).join('')}</div></div>` : ''}
      <div class="card"><div class="card-header"><h3 class="card-title">Location & weather</h3></div>
        <table class="kv"><tr><th>GPS</th><td>${mapsLink(rec.gps)}</td></tr>
        <tr><th>Weather</th><td>${rec.weather ? weatherText(rec.weather) : '<span class="muted">—</span>'}<div>${badge(rec.weatherStatus)}</div></td></tr>
        ${rec.weatherTs ? `<tr><th>Weather retrieved</th><td>${fmtDateTime(rec.weatherTs)}${rec.weatherStatus && rec.weatherStatus.includes('after') ? ' <span class="muted small">(after reconnect; submission time unchanged)</span>' : ''}</td></tr>` : ''}</table></div>
      ${discs.length ? `<div class="card"><div class="card-header"><h3 class="card-title">⚑ Discrepancies (${confirmed ? 'server' : 'detected on device'})</h3></div>${discs.map((d) => `<div class="disc-item"><div><b class="mono">${esc(d.refNo || d.discrepancyId)}</b> • ${esc(d.category)} ${badge(d.resolutionStatus || 'Unreviewed')}</div><div class="small">${esc(d.reason || d.flagReason || '')}</div>${d.prevValue !== undefined && d.prevValue !== '' ? `<div class="muted small">Previous ${esc(d.prevValue)} → new ${esc(d.newValue)} (${esc(d.difference)})</div>` : ''}</div>`).join('')}</div>` : ''}
      ${(rec.corrections || []).length ? `<div class="card"><div class="card-header"><h3 class="card-title">Corrections made on device</h3></div>${rec.corrections.map((c) => `<div class="small">${fmtDateTime(c.ts)} by ${esc(c.by)}: ${Object.entries(c.changes).map(([k, v]) => `${esc(F().labelFor(type, k))} ${esc(v.from)} → ${esc(v.to)}`).join('; ')}</div>`).join('')}</div>` : ''}
      <div class="card"><div class="card-header"><h3 class="card-title">History</h3></div><ul class="timeline">${(rec.history || []).slice().reverse().map((h) => `<li><span class="muted small">${fmtDateTime(h.ts)}</span> ${esc(h.event)}${h.detail ? ` <span class="muted small">– ${esc(h.detail)}</span>` : ''}</li>`).join('')}</ul></div>`;
  }

  function recordActions(rec) {
    const own = rec.userId.toLowerCase() === App.user.userId.toLowerCase();
    const def = F().DEFS[rec.formType];
    const b = [];
    if (!rec.serverConfirmed && [S.FAILED, S.PENDING, S.REVIEW].includes(rec.syncStatus)) b.push(`<button class="btn btn-primary" data-act="retry">⟳ ${rec.syncStatus === S.FAILED ? 'Retry sync' : 'Sync now'}</button>`);
    if (!rec.serverConfirmed && own && rec.syncStatus !== S.SYNCING) b.push(`<a class="btn btn-secondary" href="#edit/${encodeURIComponent(rec.txnId)}">✎ Edit</a>`);
    if (def && (App.perms.forms || []).includes(rec.formType)) b.push(`<a class="btn btn-ghost" href="#${def.route}">＋ New ${esc(def.label)}</a>`);
    b.push('<a class="btn btn-ghost" href="#submission-history">History</a>');
    return `<div class="action-bar">${b.join('')}</div>`;
  }
  async function retryOne(rec) {
    if (rec.syncStatus === S.REVIEW || rec.syncStatus === S.FAILED) { rec.syncStatus = S.PENDING; rec.attempts = 0; await HarvestDB.put('submissions', rec); }
    if (!navigator.onLine) { toast('Offline – it will sync automatically when online', 'warn'); return; }
    await App.sync({ manual: true, retryFailed: true });
  }

  App.routes.result = async (txnId) => {
    const rec = await HarvestDB.get('submissions', txnId);
    if (!rec) return `<div class="card"><h3>Record not on this device</h3><p class="muted">It may have been cleaned up after the retention period because the server already confirmed it. Find it under History → Server records.</p><a class="btn btn-secondary" href="#submission-history">Open history</a></div>`;
    const siblings = rec.batchId ? (await HarvestDB.all('submissions')).filter((r) => r.batchId === rec.batchId && r.txnId !== rec.txnId) : [];
    const root = el(`<div class="result-head"><h2>${App.forms.DEFS[rec.formType].icon} Submission ${esc(rec.refNo)}</h2></div>
      ${App.idcard ? await App.idcard.resultBox(rec) : ''}
      ${await localRecordHtml(rec)}
      ${siblings.length ? `<div class="card"><div class="card-header"><h3 class="card-title">Other lines in this submission</h3></div><ul class="activity">${siblings.map((s) => `<li data-href="#result/${encodeURIComponent(s.txnId)}"><div class="act-main"><b class="mono">${esc(s.refNo)}</b><div class="muted small">${esc(Object.values(s.data).slice(1, 4).join(' • '))}</div></div>${badge(s.syncStatus)}</li>`).join('')}</ul></div>` : ''}
      ${recordActions(rec)}`);
    wireHrefs(root);
    if (App.idcard) App.idcard.wire(root);
    const r = $('[data-act="retry"]', root);
    if (r) r.onclick = async () => { await retryOne(rec); App.render(); };
    return root;
  };

  // ===========================================================================
  // Server record modal (review / approve / correct)
  // ===========================================================================
  function decisionsFor(type) {
    if (['nipa_request', 'material_request', 'ladder_request'].includes(type)) return [['Approved', 'btn-primary'], ['Rejected', 'btn-danger']];
    if (type === 'incident_report') return [['Under Investigation', 'btn-secondary'], ['Resolved', 'btn-primary']];
    return [['Accepted', 'btn-primary'], ['Rejected', 'btn-danger']];
  }
  async function serverRecordModal(txnId, formType, onChange) {
    App.loading(true, 'Loading record…');
    let res;
    try { res = await HarvestAPI.call('getRecord', { txnId, formType }); }
    catch (e) { App.loading(false); toast(e.kind === 'network' ? 'Offline – server records need a connection' : e.message, 'error'); return; }
    App.loading(false);
    const r = res.record, type = r.formType || formType;
    const def = F().DEFS[type];
    const fieldKeys = def ? def.fields.concat(def.lineFields || []).map((f) => f.name) : [];
    const html = `
      <table class="kv">
        <tr><th>Reference</th><td><b class="mono">${esc(r.refNo || '—')}</b> ${badge(r.status)}</td></tr>
        <tr><th>Transaction ID</th><td class="mono small">${esc(r.txnId)}</td></tr>
        <tr><th>Submitted by</th><td>${esc(r.userName || r.userId)}</td></tr>
        <tr><th>Submission time</th><td>${fmtDateTime(r.submissionTs)} <span class="muted small">(device)</span></td></tr>
        <tr><th>Received by server</th><td>${fmtDateTime(r.syncTs)}</td></tr>
        ${r.reviewedBy ? `<tr><th>Reviewed</th><td>${esc(r.reviewedBy)} • ${fmtDateTime(r.reviewedAt)}${r.reviewRemarks ? ` – “${esc(r.reviewRemarks)}”` : ''}</td></tr>` : ''}
      </table>
      <h4 class="mt">Information</h4>
      <table class="kv">${fieldKeys.filter((k) => !/Url|Urls$/.test(k)).map((k) => `<tr><th>${esc(F().labelFor(type, k))}</th><td>${esc(F().displayValue(type, k, r[k]))}</td></tr>`).join('')}</table>
      ${res.attachments.length ? `<h4 class="mt">Pictures & signatures</h4><div class="att-grid">${res.attachments.map((a) => `<figure class="att"><a href="${esc(a.viewUrl)}" target="_blank" rel="noopener"><img src="${esc(a.thumbUrl)}" alt="${esc(a.fieldName)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'muted small',textContent:'Open in Drive ↗'}))"></a><figcaption>${esc(F().labelFor(type, a.fieldName))}</figcaption></figure>`).join('')}</div>` : ''}
      <h4 class="mt">Location & weather</h4>
      <table class="kv"><tr><th>GPS</th><td>${r.lat !== '' && r.lat !== undefined ? mapsLink({ lat: r.lat, lon: r.lon, accuracy: r.gpsAccuracy }) : '<span class="muted">Not captured</span>'}</td></tr>
      <tr><th>Weather</th><td>${r.weatherData && typeof r.weatherData === 'object' ? weatherText(r.weatherData) : ''} ${badge(r.weatherStatus)}${r.weatherTs ? ` <span class="muted small">retrieved ${fmtDateTime(r.weatherTs)}</span>` : ''}</td></tr></table>
      ${res.discrepancies.length ? `<h4 class="mt">⚑ Discrepancies</h4>${res.discrepancies.map((d) => `<div class="disc-item"><b class="mono">${esc(d.discrepancyId)}</b> • ${esc(d.category)} ${badge(d.resolutionStatus)}<div class="small">${esc(d.flagReason)}</div>${d.supervisorRemarks ? `<div class="muted small">Remarks: ${esc(d.supervisorRemarks)}</div>` : ''}</div>`).join('')}` : ''}
      ${res.corrections.length ? `<h4 class="mt">Correction history</h4><table class="table small"><tr><th>Field</th><th>Original</th><th>Old → New</th><th>By</th><th>When</th><th>Reason</th></tr>${res.corrections.map((c) => `<tr><td>${esc(F().labelFor(type, c.fieldName))}</td><td>${esc(c.originalValue)}</td><td>${esc(c.oldValue)} → <b>${esc(c.newValue)}</b></td><td>${esc(c.correctedBy)}</td><td>${fmtDateTime(c.correctedAt)}</td><td>${esc(c.reason)}</td></tr>`).join('')}</table>` : ''}
      <details class="mt"><summary>Audit trail (${res.audit.length})</summary><ul class="timeline">${res.audit.map((a) => `<li><span class="muted small">${fmtDateTime(a.auditTimestamp)}</span> <b>${esc(a.action)}</b> by ${esc(a.userId)}${a.reason ? ` – ${esc(a.reason)}` : ''}</li>`).join('')}</ul></details>`;
    const actions = [{ label: 'Close' }];
    const isOwner = String(r.userId).toLowerCase() === App.user.userId.toLowerCase();
    if (App.perms.review || (isOwner && r.status === 'Needs Review')) actions.unshift({ label: '✎ Correct a value', cls: 'btn-ghost', onClick: () => { correctionModal(r, type, onChange); } });
    if (type === 'material_request') actions.unshift({ label: '🧰 Open Material Validation', cls: 'btn-primary', onClick: () => { App.go('#material-validation'); } });
    else if (App.perms.review) decisionsFor(type).slice().reverse().forEach(([d, cls]) => actions.unshift({ label: d, cls, onClick: () => decisionModal(r, type, d, onChange) }));
    if (type === 'enrollment' && /tapper|caretaker/i.test(String(r.enrollType || '')) && App.idcard) actions.unshift({ label: '🪪 View ID' + (r.tapperId ? ' ' + r.tapperId : ''), cls: 'btn-secondary', onClick: () => { App.idcard.view(r.txnId, { preferServer: true }); return false; } });
    modal({ title: `${formIcon(type)} ${formLabel(type)}`, body: html, wide: true, actions });
  }
  App.serverRecordModal = serverRecordModal;

  function decisionModal(r, type, decision, onChange) {
    modal({
      title: `${decision}: ${r.refNo || r.txnId}`,
      body: `<div class="form-group"><label class="form-label">Remarks ${decision === 'Rejected' ? '<span class="required">*</span>' : '(optional)'}</label><textarea class="form-input" id="dec-remarks" rows="3"></textarea><div class="form-error hidden" id="dec-err"></div></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Confirm ' + decision, cls: 'btn-primary', onClick: async () => {
        const remarks = $('#dec-remarks').value.trim();
        if (decision === 'Rejected' && !remarks) { const e = $('#dec-err'); e.textContent = 'Remarks are required when rejecting'; e.classList.remove('hidden'); return false; }
        try { await HarvestAPI.call('reviewRecord', { txnId: r.txnId, formType: type, decision, remarks }); toast(`Marked ${decision}`, 'success'); if (onChange) onChange(); }
        catch (e) { const er = $('#dec-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }]
    });
  }
  function correctionModal(r, type, onChange) {
    const def = F().DEFS[type];
    const fields = def.fields.concat(def.lineFields || []).filter((f) => !['photo', 'signature'].includes(f.type));
    modal({
      title: 'Correct a value', body: `<p class="muted small">The original value is preserved in the correction history and audit trail.</p>
        <div class="form-group"><label class="form-label">Field</label><select class="form-input" id="cor-field">${fields.map((f) => `<option value="${f.name}">${esc(f.label)} (now: ${esc(r[f.name])})</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">New value</label><input class="form-input" id="cor-value"></div>
        <div class="form-group"><label class="form-label">Reason for correction <span class="required">*</span></label><textarea class="form-input" id="cor-reason" rows="2"></textarea></div>
        <div class="form-error hidden" id="cor-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save correction', cls: 'btn-primary', onClick: async () => {
        const f = $('#cor-field').value, v = $('#cor-value').value.trim(), reason = $('#cor-reason').value.trim();
        const err = $('#cor-err');
        if (!v || !reason) { err.textContent = 'New value and reason are required'; err.classList.remove('hidden'); return false; }
        try { await HarvestAPI.call('correctRecord', { txnId: r.txnId, formType: type, changes: { [f]: v }, reason }); toast('Correction saved – original kept in history', 'success'); if (onChange) onChange(); }
        catch (e) { err.textContent = e.message; err.classList.remove('hidden'); return false; }
      } }]
    });
  }

  // ===========================================================================
  // Submission history
  // ===========================================================================
  const histState = { tab: 'device', filters: {} };
  App.routes['submission-history'] = async (arg, isCurrent) => {
    const f = histState.filters;
    const statusOpts = histState.tab === 'device' ? Object.values(S) : ['Received', 'Needs Review', 'Accepted', 'Pending Review', 'Pending Approval', 'Approved', 'Rejected', 'Open', 'Under Investigation', 'Resolved'];
    const root = el(`
      <div class="tabs"><button class="tab ${histState.tab === 'device' ? 'active' : ''}" data-tab="device">📱 On this device</button><button class="tab ${histState.tab === 'server' ? 'active' : ''}" data-tab="server">☁️ Server records</button></div>
      <p class="muted small">${histState.tab === 'device' ? 'Records stored on this phone/computer, including ones not yet received by the server.' : 'Records confirmed by the central database that you are allowed to see.'}</p>
      <div class="filters card">
        <input class="form-input" data-filter="search" placeholder="Search reference / transaction ID" value="${esc(f.search || '')}">
        <select class="form-input" data-filter="formType">${formTypeOptions(f.formType)}</select>
        <label class="mini-label">From<input type="date" class="form-input" data-filter="dateFrom" value="${esc(f.dateFrom || '')}"></label>
        <label class="mini-label">To<input type="date" class="form-input" data-filter="dateTo" value="${esc(f.dateTo || '')}"></label>
        <select class="form-input" data-filter="status"><option value="">${histState.tab === 'device' ? 'All sync statuses' : 'All record statuses'}</option>${statusOpts.map((s) => `<option ${s === f.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <button class="btn btn-primary" id="h-apply">Apply</button><button class="btn btn-ghost" id="h-reset">Reset</button>
      </div>
      <div id="h-actions"></div>
      <div id="h-list"><div class="loading-inline">Loading…</div></div>`);
    $$('[data-tab]', root).forEach((b) => b.onclick = () => { histState.tab = b.dataset.tab; histState.filters.status = ''; App.render(); });
    $('#h-apply', root).onclick = () => { histState.filters = readFilters(root); App.render(); };
    $('#h-reset', root).onclick = () => { histState.filters = {}; App.render(); };
    $('[data-filter="search"]', root).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#h-apply', root).click(); });

    if (histState.tab === 'device') {
      let list = (await HarvestDB.all('submissions')).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const localDay = (iso) => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      if (f.search) { const s = f.search.toLowerCase(); list = list.filter((r) => r.refNo.toLowerCase().includes(s) || r.txnId.toLowerCase().includes(s) || (r.serverRefNo || '').toLowerCase().includes(s)); }
      if (f.formType) list = list.filter((r) => r.formType === f.formType);
      if (f.dateFrom) list = list.filter((r) => localDay(r.createdAt) >= f.dateFrom);
      if (f.dateTo) list = list.filter((r) => localDay(r.createdAt) <= f.dateTo);
      if (f.status) list = list.filter((r) => r.syncStatus === f.status);
      const failed = list.filter((r) => r.syncStatus === S.FAILED).length;
      $('#h-actions', root).innerHTML = failed ? `<div class="banner banner-warn">${failed} record(s) failed to sync. <button class="btn btn-sm btn-primary" id="h-retry">Retry failed</button></div>` : '';
      if (failed) $('#h-retry', root).onclick = async () => { await App.sync({ manual: true, retryFailed: true }); App.render(); };
      $('#h-list', root).innerHTML = list.length ? `<div class="rec-list">${list.map((r) => `
        <div class="rec-card" data-href="#result/${encodeURIComponent(r.txnId)}">
          <div class="rec-icon">${formIcon(r.formType)}</div>
          <div class="rec-main"><div><b>${esc(formLabel(r.formType))}</b> <span class="mono small">${esc(r.refNo)}</span></div>
            <div class="muted small">${fmtDateTime(r.createdAt)}${r.data.fieldCode ? ' • ' + esc(r.data.fieldCode) : ''} • ${r.serverConfirmed ? '☁️ on server' : '📱 device only'}${r.attachmentIds && r.attachmentIds.length ? ` • 📎 ${r.attachmentIds.length}` : ''}</div>
            ${r.lastError && !r.serverConfirmed ? `<div class="text-err small">${esc(r.lastError)}</div>` : ''}</div>
          <div class="rec-side">${badge(r.syncStatus)}${r.validation && r.validation.status !== 'Valid' ? badge(r.validation.status) : ''}</div>
        </div>`).join('')}</div>` : '<div class="empty-state"><span class="empty-state-icon">🗂️</span><h3>No matching records</h3><p>Records you submit appear here immediately – even offline.</p></div>';
      wireHrefs(root);
    } else {
      setTimeout(async () => {
        const res = await cached('historyCache', () => HarvestAPI.call('getSubmissions', { filters: f, formType: f.formType, limit: 300 }));
        if (!isCurrent()) return;
        const recs = (res.data && res.data.records) || [];
        $('#h-list', root).innerHTML = `<div class="section-row">${staleNote(res)}<span class="muted small">${res.data ? res.data.total + ' record(s)' : ''}</span></div>` + (recs.length ? `<div class="rec-list">${recs.map((r) => `
          <div class="rec-card" data-server="${esc(r.txnId)}|${esc(r.formType)}">
            <div class="rec-icon">${formIcon(r.formType)}</div>
            <div class="rec-main"><div><b>${esc(formLabel(r.formType))}</b> <span class="mono small">${esc(r.refNo || r.txnId)}</span></div>
            <div class="muted small">${fmtDateTime(r.submissionTs)} • ${esc(r.userName || r.userId)}${r.fieldCode ? ' • ' + esc(r.fieldCode) : ''} • received ${fmtDateTime(r.syncTs)}</div></div>
            <div class="rec-side">${badge(r.status)}</div></div>`).join('')}</div>` : (res.data ? '<div class="empty-state"><h3>No server records match</h3></div>' : ''));
        $$('[data-server]', root).forEach((c) => c.onclick = () => { const [t, ft] = c.dataset.server.split('|'); serverRecordModal(t, ft, () => App.render()); });
      }, 0);
    }
    return root;
  };

  // ===========================================================================
  // Synchronization center
  // ===========================================================================
  App.routes['sync-center'] = async (arg, isCurrent) => {
    const c = await HarvestDB.counts();
    const last = await HarvestDB.getConfig('lastSync');
    const all = (await HarvestDB.all('submissions')).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const atts = await HarvestDB.all('attachments');
    const logs = await HarvestDB.recentLogs(60);
    const attFor = (t) => atts.filter((a) => a.txnId === t);
    const txnCount = {};
    all.forEach((r) => { txnCount[r.txnId] = (txnCount[r.txnId] || 0) + 1; });
    const root = el(`
      <div class="banner banner-info">ℹ️ This page shows records stored on <b>this device</b>. A supervisor cannot see a report that is still only on someone's phone – it must reach the server first (status <b>Successfully Synced</b> or <b>Needs Review</b> with ☁️).</div>
      <div class="stat-grid stat-grid-6">
        ${stat('Total local', c.total, { icon: '📱' })}
        ${stat('Pending', c[S.PENDING], { icon: '⏳', tone: c[S.PENDING] ? 'amber' : '' })}
        ${stat('Syncing', c[S.SYNCING], { icon: '⟳', tone: c[S.SYNCING] ? 'blue' : '' })}
        ${stat('Synced', c[S.SYNCED], { icon: '✅', tone: 'green' })}
        ${stat('Failed', c[S.FAILED], { icon: '⛔', tone: c[S.FAILED] ? 'red' : '' })}
        ${stat('Needs review', c[S.REVIEW], { icon: '⚑', tone: c[S.REVIEW] ? 'orange' : '' })}
      </div>
      <div class="card sync-controls">
        <div><b>Last synchronization:</b> ${last && last.finishedAt ? `${fmtDateTime(last.finishedAt)} (${timeAgo(last.finishedAt)}) – ${last.synced} synced, ${last.failed} failed${last.duplicates ? `, ${last.duplicates} duplicate(s) prevented` : ''}${last.skipped ? ' – ' + esc(last.skipped) : ''}` : 'Never'}
        <div class="muted small">Automatic sync runs when the connection returns, when the app opens, and every 2 minutes while online.</div></div>
        <div class="btn-row"><button class="btn btn-primary" id="sc-sync">⟳ Sync now</button><button class="btn btn-secondary" id="sc-retry" ${c[S.FAILED] ? '' : 'disabled'}>Retry failed (${c[S.FAILED]})</button></div>
      </div>
      <div class="card"><div class="card-header"><h3 class="card-title">Submission tracking</h3><span class="muted small">${all.length} on device</span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Transaction ID</th><th>User</th><th>Form type</th><th>Field</th><th>Local timestamp</th><th>Server timestamp</th><th>Sync status</th><th>Attempts</th><th>Attachments</th><th>Error message</th><th></th></tr></thead>
          <tbody>${all.length ? all.map((r) => { const a = attFor(r.txnId); const up = a.filter((x) => x.uploadStatus === 'Uploaded').length; return `<tr>
            <td><a href="#result/${encodeURIComponent(r.txnId)}" class="mono small">${esc(r.refNo)}</a><div class="mono tiny muted">${esc(r.txnId)}${txnCount[r.txnId] > 1 ? ' <span class="badge badge-red">DUPLICATE ID</span>' : ''}</div></td>
            <td>${esc(r.userName)}</td><td>${esc(formLabel(r.formType))}</td><td>${esc(r.data.fieldCode || '—')}</td>
            <td class="nowrap">${fmtDateTime(r.createdAt)}</td><td class="nowrap">${r.serverTs ? fmtDateTime(r.serverTs) : '<span class="muted">—</span>'}</td>
            <td>${badge(r.syncStatus)}</td><td class="center">${r.attempts || 0}</td>
            <td>${a.length ? `${up}/${a.length} ${a.some((x) => x.uploadStatus === 'Failed') ? badge('Failed') : up === a.length ? badge('Uploaded') : badge('Pending')}` : '<span class="muted">—</span>'}</td>
            <td class="small text-err">${r.serverConfirmed ? '' : esc(r.lastError || '')}</td>
            <td>${!r.serverConfirmed && r.syncStatus !== S.SYNCING ? `<button class="btn btn-ghost btn-sm" data-retry="${esc(r.txnId)}">Retry</button>` : ''}</td></tr>`; }).join('') : '<tr><td colspan="11" class="center muted">No records on this device</td></tr>'}</tbody></table></div></div>
      <div class="grid-2">
        <div class="card"><div class="card-header"><h3 class="card-title">Device sync history</h3></div>
          <ul class="timeline">${logs.length ? logs.map((l) => `<li><span class="muted small">${fmtDateTime(l.ts)}</span> ${l.summary ? `<b>${esc(l.message)}</b>` : `${badge(l.result === 'SUCCESS' ? 'Successfully Synced' : l.result === 'ERROR' ? 'Failed' : l.result === 'DUPLICATE_CONFIRMED' ? 'Accepted' : 'Needs Review')} <span class="mono tiny">${esc(l.txnId)}</span> ${esc(l.message || '')}`}</li>`).join('') : '<li class="muted">No sync activity yet</li>'}</ul></div>
        <div class="card"><div class="card-header"><h3 class="card-title">Server sync logs</h3></div><div id="srv-logs" class="muted small">${App.online ? 'Loading…' : 'Offline – server logs need a connection.'}</div></div>
      </div>`);
    $('#sc-sync', root).onclick = async () => { await App.sync({ manual: true }); App.render(); };
    $('#sc-retry', root).onclick = async () => { await App.sync({ manual: true, retryFailed: true }); App.render(); };
    $$('[data-retry]', root).forEach((b) => b.onclick = async () => { const rec = await HarvestDB.get('submissions', b.dataset.retry); await retryOne(rec); App.render(); });
    if (App.online) setTimeout(async () => {
      try {
        const r = await HarvestAPI.call('getSyncLogs', { limit: 50 });
        if (!isCurrent()) return;
        $('#srv-logs', root).innerHTML = (r.duplicateTxnIds.length ? `<div class="banner banner-info small">${r.duplicateTxnIds.length} duplicate transmission(s) were detected and ignored by the server (original kept).</div>` : '') +
          `<ul class="timeline">${r.logs.map((l) => `<li><span class="muted small">${fmtDateTime(l.logTimestamp)}</span> <b>${esc(l.action)}</b> ${esc(l.result)} <span class="mono tiny">${esc(l.txnId)}</span> ${esc(l.userId)} ${l.errorMsg ? `<span class="small">${esc(l.errorMsg)}</span>` : ''}</li>`).join('') || '<li>No logs</li>'}</ul>`;
      } catch (e) { if (isCurrent()) $('#srv-logs', root).textContent = e.message; }
    }, 0);
    return root;
  };

  // ===========================================================================
  // Supervisor dashboard
  // ===========================================================================
  const supState = { filters: { dateFrom: '', dateTo: '' }, tab: 'queue' };
  function filterBar(f, opts) {
    opts = opts || {};
    return `<div class="filters card">
      <label class="mini-label">From<input type="date" class="form-input" data-filter="dateFrom" value="${esc(f.dateFrom || '')}"></label>
      <label class="mini-label">To<input type="date" class="form-input" data-filter="dateTo" value="${esc(f.dateTo || '')}"></label>
      <select class="form-input" data-filter="municipality">${mdOptions('municipalities', f.municipality, 'All municipalities')}</select>
      <select class="form-input" data-filter="cluster">${mdOptions('clusters', f.cluster, 'All clusters')}</select>
      <select class="form-input" data-filter="fieldCode">${mdOptions('fieldCodes', f.fieldCode, 'All fields')}</select>
      ${opts.people ? `<select class="form-input" data-filter="tapper">${mdOptions('tapperNames', f.tapper, 'All tappers')}</select><select class="form-input" data-filter="caretaker">${mdOptions('caretakerNames', f.caretaker, 'All caretakers')}</select>` : ''}
      <select class="form-input" data-filter="reportType">${formTypeOptions(f.reportType)}</select>
      ${opts.status ? `<select class="form-input" data-filter="status"><option value="">All statuses</option>${['Received', 'Needs Review', 'Accepted', 'Pending Review', 'Pending Approval', 'Approved', 'Rejected', 'Open', 'Under Investigation', 'Resolved'].map((s) => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>` : ''}
      <button class="btn btn-primary" data-apply>Apply</button><button class="btn btn-ghost" data-reset>Reset</button></div>`;
  }
  App.routes['supervisor-dashboard'] = async (arg, isCurrent) => {
    if (!App.perms.review) return '<div class="card"><h3>Supervisor access required</h3></div>';
    const f = supState.filters;
    const root = el(`${filterBar(f, { people: true, status: true })}<div id="sup-body"><div class="loading-inline">Loading assigned fields…</div></div>`);
    $('[data-apply]', root).onclick = () => { supState.filters = readFilters(root); App.render(); };
    $('[data-reset]', root).onclick = () => { supState.filters = {}; App.render(); };
    setTimeout(async () => {
      const q = Object.assign({}, f); if (q.reportType) q.formType = q.reportType;
      const key = 'supCache:' + JSON.stringify(q);
      const [st, sub] = await Promise.all([cached(key + ':s', () => HarvestAPI.call('getDashboardStats', { filters: f })), cached(key + ':l', () => HarvestAPI.call('getSubmissions', { filters: f, formType: f.reportType, limit: 500 }))]);
      if (!isCurrent()) return;
      const d = st.data, recs = (sub.data && sub.data.records) || [];
      const body = $('#sup-body', root);
      if (!d) { body.innerHTML = `<div class="card">${staleNote(st)}</div>`; return; }
      const queue = recs.filter((r) => ['Needs Review', 'Pending Review', 'Pending Approval', 'Open', 'Under Investigation'].includes(r.status));
      const local = await HarvestDB.counts();
      body.innerHTML = `
        <div class="section-row"><h3 class="section-title">Scope: ${esc(d.scope)}</h3>${staleNote(st)}</div>
        <div class="stat-grid">
          ${stat('Assigned fields', d.assignedFields, { icon: '🗺️', sub: `${d.fieldsWithReports} with reports` })}
          ${stat('Registered tappers', d.personnel.tappers, { icon: '🧑‍🌾' })}
          ${stat('Registered caretakers', d.personnel.caretakers, { icon: '🧑‍🔧', sub: d.personnel.pendingEnrollment ? `${d.personnel.pendingEnrollment} enrollment(s) to review` : '' })}
          ${stat('Operational palms', d.palms.operational, { icon: '🌴' })}
          ${stat('Active palms', d.palms.active, { icon: '💧', tone: 'green' })}
          ${stat('Available palms', d.palms.available, { icon: '🟢' })}
          ${stat('Unavailable palms', d.palms.unavailable, { icon: '⚪' })}
          ${stat('Submissions today', d.totals.today, { icon: '📅' })}
          ${stat('Pending reports', d.totals.pendingReports, { icon: '⏳', tone: d.totals.pendingReports ? 'amber' : '' })}
          ${stat('Requiring review', d.totals.needsReview, { icon: '⚑', tone: d.totals.needsReview ? 'orange' : '', href: '#discrepancy-center' })}
          ${stat('Server-rejected (7d)', d.reliability.serverRejections7d, { icon: '⛔', tone: d.reliability.serverRejections7d ? 'red' : '', sub: `Your device: ${local[S.FAILED]} failed` })}
          ${stat('Open discrepancies', d.reliability.unresolvedDiscrepancies, { icon: '🔍', href: '#discrepancy-center' })}
        </div>
        <div class="tabs"><button class="tab ${supState.tab === 'queue' ? 'active' : ''}" data-st="queue">Review queue (${queue.length})</button><button class="tab ${supState.tab === 'all' ? 'active' : ''}" data-st="all">All reports (${recs.length})</button><button class="tab ${supState.tab === 'people' ? 'active' : ''}" data-st="people">Personnel & requests</button></div>
        <div class="card" id="sup-tab"></div>`;
      function rows(list) {
        return list.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Reference</th><th>Report</th><th>Field</th><th>Submitted by</th><th>Submitted</th><th>Status</th><th></th></tr></thead><tbody>${list.map((r) => `<tr><td class="mono small">${esc(r.refNo || r.txnId)}</td><td>${formIcon(r.formType)} ${esc(formLabel(r.formType))}</td><td>${esc(r.fieldCode || '—')}</td><td>${esc(r.userName || r.userId)}</td><td class="nowrap">${fmtDateTime(r.submissionTs)}</td><td>${badge(r.status)}</td><td><button class="btn btn-sm btn-secondary" data-open="${esc(r.txnId)}|${esc(r.formType)}">Review</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing here for the selected filters. 🎉</p>';
      }
      function drawTab() {
        const t = $('#sup-tab', root);
        if (supState.tab === 'queue') t.innerHTML = `<div class="card-header"><h3 class="card-title">Waiting for your decision</h3></div>${rows(queue)}`;
        else if (supState.tab === 'all') t.innerHTML = `<div class="card-header"><h3 class="card-title">Reports in your fields</h3></div>${rows(recs)}`;
        else t.innerHTML = `<div class="grid-2"><div><h4>Personnel by field</h4>${bars(d.personnel.byField)}</div><div><h4>Personnel by supervisor</h4>${bars(d.personnel.bySupervisor, { label: (k) => App.mdLabel('supervisors', k) })}</div>
          <div><h4>Requests</h4>${bars({ 'Nipa': d.requests.nipa, 'Material': d.requests.material, 'Ladder': d.requests.ladder }, { keepOrder: true })}<p class="small muted">${d.requests.pending} pending • ${d.requests.approved} approved • ${d.requests.rejected} rejected</p></div>
          <div><h4>Recent field activity</h4><ul class="timeline">${d.recent.map((r) => `<li><span class="muted small">${fmtDateTime(r.submissionTs)}</span> ${formIcon(r.formType)} ${esc(formLabel(r.formType))} • ${esc(r.fieldCode)} • ${esc(r.userName)} ${badge(r.status)}</li>`).join('')}</ul></div></div>`;
        $$('[data-open]', t).forEach((b) => b.onclick = () => { const [tx, ft] = b.dataset.open.split('|'); serverRecordModal(tx, ft, () => App.render()); });
      }
      $$('[data-st]', root).forEach((b) => b.onclick = () => { supState.tab = b.dataset.st; $$('[data-st]', root).forEach((x) => x.classList.toggle('active', x === b)); drawTab(); });
      drawTab();
      wireHrefs(body);
    }, 0);
    return root;
  };

  // ===========================================================================
  // Discrepancy center
  // ===========================================================================
  const discState = { filters: {} };
  const DISC_CATS = ['Quantity Difference', 'Operational Palm Count Difference', 'Invalid Field Code', 'Duplicate Submission', 'Missing Required Information', 'Inconsistent Inventory', 'Invalid Personnel Assignment', 'Unusual Operational Changes', 'Other Validation Errors'];
  const DISC_STATUSES = ['Unreviewed', 'Under Investigation', 'Accepted with Explanation', 'Rejected', 'Resolved'];
  App.routes['discrepancy-center'] = async (arg, isCurrent) => {
    const f = discState.filters;
    const local = (await HarvestDB.all('submissions')).filter((r) => !r.serverConfirmed && r.validation && r.validation.discrepancies && r.validation.discrepancies.length);
    const pendingVal = (await HarvestDB.all('submissions')).filter((r) => !r.serverConfirmed && r.validation && r.validation.status === 'Pending Server Validation').length;
    const root = el(`
      <div id="disc-counts" class="stat-grid stat-grid-6"></div>
      <div class="filters card">
        <select class="form-input" data-filter="status"><option value="">All statuses</option>${DISC_STATUSES.map((s) => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select class="form-input" data-filter="category"><option value="">All categories</option>${DISC_CATS.map((s) => `<option ${s === f.category ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select class="form-input" data-filter="fieldCode">${mdOptions('fieldCodes', f.fieldCode, 'All fields')}</select>
        <label class="mini-label">From<input type="date" class="form-input" data-filter="dateFrom" value="${esc(f.dateFrom || '')}"></label>
        <label class="mini-label">To<input type="date" class="form-input" data-filter="dateTo" value="${esc(f.dateTo || '')}"></label>
        <button class="btn btn-primary" data-apply>Apply</button><button class="btn btn-ghost" data-reset>Reset</button></div>
      <div class="card"><div class="card-header"><h3 class="card-title">Server discrepancies</h3><span id="disc-note"></span></div><div id="disc-list" class="loading-inline">Loading…</div></div>
      <div class="card"><div class="card-header"><h3 class="card-title">📱 Flagged on this device (not yet on server)</h3></div>
        ${local.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Reference</th><th>Report</th><th>Field</th><th>Category</th><th>Previous</th><th>New</th><th>Difference</th><th>Reason</th><th>Sync</th></tr></thead><tbody>${local.flatMap((r) => r.validation.discrepancies.map((d) => `<tr><td class="mono small"><a href="#result/${encodeURIComponent(r.txnId)}">${esc(d.refNo)}</a></td><td>${esc(formLabel(r.formType))}</td><td>${esc(r.data.fieldCode || '—')}</td><td>${esc(d.category)}</td><td>${esc(d.prevValue ?? '')}</td><td>${esc(d.newValue ?? '')}</td><td>${esc(d.difference ?? '')}</td><td class="small">${esc(d.reason)}</td><td>${badge(r.syncStatus)}</td></tr>`)).join('')}</tbody></table></div>` : '<p class="muted small">None.</p>'}
        ${pendingVal ? `<p class="small muted">${pendingVal} local record(s) are <b>Pending Server Validation</b> – this device had no history to compare with, so the server will check them on sync.</p>` : ''}
      </div>`);
    $('[data-apply]', root).onclick = () => { discState.filters = readFilters(root); App.render(); };
    $('[data-reset]', root).onclick = () => { discState.filters = {}; App.render(); };
    setTimeout(async () => {
      const res = await cached('discCache:' + JSON.stringify(f), () => HarvestAPI.call('getDiscrepancies', { filters: f }));
      if (!isCurrent()) return;
      $('#disc-note', root).innerHTML = staleNote(res);
      const d = res.data;
      const counts = d ? d.counts : {};
      $('#disc-counts', root).innerHTML = [stat('Total', counts.total || 0, { icon: '🔍' })].concat(DISC_STATUSES.map((s) => stat(s, counts[s] || 0, { tone: s === 'Unreviewed' && counts[s] ? 'amber' : s === 'Rejected' && counts[s] ? 'red' : s === 'Under Investigation' && counts[s] ? 'blue' : (s === 'Resolved' || s.startsWith('Accepted')) ? 'green' : '' }))).join('');
      $$('#disc-counts .stat-card', root).forEach((c, i) => { if (i) { c.setAttribute('role', 'button'); c.onclick = () => { discState.filters = Object.assign({}, f, { status: DISC_STATUSES[i - 1] }); App.render(); }; } });
      const items = d ? d.items : [];
      $('#disc-list', root).classList.remove('loading-inline');
      $('#disc-list', root).innerHTML = items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Reference no.</th><th>Transaction ID</th><th>Submitted by</th><th>Field</th><th>Report type</th><th>Previous</th><th>New</th><th>Difference</th><th>Date & time</th><th>Reason for flagging</th><th>Supervisor remarks</th><th>Status</th></tr></thead><tbody>${items.map((x) => `<tr class="clickable" data-disc="${esc(x.discrepancyId)}">
        <td class="mono small">${esc(x.discrepancyId)}</td><td class="mono tiny">${esc(x.txnId)}</td><td>${esc(x.userName || x.userId)}</td><td>${esc(x.fieldCode || '—')}</td><td>${esc(formLabel(x.formType))}</td>
        <td>${esc(x.prevValue)}</td><td>${esc(x.newValue)}</td><td class="${Number(x.difference) < 0 ? 'text-err' : Number(x.difference) > 0 ? 'text-ok' : ''}">${x.difference !== '' && Number(x.difference) > 0 ? '+' : ''}${esc(x.difference)}</td>
        <td class="nowrap">${fmtDateTime(x.detectedAt)}</td><td class="small"><b>${esc(x.category)}</b><br>${esc(x.flagReason)}${cmpLine(x)}</td><td class="small">${esc(x.supervisorRemarks || '—')}</td><td>${badge(x.resolutionStatus)}</td></tr>`).join('')}</tbody></table></div>` : (d ? '<p class="muted">No discrepancies for these filters.</p>' : '');
      $$('[data-disc]', root).forEach((tr) => tr.onclick = () => discModal(items.find((x) => x.discrepancyId === tr.dataset.disc)));
      App.refreshBadges();
    }, 0);
    return root;
  };
  /** Operational Palm flags: which report was compared with which (tapper · category · week). */
  function rep(r) { return r ? `<b>${esc(r.tapper || '—')}</b> · ${esc(r.category || '—')}${r.weekNo ? ' · Week ' + esc(r.weekNo) : ''} · <span class="mono">${esc(r.refNo)}</span>` : '<span class="muted">not found</span>'; }
  function cmpLine(x) {
    if (!x.thisReport || !x.prevReport) return '';
    const same = x.thisReport.tapper.toUpperCase() === x.prevReport.tapper.toUpperCase() && x.thisReport.category === x.prevReport.category;
    return `<div class="disc-cmp ${same ? '' : 'bad'}">This: ${rep(x.thisReport)}<br>Compared with: ${rep(x.prevReport)}${same ? '' : '<br><b>⚠ Different tapper / category – please send this to support</b>'}</div>`;
  }
  function discModal(x) {
    const canResolve = App.perms.review;
    modal({
      title: `Discrepancy ${x.discrepancyId}`, wide: true,
      body: `<table class="kv">
        <tr><th>Category</th><td><b>${esc(x.category)}</b> ${badge(x.resolutionStatus)}</td></tr>
        <tr><th>Reason</th><td>${esc(x.flagReason)}</td></tr>
        <tr><th>Report</th><td>${esc(formLabel(x.formType))} • <span class="mono small">${esc(x.txnId)}</span></td></tr>
        <tr><th>Submitted by</th><td>${esc(x.userName || x.userId)}</td></tr><tr><th>Field</th><td>${esc(x.fieldCode || '—')}</td></tr>
        <tr><th>Field checked</th><td>${esc(F().labelFor(x.formType, x.fieldName))}</td></tr>
        <tr><th>Previous → New</th><td>${esc(x.prevValue)} → <b>${esc(x.newValue)}</b> (difference ${esc(x.difference)})${x.prevTxnId && !x.prevReport ? `<div class="muted small">compared with ${esc(x.prevTxnId)}</div>` : ''}${cmpLine(x)}</td></tr>
        <tr><th>Detected</th><td>${fmtDateTime(x.detectedAt)} by ${esc(x.detectedBy)}</td></tr>
        ${x.resolvedBy ? `<tr><th>Last decision</th><td>${esc(x.resolvedBy)} • ${fmtDateTime(x.resolvedAt)}<div>${esc(x.supervisorRemarks)}</div></td></tr>` : ''}</table>
        ${canResolve ? `<h4 class="mt">Investigation / decision</h4>
        <div class="form-group"><label class="form-label">Status</label><select class="form-input" id="dz-status">${DISC_STATUSES.map((s) => `<option ${s === x.resolutionStatus ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">Explanation / supervisor remarks</label><textarea class="form-input" id="dz-remarks" rows="3">${esc(x.supervisorRemarks || '')}</textarea><div class="form-hint">Required for Accepted with Explanation, Rejected and Resolved. Rejecting also rejects the underlying report.</div></div>
        <div class="form-error hidden" id="dz-err"></div>` : '<p class="muted small">View only – supervisors record decisions.</p>'}`,
      actions: [{ label: 'Close' }, { label: 'Open report', cls: 'btn-ghost', onClick: () => { serverRecordModal(x.txnId, x.formType, () => App.render()); } }].concat(canResolve ? [{ label: 'Save decision', cls: 'btn-primary', onClick: async () => {
        try { const r = await HarvestAPI.call('resolveDiscrepancy', { discrepancyId: x.discrepancyId, resolutionStatus: $('#dz-status').value, remarks: $('#dz-remarks').value.trim() }); toast('Decision saved' + (r.recordStatus ? ` – report now ${r.recordStatus}` : ''), 'success'); App.render(); }
        catch (e) { const er = $('#dz-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] : [])
    });
  }

  // ===========================================================================
  // Management dashboard + exports
  // ===========================================================================
  const mgmtState = { filters: {} };
  App.routes['management-dashboard'] = async (arg, isCurrent) => {
    if (!App.perms.management) return '<div class="card"><h3>Management access required</h3></div>';
    const f = mgmtState.filters;
    const root = el(`${filterBar(f)}
      <div class="card export-bar"><b>Export</b><span class="muted small">Uses the filters above. Excel includes one sheet per report type plus a summary.</span>
        <div class="btn-row"><button class="btn btn-secondary" id="x-csv">⬇ CSV</button><button class="btn btn-primary" id="x-xlsx">⬇ Excel</button><button class="btn btn-ghost" id="x-disc">⬇ Discrepancies CSV</button></div></div>
      <div id="m-body"><div class="loading-inline">Loading consolidated data…</div></div>`);
    $('[data-apply]', root).onclick = () => { mgmtState.filters = readFilters(root); App.render(); };
    $('[data-reset]', root).onclick = () => { mgmtState.filters = {}; App.render(); };
    $('#x-csv', root).onclick = () => exportData('csv', readFilters(root));
    $('#x-xlsx', root).onclick = () => exportData('xlsx', readFilters(root));
    $('#x-disc', root).onclick = () => exportDiscrepancies(readFilters(root));
    setTimeout(async () => {
      const res = await cached('mgmtCache:' + JSON.stringify(f), () => HarvestAPI.call('getDashboardStats', { filters: f }));
      if (!isCurrent()) return;
      const d = res.data;
      const body = $('#m-body', root);
      if (!d) { body.innerHTML = `<div class="card">${staleNote(res)}</div>`; return; }
      const local = await HarvestDB.counts();
      body.innerHTML = `
        <div class="section-row"><h3 class="section-title">All municipalities, clusters & fields</h3>${staleNote(res)}</div>
        <div class="card"><div class="card-header"><h3 class="card-title">👥 Personnel</h3></div>
          <div class="stat-grid">${stat('Tappers', d.personnel.tappers)}${stat('Caretakers', d.personnel.caretakers)}${stat('Haulers', d.personnel.haulers)}${stat('Pending enrollment', d.personnel.pendingEnrollment, { tone: d.personnel.pendingEnrollment ? 'amber' : '' })}</div>
          <div class="grid-2"><div><h4>By supervisor</h4>${bars(d.personnel.bySupervisor, { label: (k) => App.mdLabel('supervisors', k) })}</div><div><h4>By field</h4>${bars(d.personnel.byField)}</div></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">🌴 Palm operations</h3><span class="muted small">Latest accepted report per field (${d.palms.fieldsReported} fields)</span></div>
          <div class="stat-grid stat-grid-7">${stat('Operational', d.palms.operational, { tone: 'green' })}${stat('Active', d.palms.active)}${stat('Pre-operational', d.palms.preOperational)}${stat('Available', d.palms.available)}${stat('Unavailable', d.palms.unavailable)}${stat('Inactive', d.palms.inactive)}${stat('Resting', d.palms.resting)}</div>
          ${bars({ Operational: d.palms.operational, Active: d.palms.active, 'Pre-operational': d.palms.preOperational, Available: d.palms.available, Unavailable: d.palms.unavailable, Inactive: d.palms.inactive, Resting: d.palms.resting }, { keepOrder: true, tone: 'gold' })}</div>
        <div class="card"><div class="card-header"><h3 class="card-title">📦 Inventory</h3></div>
          <div class="grid-2"><div><h4>By item code</h4>${bars(d.inventory.byItem, { label: (k) => App.mdLabel('itemCodes', k) })}</div><div><h4>By field</h4>${bars(d.inventory.byField)}</div>
          <div><h4>By cluster</h4>${bars(d.inventory.byCluster, { label: (k) => App.mdLabel('clusters', k) })}</div><div><h4>Status</h4>${bars(d.inventory.byStatus)}</div></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">📝 Requests</h3></div>
          <div class="stat-grid stat-grid-6">${stat('Nipa', d.requests.nipa)}${stat('Material', d.requests.material)}${stat('Ladder', d.requests.ladder)}${stat('Pending', d.requests.pending, { tone: d.requests.pending ? 'amber' : '' })}${stat('Approved', d.requests.approved, { tone: 'green' })}${stat('Rejected', d.requests.rejected, { tone: d.requests.rejected ? 'red' : '' })}</div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">⚠️ Incidents</h3></div>
          <div class="stat-grid">${stat('Total incidents', d.incidents.total)}${stat('Unresolved', d.incidents.unresolved, { tone: d.incidents.unresolved ? 'red' : 'green' })}</div>
          <div class="grid-2"><div><h4>By field</h4>${bars(d.incidents.byField, { tone: 'red' })}</div><div><h4>By municipality</h4>${bars(d.incidents.byMunicipality, { tone: 'red' })}</div></div>
          <h4>Last 14 days</h4><div class="spark">${Object.entries(d.incidents.byDate).map(([k, v]) => { const m = Math.max(1, ...Object.values(d.incidents.byDate)); return `<div class="spark-col" title="${k}: ${v}"><span style="height:${(v / m) * 100}%"></span><small>${k.slice(8)}</small></div>`; }).join('')}</div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">🛡️ Data reliability</h3></div>
          <div class="stat-grid stat-grid-6">${stat('Reports on server', d.reliability.serverRecords)}${stat('Needs review', d.reliability.needsReview, { tone: d.reliability.needsReview ? 'orange' : '' })}${stat('Discrepancies', d.reliability.discrepancies)}${stat('Resolved', d.reliability.resolvedDiscrepancies, { tone: 'green' })}${stat('Unresolved', d.reliability.unresolvedDiscrepancies, { tone: d.reliability.unresolvedDiscrepancies ? 'amber' : '' })}${stat('Server rejections (7d)', d.reliability.serverRejections7d)}</div>
          <p class="small muted">Pending/failed counts for unsynced reports exist only on each field device. This device: ${local[S.PENDING]} pending, ${local[S.FAILED]} failed.</p>
          <h4>Reports by status</h4>${bars(d.totals.byStatus)}</div>`;
      wireHrefs(body);
    }, 0);
    return root;
  };

  function csvCell(v) { if (v === null || v === undefined) return ''; if (typeof v === 'object') v = JSON.stringify(v); v = String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function toCsv(rows) {
    if (!rows.length) return '';
    const cols = Array.from(rows.reduce((s, r) => { Object.keys(r).forEach((k) => s.add(k)); return s; }, new Set()));
    return '﻿' + [cols.join(',')].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))).join('\r\n');
  }
  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  function flatten(r) { const o = Object.assign({}, r); if (o.weatherData && typeof o.weatherData === 'object') { const w = o.weatherData; o.weatherCondition = w.condition; o.weatherTempC = w.temperature; o.weatherRainMm = w.rainfall; o.weatherWindKmh = w.windSpeed; o.weatherHumidity = w.humidity; delete o.weatherData; } if (Array.isArray(o.evidenceUrls)) o.evidenceUrls = o.evidenceUrls.join(' '); return o; }
  async function exportData(kind, f) {
    if (!navigator.onLine) return toast('Exports need a connection to read the central database', 'warn');
    App.loading(true, 'Preparing export…');
    try {
      const res = await HarvestAPI.call('getSubmissions', { filters: f, formType: f.reportType, limit: 2000 });
      const recs = res.records.map(flatten);
      if (!recs.length) { toast('No records for these filters', 'warn'); return; }
      if (kind === 'xlsx' && window.XLSX) {
        const wb = XLSX.utils.book_new();
        const st = await HarvestAPI.call('getDashboardStats', { filters: f });
        const summary = [['Harvest OMS export', new Date().toLocaleString()], ['Filters', JSON.stringify(f)], [], ['Metric', 'Value'],
          ['Tappers', st.personnel.tappers], ['Caretakers', st.personnel.caretakers], ['Haulers', st.personnel.haulers],
          ['Operational palms', st.palms.operational], ['Active palms', st.palms.active], ['Pre-operational palms', st.palms.preOperational], ['Available palms', st.palms.available],
          ['Unavailable palms', st.palms.unavailable], ['Inactive palms', st.palms.inactive], ['Resting palms', st.palms.resting],
          ['Nipa requests', st.requests.nipa], ['Material requests', st.requests.material], ['Ladder requests', st.requests.ladder], ['Pending requests', st.requests.pending], ['Approved requests', st.requests.approved], ['Rejected requests', st.requests.rejected],
          ['Incidents', st.incidents.total], ['Unresolved incidents', st.incidents.unresolved], ['Discrepancies', st.reliability.discrepancies], ['Resolved discrepancies', st.reliability.resolvedDiscrepancies]];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Summary');
        const byType = {};
        recs.forEach((r) => { (byType[r.formType] = byType[r.formType] || []).push(r); });
        Object.entries(byType).forEach(([t, list]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(list), formLabel(t).replace(/[\\/?*[\]:]/g, '').slice(0, 31)));
        XLSX.writeFile(wb, `harvest-oms-${stamp()}.xlsx`);
      } else {
        if (kind === 'xlsx') toast('Excel library not loaded (offline cache?) – exporting CSV instead', 'warn');
        download(`harvest-oms-${f.reportType || 'all-reports'}-${stamp()}.csv`, new Blob([toCsv(recs)], { type: 'text/csv;charset=utf-8' }));
      }
      toast(`Exported ${recs.length} record(s)`, 'success');
    } catch (e) { toast('Export failed: ' + e.message, 'error'); }
    finally { App.loading(false); }
  }
  async function exportDiscrepancies(f) {
    try { const r = await HarvestAPI.call('getDiscrepancies', { filters: f }); download(`harvest-discrepancies-${stamp()}.csv`, new Blob([toCsv(r.items)], { type: 'text/csv;charset=utf-8' })); }
    catch (e) { toast('Export failed: ' + e.message, 'error'); }
  }

  // ===========================================================================
  // Settings (+ administration)
  // ===========================================================================
  const adminState = { tab: 'users', mdCat: 'fieldCodes' };
  App.routes.settings = async (arg, isCurrent) => {
    const s = App.state.session, u = App.user;
    const url = await HarvestDB.getConfig('gasUrl');
    const md = App.state.md, base = App.state.baseline;
    const retention = await HarvestDB.getConfig('retentionDays', 30);
    let est = null; try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) {}
    const c = await HarvestDB.counts();
    const pr = window.HarvestFX ? HarvestFX.prefs() : { theme: 'forest', fx: 'on' };
    const bp = HarvestFX.bgPrefs();
    const TH = [['forest', 'Forest & Sap Gold', 'Default', ['#1B4332', '#40916C', '#D4A017', '#FAF7EF']], ['husk', 'Coconut Husk', 'Warm, earthy', ['#4A3424', '#4F8A35', '#E0A526', '#F7F1E6']],
      ['field', 'Field Day', 'Bright sun, big text', ['#0B5D3B', '#128C55', '#F2A900', '#FFFFFF']], ['night', 'Night Tapping', 'Dark, dawn collection', ['#0B140F', '#1A2E24', '#E9B949', '#3FA374']],
      ['auto', 'Automatic', 'Night Tapping 6 pm – 6 am', ['#1B4332', '#D4A017', '#E9B949', '#3FA374']]];
    const root = el(`
      <div class="card"><div class="card-header"><h3 class="card-title">🎨 Appearance</h3><span class="muted small">Saved on this device only</span></div>
        <div class="form-label">Theme</div>
        <div class="ap-themes">${TH.map(([k, n, d, c]) => `<button type="button" class="ap-t ${pr.theme === k ? 'on' : ''}" data-theme-pick="${k}"><div class="ap-sw ${k === 'auto' ? 'auto' : ''}">${c.map((x) => `<i style="background:${x}"></i>`).join('')}</div>${n}<small>${d}</small></button>`).join('')}</div>
        <div class="form-label">Background photo</div>
        <div class="bg-grid">${HarvestFX.BACKGROUNDS.map(([k, n]) => `<button type="button" class="bg-t ${k === 'none' ? 'none' : ''} ${bp.bg === k ? 'on' : ''}" data-bg-pick="${k}" ${k !== 'none' ? `style="background-image:url('${HarvestFX.bgUrl(k)}')"` : ''}><span>${n}</span></button>`).join('')}
          <label class="bg-t up ${bp.custom ? 'has' : ''} ${bp.bg === 'custom' ? 'on' : ''}" title="Use your own photo" ${bp.custom ? `style="background-image:url('${bp.custom}')"` : ''}><input type="file" accept="image/*" id="bg-upload" hidden>＋<span>Your own photo</span></label></div>
        <div class="form-label">Photo strength</div>
        <div class="ap-row" style="margin-bottom:14px">${[['subtle', 'Subtle', 'faint photo'], ['medium', 'Medium', 'default'], ['vivid', 'Vivid', 'strong photo']].map(([k, n, d]) => `<button type="button" class="${bp.strength === k ? 'on' : ''}" data-bgs-pick="${k}">${n}<small>${d}</small></button>`).join('')}</div>
        <div class="form-label">Glow &amp; animation</div>
        <div class="ap-row">${[['on', '✨ On', 'glow + motion'], ['reduced', 'Glow only', 'no movement'], ['off', 'Off', 'saves battery']].map(([k, n, d]) => `<button type="button" class="${pr.fx === k ? 'on' : ''}" data-fx-pick="${k}">${n}<small>${d}</small></button>`).join('')}</div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-header"><h3 class="card-title">👤 Account</h3></div>
          <div class="acct-photo">${App.avatarHtml(u, 'avatar-lg')}<div><b>${esc(u.name)}</b><div class="small muted">${u.avatar ? 'Your profile photo' : 'No profile photo yet'}</div><button class="btn btn-secondary btn-sm" id="st-photo">📷 ${u.avatar ? 'Change photo' : 'Add your photo'}</button></div></div>
          <table class="kv"><tr><th>Name</th><td>${esc(u.name)}</td></tr><tr><th>User ID</th><td class="mono">${esc(u.userId)}</td></tr><tr><th>Role</th><td>${esc(App.roleLabel(u.role))}</td></tr>
          <tr><th>Your area</th><td>${esc(App.scopeText())}</td></tr><tr><th>Session</th><td>${s.mode === 'online' ? 'Online sign-in' : 'Offline sign-in'}${s.expiresAt ? ` • valid until ${fmtDateTime(s.expiresAt)}` : ''}</td></tr></table>
          <div class="form-group mt"><label class="form-label">📱 My mobile number <span class="muted small">(for calls and SMS from your team)</span></label>
            <div class="pin-row"><input class="form-input" id="st-phone" inputmode="tel" placeholder="e.g. 0917 123 4567" value="${esc(u.phone || '')}"><button class="btn btn-secondary" id="st-phone-save">Save</button></div></div>
          <div class="btn-row"><button class="btn btn-secondary" id="st-reauth">Renew session</button><button class="btn btn-danger" id="st-logout">Sign out</button></div></div>
        ${App.messages ? App.messages.settingsCard() : ''}
        <div class="card"><div class="card-header"><h3 class="card-title">🔗 Backend</h3></div>
          <p class="small mono break">${esc(url || 'Not configured')}</p><div id="gas-test" class="small"></div>
          <div class="btn-row"><button class="btn btn-secondary" id="st-url">Change URL</button><button class="btn btn-ghost" id="st-test" ${url ? '' : 'disabled'}>Test connection</button></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">📋 Master data (dropdowns)</h3></div>
          ${md ? `<p class="small">Downloaded ${fmtDateTime(md.downloadedAt)} (${timeAgo(md.downloadedAt)})</p><div class="chips">${Object.entries(md.items).map(([k, v]) => `<span class="chip">${esc(k)} <b>${v.length}</b></span>`).join('')}</div>` : '<p class="text-warn">Not downloaded yet – forms cannot show dropdown options until you refresh while online.</p>'}
          ${md && md.issues && md.issues.filter((i) => !i.fixed).length ? `<div class="banner banner-warn small"><b>${md.issues.filter((i) => !i.fixed).length} MasterData row(s) need attention</b> (row numbers are from the MasterData tab):<ul>${md.issues.filter((i) => !i.fixed).slice(0, 10).map((i) => `<li>Row ${i.row}: ${esc(i.problem)}${i.key ? ` – <b>${esc(i.key)}</b>` : ''}</li>`).join('')}</ul></div>` : ''}
          ${md && md.issues && md.issues.some((i) => i.fixed) ? `<p class="small muted">✓ ${md.issues.filter((i) => i.fixed).length} MasterData row(s) were written differently (e.g. status in the key column, or a different spelling of the category) and were read correctly.</p>` : ''}
          ${md && md.inactive ? `<p class="small muted">${md.inactive} value(s) are switched off (isActive = FALSE) and hidden from forms.</p>` : ''}
          <p class="small muted">Validation history: ${base ? `downloaded ${timeAgo(base.downloadedAt)} • ${base.rules.length} rule(s)` : 'not downloaded – offline checks will be marked Pending Server Validation'}</p>
          <button class="btn btn-primary" id="st-md">⟳ Refresh master data</button></div>
        <div class="card"><div class="card-header"><h3 class="card-title">💾 Offline storage</h3></div>
          <table class="kv"><tr><th>Records on device</th><td>${c.total} (${c.localOnly} not yet on server)</td></tr>${est ? `<tr><th>Storage used</th><td>${(est.usage / 1048576).toFixed(1)} MB of ${(est.quota / 1048576).toFixed(0)} MB</td></tr>` : ''}</table>
          <div class="form-group"><label class="form-label">Keep server-confirmed records on this device for</label>
            <select class="form-input" id="st-ret">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year'], [0, 'Forever']].map(([v, l]) => `<option value="${v}" ${Number(retention) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <div class="form-hint">Records that have not reached the server are never removed.</div></div>
          <button class="btn btn-secondary" id="st-clean">Clean up now</button></div>
      </div>
      ${App.perms.manage ? `<div class="card"><div class="card-header"><h3 class="card-title">🛠️ Administration</h3></div>
        <div class="tabs"><button class="tab" data-at="users">Users</button><button class="tab" data-at="md">Master data</button><button class="tab" data-at="rules">Validation rules</button><button class="tab" data-at="sources">Data sources</button><button class="tab" data-at="alerts">Notifications</button></div>
        <div id="admin-body" class="loading-inline">${App.online ? 'Loading…' : 'Administration requires a connection.'}</div></div>` : ''}
      <p class="muted small center">Harvest OMS 3.4.0 • ${navigator.serviceWorker && navigator.serviceWorker.controller ? 'Offline mode ready' : 'Offline cache installing…'}</p>`);
    $$('[data-theme-pick]', root).forEach((b) => b.onclick = () => { HarvestFX.setTheme(b.dataset.themePick); $$('[data-theme-pick]', root).forEach((x) => x.classList.toggle('on', x === b)); });
    $$('[data-fx-pick]', root).forEach((b) => b.onclick = () => { HarvestFX.setEffects(b.dataset.fxPick); $$('[data-fx-pick]', root).forEach((x) => x.classList.toggle('on', x === b)); if (b.dataset.fxPick !== 'off') HarvestFX.enter(root); });
    const markBg = (k) => $$('.bg-t', root).forEach((x) => x.classList.toggle('on', (x.dataset.bgPick || 'custom') === k));
    $$('[data-bg-pick]', root).forEach((b) => b.onclick = () => { HarvestFX.setBg(b.dataset.bgPick); markBg(b.dataset.bgPick); });
    $$('[data-bgs-pick]', root).forEach((b) => b.onclick = () => { HarvestFX.setBgStrength(b.dataset.bgsPick); $$('[data-bgs-pick]', root).forEach((x) => x.classList.toggle('on', x === b)); });
    $('#bg-upload', root).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const url = await HarvestFX.setCustomBg(f); const up = $('.bg-t.up', root); up.style.backgroundImage = `url('${url}')`; up.classList.add('has'); markBg('custom'); toast('Your photo is now the background on this device', 'success'); }
      catch (err) { toast(err.message, 'error'); }
      e.target.value = '';
    };
    $('#st-photo', root).onclick = () => App.photoDialog();
    $('#st-phone-save', root).onclick = async () => {
      if (!App.online) return toast('Saving your number needs a connection', 'error');
      try {
        const r = await HarvestAPI.call('setMyProfile', { phone: $('#st-phone', root).value });
        const s2 = Object.assign({}, App.state.session); s2.user = Object.assign({}, s2.user, { phone: r.phone }); App.state.session = s2; await HarvestDB.setConfig('session', s2);
        $('#st-phone', root).value = r.phone; toast(r.phone ? 'Mobile number saved' : 'Mobile number removed', 'success');
      } catch (e) { toast(e.message, 'error'); }
    };
    if (App.messages) App.messages.wireSettings(root, () => App.render());
    $('#st-reauth', root).onclick = () => App.reauth();
    $('#st-logout', root).onclick = () => App.logout();
    $('#st-url', root).onclick = () => App.backendDialog();
    $('#st-test', root).onclick = () => App.testUrl(url);
    $('#st-md', root).onclick = async () => {
      App.loading(true, 'Downloading master data…');
      try { await App.loadMasterData(true); toast('Master data updated', 'success'); App.render(); }
      catch (e) { toast('Could not refresh: ' + e.message, 'error'); }
      finally { App.loading(false); }
    };
    $('#st-ret', root).onchange = async (e) => { await HarvestDB.setConfig('retentionDays', Number(e.target.value)); toast('Retention saved', 'success'); };
    $('#st-clean', root).onclick = async () => { const n2 = await HarvestDB.cleanup(Number($('#st-ret', root).value) || 0); toast(n2 ? `${n2} old synced record(s) removed` : 'Nothing to clean up', 'info'); App.render(); };
    if (App.perms.manage && App.online) {
      $$('[data-at]', root).forEach((b) => { b.classList.toggle('active', b.dataset.at === adminState.tab); b.onclick = () => { adminState.tab = b.dataset.at; $$('[data-at]', root).forEach((x) => x.classList.toggle('active', x === b)); drawAdmin(root); }; });
      setTimeout(() => drawAdmin(root), 0);
    }
    return root;
  };

  async function drawAdmin(root) {
    const box = $('#admin-body', root);
    box.classList.add('loading-inline'); box.innerHTML = 'Loading…';
    try {
      if (adminState.tab === 'users') {
        const r = await HarvestAPI.call('listUsers', {});
        const areaOf = (x) => x.areaLabel || [x.assignedMunicipalities && 'Municipality: ' + x.assignedMunicipalities, x.assignedClusters && 'Cluster: ' + x.assignedClusters, x.assignedFields && (x.assignedFields.toUpperCase() === 'ALL' ? 'All areas' : 'Fields: ' + x.assignedFields)].filter(Boolean).join(' · ') || 'No area';
        const counts = {}; r.users.forEach((x) => { counts[x.role] = (counts[x.role] || 0) + 1; });
        box.innerHTML = `<div class="users-bar"><button class="btn btn-primary" id="u-add">＋ Add user</button>
            <input class="form-input" id="u-search" placeholder="Search name or user ID" value="${esc(adminState.uSearch || '')}">
            <select class="form-input" id="u-role"><option value="">All roles (${r.users.length})</option>${r.roles.map((x) => `<option value="${x}" ${adminState.uRole === x ? 'selected' : ''}>${esc(App.roleLabel(x))} (${counts[x] || 0})</option>`).join('')}</select></div>
          <div id="u-list" class="user-list"></div>`;
        const draw = () => {
          const q = (adminState.uSearch || '').toLowerCase();
          const list = r.users.filter((x) => (!adminState.uRole || x.role === adminState.uRole) && (!q || (x.name + ' ' + x.userId).toLowerCase().includes(q)))
            .sort((a2, b2) => (a2.isActive === b2.isActive ? 0 : a2.isActive ? -1 : 1) || r.roles.indexOf(a2.role) - r.roles.indexOf(b2.role) || String(a2.name).localeCompare(b2.name));
          $('#u-list', box).innerHTML = list.map((x) => `<div class="user-card ${x.isActive ? '' : 'inactive'}" data-edit-user="${esc(x.userId)}" role="button" tabindex="0">
              ${App.avatarHtml(x, 'sm')}
              <div class="user-main"><div><b>${esc(x.name)}</b> <span class="mono small muted">${esc(x.userId)}</span></div>
                ${x.areaProblem ? `<div class="small text-err">⚠ ${esc(x.areaProblem)}</div>` : ''}<div class="small">${esc(areaOf(x))}${x.assignedSupervisor ? ` · reports to <b>${esc(x.assignedSupervisor)}</b>` : ''}</div></div>
              <div class="user-side"><span class="badge role-${esc(x.role)}">${esc(App.roleLabel(x.role))}</span>${x.isActive ? '' : '<span class="badge badge-red">Deactivated</span>'}</div></div>`).join('') || '<p class="muted">No users match.</p>';
          $$('[data-edit-user]', box).forEach((c) => c.onclick = () => open(r.users.find((x) => x.userId === c.dataset.editUser)));
        };
        const open = (x) => userModal(x, r.roles, () => drawAdmin(root), r);
        $('#u-add', box).onclick = () => open(null);
        $('#u-search', box).oninput = (e) => { adminState.uSearch = e.target.value; draw(); };
        $('#u-role', box).onchange = (e) => { adminState.uRole = e.target.value; draw(); };
        draw();
      } else if (adminState.tab === 'md') {
        await App.loadMasterData(true);
        const cats = Object.keys(App.state.md.items).concat(['categories', 'fieldCodes', 'tapperNames', 'caretakerNames', 'haulerNames', 'supervisors', 'municipalities', 'clusters', 'droppingPoints', 'itemCodes', 'requestCategories', 'nipaCategories', 'purposes', 'requestedBy', 'enrollmentTypes', 'enrollmentStatuses', 'inventoryStatuses'])
          .filter((v, i, a) => a.indexOf(v) === i).sort();
        const list = App.mdList(adminState.mdCat);
        box.innerHTML = `<div class="filters"><select class="form-input" id="md-cat">${cats.map((c) => `<option ${c === adminState.mdCat ? 'selected' : ''}>${c}</option>`).join('')}</select><button class="btn btn-primary btn-sm" id="md-add">＋ Add value</button></div>
          <p class="small muted">“Parent” links values: cluster → municipality, field → cluster, tapper/caretaker → field, dropping point → municipality. Deactivated values disappear from forms but stay on old records.</p>
          <div class="table-wrap"><table class="table"><thead><tr><th>Key</th><th>Label</th><th>Parent</th><th>Order</th><th></th></tr></thead><tbody>${list.map((x) => `<tr><td class="mono">${esc(x.key)}</td><td>${esc(x.value)}</td><td>${esc(x.parent)}</td><td>${x.sortOrder}</td><td><button class="btn btn-ghost btn-sm" data-md="${esc(x.key)}">Edit</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No active values</td></tr>'}</tbody></table></div>`;
        $('#md-cat', box).onchange = (e) => { adminState.mdCat = e.target.value; drawAdmin(root); };
        $('#md-add', box).onclick = () => mdModal({ category: adminState.mdCat }, () => drawAdmin(root));
        $$('[data-md]', box).forEach((b) => b.onclick = () => mdModal(Object.assign({ category: adminState.mdCat }, list.find((x) => x.key === b.dataset.md)), () => drawAdmin(root)));
      } else if (adminState.tab === 'alerts') {
        const a = await HarvestAPI.call('getAlertSettings', {});
        const ready = a.firebaseConfig && a.vapidKey && a.serviceAccount;
        box.innerHTML = `<div class="banner ${ready ? 'banner-ok' : 'banner-info'} small">${ready ? `✓ Push notifications are set up – <b>${a.devices}</b> device(s) have them turned on.` : 'Push notifications are not set up yet. Follow <b>SETUP-GUIDE.md → Part H</b> (about 15 minutes, free).'}</div>
          <h4>🔔 Push notifications (Firebase – free)</h4>
          <div class="form-group"><label class="form-label">1. Firebase web app config <span class="muted small">(Project settings → Your apps → SDK setup → Config)</span></label>
            <textarea class="form-input mono small" id="al-cfg" rows="6" placeholder='const firebaseConfig = { apiKey: "…", authDomain: "…", projectId: "…", messagingSenderId: "…", appId: "…" };'>${esc(a.firebaseConfig)}</textarea></div>
          <div class="form-group"><label class="form-label">2. Web Push certificate key pair <span class="muted small">(Project settings → Cloud Messaging → Web configuration → Key pair)</span></label>
            <input class="form-input mono small" id="al-vapid" value="${esc(a.vapidKey)}" placeholder="BExxxx…"></div>
          <div class="form-group"><label class="form-label">3. Service account key <span class="muted small">(Project settings → Service accounts → Generate new private key → open the file and paste everything)</span></label>
            ${a.serviceAccount ? `<div class="small text-ok">✓ Saved: ${esc(a.serviceAccount.client_email)}. Leave the box empty to keep it.</div>` : ''}
            <textarea class="form-input mono small" id="al-sa" rows="4" placeholder='{ "type": "service_account", "project_id": "…", "private_key": "-----BEGIN PRIVATE KEY-----…", … }'></textarea>
            <div class="form-hint">Kept in the Apps Script's private settings. It is never shown again or sent to phones.</div></div>
          <h4 class="mt">📩 SMS for urgent alerts (optional – Semaphore, about ₱0.50 per text)</h4>
          <p class="small muted">Only new <b>discrepancies</b> are sent by SMS, to the supervisors / Harvest Officers of that field who saved a mobile number. Chat messages are never sent by SMS.</p>
          <div class="form-grid"><div class="form-group"><label class="form-label">Semaphore API key ${a.smsKeySet ? '<span class="text-ok small">✓ saved</span>' : ''}</label><input class="form-input mono small" id="al-smskey" placeholder="${a.smsKeySet ? 'leave empty to keep' : 'from semaphore.co → Account'}"></div>
            <div class="form-group"><label class="form-label">Sender name <span class="muted small">(approved by Semaphore, optional)</span></label><input class="form-input" id="al-sender" maxlength="11" value="${esc(a.smsSender)}" placeholder="SEMAPHORE"></div>
            <div class="form-group"><label class="form-label">SMS alerts</label><select class="form-input" id="al-smson"><option value="0">Off</option><option value="1" ${a.smsEnabled ? 'selected' : ''}>On – urgent discrepancies</option></select></div></div>
          <div class="form-error hidden" id="al-err"></div>
          <div class="btn-row"><button class="btn btn-primary" id="al-save">Save</button><button class="btn btn-secondary" id="al-test" ${ready ? '' : 'disabled'}>Send me a test notification</button><button class="btn btn-ghost" id="al-sms" ${a.smsKeySet ? '' : 'disabled'}>Send me a test SMS</button></div>`;
        $('#al-save', box).onclick = async () => {
          const er = $('#al-err', box); er.classList.add('hidden');
          const body = { firebaseConfig: $('#al-cfg', box).value, vapidKey: $('#al-vapid', box).value, smsSender: $('#al-sender', box).value, smsEnabled: $('#al-smson', box).value === '1' };
          if ($('#al-sa', box).value.trim()) body.serviceAccount = $('#al-sa', box).value.trim();
          if ($('#al-smskey', box).value.trim()) body.smsApiKey = $('#al-smskey', box).value.trim();
          try { await HarvestAPI.call('saveAlertSettings', body); toast('Notification settings saved', 'success'); drawAdmin(root); }
          catch (e) { er.textContent = e.message; er.classList.remove('hidden'); }
        };
        $('#al-test', box).onclick = async () => { try { const r = await HarvestAPI.call('testAlert', { channel: 'push' }); toast(r.sent ? 'Sent to ' + r.sent + ' of your devices' : 'None of your devices has notifications on – turn them on in the Notifications card above', r.sent ? 'success' : 'warn'); } catch (e) { toast(e.message, 'error'); } };
        $('#al-sms', box).onclick = async () => { try { const r = await HarvestAPI.call('testAlert', { channel: 'sms' }); toast(r.sent ? 'Test SMS sent to your number' : 'SMS not sent: ' + (r.reason || r.result), r.sent ? 'success' : 'warn'); } catch (e) { toast(e.message, 'error'); } };
      } else if (adminState.tab === 'sources') {
        const r = await HarvestAPI.call('listDataSources', {});
        box.innerHTML = `<p class="small muted">Google Sheets that feed the app. <b>sap</b> = sap production (Sap Production & Tapper Insights; several sheets are combined, e.g. one per year or area). <b>billing</b> = billing / payroll (Sap Billing). The app only reads these sheets. Share each sheet (Viewer) with the account that owns the Apps Script.</p>
          <div class="btn-row"><button class="btn btn-primary btn-sm" id="ds-add">＋ Add sheet</button></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Type</th><th>Name</th><th>Spreadsheet / tab</th><th>Date column</th><th>Active</th><th></th></tr></thead><tbody>
          ${r.sources.map((x) => `<tr><td><span class="badge ${x.type === 'billing' ? 'badge-amber' : 'badge-green'}">${esc(x.type)}</span></td><td><b>${esc(x.name)}</b></td><td class="mono tiny">${esc(String(x.spreadsheetId).slice(0, 18))}… / ${esc(x.tabName || 'first tab')}</td><td class="small">${esc(x.dateColumn || 'auto')} (${esc(x.dateOrder || 'DMY')})</td><td>${x.isActive ? '✓' : '✗'}</td><td><button class="btn btn-ghost btn-sm" data-ds="${esc(x.sourceId)}">Edit</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No sheets added yet.</td></tr>'}</tbody></table></div>`;
        $('#ds-add', box).onclick = () => dsModal({}, () => drawAdmin(root));
        $$('[data-ds]', box).forEach((b) => b.onclick = () => dsModal(r.sources.find((x) => x.sourceId === b.dataset.ds), () => drawAdmin(root)));
      } else {
        const b = await HarvestAPI.call('getValidationBaseline', {});
        box.innerHTML = `<p class="small muted">compare_abs: flag if |new − last accepted| &gt; threshold. compare_pct: flag if change % &gt; threshold. max: flag if value &gt; threshold. Flagged reports are still saved and go to the Discrepancy Center.</p>
          <div class="btn-row"><button class="btn btn-primary btn-sm" id="r-add">＋ Add rule</button></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>Report</th><th>Field</th><th>Rule</th><th>Threshold</th><th>Category</th><th></th></tr></thead><tbody>${b.rules.map((r) => `<tr><td class="mono small">${esc(r.ruleId)}</td><td>${esc(formLabel(r.formType))}</td><td>${esc(F().labelFor(r.formType, r.fieldName))}</td><td>${esc(r.ruleType)}</td><td>${r.threshold}</td><td class="small">${esc(r.category)}</td><td><button class="btn btn-ghost btn-sm" data-rule="${esc(r.ruleId)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`;
        $('#r-add', box).onclick = () => ruleModal({}, () => drawAdmin(root));
        $$('[data-rule]', box).forEach((x) => x.onclick = () => ruleModal(b.rules.find((r) => r.ruleId === x.dataset.rule), () => drawAdmin(root)));
      }
    } catch (e) {
      if (e.kind === 'forbidden') {
        // the account's role was changed (e.g. to Supervisor) after this device signed in – pick up the new role
        box.innerHTML = '<p class="text-warn">This account no longer has Administrator access. Updating your role…</p>';
        const r = App.refreshSession ? await App.refreshSession() : null;
        box.innerHTML = `<p class="text-err">Administration is only for Administrators. This account (<b>${esc(App.user && App.user.userId || '')}</b>) is <b>${esc(App.roleLabel(r && r.user ? r.user.role : (App.user || {}).role))}</b>.</p>
          <p class="small muted">If this should be an administrator account, change its <b>role</b> to <b>Administrator</b> in the Users tab of the Google Sheet (or ask another administrator), then sign out and sign in again.</p>`;
      } else box.innerHTML = `<p class="text-err">${esc(e.message)}</p>`;
    }
    box.classList.remove('loading-inline');
  }
  const ROLE_HELP = {
    Administrator: { text: 'Full access: users, master data, data sources, prices and targets.', area: ['all'] },
    Management: { text: 'Views dashboards, sap and billing for all areas (or one municipality). Can set targets and prices.', area: ['all', 'munis'] },
    HarvestOfficer: { text: 'Oversees one municipality: reviews and approves reports, handles discrepancies, sees sap and billing, sets targets for the municipality.', area: ['munis'], need: 'munis' },
    Supervisor: { text: 'Oversees a cluster: reviews enrollments and requests, investigates discrepancies, sees sap and billing for the cluster.', area: ['clusters'], need: 'clusters' },
    FieldPersonnel: { text: 'Submits all field forms for their cluster or fields and sees only their own reports.', area: ['clusters', 'fields'], sup: true },
    Tapper: { text: 'Submits Operational Palm and Incident reports for their field.', area: ['fields'], sup: true },
    Caretaker: { text: 'Submits Operational Palm, Weekly Inventory and Incident reports for their field.', area: ['fields'], sup: true },
    InventoryCustodian: { text: 'Validates Material Requests (approve, edit the quantity or reject), sets delivery dates and allocations, and checks the Weekly Inventory. Sees all areas unless an area is ticked.', area: ['all', 'munis', 'clusters'] }
  };
  /** Area check: cluster → field codes → tappers / caretakers, from live Master Data */
  async function checkArea(userId) {
    modal({ title: 'Area check', wide: true, body: '<div id="ac-body" class="loading-inline">Checking Master Data…</div>', actions: [{ label: 'Close', cls: 'btn-primary' }] });
    const box = $('#ac-body');
    try {
      const r = await HarvestAPI.call('checkUserArea', { userId }, { timeout: 60000 });
      const u = r.user;
      box.classList.remove('loading-inline');
      box.innerHTML = `<p><b>${esc(u.name)}</b> <span class="mono small">${esc(u.userId)}</span> · ${esc(App.roleLabel(u.role))} · <b>${esc(u.area)}</b></p>
        <p class="small muted">Saved area in the Users sheet: clusters <span class="mono">${esc(u.assignedClusters || '—')}</span> · fields <span class="mono">${esc(u.assignedFields || '—')}</span> · municipalities <span class="mono">${esc(u.assignedMunicipalities || '—')}</span> · server ${esc(r.version)}</p>
        ${r.problems.length ? `<div class="banner banner-warn small"><b>Check these:</b><ul>${r.problems.map((p2) => `<li>${esc(p2)}</li>`).join('')}</ul></div>` : '<div class="banner banner-ok small">✓ No broken links found.</div>'}
        ${r.seesAll ? '<p>This account sees <b>all areas</b>.</p>' : `<p><b>${r.totals.fields}</b> field codes · <b>${r.totals.tappers}</b> tappers · <b>${r.totals.caretakers}</b> caretakers in the forms <span class="muted small">(* = field taken from reports / sap data, not Master Data)</span></p>
        <div class="table-wrap"><table class="table"><thead><tr><th>Field code</th><th>Cluster</th><th>Tappers</th><th>Caretakers</th></tr></thead><tbody>
        ${r.fields.map((f) => `<tr><td class="mono">${esc(f.field)}</td><td>${esc(f.cluster)}</td><td class="small">${f.tappers.length ? esc(f.tappers.join(', ')) : '<span class="text-warn">none</span>'}</td><td class="small">${f.caretakers.length ? esc(f.caretakers.join(', ')) : '<span class="text-warn">none</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="text-err">No field codes – see the problems above.</td></tr>'}
        </tbody></table></div>`}`;
    } catch (e) { box.classList.remove('loading-inline'); box.innerHTML = `<p class="text-err">${esc(e.message)}</p>`; }
  }
  const genPin = () => String(Math.floor(100000 + Math.random() * 900000));
  function userModal(x, roles, done, lists) {
    lists = lists || { clusters: [], municipalities: [], users: [] };
    const has = (csv, v) => String(csv || '').split(',').map((s2) => s2.trim().toUpperCase()).includes(String(v).toUpperCase());
    const checks = (id, items, csv) => `<div class="check-list" id="${id}">${items.map((it) => `<label class="check-chip"><input type="checkbox" value="${esc(it.key)}" ${has(csv, it.key) ? 'checked' : ''}> ${esc(it.label)}</label>`).join('') || '<span class="muted small">None in Master Data yet – add them under Master data first</span>'}</div>`;
    const picked = (id) => Array.from(document.querySelectorAll('#' + id + ' input:checked')).map((i) => i.value).join(',');
    const isNew = !x; x = x || { isActive: true, role: 'Supervisor' };
    const isAllNow = String(x.assignedFields || '').toUpperCase() === 'ALL';
    const leaders = (lists.users || []).filter((u) => u.isActive && ['Supervisor', 'HarvestOfficer'].includes(u.role));
    const pin0 = isNew ? genPin() : '';
    modal({ title: isNew ? 'Register a user' : 'Edit ' + x.name, wide: true, sticky: true, body: `
      ${isNew ? '' : `<div class="acct-photo" style="margin-bottom:6px">${App.avatarHtml(x, 'avatar-lg')}<div><div class="small muted">${x.avatar ? 'Profile photo (set by the user)' : 'No profile photo – users add their own'}</div><button type="button" class="btn btn-ghost btn-sm" id="uf-photo">📷 ${x.avatar ? 'Change / remove photo' : 'Add photo for this user'}</button></div></div>`}
      ${isNew ? '' : `<div class="btn-row"><button type="button" class="btn btn-secondary btn-sm" id="uf-check">🔍 Check what ${esc(String(x.name || '').split(' ')[0])} sees (cluster → fields → tappers)</button></div>`}
      <div class="form-group"><label class="form-label">Role *</label><select class="form-input" id="uf-role">${roles.map((r2) => `<option value="${r2}" ${r2 === x.role ? 'selected' : ''}>${App.roleLabel(r2)}</option>`).join('')}</select><div class="form-hint" id="uf-role-help"></div></div>
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Full name *</label><input class="form-input" id="uf-name" value="${esc(x.name || '')}" placeholder="e.g. Juan Santos"></div>
        <div class="form-group"><label class="form-label">User ID * <span class="muted small">(what they type to sign in)</span></label><input class="form-input" id="uf-id" value="${esc(x.userId || '')}" ${isNew ? '' : 'disabled'} placeholder="e.g. SUP-C01" autocapitalize="characters"></div>
      </div>
      <div class="area-box"><div class="area-title">Area – what this person can see</div>
        <div id="uf-suggest"></div>
        <div class="form-group" data-area="all"><label class="check-chip big"><input type="checkbox" id="uf-all" ${isAllNow || (isNew && ['Administrator', 'Management'].includes(x.role || '')) ? 'checked' : ''}> All municipalities, clusters and fields</label></div>
        <div class="form-group" data-area="munis"><label class="form-label">Municipality</label>${checks('uf-munis', (lists.municipalities || []).map((m) => ({ key: m, label: m })), x.assignedMunicipalities)}</div>
        <div class="form-group" data-area="clusters"><label class="form-label">Cluster(s)</label>${checks('uf-clusters', (lists.clusters || []).map((c) => ({ key: c.key, label: c.value + (c.municipality ? ' · ' + c.municipality : '') })), x.assignedClusters)}</div>
        <div class="form-group" data-area="fields"><label class="form-label">Field codes <span class="muted small">(comma separated)</span></label><input class="form-input" id="uf-fields" value="${esc(isAllNow ? '' : (x.assignedFields || ''))}" placeholder="e.g. FCDA011, FCDA016"></div>
        <details class="small" id="uf-more"><summary>Other area options</summary><p class="muted small">You can combine municipality, clusters and field codes for special cases. Clear the boxes you don't need.</p></details>
      </div>
      <div class="form-grid">
        <div class="form-group" data-sup><label class="form-label">Reports to (supervisor)</label><select class="form-input" id="uf-sup"><option value="">— none —</option>${leaders.map((u) => `<option value="${esc(u.userId)}" ${u.userId === x.assignedSupervisor ? 'selected' : ''}>${esc(u.name)} (${esc(u.userId)}) · ${esc(App.roleLabel(u.role))}</option>`).join('')}${x.assignedSupervisor && !leaders.some((u) => u.userId === x.assignedSupervisor) ? `<option selected>${esc(x.assignedSupervisor)}</option>` : ''}</select></div>
        <div class="form-group"><label class="form-label">Email <span class="muted small">(optional – for discrepancy alerts)</span></label><input class="form-input" type="email" id="uf-email" value="${esc(x.email || '')}"></div>
        <div class="form-group"><label class="form-label">Mobile number <span class="muted small">(optional – for calls / SMS)</span></label><input class="form-input" id="uf-phone" inputmode="tel" placeholder="0917 123 4567" value="${esc(x.phone || '')}"></div>
        <div class="form-group"><label class="form-label">${isNew ? 'PIN *' : 'New PIN (leave blank to keep the current one)'}</label><div class="pin-row"><input class="form-input mono" id="uf-pin" inputmode="numeric" maxlength="8" value="${pin0}" placeholder="4–8 digits"><button type="button" class="btn btn-secondary btn-sm" id="uf-gen">🎲 New PIN</button></div></div>
        <div class="form-group"><label class="form-label">Status</label><select class="form-input" id="uf-active"><option value="1" ${x.isActive ? 'selected' : ''}>Active – can sign in</option><option value="0" ${x.isActive ? '' : 'selected'}>Deactivated – cannot sign in</option></select></div>
      </div><div class="form-error hidden" id="uf-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: isNew ? 'Register user' : 'Save changes', cls: 'btn-primary', onClick: async () => {
        const er = $('#uf-err');
        const role = $('#uf-role').value, help = ROLE_HELP[role] || {};
        const munis = picked('uf-munis'), clusters = picked('uf-clusters');
        const fields = role === 'Administrator' || ($('#uf-all').checked && help.area.includes('all')) ? 'ALL' : $('#uf-fields').value.split(',').map((v) => v.trim()).filter(Boolean).join(',');
        const pin = $('#uf-pin').value.trim();
        const fail = (m) => { er.textContent = m; er.classList.remove('hidden'); return false; };
        if (!$('#uf-name').value.trim()) return fail('Enter the full name');
        if (!$('#uf-id').value.trim()) return fail('Enter a user ID');
        if (help.need === 'munis' && !munis) return fail('Tick the municipality this Harvest Officer is responsible for');
        if (help.need === 'clusters' && !clusters && !fields) return fail('Tick the cluster(s) this Supervisor is responsible for');
        if (pin && !/^\d{4,8}$/.test(pin)) return fail('PIN must be 4–8 digits');
        const user = { userId: isNew ? $('#uf-id').value.trim().toUpperCase().replace(/\s+/g, '') : x.userId, name: $('#uf-name').value.trim(), role, assignedFields: fields, assignedClusters: clusters, assignedMunicipalities: munis, assignedSupervisor: $('#uf-sup').value.trim(), email: $('#uf-email').value.trim(), phone: $('#uf-phone').value.trim(), pin, isActive: $('#uf-active').value === '1' };
        try { await HarvestAPI.call('saveUser', { user: Object.assign({ isNew }, user) }); }
        catch (e) { return fail(e.message); }
        done();
        if (pin) handover(user, isNew);
        else toast('Changes saved', 'success');
      } }] });
    const applyRole = () => {
      const role = $('#uf-role').value, help = ROLE_HELP[role] || { area: ['fields'] };
      $('#uf-role-help').textContent = help.text || '';
      const allOn = help.area.includes('all') && $('#uf-all').checked;
      $$('[data-area]').forEach((el) => {
        const k = el.dataset.area;
        const show = help.area.includes(k) && (k === 'all' || !allOn);
        el.classList.toggle('hidden', !show && !el.dataset.forced);
      });
      $('[data-sup]').classList.toggle('hidden', !help.sup);
    };
    $('#uf-role').onchange = () => { if ($('#uf-role').value === 'Administrator') $('#uf-all').checked = true; applyRole(); };
    $('#uf-all').onchange = applyRole;
    $('#uf-more').addEventListener('toggle', () => { $$('[data-area]').forEach((el) => { if (el.dataset.area !== 'all') { el.dataset.forced = $('#uf-more').open ? '1' : ''; } }); applyRole(); });
    $('#uf-gen').onclick = () => { $('#uf-pin').value = genPin(); };
    if ($('#uf-check')) $('#uf-check').onclick = () => checkArea(x.userId);
    if ($('#uf-photo')) $('#uf-photo').onclick = () => App.photoDialog(x, (av) => { x.avatar = av; done(); });
    // fields that make up whole clusters → offer to assign the cluster instead (new fields in that cluster are then included automatically)
    const suggest = () => {
      const box = $('#uf-suggest'); if (!box) return;
      const fl = $('#uf-fields').value.split(',').map((v) => v.trim().toUpperCase()).filter(Boolean);
      if (!fl.length || fl.includes('ALL')) { box.innerHTML = ''; return; }
      const fields = App.mdList('fieldCodes'), cls = lists.clusters || [];
      const clOf = (f) => cls.find((c) => [c.key, c.value].map((v) => String(v).toUpperCase()).includes(String(f.parent || '').toUpperCase()));
      const whole = cls.filter((c) => { const fs = fields.filter((f) => clOf(f) === c); return fs.length && fs.every((f) => fl.includes(f.key.toUpperCase())); });
      if (!whole.length) { box.innerHTML = ''; return; }
      const covered = fields.filter((f) => whole.includes(clOf(f))).map((f) => f.key.toUpperCase());
      box.innerHTML = `<div class="banner banner-info small">These ${covered.filter((k) => fl.includes(k)).length} field codes are all of <b>${esc(whole.map((c) => c.value).join(', '))}</b>. Assign the cluster instead – new fields added to it later are included automatically.
        <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" id="uf-use-cl">Use ${esc(whole.map((c) => c.value).join(', '))} instead</button></div></div>`;
      $('#uf-use-cl').onclick = () => {
        whole.forEach((c) => { const i = document.querySelector('#uf-clusters input[value="' + CSS.escape(c.key) + '"]'); if (i) i.checked = true; });
        $('#uf-fields').value = fl.filter((k) => !covered.includes(k)).join(', ');
        box.innerHTML = '<div class="banner banner-ok small">✓ Cluster ticked and field list cleared. Tap <b>Save changes</b> to keep it.</div>';
      };
    };
    suggest(); $('#uf-fields').addEventListener('input', suggest);
    // existing users: open "other options" automatically if they use a combination not typical for their role
    if (!isNew) { const help = ROLE_HELP[x.role] || { area: [] }; const used = { munis: !!x.assignedMunicipalities, clusters: !!x.assignedClusters, fields: !!x.assignedFields && !isAllNow }; if (Object.keys(used).some((k) => used[k] && !help.area.includes(k))) $('#uf-more').open = true; }
    if (isNew && ['Administrator', 'Management'].includes(x.role)) $('#uf-all').checked = true;
    applyRole();
    if (isNew) setTimeout(() => $('#uf-name').focus(), 50);
  }
  async function handover(user, isNew) {
    const api = await HarvestDB.getConfig('gasUrl');
    const link = location.origin + location.pathname + (api ? '?api=' + encodeURIComponent(api) : '');
    const text = `Harvest OMS ${isNew ? 'account' : 'PIN update'} for ${user.name}\nUser ID: ${user.userId}\nPIN: ${user.pin}\nOpen the app (first time, while online): ${link}`;
    modal({ title: isNew ? '✓ User registered' : '✓ PIN changed', body: `
      <p>Give these to <b>${esc(user.name)}</b> (${esc(App.roleLabel(user.role))}). The PIN is not shown again.</p>
      <div class="handover"><div><span>User ID</span><b class="mono">${esc(user.userId)}</b></div><div><span>PIN</span><b class="mono">${esc(user.pin)}</b></div></div>
      <p class="small muted">Setup link – opens the app already connected to your backend. They must open it and sign in once while online; after that it also works offline.</p>
      <div class="mono tiny break link-box">${esc(link)}</div>`,
      actions: [{ label: 'Close' }, { label: '📋 Copy details', cls: 'btn-primary', onClick: async () => {
        try { await navigator.clipboard.writeText(text); toast('Copied – paste it into a message', 'success'); }
        catch (e) { toast('Copy not allowed here – write the details down', 'warn'); }
        return false;
      } }] });
  }
  function mdModal(x, done) {
    modal({ title: (x.key ? 'Edit ' : 'Add ') + x.category, body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">Key (stored value) *</label><input class="form-input" id="mf-key" value="${esc(x.key || '')}" ${x.key ? 'disabled' : ''}></div>
      <div class="form-group"><label class="form-label">Label (shown)</label><input class="form-input" id="mf-val" value="${esc(x.value || '')}"></div>
      <div class="form-group"><label class="form-label">Parent</label><input class="form-input" id="mf-parent" value="${esc(x.parent || '')}"></div>
      <div class="form-group"><label class="form-label">Sort order</label><input class="form-input" type="number" id="mf-order" value="${esc(x.sortOrder || 0)}"></div>
      <div class="form-group"><label class="form-label">Active</label><select class="form-input" id="mf-active"><option value="1">Active</option><option value="0">Deactivated</option></select></div></div><div class="form-error hidden" id="mf-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
        try { await HarvestAPI.call('saveMasterData', { item: { category: x.category, key: $('#mf-key').value.trim(), value: $('#mf-val').value.trim(), parent: $('#mf-parent').value.trim(), sortOrder: Number($('#mf-order').value), isActive: $('#mf-active').value === '1' } }); toast('Saved', 'success'); done(); }
        catch (e) { const er = $('#mf-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] });
  }
  function dsModal(x, done) {
    modal({ title: x.sourceId ? 'Edit data source' : 'Add a Google Sheet', wide: true, body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">Type</label><select class="form-input" id="ds-type"><option value="sap" ${x.type !== 'billing' ? 'selected' : ''}>sap – sap production</option><option value="billing" ${x.type === 'billing' ? 'selected' : ''}>billing – billing / payroll</option></select></div>
      <div class="form-group"><label class="form-label">Name</label><input class="form-input" id="ds-name" value="${esc(x.name || '')}" placeholder="e.g. Sap data 2026"></div>
      <div class="form-group span-2"><label class="form-label">Spreadsheet link or ID *</label><input class="form-input" id="ds-id" value="${esc(x.spreadsheetId || '')}" placeholder="https://docs.google.com/spreadsheets/d/…/edit"></div>
      <div class="form-group"><label class="form-label">Tab name (blank = first tab)</label><input class="form-input" id="ds-tab" value="${esc(x.tabName || '')}"></div>
      <div class="form-group"><label class="form-label">Date column</label><input class="form-input" id="ds-date" value="${esc(x.dateColumn || 'harvest_date')}"><div class="form-hint">Billing summaries without a date use the Cut-off / Week No. automatically.</div></div>
      <div class="form-group"><label class="form-label">Date order</label><select class="form-input" id="ds-order"><option ${x.dateOrder !== 'MDY' ? 'selected' : ''}>DMY</option><option ${x.dateOrder === 'MDY' ? 'selected' : ''}>MDY</option></select></div>
      <div class="form-group"><label class="form-label">Quantity column (blank = auto)</label><input class="form-input" id="ds-qty" value="${esc(x.qtyColumn || '')}"></div>
      <div class="form-group"><label class="form-label">kg per liter (only if quantity is liters)</label><input class="form-input" type="number" step="0.001" id="ds-kgl" value="${esc(x.kgPerLiter || '')}"></div>
      <div class="form-group"><label class="form-label">Status</label><select class="form-input" id="ds-active"><option value="1">Active</option><option value="0" ${x.isActive === false ? 'selected' : ''}>Inactive</option></select></div>
      </div><div id="ds-test" class="small"></div><div class="form-error hidden" id="ds-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Test sheet', cls: 'btn-secondary', onClick: async () => {
        const out = $('#ds-test'); out.innerHTML = 'Reading sheet…';
        try {
          const t = await HarvestAPI.call('testDataSource', { source: val() }, { timeout: 60000 });
          const m = t.data ? t.data.meta : t.meta, sample = t.data ? t.data.sample : t.sample;
          out.innerHTML = `<div class="banner banner-info small"><b>✓ ${m.rowsRead} rows read</b>${m.rowsSkipped ? `, ${m.rowsSkipped} skipped` : ''} · header row ${m.headerRow} · ${esc(m.firstDate)} → ${esc(m.latestDate)}<br>Quantity: <b>${esc(m.qtyHeader)}</b> (${esc(m.unit)}) · Field: <b>${esc(m.fieldHeader)}</b> · Cluster: <b>${esc(m.clusterHeader || '—')}</b> · Date: <b>${esc(m.periodFrom || m.dateHeader)}</b>${m.sapPayHeader ? ` · Sap payable: <b>${esc(m.sapPayHeader)}</b>` : ''}${m.amountHeader ? ` · Total: <b>${esc(m.amountHeader)}</b>` : ''}${m.schemeHeader ? ` · Scheme: <b>${esc(m.schemeHeader)}</b>` : ''}</div>
            <div class="table-wrap"><table class="table tiny"><tr>${Object.keys(sample[0] || {}).map((k) => `<th>${esc(k)}</th>`).join('')}</tr>${sample.map((r2) => `<tr>${Object.values(r2).map((v) => `<td>${esc(v === null ? '' : v)}</td>`).join('')}</tr>`).join('')}</table></div>`;
        } catch (e) { out.innerHTML = `<span class="text-err">✗ ${esc(e.message)}</span>`; }
        return false;
      } }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
        try { await HarvestAPI.call('saveDataSource', { source: val() }); toast('Data source saved', 'success'); done(); }
        catch (e) { const er = $('#ds-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] });
    const val = () => ({ sourceId: x.sourceId, type: $('#ds-type').value, name: $('#ds-name').value.trim(), spreadsheetId: $('#ds-id').value.trim(), tabName: $('#ds-tab').value.trim(), dateColumn: $('#ds-date').value.trim(), dateOrder: $('#ds-order').value, qtyColumn: $('#ds-qty').value.trim(), kgPerLiter: $('#ds-kgl').value, isActive: $('#ds-active').value === '1' });
  }
  function ruleModal(r, done) {
    const numFields = (t) => (F().DEFS[t] ? F().DEFS[t].fields.concat(F().DEFS[t].lineFields || []).filter((f) => f.type === 'number') : []);
    const t0 = r.formType || 'operational_palm';
    modal({ title: r.ruleId ? 'Edit rule ' + r.ruleId : 'Add validation rule', body: `<div class="form-grid">
      <div class="form-group"><label class="form-label">Report</label><select class="form-input" id="rf-type">${Object.values(F().DEFS).filter((d) => numFields(d.type).length).map((d) => `<option value="${d.type}" ${d.type === t0 ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Field</label><select class="form-input" id="rf-field"></select></div>
      <div class="form-group"><label class="form-label">Rule type</label><select class="form-input" id="rf-rtype">${['compare_abs', 'compare_pct', 'max'].map((x) => `<option ${x === r.ruleType ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Threshold</label><input class="form-input" type="number" step="any" id="rf-th" value="${esc(r.threshold ?? 0)}"></div>
      <div class="form-group"><label class="form-label">Category</label><select class="form-input" id="rf-cat">${DISC_CATS.map((c) => `<option ${c === r.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Active</label><select class="form-input" id="rf-active"><option value="1">Active</option><option value="0">Disabled</option></select></div>
      <div class="form-group span-2"><label class="form-label">Description</label><input class="form-input" id="rf-desc" value="${esc(r.description || '')}"></div></div><div class="form-error hidden" id="rf-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
        try { await HarvestAPI.call('saveValidationRule', { rule: { ruleId: r.ruleId, formType: $('#rf-type').value, fieldName: $('#rf-field').value, ruleType: $('#rf-rtype').value, threshold: Number($('#rf-th').value), category: $('#rf-cat').value, isActive: $('#rf-active').value === '1', description: $('#rf-desc').value } }); toast('Rule saved', 'success'); done(); }
        catch (e) { const er = $('#rf-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] });
    const fill = () => { $('#rf-field').innerHTML = numFields($('#rf-type').value).map((f) => `<option value="${f.name}" ${f.name === r.fieldName ? 'selected' : ''}>${esc(f.label)}</option>`).join(''); };
    $('#rf-type').onchange = fill; fill();
  }
})();
