/**
 * Harvest OMS – Offline core (db.js)
 * Shared by the page (window) and the service worker (importScripts).
 * Contains: IndexedDB access, backend API client, weather client and the
 * synchronization manager. No DOM access in this file.
 *
 * Exposes: HarvestDB, HarvestAPI, HarvestWeather, HarvestSync, HARVEST_STATUS
 */
(function (G) {
  'use strict';

  const DB_NAME = 'HarvestDB';
  const DB_VERSION = 2;
  const MAX_AUTO_ATTEMPTS = 5;          // after this, auto-sync stops and the record waits for "Retry Failed"

  const STATUS = {
    PENDING: 'Pending Sync',
    SYNCING: 'Syncing',
    SYNCED: 'Successfully Synced',
    FAILED: 'Sync Failed',
    REVIEW: 'Needs Review'
  };
  const LEGACY_STATUS = { PENDING: STATUS.PENDING, SYNCED: STATUS.SYNCED, FAILED: STATUS.FAILED, RETRYING: STATUS.PENDING };

  // ---------------------------------------------------------------------------
  // IndexedDB
  // ---------------------------------------------------------------------------
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = req.result;
        const tx = req.transaction;
        let subs;
        if (!db.objectStoreNames.contains('submissions')) subs = db.createObjectStore('submissions', { keyPath: 'txnId' });
        else subs = tx.objectStore('submissions');
        ['syncStatus', 'formType', 'createdAt', 'userId'].forEach((ix) => {
          if (!subs.indexNames.contains(ix)) subs.createIndex(ix, ix, { unique: false });
        });
        if (!db.objectStoreNames.contains('attachments')) {
          const a = db.createObjectStore('attachments', { keyPath: 'id' });
          a.createIndex('txnId', 'txnId', { unique: false });
        }
        if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('syncLog')) {
          const l = db.createObjectStore('syncLog', { keyPath: 'id', autoIncrement: true });
          l.createIndex('ts', 'ts', { unique: false });
        }
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'key' });
        // v1 kept a second raw-request queue that could send records twice – removed.
        if (db.objectStoreNames.contains('pending-requests')) db.deleteObjectStore('pending-requests');
        // migrate v1 status names
        if (ev.oldVersion > 0 && ev.oldVersion < 2) {
          subs.openCursor().onsuccess = (e) => {
            const c = e.target.result;
            if (!c) return;
            const r = c.value;
            if (LEGACY_STATUS[r.syncStatus]) { r.syncStatus = LEGACY_STATUS[r.syncStatus]; c.update(r); }
            c.continue();
          };
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };
      req.onblocked = () => console.warn('[HarvestDB] upgrade blocked – close other tabs of the app');
    });
    return dbPromise;
  }

  function wrap(req) {
    return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  }
  async function store(name, mode) {
    const db = await open();
    return db.transaction(name, mode || 'readonly').objectStore(name);
  }
  /** Runs fn(stores) inside ONE transaction across several stores; resolves when committed. */
  async function tx(names, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(names, mode);
      const stores = {};
      names.forEach((n) => { stores[n] = t.objectStore(n); });
      let out;
      try { out = fn(stores); } catch (e) { try { t.abort(); } catch (x) {} reject(e); return; }
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction aborted'));
    });
  }

  const HarvestDB = {
    open, tx, STATUS,
    async get(name, key) { return wrap((await store(name)).get(key)); },
    async put(name, val) { return tx([name], 'readwrite', (s) => { s[name].put(val); }); },
    async del(name, key) { return tx([name], 'readwrite', (s) => { s[name].delete(key); }); },
    async all(name) { return wrap((await store(name)).getAll()); },
    async byIndex(name, index, value) { return wrap((await store(name)).index(index).getAll(value)); },
    async getConfig(key, fallback) { const r = await this.get('config', key); return r ? r.value : (fallback === undefined ? null : fallback); },
    async setConfig(key, value) { return this.put('config', { key, value, updatedAt: new Date().toISOString() }); },
    async delConfig(key) { return this.del('config', key); },
    async log(entry) {
      entry.ts = entry.ts || new Date().toISOString();
      await tx(['syncLog'], 'readwrite', (s) => { s.syncLog.add(entry); });
    },
    async recentLogs(limit) {
      const all = await this.all('syncLog');
      return all.sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, limit || 200);
    },
    /** Saves a submission and its attachments atomically. */
    async saveSubmission(record, attachments) {
      return tx(['submissions', 'attachments'], 'readwrite', (s) => {
        s.submissions.put(record);
        (attachments || []).forEach((a) => s.attachments.put(a));
      });
    },
    async counts() {
      const all = await this.all('submissions');
      const c = { total: all.length };
      Object.values(STATUS).forEach((st) => { c[st] = 0; });
      all.forEach((r) => { c[r.syncStatus] = (c[r.syncStatus] || 0) + 1; });
      c.localOnly = all.filter((r) => !r.serverConfirmed).length;
      return c;
    },
    /** Removes server-confirmed records older than `days` (0 = keep forever). Never touches unsynced data. */
    async cleanup(days) {
      if (!days || days <= 0) return 0;
      const cutoff = Date.now() - days * 86400000;
      const all = await this.all('submissions');
      const victims = all.filter((r) => r.serverConfirmed && r.syncStatus === STATUS.SYNCED && r.serverTs && Date.parse(r.serverTs) < cutoff);
      for (const r of victims) {
        const atts = await this.byIndex('attachments', 'txnId', r.txnId);
        if (atts.some((a) => a.uploadStatus !== 'Uploaded')) continue;
        await tx(['submissions', 'attachments'], 'readwrite', (s) => {
          s.submissions.delete(r.txnId);
          atts.forEach((a) => s.attachments.delete(a.id));
        });
      }
      return victims.length;
    }
  };

  // ---------------------------------------------------------------------------
  // IDs
  // ---------------------------------------------------------------------------
  function rand(n) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const buf = new Uint8Array(n);
    (G.crypto || self.crypto).getRandomValues(buf);
    return Array.from(buf, (b) => chars[b % chars.length]).join('');
  }
  function localYmd(d) {
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }
  const HarvestIds = {
    txnId: () => 'TXN-' + Date.now().toString(36).toUpperCase() + '-' + rand(8),
    refNo: (prefix) => prefix + '-' + localYmd(new Date()) + '-' + rand(5),
    attachmentId: () => 'ATT-' + Date.now().toString(36).toUpperCase() + '-' + rand(8),
    rand
  };

  // ---------------------------------------------------------------------------
  // API client (Google Apps Script)
  // ---------------------------------------------------------------------------
  class ApiError extends Error {
    constructor(message, code, kind) { super(message); this.code = code || 0; this.kind = kind || 'server'; }
  }

  const HarvestAPI = {
    ApiError,
    async call(action, payload, opts) {
      opts = opts || {};
      const url = opts.url || (await HarvestDB.getConfig('gasUrl'));
      if (!url) throw new ApiError('Backend URL is not configured (Settings → Backend URL).', 0, 'config');
      const body = Object.assign({ action }, payload || {});
      if (!opts.noAuth) {
        const session = await HarvestDB.getConfig('session');
        if (session && session.token) body.token = session.token;
      }
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeout || 45000) : null;
      let res, text;
      try {
        // text/plain avoids a CORS preflight, which Apps Script web apps do not answer.
        res = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(body), redirect: 'follow', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined
        });
        text = await res.text();
      } catch (e) {
        throw new ApiError(e.name === 'AbortError' ? 'Request timed out' : 'Network unavailable: ' + (e.message || e), 0, 'network');
      } finally { if (timer) clearTimeout(timer); }
      let json;
      try { json = JSON.parse(text); } catch (e) {
        throw new ApiError('Unexpected response from server (HTTP ' + res.status + '). Check the web app is deployed with access "Anyone".', res.status, 'badResponse');
      }
      if (!json || typeof json.success !== 'boolean') throw new ApiError('Invalid response envelope from server', res.status, 'badResponse');
      if (!json.success) {
        const code = json.code || res.status;
        const kind = code === 401 ? 'auth' : code === 403 ? 'forbidden' : code === 400 || code === 413 ? 'validation' : code === 503 ? 'busy' : 'server';
        throw new ApiError(json.error || 'Server error', code, kind);
      }
      return json.data;
    }
  };

  // ---------------------------------------------------------------------------
  // Weather (Open-Meteo) – never fabricated; returns null-safe errors
  // ---------------------------------------------------------------------------
  const WMO = {
    0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
    61: 'Light rain', 63: 'Moderate rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
    71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers',
    82: 'Violent rain showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail'
  };
  const HarvestWeather = {
    WMO,
    async fetch(lat, lon, timeoutMs) {
      if (lat === undefined || lat === null || lon === undefined || lon === null) throw new Error('No GPS coordinates');
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + Number(lat).toFixed(5) + '&longitude=' + Number(lon).toFixed(5) +
        '&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m&wind_speed_unit=kmh&timezone=auto';
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
      try {
        const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('Weather service HTTP ' + r.status);
        const j = await r.json();
        const c = j.current || {};
        return {
          temperature: c.temperature_2m, humidity: c.relative_humidity_2m,
          rainfall: c.precipitation !== undefined ? c.precipitation : c.rain, windSpeed: c.wind_speed_10m,
          weatherCode: c.weather_code, condition: WMO[c.weather_code] || ('Code ' + c.weather_code),
          observedAt: c.time || null, lat: Number(lat), lon: Number(lon),
          retrievedAt: new Date().toISOString(), source: 'Open-Meteo'
        };
      } finally { clearTimeout(t); }
    }
  };

  // ---------------------------------------------------------------------------
  // Synchronization manager
  // ---------------------------------------------------------------------------
  let localLock = false;
  function broadcast(msg) {
    try { const bc = new BroadcastChannel('harvest-sync'); bc.postMessage(msg); bc.close(); } catch (e) { /* old browsers */ }
  }
  function stamp(rec, event, detail) {
    rec.history = rec.history || [];
    rec.history.push({ ts: new Date().toISOString(), event, detail: detail || '' });
    if (rec.history.length > 50) rec.history = rec.history.slice(-50);
  }

  async function uploadAttachments(rec) {
    const atts = await HarvestDB.byIndex('attachments', 'txnId', rec.txnId);
    for (const a of atts) {
      if (a.uploadStatus === 'Uploaded' && a.viewUrl) continue;
      a.attempts = (a.attempts || 0) + 1;
      try {
        const res = await HarvestAPI.call('syncAttachment', {
          txnId: rec.txnId, attachmentId: a.id, formType: rec.formType, field: a.field,
          fileName: a.fileName, mimeType: a.mimeType, base64Data: a.dataUrl
        }, { timeout: 90000 });
        a.uploadStatus = 'Uploaded'; a.fileId = res.fileId; a.viewUrl = res.viewUrl; a.thumbUrl = res.thumbUrl;
        a.uploadedAt = new Date().toISOString(); a.lastError = null;
        await HarvestDB.put('attachments', a);
      } catch (e) {
        a.uploadStatus = 'Failed'; a.lastError = e.message;
        await HarvestDB.put('attachments', a);
        throw e;
      }
    }
    return atts;
  }

  function buildPayload(rec, atts) {
    const data = JSON.parse(JSON.stringify(rec.data || {}));
    atts.forEach((a) => {
      if (/Urls$/.test(a.field)) { (data[a.field] = Array.isArray(data[a.field]) ? data[a.field] : []).push(a.viewUrl); }   // several photos
      else data[a.field] = a.viewUrl;
    });
    return {
      txnId: rec.txnId, refNo: rec.refNo, formType: rec.formType, submissionTs: rec.createdAt, batchId: rec.batchId || '',
      data, gps: rec.gps || null, weather: rec.weather || null, weatherStatus: rec.weatherStatus, weatherTs: rec.weatherTs || '',
      localDiscrepancies: (rec.validation && rec.validation.discrepancies) || []
    };
  }

  async function syncOne(rec, summary) {
    rec.syncStatus = STATUS.SYNCING;
    rec.attempts = (rec.attempts || 0) + 1;
    rec.lastAttemptAt = new Date().toISOString();
    await HarvestDB.put('submissions', rec);
    try {
      if (rec.weatherStatus === 'Pending Weather Retrieval' && rec.gps) {
        try {
          const w = await HarvestWeather.fetch(rec.gps.lat, rec.gps.lon);
          rec.weather = w; rec.weatherStatus = 'Retrieved (after reconnect)'; rec.weatherTs = w.retrievedAt;
        } catch (e) { /* stays pending; retried later */ }
      }
      const atts = await uploadAttachments(rec);
      const res = await HarvestAPI.call('submitForm', buildPayload(rec, atts));
      if (!res || res.serverTxnId !== rec.txnId) throw new ApiError('Server confirmation did not match this transaction', 0, 'badResponse');
      rec.serverConfirmed = true;
      rec.serverTs = res.syncTs; rec.serverRecordId = res.recordId; rec.serverRefNo = res.refNo;
      rec.recordStatus = res.recordStatus; rec.serverDiscrepancies = res.discrepancies || [];
      if (res.tapperId) rec.tapperId = res.tapperId;
      rec.syncStatus = res.needsReview ? STATUS.REVIEW : STATUS.SYNCED;
      rec.lastError = res.needsReview ? 'Received by server and flagged for supervisor review' : null;
      stamp(rec, res.duplicate ? 'Server already had this transaction – confirmed, not duplicated' : 'Confirmed by server', res.refNo);
      await HarvestDB.put('submissions', rec);
      await HarvestDB.log({ txnId: rec.txnId, formType: rec.formType, result: res.duplicate ? 'DUPLICATE_CONFIRMED' : (res.needsReview ? 'RECEIVED_FLAGGED' : 'SUCCESS'), message: res.duplicate ? 'Server already had this txnId; marked synced without re-sending' : '', attempts: rec.attempts });
      summary.synced++;
      if (res.needsReview) summary.review++;
      if (res.duplicate) summary.duplicates++;
      return 'ok';
    } catch (e) {
      rec.lastError = e.message;
      let stop = false;
      if (e.kind === 'auth') { rec.syncStatus = STATUS.PENDING; rec.attempts = Math.max(0, rec.attempts - 1); summary.authRequired = true; stop = true; }
      else if (e.kind === 'validation' || e.kind === 'forbidden') { rec.syncStatus = STATUS.REVIEW; }
      else if (e.kind === 'network') { rec.syncStatus = rec.attempts >= MAX_AUTO_ATTEMPTS ? STATUS.FAILED : STATUS.PENDING; stop = true; }
      else if (e.kind === 'config') { rec.syncStatus = STATUS.PENDING; rec.attempts = Math.max(0, rec.attempts - 1); stop = true; }
      else if (e.kind === 'busy') { rec.syncStatus = STATUS.PENDING; }
      else { rec.syncStatus = STATUS.FAILED; }   // server/badResponse – auto-retried until MAX_AUTO_ATTEMPTS, then manual retry
      stamp(rec, 'Sync attempt failed', e.message);
      await HarvestDB.put('submissions', rec);
      await HarvestDB.log({ txnId: rec.txnId, formType: rec.formType, result: 'ERROR', message: e.message, kind: e.kind, attempts: rec.attempts });
      summary.failed++;
      if (rec.syncStatus === STATUS.REVIEW) summary.review++;
      return stop ? 'stop' : 'next';
    }
  }

  async function backfillWeather(summary) {
    const all = await HarvestDB.all('submissions');
    const todo = all.filter((r) => r.serverConfirmed && r.weatherStatus === 'Pending Weather Retrieval' && r.gps);
    for (const r of todo) {
      try {
        const w = await HarvestWeather.fetch(r.gps.lat, r.gps.lon);
        await HarvestAPI.call('updateWeather', { txnId: r.txnId, formType: r.formType, weather: w, weatherStatus: 'Retrieved (after reconnect)', weatherTs: w.retrievedAt });
        r.weather = w; r.weatherStatus = 'Retrieved (after reconnect)'; r.weatherTs = w.retrievedAt;
        stamp(r, 'Weather retrieved after reconnect');
        await HarvestDB.put('submissions', r);
        summary.weatherUpdated++;
      } catch (e) { break; }
    }
  }

  async function doRun(opts) {
    const summary = { startedAt: new Date().toISOString(), source: opts.source || 'app', processed: 0, synced: 0, failed: 0, review: 0, duplicates: 0, weatherUpdated: 0, authRequired: false };
    const session = await HarvestDB.getConfig('session');
    const url = await HarvestDB.getConfig('gasUrl');
    if (!session || !session.token || !url) { summary.skipped = !url ? 'Backend URL not configured' : 'Not signed in online'; return summary; }
    const all = await HarvestDB.all('submissions');
    const queue = all.filter((r) => {
      if (r.serverConfirmed) return false;
      if (session.user && r.userId && r.userId.toLowerCase() !== session.user.userId.toLowerCase()) return false; // each user syncs their own records with their own token
      if (r.syncStatus === STATUS.PENDING) return true;
      if (r.syncStatus === STATUS.SYNCING) return true; // we hold the exclusive sync lock, so this was interrupted (app closed / reload) – resume it
      if (r.syncStatus === STATUS.FAILED) return opts.retryFailed || (r.attempts || 0) < MAX_AUTO_ATTEMPTS;
      if (r.syncStatus === STATUS.REVIEW) return !!opts.retryFailed && !!r.editedAfterReject;
      return false;
    }).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    if (opts.retryFailed) queue.forEach((r) => { if (r.syncStatus === STATUS.FAILED) r.attempts = 0; });

    for (const rec of queue) {
      summary.processed++;
      const r = await syncOne(rec, summary);
      if (opts.onProgress) try { opts.onProgress(summary, rec); } catch (e) {}
      broadcast({ type: 'SYNC_PROGRESS', txnId: rec.txnId, status: rec.syncStatus });
      if (r === 'stop') break;
    }
    if (!summary.authRequired) await backfillWeather(summary);
    summary.finishedAt = new Date().toISOString();
    summary.counts = await HarvestDB.counts();
    await HarvestDB.setConfig('lastSync', summary);
    if (summary.processed || summary.weatherUpdated) {
      await HarvestDB.log({ txnId: '', formType: '', result: 'RUN', message: `Run (${summary.source}): ${summary.synced} synced, ${summary.failed} failed, ${summary.duplicates} duplicates prevented`, summary: true });
    }
    const retention = await HarvestDB.getConfig('retentionDays', 30);
    try { await HarvestDB.cleanup(retention); } catch (e) {}
    return summary;
  }

  const HarvestSync = {
    STATUS,
    running: false,
    async run(opts) {
      opts = opts || {};
      const exec = async () => {
        HarvestSync.running = true;
        broadcast({ type: 'SYNC_STARTED', source: opts.source });
        try { const s = await doRun(opts); broadcast({ type: 'SYNC_COMPLETE', summary: s }); return s; }
        catch (e) { const s = { error: e.message }; broadcast({ type: 'SYNC_COMPLETE', summary: s }); return s; }
        finally { HarvestSync.running = false; }
      };
      // Web Locks keep the page and the service worker from syncing the same queue at once.
      if (G.navigator && G.navigator.locks && G.navigator.locks.request) {
        return G.navigator.locks.request('harvest-sync', { ifAvailable: true }, async (lock) => (lock ? exec() : { skipped: 'Sync already running' }));
      }
      if (localLock) return { skipped: 'Sync already running' };
      localLock = true;
      try { return await exec(); } finally { localLock = false; }
    }
  };

  G.HARVEST_STATUS = STATUS;
  G.HarvestDB = HarvestDB;
  G.HarvestIds = HarvestIds;
  G.HarvestAPI = HarvestAPI;
  G.HarvestWeather = HarvestWeather;
  G.HarvestSync = HarvestSync;
})(typeof self !== 'undefined' ? self : this);
