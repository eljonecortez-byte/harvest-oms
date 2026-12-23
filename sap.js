/**
 * Harvest OMS – Sap Production (sap.js)
 * Reads aggregated sap data from the backend (which reads your sap Google Sheet),
 * shows target progress, trend charts (sap vs target, operational palms, sap per palm),
 * a summary by municipality / cluster / field / area / tapper and a yield ranking.
 * Charts are plain SVG (no library) so they work offline from the cache.
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, fmtDateTime, timeAgo } = App;

  // Validated two-colour palette (light surface): actual = green, target = gold (dashed = secondary encoding)
  const C = { actual: '#2A9D6A', target: '#B7791F', grid: '#ECE7DA', axis: '#7A8A80', text: '#15241C', palms: '#2A9D6A' };

  const state = { preset: 'month', from: '', to: '', filters: {}, groupBy: 'field', rankBy: 'kgPerPalm', sort: { key: 'kg', dir: -1 }, last: null, q: { f: {}, gran: '' } };

  // ---------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function presetRange(p) {
    const t = new Date(); const today = iso(t);
    if (p === 'today') return [today, today];
    if (p === 'week') { const d = new Date(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [iso(d), today]; }
    if (p === 'month') return [today.slice(0, 8) + '01', today];
    if (p === 'last30') { const d = new Date(t); d.setDate(d.getDate() - 29); return [iso(d), today]; }
    if (p === 'year') return [today.slice(0, 5) + '01-01', today];
    return [state.from || today.slice(0, 8) + '01', state.to || today];
  }
  const num = (v, dp) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: dp || 0, maximumFractionDigits: dp === undefined ? 0 : dp }));
  const U = () => (state.last && state.last.unit) || 'kg';
  function statusOf(pct) {
    if (pct === null || pct === undefined) return { cls: 'st-none', icon: '○', label: 'No target set' };
    if (pct >= 100) return { cls: 'st-good', icon: '✓', label: 'On target' };
    if (pct >= 85) return { cls: 'st-warn', icon: '!', label: 'Slightly behind' };
    return { cls: 'st-bad', icon: '▼', label: 'Behind target' };
  }
  function shortLabel(s, gran) {
    if (gran === 'day') { const d = new Date(s.period + 'T00:00:00'); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
    if (gran === 'month') return new Date(s.period + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
    return s.label.split(' ')[0];
  }
  function niceMax(v) {
    if (!v || v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  // ---------------------------------------------------------------------------
  // SVG charts (one y-axis each; small multiples share the x positions)
  // ---------------------------------------------------------------------------
  const tip = (() => { let el; return () => { if (!el) { el = document.createElement('div'); el.className = 'chart-tip'; document.body.appendChild(el); } return el; }; })();
  function tooltipHtml(s, gran) {
    const unit = U();
    const pct = s.target ? Math.round(s.kg / s.target * 100) : null;
    const row = (color, dash, val, label) => `<div class="tip-row"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="${color}" stroke-width="3" ${dash ? 'stroke-dasharray="4 3"' : ''}/></svg><b>${val}</b><span>${label}</span></div>`;
    return `<div class="tip-head">${esc(gran === 'day' ? new Date(s.period + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : s.from + ' → ' + s.to)}</div>
      ${row(C.actual, false, num(s.kg, 1) + ' ' + unit, 'sap collected')}
      ${row(C.target, true, s.target ? num(s.target, 1) + ' ' + unit : '—', 'target' + (pct !== null ? ` · ${pct}%` : ''))}
      <div class="tip-row plain"><b>${num(s.operationalPalms)}</b><span>operational palms</span></div>
      <div class="tip-row plain"><b>${s.kgPerPalmPerDay !== null ? num(s.kgPerPalmPerDay, 3) + ' ' + unit : '—'}</b><span>sap per palm per day</span></div>`;
  }
  function attachHover(svg, series, gran, layout) {
    const t = tip();
    const hl = svg.querySelector('.hover-line');
    const move = (e) => {
      const r = svg.getBoundingClientRect();
      const x = (e.clientX - r.left) * (layout.W / r.width) - layout.ml;
      const i = Math.max(0, Math.min(series.length - 1, Math.floor(x / layout.band)));
      const s = series[i];
      if (!s) return;
      const cx = layout.ml + layout.band * i + layout.band / 2;
      hl.setAttribute('x1', cx); hl.setAttribute('x2', cx); hl.style.opacity = 1;
      $$('.bar', svg).forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i));
      t.innerHTML = tooltipHtml(s, gran);
      t.style.display = 'block';
      const tw = t.offsetWidth, th = t.offsetHeight;
      let left = e.clientX + 14, top = e.clientY - th - 10;
      if (left + tw > window.innerWidth - 8) left = e.clientX - tw - 14;
      if (top < 8) top = e.clientY + 14;
      t.style.left = left + 'px'; t.style.top = top + 'px';
    };
    const leave = () => { t.style.display = 'none'; hl.style.opacity = 0; $$('.bar', svg).forEach((b) => b.classList.remove('dim')); };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', leave);
  }
  function frame(container, height) {
    const W = Math.max(300, Math.round(container.clientWidth || 600));
    return { W, H: height, ml: 52, mr: 64, mt: 22, mb: 26 };
  }
  function axes(L, max, fmt, series, gran) {
    const plotH = L.H - L.mt - L.mb;
    let g = '';
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const y = L.mt + plotH * (1 - f);
      g += `<line x1="${L.ml}" x2="${L.W - L.mr}" y1="${y}" y2="${y}" stroke="${C.grid}" stroke-width="1"/>`;
      if (f % 0.5 === 0) g += `<text x="${L.ml - 8}" y="${y + 4}" text-anchor="end" class="ax">${fmt(max * f)}</text>`;
    });
    const step = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor((L.W - L.ml - L.mr) / 70))));
    series.forEach((s, i) => { if (i % step === 0) g += `<text x="${L.ml + L.band * i + L.band / 2}" y="${L.H - 8}" text-anchor="middle" class="ax">${esc(shortLabel(s, gran))}</text>`; });
    return g;
  }
  function yPos(L, max, v) { return L.mt + (L.H - L.mt - L.mb) * (1 - v / max); }

  function barTargetChart(container, series, gran) {
    const L = frame(container, 230);
    L.band = (L.W - L.ml - L.mr) / Math.max(1, series.length);
    const max = niceMax(Math.max(...series.map((s) => Math.max(s.kg || 0, s.target || 0)), 1) * 1.08);
    const bw = Math.max(1, L.band - 2);
    let bars = '';
    series.forEach((s, i) => {
      if (!s.kg) return;
      const x = L.ml + L.band * i + (L.band - bw) / 2, y = yPos(L, max, s.kg), base = yPos(L, max, 0), h = base - y, r = Math.min(4, bw / 2, h);
      bars += `<path class="bar" data-i="${i}" fill="${C.actual}" d="M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${base} Z"/>`;
    });
    let path = '', started = false, lastPt = null;
    series.forEach((s, i) => {
      if (s.target === null) { started = false; return; }
      const x = L.ml + L.band * i + L.band / 2, y = yPos(L, max, s.target);
      path += (started ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1) + ' ';
      started = true; lastPt = [x, y];
    });
    const unit = U();
    container.innerHTML = `<svg viewBox="0 0 ${L.W} ${L.H}" width="100%" height="${L.H}" class="chart" role="img" aria-label="Sap collected per ${gran} compared with target">
      ${axes(L, max, (v) => num(v), series, gran)}
      ${bars}
      ${path ? `<path d="${path}" fill="none" stroke="${C.target}" stroke-width="2" stroke-dasharray="6 4" stroke-linejoin="round"/>` : ''}
      ${lastPt ? `<text x="${lastPt[0] + 6}" y="${lastPt[1] + 4}" class="dl">Target</text>` : ''}
      <line class="hover-line" x1="0" x2="0" y1="${L.mt}" y2="${L.H - L.mb}" stroke="${C.axis}" stroke-width="1" style="opacity:0"/>
      <text x="${L.ml - 8}" y="11" text-anchor="end" class="ax unit">${unit}</text>
    </svg>`;
    attachHover($('svg', container), series, gran, L);
  }
  function lineChart(container, series, gran, key, fmt, label) {
    const L = frame(container, 150);
    L.band = (L.W - L.ml - L.mr) / Math.max(1, series.length);
    const vals = series.map((s) => s[key]).filter((v) => v !== null && v !== undefined);
    if (!vals.length) { container.innerHTML = `<p class="muted small chart-empty">No ${esc(label)} data for this range.</p>`; return; }
    const max = niceMax(Math.max(...vals) * 1.1);
    let d = '', on = false, last = null;
    series.forEach((s, i) => {
      const v = s[key];
      if (v === null || v === undefined) { on = false; return; }
      const x = L.ml + L.band * i + L.band / 2, y = yPos(L, max, v);
      d += (on ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1) + ' '; on = true; last = [x, y, v];
    });
    container.innerHTML = `<svg viewBox="0 0 ${L.W} ${L.H}" width="100%" height="${L.H}" class="chart" role="img" aria-label="${esc(label)} per ${gran}">
      ${axes(L, max, fmt, series, gran)}
      <path d="${d}" fill="none" stroke="${C.palms}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${last ? `<circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${C.palms}" stroke="#fff" stroke-width="2"/><text x="${last[0] + 8}" y="${last[1] + 4}" class="dl">${esc(fmt(last[2]))}</text>` : ''}
      <line class="hover-line" x1="0" x2="0" y1="${L.mt}" y2="${L.H - L.mb}" stroke="${C.axis}" stroke-width="1" style="opacity:0"/>
    </svg>`;
    attachHover($('svg', container), series, gran, L);
  }


  // ---------------------------------------------------------------------------
  // Quality: Brix / pH chips, sap-per-day bars, Brix + pH over time
  // ---------------------------------------------------------------------------
  const QC = { brix: '#D9961A', ph: '#2F6FB5' };
  function qChip(v, kind, L, dp) {
    if (v === null || v === undefined || isNaN(v)) return '<span class="muted">—</span>';
    L = L || { brixLow: 14, brixHigh: 16, brixWarn: 13, phWarn: 6.3, phSour: 6 };
    const c = kind === 'brix' ? (v >= L.brixLow ? 'q-g' : v >= L.brixWarn ? 'q-y' : 'q-r') : (v >= L.phWarn ? 'q-g' : v >= L.phSour ? 'q-y' : 'q-r');
    return `<span class="q-chip ${c}">${num(v, dp)}</span>`;
  }
  function perDayChart(container, series, gran, avg, unit) {
    if (!container) return;
    const W = Math.max(300, Math.round(container.clientWidth || 600)), H = 190, ml = 48, mr = 12, mt = 18, mb = 26;
    const vals = series.map((s) => (gran === 'day' ? s.kg : s.avgPerDay) || 0), mx = niceMax(Math.max(1, ...vals, avg || 0) * 1.1);
    const bw = (W - ml - mr) / Math.max(1, series.length), y = (v) => mt + (H - mt - mb) * (1 - v / mx);
    const step = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor((W - ml - mr) / 60))));
    let g = [0, 0.5, 1].map((f) => `<line x1="${ml}" x2="${W - mr}" y1="${y(mx * f)}" y2="${y(mx * f)}" stroke="${C.grid}"/><text x="${ml - 6}" y="${y(mx * f) + 4}" text-anchor="end" class="ax">${num(mx * f)}</text>`).join('');
    series.forEach((s, i) => { const v = vals[i]; if (v) g += `<rect x="${(ml + bw * i + bw * 0.15).toFixed(1)}" y="${y(v).toFixed(1)}" width="${Math.max(2, bw * 0.7).toFixed(1)}" height="${(H - mb - y(v)).toFixed(1)}" rx="2" fill="${C.actual}"><title>${esc(s.label)}: ${num(v, 1)} ${unit}${gran === 'day' ? '' : '/day (average)'}</title></rect>`;
      if (i % step === 0) g += `<text x="${ml + bw * i + bw / 2}" y="${H - 8}" text-anchor="middle" class="ax">${esc(shortLabel(s, gran))}</text>`; });
    if (avg) g += `<line x1="${ml}" x2="${W - mr}" y1="${y(avg)}" y2="${y(avg)}" stroke="#1B4332" stroke-width="2" stroke-dasharray="6 4"/><text x="${W - mr}" y="${y(avg) - 6}" text-anchor="end" class="dl">average ${num(avg, 1)} ${unit}/day</text>`;
    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="chart">${g}</svg>`;
  }
  function qualityChart(container, q) {
    if (!container) return;
    const S = q.series, L = q.limits, has = (k) => S.some((s) => s[k] !== null && s[k] !== undefined);
    if (!has('brix') && !has('ph')) { container.innerHTML = '<p class="muted small chart-empty">No Brix or pH readings for this selection.</p>'; return; }
    const W = Math.max(320, Math.round(container.clientWidth || 700)), H = 270, ml = 44, mr = 48, mt = 24, mb = 28;
    const pick = (ks) => S.flatMap((s) => ks.map((k) => s[k])).filter((v) => v !== null && v !== undefined);
    const bv = pick(['brix', 'cBrix']).concat([L.brixWarn, L.brixHigh]), pv = pick(['ph', 'cPh']).concat(pick(['ph']).length ? [] : [L.phSour]);
    const bLo = Math.floor(Math.min(...bv) - 0.5), bHi = Math.ceil(Math.max(...bv) + 0.5);
    let pLo = Math.min(...pv), pHi = Math.max(...pv); const pad = Math.max(0.2, (pHi - pLo) * 0.25); pLo = Math.floor((pLo - pad) * 10) / 10; pHi = Math.ceil((pHi + pad) * 10) / 10;
    const bw = (W - ml - mr) / Math.max(1, S.length), x = (i) => ml + bw * i + bw / 2;
    const yb = (v) => mt + (H - mt - mb) * (1 - (v - bLo) / (bHi - bLo)), yp = (v) => mt + (H - mt - mb) * (1 - (v - pLo) / (pHi - pLo));
    const path = (k, yf) => { let d = '', on = false; S.forEach((s, i) => { const v = s[k]; if (v === null || v === undefined) { on = false; return; } d += (on ? 'L' : 'M') + x(i).toFixed(1) + ',' + yf(v).toFixed(1) + ' '; on = true; }); return d; };
    let g = '';
    const gy1 = Math.max(mt, yb(Math.min(L.brixHigh, bHi))), gy2 = Math.min(H - mb, yb(Math.max(L.brixLow, bLo)));
    if (gy2 > gy1) g += `<rect x="${ml}" y="${gy1}" width="${W - ml - mr}" height="${gy2 - gy1}" fill="#E3F2E9" opacity=".6"/>`;
    for (let i = 0; i <= 4; i++) { const bvv = bLo + (bHi - bLo) * i / 4, pvv = pLo + (pHi - pLo) * i / 4, yy = yb(bvv);
      g += `<line x1="${ml}" x2="${W - mr}" y1="${yy}" y2="${yy}" stroke="${C.grid}"/><text x="${ml - 6}" y="${yy + 4}" text-anchor="end" class="ax" fill="${QC.brix}">${num(bvv, 1)}</text><text x="${W - mr + 6}" y="${yb(bLo + (bHi - bLo) * i / 4) + 4}" class="ax" fill="${QC.ph}">${num(pvv, 1)}</text>`; }
    if (L.phSour >= pLo && L.phSour <= pHi) g += `<line x1="${ml}" x2="${W - mr}" y1="${yp(L.phSour)}" y2="${yp(L.phSour)}" stroke="#C0392B" stroke-dasharray="5 4"/><text x="${ml + 6}" y="${yp(L.phSour) + 14}" class="ax" fill="#C0392B">pH ${num(L.phSour, 1)} – sap turning sour</text>`;
    const step = Math.max(1, Math.ceil(S.length / Math.max(2, Math.floor((W - ml - mr) / 64))));
    S.forEach((s, i) => { if (i % step === 0) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(q.range.granularity === 'day' ? s.period.slice(5) : s.label)}</text>`; });
    g += `<text x="${ml - 6}" y="12" text-anchor="end" class="ax" fill="${QC.brix}" font-weight="700">Brix</text><text x="${W - mr + 6}" y="12" class="ax" fill="${QC.ph}" font-weight="700">pH</text>`;
    if (q.compare) g += `<path d="${path('cBrix', yb)}" fill="none" stroke="${QC.brix}" stroke-opacity=".4" stroke-width="2" stroke-dasharray="5 4"/><path d="${path('cPh', yp)}" fill="none" stroke="${QC.ph}" stroke-opacity=".4" stroke-width="2" stroke-dasharray="5 4"/>`;
    g += `<path d="${path('brix', yb)}" fill="none" stroke="${QC.brix}" stroke-width="2.5" stroke-linejoin="round"/><path d="${path('ph', yp)}" fill="none" stroke="${QC.ph}" stroke-width="2.5" stroke-linejoin="round"/>`;
    S.forEach((s, i) => { const t = `${s.label}: Brix ${s.brix === null ? '—' : num(s.brix, 1)} · pH ${s.ph === null ? '—' : num(s.ph, 2)}${q.compare ? ` (${q.compare.label}: Brix ${s.cBrix === null ? '—' : num(s.cBrix, 1)} · pH ${s.cPh === null ? '—' : num(s.cPh, 2)})` : ''}`;
      g += `<rect x="${ml + bw * i}" y="${mt}" width="${bw}" height="${H - mt - mb}" fill="transparent"><title>${esc(t)}</title></rect>`;
      if (S.length <= 45) { if (s.brix !== null) g += `<circle cx="${x(i)}" cy="${yb(s.brix)}" r="2.6" fill="${QC.brix}"/>`; if (s.ph !== null) g += `<circle cx="${x(i)}" cy="${yp(s.ph)}" r="2.6" fill="${QC.ph}"/>`; } });
    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="chart" role="img" aria-label="Brix and pH over time">${g}</svg>`;
  }
  async function loadQuality(body, d) {
    const card = $('#sq-card', body); if (!card) return;
    const Q = state.q;
    const q = { dateFrom: d.range.from, dateTo: d.range.to, filters: Q.f, granularity: Q.gran || d.range.granularity };
    $$('[data-qg]', card).forEach((b) => { b.classList.toggle('active', b.dataset.qg === q.granularity); b.onclick = () => { Q.gran = b.dataset.qg; loadQuality(body, d); }; });
    const key = 'sapQ:' + JSON.stringify(q);
    let r = null;
    if (navigator.onLine) { try { r = await HarvestAPI.call('getSapQuality', q, { timeout: 60000 }); await HarvestDB.setConfig(key, r); } catch (e) { r = await HarvestDB.getConfig(key, null); if (!r) { $('#ch-quality', card).innerHTML = `<p class="text-err small">${esc(e.message)}</p>`; return; } } }
    else r = await HarvestDB.getConfig(key, null);
    if (!r || !card.isConnected) { if (card.isConnected) $('#ch-quality', card).innerHTML = '<p class="muted small">Offline – not loaded on this device before.</p>'; return; }
    state.qLast = r;
    const o = r.options, f = Q.f, L = r.limits;
    const sel = (k, list, label) => `<label class="mini-label">${label}<select class="form-input" data-qf="${k}"><option value="">All</option>${list.map((x) => `<option ${f[k] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    $('#sq-filters', card).innerHTML = sel('municipality', o.municipalities, 'Municipality') + sel('cluster', o.clusters, 'Cluster') + sel('fieldCode', o.fields, 'Field code') + sel('tapper', o.tappers, 'Tapper') + (Object.keys(f).some((k) => f[k]) ? '<button class="btn btn-ghost btn-sm" data-qclear>✕ Clear</button>' : '');
    $$('[data-qf]', card).forEach((s) => s.onchange = () => { const k = s.dataset.qf; f[k] = s.value || undefined;
      const order = ['municipality', 'cluster', 'fieldCode', 'tapper']; order.slice(order.indexOf(k) + 1).forEach((x) => { delete f[x]; }); loadQuality(body, d); });
    const cl = $('[data-qclear]', card); if (cl) cl.onclick = () => { Q.f = {}; loadQuality(body, d); };
    const sm = r.summary, cs = r.compare && r.compare.summary;
    const sel0 = f.tapper || f.fieldCode || f.cluster || f.municipality || 'All your areas';
    $('#sq-note', card).textContent = `${sel0} · average per ${r.range.granularity} (weighted by ${d.unit}). Green band = good Brix (${num(L.brixLow, 1)} – ${num(L.brixHigh, 1)} °Bx). Red dashed line = pH ${num(L.phSour, 1)}.`;
    $('#sq-strip', card).innerHTML = `<div><span>Avg Brix</span><b>${qChip(sm.avgBrix, 'brix', L, 1)}</b><small>${sm.brixMin !== null ? `range ${num(sm.brixMin, 1)} – ${num(sm.brixMax, 1)}` : 'no readings'}</small></div>
      <div><span>Avg pH</span><b>${qChip(sm.avgPh, 'ph', L, 2)}</b><small>${sm.phMin !== null ? `lowest ${num(sm.phMin, 2)} on ${esc(App.fmtDate(sm.phMinDate))}` : 'no readings'}</small></div>
      <div><span>Days below pH ${num(L.phSour, 1)}</span><b>${sm.daysPhBelow6}</b><small>of ${sm.daysWithPh} day(s) with pH</small></div>
      <div><span>Readings</span><b>${num(Math.max(sm.readingsBrix, sm.readingsPh))}</b><small>Brix ${num(sm.readingsBrix)} · pH ${num(sm.readingsPh)} · ${num(sm.kg, 1)} ${d.unit}</small></div>
      <div><span>Compared with</span><b>${r.compare ? esc(r.compare.label) : '—'}</b><small>${cs ? `Brix ${num(cs.avgBrix, 1)} · pH ${num(cs.avgPh, 2)}` : 'pick an area to compare'}</small></div>`;
    $('#sq-legend', card).innerHTML = `<span><i class="lg-line" style="border-color:${QC.brix}"></i>Brix – ${esc(sel0)} (left)</span><span><i class="lg-line" style="border-color:${QC.ph}"></i>pH – ${esc(sel0)} (right)</span>${r.compare ? `<span><i class="lg-line dashed" style="border-color:${QC.brix};opacity:.5"></i>Brix – ${esc(r.compare.label)}</span><span><i class="lg-line dashed" style="border-color:${QC.ph};opacity:.5"></i>pH – ${esc(r.compare.label)}</span>` : ''}`;
    const lb = $('#sq-limits-btn', card); lb.innerHTML = r.canEditLimits ? '<button class="btn btn-ghost btn-sm" data-qlim>⚙ Quality limits</button>' : '';
    if (r.canEditLimits) $('[data-qlim]', card).onclick = () => limitsModal(L);
    qualityChart($('#ch-quality', card), r);
  }
  function limitsModal(L) {
    const inp = (k, l) => `<label class="form-group"><span class="form-label">${l}</span><input class="form-input" type="number" step="0.1" data-lim="${k}" value="${L[k]}"></label>`;
    modal({ title: '⚙ Sap quality limits', body: `<p class="small muted">Used for the green / yellow / red chips and the lines on the Brix and pH chart.</p><div class="form-grid">${inp('brixLow', 'Good Brix from (°Bx)')}${inp('brixHigh', 'Good Brix up to (°Bx)')}${inp('brixWarn', 'Brix warning below (°Bx) – red under it')}${inp('phWarn', 'pH warning below (yellow)')}${inp('phSour', 'pH sour below (red, dashed line)')}</div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (close, el) => {
        const limits = {}; $$('[data-lim]', el).forEach((i) => { limits[i.dataset.lim] = i.value; });
        try { await HarvestAPI.call('saveSapQuality', { limits }); toast('Quality limits saved', 'success'); App.render(); } catch (e) { toast(e.message, 'error', 6000); return false; }
      } }] });
  }

  // ---------------------------------------------------------------------------
  // Page
  // ---------------------------------------------------------------------------
  App.routes['sap-production'] = async (arg, isCurrent) => {
    if (!App.perms.sap) return '<div class="card"><h3>Sap production is not available for your role</h3></div>';
    const [from, to] = presetRange(state.preset);
    state.from = from; state.to = to;
    const opts = (state.last && state.last.filterOptions) || { municipalities: [], clusters: [], fields: [], areas: [] };
    const sel = (key, list, label) => `<select class="form-input" data-sf="${key}"><option value="">${label}</option>${list.map((x) => `<option ${state.filters[key] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    const root = document.createElement('div');
    root.innerHTML = `
      <div class="card sap-filters">
        <div class="chips-row">${[['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['last30', 'Last 30 days'], ['year', 'This year'], ['custom', 'Custom']].map(([k, l]) => `<button class="seg ${state.preset === k ? 'active' : ''}" data-preset="${k}">${l}</button>`).join('')}</div>
        <div class="filters">
          <label class="mini-label">From<input type="date" class="form-input" id="sf-from" value="${from}"></label>
          <label class="mini-label">To<input type="date" class="form-input" id="sf-to" value="${to}"></label>
          ${sel('municipality', opts.municipalities, 'All municipalities')}${sel('cluster', opts.clusters, 'All clusters')}${sel('fieldCode', opts.fields, 'All fields')}${opts.areas.length ? sel('area', opts.areas, 'All areas') : ''}${(opts.tappers || []).length ? sel('tapper', opts.tappers, 'All tappers') : ''}
          <button class="btn btn-ghost btn-sm" id="sf-reset">Reset</button>
          ${App.perms.sap ? '<button class="btn btn-secondary btn-sm" id="sf-targets">🎯 Targets</button>' : ''}
        </div>
      </div>
      <div id="sap-body" class="${state.last ? 'refetching' : ''}">${state.last ? '' : '<div class="loading-inline">Reading sap data…</div>'}</div>`;
    const reload = () => App.render();
    $$('[data-preset]', root).forEach((b) => b.onclick = () => { state.preset = b.dataset.preset; reload(); });
    $('#sf-from', root).onchange = (e) => { state.preset = 'custom'; state.from = e.target.value; reload(); };
    $('#sf-to', root).onchange = (e) => { state.preset = 'custom'; state.to = e.target.value; reload(); };
    $$('[data-sf]', root).forEach((s) => s.onchange = () => { state.filters[s.dataset.sf] = s.value || undefined; reload(); });
    $('#sf-reset', root).onclick = () => { state.filters = {}; state.preset = 'month'; reload(); };
    const tb = $('#sf-targets', root); if (tb) tb.onclick = () => targetsModal();

    if (state.last) draw(root, state.last, { stale: true });
    setTimeout(async () => {
      const q = { dateFrom: from, dateTo: to, filters: state.filters, groupBy: state.groupBy, rankBy: state.rankBy === 'perDay' ? 'perDay' : 'kgPerPalm' };
      const key = 'sapCache:' + JSON.stringify(q);
      let res;
      if (navigator.onLine) {
        try { const data = await HarvestAPI.call('getSapSummary', q, { timeout: 60000 }); res = { data, at: new Date().toISOString(), fresh: true }; await HarvestDB.setConfig(key, { data, at: res.at }); }
        catch (e) { res = Object.assign({ error: e.message }, (await HarvestDB.getConfig(key)) || {}); }
      } else res = Object.assign({ offline: true }, (await HarvestDB.getConfig(key)) || {});
      if (!isCurrent()) return;
      if (!res.data) {
        $('#sap-body', root).className = '';
        $('#sap-body', root).innerHTML = `<div class="card"><h3>Sap data not available</h3><p class="${res.offline ? 'text-warn' : 'text-err'}">${esc(res.offline ? 'You are offline and this view has not been loaded on this device before.' : res.error)}</p>
          ${/SAP_SPREADSHEET_ID|not configured|Cannot open/.test(res.error || '') ? '<p class="small muted">An administrator needs to connect the sap Google Sheet – see README section “Sap production”.</p>' : ''}</div>`;
        return;
      }
      const hadOpts = state.last && state.last.filterOptions;
      state.last = res.data;
      if (!hadOpts) { App.render(); return; }                 // first load: re-render so filter dropdowns get their options
      draw(root, res.data, res);
    }, 0);
    return root;
  };

  function draw(root, d, res) {
    const body = $('#sap-body', root);
    body.className = res && res.stale ? 'refetching' : '';
    const unit = d.unit;
    const t = d.totals;
    const st = statusOf(t.pct);
    const periodName = { today: 'Today', week: 'This week', month: 'This month', year: 'This year' };
    const note = res && res.fresh ? `Updated ${timeAgo(res.at)}` : res && res.data && !res.stale ? `⚠ ${res.offline ? 'Offline' : 'Server unreachable'} – data from ${timeAgo(res.at)}` : 'Refreshing…';
    const gran = d.range.granularity;
    body.innerHTML = `
      <div class="section-row"><h3 class="section-title">Target progress · ${esc(scopeLabel(d))}</h3><span class="small ${res && res.fresh ? 'muted' : 'text-warn'}">${esc(note)}</span></div>
      <div class="target-grid">${d.periods.map((p) => { const s = statusOf(p.pct); return `
        <div class="target-card">
          <div class="tc-top"><span>${periodName[p.name]}</span><span class="status ${s.cls}">${s.icon} ${s.label}</span></div>
          <div class="tc-val">${num(p.actual, 1)} <small>${unit}</small></div>
          <div class="tc-bar"><span style="width:${Math.min(100, p.pct || 0)}%"></span></div>
          <div class="tc-sub">${p.targetToDate ? `${num(p.pct, 1)}% of ${num(p.targetToDate, 0)} ${unit} target to date` : 'No target set'}${p.targetFull && p.targetFull !== p.targetToDate ? ` · full ${p.name}: ${num(p.targetFull, 0)}` : ''}</div>
        </div>`; }).join('')}</div>

      <div class="section-row"><h3 class="section-title">${esc(App.fmtDate(d.range.from))} – ${esc(App.fmtDate(d.range.to))}</h3></div>
      <div class="stat-grid">
        <div class="stat-card tone-green"><div class="stat-top"><span class="stat-label">Total sap</span></div><div class="stat-value">${num(t.kg, 1)}</div><div class="stat-sub">${unit} · ${t.rows} collections · ${t.daysWithSap} day(s)</div></div>
        <div class="stat-card tone-green"><div class="stat-top"><span class="stat-label">Average sap per day</span></div><div class="stat-value">${num(t.avgPerDay, 1)}</div><div class="stat-sub">${unit} · total ÷ days with collection${t.prevAvgPerDay ? ` · ${t.avgPerDay >= t.prevAvgPerDay ? '▲' : '▼'} ${num(Math.abs((t.avgPerDay - t.prevAvgPerDay) / t.prevAvgPerDay * 100), 1)}% vs the ${num(d.range.days)} days before` : ''}</div></div>
        <div class="stat-card tone-amber"><div class="stat-top"><span class="stat-label">Target</span></div><div class="stat-value">${num(t.target, 0)}</div><div class="stat-sub"><span class="status ${st.cls}">${st.icon} ${t.pct !== null ? num(t.pct, 1) + '%' : st.label}</span></div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Sap per palm per day</span></div><div class="stat-value">${num(t.kgPerPalmPerDay, 3)}</div><div class="stat-sub">${unit}/palm/day · ${num(t.operationalPalms)} operational palms</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Sap per palm</span></div><div class="stat-value">${num(t.kgPerPalm, 2)}</div><div class="stat-sub">${unit}/palm this period · ${t.fieldsWithSap} field${t.fieldsWithSap === 1 ? '' : 's'}</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Average Brix</span></div><div class="stat-value">${qChip(t.avgBrix, 'brix', t.limits, 1)}</div><div class="stat-sub">°Bx · weighted by ${unit}${t.brixMin !== null ? ` · range ${num(t.brixMin, 1)} – ${num(t.brixMax, 1)}` : ''}</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Average pH</span></div><div class="stat-value">${qChip(t.avgPh, 'ph', t.limits, 2)}</div><div class="stat-sub">${t.phMin !== null ? `range ${num(t.phMin, 2)} – ${num(t.phMax, 2)} · ${t.daysPhBelow6} day(s) below ${num(t.limits.phSour, 1)}` : 'no pH readings'}</div></div>
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Readings · tappers</span></div><div class="stat-value">${num(t.readingsBrix)}</div><div class="stat-sub">with Brix · ${num(t.readingsPh)} with pH${t.rows ? ` (${num(t.readingsPh / t.rows * 100, 0)}%)` : ''} · ${t.tappers} tapper(s)</div></div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Sap collected vs target</h3>
          <div class="legend"><span><i class="lg-bar" style="background:${C.actual}"></i>Sap collected (${unit})</span><span><i class="lg-line dashed" style="border-color:${C.target}"></i>Target</span></div></div>
        <p class="muted small chart-note">Per ${gran}. Tap or hover a ${gran} for details.</p>
        <div id="ch-main" class="chart-box"></div>
        <div class="grid-2 chart-pair">
          <div><h4>Operational palms</h4><div id="ch-palms" class="chart-box"></div></div>
          <div><h4>Sap per palm per day (${unit})</h4><div id="ch-yield" class="chart-box"></div></div>
        </div>
        <details class="mt"><summary>Show chart data as a table</summary><div class="table-wrap"><table class="table small"><thead><tr><th>Period</th><th>Sap (${unit})</th><th>Target</th><th>% of target</th><th>Operational palms</th><th>${unit}/palm/day</th></tr></thead><tbody>
          ${d.series.map((s) => `<tr><td>${esc(gran === 'day' ? s.period : s.from + ' → ' + s.to)}</td><td>${num(s.kg, 1)}</td><td>${num(s.target, 1)}</td><td>${s.target ? num(s.kg / s.target * 100, 1) + '%' : '—'}</td><td>${num(s.operationalPalms)}</td><td>${num(s.kgPerPalmPerDay, 3)}</td></tr>`).join('')}</tbody></table></div></details>
      </div>

      <div class="card" id="sq-card">
        <div class="card-header"><h3 class="card-title">📈 Brix and pH over time</h3>
          <div class="btn-row tight"><div class="seg-group">${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<button class="seg" data-qg="${k}">${l}</button>`).join('')}</div><span id="sq-limits-btn"></span></div></div>
        <p class="muted small" id="sq-note">Average per ${gran} (weighted by ${unit}).</p>
        <div class="filters" id="sq-filters"></div>
        <div class="sq-strip" id="sq-strip"></div>
        <div id="ch-quality" class="chart-box"><div class="loading-inline">Reading Brix and pH…</div></div>
        <div class="legend sq-legend" id="sq-legend"></div>
      </div>

      <div class="grid-2 sap-lower">
        <div class="card"><div class="card-header"><h3 class="card-title">💧 Sap per ${gran}</h3></div><p class="muted small">Sap collected per ${gran}; dashed line = average sap per day (${num(t.avgPerDay, 1)} ${unit}).</p><div id="ch-perday" class="chart-box"></div></div>
        <div class="card"><div class="card-header"><h3 class="card-title">Per week</h3></div><div class="table-wrap"><table class="table small"><thead><tr><th>Week</th><th class="num">Days</th><th class="num">Sap (${unit})</th><th class="num">Avg ${unit}/day</th><th class="num">Avg Brix</th><th class="num">Avg pH</th></tr></thead><tbody>
          ${(d.weeks || []).map((w) => `<tr><td><b>W${w.no}</b> <span class="muted tiny">${esc(App.fmtDate(w.from))}</span></td><td class="num">${w.days}</td><td class="num">${num(w.kg, 1)}</td><td class="num"><b>${num(w.avgPerDay, 1)}</b></td><td class="num">${qChip(w.avgBrix, 'brix', t.limits, 1)}</td><td class="num">${qChip(w.avgPh, 'ph', t.limits, 2)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No sap in this range.</td></tr>'}</tbody></table></div></div>
      </div>

      <div class="grid-2 sap-lower">
        <div class="card">
          <div class="card-header"><h3 class="card-title">🏆 Highest yield fields</h3>
            <select class="form-input form-input-sm" id="rank-by"><option value="kgPerPalm" ${state.rankBy !== 'perDay' ? 'selected' : ''}>${unit} per palm (period)</option><option value="perDay" ${state.rankBy === 'perDay' ? 'selected' : ''}>${unit} per palm per day</option></select></div>
          <p class="muted small">Sap per palm = total sap of the field ÷ its operational palms (latest accepted Operational Palm report).</p>
          ${rankingHtml(d)}
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Data source</h3></div>
          <table class="kv small">
            <tr><th>Sheet tab</th><td>${esc(d.dataQuality.source)}</td></tr>
            <tr><th>Quantity column</th><td>${esc(d.dataQuality.qtyHeader)} (${esc(unit)}${d.dataQuality.convertedFromLiters ? ', converted from liters' : ''})</td></tr>
            <tr><th>Date used</th><td>${esc(d.dataQuality.dateHeader)}</td></tr>
            <tr><th>Rows read</th><td>${num(d.dataQuality.rowsRead)}${d.dataQuality.rowsSkipped ? ` · <span class="text-warn">${d.dataQuality.rowsSkipped} skipped (missing date, field or amount)</span>` : ''}</td></tr>
            <tr><th>Data available</th><td>${esc(App.fmtDate(d.dataQuality.firstDate))} – ${esc(App.fmtDate(d.dataQuality.latestDate))}</td></tr>
            <tr><th>Read from sheet</th><td>${fmtDateTime(d.dataQuality.readAt)} <span class="muted">(refreshes every 10 min)</span></td></tr>
          </table>
          ${d.dataQuality.fieldsWithoutPalmData.length ? `<div class="banner banner-warn small mt">No Operational Palm report yet for: <b>${d.dataQuality.fieldsWithoutPalmData.map(esc).join(', ')}</b>. Their sap is counted, but sap per palm can't be calculated.</div>` : ''}
          ${d.dataQuality.fieldsNotInMasterData.length ? `<div class="banner banner-info small">Field codes in the sap sheet that are not in Master Data: ${d.dataQuality.fieldsNotInMasterData.map(esc).join(', ')}. Add them (with their cluster) so municipality totals are correct.</div>` : ''}
          ${!d.targetsConfigured ? '<div class="banner banner-info small">No targets set yet. Tap 🎯 Targets to add them.</div>' : ''}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Sap summary</h3>
          <div class="btn-row tight"><div class="seg-group">${[['municipality', 'Municipality'], ['cluster', 'Cluster'], ['field', 'Field code'], ['area', 'Area'], ['tapper', 'Tapper']].map(([k, l]) => `<button class="seg ${state.groupBy === k ? 'active' : ''}" data-group="${k}">${l}</button>`).join('')}</div>
          <button class="btn btn-ghost btn-sm" id="sap-csv">⬇ CSV</button></div></div>
        <div id="sap-table"></div>
      </div>`;
    const charts = () => {
      if (!body.isConnected) return;
      barTargetChart($('#ch-main', body), d.series, gran);
      lineChart($('#ch-palms', body), d.series, gran, 'operationalPalms', (v) => num(v), 'operational palms');
      lineChart($('#ch-yield', body), d.series, gran, 'kgPerPalmPerDay', (v) => num(v, 2), 'sap per palm');
      perDayChart($('#ch-perday', body), d.series, gran, t.avgPerDay, unit);
      if (state.qLast) qualityChart($('#ch-quality', body), state.qLast);
    };
    requestAnimationFrame(charts);
    if (window.ResizeObserver) { let w = 0; new ResizeObserver(() => { const nw = $('#ch-main', body) ? $('#ch-main', body).clientWidth : 0; if (nw && Math.abs(nw - w) > 20) { w = nw; charts(); } }).observe(body); }
    drawTable(body, d);
    loadQuality(body, d);
    $$('[data-group]', body).forEach((b) => b.onclick = () => { state.groupBy = b.dataset.group; App.render(); });
    $('#rank-by', body).onchange = (e) => { state.rankBy = e.target.value; App.render(); };
    $('#sap-csv', body).onclick = () => exportCsv(d);
  }

  function scopeLabel(d) {
    const f = state.filters;
    return f.fieldCode || f.cluster || f.municipality || f.area || App.scopeText();
  }

  function rankingHtml(d) {
    const key = d.range.rankBy;
    const unit = d.unit;
    const list = d.ranking;
    if (!list.length) return '<p class="muted">No fields with both sap data and an operational palm count in this range.</p>';
    const max = Math.max(...list.map((r) => r[key])) || 1;
    const overall = d.totals[key];
    const medal = ['🥇', '🥈', '🥉'];
    return `<div class="rank-list">${list.map((r) => `
      <div class="rank-row" title="${esc(r.field)}: ${num(r.kg, 1)} ${unit} ÷ ${num(r.operationalPalms)} palms">
        <span class="rank-no">${medal[r.rank - 1] || r.rank}</span>
        <span class="rank-name"><b>${esc(r.field)}</b><small>${esc(r.cluster)}${r.municipality && r.municipality !== 'Unassigned' ? ' · ' + esc(r.municipality) : ''}</small></span>
        <span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, r[key] / max * 100)}%;background:${C.actual}"></span></span>
        <span class="rank-val"><b>${num(r[key], key === 'kgPerPalm' ? 2 : 3)}</b><small>${num(r.kg, 0)} ${unit} · ${num(r.operationalPalms)} palms</small></span>
      </div>`).join('')}
      ${overall !== null ? `<div class="rank-row overall"><span class="rank-no">Σ</span><span class="rank-name"><b>Overall</b><small>all fields in view</small></span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, overall / max * 100)}%;background:#9AA59F"></span></span><span class="rank-val"><b>${num(overall, key === 'kgPerPalm' ? 2 : 3)}</b><small>${unit}/palm${key === 'kgPerPalmPerDay' ? '/day' : ''}</small></span></div>` : ''}
    </div>`;
  }

  function drawTable(body, d) {
    const unit = d.unit;
    const g = d.range.groupBy;
    const cols = g === 'tapper'
      ? [['key', 'Tapper'], ['fieldList', 'Field(s)'], ['kg', `Sap (${unit})`, 1], ['daysWithSap', 'Days'], ['avgPerDay', `Avg ${unit}/day`, 1], ['avgBrix', 'Avg Brix', 1], ['avgPh', 'Avg pH', 2]]
      : [['key', { field: 'Field code', cluster: 'Cluster', municipality: 'Municipality', area: 'Area' }[g]]]
        .concat(g === 'field' ? [['cluster', 'Cluster'], ['municipality', 'Municipality']] : g === 'cluster' ? [['municipality', 'Municipality']] : [])
        .concat([['kg', `Sap (${unit})`, 1], ['target', 'Target', 0], ['pct', '% of target'], ['operationalPalms', 'Operational palms', 0], ['kgPerPalm', `${unit}/palm`, 2], ['kgPerPalmPerDay', `${unit}/palm/day`, 3], ['avgPerDay', `Avg ${unit}/day`, 1], ['avgBrix', 'Avg Brix', 1], ['avgPh', 'Avg pH', 2], ['daysWithSap', 'Days']]);
    const rows = d.groups.slice().sort((a, b) => {
      const k = state.sort.key, av = a[k], bv = b[k];
      if (av === bv) return 0; if (av === null || av === undefined) return 1; if (bv === null || bv === undefined) return -1;
      return (av > bv ? 1 : -1) * state.sort.dir;
    });
    const tot = d.totals;
    $('#sap-table', body).innerHTML = rows.length ? `<div class="table-wrap"><table class="table sap-tbl"><thead><tr>${cols.map(([k, l]) => `<th data-sort="${k}" class="${typeof rows[0][k] === 'number' || ['kg', 'target', 'pct', 'operationalPalms', 'kgPerPalm', 'kgPerPalmPerDay', 'avgBrix', 'avgPh', 'daysWithSap', 'avgPerDay'].includes(k) ? 'num' : ''}">${esc(l)}${state.sort.key === k ? (state.sort.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((r) => `<tr ${g !== 'tapper' ? `data-drill="${esc(r.key)}" class="clickable"` : ''}>${cols.map(([k, , dp]) => {
        if (k === 'pct') { const s = statusOf(r.pct); return `<td class="num"><span class="pct-cell"><span class="mini-bar"><span style="width:${Math.min(100, r.pct || 0)}%"></span></span>${r.pct !== null ? num(r.pct, 1) + '%' : '—'} <span class="status-dot-s ${s.cls}" title="${s.label}">${s.icon}</span></span></td>`; }
        const v = r[k];
        if (k === 'avgBrix' || k === 'avgPh') return `<td class="num">${qChip(v, k === 'avgBrix' ? 'brix' : 'ph', tot.limits, dp)}</td>`;
        return typeof v === 'number' ? `<td class="num">${num(v, dp)}</td>` : `<td>${esc(v === undefined || v === null || v === '' ? '—' : v)}${k === 'operationalPalms' && r.palmEstimated ? ' *' : ''}</td>`;
      }).join('')}</tr>`).join('')}
      ${g !== 'tapper' ? `<tr class="total-row"><td><b>Total</b></td>${cols.slice(1).map(([k, , dp]) => k === 'pct' ? `<td class="num"><b>${tot.pct !== null ? num(tot.pct, 1) + '%' : '—'}</b></td>` : ['kg', 'target', 'operationalPalms', 'kgPerPalm', 'kgPerPalmPerDay', 'avgBrix', 'avgPh', 'avgPerDay'].includes(k) ? `<td class="num"><b>${num(tot[k], dp)}</b></td>` : '<td></td>').join('')}</tr>` : ''}
      </tbody></table></div>${g === 'field' ? '<p class="muted small">Tap a field to see only that field. Targets for a cluster/municipality/overall use their own target when one is set, otherwise the sum of their fields.</p>' : ''}` : '<p class="muted">No sap data for this selection.</p>';
    $$('[data-sort]', body).forEach((th) => th.onclick = () => { const k = th.dataset.sort; state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : -1 }; drawTable(body, d); });
    $$('[data-drill]', body).forEach((tr) => tr.onclick = () => {
      const k = tr.dataset.drill;
      if (g === 'field') state.filters = Object.assign({}, state.filters, { fieldCode: k });
      else if (g === 'cluster') { state.filters = Object.assign({}, state.filters, { cluster: k }); state.groupBy = 'field'; }
      else if (g === 'municipality') { state.filters = Object.assign({}, state.filters, { municipality: k }); state.groupBy = 'cluster'; }
      else if (g === 'area') { state.filters = Object.assign({}, state.filters, { area: k }); state.groupBy = 'field'; }
      App.render();
    });
  }

  function exportCsv(d) {
    const rows = d.groups.map((g) => { const o = Object.assign({}, g); delete o.label; delete o.palmEstimated; return o; });
    const series = d.series.map((s) => ({ period: s.period, from: s.from, to: s.to, sap: s.kg, target: s.target, operationalPalms: s.operationalPalms, sapPerPalmPerDay: s.kgPerPalmPerDay }));
    const ranking = d.ranking.map((r) => ({ rank: r.rank, field: r.field, cluster: r.cluster, municipality: r.municipality, sap: r.kg, operationalPalms: r.operationalPalms, sapPerPalm: r.kgPerPalm, sapPerPalmPerDay: r.kgPerPalmPerDay }));
    const toCsv = (list) => { if (!list.length) return ''; const cols = Object.keys(list[0]); return [cols.join(',')].concat(list.map((r) => cols.map((c) => { const v = r[c] === null || r[c] === undefined ? '' : String(r[c]); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','))).join('\r\n'); };
    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Summary by ' + d.range.groupBy);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ranking), 'Yield ranking');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(series), 'Trend by ' + d.range.granularity);
      XLSX.writeFile(wb, `sap-summary-${d.range.from}-to-${d.range.to}.xlsx`);
    } else {
      const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `sap-summary-${d.range.groupBy}-${d.range.from}-to-${d.range.to}.csv`; a.click();
    }
  }

  // ---------------------------------------------------------------------------
  // Targets
  // ---------------------------------------------------------------------------
  async function targetsModal() {
    if (!navigator.onLine) return toast('Targets need a connection', 'warn');
    App.loading(true, 'Loading targets…');
    let r;
    try { r = await HarvestAPI.call('getSapTargets', {}); } catch (e) { App.loading(false); return toast(e.message, 'error'); }
    App.loading(false);
    const unit = U();
    const list = r.targets.slice().sort((a, b) => (a.level + a.key).localeCompare(b.level + b.key));
    const m = modal({
      title: '🎯 Sap targets', wide: true,
      body: `<p class="muted small">Enter a target per <b>day, week, month or year</b> for a field, cluster, municipality, area or overall. The app converts it to a daily rate, so any date range gets the right target (e.g. a monthly target of 1,500 ${unit} = 50 ${unit}/day in a 30-day month).
        A cluster, municipality or overall target is used when set; otherwise it is the <b>sum of its fields</b>. Use “Effective from” when a target changes – the old one still applies to earlier dates.</p>
        ${r.options && r.options.error ? `<div class="banner banner-warn small">${esc(r.options.error)}</div>` : ''}
        <div class="table-wrap"><table class="table small"><thead><tr><th>Level</th><th>For</th><th>Target</th><th>Per</th><th>Effective</th><th>Active</th><th>Notes</th><th></th></tr></thead><tbody>
        ${list.map((t) => `<tr><td>${esc(t.level)}</td><td><b>${esc(t.key)}</b></td><td class="num">${num(t.targetQty, 1)} ${unit}</td><td>${esc(t.periodType)}</td><td class="nowrap">${esc(t.effectiveFrom || '—')} → ${esc(t.effectiveTo || 'open')}</td><td>${t.isActive ? '✓' : '✗'}</td><td>${esc(t.notes || '')}</td><td>${r.canEdit ? `<button class="btn btn-ghost btn-sm" data-edit-t="${esc(t.targetId)}">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No targets yet.</td></tr>'}
        </tbody></table></div>
        ${r.canEdit ? '' : '<p class="muted small">Only Administrators and Management can change targets.</p>'}`,
      actions: [{ label: 'Close' }].concat(r.canEdit ? [{ label: '＋ Add target', cls: 'btn-primary', onClick: () => { targetForm(null, r); } }] : [])
    });
    $$('[data-edit-t]', m.el).forEach((b) => b.onclick = () => { m.close(); targetForm(list.find((t) => t.targetId === b.dataset.editT), r); });
  }
  function targetForm(t, r) {
    t = t || { level: 'field', periodType: 'daily', isActive: true, effectiveFrom: new Date().toISOString().slice(0, 8) + '01' };
    const unit = U();
    const keyOptions = (level) => ((r.options && r.options[level]) || []).map((k) => `<option ${k === t.key ? 'selected' : ''}>${esc(k)}</option>`).join('');
    modal({
      title: t.targetId ? 'Edit target' : 'Add target', body: `<div class="form-grid">
        <div class="form-group"><label class="form-label">Level</label><select class="form-input" id="tf-level">${r.levels.map((l) => `<option ${l === t.level ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">For</label><select class="form-input" id="tf-key">${keyOptions(t.level)}</select></div>
        <div class="form-group"><label class="form-label">Target (${unit}) *</label><input class="form-input" type="number" min="0" step="any" id="tf-qty" value="${t.targetQty ?? ''}"></div>
        <div class="form-group"><label class="form-label">Per</label><select class="form-input" id="tf-period">${r.periodTypes.map((p) => `<option value="${p}" ${p === t.periodType ? 'selected' : ''}>${p.replace('ly', '').replace('dai', 'day')}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label">Effective from</label><input class="form-input" type="date" id="tf-from" value="${esc(t.effectiveFrom || '')}"></div>
        <div class="form-group"><label class="form-label">Effective to (optional)</label><input class="form-input" type="date" id="tf-to" value="${esc(t.effectiveTo || '')}"></div>
        <div class="form-group"><label class="form-label">Status</label><select class="form-input" id="tf-active"><option value="1">Active</option><option value="0" ${t.isActive === false ? 'selected' : ''}>Inactive</option></select></div>
        <div class="form-group"><label class="form-label">Notes</label><input class="form-input" id="tf-notes" value="${esc(t.notes || '')}"></div>
      </div><p class="muted small" id="tf-hint"></p><div class="form-error hidden" id="tf-err"></div>`,
      actions: [{ label: 'Cancel', onClick: () => { targetsModal(); } }, { label: 'Save target', cls: 'btn-primary', onClick: async () => {
        const err = $('#tf-err');
        try {
          await HarvestAPI.call('saveSapTarget', { target: { targetId: t.targetId, level: $('#tf-level').value, key: $('#tf-key').value, targetQty: $('#tf-qty').value, periodType: $('#tf-period').value, effectiveFrom: $('#tf-from').value, effectiveTo: $('#tf-to').value, isActive: $('#tf-active').value === '1', notes: $('#tf-notes').value } });
          toast('Target saved', 'success'); App.render(); setTimeout(targetsModal, 300);
        } catch (e) { err.textContent = e.message; err.classList.remove('hidden'); return false; }
      } }]
    });
    const hint = () => {
      const q = Number($('#tf-qty').value) || 0, p = $('#tf-period').value;
      const perDay = p === 'daily' ? q : p === 'weekly' ? q / 7 : p === 'monthly' ? q / 30.44 : q / 365;
      $('#tf-hint').textContent = q ? `≈ ${num(perDay, 1)} ${unit}/day · ${num(perDay * 7, 0)}/week · ${num(perDay * 30.44, 0)}/month · ${num(perDay * 365, 0)}/year` : '';
    };
    $('#tf-level').onchange = (e) => { t.level = e.target.value; $('#tf-key').innerHTML = keyOptions(t.level); };
    $('#tf-qty').oninput = hint; $('#tf-period').onchange = hint; hint();
  }

  // ---------------------------------------------------------------------------
  // Dashboard mini card
  // ---------------------------------------------------------------------------
  App.sap = {
    async mini(el) {
      if (!el || !App.perms.sap) return;
      const today = iso(new Date());
      const key = 'sapMini';
      let res = null;
      if (navigator.onLine) { try { const data = await HarvestAPI.call('getSapSummary', { dateFrom: today.slice(0, 8) + '01', dateTo: today, groupBy: 'field' }, { timeout: 45000 }); res = { data, at: new Date().toISOString() }; await HarvestDB.setConfig(key, res); } catch (e) { res = await HarvestDB.getConfig(key); } }
      else res = await HarvestDB.getConfig(key);
      if (!res || !res.data || !el.isConnected) { el.innerHTML = ''; return; }
      const d = res.data, unit = d.unit;
      el.innerHTML = `<div class="card sap-mini" data-href="#sap-production" role="button" tabindex="0">
        <div class="card-header"><h3 class="card-title">💧 Sap production</h3><span class="muted small">updated ${timeAgo(res.at)} · open ›</span></div>
        <div class="target-grid compact">${d.periods.map((p) => { const s = statusOf(p.pct); return `<div class="target-card"><div class="tc-top"><span>${{ today: 'Today', week: 'Week', month: 'Month', year: 'Year' }[p.name]}</span><span class="status ${s.cls}">${s.icon}</span></div><div class="tc-val">${num(p.actual, 0)} <small>${unit}</small></div><div class="tc-bar"><span style="width:${Math.min(100, p.pct || 0)}%"></span></div><div class="tc-sub">${p.pct !== null ? num(p.pct, 0) + '% of target' : 'no target'}</div></div>`; }).join('')}</div>
        ${d.ranking[0] ? `<p class="small muted mt">Top yield this month: <b>${esc(d.ranking[0].field)}</b> – ${num(d.ranking[0].kgPerPalm, 2)} ${unit}/palm</p>` : ''}</div>`;
      $('.sap-mini', el).onclick = () => App.go('#sap-production');
    }
  };
})();
