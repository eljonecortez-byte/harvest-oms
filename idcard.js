/* Harvest OMS – Tapper ID cards
 * - Card layout follows the "SAP SUPPLIER ID" template (landscape, 101.6 × 74.5 mm).
 * - Anyone who can see the enrollment can VIEW the card; only accounts with the printIds permission (Administrators) can PRINT.
 * - The e-signature captured at enrollment is placed directly ABOVE the printed name. A card without a signature is never printed silently.
 * - Print events are logged on the server (Tapper ID Printing Log). Offline print events are queued on the device and sent later.
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal } = App;
  const CARD_W = 101.6, CARD_H = 74.5;   // mm – same proportions as the template (457 × 335)
  const QUEUE_KEY = 'idPrintQueue';

  // ---------------------------------------------------------------------------
  // Card markup + styles (used on screen and in the print document)
  // ---------------------------------------------------------------------------
  const CARD_CSS = `
  .idc { width:${CARD_W}mm; height:${CARD_H}mm; position:relative; overflow:hidden; background:#B9DCA9; font-family: Arial, Helvetica, sans-serif; color:#111;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  .idc * { box-sizing: border-box; }
  .idc-head { position:absolute; left:0; top:0; right:0; height:8.2mm; background:#2C5F1E; color:#fff; font-weight:900; font-size:4.6mm; letter-spacing:.15mm; display:flex; align-items:center; justify-content:center; }
  .idc-row { position:absolute; left:2.9mm; height:4.1mm; display:flex; gap:3.4mm; }
  .idc-lbl { width:25.6mm; background:#2C5F1E; color:#fff; font-weight:700; font-size:2.55mm; display:flex; align-items:center; justify-content:center; }
  .idc-val { width:28.4mm; background:#EDEDED; font-weight:700; font-size:2.6mm; display:flex; align-items:center; justify-content:center; white-space:nowrap; overflow:hidden; padding:0 .6mm; }
  .idc-idl { position:absolute; left:61.2mm; top:9.8mm; width:18.3mm; height:4.1mm; background:#2C5F1E; color:#fff; font-weight:700; font-size:2.55mm; display:flex; align-items:center; justify-content:center; }
  .idc-idv { position:absolute; left:79.5mm; top:9.8mm; width:19mm; height:4.1mm; background:#F4F4F4; font-weight:700; font-size:2.75mm; display:flex; align-items:center; justify-content:center; white-space:nowrap; }
  .idc-idv.pending { font-size:2mm; color:#8a5a00; }
  .idc-photo { position:absolute; left:61.4mm; top:14.7mm; width:37.1mm; height:43.6mm; background:#dfe7da; overflow:hidden; display:flex; align-items:center; justify-content:center; }
  .idc-photo img { width:100%; height:100%; object-fit:cover; }
  .idc-photo .none { font-size:2.4mm; color:#6b7a66; text-align:center; padding:2mm; }
  .idc-sig { position:absolute; left:63mm; top:58.6mm; width:33.9mm; height:7.7mm; display:flex; align-items:flex-end; justify-content:center; }
  .idc-sig img { max-width:100%; max-height:100%; object-fit:contain; }          /* keeps the signature's own proportions */
  .idc-sig .missing { font-size:2.1mm; color:#B3261E; font-weight:700; text-align:center; border:.3mm dashed #B3261E; padding:.6mm 1mm; background:#fff5; }
  .idc-name { position:absolute; left:61.4mm; top:66.6mm; width:37.1mm; text-align:center; font-size:2.6mm; letter-spacing:.05mm; white-space:nowrap; overflow:hidden; }
  .idc-line { position:absolute; left:61.4mm; top:70mm; width:37.1mm; border-top:.3mm solid #111; }
  .idc-sigl { position:absolute; left:61.4mm; top:70.6mm; width:37.1mm; text-align:center; font-weight:700; font-size:2.5mm; }
  /* Caretaker ID – measured from the "Caretaker ID" template; photo in the space above the signature */
  .idc.ct .idc-photo { left:60.4mm; top:12.6mm; width:37.6mm; height:39.2mm; }
  .idc.ct .idc-head { height:6.4mm; background:#36A24B; font-size:5.1mm; letter-spacing:.05mm; }
  .idc.ct .idc-row { left:0; height:4.5mm; gap:.9mm; }
  .idc.ct .idc-lbl { width:20.7mm; background:#36A24B; font-size:2.75mm; font-weight:800; white-space:nowrap; letter-spacing:-.05mm; }
  .idc.ct .idc-val { width:35mm; font-size:2.95mm; font-weight:800; }
  .idc.ct .idc-idl { left:57.6mm; top:7.1mm; width:22.3mm; height:4.2mm; background:#36A24B; font-size:2.85mm; }
  .idc.ct .idc-name { font-size:2.9mm; } .idc.ct .idc-sigl { font-size:2.85mm; }
  .idc.ct .idc-idv { left:79.9mm; top:7.1mm; width:21.7mm; height:4.2mm; background:#EDEDED; font-size:3mm; }
  .idc.ct .idc-sig { left:60mm; top:52.6mm; width:38mm; height:13.4mm; }
  .idc.ct .idc-name { left:57.6mm; top:66.3mm; width:44mm; }
  .idc.ct .idc-line { left:57.6mm; top:69.5mm; width:44mm; }
  .idc.ct .idc-sigl { left:57.6mm; top:70.2mm; width:44mm; }
  .idc-wm { position:absolute; left:0; right:0; top:44%; text-align:center; font-weight:900; font-size:7mm; color:rgba(180,40,30,.22); transform:rotate(-14deg); pointer-events:none; }`;
  const ROWS = [['Name', 'name'], ['Field Code', 'fieldCode'], ['Cluster No.', 'cluster'], ['Barangay', 'barangay'], ['Municipality', 'municipality'], ['Date Started', 'dateStarted']];
  const ROW_TOP = [14.7, 22.5, 30.7, 38.5, 46.1, 54.5];   // mm, measured from the Tapper (SAP SUPPLIER ID) template
  const CT_ROWS = [['Name', 'name'], ['Field Code', 'fieldCode'], ['Assigned Area', 'assignedArea'], ['Barangay', 'barangay'], ['Municipality', 'municipality'], ['Date Started', 'dateStarted']];
  const CT_TOP = [13.6, 22.6, 32.2, 41.4, 51.0, 60.4];     // mm, measured from the Caretaker ID template
  const isCt = (c) => c.kind === 'caretaker' || /caretaker/i.test(String(c.enrollType || '')) || /^CT-/i.test(String(c.tapperId || ''));
  const word = (c) => (isCt(c) ? 'Caretaker' : 'Tapper');

  function cardHtml(d, opt) {
    opt = opt || {};
    const c = d.card;
    if (isCt(c)) return `<div class="idc ct">
      <div class="idc-head">Caretaker ID</div>
      ${CT_ROWS.map(([l, k], i) => `<div class="idc-row" style="top:${CT_TOP[i]}mm"><div class="idc-lbl">${l}</div><div class="idc-val">${esc(c[k] || '')}</div></div>`).join('')}
      <div class="idc-idl">ID No.</div><div class="idc-idv ${c.tapperId ? '' : 'pending'}">${c.tapperId ? esc(c.tapperId) : 'Pending sync'}</div>
      <div class="idc-photo">${d.photo ? `<img src="${d.photo}" alt="">` : '<div class="none">No photo</div>'}</div>
      <div class="idc-sig">${d.signature ? `<img src="${d.signature}" alt="Signature">` : '<div class="missing">⚠ NO SIGNATURE ON FILE</div>'}</div>
      <div class="idc-name">${esc(String(c.name || '').toUpperCase())}</div>
      <div class="idc-line"></div><div class="idc-sigl">Signature</div>
      ${opt.watermark ? `<div class="idc-wm">${esc(opt.watermark)}</div>` : ''}
    </div>`;
    return `<div class="idc">
      <div class="idc-head">SAP SUPPLIER ID</div>
      ${ROWS.map(([l, k], i) => `<div class="idc-row" style="top:${ROW_TOP[i]}mm"><div class="idc-lbl">${l}</div><div class="idc-val">${esc(c[k] || '')}</div></div>`).join('')}
      <div class="idc-idl">ID No.</div><div class="idc-idv ${c.tapperId ? '' : 'pending'}">${c.tapperId ? esc(c.tapperId) : 'Pending sync'}</div>
      <div class="idc-photo">${d.photo ? `<img src="${d.photo}" alt="">` : '<div class="none">No photo</div>'}</div>
      <div class="idc-sig">${d.signature ? `<img src="${d.signature}" alt="Signature">` : '<div class="missing">⚠ NO SIGNATURE ON FILE</div>'}</div>
      <div class="idc-name">${esc(String(c.name || '').toUpperCase())}</div>
      <div class="idc-line"></div><div class="idc-sigl">Signature</div>
      ${opt.watermark ? `<div class="idc-wm">${esc(opt.watermark)}</div>` : ''}
    </div>`;
  }
  // screen styles once
  const st = document.createElement('style');
  st.textContent = CARD_CSS + `
  .idc-wrap { display:flex; justify-content:center; padding:10px; background:repeating-linear-gradient(45deg,#f3efe4,#f3efe4 8px,#ede8db 8px,#ede8db 16px); border-radius:12px; overflow:auto; }
  .idc-wrap .idc { box-shadow: 0 10px 30px rgba(0,0,0,.25); border-radius:1.2mm; zoom: var(--idc-zoom, 1.35); }
  @media (max-width: 560px) { .idc-wrap .idc { zoom: .82; } }
  .idbox { display:flex; align-items:center; gap:14px; flex-wrap:wrap; border:2px solid var(--leaf-2); background:var(--leaf-soft); border-radius:14px; padding:14px 16px; margin-bottom:14px; }
  .idbox .idnum { font-size:1.7rem; font-weight:900; color:var(--forest); letter-spacing:.02em; }
  .idbox.pending { border-color:var(--gold); background:var(--gold-soft); }
  .id-tools { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:12px; }
  .id-tools .form-input { max-width:260px; }
  .id-table td, .id-table th { vertical-align: middle; }
  .id-ok { color: var(--leaf); font-weight:700; } .id-warn { color: var(--red); font-weight:700; }
  .print-note { border-left:4px solid var(--leaf); background:var(--leaf-soft); padding:10px 12px; border-radius:10px; margin:6px 0; }
  .print-note b { display:inline-block; min-width:110px; }`;
  document.head.appendChild(st);

  // ---------------------------------------------------------------------------
  // Card data: device copy first (works offline for the enrolling user), else server
  // ---------------------------------------------------------------------------
  function geoOf(fieldCode) {
    const f = App.mdList('fieldCodes').find((x) => x.key.toUpperCase() === String(fieldCode || '').toUpperCase());
    const c = f && f.parent ? App.mdList('clusters').find((x) => [x.key, x.value].map((v) => String(v).toUpperCase()).includes(String(f.parent).toUpperCase())) : null;
    return { cluster: c ? c.value : (f ? f.parent : ''), municipality: c ? c.parent : '' };
  }
  async function localCard(txnId) {
    const rec = await HarvestDB.get('submissions', txnId);
    if (!rec || rec.formType !== 'enrollment') return null;
    const atts = await HarvestDB.byIndex('attachments', 'txnId', txnId);
    const get = (k) => (atts.find((a) => a.field === k) || {}).dataUrl || null;
    const d = rec.data || {}, g = geoOf(d.fieldCode);
    const ds = d.dateStarted || String(rec.createdAt || '').slice(0, 10);
    return { local: true, synced: !!rec.serverConfirmed, card: { txnId, tapperId: rec.tapperId || '', name: d.name, fieldCode: d.fieldCode, cluster: g.cluster, municipality: g.municipality, barangay: d.barangay || '', assignedArea: d.assignedArea || '', dateStarted: ds.replace(/-/g, '/'), enrollType: d.enrollType, kind: /caretaker/i.test(String(d.enrollType || '')) ? 'caretaker' : 'tapper' },
      photo: get('photoUrl'), signature: get('signatureUrl'), canPrint: !!App.perms.printIds, warnings: [] };
  }
  /** Crops the empty margin around the pen strokes (never stretches) so the signature fills its space on the card. */
  const trimCache = new Map();
  function trimSignature(url) {
    if (!url) return Promise.resolve(url);
    if (trimCache.has(url)) return trimCache.get(url);
    const pr = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        try {
          const w = im.naturalWidth, h = im.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h;
          const g = c.getContext('2d'); g.drawImage(im, 0, 0);
          const px = g.getImageData(0, 0, w, h).data;
          let x0 = w, y0 = h, x1 = -1, y1 = -1;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4, a = px[i + 3], lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
            if (a > 40 && lum < 200) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
          if (x1 < 0) return resolve(url);                       // blank pad – keep as is
          const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 2;
          x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
          const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
          o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
          resolve(o.toDataURL('image/png'));
        } catch (e) { resolve(url); }
      };
      im.onerror = () => resolve(url);
      im.src = url;
    });
    trimCache.set(url, pr);
    return pr;
  }
  async function prep(d) { if (d && d.signature) d.signature = await trimSignature(d.signature); return d; }

  async function loadCard(txnId, preferServer) {
    let loc = await localCard(txnId);
    if (loc && (!preferServer || !App.online)) {
      if (!loc.card.tapperId && loc.synced && App.online) { try { const s = await HarvestAPI.call('getIdCard', { txnId }); return s; } catch (e) { /* use local */ } }
      if (!loc.signature) loc.warnings.push('No e-signature found – the card cannot be printed without it');
      return loc;
    }
    try { return await HarvestAPI.call('getIdCard', { txnId }, { timeout: 60000 }); }
    catch (e) { if (loc) return loc; throw e; }
  }

  // ---------------------------------------------------------------------------
  // Preview modal
  // ---------------------------------------------------------------------------
  async function view(txnId, opts) {
    opts = opts || {};
    App.loading(true, 'Loading ID card…');
    let d;
    try { d = await prep(await loadCard(txnId, opts.preferServer)); }
    catch (e) { App.loading(false); toast(e.kind === 'network' ? 'Offline – this ID is not stored on this device' : e.message, 'error'); return; }
    App.loading(false);
    const c = d.card;
    const wm = !c.tapperId ? 'ID PENDING – SYNC FIRST' : '';
    const warn = (d.warnings || []).concat(!c.tapperId ? ['The ID number is given by the server when this enrollment syncs. The card can be printed after that.'] : []);
    const canPrint = !!(d.canPrint && App.perms.printIds);
    const pi = d.print;
    modal({ title: `${word(c)} ID – ${c.name || ''}`, wide: true, body: `
      ${warn.length ? `<div class="banner banner-warn small">${warn.map((w) => `<div>⚠ ${esc(w)}</div>`).join('')}</div>` : ''}
      <div class="idc-wrap">${cardHtml(d, { watermark: wm })}</div>
      <p class="small muted center" style="margin-top:8px">Actual size ${CARD_W} × ${CARD_H} mm • the signature is taken from the enrollment record</p>
      ${canPrint && pi ? `<p class="small center">${pi.printCount ? `Printed <b>${pi.printCount}</b> time(s) • last ${App.fmtDateTime(pi.lastPrintedAt)} by ${esc(pi.lastPrintedBy)} (${esc(pi.lastStatus)})` : 'Not printed yet'}</p>` : ''}
      ${!canPrint ? '<p class="small muted center">Only an Administrator can print ID cards.</p>' : ''}`,
      actions: [{ label: 'Close' }].concat(canPrint ? [{ label: pi && pi.printCount ? '🖨 Reprint' : '🖨 Print', cls: 'btn-primary', onClick: () => { printCards([d]); } }] : []) });
  }

  // ---------------------------------------------------------------------------
  // Printing (Admin only)
  // ---------------------------------------------------------------------------
  function deviceId() {
    try { let id = localStorage.getItem('harvest.deviceId'); if (!id) { id = 'DEV-' + Math.random().toString(36).slice(2, 10).toUpperCase(); localStorage.setItem('harvest.deviceId', id); } return id; }
    catch (e) { return 'DEV-UNKNOWN'; }
  }
  const newLogId = () => 'IDP' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 8).toUpperCase();
  function paperPref() { try { return localStorage.getItem('harvest.idPaper') || 'a4'; } catch (e) { return 'a4'; } }

  function printDoc(cards, paper) {
    const sheet = paper === 'card'
      ? `@page { size: ${CARD_W}mm ${CARD_H}mm; margin: 0; } body { margin:0; } .pg { width:${CARD_W}mm; height:${CARD_H}mm; overflow:hidden; page-break-after: always; break-after: page; }`
      : `@page { size: A4 landscape; margin: 0; } body { margin:0; }
         .pg { width:297mm; height:209mm; overflow:hidden; box-sizing:border-box; padding:14mm 0 0 0; display:grid; grid-template-columns: repeat(2, ${CARD_W}mm); grid-auto-rows: ${CARD_H}mm; gap:6mm; justify-content:center; align-content:start; page-break-after: always; break-after: page; }
         .pg .idc { outline: .2mm dashed #999; outline-offset: 1.5mm; }`;   // cut guide
    const pages = [];
    if (paper === 'card') cards.forEach((d) => pages.push(`<div class="pg">${cardHtml(d)}</div>`));
    else for (let i = 0; i < cards.length; i += 4) pages.push(`<div class="pg">${cards.slice(i, i + 4).map((d) => cardHtml(d)).join('')}</div>`);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>&#8203;</title><style>${CARD_CSS}${sheet} .pg:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pages.join('')}</body></html>`;
  }

  function runPrint(html) {
    return new Promise((resolve) => {
      const fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      document.body.appendChild(fr);
      const doc = fr.contentWindow.document; doc.open(); doc.write(html); doc.close();
      const imgs = Array.from(doc.images);
      Promise.all(imgs.map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })))).then(() => {
        const w = fr.contentWindow; let done = false;
        const finish = () => { if (done) return; done = true; setTimeout(() => fr.remove(), 1000); resolve(); };
        w.addEventListener('afterprint', finish);
        w.focus(); w.print();
        setTimeout(finish, 1500);   // print() blocks until the dialog closes in most browsers
      });
    });
  }

  async function logEvents(events) {
    try { const r = await HarvestAPI.call('logIdPrint', { events }); return { logged: r.logged, queued: false }; }
    catch (e) {
      if (e.kind !== 'network') throw e;
      const q = await HarvestDB.getConfig(QUEUE_KEY, []);
      events.forEach((ev) => { const i = q.findIndex((x) => x.logId === ev.logId); const v = Object.assign({}, ev, { queued: true }); if (i >= 0) q[i] = v; else q.push(v); });
      await HarvestDB.setConfig(QUEUE_KEY, q);
      return { logged: null, queued: true };
    }
  }
  async function flushQueue() {
    if (!App.online || !App.user || !App.perms.printIds) return;
    const q = await HarvestDB.getConfig(QUEUE_KEY, []);
    if (!q.length) return;
    try { await HarvestAPI.call('logIdPrint', { events: q }); await HarvestDB.setConfig(QUEUE_KEY, []); toast(q.length + ' queued ID print record(s) sent to the server', 'success'); }
    catch (e) { /* stays queued */ }
  }
  window.addEventListener('online', () => setTimeout(flushQueue, 3000));

  async function printCards(list, onDone) {
    if (!App.perms.printIds) { toast('Only an Administrator can print ID cards', 'error'); return; }
    const blocked = list.filter((d) => !d.signature || !d.card.tapperId);
    const ok = list.filter((d) => d.signature && d.card.tapperId);
    if (blocked.length) {
      const go = await new Promise((res) => modal({ title: '⚠ Some cards cannot be printed', body: `
        <p>These cards are incomplete and will <b>not</b> be printed:</p>
        <ul>${blocked.map((d) => `<li><b>${esc(d.card.name)}</b> ${esc(d.card.tapperId || '')} – ${!d.card.tapperId ? 'no ID number yet' : 'no e-signature on file'}</li>`).join('')}</ul>
        <p class="small muted">Re-enroll the signature (or sync the device that enrolled them) and try again.</p>`,
        actions: [{ label: 'Cancel', onClick: () => res(false) }].concat(ok.length ? [{ label: `Print the other ${ok.length}`, cls: 'btn-primary', onClick: () => res(true) }] : []), onClose: () => res(false) }));
      if (!go || !ok.length) return;
    }
    const paper = paperPref();
    const at = new Date().toISOString();
    const events = ok.map((d) => ({ logId: newLogId(), txnId: d.card.txnId, status: 'Print Initiated', at, paper, deviceId: deviceId() }));
    await runPrint(printDoc(ok, paper));
    let res;
    try { res = await logEvents(events); }
    catch (e) { toast('Printed, but the print record was refused: ' + e.message, 'error'); return; }
    const when = new Date(at);
    const dateTxt = when.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const timeTxt = when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const rows = ok.map((d, i) => { const l = res.logged ? res.logged[i] : null; return `<div class="print-note">
      <div><b>${word(d.card)} Name:</b> ${esc(d.card.name)}</div><div><b>${word(d.card)} ID:</b> ${esc(d.card.tapperId)}</div>
      <div><b>Printed By:</b> ${esc(App.user.name)}</div><div><b>Date Printed:</b> ${esc(l ? l.datePrinted : dateTxt)}</div><div><b>Time Printed:</b> ${esc(l ? l.timePrinted : timeTxt)}</div>
      ${l ? `<div><b>Print count:</b> ${l.printCount}</div>` : ''}</div>`; }).join('');
    modal({ title: '🖨 ' + (ok.every((d) => isCt(d.card)) ? 'CARETAKER' : ok.some((d) => isCt(d.card)) ? '' : 'TAPPER') + ' ID PRINTED', wide: ok.length > 1, sticky: true, body: `
      ${res.queued ? '<div class="banner banner-warn small">You are offline – this print record is saved on the device and will be sent to the server when you reconnect.</div>' : ''}
      <div style="max-height:46vh;overflow:auto">${rows}</div>
      <p class="mt"><b>Did the card${ok.length > 1 ? 's' : ''} come out of the printer correctly?</b></p>
      <p class="small muted">The browser can only tell that printing was started, not that the printer finished. Your answer is recorded as <i>Print Confirmed</i> or <i>Print Failed</i>.</p>`,
      actions: [
        { label: 'No – it failed / was cancelled', onClick: async () => { await logEvents(events.map((e) => Object.assign({}, e, { status: 'Print Failed' }))).catch(() => {}); toast('Recorded as Print Failed', 'warn'); if (onDone) onDone(); } },
        { label: 'Yes – printed correctly', cls: 'btn-primary', onClick: async () => { await logEvents(events.map((e) => Object.assign({}, e, { status: 'Print Confirmed' }))).catch(() => {}); toast('Print confirmed', 'success'); if (onDone) onDone(); } }
      ] });
  }

  // ---------------------------------------------------------------------------
  // Admin page: TAPPER ID MANAGEMENT
  // ---------------------------------------------------------------------------
  const state = { search: '', filter: 'all', kind: '', sel: new Set() };
  App.routes['tapper-ids'] = async () => {
    if (!App.perms.printIds) return '<div class="card"><h3>Administrators only</h3><p class="muted">Tapper ID printing is limited to Administrator accounts.</p></div>';
    flushQueue();
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="card"><div class="card-header"><h3 class="card-title">🪪 TAPPER &amp; CARETAKER ID MANAGEMENT</h3><span class="muted small" id="tid-count"></span></div>
      <div class="id-tools">
        <input class="form-input" id="tid-q" placeholder="Search name, ID or field code" value="${esc(state.search)}">
        <select class="form-input" id="tid-k" style="max-width:170px">${[['', 'Tappers & caretakers'], ['tapper', 'Tappers (TP)'], ['caretaker', 'Caretakers (CT)']].map(([k, l]) => `<option value="${k}" ${state.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select class="form-input" id="tid-f" style="max-width:200px">${[['all', 'All'], ['notprinted', 'Not printed yet'], ['printed', 'Printed'], ['nosig', 'Missing signature'], ['noid', 'No ID yet']].map(([k, l]) => `<option value="${k}" ${state.filter === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select class="form-input" id="tid-paper" style="max-width:290px;min-width:250px"><option value="a4">A4 sheet – 4 cards per page</option><option value="card">ID card printer – 1 card per page</option></select>
        <button class="btn btn-primary" id="tid-print" disabled>🖨 Print selected</button>
        <button class="btn btn-secondary" id="tid-hist">📜 Printing history</button>
        <button class="btn btn-ghost" id="tid-set">⚙ ID numbering</button>
      </div>
      <div id="tid-missing"></div>
      <div id="tid-body" class="loading-inline">Loading…</div></div>`;
    $('#tid-paper', wrap).value = paperPref();
    $('#tid-paper', wrap).onchange = (e) => { try { localStorage.setItem('harvest.idPaper', e.target.value); } catch (x) {} };
    let data = null, timer = 0;
    const draw = () => {
      const body = $('#tid-body', wrap); body.classList.remove('loading-inline');
      const q = state.search.toLowerCase();
      const list = data.tappers.filter((t) => (!state.kind || t.kind === state.kind) && (!q || [t.name, t.tapperId, t.fieldCode, t.cluster, t.assignedArea].some((v) => String(v || '').toLowerCase().includes(q)))
        && (state.filter === 'all' || (state.filter === 'notprinted' && t.tapperId && !t.printCount) || (state.filter === 'printed' && t.printCount)
          || (state.filter === 'nosig' && !t.hasSignature) || (state.filter === 'noid' && !t.tapperId)));
      const nx = (st) => st ? st.prefix + (st.digits ? String(st.next).padStart(st.digits, '0') : st.next) : '';
      const nT = data.tappers.filter((t) => t.kind !== 'caretaker').length, nC = data.tappers.length - nT;
      $('#tid-count', wrap).textContent = `${nT} tapper(s) • ${nC} caretaker(s) • next ${nx(data.settings)} / ${nx(data.settingsCaretaker)}`;
      $('#tid-missing', wrap).innerHTML = data.missing ? `<div class="banner banner-warn small">${data.missing} tapper(s)/caretaker(s) enrolled before ID cards existed have no ID yet. <button class="btn btn-sm btn-secondary" id="tid-assign">Give them IDs</button></div>` : '';
      body.innerHTML = `<div class="table-wrap"><table class="table id-table"><thead><tr><th><input type="checkbox" id="tid-all" title="Select all shown"></th><th>ID No.</th><th>Type</th><th>Name</th><th>Field</th><th>Cluster / Area</th><th>Signature</th><th>Printed</th><th></th></tr></thead><tbody>
        ${list.map((t) => `<tr><td><input type="checkbox" data-sel="${esc(t.txnId)}" ${state.sel.has(t.txnId) ? 'checked' : ''} ${t.tapperId ? '' : 'disabled'}></td>
          <td class="mono"><b>${esc(t.tapperId || '—')}</b></td><td><span class="badge ${t.kind === 'caretaker' ? 'badge-amber' : 'badge-green'}">${t.kind === 'caretaker' ? 'Caretaker' : 'Tapper'}</span></td><td>${esc(t.name)}</td><td class="mono">${esc(t.fieldCode)}</td><td>${esc(t.kind === 'caretaker' ? (t.assignedArea || t.cluster) : t.cluster)}</td>
          <td>${t.hasSignature ? '<span class="id-ok">✓</span>' : '<span class="id-warn">⚠ missing</span>'}</td>
          <td class="small">${t.printCount ? `<b>${t.printCount}×</b> • ${App.fmtDateTime(t.lastPrintedAt)}<br><span class="muted">${esc(t.lastPrintedBy)} • ${esc(t.lastStatus)}</span>` : '<span class="muted">Not printed</span>'}</td>
          <td class="nowrap"><button class="btn btn-ghost btn-sm" data-view="${esc(t.txnId)}">View</button>${t.tapperId ? `<button class="btn btn-secondary btn-sm" data-print="${esc(t.txnId)}">${t.printCount ? 'Reprint' : 'Print'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Nobody matches.</td></tr>'}
        </tbody></table></div>`;
      const upd = () => { $('#tid-print', wrap).disabled = !state.sel.size; $('#tid-print', wrap).textContent = `🖨 Print selected (${state.sel.size})`; };
      $$('[data-sel]', body).forEach((cb) => cb.onchange = () => { if (cb.checked) state.sel.add(cb.dataset.sel); else state.sel.delete(cb.dataset.sel); upd(); });
      $('#tid-all', body).onchange = (e) => { list.filter((t) => t.tapperId).forEach((t) => { if (e.target.checked) state.sel.add(t.txnId); else state.sel.delete(t.txnId); }); draw(); };
      $$('[data-view]', body).forEach((b) => b.onclick = () => view(b.dataset.view, { preferServer: true }));
      $$('[data-print]', body).forEach((b) => b.onclick = () => printMany([b.dataset.print]));
      const as = $('#tid-assign', wrap); if (as) as.onclick = assignMissing;
      upd();
    };
    const load = async () => {
      try { data = await HarvestAPI.call('listTapperIds', {}, { timeout: 60000 }); draw(); }
      catch (e) { $('#tid-body', wrap).classList.remove('loading-inline'); $('#tid-body', wrap).innerHTML = `<p class="text-err">${esc(e.kind === 'network' ? 'Tapper ID Management needs a connection.' : e.message)}</p>`; }
    };
    async function printMany(ids) {
      App.loading(true, `Preparing ${ids.length} card(s)…`);
      const cards = [];
      try {
        for (let i = 0; i < ids.length; i += 4) cards.push(...await Promise.all(ids.slice(i, i + 4).map((id) => HarvestAPI.call('getIdCard', { txnId: id }, { timeout: 60000 }).then(prep))));
      } catch (e) { App.loading(false); toast(e.message, 'error'); return; }
      App.loading(false);
      await printCards(cards, () => { state.sel.clear(); load(); });
    }
    async function assignMissing() {
      if (!await App.confirmBox('Give Tapper IDs to earlier tappers?', `${data.missing} tapper(s) will get the next free numbers, oldest enrollment first. Existing IDs are never changed.`)) return;
      try { const r = await HarvestAPI.call('assignMissingTapperIds', {}); toast(r.assigned.length + ' ID(s) assigned', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
    }
    $('#tid-q', wrap).oninput = (e) => { state.search = e.target.value; clearTimeout(timer); timer = setTimeout(() => data && draw(), 150); };
    $('#tid-f', wrap).onchange = (e) => { state.filter = e.target.value; draw(); };
    $('#tid-k', wrap).onchange = (e) => { state.kind = e.target.value; draw(); };
    $('#tid-print', wrap).onclick = () => printMany(Array.from(state.sel));
    $('#tid-hist', wrap).onclick = history;
    $('#tid-set', wrap).onclick = () => settings(data && data.settings, data && data.settingsCaretaker, load);
    load();
    return wrap;
  };

  async function history() {
    App.loading(true, 'Loading printing history…');
    let h; try { h = (await HarvestAPI.call('getIdPrintHistory', {})).history; } catch (e) { App.loading(false); toast(e.message, 'error'); return; }
    App.loading(false);
    const q = await HarvestDB.getConfig(QUEUE_KEY, []);
    modal({ title: '📜 Tapper ID printing history', wide: true, body: `
      ${q.length ? `<div class="banner banner-warn small">${q.length} print record(s) on this device are waiting to be sent.</div>` : ''}
      <div class="table-wrap" style="max-height:60vh"><table class="table"><thead><tr><th>Date</th><th>Time</th><th>Tapper ID</th><th>Name</th><th>Field</th><th>Printed by</th><th>#</th><th>Status</th><th>Paper</th></tr></thead><tbody>
      ${h.map((r) => `<tr><td>${esc(r.datePrinted)}</td><td>${esc(r.timePrinted)}</td><td class="mono"><b>${esc(r.tapperId)}</b></td><td>${esc(r.tapperName)}</td><td class="mono">${esc(r.fieldCode)}</td><td>${esc(r.printedByName || r.printedBy)}</td><td>${esc(r.printCount)}</td><td>${esc(r.printStatus)}</td><td class="small">${r.paper === 'card' ? 'Card printer' : 'A4'}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No cards printed yet.</td></tr>'}
      </tbody></table></div>` });
  }

  function settings(st, sc, done) {
    st = st || { prefix: 'TP-', next: 1, digits: 0 }; sc = sc || { prefix: 'CT-', next: 1, digits: 0 };
    const block = (k, x, title, eg) => `<h4 class="mt">${title}</h4><div class="form-grid">
      <div class="form-group"><label class="form-label">Prefix</label><input class="form-input" id="ids-p-${k}" value="${esc(x.prefix)}"></div>
      <div class="form-group"><label class="form-label">Next number</label><input class="form-input" type="number" min="1" id="ids-n-${k}" value="${esc(x.next)}"></div>
      <div class="form-group"><label class="form-label">Minimum digits</label><select class="form-input" id="ids-d-${k}">${[0, 3, 4, 5].map((n) => `<option value="${n}" ${Number(x.digits) === n ? 'selected' : ''}>${n ? n + ' (e.g. ' + eg + '1'.padStart(n, '0') + ')' : 'None (e.g. ' + eg + '36)'}</option>`).join('')}</select></div></div>`;
    modal({ title: '⚙ ID numbering', wide: true, body: `
      <p class="small muted">New tappers and caretakers get the next number of their own series automatically. If you already gave out paper IDs (e.g. up to TP-35), set the next number to 36. A number that is already used is always skipped.</p>
      ${block('tapper', st, '🌴 Tapper ID (SAP SUPPLIER ID)', 'TP-')}${block('caretaker', sc, '🧑‍🌾 Caretaker ID', 'CT-')}
      <div class="form-error hidden" id="ids-err"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async () => {
        try {
          for (const k of ['tapper', 'caretaker']) await HarvestAPI.call('saveIdSettings', { kind: k, prefix: $('#ids-p-' + k).value, next: Number($('#ids-n-' + k).value), digits: Number($('#ids-d-' + k).value) });
          toast('Numbering saved', 'success'); done && done();
        } catch (e) { const er = $('#ids-err'); er.textContent = e.message; er.classList.remove('hidden'); return false; }
      } }] });
  }

  // ---------------------------------------------------------------------------
  // Hooks used by other pages
  // ---------------------------------------------------------------------------
  /** Box shown on the submission result page of a tapper enrollment. */
  async function resultBox(rec) {
    if (!rec || rec.formType !== 'enrollment' || !/tapper|caretaker/i.test(String((rec.data || {}).enrollType || ''))) return '';
    const w = /caretaker/i.test(String(rec.data.enrollType)) ? 'Caretaker' : 'Tapper';
    if (rec.tapperId) return `<div class="idbox"><div><div class="small muted">✅ Registration successful – ${w} ID</div><div class="idnum">${esc(rec.tapperId)}</div></div><button class="btn btn-primary" data-view-id="${esc(rec.txnId)}">🪪 VIEW MY ID</button></div>`;
    return `<div class="idbox pending"><div><div class="small"><b>✅ Registration saved.</b> The ${w} ID number is given by the server as soon as this record syncs.</div><div class="idnum">Pending sync</div></div><button class="btn btn-secondary" data-view-id="${esc(rec.txnId)}">🪪 VIEW MY ID (preview)</button></div>`;
  }
  function wire(root) { $$('[data-view-id]', root).forEach((b) => b.onclick = () => view(b.dataset.viewId)); }

  App.idcard = { view, cardHtml, printCards, printDoc, resultBox, wire, flushQueue };
})();
