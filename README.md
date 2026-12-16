# Harvest OMS – Coconut Sap Harvesting Operations Management System

> **Setting it up for the first time?** Follow **[SETUP-GUIDE.md](SETUP-GUIDE.md)**: step by step, from Google Sheets and Apps Script to GitHub Pages, connecting your sap and billing sheets, users and phones.

Harvest OMS is an offline-first Progressive Web App (PWA) for field personnel, tappers, caretakers, haulers, supervisors and management.

- **Frontend:** HTML, CSS and plain JavaScript, hosted on GitHub Pages.
- **Backend:** a Google Apps Script web app.
- **Data:** stored in Google Sheets. Photos and signatures are stored in Google Drive.

---

## 1. Files and where they go

```
harvest-oms/                ← GitHub repository root (upload everything below)
├── index.html              App shell (login, sidebar, header, bottom nav)
├── styles.css              All styling (brand: forest green / leaf green / sap gold / cream)
├── db.js                   Offline core: IndexedDB, API client, weather, sync manager
├── app.js                  Router, sign-in (online + offline), connectivity, GPS, auto-sync
├── forms.js                The 8 forms, camera, signature pad, validation, review screen
├── pages.js                Dashboards, history, sync center, supervisor, discrepancy, management, settings
├── sap.js                  Sap Production page: targets, charts, summary, yield ranking
├── insights.js             Tapper Insights + Sap Billing pages
├── idcard.js               Tapper ID cards: preview, printing, print log, Tapper ID Management (admin)
├── messages.js             Messages & Calls (chats + group chats you make), tap-to-call, push notifications
├── palms.js                Operational Palm Dashboard (Palm Definitions Flow, rented palms, balance check)
├── service-worker.js       Offline caching + background sync
├── manifest.json           PWA install settings
├── icons/                  icon-192.png, icon-512.png, icon-maskable-512.png,
│                           apple-touch-icon.png, favicon-32.png
└── README.md

Code.gs                     ← NOT on GitHub. Paste into the Google Apps Script editor.
```

Keep the file names and the `icons/` folder exactly as they are. The service worker pre-caches these exact paths.

---

## 2. Backend setup (Google Sheets + Apps Script)

1. Create a new **Google Sheet**, for example "Harvest OMS Database".
2. In the sheet, open **Extensions → Apps Script**. Delete the sample code and paste the entire `Code.gs`. Save.
3. In the function dropdown, run these once, in this order. Approve the permission prompts (Sheets, Drive, Mail).
   1. `setupSystem`: creates every tab with its header row: the 8 form tabs, MasterData, Users, SyncLogs, Discrepancies, AuditTrail, Corrections, ValidationRules and Attachments. It's safe to re-run. It adds missing columns without touching your data.
   2. `seedMasterData`: loads **sample** dropdown values. Replace them with your real fields, people and items (see section 5).
   3. `createDefaultUsers`: creates the `ADMIN` account with a **random PIN**. Open **Execution log** to see the PIN, write it down, and change it after your first sign-in.
   4. *(Optional, for testing only)* `createDemoUsers`: creates one account per role with random PINs shown in the log. Deactivate these before go-live.
4. Click **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone. The app authenticates users itself with signed tokens. Without "Anyone", phones get a Google login page instead of data.
5. Copy the **Web app URL** (it ends in `/exec`).

> **When you change `Code.gs` later:** use **Deploy → Manage deployments → Edit → Version: New version**. This keeps the same URL. "New deployment" creates a new URL.

Optional Script Properties (Project Settings → Script properties):

| Property | Default | Purpose |
|---|---|---|
| `TOKEN_DAYS` | 7 | How long a sign-in stays valid. Use a longer value for crews that are offline for many days. |
| `SPREADSHEET_ID` | – | Only needed if the script is *not* bound to the sheet. |

---

## 3. Frontend setup (GitHub Pages)

1. Create a GitHub repository, for example `harvest-oms`.
2. Upload everything listed in section 1, except `Code.gs`, to the repository root, including the `icons/` folder.
3. Go to **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**. Save.
4. Open `https://<your-user>.github.io/harvest-oms/`.
5. On the login screen, tap **⚙️ Backend URL settings**, paste the `/exec` URL, tap **Test**, then **Save**.
   - Shortcut: you can share a setup link that fills in the URL automatically:
     `https://<you>.github.io/harvest-oms/?api=<paste-exec-url-here>`
6. Sign in as `ADMIN` with the PIN from the Execution log. Go to **Settings → Administration** to create users.
7. **Install on phones:**
   - Android (Chrome): menu → *Install app*, or the **Install** button in the header.
   - iPhone (Safari): Share → *Add to Home Screen*.

> **Each device must sign in online once**, so it can download master data and save offline credentials. After that it works with no signal.

---

## 4. Roles and areas (enforced by the backend)

Each account sees **only its own area**. You assign the area in **Settings → Administration → Users** by ticking municipalities and/or clusters, or by typing field codes or `ALL`:

| Role | Typical area | Forms | Sees | Can |
|---|---|---|---|---|
| Administrator | ALL | All 8 | Everything | Users, master data, validation rules, data sources, prices, targets; review; export |
| Management | ALL (or a municipality) | None (view only) | Its area | Consolidated dashboards, sap/billing, exports, set targets and prices, view discrepancies |
| **Harvest Officer** | **One municipality** | All 8 | Every cluster and field in that municipality | Review and approve, investigate discrepancies, management dashboard, sap, tapper insights, billing, and **targets inside their municipality** |
| **Supervisor** | **One (or more) cluster** | All 8 | Fields in their cluster(s), plus field-less reports from their own staff | Review enrollments, approve requests, investigate discrepancies, correct values; sap, tapper insights, billing for their cluster |
| FieldPersonnel | Cluster or fields | All 8 | Own submissions | Submit, save offline, track sync. Reporting outside their area is flagged for review |
| Tapper / Caretaker | Their field | Limited forms | Own submissions | Submit permitted forms |

- **Areas follow Master Data.** A field belongs to a cluster (field's `parent`), and a cluster belongs to a municipality (cluster's `parent`). A field added later under Cluster 04 is automatically visible to the Cluster 04 supervisor and that municipality's Harvest Officer, without editing their accounts.
- **What gets scoped:**
  - Dropdowns and filters (municipality, cluster, field) only offer the user's own area.
  - Server data is filtered on every request: records, dashboards, discrepancies, sap, tapper insights, billing (including caretakers), sync logs and audit trail.
  - Opening, approving or resolving anything outside the area returns **403 Access denied**.
- **Targets:** a Harvest Officer can set targets for their municipality, its clusters and fields; their dashboards use their municipality's own target when one exists. Supervisors view targets only.
- **Prices:** only Administrators and Management can set price rates.
- **Discrepancy emails** go to the supervisor of that field's cluster and the Harvest Officer of its municipality, if they have an email address set.
- The Users tab gets two new columns, `assignedClusters` and `assignedMunicipalities`. They are added automatically when you save a user, or when you run `setupSystem`.

---

## 5. Master data (dropdowns)

All dropdowns come from the **MasterData** tab. Each row has these columns: `key`, `value` (the label shown), `category`, `sortOrder`, `isActive` and `parent`. You can edit the tab directly or use **Settings → Administration → Master data** in the app.

| Category | Used by | `parent` links to |
|---|---|---|
| municipalities | Nipa request | – |
| clusters | Nipa / Material request | municipality key |
| fieldCodes | All forms | cluster key |
| tapperNames, caretakerNames | Operational Palm | field code (assignment check) |
| haulerNames, supervisors, categories, enrollmentTypes, enrollmentStatuses, inventoryStatuses, itemCodes, droppingPoints (parent = municipality), requestCategories, nipaCategories, purposes, requestedBy | Various forms | – |

Dependent dropdowns filter automatically: municipality → cluster → field → tapper/caretaker.

To retire a value, set `isActive` to FALSE rather than deleting the row. Old records keep their values.

Phones download master data when they sign in, and again from **Settings → Refresh master data**. If a device has never downloaded it, the forms say so clearly instead of showing empty lists.

---

## 6. How offline and sync work

1. **Submit:** the report is validated, then written to IndexedDB in **one transaction** together with its photos and signature. It gets a unique transaction ID (`TXN-…`) and a reference number (for example `OPR-20261125-7KQ2M`).
2. **Status flow:** `Pending Sync → Syncing → Successfully Synced`. It can also end as `Sync Failed` (server error, retried automatically up to 5 times, then via **Retry Failed**) or `Needs Review` (received but flagged, or refused by the server).
3. **Sync triggers:**
   - reconnecting
   - opening the app
   - every 2 minutes while online
   - right after a submit
   - **Sync Now**
   - Background Sync in Chrome/Android (works even after the tab is closed)
4. **Order of operations:**
   1. Upload any pending photos and signatures to Drive (each one is idempotent by attachment ID).
   2. Send the report.
   3. The server checks the transaction ID *inside a lock*. If it already exists, the server returns the original confirmation. **It never writes a duplicate.**
   4. Only an explicit `success: true` response that echoes the same transaction ID marks a record as synced.
5. **Local records are never deleted because of an upload attempt.** Server-confirmed records are removed only after the retention period you choose in Settings (default 30 days, or "Forever"). Unsynced records are never removed.
6. **Session expiry:** if a sign-in expires while records are waiting, nothing is lost. A banner asks the user to re-enter their PIN, then sync continues.
7. **Weather:**
   - Online: Open-Meteo data is attached at submit time.
   - Offline: the GPS position is saved and the weather status is set to `Pending Weather Retrieval`. When the device reconnects, the weather is retrieved and stored with its own `weatherTs`. The original `submissionTs` is never changed.
   - Weather is never estimated or invented.

---

## 7. Discrepancy and validation center

- Rules live in the **ValidationRules** tab. You can edit them in **Settings → Administration → Validation rules**. Three rule types are available:
  - `compare_abs`: flag when |new − last accepted| > threshold.
  - `compare_pct`: flag when the percentage change > threshold.
  - `max`: flag when a value exceeds a cap.
- The default rules flag any change in the palm counts and ladder count, any change larger than 25% in operational, active or available palms, and any change in inventory quantity for the same field and item.
- **Example:** to monitor a value such as a remaining slashing area (0.245 → 0.246 ha), add the field to the form and the sheet, then add a `compare_abs` rule with threshold `0`.
- **Offline:** the phone runs the same rules against the history it last downloaded. Flags get a `DSC-…` number on the device, and the server reuses that number when it confirms the flag. If the device has no history for that field, the record is marked **Pending Server Validation**. It is never assumed valid.
- **Other checks:**
  - missing required information
  - invalid field code
  - field not assigned to the submitter
  - tapper or caretaker belonging to another field
  - duplicate enrollment (same name + birthday)
- Flagged records are **always saved** with status `Needs Review`.
- Supervisors investigate in the **Discrepancy Center**. Statuses: Unreviewed → Under Investigation → Accepted with Explanation / Rejected / Resolved. An explanation is required.
  - When every discrepancy on a report is accepted or resolved, the report becomes `Accepted`.
  - If one is rejected, the report becomes `Rejected` and is excluded from future comparisons.
- **Corrections** never overwrite silently. The **Corrections** tab stores the original value, the old value, the new value, who made the change, when, and why. The **AuditTrail** tab logs every submission, review, decision, correction, sign-in and admin change.
- Supervisors with an `email` in the Users tab get an email when a discrepancy is flagged in their fields.

---

## 7b. Sap production (connects your existing sap Google Sheet)

The app **reads** your sap sheet and never changes it. Keep recording sap there exactly as you do now.

### Connect it (one time)

1. Open your sap Google Sheet. Copy its ID from the link: `https://docs.google.com/spreadsheets/d/`**`THIS-PART`**`/edit`.
2. Make sure the Google account that owns the Harvest OMS Apps Script can open the sheet. If it's a different account, share the sheet with it as **Viewer**.
3. In Apps Script, go to **Project Settings → Script properties** and add:

| Property | Value |
|---|---|
| `SAP_SPREADSHEET_ID` | the ID from step 1 (required) |
| `SAP_SHEET_NAME` | the tab name, if the sap data is not on the first tab |
| `SAP_DATE_COLUMN` | `harvest_date` (default) or `collection_date` |
| `SAP_DATE_ORDER` | `DMY` (default: 02/11/2026 = 2 November) or `MDY` |
| `SAP_QTY_COLUMN` | only if auto-detection picks the wrong column. Give the exact header, e.g. `after_boil_sap_in_kg` |
| `SAP_KG_PER_LITER` | only if the quantity column is in **liters** and you want kg (e.g. `1.05`) |

4. Run `setupSystem` again. This adds the new **SapTargets** tab.
5. Run `testSapConnection`. The Execution log shows the rows read, the quantity column and unit it detected, the date column, and the date range.
6. Run `importSapFieldsToMasterData`. It adds every field code and cluster found in the sap sheet to Master Data.
7. In the **MasterData** tab, set each **cluster's `parent` to its municipality**. This is how sap rolls up by municipality.
8. **Deploy → Manage deployments → Edit → New version**. Users get the new page the next time they open the app online.

### Columns it reads

These are the columns in your sheet the app uses. The others are ignored.

| Your column | Used for |
|---|---|
| `name_of_tapper` | Tapper breakdown |
| `harvest_date` (or `collection_date`) | Which day the sap counts for |
| `field(s)_code` | Field (matched to Operational Palm reports and Master Data) |
| `cluster_no.` | Cluster |
| `…sap_in_…` | Sap quantity (detected automatically) |
| `brix`, `sap_ph_after_boil` | Average brix and pH (quality) |
| `area` | Extra filter and grouping (e.g. Rizal / Farm) |

Rows with a missing date, field code or amount are skipped and counted under "Data source" on the page. They are not silently ignored.

### What the page shows

- **Target progress:** today, this week (Monday to today), this month and this year, as actual against target to date. Each shows a status: ✓ On target (100% or more), ! Slightly behind (85% or more), ▼ Behind.
- **Totals for any date range:**
  - total sap and target
  - operational palms
  - **sap per palm** = total sap ÷ operational palms
  - **sap per palm per day**
  - average brix and active tappers
- **Charts:**
  - sap collected per day against the target line
  - operational palms over the same days
  - sap per palm per day
  - Ranges longer than about two months switch to weekly buckets, and ranges over a year switch to monthly ones.
- **Summary table** by municipality, cluster, field code, area or tapper. You can sort it and click a row to drill down. You can also export it to Excel or CSV.
- **🏆 Yield ranking:** fields ranked by sap per palm, either for the whole period or per day, with an overall line for comparison.
- **Dashboard card:** this month's progress, plus the top-yielding field.

**Operational palms** for each field and day come from the latest accepted **Operational Palm report** on or before that day. That's why the `field(s)_code` values in the sap sheet must match the Field Codes used in Operational Palm reports. Fields with sap but no palm report are listed so you can fix them.

### Targets (🎯 Targets button; Administrator and Management)

- You can set a target for a **field, cluster, municipality, area or overall**, as an amount **per day, week, month or year**.
- Each target is converted to a daily rate. For example, 1,500 kg per month = 50 kg per day in a 30-day month. This means any date range gets the correct target.
- A cluster, municipality or overall target is used when one exists. Otherwise the app adds up the targets of its fields.
- To change a target, add a new one with **Effective from** set to the change date. Earlier dates keep the old target.
- Supervisors and field staff see targets and progress for their own assigned fields only. Tappers and caretakers don't have access to this page.

### Speed

The backend reads the sap sheet, adds it up per day and field, and caches the result for 10 minutes. It re-reads straight away whenever a row is added. 2,000 rows took about 40 ms in testing.

On phones, the last result for each view is saved, so the page still opens offline with a "showing data from …" note.

---

## 7c. Several Google Sheets, Tapper Insights and Sap Billing (v2.2)

### Connecting several sheets

Go to **Settings → Administration → Data sources → ＋ Add sheet**. Paste the sheet link, choose the tab, then tap **Test sheet**. The test shows which columns it found and the first 5 rows, so you can check before saving.

| Type | Used by | Examples |
|---|---|---|
| `sap` | Sap Production, Tapper Insights | Your sap data sheet. Add one per year, area or team if you split them; they are added together. |
| `billing` | Sap Billing | Your weekly billing summary (Week No., Cut-off, Tapper Name, Total Sap (kg), Sap Payable … Total Amount). |

- Share each sheet with the account that owns the Apps Script. Viewer access is enough, because the app never writes to these sheets.
- Don't add the same data twice as the same type (for example, the same month in two sap sheets), or it will be counted twice.
- Run `setupSystem` once after updating `Code.gs`. It creates the **DataSources**, **PriceRates** and tapper-status lists.
- The old `SAP_SPREADSHEET_ID` script property still works if no sap source is listed.

**Columns detected automatically** (header row anywhere in the first 10 rows; spelling, spaces and case don't matter):

| Meaning | Column names recognised |
|---|---|
| Field | **Actual Field Code** (preferred), Field Code, field(s)_code |
| Cluster | Actual Cluster, cluster_no., Cluster, **All** |
| Area / location / palm owner | Actual Area, Area · Location · Palm Owner |
| Date | harvest_date / Harvest Date (or as set). If there is none: **Cut-off** ("Nov 9 - Nov 15, 2026"; the year is optional) or **Week No.** |
| Sap quantity | Total Sap (kg), Quantity, …sap_in_… |
| Pay | **Sap Payable**, Monthly Incentive, Training Fee, Caretaker Fee, Hauling Fee, Additional, Deduction, **Total Amount** |
| Other | Tapper Name / name_of_tapper, Brix, Billing Scheme |

### Tapper Insights (menu → Tapper Insights)

- **Top tappers:** most operational palms, most sap, and highest yield (a tapper's sap ÷ their own operational palms). Tappers who have left are excluded.
- **Retention by field code:**
  - tappers on record, active, left this period, left in total, retention %
  - Fields are sorted so the one with the most tappers leaving is at the top.
- **Tapper history per field:** each tapper's first and last sap date, days, sap (all time and this period), current palms, average brix and status. Tappers who left are shown struck through.
- **Leavers list:** who left, from which field, when, and their status (Resigned, Transferred, AWOL…).

**Operational Palm form changes:**
- It's now a **weekly report per tapper per category**. The week number is set from the date automatically.
- A new required **Tapper Status** question was added.
- A field's palms = the sum of each tapper's latest report for each category. When a tapper's status is Resigned, Transferred, Terminated or AWOL, their palms stop counting from that report.
- Each report is compared with the **same tapper's and category's** previous report, not another tapper's.
- The status list lives in MasterData (category `tapperStatuses`). Set `parent` = `Left` for any status that means the tapper has left.

### Sap Billing (menu → Sap Billing; Administrator, Management, Supervisor)

- **Total earnings** = Σ Total Amount.
- **Sap payable** = Σ Sap Payable.
- **Other pay** = incentives + training + caretaker + hauling + additional − deductions.
- **Price per kilo** = Σ Sap Payable ÷ Σ Total Sap (kg). It's a weighted average and doesn't include fees. It's shown overall and **per municipality, cluster, field code, area, palm owner or tapper**, with the minimum and maximum.
- **Tappers and caretakers are separated.** A row counts as a caretaker row when it has Caretaker Qty or a Caretaker Fee but no sap of its own, or when the name is listed under `caretakerNames` (and not `tapperNames`) in Master Data.
  - Tapper earnings, top earners, the price per kilo and the group table count **tappers only**.
  - **🧑‍🔧 Caretakers – weekly earnings** is a simple monitor: one row per caretaker with their total, average per week, earnings for each of the latest 12 cut-off weeks (₱0 = no pay that week), kg handled, and caretaker fee. It has its own sheet in the Excel export.
  - The "Caretaker earnings" card shows caretaker pay and all pay combined.
- **Earnings per week** follows the sheet's cut-offs and week numbers. You can click down from municipality to cluster, field and tapper, and export the per-tapper payroll, groups and weeks to Excel.
- **💲 Price rates** are only needed for sheets that have **no** Sap Payable, Price or Amount column. They can be set by tapper, field, cluster, area, billing scheme or for all, with an optional brix range and effective dates.
- Supervisors only see their own assigned fields. Field personnel, tappers and caretakers don't have access to billing.

---

## 8. API contract (POST, `Content-Type: text/plain`)

```
{ "action": "...", "token": "...", ...payload }  →  { success, data, error, code, timestamp }
```

| Action | Who | Purpose |
|---|---|---|
| `healthCheck`, `login` | public | Connection test; sign in (returns token, user, permissions) |
| `refreshSession` | any | New token |
| `getMasterData`, `getValidationBaseline` | any | Dropdowns; rules + last accepted values for offline validation |
| `submitForm` | form permission | Idempotent submit; returns `serverTxnId`, `recordStatus`, `needsReview`, `discrepancies` |
| `syncAttachment` | any | Idempotent image upload to Drive (JPEG/PNG/WebP, ≤10 MB) |
| `updateWeather` | owner/reviewer | Attach weather retrieved after reconnect |
| `getSubmissions`, `getRecord` | scoped | Lists / detail (attachments, discrepancies, corrections, audit) |
| `reviewRecord` (`approveRequest`) | Supervisor/Admin | Accept/Reject, Approve/Reject requests, incident status |
| `correctRecord` | reviewer, or owner while Needs Review | Field correction with reason |
| `getDiscrepancies`, `resolveDiscrepancy` | scoped / reviewer | Discrepancy Center |
| `getDashboardStats` | scoped | Personal / supervisor / management statistics |
| `getSyncLogs`, `getAuditTrail` | scoped | Logs |
| `getSapSummary` | sap permission, scoped | Sap totals, target progress, series, groups, yield ranking |
| `getSapTargets`, `saveSapTarget` | view: sap · edit: Admin/Management | Sap targets |
| `getTapperInsights` | sap permission, scoped | Top tappers, retention, leavers, history per field |
| `getBillingSummary` | billing permission, scoped | Earnings, top earners, price per kg by group, weekly series |
| `getPriceRates`, `savePriceRate` | view: billing · edit: Admin/Management | Fallback price table |
| `listDataSources`, `testDataSource`, `saveDataSource` | Administrator | Connected Google Sheets |
| `listUsers`, `saveUser`, `saveMasterData`, `saveValidationRule` | Administrator | Administration |

---

## 9. Testing checklist

The items below were run automatically in a real Chromium browser with the service worker and IndexedDB active, against `Code.gs` running in a simulated Apps Script environment (46/46 passed). Repeat the ✱ items on real phones before go-live.

- [x] Online submission is confirmed by the server, with GPS and live Open-Meteo weather
- [x] Offline submission is saved on the device with a reference number, marked "waiting to sync", weather `Pending Weather Retrieval`
- [x] Browser refresh while offline: the app loads from cache and all 6 offline records are still there
- [x] Offline photo capture and offline signature are stored in IndexedDB and uploaded to Drive on reconnect
- [x] Automatic sync on reconnect sends every record; the weather is filled in later with a separate timestamp
- [x] Duplicate prevention: re-sending a synced transaction leaves the row count unchanged; 12 simultaneous calls with 6 IDs produce exactly 6 rows
- [x] Failed sync and retry: with the server down the record stays local and is not marked synced; **Retry Failed** then syncs it, including evidence photos
- [x] Validation: required fields, negative numbers, Date End before Date Start; entered values are kept after an error
- [x] Offline discrepancy detection; the server reuses the device's discrepancy number; the original timestamps are preserved
- [x] Supervisor sees synced records, records an explanation (required), the report becomes Accepted, and the audit trail is kept
- [x] Another supervisor gets 403 on FC-001 records and discrepancies (backend enforced)
- [x] Tapper cannot submit a ladder request (403) and cannot see other people's records
- [x] Management can view and export CSV but cannot resolve discrepancies
- [x] Offline sign-in with cached credentials
- [x] Sap module: totals and per-field sums match the raw sheet exactly; sap per palm = sap ÷ operational palms; field/cluster/overall targets and roll-ups; weekly buckets for long ranges; supervisor scope; tapper denied; supervisor cannot edit targets; offline cached view (31 checks)
- [x] Several sheets: two sap sheets combined exactly; billing summary (header row 1, Cut-off with/without year, "All" = cluster) matches Σ Total Amount and Σ Sap Payable ÷ Σ kg; caretaker fee-only rows; top earner; price per kg per field/cluster/municipality/palm owner; leavers from tapper status; field palms = Σ tapper × category; per-tapper yield; permissions (52 checks)
- [x] Areas: Supervisor per cluster and Harvest Officer per municipality see only their own fields across sap, billing (incl. caretakers), tapper insights, records, discrepancies and dashboards; 403 outside their area; officers set targets only for their municipality and their target is used; new fields inherit access through Master Data; field dropdowns limited to own area (33 checks)
- [ ] ✱ Add your real billing summary in Data sources → Test sheet, and compare one week's Total Amount with your sheet
- [ ] ✱ Run `testSapConnection` on your real sap sheet and compare one month's total with your own sheet total
- [ ] ✱ GPS permission prompt and accuracy on Android and iPhone outdoors
- [ ] ✱ Camera capture on your staff's actual phone models
- [ ] ✱ Install to home screen; open in airplane mode
- [ ] ✱ Real Apps Script deployment with 3+ phones submitting at the same time

---

## 10. Notes and limits

- **iPhone:** Safari does not support Background Sync. Records sync when the app is opened or brought to the foreground, and every 2 minutes while it's open. Android/Chrome also syncs in the background.
- **Photo privacy:** uploaded images are shared as "anyone with the link can view" so they display in the app. If your Google Workspace policy blocks that, uploads still work, but thumbnails show an "Open in Drive" link instead.
- **Apps Script quotas:** about 30 simultaneous executions and 6 minutes per call. Each submission is a single quick call, and writes are serialized with `LockService`. For very high volume (thousands of reports per day), consider archiving old rows yearly.
- **Storage:** photos are compressed to about 1280 px JPEG (roughly 100–300 KB each) before they are stored. The app requests persistent storage so the browser doesn't evict offline data.
- **PINs:** stored as salted SHA-256 on the server. On the device, the offline credential is a PBKDF2 hash; the PIN itself is never stored. Accounts created by the previous version (unsalted hash) are upgraded automatically at their next sign-in.
