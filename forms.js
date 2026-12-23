/**
 * Harvest OMS – Form engine (forms.js)
 * All eight data-collection modules are declared in FORM_DEFS and rendered by one
 * engine: master-data dropdowns, camera/photo capture, signature pad, validation,
 * review screen, offline validation against cached history, local-first saving.
 */
(function () {
  'use strict';
  const App = window.App;
  const { $, $$, esc, toast, modal, confirmBox, fmtDateTime } = App;
  const S = HARVEST_STATUS;

  // ---------------------------------------------------------------------------
  // Form definitions (field names match the Google Sheets columns in Code.gs)
  // ---------------------------------------------------------------------------
  const num = (name, label, opts) => Object.assign({ name, label, type: 'number', required: true, min: 0, step: 1 }, opts || {});
  const sel = (name, label, source, opts) => Object.assign({ name, label, type: 'select', source, required: true }, opts || {});
  /** Photos with the Harvest OMS stamp (date, GPS, area, who) drawn in when taken */
  const photos = (label, opts) => Object.assign({ name: 'photoUrls', label, type: 'photo', multiple: 3, required: true, stamp: true, hint: 'Up to 3 photos. The date, GPS, area and your name are stamped on each photo.' }, opts || {});
  const farmer = (name, parent) => ({ name, label: 'Farmer Name', type: 'combo', source: 'farmerNames', parentField: parent, required: true, maxlength: 120, placeholder: 'Type or pick the farmer', hint: 'Farmers listed under the field code in Master Data are suggested.' });
  /** Area: Cluster → Field Code → Farmer Name, plus supervisor */
  const area = () => [sel('cluster', 'Cluster', 'clusters'), sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'cluster' }), farmer('farmerName', 'fieldCode'), sel('supervisor', 'Supervisor', 'supervisors')];
  const link = (name, label, kind, list, hint) => ({ name, label, type: 'link', link: kind + '.' + list, parentField: 'fieldCode', required: false, hint });
  const dt = (name, label) => ({ name, label, type: 'date', required: true, defaultToday: true, maxToday: true });

  const FORM_DEFS = {
    operational_palm: {
      route: 'operational-palm', label: 'Operational Palm', icon: '🌴', prefix: 'OPR', timestamp: true, weekly: true,
      desc: 'Weekly report per tapper per category. This week is chosen for you – pick an earlier week only for a late report.',
      fields: [
        { name: 'weekOf', label: 'Week', type: 'weekpick', required: true, weeksBack: 8, hint: 'This week is chosen for you. Pick an earlier week only for a report that was not submitted on time.' },
        sel('category', 'Category', 'categories'), sel('fieldCode', 'Field Code', 'fieldCodes'),
        sel('tapperName', 'Tapper Name', 'tapperNames', { parentField: 'fieldCode' }),
        sel('tapperStatus', 'Tapper Status', 'tapperStatuses', { hint: 'Choose Resigned / Transferred / AWOL when the tapper has left – their palms stop counting from this report.' }),
        num('ladderCount', 'Ladder Count'), num('activePalm', 'Active Palm'), num('operationalPalm', 'Operational Palm'),
        num('preOpPalm', 'Pre-Operational Palm'), num('availablePalm', 'Available Palm'), num('unavailablePalm', 'Unavailable Palm'),
        num('inactivePalm', 'Inactive Palm'), num('restPalm', 'Rest Palm'),
        sel('caretaker', 'Caretaker', 'caretakerNames', { parentField: 'fieldCode' }), sel('hauler', 'Hauler', 'haulerNames')
      ]
    },
    enrollment: {
      route: 'enrollment', label: 'Tapper / Caretaker Enrollment', icon: '🪪', prefix: 'ENR', timestamp: true,
      desc: 'Register a tapper or caretaker with photo and e-signature.',
      fields: [
        sel('enrollType', 'Enrollment Type', 'enrollmentTypes'), { name: 'name', label: 'Full Name', type: 'text', required: true, maxlength: 120, autocomplete: 'off' },
        { name: 'birthday', label: 'Birthday', type: 'date', required: true, maxToday: true }, sel('fieldCode', 'Field Code', 'fieldCodes'),
        sel('enrollStatus', 'Status', 'enrollmentStatuses'), sel('supervisor', 'Supervisor', 'supervisors'),
        { name: 'barangay', label: 'Barangay', type: 'text', required: false, maxlength: 80, placeholder: 'Shown on the ID card' },
        sel('assignedArea', 'Assigned Area', 'assignedAreas', { required: false, fallbackText: true, hint: 'Caretakers: shown on the Caretaker ID (e.g. Rented, Owned).' }),
        { name: 'dateStarted', label: 'Date Started', type: 'date', required: false, maxFutureDays: 365, hint: 'Shown on the ID card. Can be a future date when the ID is made before the start. Leave blank to use today.' },
        { name: 'photoUrl', label: 'Picture / Photo', type: 'photo', required: true, hint: 'ID card portrait – no stamp is added to this photo.' },
        { name: 'signatureUrl', label: 'E-Signature', type: 'signature', required: true }
      ]
    },
    weekly_inventory: {
      route: 'weekly-inventory', label: 'Weekly Inventory', icon: '📦', prefix: 'INV', timestamp: true,
      desc: 'Count inventory items in a field. Add one line per item.',
      fields: [sel('fieldCode', 'Field Code', 'fieldCodes'), photos('Photo of the items')],
      lineLabel: 'Item', lineFields: [
        sel('itemCode', 'Item Code', 'itemCodes'), { name: 'numberMarkings', label: 'Number Markings', type: 'text', required: true, placeholder: 'e.g. 001–025', maxlength: 80 },
        num('quantity', 'Quantity'), sel('invStatus', 'Status', 'inventoryStatuses')
      ]
    },
    kubo_registration: {
      route: 'kubo-registration', label: 'Kubo Registration', icon: '🛖', prefix: 'KUB', timestamp: true,
      desc: 'Register a kubo and its nipa requirement.',
      fields: [sel('fieldCode', 'Field Code', 'fieldCodes'), num('nipaQty', 'Nipa Quantity'),
        { name: 'dateStart', label: 'Date Start', type: 'date', required: true }, { name: 'dateEnd', label: 'Date End', type: 'date', required: true }, photos('Photo of the kubo')]
    },
    incident_report: {
      route: 'incident-report', label: 'Incident Report', icon: '⚠️', prefix: 'INC', timestamp: true,
      desc: 'Document a field incident. GPS and weather are attached automatically when available.',
      fields: [
        sel('fieldCode', 'Field Code (if applicable)', 'fieldCodes', { required: false }),
        { name: 'what', label: 'What happened', type: 'textarea', required: true, maxlength: 2000 },
        { name: 'whenField', label: 'When', type: 'datetime-local', required: true, defaultNow: true },
        { name: 'whereField', label: 'Where', type: 'text', required: true, maxlength: 300, placeholder: 'Location / landmark' },
        { name: 'how', label: 'How it happened', type: 'textarea', required: true, maxlength: 2000 },
        { name: 'evidenceUrls', label: 'Evidence photos (up to 5)', type: 'photo', multiple: 5, required: true, stamp: true, hint: 'The date, GPS, area and your name are stamped on each photo.' }
      ]
    },
    nipa_request: {
      route: 'nipa-request', label: 'Nipa Request', icon: '🍃', prefix: 'NIP',
      desc: 'Request nipa delivery to a dropping point.',
      fields: [
        { name: 'reqDate', label: 'Date', type: 'date', required: true, defaultToday: true },
        sel('municipality', 'Municipality', 'municipalities'), sel('cluster', 'Cluster', 'clusters', { parentField: 'municipality' }),
        sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'cluster' }), sel('droppingPoint', 'Dropping Point', 'droppingPoints', { parentField: 'municipality' }),
        num('quantity', 'Quantity', { min: 1 }), sel('category', 'Category', 'nipaCategories'), sel('supervisor', 'Supervisor', 'supervisors'), photos('Photo of the kubo / site')
      ]
    },
    material_request: {
      route: 'material-request', label: 'Material Request', icon: '🧰', prefix: 'MAT',
      desc: 'Request materials. Add one line per item.',
      fields: [
        { name: 'reqDate', label: 'Date', type: 'date', required: true, defaultToday: true },
        sel('requestedBy', 'Requested By', 'requestedBy'), sel('supervisor', 'Supervisor', 'supervisors'),
        sel('clusterNum', 'Cluster Number', 'clusters'), sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'clusterNum' }), photos('Photo')
      ],
      lineLabel: 'Material', lineFields: [sel('itemCode', 'Item Code', 'itemCodes'), num('quantity', 'Quantity', { min: 1 }), sel('purpose', 'Purpose', 'purposes')]
    },
    // ---- Materials: received (confirms a release) · damage · transfer ----
    material_received: {
      route: 'material-received', label: 'Material Received', icon: '📥', prefix: 'MRC', timestamp: true, group: 'materials',
      desc: 'Confirm materials that arrived. Pick the approved request – count what arrived and how many are damaged.',
      fields: [sel('cluster', 'Cluster', 'clusters', { required: false }), sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'cluster' }),
        Object.assign(link('requestTxn', 'Material Request', 'materials', 'releases', 'Approved requests of this field waiting to be received.'), { required: true }),
        sel('itemCode', 'Item Code', 'itemCodes'), dt('receivedDate', 'Date Received'), num('receivedQty', 'Quantity Received'), num('damagedQty', 'Damaged on Arrival', { required: false }),
        sel('supervisor', 'Supervisor', 'supervisors'), { name: 'remarks', label: 'Remarks', type: 'textarea', required: false, maxlength: 500 }, photos('Photo of the received materials')]
    },
    material_damage: {
      route: 'material-damage', label: 'Material Damage Report', icon: '💥', prefix: 'MDM', timestamp: true, group: 'materials',
      desc: 'Materials in a field that are broken, worn out, lost or stolen. They are taken off the expected weekly count.',
      fields: [sel('cluster', 'Cluster', 'clusters'), sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'cluster' }), sel('itemCode', 'Item Code', 'itemCodes'),
        dt('damageDate', 'Date'), num('quantity', 'Quantity', { min: 1 }), sel('reason', 'Reason', 'damageReasons'), sel('supervisor', 'Supervisor', 'supervisors'),
        { name: 'remarks', label: 'Remarks', type: 'textarea', required: false, maxlength: 500 }, photos('Photo of the damaged materials')]
    },
    material_return: {
      route: 'damage-return', label: 'Damage Return', icon: '↩️', prefix: 'MRT', timestamp: true, group: 'materials',
      desc: 'Damaged materials returned to the warehouse. Pick the damage report it closes.',
      fields: [sel('cluster', 'Cluster', 'clusters'), sel('fieldCode', 'Field Code', 'fieldCodes', { parentField: 'cluster' }),
        link('damageTxn', 'Damage report', 'materials', 'damages', 'Damage reports of this field not yet fully returned.'),
        sel('itemCode', 'Item Code', 'itemCodes'), dt('returnDate', 'Date Returned'), num('quantity', 'Quantity Returned', { min: 1 }), sel('supervisor', 'Supervisor', 'supervisors'),
        { name: 'remarks', label: 'Remarks', type: 'textarea', required: false, maxlength: 500 }, photos('Photo of the returned materials')]
    },
    material_transfer: {
      route: 'material-transfer', label: 'Material Transfer', icon: '🔀', prefix: 'MTR', timestamp: true, group: 'materials',
      desc: 'Materials moved from one field to another. The expected count goes down in one field and up in the other.',
      fields: [sel('cluster', 'From Cluster', 'clusters'), sel('fieldCode', 'From Field Code', 'fieldCodes', { parentField: 'cluster' }),
        sel('toCluster', 'To Cluster', 'clusters', { scoped: false }), sel('toFieldCode', 'To Field Code', 'fieldCodes', { parentField: 'toCluster', scoped: false }),
        sel('itemCode', 'Item Code', 'itemCodes'), dt('transferDate', 'Date Transfer'), num('quantity', 'Quantity', { min: 1 }), sel('supervisor', 'Supervisor', 'supervisors'),
        { name: 'remarks', label: 'Remarks', type: 'textarea', required: false, maxlength: 500 }, photos('Photo of the moved materials')]
    },
    ladder_request: {
      route: 'ladder-request', label: 'Ladder Request', icon: '🪜', prefix: 'LAD',
      desc: 'Request ladders for rented palms.',
      fields: [
        { name: 'reqDate', label: 'Date', type: 'date', required: true, defaultToday: true },
        sel('requestedBy', 'Requested By', 'requestedBy'), sel('requestCategory', 'Request Category', 'requestCategories'),
        sel('fieldCode', 'Field Code', 'fieldCodes'), num('rentedPalmCount', 'Count of Rented Palm'),
        num('ladderCount', 'Count of Ladder Request', { min: 1 }), num('stepsNeeded', 'Count of Steps Needed'),
        sel('droppingLocation', 'Dropping Location', 'droppingPoints'), sel('supervisor', 'Supervisor', 'supervisors'), photos('Photo of the palms / old ladders')
      ]
    },
    // ---- Ladder & nipa: delivery → installation → replacement (+ ladder transfer) ----
    ladder_delivery: {
      route: 'ladder-delivery', label: 'Ladder Delivery', icon: '🚚', prefix: 'LDV', timestamp: true, group: 'ladder',
      desc: 'Ladders delivered to a field. Pick the Ladder Request it answers.',
      fields: area().concat([link('requestTxn', 'Ladder Request', 'ladder', 'requests', 'Open requests of this field. Leave empty if it is not in the list.'), dt('deliveryDate', 'Date Delivery'),
        sel('bambooType', 'Type of Bamboo', 'bambooTypes'), num('quantity', 'Ladder Quantity', { min: 1 }), photos('Photo of the delivered ladders')])
    },
    ladder_installation: {
      route: 'ladder-installation', label: 'Ladder Installation', icon: '🔧', prefix: 'LIN', timestamp: true, group: 'ladder',
      desc: 'Ladders installed on the palms. Their age counts from this date.',
      fields: area().concat([link('deliveryTxn', 'Delivery', 'ladder', 'deliveries', 'Delivered ladders of this field not yet installed.'), dt('installDate', 'Date Install'),
        num('quantity', 'Ladders Installed', { min: 1 }), photos('Photo of the installed ladders')])
    },
    ladder_replacement: {
      route: 'ladder-replacement', label: 'Ladder Replacement', icon: '♻️', prefix: 'LRP', timestamp: true, group: 'ladder',
      desc: 'Damaged or disposed ladders replaced with new ones. How long the old ones lasted is worked out automatically.',
      fields: area().concat([link('batchTxn', 'Ladders being replaced', 'ladder', 'batches', 'Installed ladders of this field.'), sel('reason', 'Reason', 'replacementReasons'),
        num('quantity', 'Ladders Replaced', { min: 1 }), sel('bambooType', 'Type of Bamboo (new ladders)', 'bambooTypes'), dt('deliveryDate', 'Date Delivered'), dt('installDate', 'Date Installation'),
        photos('Photo of the damaged / disposed ladders')])
    },
    ladder_transfer: {
      route: 'ladder-transfer', label: 'Ladder Transfer', icon: '↔️', prefix: 'LTR', timestamp: true, group: 'ladder',
      desc: 'Installed ladders moved to another field. Their age keeps counting.',
      fields: [sel('cluster', 'From Cluster', 'clusters'), sel('fieldCode', 'From Field Code', 'fieldCodes', { parentField: 'cluster' }), farmer('farmerName', 'fieldCode'),
        link('batchTxn', 'Ladders being moved', 'ladder', 'batches', 'Installed ladders of the field they come from.'), dt('transferDate', 'Date Transfer'), num('quantity', 'Ladders Moved', { min: 1 }),
        sel('toCluster', 'To Cluster', 'clusters', { scoped: false }), sel('toFieldCode', 'To Field Code', 'fieldCodes', { parentField: 'toCluster', scoped: false }), Object.assign(farmer('toFarmerName', 'toFieldCode'), { label: 'To Farmer Name' }),
        sel('supervisor', 'Supervisor', 'supervisors'), photos('Photo of the moved ladders')]
    },
    nipa_delivery: {
      route: 'nipa-delivery', label: 'Nipa Delivery', icon: '🚚', prefix: 'NDV', timestamp: true, group: 'nipa',
      desc: 'Nipa delivered for a kubo. Pick the Nipa Request it answers.',
      fields: area().concat([link('requestTxn', 'Nipa Request', 'nipa', 'requests', 'Open requests of this field. Leave empty if it is not in the list.'), dt('deliveryDate', 'Date Delivery'),
        num('quantity', 'Quantity (nipa)', { min: 1 }), photos('Photo of the delivered nipa')])
    },
    nipa_installation: {
      route: 'nipa-installation', label: 'Nipa Installation', icon: '🔧', prefix: 'NIN', timestamp: true, group: 'nipa',
      desc: 'Nipa installed on the kubo. Its age counts from this date.',
      fields: area().concat([link('deliveryTxn', 'Delivery', 'nipa', 'deliveries', 'Delivered nipa of this field not yet installed.'), dt('installDate', 'Date Install'),
        num('quantity', 'Quantity installed', { min: 1 }), photos('Photo of the kubo')])
    },
    nipa_replacement: {
      route: 'nipa-replacement', label: 'Nipa Replacement', icon: '♻️', prefix: 'NRP', timestamp: true, group: 'nipa',
      desc: 'Damaged or disposed nipa replaced. How long the old nipa lasted is worked out automatically.',
      fields: area().concat([link('batchTxn', 'Nipa being replaced', 'nipa', 'batches', 'Installed nipa of this field.'), sel('reason', 'Reason', 'replacementReasons'),
        num('quantity', 'Quantity replaced', { min: 1 }), dt('deliveryDate', 'Date Delivered'), dt('installDate', 'Date Installation'), photos('Photo of the damaged / disposed nipa')])
    }
  };
  Object.keys(FORM_DEFS).forEach((k) => { FORM_DEFS[k].type = k; });

  function isoWeek(isoTs) {
    const d0 = new Date(isoTs); const t = new Date(Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate()));
    const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3);
    const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
    return 1 + Math.round(((t - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  }
  const ymdL = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function weekLabel(monYmd) {
    const m = new Date(monYmd + 'T12:00:00'), su = new Date(m); su.setDate(m.getDate() + 6);
    const f = (x) => x.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `Week ${isoWeek(monYmd + 'T12:00:00')} · ${f(m)} – ${f(su)}${m.getFullYear() !== new Date().getFullYear() ? ', ' + m.getFullYear() : ''}`;
  }
  function weekChoices(back) { const out = [], m = mondayOf(new Date()); for (let i = 0; i <= back; i++) { const x = new Date(m); x.setDate(m.getDate() - 7 * i); out.push(ymdL(x)); } return out; }
  function allFields(def) { return def.fields.concat(def.lineFields || []); }
  function fieldDef(type, name) { const d = FORM_DEFS[type]; return d ? allFields(d).find((f) => f.name === name) : null; }
  function labelFor(type, name) { if (name === 'weekNo') return 'Week No.'; const f = fieldDef(type, name); return f ? f.label : name; }
  function displayValue(type, name, value) {
    const f = fieldDef(type, name);
    if (value === undefined || value === null || value === '') return '—';
    if (f && f.type === 'select') return App.mdLabel(f.source, value);
    if (f && f.type === 'weekpick') return weekLabel(String(value).slice(0, 10));
    if (f && f.type === 'link') return App.assets ? App.assets.linkLabel(f.link, value) : value;
    if (f && f.type === 'photo') return Array.isArray(value) ? value.length + ' photo(s)' : value;
    if (f && (f.type === 'date')) return App.fmtDate(value);
    if (f && f.type === 'datetime-local') return fmtDateTime(value);
    return value;
  }

  // ---------------------------------------------------------------------------
  // Image helpers
  // ---------------------------------------------------------------------------
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read the photo')); i.src = src; }); }
  let LOGO = null;
  /** Draws the Harvest OMS stamp into the photo (cannot be removed later). */
  async function stampPhoto(dataUrl, info) {
    const im = await loadImg(dataUrl);
    if (!LOGO) { try { LOGO = await loadImg('./icons/icon-192.png'); } catch (e) { LOGO = false; } }
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d'), w = c.width, h = c.height, s = Math.max(0.3, Math.min(w, h) / 900);
    x.drawImage(im, 0, 0);
    const pad = 22 * s, lh = 31 * s;
    const t = info.when, pz = (n) => String(n).padStart(2, '0');
    const when = t.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) + ' · ' + t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const g = info.gps;
    const lines = ['📅 ' + when, '📍 ' + (g ? `${Math.abs(g.lat).toFixed(5)}° ${g.lat >= 0 ? 'N' : 'S'}, ${Math.abs(g.lon).toFixed(5)}° ${g.lon >= 0 ? 'E' : 'W'}  (±${Math.round(g.accuracy || 0)} m)` : 'GPS not available')];
    if (info.area) lines.push('🏷 ' + info.area);
    lines.push('👤 ' + info.who);
    const bh = pad * 2 + 46 * s + lines.length * lh;
    const gr = x.createLinearGradient(0, h - bh - 60 * s, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.3, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,.82)');
    x.fillStyle = gr; x.fillRect(0, h - bh - 60 * s, w, bh + 60 * s);
    const fit = (txt, max) => { let o = txt; while (x.measureText(o).width > max && o.length > 4) o = o.slice(0, -2); return o === txt ? o : o + '…'; };
    let y = h - bh + pad;
    if (LOGO) x.drawImage(LOGO, pad, y - 4 * s, 52 * s, 52 * s);
    x.textBaseline = 'top'; x.fillStyle = '#fff'; x.font = `800 ${26 * s}px Inter, system-ui, sans-serif`;
    x.fillText(fit('Harvest OMS · ' + info.form, w - pad * 2 - 64 * s), pad + 64 * s, y - 2 * s);
    x.fillStyle = '#E9C65A'; x.font = `700 ${19 * s}px Inter, system-ui, sans-serif`; x.fillText(fit(info.ref, w - pad * 2 - 64 * s), pad + 64 * s, y + 27 * s);
    y += 58 * s; x.fillStyle = '#fff'; x.font = `600 ${21 * s}px Inter, system-ui, sans-serif`;
    lines.forEach((l) => { x.fillText(fit(l, w - pad * 2), pad, y); y += lh; });
    let cy = pad;
    const chip = (txt, bg, right) => { let fs = 19 * s; x.font = `700 ${fs}px Inter, system-ui, sans-serif`; while (x.measureText(txt).width + 28 * s > w - pad * 2 && fs > 8) { fs -= 1; x.font = `700 ${fs}px Inter, system-ui, sans-serif`; }
      const tw = x.measureText(txt).width, cw = tw + 28 * s, ch = fs + 19 * s, cx = right ? w - cw - pad : pad;
      x.fillStyle = bg; x.beginPath(); if (x.roundRect) x.roundRect(cx, cy, cw, ch, ch / 2); else x.rect(cx, cy, cw, ch); x.fill(); x.fillStyle = '#fff'; x.fillText(txt, cx + 14 * s, cy + 9 * s); cy += ch + 8 * s; };
    if (info.gallery) chip('⚠ From gallery · photo date ' + info.gallery.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) + ' ' + pz(info.gallery.getHours()) + ':' + pz(info.gallery.getMinutes()), '#C0392B', false);
    if (info.weather && info.weather.condition) chip(`🌤 ${Math.round(info.weather.temperature)}°C · ${info.weather.condition}`, 'rgba(0,0,0,.45)', false);
    return c.toDataURL('image/jpeg', 0.8);
  }
  async function compressImage(file, maxSide, quality) {
    if (!/^image\//.test(file.type)) throw new Error('Please choose an image file');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read image')); i.src = url; });
      const scale = Math.min(1, (maxSide || 1280) / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', quality || 0.75);
    } finally { URL.revokeObjectURL(url); }
  }
  function dataUrlBytes(d) { return Math.round((d.length - d.indexOf(',') - 1) * 3 / 4); }

  // ---------------------------------------------------------------------------
  // Signature pad
  // ---------------------------------------------------------------------------
  function initSignature(canvas, onChange, existing) {
    const ctx = canvas.getContext('2d');
    let drawing = false, dirty = false, last = null;
    let lastW = 0;
    function resize() {
      const r = canvas.getBoundingClientRect();
      if (r.width < 2 || r.width === lastW) return;   // not laid out yet, or unchanged
      lastW = r.width;
      const ratio = window.devicePixelRatio || 1;
      const snapshot = dirty ? canvas.toDataURL() : existing;
      canvas.width = Math.max(1, r.width * ratio); canvas.height = Math.max(1, r.height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#13261c';
      if (snapshot) { const i = new Image(); i.onload = () => ctx.drawImage(i, 0, 0, r.width, r.height); i.src = snapshot; dirty = !!snapshot; }
    }
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (e) => { if (canvas.width < 2) resize(); drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#13261c'; ctx.fill(); });
    canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; dirty = true; e.preventDefault(); });
    const end = () => { if (!drawing) return; drawing = false; dirty = true; onChange(canvas.toDataURL('image/png')); };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('pointerleave', end);
    if ('ResizeObserver' in window) new ResizeObserver(() => resize()).observe(canvas);
    else { setTimeout(resize, 50); window.addEventListener('resize', resize); }
    return { clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; existing = null; onChange(null); } };
  }

  // ---------------------------------------------------------------------------
  // Offline validation (runs on device with cached rules + history)
  // ---------------------------------------------------------------------------
  async function localValidate(type, data, txnId) {
    const base = App.state.baseline;
    const out = { status: 'Valid', discrepancies: [], checkedAt: new Date().toISOString(), source: 'device' };
    const user = App.user;
    const push = (d) => out.discrepancies.push(Object.assign({ refNo: HarvestIds.refNo('DSC'), detectedAt: new Date().toISOString(), detectedBy: 'device', resolutionStatus: 'Unreviewed' }, d));
    const assigned = String(user.assignedFields || '').toUpperCase();
    if (data.fieldCode && assigned && assigned !== 'ALL' && !['Administrator', 'Management'].includes(user.role) &&
        !assigned.split(',').map((x) => x.trim()).includes(String(data.fieldCode).toUpperCase())) {
      push({ category: 'Invalid Personnel Assignment', fieldName: 'fieldCode', newValue: data.fieldCode, reason: `You are not assigned to field ${data.fieldCode}` });
    }
    const local = (await HarvestDB.byIndex('submissions', 'formType', type)).filter((r) => r.txnId !== txnId);
    if (type === 'enrollment') {
      const key = String(data.name || '').toLowerCase().replace(/\s+/g, ' ').trim() + '|' + String(data.birthday || '').slice(0, 10);
      const hitLocal = local.find((r) => (String(r.data.name || '').toLowerCase().replace(/\s+/g, ' ').trim() + '|' + r.data.birthday) === key);
      const hitServer = base && (base.enrollKeys || []).includes(key);
      if (hitLocal || hitServer) push({ category: 'Duplicate Submission', fieldName: 'name', newValue: data.name, prevValue: hitLocal ? hitLocal.refNo : 'server record', reason: `Possible duplicate enrollment of ${data.name} (${data.birthday})` });
      if (!base) out.status = 'Pending Server Validation';
    }
    const leftStatus = type === 'operational_palm' && (() => { const it = App.mdList('tapperStatuses').find((x) => x.key === data.tapperStatus); return it ? /left|separated|inactive/i.test(it.parent || '') : /resign|transfer|terminat|awol|left|quit/i.test(data.tapperStatus || ''); })();
    const rules = base && base.rules && !leftStatus ? base.rules.filter((r) => r.formType === type) : [];
    if (rules.length || (!base && !leftStatus && (type === 'operational_palm' || type === 'weekly_inventory'))) {
      const keyFor = (x) => (type === 'weekly_inventory' ? x.fieldCode + '|' + x.itemCode : type === 'operational_palm' ? x.fieldCode + '|' + String(x.tapperName || '').toUpperCase() + '|' + x.category : x.fieldCode);
      const key = keyFor(data);
      let prev = base && base.baselines && base.baselines[type] ? base.baselines[type][key] : null;
      // newer, non-flagged records on this device take precedence over the downloaded baseline
      const keyOf = (r) => keyFor(r.data);
      const newerLocal = local.filter((r) => keyOf(r) === key && r.syncStatus !== S.REVIEW && (!r.validation || r.validation.status !== 'Flagged') && (!prev || r.createdAt > prev._ts))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      if (newerLocal) { prev = Object.assign({ _ts: newerLocal.createdAt, _txnId: newerLocal.txnId }, newerLocal.data); }
      if (!prev) {
        out.status = 'Pending Server Validation';
        out.note = base ? 'No previous accepted report for this field on this device' : 'Validation history not downloaded yet';
      } else {
        rules.forEach((r) => {
          const cur = Number(data[r.fieldName]);
          if (isNaN(cur)) return;
          // the 7 palm counts are checked by the palm rules before submit (stages + ladders) – a normal move is not a discrepancy
          if (type === 'operational_palm' && ['availablePalm', 'preOpPalm', 'operationalPalm', 'activePalm', 'inactivePalm', 'restPalm', 'unavailablePalm'].includes(r.fieldName) && r.ruleType !== 'max') return;
          if (r.ruleType === 'max') { if (cur > r.threshold) push({ category: r.category, fieldName: r.fieldName, newValue: cur, prevValue: r.threshold, difference: cur - r.threshold, reason: `${labelFor(type, r.fieldName)} exceeds maximum ${r.threshold}` }); return; }
          if (prev[r.fieldName] === undefined) return;
          const p = Number(prev[r.fieldName]) || 0;
          const diff = Math.round((cur - p) * 10000) / 10000;
          if (r.ruleType === 'compare_abs' && Math.abs(diff) > r.threshold) push({ category: r.category, fieldName: r.fieldName, prevValue: p, newValue: cur, difference: diff, prevTxnId: prev._txnId, reason: `${labelFor(type, r.fieldName)} changed by ${diff > 0 ? '+' : ''}${diff} (allowed ±${r.threshold})` });
          else if (r.ruleType === 'compare_pct' && p > 0 && Math.abs(diff) / p * 100 > r.threshold) push({ category: r.category, fieldName: r.fieldName, prevValue: p, newValue: cur, difference: diff, prevTxnId: prev._txnId, reason: `${labelFor(type, r.fieldName)} changed ${Math.round(diff / p * 100)}% (limit ${r.threshold}%)` });
        });
      }
    }
    if (out.discrepancies.length) out.status = 'Flagged';
    return out;
  }

  // ---------------------------------------------------------------------------
  // Form controller
  // ---------------------------------------------------------------------------
  let linkOpts = null;   // link dropdown options for the form being drawn (set by renderForm)
  function fieldHtml(f, value, prefix) {
    const id = (prefix || '') + f.name;
    const req = f.required ? ' <span class="required">*</span>' : '';
    let input = '';
    const v = value === undefined || value === null ? '' : value;
    if (f.type === 'weekpick') {
      const cur = ymdL(mondayOf(new Date())), list = weekChoices(f.weeksBack || 8), val = v && list.includes(String(v).slice(0, 10)) ? String(v).slice(0, 10) : cur;
      input = `<select class="form-input" name="${id}" data-weekpick>${list.map((w) => `<option value="${w}" ${w === val ? 'selected' : ''}>${esc(weekLabel(w))}${w === cur ? ' (this week)' : ' – late report'}</option>`).join('')}</select><div class="form-hint text-warn ${val === cur ? 'hidden' : ''}" data-late>⚠ Late report – it will count in the week you picked, not this week.</div>`;
    } else if (f.type === 'combo') {
      input = `<input type="text" class="form-input" name="${id}" value="${esc(v)}" list="dl-${id}" maxlength="${f.maxlength || 120}" placeholder="${esc(f.placeholder || '')}" autocomplete="off" data-combo="${f.source}" ${f.parentField ? `data-cparent="${(prefix || '') + f.parentField}"` : ''}><datalist id="dl-${id}"></datalist>`;
    } else if (f.type === 'link') {
      const opts = (linkOpts && linkOpts[f.link]) || [];
      input = `<select class="form-input" name="${id}" data-link="${f.link}" ${f.parentField ? `data-parent="${(prefix || '') + f.parentField}"` : ''}><option value="">— Not in the list / not linked —</option>${opts.map((o) => `<option value="${esc(o.key)}" data-parent="${esc(o.parent || '')}" data-farmer="${esc(o.farmer || '')}" data-qty="${o.qty === 0 ? 0 : o.qty || ''}" data-item="${esc(o.item || '')}" data-install="${esc(o.installDate || '')}" ${o.key === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select><div class="form-hint" data-link-info="${id}"></div>`;
    } else if (f.type === 'select') {
      const list = f.scoped === false ? App.mdList(f.source) : App.mdScoped(f.source);
      if (!list.length && f.fallbackText) {
        input = `<input type="text" class="form-input" name="${id}" value="${esc(v)}" maxlength="60" placeholder="${esc(f.placeholder || 'e.g. Rented')}">`;
      } else if (!list.length) {
        const scoped = ['fieldCodes', 'clusters', 'municipalities'].includes(f.source) && App.mdList(f.source).length;
        input = `<select class="form-input" name="${id}" disabled><option value="">${scoped ? 'None in your area' : 'No options – download master data'}</option></select>`
          + (scoped ? `<div class="form-hint text-warn">Your account's area (${esc(App.scopeText())}) has no matching ${esc(f.label)} in Master Data. Ask the administrator to check your cluster in Settings → Users.</div>` : '');
      } else {
        input = `<select class="form-input" name="${id}" data-source="${f.source}" ${f.parentField ? `data-parent="${(prefix || '') + f.parentField}"` : ''}><option value="">Select ${esc(f.label.replace(/\s*\(.*\)/, ''))}…</option>${list.map((o) => `<option value="${esc(o.key)}" data-parent="${esc(o.parent || '')}" ${o.key === v ? 'selected' : ''}>${esc(o.value)}</option>`).join('')}</select>`;
      }
    } else if (f.type === 'number') {
      input = `<input type="number" class="form-input" name="${id}" inputmode="numeric" min="${f.min || 0}" step="${f.step || 1}" value="${esc(v)}" placeholder="0">`;
    } else if (f.type === 'textarea') {
      input = `<textarea class="form-input" name="${id}" rows="4" maxlength="${f.maxlength || 2000}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
    } else if (f.type === 'photo') {
      input = `<div class="photo-field" data-photo="${id}" data-max="${f.multiple || 1}">
        <div class="photo-previews"></div>
        <div class="photo-actions">
          <label class="btn btn-secondary"><input type="file" accept="image/*" capture="environment" hidden data-photo-input="${id}">📷 Take photo</label>
          <label class="btn btn-ghost"><input type="file" accept="image/*" hidden ${f.multiple > 1 ? 'multiple' : ''} data-photo-input="${id}">🖼️ Choose file</label>
        </div></div>`;
    } else if (f.type === 'signature') {
      input = `<div class="sig-wrap"><canvas class="sig-pad" data-sig="${id}" aria-label="Signature pad"></canvas>
        <div class="sig-actions"><span class="muted small">Sign inside the box with your finger</span><button type="button" class="btn btn-ghost btn-sm" data-sig-clear="${id}">Clear</button></div></div>`;
    } else {
      const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const max = f.maxToday ? ` max="${App.todayLocal()}"` : f.maxFutureDays ? ` max="${plusDays(f.maxFutureDays)}"` : '';
      input = `<input type="${f.type}" class="form-input" name="${id}" value="${esc(v)}"${max} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} placeholder="${esc(f.placeholder || '')}" ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''}>`;
    }
    const wide = ['textarea', 'photo', 'signature'].includes(f.type) ? ' span-2' : '';
    return `<div class="form-group${wide}" data-field="${id}"><label class="form-label" for="${id}">${esc(f.label)}${req}</label>${input}${f.hint ? `<div class="form-hint">${esc(f.hint)}</div>` : ''}<div class="form-error hidden"></div></div>`;
  }

  async function renderForm(type, editRec) {
    const def = FORM_DEFS[type];
    if (!(App.perms.forms || []).includes(type)) {
      return `<div class="card"><h3>Not available for your role</h3><p class="muted">Your role (${esc(App.roleLabel(App.user.role))}) is not permitted to submit ${esc(def.label)}. This is also enforced by the server.</p></div>`;
    }
    const state = { attachments: {}, lines: 1, gps: null, weather: null, editRec: editRec || null, sigPads: {}, refNo: editRec ? editRec.refNo : HarvestIds.refNo(def.prefix) };
    linkOpts = def.fields.some((f) => f.type === 'link') && App.assets ? await App.assets.linkOptions(def) : null;
    const ladders = type === 'operational_palm' && App.assets ? await App.assets.ladderInfo() : null;
    const root = document.createElement('div');
    const mdOk = App.state.md && App.state.md.items && Object.keys(App.state.md.items).length;
    // a page can open a form filled in (e.g. "Confirm received" on Material Releasing)
    const pre = !editRec && App.state.prefill && App.state.prefill.type === type ? App.state.prefill.values : null;
    if (App.state.prefill && !editRec) App.state.prefill = null;
    const values = editRec ? editRec.data : (pre || {});
    if (editRec) {
      const atts = await HarvestDB.byIndex('attachments', 'txnId', editRec.txnId);
      atts.forEach((a) => { (state.attachments[a.field] = state.attachments[a.field] || []).push(a); });
    }
    const defaults = {};
    allFields(def).forEach((f) => {
      if (f.defaultToday) defaults[f.name] = App.todayLocal();
      if (f.defaultNow) { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); defaults[f.name] = d.toISOString().slice(0, 16); }
    });
    const v = (name) => (values[name] !== undefined ? values[name] : defaults[name]);

    root.innerHTML = `
      ${!mdOk ? `<div class="banner banner-warn">⚠️ Dropdown lists (master data) have not been downloaded on this device. Connect to the internet and open <a href="#settings">Settings → Refresh master data</a>.</div>` : ''}
      <div id="draft-slot"></div>
      <form class="card form-card" novalidate autocomplete="off">
        <div class="form-head">
          <div class="form-head-icon">${def.icon}</div>
          <div><h2>${esc(def.label)}${editRec ? ' <span class="badge badge-blue">Editing ' + esc(editRec.refNo) + '</span>' : ''}</h2><p class="muted">${esc(def.desc)}</p></div>
        </div>
        <div class="form-meta">
          ${def.weekly ? `<div class="meta-chip">📅 <span>Week</span> <b id="week-chip">${editRec && editRec.data.weekNo ? editRec.data.weekNo : isoWeek(new Date().toISOString())}</b></div>` : ''}
          ${def.timestamp ? `<div class="meta-chip">🕒 <span>Timestamp:</span> <b id="live-ts">${editRec ? fmtDateTime(editRec.createdAt) + ' (original)' : 'recorded automatically on submit'}</b></div>` : ''}
          <div class="meta-chip" id="gps-chip">📍 <span>Locating…</span></div>
          <div class="meta-chip" id="wx-chip">🌤️ <span>${App.online ? 'Weather after GPS fix' : 'Offline – weather will be retrieved later'}</span></div>
        </div>
        <div class="form-grid">${def.fields.map((f) => fieldHtml(f, v(f.name))).join('')}</div>
        ${def.lineFields ? `<div class="lines"><div class="lines-head"><h3>${esc(def.lineLabel)}s</h3>${editRec ? '' : `<button type="button" class="btn btn-secondary btn-sm" id="add-line">＋ Add ${esc(def.lineLabel.toLowerCase())}</button>`}</div><div id="lines-wrap"></div></div>` : ''}
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" id="btn-clear">Clear</button>
          <button type="button" class="btn btn-secondary btn-lg" id="btn-offline">💾 Save offline</button>
          <button type="submit" class="btn btn-primary btn-lg" id="btn-submit">Review &amp; submit</button>
        </div>
        <p class="muted small center">Every submission is saved on this device first, then sent to the server. Nothing is deleted until the server confirms receipt.</p>
      </form>`;

    const form = $('form', root);

    // ---- repeatable lines ----
    function addLine(vals) {
      const wrap = $('#lines-wrap', root);
      const i = state.lines++;
      const el = document.createElement('div');
      el.className = 'line-card';
      el.dataset.line = i;
      el.innerHTML = `<div class="line-head"><b>${esc(def.lineLabel)} <span class="line-no"></span></b><button type="button" class="btn btn-ghost btn-sm" data-remove-line>Remove</button></div>
        <div class="form-grid">${def.lineFields.map((f) => fieldHtml(f, vals ? vals[f.name] : undefined, `l${i}_`)).join('')}</div>`;
      $('[data-remove-line]', el).onclick = () => { if ($$('.line-card', root).length > 1) { el.remove(); renumber(); } else toast('At least one line is required', 'warn'); };
      wrap.appendChild(el);
      renumber();
    }
    function renumber() { $$('.line-card', root).forEach((c, idx) => { $('.line-no', c).textContent = '#' + (idx + 1); $('[data-remove-line]', c).classList.toggle('hidden', $$('.line-card', root).length === 1 || !!editRec); }); }
    if (def.lineFields) {
      state.lines = 0;
      addLine(editRec ? editRec.data : null);
      const add = $('#add-line', root);
      if (add) add.onclick = () => addLine();
    }

    // ---- dependent dropdowns (municipality → cluster → field → people) ----
    function applyParentFilters() {
      $$('select[data-parent]', form).forEach((s) => {
        const parentSel = form.querySelector(`[name="${s.dataset.parent}"]`) || form.querySelector(`[name="${s.dataset.parent.replace(/^l\d+_/, '')}"]`);
        const pv = parentSel ? parentSel.value : '';
        let visible = 0;
        $$('option', s).forEach((o) => {
          if (!o.value) return;
          const show = !pv || !o.dataset.parent || o.dataset.parent.toUpperCase() === pv.toUpperCase();
          o.hidden = !show; o.disabled = !show;
          if (show) visible++;
          if (!show && o.selected) s.value = '';
        });
        const grp = s.closest('.form-group');
        if (s.dataset.link) { const info = $('[data-link-info]', grp); if (info && pv && !visible) info.textContent = 'Nothing open for this field yet – leave it empty.'; else if (info && !s.value) info.textContent = ''; return; }
        let hint = $('.form-hint', grp);
        if (pv && !visible) { if (!hint) { hint = document.createElement('div'); hint.className = 'form-hint'; grp.appendChild(hint); } hint.textContent = 'No options linked to the selected ' + (parentSel ? parentSel.closest('.form-group').querySelector('label').textContent.replace('*', '').trim() : 'parent') + ' in master data.'; }
        else if (hint) hint.remove();
      });
      // farmer names: suggest the ones listed under the chosen field code
      $$('input[data-combo]', form).forEach((inp) => {
        const parentSel = inp.dataset.cparent ? form.querySelector(`[name="${inp.dataset.cparent}"]`) : null;
        const pv = parentSel ? parentSel.value.toUpperCase() : '';
        const dl = form.querySelector('#dl-' + inp.name);
        if (dl) dl.innerHTML = App.mdScoped(inp.dataset.combo).filter((o) => !pv || !o.parent || o.parent.toUpperCase() === pv).map((o) => `<option value="${esc(o.value)}"></option>`).join('');
      });
    }
    // a linked delivery / batch fills in what it knows, and a replacement shows how long the old ones lasted
    function linkInfo(sel) {
      const o = sel.selectedOptions[0], info = $(`[data-link-info="${sel.name}"]`, form);
      if (!o || !o.value) { if (info) info.textContent = ''; return; }
      const fm = form.querySelector('[name="farmerName"]'), q = form.querySelector('[name="quantity"]') || form.querySelector('[name="receivedQty"]'), it = form.querySelector('[name="itemCode"]');
      if (fm && !fm.value && o.dataset.farmer) fm.value = o.dataset.farmer;
      if (it && o.dataset.item) it.value = o.dataset.item;
      if (q && !q.value && o.dataset.qty) q.value = o.dataset.qty;
      const inst = o.dataset.install, newInst = (form.querySelector('[name="installDate"]') || form.querySelector('[name="transferDate"]') || {}).value;
      if (info) info.innerHTML = inst ? `Installed ${esc(App.fmtDate(inst))}${newInst && type.endsWith('replacement') ? ` → <b>lasted ${(Math.round((Date.parse(newInst) - Date.parse(inst)) / 86400000 / 30.44 * 10) / 10).toFixed(1)} months</b>` : ''}` : '';
    }
    form.addEventListener('change', (e) => {
      if (e.target.matches('[data-weekpick]')) { const cur = ymdL(mondayOf(new Date())); const late = $('[data-late]', e.target.closest('.form-group')); if (late) late.classList.toggle('hidden', e.target.value === cur); const ch = $('#week-chip', root); if (ch) ch.textContent = isoWeek(e.target.value + 'T12:00:00'); }
    });
    form.addEventListener('change', (e) => { if (e.target.matches('[data-link]')) linkInfo(e.target); if (e.target.name === 'installDate') $$('[data-link]', form).forEach(linkInfo); });
    form.addEventListener('change', (e) => { if (e.target.matches('select')) applyParentFilters(); clearError(e.target); saveDraftSoon(); });
    form.addEventListener('input', (e) => { clearError(e.target); saveDraftSoon(); });
    applyParentFilters();
    if (pre) $$('[data-link]', form).forEach((x) => { if (x.value) { const it = form.querySelector('[name="itemCode"]'), keep = it && it.value; linkInfo(x); if (keep) it.value = keep; } });

    // ---- photos ----
    function renderPhotos(name) {
      const box = form.querySelector(`[data-photo="${name}"] .photo-previews`);
      if (!box) return;
      const list = state.attachments[name] || [];
      box.innerHTML = list.map((a, i) => `<div class="photo-thumb"><img src="${a.dataUrl}" alt="Photo ${i + 1}"><button type="button" class="photo-remove" data-remove-photo="${name}:${i}" aria-label="Remove photo">×</button><span class="photo-size">${Math.round((a.size || 0) / 1024)} KB</span></div>`).join('') || '<div class="photo-empty muted small">No photo yet</div>';
    }
    $$('[data-photo-input]', form).forEach((inp) => inp.addEventListener('change', async () => {
      const name = inp.dataset.photoInput;
      const max = Number(form.querySelector(`[data-photo="${name}"]`).dataset.max) || 1;
      const files = Array.from(inp.files || []);
      inp.value = '';
      for (const file of files) {
        try {
          let dataUrl = await compressImage(file, 1280, 0.75);
          const fdef = def.fields.find((x) => x.name === name);
          if (fdef && fdef.stamp) dataUrl = await stampPhoto(dataUrl, await stampInfo(file, (state.attachments[name] || []).length + 1));
          const att = { id: HarvestIds.attachmentId(), field: name, kind: 'photo', dataUrl, mimeType: 'image/jpeg', fileName: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', size: dataUrlBytes(dataUrl), uploadStatus: 'Pending', createdAt: new Date().toISOString() };
          if (max === 1) state.attachments[name] = [att];
          else { state.attachments[name] = (state.attachments[name] || []); if (state.attachments[name].length >= max) { toast(`Maximum ${max} photos`, 'warn'); break; } state.attachments[name].push(att); }
        } catch (e) { toast(e.message, 'error'); }
      }
      renderPhotos(name);
      clearError(form.querySelector(`[data-photo="${name}"]`));
    }));
    form.addEventListener('click', (e) => {
      const r = e.target.closest('[data-remove-photo]');
      if (r) { const [name, i] = r.dataset.removePhoto.split(':'); state.attachments[name].splice(Number(i), 1); renderPhotos(name); }
      const c = e.target.closest('[data-sig-clear]');
      if (c) state.sigPads[c.dataset.sigClear].clear();
    });
    allFields(def).filter((f) => f.type === 'photo').forEach((f) => renderPhotos(f.name));
    // what goes on the photo stamp – read from the form at the moment the photo is taken
    async function stampInfo(file, n) {
      const val = (nm) => { const el = form.querySelector(`[name="${nm}"]`); if (!el) return ''; if (el.tagName === 'SELECT') { const o = el.selectedOptions[0]; return o && o.value ? o.textContent.trim() : ''; } return el.value.trim(); };
      if (!state.gps && !editRec) { const p = await App.getPosition(6000); if (p && !p.error) state.gps = p; }
      const age = Date.now() - (file.lastModified || Date.now());
      return { form: def.label, ref: state.refNo + ' · photo ' + n, when: new Date(), gps: state.gps, weather: state.weather,
        area: [val('cluster') || val('clusterNum') || val('municipality'), val('fieldCode'), val('farmerName')].filter(Boolean).join(' · '),
        who: App.user.name + ' · ' + App.roleLabel(App.user.role), gallery: age > 3 * 60000 ? new Date(file.lastModified) : null };
    }

    // ---- signature ----
    setTimeout(() => {
      $$('[data-sig]', form).forEach((cv) => {
        const name = cv.dataset.sig;
        const existing = (state.attachments[name] || [])[0];
        state.sigPads[name] = initSignature(cv, (dataUrl) => {
          if (!dataUrl) { state.attachments[name] = []; return; }
          const prev = (state.attachments[name] || [])[0];
          state.attachments[name] = [{ id: prev && prev.uploadStatus !== 'Uploaded' ? prev.id : HarvestIds.attachmentId(), field: name, kind: 'signature', dataUrl, mimeType: 'image/png', fileName: 'signature.png', size: dataUrlBytes(dataUrl), uploadStatus: 'Pending', createdAt: new Date().toISOString() }];
          clearError(cv);
        }, existing ? existing.dataUrl : null);
      });
    }, 0);

    // ---- GPS + weather ----
    async function locate() {
      const chip = $('#gps-chip', root);
      chip.innerHTML = '📍 <span>Locating…</span>';
      const p = await App.getPosition(15000);
      if (p && !p.error) {
        state.gps = p;
        chip.innerHTML = `📍 <span>${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</span> <small class="muted">±${p.accuracy} m</small>`;
        if (App.online) {
          $('#wx-chip', root).innerHTML = '🌤️ <span>Getting weather…</span>';
          try {
            state.weather = await HarvestWeather.fetch(p.lat, p.lon, 10000);
            $('#wx-chip', root).innerHTML = `🌤️ <span>${esc(state.weather.condition)}, ${Math.round(state.weather.temperature)}°C, rain ${state.weather.rainfall} mm</span>`;
          } catch (e) { $('#wx-chip', root).innerHTML = '🌤️ <span>Weather unavailable – will retry at sync</span>'; }
        }
      } else {
        chip.innerHTML = `📍 <span class="text-warn">${esc((p && p.error) || 'Location unavailable')}</span> <button type="button" class="link-btn" id="gps-retry">Retry</button>`;
        $('#gps-retry', root).onclick = locate;
        $('#wx-chip', root).innerHTML = '🌤️ <span>No GPS – weather cannot be attached</span>';
      }
    }
    if (editRec) {
      state.gps = editRec.gps; state.weather = editRec.weather;
      $('#gps-chip', root).innerHTML = editRec.gps ? `📍 <span>${editRec.gps.lat}, ${editRec.gps.lon} (original)</span>` : '📍 <span>No GPS on original</span>';
      $('#wx-chip', root).innerHTML = `🌤️ <span>${esc(editRec.weatherStatus || '—')}</span>`;
    } else setTimeout(locate, 50);

    // ---- drafts ----
    let draftTimer = null;
    function collect() {
      const head = {};
      def.fields.forEach((f) => { if (f.type === 'photo' || f.type === 'signature') return; const el = form.querySelector(`[name="${f.name}"]`); head[f.name] = el ? el.value.trim() : ''; });
      const lines = def.lineFields ? $$('.line-card', root).map((c) => {
        const i = c.dataset.line, o = {};
        def.lineFields.forEach((f) => { const el = c.querySelector(`[name="l${i}_${f.name}"]`); o[f.name] = el ? el.value.trim() : ''; });
        return o;
      }) : null;
      return { head, lines };
    }
    function saveDraftSoon() {
      if (editRec) return;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => HarvestDB.put('drafts', { key: type, values: collect(), savedAt: new Date().toISOString() }), 700);
    }
    if (!editRec && !pre) {
      const draft = await HarvestDB.get('drafts', type);
      if (draft && draft.values && Object.values(draft.values.head || {}).some((x) => x)) {
        const slot = $('#draft-slot', root);
        slot.innerHTML = `<div class="banner banner-info">📝 Unsaved draft from ${App.timeAgo(draft.savedAt)}. <button class="btn btn-sm btn-primary" id="draft-restore">Restore</button> <button class="btn btn-sm btn-ghost" id="draft-discard">Discard</button></div>`;
        $('#draft-restore', slot).onclick = () => {
          Object.entries(draft.values.head).forEach(([k, val]) => { const el = form.querySelector(`[name="${k}"]`); if (el && val !== '') el.value = val; });
          if (def.lineFields && draft.values.lines) { $('#lines-wrap', root).innerHTML = ''; state.lines = 0; draft.values.lines.forEach((l) => addLine(l)); }
          applyParentFilters(); slot.innerHTML = ''; toast('Draft restored', 'success');
        };
        $('#draft-discard', slot).onclick = () => { HarvestDB.del('drafts', type); slot.innerHTML = ''; };
      }
    }

    // ---- validation ----
    function setError(name, msg) {
      const grp = form.querySelector(`[data-field="${name}"]`);
      if (!grp) return;
      grp.classList.add('has-error');
      const e = $('.form-error', grp); e.textContent = msg; e.classList.remove('hidden');
    }
    function clearError(el) {
      const grp = el && el.closest ? el.closest('.form-group') : null;
      if (!grp) return;
      grp.classList.remove('has-error');
      const e = $('.form-error', grp); if (e) e.classList.add('hidden');
    }
    function validateField(f, value, key) {
      const empty = value === '' || value === undefined || value === null;
      if (f.type === 'photo' || f.type === 'signature') {
        if (f.required && !(state.attachments[key] || []).length) return f.type === 'signature' ? 'Signature is required' : 'Photo is required';
        return null;
      }
      if (empty) return f.required ? `${f.label} is required` : null;
      if (f.type === 'number') {
        const n = Number(value);
        if (isNaN(n)) return 'Enter a valid number';
        if (n < 0) return 'Cannot be negative';
        if (f.step === 1 && Math.floor(n) !== n) return 'Must be a whole number';
        if (f.min !== undefined && n < f.min) return `Must be at least ${f.min}`;
        if (n > 1000000) return 'Value is unrealistically large';
      }
      if (f.type === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || isNaN(Date.parse(value))) return 'Enter a valid date';
        if (f.maxToday && value > App.todayLocal()) return 'Date cannot be in the future';
        if (f.maxFutureDays) { const lim = new Date(); lim.setDate(lim.getDate() + f.maxFutureDays); if (new Date(value + 'T00:00:00') > lim) return `Date can be at most ${f.maxFutureDays} days ahead`; }
      }
      if (f.type === 'select' && App.mdList(f.source).length && !App.mdList(f.source).some((o) => o.key === value)) return 'Selection is not in the current master data list';
      return null;
    }
    function validateAll() {
      $$('.form-group.has-error', form).forEach((g) => { g.classList.remove('has-error'); const e = $('.form-error', g); if (e) e.classList.add('hidden'); });
      const { head, lines } = collect();
      const errors = [];
      def.fields.forEach((f) => { const m = validateField(f, head[f.name], f.name); if (m) errors.push([f.name, m]); });
      if (type === 'kubo_registration' && head.dateStart && head.dateEnd && head.dateEnd < head.dateStart) errors.push(['dateEnd', 'Date End cannot be earlier than Date Start']);
      if (lines) $$('.line-card', root).forEach((c, idx) => def.lineFields.forEach((f) => { const m = validateField(f, lines[idx][f.name]); if (m) errors.push([`l${c.dataset.line}_${f.name}`, m]); }));
      errors.forEach(([n, m]) => setError(n, m));
      if (errors.length) {
        const first = form.querySelector(`[data-field="${errors[0][0]}"]`);
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast(`Please correct ${errors.length} field${errors.length > 1 ? 's' : ''}: ${errors.map((e) => (labelFor(type, e[0].replace(/^l\d+_/, '')))).slice(0, 3).join(', ')}`, 'error', 5000);
      }
      return { ok: !errors.length, head, lines };
    }

    // ---- build records ----
    function toTyped(obj, fields) {
      const o = {};
      fields.forEach((f) => { if (f.type === 'photo' || f.type === 'signature') return; let val = obj[f.name]; if (f.type === 'number' && val !== '') val = Number(val); o[f.name] = val; });
      return o;
    }
    async function buildRecords(head, lines) {
      const now = new Date().toISOString();
      const headTyped = toTyped(head, def.fields);
      const rows = lines ? lines.map((l) => Object.assign({}, headTyped, toTyped(l, def.lineFields))) : [headTyped];
      const batchId = rows.length > 1 ? 'B-' + HarvestIds.rand(10) : '';
      if (!state.gps && !editRec) { const p = await App.getPosition(6000); if (p && !p.error) state.gps = p; }
      let weather = state.weather, weatherStatus, weatherTs = null;
      if (state.gps && !weather && navigator.onLine) { try { weather = await HarvestWeather.fetch(state.gps.lat, state.gps.lon, 5000); } catch (e) { weather = null; } }
      if (weather) { weatherStatus = 'Retrieved'; weatherTs = weather.retrievedAt; }
      else if (state.gps) weatherStatus = 'Pending Weather Retrieval';
      else weatherStatus = 'Unavailable – no GPS';
      const out = [];
      for (let i = 0; i < rows.length; i++) {
        const data = rows[i];
        const txnId = editRec ? editRec.txnId : HarvestIds.txnId();
        const validation = await localValidate(type, data, txnId);
        const rec = editRec ? JSON.parse(JSON.stringify(editRec)) : {
          txnId, refNo: i === 0 ? state.refNo : HarvestIds.refNo(def.prefix), formType: type, formLabel: def.label, batchId, lineNo: rows.length > 1 ? i + 1 : null,
          userId: App.user.userId, userName: App.user.name, createdAt: now, gps: state.gps || null, weather, weatherStatus, weatherTs,
          attempts: 0, serverConfirmed: false, history: [{ ts: now, event: 'Saved on this device', detail: navigator.onLine ? 'online' : 'offline' }]
        };
        if (editRec) {
          rec.originalData = rec.originalData || editRec.data;
          const changes = {};
          Object.keys(data).forEach((k) => { if (String(editRec.data[k]) !== String(data[k])) changes[k] = { from: editRec.data[k], to: data[k] }; });
          rec.corrections = (rec.corrections || []).concat(Object.keys(changes).length ? [{ ts: now, by: App.user.userId, changes }] : []);
          rec.history.push({ ts: now, event: 'Edited on device before sync', detail: Object.keys(changes).join(', ') || 'attachments' });
          rec.attempts = 0; rec.lastError = null;
        }
        if (type === 'operational_palm') data.weekNo = isoWeek(data.weekOf ? data.weekOf + 'T12:00:00' : rec.createdAt);
        rec.data = data;
        rec.validation = validation;
        rec.syncStatus = S.PENDING;
        const atts = [];
        if (i === 0) Object.values(state.attachments).forEach((list) => list.forEach((a) => atts.push(Object.assign({}, a, { txnId }))));
        rec.attachmentIds = atts.map((a) => a.id);
        out.push({ rec, atts });
      }
      return out;
    }

    // ---- review & save ----
    async function review(mode, override) {
      const { ok, head, lines } = validateAll();
      if (!ok) return;
      if (type === 'operational_palm' && !override) {
        const probs = await palmRules(head);
        if (probs.length) {
          probs.forEach((p) => p.field && setError(p.field, p.short));
          const canOverride = App.perms.review;
          modal({ title: '⛔ This report breaks the palm rules', body: `<ul class="pr-list">${probs.map((p) => `<li>${p.msg}</li>`).join('')}</ul>
            <p class="muted small">${canOverride ? 'Fix the numbers, or submit anyway – it will be flagged in the Discrepancy Center.' : 'Fix the numbers. If they are right, ask your supervisor to record the missing ladders or earlier stages first.'}</p>`,
            actions: canOverride ? [{ label: 'Fix the numbers', cls: 'btn-primary' }, { label: 'Submit anyway (flagged)', cls: 'btn-ghost', onClick: () => { setTimeout(() => review(mode, true), 50); } }] : [{ label: 'OK, I will fix it', cls: 'btn-primary' }] });
          return;
        }
      }
      App.loading(true, 'Preparing review…');
      let built;
      try { built = await buildRecords(head, lines); } finally { App.loading(false); }
      const flagged = built.flatMap((b) => b.rec.validation.discrepancies);
      const pendingVal = built.some((b) => b.rec.validation.status === 'Pending Server Validation');
      const r0 = built[0].rec;
      const rowsHtml = built.map((b, idx) => `
        ${built.length > 1 ? `<h4 class="mt">${esc(def.lineLabel)} #${idx + 1}</h4>` : ''}
        <table class="kv">${Object.keys(b.rec.data).filter((k) => idx === 0 || (def.lineFields || []).some((f) => f.name === k)).map((k) => `<tr><th>${esc(labelFor(type, k))}</th><td>${esc(displayValue(type, k, b.rec.data[k]))}</td></tr>`).join('')}</table>`).join('');
      const photos = built[0].atts.map((a) => `<figure class="review-photo"><img src="${a.dataUrl}" alt=""><figcaption>${esc(labelFor(type, a.field))}</figcaption></figure>`).join('');
      const html = `
        <div class="review">
          ${def.timestamp || true ? `<p class="muted small">Submission time: <b>${fmtDateTime(r0.createdAt)}</b>${editRec ? ' (original time kept)' : ''}</p>` : ''}
          ${type === 'operational_palm' && r0.data.weekOf && r0.data.weekOf !== ymdL(mondayOf(new Date())) ? `<div class="banner banner-warn">⚠ <b>Late report for ${esc(weekLabel(r0.data.weekOf))}</b> – it will count in that week.</div>` : ''}
          ${rowsHtml}
          ${photos ? `<div class="review-photos">${photos}</div>` : ''}
          <table class="kv"><tr><th>GPS</th><td>${r0.gps ? `${r0.gps.lat}, ${r0.gps.lon} (±${r0.gps.accuracy || '?'} m)` : 'Not available'}</td></tr>
          <tr><th>Weather</th><td>${r0.weather ? `${esc(r0.weather.condition)}, ${r0.weather.temperature}°C, rain ${r0.weather.rainfall} mm, wind ${r0.weather.windSpeed} km/h` : esc(r0.weatherStatus)}</td></tr></table>
          ${flagged.length ? `<div class="banner banner-warn"><b>${flagged.length} discrepancy(ies) detected</b> – the record will still be saved and sent to your supervisor for review:<ul>${flagged.map((d) => `<li>${esc(d.category)}: ${esc(d.reason)}</li>`).join('')}</ul></div>` : ''}
          ${pendingVal && !flagged.length ? `<div class="banner banner-info">ℹ️ This device has no previous accepted report to compare with. The server will validate it on sync (<b>Pending Server Validation</b>).</div>` : ''}
          ${mode === 'offline' || !navigator.onLine ? `<div class="banner banner-info">📴 Will be saved on this device and synced automatically when online.</div>` : ''}
        </div>`;
      modal({
        title: `Review ${def.label}${built.length > 1 ? ` (${built.length} lines)` : ''}`, body: html, wide: true, sticky: true,
        actions: [{ label: '← Edit', cls: 'btn-secondary' }, { label: mode === 'offline' ? 'Confirm & save offline' : 'Confirm & submit', cls: 'btn-primary', onClick: async () => { await save(built, mode); } }]
      });
    }

    async function save(built, mode) {
      App.loading(true, 'Saving on device…');
      try {
        if (editRec) {
          const old = await HarvestDB.byIndex('attachments', 'txnId', editRec.txnId);
          const keep = new Set(built[0].atts.map((a) => a.id));
          await HarvestDB.tx(['attachments'], 'readwrite', (s) => old.filter((a) => !keep.has(a.id)).forEach((a) => s.attachments.delete(a.id)));
        }
        for (const b of built) {
          b.rec.submitMode = mode;
          await HarvestDB.saveSubmission(b.rec, b.atts);
          const check = await HarvestDB.get('submissions', b.rec.txnId);
          if (!check) throw new Error('Device storage did not confirm the save');
        }
        if (!editRec) await HarvestDB.del('drafts', type);
      } catch (e) {
        App.loading(false);
        toast('Could not save on device: ' + e.message + '. Your entries are still on screen.', 'error', 8000);
        return;
      }
      App.loading(false);
      await App.refreshBadges();
      const first = built[0].rec;
      toast(`Saved on device – Ref ${first.refNo}${built.length > 1 ? ` (+${built.length - 1} more)` : ''}`, 'success');
      App.requestBackgroundSync();
      location.hash = '#result/' + encodeURIComponent(first.txnId);
      if (mode === 'submit' && navigator.onLine) {
        App.sync({ source: 'submit' }).then(() => { if (App.currentRoute().name === 'result') App.render(); });
      }
    }

    // ---- Operational Palm rules: palms move one stage at a time; rented fields need ladders installed first ----
    const COLS = { available: 'availablePalm', preop: 'preOpPalm', op: 'operationalPalm', active: 'activePalm', inactive: 'inactivePalm', rest: 'restPalm', unavail: 'unavailablePalm' };
    const NAMES = { available: 'Available', preop: 'Pre-Operational', op: 'Operational', active: 'Active', inactive: 'Inactive', rest: 'Rest', unavail: 'Unavailable' };
    const fieldTypeOf = (fc) => { const it = App.mdList('fieldTypes').find((x) => x.key.toUpperCase() === String(fc || '').toUpperCase()); return it && /farm|dwarf|own/i.test(it.value) ? 'Farm' : 'Rented'; };
    const ladderPalms = (v) => ['available', 'preop', 'op', 'active', 'inactive'].reduce((s, k) => s + (Number(v[k]) || 0), 0);
    function fieldLadders(fc, after) { if (!ladders) return null; const F = String(fc || '').toUpperCase(); return ladders.batches.filter((b) => b.field === F && b.installDate && (!after || b.installDate > after)).reduce((s, b) => s + b.qty, 0); }
    async function palmRules(head) {
      const out = [], cur = {}; Object.keys(COLS).forEach((k) => { cur[k] = Number(head[COLS[k]]) || 0; });
      if (App.forms && App.forms.isLeft && App.forms.isLeft(head.tapperStatus)) return out;
      const key = head.fieldCode + '|' + String(head.tapperName || '').toUpperCase() + '|' + head.category;
      const base = App.state.baseline && App.state.baseline.baselines && App.state.baseline.baselines.operational_palm ? App.state.baseline.baselines.operational_palm[key] : null;
      const thisWeek = head.weekOf || '';
      let prev = base && (!base.weekOf || String(base.weekOf).slice(0, 10) < thisWeek) ? { data: base, date: String(base.weekOf || base._ts || '').slice(0, 10) } : null;
      const local = (await HarvestDB.byIndex('submissions', 'formType', 'operational_palm')).filter((r) => r.txnId !== (editRec && editRec.txnId) &&
        (r.data.fieldCode + '|' + String(r.data.tapperName || '').toUpperCase() + '|' + r.data.category) === key && (!thisWeek || String(r.data.weekOf || '').slice(0, 10) < thisWeek))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      if (local && (!prev || local.createdAt > (base._ts || ''))) prev = { data: local.data, date: String(local.data.weekOf || local.createdAt).slice(0, 10) };
      const ft = fieldTypeOf(head.fieldCode);
      if (prev) {
        const pv = {}; Object.keys(COLS).forEach((k) => { pv[k] = Number(prev.data[COLS[k]]) || 0; });
        const fl = flows(pv, cur);
        fl.jumps.forEach((j) => out.push({ field: COLS[j.to], short: 'Skips a stage', msg: `<b>${j.n} palm(s) from ${NAMES[j.from]} to ${NAMES[j.to]}</b> skip a stage. The flow goes ${j.path.map((k) => NAMES[k]).join(' → ')}.` }));
        Object.keys(fl.extraBy).filter((k) => k !== 'available').forEach((k) => out.push({ field: COLS[k], short: 'Must come from the stage before', msg: `<b>${NAMES[k]} went up by ${fl.extraBy[k]}</b> but no palm left ${PREV[k].map((x) => NAMES[x]).join(' or ')}. New palms start in <b>Available</b> → Pre-Operational → Operational.` }));
        if (ft === 'Rented' && ladders) {
          const up = ladderPalms(cur) - ladderPalms(pv), inst = fieldLadders(head.fieldCode, prev.date);
          if (up > inst) out.push({ field: 'operationalPalm', short: 'No ladder installed', msg: `<b>${head.fieldCode} is a rented field.</b> Palms that need a ladder (Available, Pre-Operational, Operational, Active, Inactive) went up by <b>${up}</b>, but ${inst ? 'only ' + inst : 'no'} ladder(s) were installed there since the last report. Record the <b>Ladder Installation</b> first.` });
        }
      } else if (ft === 'Rented' && ladders) {
        const inUse = fieldLadders(head.fieldCode);
        if (inUse > 0 && ladderPalms(cur) > inUse) out.push({ field: 'operationalPalm', short: 'More than the ladders installed', msg: `<b>${head.fieldCode} is a rented field with ${inUse} ladder(s) installed</b>, but ${ladderPalms(cur)} palms are in categories that need a ladder. Record the Ladder Installation first.` });
      }
      return out;
    }
    const EDGES = [['available', 'preop'], ['preop', 'op'], ['preop', 'active'], ['active', 'op'], ['op', 'active'], ['op', 'inactive'], ['inactive', 'rest'], ['rest', 'inactive'], ['inactive', 'available'], ['rest', 'unavail'], ['unavail', 'available']];
    const PREV = {}; EDGES.forEach(([a, b]) => { (PREV[b] = PREV[b] || []).push(a); });
    function flows(prev, cur) {
      const nodes = Object.keys(COLS), adj = {}; nodes.forEach((n) => { adj[n] = []; }); EDGES.forEach(([a, b]) => adj[a].push(b));
      const path = (s, t) => { const pr = { [s]: null }, q = [s]; while (q.length) { const n = q.shift(); if (n === t) break; adj[n].forEach((m) => { if (!(m in pr)) { pr[m] = n; q.push(m); } }); } if (!(t in pr)) return null; const p = [t]; let x = t; while (pr[x] !== null) { x = pr[x]; p.unshift(x); } return p; };
      const sup = {}, dem = {}; nodes.forEach((k) => { const d = cur[k] - prev[k]; if (d < 0) sup[k] = -d; else if (d > 0) dem[k] = d; });
      const pairs = []; Object.keys(sup).forEach((a) => Object.keys(dem).forEach((b) => { const p = path(a, b); if (p) pairs.push({ a, b, p }); }));
      pairs.sort((x, y) => x.p.length - y.p.length);
      const jumps = [];
      pairs.forEach((pp) => { const n = Math.min(sup[pp.a] || 0, dem[pp.b] || 0); if (!n) return; sup[pp.a] -= n; dem[pp.b] -= n; if (pp.p.length > 2) jumps.push({ from: pp.a, to: pp.b, n, path: pp.p }); });
      const extraBy = {}; Object.keys(dem).forEach((k) => { if (dem[k]) extraBy[k] = dem[k]; });
      return { jumps, extraBy };
    }
    // show the field type and ladders under the field code
    function fieldTypeHint() {
      const sel = form.querySelector('[name="fieldCode"]'); if (!sel || type !== 'operational_palm') return;
      const grp = sel.closest('.form-group'); let h = $('.ft-hint', grp); if (!h) { h = document.createElement('div'); h.className = 'form-hint ft-hint'; grp.appendChild(h); }
      if (!sel.value) { h.textContent = ''; return; }
      const ft = fieldTypeOf(sel.value), n = fieldLadders(sel.value);
      h.innerHTML = ft === 'Farm' ? '🌴 <b>Farm field</b> (dwarf coconut) – no ladder needed.' : `🪜 <b>Rented field</b> – palms that need a ladder can only go up when ladders are installed${n !== null ? ` (${n} installed)` : ''}.`;
    }
    form.addEventListener('change', (e) => { if (e.target.name === 'fieldCode') fieldTypeHint(); });
    setTimeout(fieldTypeHint, 0);
    form.addEventListener('submit', (e) => { e.preventDefault(); review('submit'); });
    $('#btn-offline', root).onclick = () => review('offline');
    $('#btn-clear', root).onclick = async () => {
      if (!(await confirmBox('Clear form', 'Clear all entries on this form?', 'Clear', 'btn-danger'))) return;
      await HarvestDB.del('drafts', type);
      App.render();
    };
    return root;
  }

  // ---------------------------------------------------------------------------
  // Routes
  // ---------------------------------------------------------------------------
  Object.values(FORM_DEFS).forEach((def) => { App.routes[def.route] = () => renderForm(def.type); });
  App.routes.edit = async (txnId) => {
    const rec = await HarvestDB.get('submissions', txnId);
    if (!rec) return '<div class="card"><h3>Record not found on this device</h3></div>';
    if (rec.serverConfirmed) return `<div class="card"><h3>Already received by the server</h3><p class="muted">Server records cannot be edited from the device. A supervisor can submit a correction (the original is kept in the correction history).</p><a class="btn btn-secondary" href="#result/${esc(txnId)}">Back</a></div>`;
    if (rec.userId.toLowerCase() !== App.user.userId.toLowerCase()) return '<div class="card"><h3>You can only edit your own submissions</h3></div>';
    if (rec.syncStatus === S.SYNCING) return '<div class="card"><h3>This record is syncing right now</h3><p class="muted">Try again in a moment.</p></div>';
    return renderForm(rec.formType, rec);
  };

  App.forms = {
    DEFS: FORM_DEFS, labelFor, displayValue, localValidate, fieldDef,
    isLeft(st) { const it = App.mdList('tapperStatuses').find((x) => x.key === st); return it ? /left|separated|inactive/i.test(it.parent || '') : /resign|transfer|terminat|awol|left|quit/i.test(st || ''); },
    routeMap() { const m = {}; Object.values(FORM_DEFS).forEach((d) => { m[d.route] = d.type; }); return m; },
    titleFor(route) { const d = Object.values(FORM_DEFS).find((x) => x.route === route); return d ? d.label : null; }
  };
})();
