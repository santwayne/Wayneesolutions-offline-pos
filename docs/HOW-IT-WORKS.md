# Offline POS — how the software works

A plain-language guide for the outlet owner, manager, cashier and the Wayne E Solutions support team.

---

## 1. The big picture

```
 OUTLET (shop)                                        OWNER (anywhere)
 ┌──────────────────────────────────────┐             ┌──────────────────┐
 │ Windows PC                           │   private   │ Owner phone app  │
 │  • Counter app (billing screen)      │◄──encrypted─┤  (read-only)     │
 │  • Billing service (runs in back)    │     VPN     │                  │
 │  • Database — ALL data stays here    │             └──────────────────┘
 │  • Thermal printer + cash drawer     │
 │  • USB backup drive                  │
 └──────────────────────────────────────┘
```

- **Billing works with no internet.** Bills, KOTs, printing, stock and reports all run on the outlet PC.
- **No cloud.** Sales data is never uploaded to any server or cloud database.
- **The owner watches from the phone** through a private encrypted connection (Tailscale or WireGuard) straight to the outlet PC.
- **Remote view needs** the PC, router and internet to be on. If they are off, billing still works at the counter, but the phone shows "Outlet offline".

---

## 2. Who uses what

| Role | Where | Can do |
|---|---|---|
| **Cashier** | Counter app (PIN login) | Open/close own shift, take orders, send KOT, bill, see today's bills, reprint, cancel (if allowed), cash drawer entries |
| **Manager (admin)** | Counter app | Everything a cashier can + menu, prices, tables, stock, purchases, staff, phone pairing, backups, settings, reports |
| **Owner** | Phone app (and counter if needed) | Live sales, bills, staff activity, alerts, stock — **read-only** from the phone |

Every staff member gets their **own PIN**. Never share logins — the reports show who did what.

---

## 3. A normal day at the counter

### Start of day
1. Cashier signs in with username + PIN.
2. **Shift & Cash → Open shift**: count the cash in the drawer and enter it. Billing is locked until a shift is open.

### Dine-in order
1. **Billing** → tap a table (free tables are white, busy tables orange with the running total).
2. Tap menu items to add them. Use the category buttons or search.
3. **Send KOT** — the kitchen ticket prints. Items now show a green **KOT** tag.
4. More items later? Add them and send KOT again — only the new items print.
5. **Bill** → check total → choose **Cash / UPI / Card** (or tick *Split payment*) → **Save & print**. The table becomes free.

### Takeaway / delivery
Tap **+ Takeaway** or **+ Delivery**, add items, Bill. KOT is optional for these.

### Discounts
In the Bill screen enter ₹ or %. A **reason is required**. Big discounts (default 10%+) alert the owner.

### Removing an item
- **Before KOT:** tap **−**, removed straight away.
- **After KOT:** a reason is required and the **owner is alerted** (common way food is given away free).

### Customer / GST bill
In the Bill screen tap *+ Customer details* to add name, phone or the customer's GSTIN.

### Reprint & cancel
**Bills** tab → tap a bill:
- **Reprint** prints a copy marked *DUPLICATE COPY*. The owner is alerted (a duplicate can be used to pocket cash).
- **Cancel bill** needs a reason. The bill is **not deleted** — it stays on record as *cancelled* and a **credit note** is created. Stock goes back. The owner gets a critical alert.

> Bills can never be deleted or edited — not from the app, and not even directly in the database. This protects the owner and keeps proper GST records.

### Cash drawer
**Shift & Cash**:
- *Open drawer (no sale)* — e.g. giving change. Needs a reason; owner is alerted.
- *Cash in* / *Cash out / expense* — e.g. paying the milk supplier. Needs amount + reason.

### End of day
**Shift & Cash → Close shift**: count the cash and enter it. The system compares it with what *should* be there:

`expected = opening cash + cash sales − cash refunds + cash in − cash out`

If the difference is more than the limit (default ₹50), the owner gets an alert ("Cash SHORT by ₹…").

---

## 4. Owner phone app

| Tab | Shows |
|---|---|
| **Today** | Net sales, number of bills, average bill, GST, cancelled bills, discounts, payment split (cash/UPI/card), sales by hour, dine-in vs takeaway, tables running right now. Refreshes every 20 seconds. Swipe ‹ › to see other days. |
| **Bills** | Every bill of the day, tap for full detail. Cancelled bills shown in red with who cancelled and why. |
| **Staff** | Per person: sales, cancellations, items removed after KOT, reprints, drawer openings, discounts, cash short/excess per shift. |
| **Alerts** | Everything suspicious, newest first: today / 7 days / 30 days. |
| **Stock** | Items running low, top sellers today, current stock. |

The green/amber bar at the top always says whether the data is **live from the outlet** and when it was last updated. The app never shows old numbers as if they were live.

**Privacy:** the phone stores only the outlet address and login tokens (in the phone's secure keychain). Sales data is kept in memory and wiped when you leave the app.

### What each alert means
| Alert | Why it matters |
|---|---|
| Bill cancelled | Most common way to hide a cash sale |
| Bill reprinted | Duplicate bills can be handed out while cash is kept |
| Item removed after KOT | Food made but not charged |
| High discount | Discounts given to friends/for cash |
| Drawer opened without sale | Cash taken out |
| Cash short at shift close | Money missing |
| Price changed | Menu price edited |
| Many wrong logins | Someone guessing a PIN |
| New phone paired / phone removed | Who can see the data |
| Backup failed | Data not protected |

---

## 5. Manager (Admin) screens

- **Reports** — any date range: sales, GST, discounts, cancellations, staff activity, top items, alerts.
- **Menu** — categories and items: price, GST rate (0/5/12/18/28%), HSN, stock tracking. Hidden items stay in old bills. Price changes alert the owner; old bills keep the old price.
- **Tables** — add, rename, hide tables, group by area (Main, Family, Terrace…).
- **Stock & purchases** — stock levels (for tracked items like bottles, packed goods, sweets by piece), wastage / corrections (owner alerted for reductions), purchase entry from suppliers (adds stock).
- **Staff** — add cashiers/managers/owners, set PINs, disable people who leave.
- **Owner phones** — show a 10-minute, one-time pairing QR; list of paired phones; **Remove** cuts a phone off instantly.
- **Loopdesk QR orders** — link this outlet to Loopdesk table ordering (Loopdesk address + POS key from Loopdesk → Table orders → POS link). See §5a.
- **Backups** — status, *Back up now*, restore, show recovery key (needs the admin password again).
- **Settings** — outlet details, GSTIN/FSSAI, bill prefix, prices include GST, round-off, KOT on/off, whether cashiers may cancel, alert limits, printer, backup folder & time.

### 5a. Loopdesk table QR orders (Dec 2026)

Diners scan the QR on their table (Loopdesk AI add-on), see the menu and order from their phone. Payment stays at the counter.

1. **Link once:** Loopdesk → Table orders → POS link → *Make key*. In the POS: Admin → **Loopdesk QR orders** → paste the Loopdesk address and the key → *Save & connect*. Status shows **● Connected**.
2. The POS sends its **menu and tables** to Loopdesk by itself (within a minute of any change). Prices always come from the POS. In Loopdesk staff can still mark a dish *sold out* and add a description / veg tag.
3. A new QR order rings and the orange **QR orders** button in the top bar opens a list: **Accept & send KOT** puts it on that table (joins the table's open order) and prints the KOT; **Reject** asks for a reason, which the diner sees. *Call waiter* / *Bill please* requests just need **Done**.
4. Billing the table is the same as always.

No internet: billing works as usual; QR orders wait in Loopdesk (staff can accept them on the Loopdesk *Live orders* screen). The POS only calls out to Loopdesk (HTTPS); nothing new is opened to the internet. Every accept / reject is in the audit log.

---

## 6. Backups

- Every day at the set time (default 11:30 pm) an **encrypted** backup is saved to the backup folder (set it to the USB drive).
- Last 60 backups are kept. Only old backup *copies* are removed — the live data is never trimmed.
- The **recovery key** (shown once at setup, on paper with the owner) is needed to restore on a new PC.
- **Restore** always takes a safety backup of the current data first.

If the PC dies: install Offline POS on a new PC → Admin → Backups → copy the backup file into the backup folder → Restore with the recovery key.

---

## 7. How it works inside (for the support team)

| Part | Tech | Notes |
|---|---|---|
| Billing service | Node.js + Express + SQLite (`apps/local-api`) | Port 4310. Listens only on `127.0.0.1` and the VPN address. Refuses any other network. |
| Counter app | Electron + React (`apps/desktop`) | Talks to the service through Electron (no browser exposure). Starts the service itself if the background service isn't running. |
| Owner app | Expo React Native (`apps/mobile`) | Calls the service directly over the VPN. Read-only. |
| Data | `C:\ProgramData\OfflinePOS\` | `pos.db` (database), `secrets\` (login + backup keys), `logs\api.log`, `backups\` (if no USB folder set). Folder readable by SYSTEM/Administrators only. |

**Security rules built in**
- Counter actions (billing, admin) only from the outlet PC itself.
- Phones must be paired with a one-time code **and** know the owner password. Sessions expire after 15 minutes and renew silently; removing a phone ends access immediately.
- 5 wrong logins → 5-minute lock + owner alert.
- Logs never contain bills, customer details, passwords or tokens.
- Money is stored in paise (no rounding errors). GST split CGST/SGST. Bill numbers per financial year: `2627/000001`; credit notes `CN2627/00001`.
