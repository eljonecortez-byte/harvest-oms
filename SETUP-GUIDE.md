# Harvest OMS – Setup Guide

This guide takes you from nothing to a working Harvest OMS app on staff phones, connected to your Google Sheets.
No programming is needed. Just follow the steps in order.

**Time needed:** about 45 minutes.

**You need:**
- A **Google account** that will own the database. Use a company account that won't be deleted (not a personal one that might leave with an employee).
- A **GitHub account** (free): <https://github.com/signup>.
- The Harvest OMS files from the `Harvest` folder.
- The links to your **sap data** Google Sheet and your **billing summary** Google Sheet.

### How the pieces fit together

```
 Staff phones / computers                 Google (your account)
┌───────────────────────────┐          ┌─────────────────────────────────┐
│  Harvest OMS app           │  ──────► │  Apps Script (Code.gs)          │
│  (hosted on GitHub Pages)  │  ◄────── │   = the "backend"               │
│  works offline, syncs      │          │        │                        │
└───────────────────────────┘          │        ▼                        │
                                        │  Harvest OMS Database (Sheet)  │ ← forms, users, targets…
                                        │  Sap data Sheet(s)   (read)     │ ← your existing sheet
                                        │  Billing summary Sheet (read)  │ ← your existing sheet
                                        └─────────────────────────────────┘
```

- **GitHub Pages** hosts the app: the screens people use.
- **Apps Script** is the backend. It saves form submissions to the database sheet and reads your sap and billing sheets.
- **Your existing sap and billing sheets are never changed.** The app only reads them.

---

## Part A – Create the database and backend (Google)

### A1. Create the database spreadsheet

1. Go to <https://sheets.google.com> and click **Blank spreadsheet**.
2. Name it **Harvest OMS Database** (top-left).
3. Go to **File → Settings**:
   - **Locale:** Philippines
   - **Time zone:** (GMT+08:00) Manila
   - Click **Save settings**.

### A2. Add the backend code

1. In the same spreadsheet, click **Extensions → Apps Script**. A new tab opens.
2. Rename the project (top-left, "Untitled project") to **Harvest OMS Backend**.
3. Click the gear icon **Project Settings** on the left:
   - Set **Time zone** to **(GMT+08:00) Manila**.
   - Tick **Show "appsscript.json" manifest file in editor**.
4. Click the **< > Editor** icon on the left and open **Code.gs**.
5. **Delete everything** in it. Then open the `Code.gs` file from the Harvest folder (Notepad works), copy **all** of it, and paste it in.
6. Click the **💾 Save** icon.

> Check: open `appsscript.json` in the editor. It should contain `"timeZone": "Asia/Manila"`. If it shows another zone, change it to `Asia/Manila` and save.

### A3. Create the database tabs

1. At the top of the editor, choose **setupSystem** in the function dropdown (next to **▷ Run**).
2. Click **▷ Run**.
3. The first time, Google asks for permission:
   1. Click **Review permissions** and choose your account.
   2. If you see **"Google hasn't verified this app"**, click **Advanced → Go to Harvest OMS Backend (unsafe)**. This is normal for your own script.
   3. Click **Allow**.
4. Wait for **"Execution completed"** in the log at the bottom.
5. Go back to the spreadsheet tab. You should now see tabs such as *OperationalPalm, Enrollment, MasterData, Users, DataSources, PriceRates, SapTargets…*

### A4. (Optional) Load sample dropdown values

`seedMasterData` fills the **MasterData** tab with **example** values (FC-001…, "Supervisor One", Mati City…). These are useful to try the app, but they're not your real data.

- **To try the app first:** run `seedMasterData` the same way as A3. Delete the sample rows from the MasterData tab before go-live.
- **To go straight to real data:** skip this step. You'll fill in Master Data in Part E.

### A5. Create the administrator account

1. Choose **createDefaultUsers** and click **▷ Run**.
2. The **Execution log** shows something like:
   `Initial accounts (write these PINs down, then change them): {"ADMIN":"483920"}`
3. **Write down that PIN.** You'll sign in with User ID **ADMIN** and that PIN.

> Lost it later? Choose **resetAdminPin** in the function dropdown and click **▷ Run**. A new ADMIN PIN appears in the Execution log.

### A6. Publish the backend (deploy as a web app)

1. Click the blue **Deploy → New deployment** button (top-right).
2. Click the gear ⚙ next to "Select type" and choose **Web app**.
3. Fill in:
   - **Description:** Harvest OMS v2.2
   - **Execute as:** **Me** (your email)
   - **Who has access:** **Anyone**. Not "Anyone with Google account": staff phones aren't signed in to Google. The app has its own user ID + PIN sign-in.
4. Click **Deploy** and allow access again if asked.
5. Copy the **Web app URL**. It looks like:
   `https://script.google.com/macros/s/AKfy…long…code/exec`
   Save it somewhere; you'll paste it into the app in Part C.

### A7. Test the backend

Paste the Web app URL into your browser's address bar. You should see text like:

```
{"success":true,"data":{"status":"ok","app":"Harvest OMS","version":"2.2.0",…}
```

If you see a Google sign-in page or "access denied" instead, redo A6 and make sure **Who has access = Anyone**.

---

## Part B – Put the app on GitHub Pages

### B1. Create the repository

1. Sign in at <https://github.com> and click **+ → New repository** (top-right).
2. **Repository name:** `harvest-oms`. This becomes part of the web address.
3. Choose **Public**. GitHub Pages is free for public repositories; private ones need a paid plan.
   This is safe: no passwords or data are in these files. The data stays in your Google account, and the backend URL is not in the code.
4. Click **Create repository**.

### B2. Upload the files

1. On the new repository page, click **uploading an existing file**, or **Add file → Upload files**.
2. From your Harvest folder, drag in **these** files:

   | Upload ✅ | Don't upload ❌ |
   |---|---|
   | `index.html`, `styles.css`, `db.js`, `app.js`, `forms.js`, `pages.js`, `sap.js`, `insights.js` | `Code.gs` (it lives in Apps Script) |
   | `service-worker.js`, `manifest.json` | `_backup_v1` folder |
   | the whole **`icons`** folder (drag the folder itself) | `mockup` folder, `Claude outputs` folder |
   | `README.md`, `SETUP-GUIDE.md` | |

3. Scroll down and click **Commit changes**.
4. Check that the repository shows the files **at the top level**, with `index.html` next to `app.js`, and an `icons` folder containing 6 files.
   - If everything ended up inside a `Harvest/` folder, delete it and upload again, dragging the **files**, not the folder that contains them.

### B3. Turn on GitHub Pages

1. In the repository, click **Settings → Pages** (left menu).
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Set **Branch** to **main**, with folder **/ (root)**, and click **Save**.
4. Wait 1–2 minutes and refresh the page. A box appears: **"Your site is live at `https://<your-username>.github.io/harvest-oms/`"**.
5. Open that link. You should see the Harvest OMS sign-in screen with the palm logo.

---

## Part C – Connect the app to the backend

1. On the sign-in screen, tap **⚙️ Backend URL settings**.
2. Paste the **Web app URL** from A6, tap **Test**, and wait for **"✓ Connected – server version 2.2.0"**. Then tap **Save**.
3. Sign in with **ADMIN** and the PIN from A5.
4. **Change the admin PIN now:** go to **Settings → Administration → Users**, tap **Edit** on ADMIN, type a new 4–8 digit PIN, and tap **Save**.

### Make a one-tap setup link for staff

So staff don't have to paste the long backend URL, send them this link (all on one line):

```
https://<your-username>.github.io/harvest-oms/?api=<paste the Web app URL here>
```

Opening it once saves the backend URL on their phone automatically.

---

## Part D – Connect your existing Google Sheets (sap data and billing summary)

The app reads your sheets. You add each one under **Data sources**.

### D1. Give the backend permission to read the sheet

- **If the sap and billing sheets are owned by the same Google account as the database:** nothing to do.
- **If someone else owns them:** open each sheet, click **Share**, and add the email of the account that owns Harvest OMS Backend as a **Viewer**. Viewer is enough, because the app never edits them.

### D2. Add the sap data sheet

1. In the app: **Settings → Administration → Data sources → ＋ Add sheet**.
2. Fill in:

   | Field | What to enter |
   |---|---|
   | Type | **sap – sap production** |
   | Name | e.g. `Sap data 2026` |
   | Spreadsheet link or ID | paste the full link from the browser address bar |
   | Tab name | the tab that holds the data (e.g. `Sap Data`). Leave blank if it's the first tab |
   | Date column | `harvest_date` (or `collection_date` if you report by collection day) |
   | Date order | **DMY** (02/11/2026 = 2 November) |
   | Quantity column | leave blank; it's found automatically |

3. Tap **Test sheet** and check the green box. It should show:
   - **rows read** (and how many were skipped)
   - **Quantity:** your sap amount column, and whether it is in **kg** or **L**
   - **Field:** `field(s)_code` · **Cluster:** `cluster_no.` · **Date:** `harvest_date`
   - a table of the first 5 rows with the right dates, names and amounts
4. If it looks right, tap **Save**.

> If your sap amount is in **liters** and you want kg, enter **kg per liter** (e.g. `1.05`).
> If the test picked the wrong amount column, type that column's exact header into **Quantity column**.

**More than one sap sheet?** (e.g. one per year, or per area.) Add each one the same way; they are added together. **Don't add the same rows twice**, or the totals will double.

### D3. Add the billing summary sheet

1. **Data sources → ＋ Add sheet** again.
2. Fill in:
   - **Type:** **billing – billing / payroll**
   - **Name:** `Billing summary`
   - **Link:** your billing summary sheet
   - **Tab name:** the tab with the weekly rows
   - **Date column:** leave as is. This sheet has no date column, so the app uses **Cut-off** ("Nov 9 - Nov 15, 2026") and **Week No.** automatically.
3. Tap **Test sheet**. You should see:
   - **Quantity:** `Total Sap (kg)` · **Cluster:** `All` · **Date:** `Cut-off (weekly billing periods)`
   - **Sap payable:** `Sap Payable` · **Total:** `Total Amount`
   - sample rows with dates like `2026-11-09` for "Nov 9 - Nov 15, 2026"
4. Tap **Save**.

### D4. Add your field codes and clusters to Master Data automatically

1. Go back to the **Apps Script** tab.
2. Choose **importSapFieldsToMasterData** and click **▷ Run**.
3. The log says how many field codes and clusters were added to the **MasterData** tab.

### D5. Link each cluster to its municipality (important)

Open the **MasterData** tab in the database spreadsheet. For every row with category **clusters**, type the **municipality** in the **parent** column:

| key | value | category | sortOrder | isActive | parent |
|---|---|---|---|---|---|
| Cluster 01 | Cluster 01 | clusters | 1 | TRUE | **Rizal** |
| Cluster 07 | Cluster 07 | clusters | 7 | TRUE | **Bataraza** |
| Cluster 09 | Cluster 09 | clusters | 9 | TRUE | **Bataraza** |

Also add each municipality once, with category **municipalities** (e.g. `Rizal`, `Bataraza`).

This link drives:
- municipality totals in Sap Production and Sap Billing
- what each **Harvest Officer** can see (their municipality = every cluster whose parent is that municipality)

If you skip it, sap shows up under **"Unassigned"** and Harvest Officers see nothing.

---

## Part E – Master data, users, targets and prices

### E1. Master Data (the dropdown lists)

Edit it in the **MasterData** tab, or in the app under **Settings → Administration → Master data**.
Each row is one dropdown choice: `key` (saved value) · `value` (label shown) · `category` · `sortOrder` · `isActive` · `parent`.

| category | Used in | parent (optional) |
|---|---|---|
| municipalities | Nipa request, filters | – |
| clusters | requests, filters, areas | **municipality** |
| fieldCodes | every form | **cluster** |
| tapperNames | Operational Palm | field code (warns if a tapper is reported in another field) |
| caretakerNames | Operational Palm, billing (marks caretakers) | field code |
| haulerNames, supervisors, categories | Operational Palm, requests | – |
| tapperStatuses | Operational Palm (Tapper Status) | **Active** or **Left** (Left = tapper has left) |
| enrollmentTypes, enrollmentStatuses | Enrollment | – |
| itemCodes, inventoryStatuses | Weekly Inventory, Material Request | – |
| droppingPoints | Nipa / Ladder request | municipality |
| requestCategories, nipaCategories, purposes, requestedBy | requests | – |

To remove a choice, set **isActive** to `FALSE` instead of deleting it, so old records keep their value.
After changing Master Data, tap **Settings → ⟳ Refresh master data** in the app. Phones pick it up the next time they're online.

### E2. Register users (Supervisors, Harvest Officers, field staff…)

Only an **Administrator** can do this, and the device must be **online**.

1. Go to **Settings → Administration → Users → ＋ Add user**.
2. **Role:** choose the role first. The form then shows only the area choices that role needs:

   | Role | Area to tick | Example |
   |---|---|---|
   | **Supervisor** | **Cluster(s)** | Juan Santos → Cluster 04 |
   | **Harvest Officer** | **Municipality** | Maria Cruz → Mati City |
   | Field Personnel | Cluster (or field codes) + **Reports to** their supervisor | Pedro → Cluster 04, reports to SUP-C01 |
   | Tapper / Caretaker | Field code(s) + Reports to | FCDA011 |
   | Management | "All municipalities…" (or one municipality) | |
   | Administrator | "All municipalities…" | |

3. Type the **Full name** and a **User ID**. The User ID is what they type to sign in, e.g. `SUP-C01` or `HO-MATI`. It's saved in capitals and must be unique; the app refuses an ID that's already taken.
4. A **6-digit PIN is created for you**. Tap 🎲 for a different one, or type your own (4–8 digits).
5. Optional: an **email** for discrepancy alerts.
6. Tap **Register user**. A box shows the **User ID, PIN and a setup link**. Tap **📋 Copy details** and send them to the person, for example by SMS or Messenger. The PIN isn't shown again; if it's lost, edit the user and set a new one.

Then:
- The person opens the setup link **while online** and signs in once. After that the app also works offline on their phone.
- They only ever see their own area. A field added later under their cluster or municipality appears for them automatically.
- **Use the list** to search by name or ID, or filter by role. Tap a person to edit them: change their area, reset their PIN, or set them to **Deactivated** when they leave. Deactivated users can't sign in, and their past reports are kept.

> Tip: register Supervisors and Harvest Officers **before** field staff, so you can choose them under "Reports to".

### E3. Sap targets

**Sap Production → 🎯 Targets → ＋ Add target.** Administrators, Management and Harvest Officers (for their own municipality) can do this.

- **Level:** field / cluster / municipality / area / overall.
- **Target:** kg **per day, week, month or year**.
- A cluster or municipality without its own target uses the **sum of its fields**.
- When a target changes, add a new one with a later **Effective from** date.

### E4. Price rates (only if needed)

Your billing summary already has **Sap Payable** and **Total Amount**, so **no price rates are needed**. Use **Sap Billing → 💲 Price rates** only for a sheet that has kg but no amounts.

---

### E5. Tapper ID cards (SAP SUPPLIER ID) and Caretaker ID cards

**How IDs are given:** every **Tapper** enrollment gets a permanent ID (e.g. `TP-36`) from the server the moment the record reaches it. The server gives the numbers one at a time under a lock, so two phones can never get the same number – even if both were offline. An ID never changes and is never reused; reprinting never makes a new one. Caretakers do not get a Tapper ID.

**First time setup (Administrator):**
1. Menu → **Tapper ID Management** → **⚙ ID numbering**.
2. If you already gave out paper IDs, set **Next number** to the number after your last one (e.g. last paper ID TP-35 → next number **36**). Keep the prefix `TP-`.
3. If tappers were enrolled before this feature, tap **Give them IDs** in the yellow box – they get the next numbers, oldest enrollment first.

**After enrolling a tapper (field staff / supervisor):** the success screen shows the new **Tapper ID** and a **VIEW MY ID** button. Offline it shows *Pending sync* and a preview; the number appears as soon as the phone syncs. The ID can be opened again later from **History** (tap the enrollment → **View ID**). Only Administrators can print.

**Printing (Administrator):** Menu → **Tapper ID Management** → search by name, Tapper ID or field code → **View** / **Print**, or tick several and **Print selected**. Choose the paper first:
- **A4 sheet – 4 cards per page** (with cut guides), or
- **ID card printer – 1 card per page** (card size 101.6 × 74.5 mm).

In the print window set **Margins: None**, turn **Headers and footers off** and **Background graphics on**. After printing, the app shows **TAPPER ID PRINTED** and asks whether the cards came out correctly – your answer is saved as *Print Confirmed* or *Print Failed* (a browser cannot know whether the printer really finished).

A card is **never printed without the tapper's e-signature** – such cards are listed with a warning and skipped. Every print is saved in the **Tapper ID Printing Log** sheet (who, date, time, count, status, device); **📜 Printing history** shows it in the app. Prints made while offline are kept on the device and sent when it reconnects.

**Caretaker IDs:** caretakers get their own card (green "Caretaker ID" template, no photo) and their own number series **CT-1, CT-2…** – set its next number in **⚙ ID numbering** too. The card shows **Assigned Area** (e.g. Rented / Owned) from the enrollment form. To make Assigned Area a dropdown instead of a typed box, add rows to Master Data with category `assignedAreas` (e.g. `Rented`, `Owned`). The menu item is now called **ID Management**; use the type filter to show tappers, caretakers or both.

**Barangay and Date Started** come from two new (optional) boxes on the enrollment form; if Date Started is empty, the enrollment date is used. Cluster and Municipality come from Master Data via the field code.

## Part F – Phones and offline use

1. Each person opens the setup link from Part C (or the GitHub Pages address) **while online**.
2. Install the app:
   - **Android (Chrome):** tap **Install** in the app header, or ⋮ menu → **Install app / Add to Home screen**.
   - **iPhone (Safari):** tap **Share → Add to Home Screen**.
3. **Sign in once while online.** This downloads the dropdown lists and lets them sign in offline afterwards.
4. From then on, forms work with no signal. Reports are saved on the phone and **sync automatically** when the connection returns. The **Sync Center** shows what's still waiting.

> Each phone must be online for the first sign-in, and again after you change Master Data.

---

## Part G – Updating later

**When `Code.gs` changes:**
1. Paste the new code into Apps Script and save.
2. Click **Deploy → Manage deployments**, then the ✏️ pencil on your deployment.
3. Set **Version: New version** and click **Deploy**.

This **keeps the same URL**, so nothing changes on the phones. Don't use "New deployment", because that creates a new URL. If the update needs new permissions, run `setupSystem` once from the editor.

**When the app files (`.js`, `.html`, `.css`) change:**
1. In GitHub, go to **Add file → Upload files**, drag in the changed files, and **Commit changes**.
2. Phones get the new version on their next online visit. Open the app twice, or close and reopen it.

> Tip: when you upload new app files, also change `CACHE_VERSION` at the top of `service-worker.js` (e.g. `'v2.2.0'` → `'v2.2.1'`). Every phone then refreshes all files at once.

---

## Part H – Messages, calls and notifications

### H1. Messages and calls (work right away)
- Menu → **Messages** (or the 💬 at the top right). Tap **＋ New** to start a chat.
- Who can chat: field staff ↔ their supervisor / Harvest Officer and management; supervisors ↔ everyone in their cluster; Administrators and Management ↔ everyone. Group chats are not ready-made: tap **👥＋ Group**, name it and tick the people to put inside (only people you are allowed to message). The person who made it (or an Administrator) can rename it, add or remove people, or delete it (ⓘ in the chat); anyone can leave. Each row in the list has a green **📞** (calls the number straight away) and a **💬** chat button.
- Messages written without signal wait on the phone (⏱) and are sent automatically later. ✓ = sent, ✓✓ = read.
- **Calls:** everyone adds their own number in **Settings → Account → My mobile number** (Admins can also fill it in under Settings → Users). Then the 📞 button in a chat shows **Call, Text (SMS), Viber and WhatsApp**. Call and SMS use the phone's normal dialer – no mobile data needed.
- While the app is open, new messages arrive within about 10–45 seconds.

### H2. Notifications when the app is closed (free – about 15 minutes, once)
This uses **Firebase Cloud Messaging** from Google. Use the same Google account that owns the Harvest database sheet.

1. Open **console.firebase.google.com** → **Create a project** → name it `Harvest OMS` → turn **Google Analytics off** → **Create project** → **Continue**.
2. On the project page click the **web icon `</>`** ("Add app" → Web). Nickname: `Harvest OMS`. Leave "Firebase Hosting" unticked → **Register app**.
   Firebase shows a code block starting with `const firebaseConfig = {`. **Copy that block.**
3. In Harvest OMS: **Settings → Administration → Notifications** → paste it into box **1. Firebase web app config**.
4. Back in Firebase: click the **⚙ gear → Project settings → Cloud Messaging** tab.
   - Under **Firebase Cloud Messaging API (V1)** it should say **Enabled**. If not: click the **⋮** next to it → *Manage API in Google Cloud Console* → **Enable**.
   - Scroll to **Web configuration → Web Push certificates → Generate key pair**. Copy the long key (starts with `B…`) → paste into box **2. Web Push certificate key pair**.
5. **Project settings → Service accounts** tab → **Generate new private key** → **Generate key**. A `.json` file downloads.
   Open it with **Notepad**, select everything (Ctrl + A), copy → paste into box **3. Service account key**. Then **delete the downloaded file** – it is a password.
6. Click **Save**. The box at the top turns green: *Push notifications are set up*.
7. On **every phone**: Settings → **🔔 Notifications → Turn on notifications → Allow**. Tap **Send me a test** – a notification should arrive in a few seconds.
   - **iPhone:** first Share → **Add to Home Screen**, open Harvest OMS from the Home Screen icon, then turn notifications on (iOS 16.4 or newer).
   - **Xiaomi / Oppo / Vivo / Realme:** Settings → Battery → Chrome (or Harvest OMS) → **No restrictions** and allow **Autostart**, otherwise alerts can be late.

What gets a notification: new chat messages (everyone); new **discrepancies** and new **Nipa / Material / Ladder requests** (the supervisors and Harvest Officers of that field).

### H3. SMS for urgent alerts (optional, paid)
Only new **discrepancies** are sent by SMS – to the supervisors / Harvest Officers of that field who saved a mobile number. Chat messages are never sent by SMS.
1. Sign up at **semaphore.co**, load credits (about ₱0.50 per text), and copy your **API key** from the Account page.
2. Optional: request a **sender name** (e.g. `HARVEST`) in Semaphore; until it is approved leave the sender box empty.
3. Settings → Administration → **Notifications** → paste the API key, set **SMS alerts: On**, **Save**, then **Send me a test SMS** (your own number must be saved in Settings → Account).

## Part I – Operational Palm Dashboard (rented palms and the Palm Definitions Flow)

Menu → **Operational Palms** (also a card on the Dashboard). Every rented palm is in exactly one of 7 categories:

**Rented = Available + Pre-Operational + Operational + Active + Inactive + Rest + Unavailable**

**I1. Set the rented palms per field (once).** Administrator, Management or Harvest Officer: Operational Palms → **✏️ Rented palms**. Type the number of leased palms for each field and the date it starts → Save. Tip: "use" copies the total the tappers report now, or the number from the latest Ladder Request. When a lease changes, type the new number with the date it starts – older weeks keep the old number. (The numbers are kept in the sheet **RentedPalms**, one row per change.)

**I2. How the week is added up.** A week shows **only the reports filed for that week** – nothing is carried over from earlier weeks, because every week counts the same palms again. If a tapper sends two reports for the same category in one week, the newer one counts. The Operational Palm form has a **Week** dropdown: this week is chosen for you; pick an earlier week (up to 8 back) for a late report.

**I2b. Who has reported.** The card "📋 Week N – who has reported" shows how many fields are complete and which tappers are missing. Expected tappers = the tappers listed under the field in Master Data (tapperNames, parent = field code) plus anyone who reported there in the last 8 weeks and has not left. A field is only checked against its rented palms once every expected tapper has reported.

**I2c. By cluster and reminders.** Under the card, **By cluster** shows each cluster's supervisor, fields complete, tappers reported and who is still missing. **Open** filters the dashboard to that cluster. Administrators, Management and Harvest Officers can tap **🔔 Remind**: the cluster's supervisor gets a message (with a notification) listing the missing fields and tappers, and the row shows when it was last reminded. A cluster's supervisor = an active user with role Supervisor whose area includes that cluster (Settings → Users).

**I2d. Field type and palm rules.** Operational Palms → **✏️ Fields: type & rented palms** → Type per field (kept in Master Data, category **fieldTypes**, key = field code, value = Rented or Farm; not set = Rented).
- **Rented:** palms in the categories that need a ladder (Available, Pre-Operational, Operational, Active, Inactive) can only go up when ladders were installed in that field since the last report (1 ladder per palm). Record the Ladder Installation first.
- **Farm** (dwarf coconut): no ladder needed.
- **Both:** palms move one stage at a time along the Palm Definitions Flow – new palms start in Available → Pre-Operational → Operational. A category can only go up if palms left the stage before it.
- The phone stops a report that breaks a rule and says why. Supervisors and Administrators can still submit it – it is then flagged in the Discrepancy Center (Ladder Not Installed / Palm Moved Outside the Flow). The server checks the same rules for every report.

**I3. Moves.** Only the change per category is reported, so the app works out the moves along the arrows of the flow (e.g. Pre-Operational −5 and Operational +5 → 5 palms moved Pre-Operational → Operational). When several categories change in the same week, the moves shown are the best match along the arrows.

**I4. What gets flagged** (the report is still saved; it shows in the Discrepancy Center):
- **Palm Total vs Rented** – after the report, the field no longer adds up to its rented palms (e.g. 5 missing). When a later report makes the field add up again, the flag closes by itself.
- **Palm Moved Outside the Flow** – a tapper's palms skipped a step, e.g. Rest straight to Operational (the flow goes Rest → Inactive → Available → Pre-Operational → Operational).

Note: the older validation rules (any change from the last report is flagged) still run. If they flag too many normal moves now, relax them in Settings → Administration → Validation rules.

## Part J – Ladder & Kubo Monitoring, farmer names and stamped photos

**J1. New forms** (menu → Deliveries & installs): Ladder Delivery, Ladder Installation, Ladder Replacement, Ladder Transfer, Nipa Delivery, Nipa Installation, Nipa Replacement. Each asks the Area as **Cluster → Field Code → Farmer Name**, the supervisor and photos. Pick the request / delivery / ladders it belongs to in the "link" dropdown; if it is not in the list, leave it empty – the app then matches it to the oldest open one of the same field.

**J2. Farmer names.** Add them in Master Data (Settings → Administration → Master data, or the MasterData sheet): category **farmerNames**, key = the farmer's name, **parent = field code**. The form suggests the farmers of the chosen field, and a name can also be typed.

**J3. Monitoring pages** (menu → Monitoring → Ladder Monitoring / Kubo Monitoring). One row per delivery batch with request, delivery and installation dates, damaged / disposed, transfers, age from installation to today and the status.
- Ladders: **Good** below the minimum age, **Due** between minimum and maximum, **Overdue** after the maximum. Set per bamboo on the Ladder Monitoring page (defaults: Patong 8–12 months, Kawayan 5–8, Tiring 5–8). Bamboo types are in Master Data category **bambooTypes**.
- Kubo: shows the age only until you set the replacement age and switch the reminder on (Kubo Monitoring page).

**J4. Daily reminders.** Once: Ladder Monitoring → **🔔 Turn on the daily reminders** (Administrator), or in the Apps Script editor run **installAssetAgeTrigger**. Every morning the supervisor and Harvest Officer of the field get a notification when a batch turns Due and again when it turns Overdue.

**J5. Stamped photos.** Every form except Operational Palm asks for photos (up to 3; Incident Report up to 5). The phone draws the date and time, GPS, area and the person's name into the photo when it is taken – offline too. A photo picked from the gallery that is older than a few minutes gets a red "From gallery" label with the photo's own date. The Enrollment ID portrait has no stamp because it is printed on the ID card.

## Part K – Materials: validation, releasing and the weekly inventory check (v3.3.0)

**Flow:** Material Request (supervisor) → **Material Validation** (Inventory Custodian) → **Material Releasing** (delivery date) → **Material Received** (supervisor confirms) → **Weekly Inventory Check**.

K1. **New role – Inventory Custodian.** Settings → Users → Register user → Role *Inventory Custodian*. Leave the area empty to cover all areas (or tick municipalities / clusters). Only the custodian (and Administrators) can approve, edit the quantity of, or reject a Material Request – supervisors no longer approve them in the review queue.

K2. **Allocations.** Material Validation → *Allocations* tab. Choose a field code + item and the allocation (the most that field should hold). Tick "all fields of the selected cluster filter" to set a whole cluster at once. Saved in the sheet **MaterialAllocations** (the latest row wins; an empty number removes it).

K3. **Validation.** Each waiting request shows the allocation, what is in the field now (last weekly count + received − damaged ± transfers), approved but not yet received, the total after this request, and the last request. Chips: 🆕 New · 🔁 Repeat · ⛔ Over allocation. A request over the allocation is flagged as a repeat request when an earlier one exists. Approving over the allocation, changing the quantity, or rejecting needs a remark. "Use N (fits allocation)" fills the quantity that fits.

K4. **Releasing.** Set the delivery date on each approved card. After the date the card moves to *Delivered – waiting receipt* and counts the days (red after 3 days). The supervisor taps **Confirm received**, which opens the *Material Received* form filled in. A short delivery, an over delivery or damaged-on-arrival items are flagged in the Discrepancy Center; the request becomes *Received* or *Partially Received*.

K5. **Two more small forms:** *Material Damage Report* (broken, worn out, lost, stolen – reasons in Master Data category **damageReasons**) and *Material Transfer* (field → field).

K6. **Weekly Inventory** stays the same form. When it is submitted, each usable line (not Damaged / Missing / For Repair…) is checked: **expected = last count + received (less damaged on arrival) + moved in − damaged − moved out**. A mismatch is flagged as *Inventory Count Mismatch*; when another line of the same item in the same week brings the total right, the earlier flag closes itself. *Weekly Inventory Check* shows every field + item of a week: Matches / Missing / Extra / Not counted / First count, with an Excel export.

K7. **History.** 🕘 on any row opens the full story of that item in that field – requests, approvals, delivery dates, receipts, damage, transfers and weekly counts.

New sheets (created automatically on first use, or by running `setupSystem()`): **MaterialReceived, MaterialDamage, MaterialTransfers, MaterialAllocations**; new columns on **MaterialRequests** (approvedQty, validatedBy, validatedAt, validationRemarks, deliveryDate, deliverySetBy, receivedQty, receivedAt).

K8. **↩️ Damage Return (v3.4.0).** When damaged materials go back to the warehouse, the supervisor files *Damage Return*: cluster, field, the damage report it closes (dropdown), item, quantity, date, photo. Returning more than was reported damaged is flagged *Return Exceeds Damaged*. Saved in the sheet **MaterialReturns**.

K9. **📊 Material Inventory (v3.4.0).** Materials → Material Inventory. Filters: municipality, cluster, field code, supervisor, material type, period (From – To) and the Weekly Inventory week for "In the area".
- **Withdrawn** = approved quantity with a delivery date in the period (released by the custodian). **Received** = Material Received. **In the area** = usable count of the latest Weekly Inventory up to the chosen week. **Damaged** = Damage Reports + damaged on arrival. **Returned** = Damage Returns. **Not yet returned** = all damage so far not returned.
- **Most damaged – by area** and **By area** switch between municipality, cluster, field code and supervisor (the supervisor whose assigned clusters / fields cover the field in Users). Damage rate = damaged ÷ received: red 7%+, yellow 4–7%, green under 4%. Tap a row to drill down; tap a field to see its items and open their history. Excel export has every view.

## Part L – Sap quality: average sap per day, Brix and pH (v3.5.0)

L1. **Sap Production** now shows **Average sap per day** (total ÷ days with collection, with the change against the same number of days before), **Average Brix** and **Average pH** (weighted by kg, with their range), the number of days below the pH "sour" limit and how many rows have a reading. Brix and pH come from the Brix and pH columns of the sap sheet (Data Sources).

L2. **📈 Brix and pH over time** has its own filters: Municipality → Cluster → Field code → Tapper (each list only shows what is inside the one before). Day / Week / Month. The selection is drawn solid; the level above it (e.g. the whole field when a tapper is picked) is drawn faint and dashed to compare.

L3. **⚙ Quality limits** (Administrators, Management, Harvest Officers): good Brix range, Brix warning, pH warning and pH sour. They colour the chips green / yellow / red and draw the band and the dashed line. Set them to match your process (for example pH after boiling).

L4. The page filters also have a **Tapper** filter, and the summary table shows Avg kg/day, Avg Brix and Avg pH for every grouping. **💧 Sap per day** and **Per week** are under the chart.

## Troubleshooting

| What you see | What to do |
|---|---|
| "Unexpected response from server" when testing the backend URL | Deployment access isn't **Anyone**, or you're using an old URL. Redo A6, or use Manage deployments → Edit → New version. |
| "Authentication required" / "Session expired" | Sign in again (Settings → Renew session). Records on the phone are kept. |
| "Cannot open …" on Test sheet | Wrong link, or the sheet isn't shared with the backend owner (D1). |
| "columns not found …" on Test sheet | The headers differ. The message lists the headers it saw. Type the right one into **Quantity column** or **Date column**. |
| Dates are a month off (e.g. Feb instead of Nov) | Set **Date order** to DMY (or MDY) in the data source. |
| Sap or billing shows "Unassigned" municipality | Fill in the cluster's **parent** in MasterData (D5). |
| A Harvest Officer or Supervisor sees nothing | Their area isn't ticked (E2), or clusters have no municipality parent (D5). |
| Dropdowns say "No options – download master data" | Go online and tap **Settings → ⟳ Refresh master data**. |
| "Sap per palm" is blank for a field | That field has no **Operational Palm** report yet, or its code differs from the sap sheet. |
| Totals look doubled | The same rows were added as two sources of the same type. Deactivate one in Data sources. |
| Red "Sync failed" on a phone | Open **Sync Center** and tap **Retry failed**. The record is never lost. |
| Staff don't see a new app version | Close and reopen the app while online. Bump `CACHE_VERSION` next time (Part G). |

---

## Go-live checklist

- [ ] Database spreadsheet and Apps Script are in Manila time zone (A1, A2)
- [ ] `setupSystem` ran; ADMIN PIN written down **and changed** (A3, A5, C)
- [ ] Web app deployed with **Who has access: Anyone**; URL tested in a browser (A6, A7)
- [ ] App is live on GitHub Pages and connected to the backend (B, C)
- [ ] Sap sheet(s) and billing summary added and **Test sheet** looks right (D2, D3)
- [ ] Field codes imported; every cluster has its municipality as parent (D4, D5)
- [ ] Sample master data removed (if you ran `seedMasterData`)
- [ ] Tapper names in the sap sheet, billing sheet and Operational Palm match exactly
- [ ] Users created: Harvest Officers (municipality), Supervisors (cluster), field staff (E2)
- [ ] Targets entered (E3)
- [ ] One week's **Total Amount** in Sap Billing matches your billing sheet
- [ ] Tested on one phone: install, sign in, go offline, submit a report, go online, and it syncs (F)
