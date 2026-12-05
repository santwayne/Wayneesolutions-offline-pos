# Handover: Table QR ordering + Offline POS link (5 Dec 2026)

## Summary
Restaurant ki har table par ek QR lagta hai. Customer use scan karke phone par menu dekhta hai aur wahin se order karta hai. Payment counter par ya waiter ko hoti hai. Order do jagah pahunch sakta hai:

- **Loopdesk** → Dashboard → **Table orders** (cloud screen), aur
- agar outlet par hamara **Offline POS** linked hai, to seedha **POS counter** par. Wahan Accept karne par order table par lagta hai aur KOT print hota hai.

Ye Loopdesk ka ek **add-on** hai (Delivery jaisa). Super admin har client ke liye ise alag se chalu karta hai.

**Teen rules jo code mein pakke hain:**
1. Price hamesha server ke menu se lagta hai. Phone se aaya price kabhi use nahi hota. POS mein accept hone par price POS ke menu se lagta hai.
2. Online payment nahi hai. Bill counter par banta hai.
3. Har order ko staff ek baar khud accept karta hai, auto-accept nahi hai. Isse koi table ke QR ki photo le kar ghar se fake order nahi bhej sakta.

---

## 1. PRs

| # | Repo | Branch | Link | Kya hai |
|---|---|---|---|---|
| 1 | santwayne/loopdeskai-software | `feat/table-qr-ordering` | https://github.com/santwayne/loopdeskai-software/pull/22 | Customer page, staff dashboard, menu/tables/QR, POS link APIs. 32 files, +2386 lines, sirf naya code (purana kuch nahi hata) |
| 2 | santwayne/Wayneesolutions-offline-pos | `feat/loopdesk-table-qr` | https://github.com/santwayne/Wayneesolutions-offline-pos/pull/2 | POS ki taraf: Loopdesk se link, menu sync, QR inbox, Accept → order + KOT. 12 files, +888 lines |

**Merge ka order:** pehle PR 1 (Loopdesk), phir PR 2 (POS). Agar POS pehle aa gaya to bhi kuch nahi tootega. Link karte waqt bas "connect nahi hua" dikhega, jab tak Loopdesk deploy nahi hota.

**Tests:**
- Loopdesk: `npm test` → 210/210 pass (naye: `test/table-order.test.ts`, 6 tests)
- POS: `npm test -w apps/local-api` → 25/25 pass (naye: `apps/local-api/test/loopdesk.test.ts`, 4 tests, jo ek fake Loopdesk server ke against chalte hain)
- Dono ka `tsc` / build saaf hai.

---

## 2. Kaun kya karega

| Kaam | Kaun |
|---|---|
| Dono PR review + merge | Pankaj |
| Loopdesk server deploy (section 3) | Developer (server wala) |
| POS ka naya installer build + outlet PC par update | Developer (POS wala) |
| Admin → Clients mein **Table QR** tick | Super admin |
| Restaurant ka menu / tables / QR print / POS link | Restaurant owner (ya hamari support team) |
| Testing checklist (section 8) | Developer + support |

---

## 3. Deploy: Loopdesk (PR 1 merge hone ke baad)

Server par pehle **DB backup** lo. Phir:

```bash
cd ~/<loopdesk app folder>
git stash && git pull origin main && git stash pop   # server ka schema provider "postgresql" local change hai, isliye stash
npm ci
npx prisma db push          # sirf naye tables/columns add hote hain, koi data delete nahi hota
NODE_OPTIONS="--max-old-space-size=1536" npm run build
pm2 restart <loopdesk pm2 app> --update-env
```

- `.env` ko shell mein `source` **mat** karna (NODE_ENV=production se build toot jaata hai).
- **Naya env kuch nahi chahiye.** QR ka link usi domain ka banta hai jis par staff login karke QR sheet print karta hai (host header se).
- **Schema mein kya naya hai:**
  - Naye tables: `TableMenuCategory`, `TableMenuItem`, `DiningTable`, `TableOrder`
  - `Business` par: `tableOrderAddon` (default false), `tableOrderEnabled` (default true)
  - `Location` par: `posLinkKeyHash` (unique), `posLinkKeyPrefix`, `posLinkSeenAt`

**Check after deploy:**
- `curl -s https://<loopdesk-domain>/api/pos-link/orders` → `{"error":"POS link key rejected"}` (401). Iska matlab route live hai.
- `https://<loopdesk-domain>/t/xxxxxxxxxx` → "Table not found" page.

**Rollback:** pichla commit checkout → build → restart. Naye tables pade rahenge, purane code ko unse koi farak nahi padta.

## 4. Deploy: Offline POS (PR 2 merge hone ke baad)

- Naya installer build karo (`docs/BUILD.md` ke steps) aur outlet PC par update karo.
- Migration `apps/local-api/migrations/002_loopdesk_qr.sql` service start hote hi **apne aap** chalti hai (`schema_migrations` mein track hoti hai). Ye sirf `qr_inbox` table banati hai.
- Link na karo to POS bilkul pehle jaisa chalta hai. Sync tabhi start hota hai jab Loopdesk ka address aur key save ho.

---

## 5. Setup ek restaurant ke liye (step by step)

1. **Super admin:** Admin → Clients → restaurant ke saamne **Table QR** tick → Save. Owner ke menu mein **Table orders** aa jaata hai.
2. **Owner:** Dashboard → **Table orders**:
   - **Menu** tab: categories, phir dishes (naam, price, Veg / Non-veg / Egg, description). "Sold out" dabane par dish grey ho jaati hai.
   - **Tables & QR** tab: "1-12, Patio 1" likho → T1 se T12 aur Patio 1 ban jaate hain. **Print all QR codes** se printable sheet khulti hai (har table ka alag QR). **New QR** dabane se us table ka purana printed QR band ho jaata hai.
   - Multi-outlet ho to har outlet ka menu aur tables alag hain (outlet dropdown).
3. **Agar outlet par Offline POS hai** (isme menu alag se banane ki zaroorat nahi):
   - Loopdesk → Table orders → **POS link** (sirf owner ko dikhta hai) → outlet ke saamne **Make key**. Address aur key (`lpos_…`) **sirf ek baar** dikhte hain.
   - POS → Admin → **Loopdesk QR orders** → address + key paste → **Save & connect** → **● Connected** dikhna chahiye.
   - Ek minute ke andar POS apna menu aur tables Loopdesk par bhej deta hai. Uske baad Loopdesk ke haath se banaye dishes aur tables chhup jaate hain. Jis Loopdesk table ka naam POS ki table se milta hai, use POS apna leta hai aur uska printed QR chalta rehta hai.
   - Key chori ho jaye ya PC badle: POS link → **Revoke** → nayi key banao.

> Key / secrets kabhi chat, WhatsApp ya docs mein mat daalo. Key seedha Loopdesk screen se POS screen mein paste karo.

---

## 6. Ye kaise chalta hai (flow)

### 6a. Sirf Loopdesk (POS link nahi)

```
Customer scans QR  →  /t/<token>  (menu)
      │  cart → Place order
      ▼
POST /api/table/<token>/orders   → TableOrder status NEW
      │                             (phone par order id + viewKey save hota hai)
      ▼
Dashboard → Table orders (har 5 sec refresh, ghanti)
      │  Accept  → ACCEPTED     (customer ko "Confirmed" dikhta hai)
      │  Served  → SERVED
      │  Cancel  → CANCELLED + wajah (customer ko wajah dikhti hai)
      ▼
Customer ka phone har 8 sec status check karta hai: GET /api/table/<token>/orders?o=<id>.<key>
```

"Call waiter" / "Bill please" ek **request** (kind WAITER / BILL) banti hai: NEW → Done. 30 minute ke andar dobara dabane par nayi request nahi banti.

### 6b. Loopdesk + Offline POS

```
Customer order  →  Loopdesk TableOrder (NEW, posState = WAITING)
                                 ▲   │
        POS har 5 sec poll karta │   │ GET /api/pos-link/orders  (Bearer lpos_…)
                                 │   ▼
                     POS qr_inbox (pending) → counter par orange "QR orders" button + ghanti
                                 │
      Cashier: Accept & send KOT │ → POS order (dine-in, us table par; open order ho to usme judta hai)
                                 │   + KOT print + audit log
                                 ▼
        POST /api/pos-link/orders/<id> {action:"imported", posOrderId}
                                 → Loopdesk: ACCEPTED, posState IN_POS → customer ko "Confirmed"
```

- **Reject:** `{action:"rejected", reason}` → CANCELLED, aur customer ko wajah dikhti hai.
- **Waiter / bill request:** `{action:"seen"}` → DONE.
- **Menu:** POS `POST /api/pos-link/menu` bhejta hai, jab menu ka hash badle ya har 15 minute mein. POS ka `id` Loopdesk mein `posId` banta hai.
- **Jawab pahunchne ki guarantee:** POS ka har jawab (`acked = 0`) tab tak dobara bheja jaata hai jab tak Loopdesk OK na de. 404/409 aaye (order Loopdesk mein delete ya cancel ho gaya) to retry band ho jaata hai.
- **Loopdesk mein cancel hua aur POS ne abhi nahi liya:** wo `closed` list mein aata hai aur POS use inbox se hata deta hai.
- **Staff ne order Loopdesk screen se accept kar diya:** POS ise phir bhi uthata hai (status NEW ya ACCEPTED dono). Cashier Accept kare to ye bill mein judta hai.

### 6c. Internet band ho jaye
POS ki billing pehle jaisi chalti hai, sirf naye QR orders counter tak nahi pahunchte. Tab staff Loopdesk ki Live orders screen (phone ya laptop) se accept kare. Net wapas aate hi pending jawab apne aap chale jaate hain.

### Status ka table

| kind | Allowed moves (staff) |
|---|---|
| ORDER | NEW → ACCEPTED / CANCELLED, ACCEPTED → SERVED / CANCELLED |
| WAITER, BILL | NEW → DONE |

`posState`: `null` (POS link nahi, ya POS ka kaam khatam) · `WAITING` (POS ne abhi nahi liya) · `IN_POS` (POS mein aa gaya)

---

## 7. API reference

### Customer (bina login, rate limited)
| Method | Path | Note |
|---|---|---|
| GET | `/api/table/<token>` | Menu + table + restaurant ka naam |
| POST | `/api/table/<token>/orders` | `{ cart:[{itemId, qty, note?}], note?, name?, phone?, offersOptIn? }` → 201 `{order, key}`. Ek table se 10 min mein 12, ek IP se 10 min mein 30. Ek dish ki max qty 20, max 40 alag dishes |
| GET | `/api/table/<token>/orders?o=<id>.<key>,…` | Is phone ke orders ka status |
| POST | `/api/table/<token>/request` | `{ kind: "WAITER" \| "BILL" }` |

`offersOptIn` + phone ho to customer Regulars ke customers mein jaata hai (consent GRANTED, source QR, tag = table ka naam).

### Staff (login cookie, sirf jinke paas Table QR add-on hai)
| Method | Path | Note |
|---|---|---|
| GET | `/api/table-orders` | Live board |
| PATCH | `/api/table-orders/<id>` | `{ to, reason? }`, ye `canMove` se check hota hai |
| GET / POST | `/api/table-orders/menu` | Menu dekhna, category ya item banana |
| PATCH / DELETE | `/api/table-orders/menu/<category\|item>/<id>` | POS wali dish ka naam, price aur category nahi badalte |
| GET / POST | `/api/table-orders/tables` | Tables list, "1-12" se banana |
| PATCH / DELETE | `/api/table-orders/tables/<id>` | `{ name?, active?, newQr? }`. POS se aayi table ka naam aur on/off sirf POS se badalta hai (409). Jis table par orders hain wo delete nahi hoti, sirf band hoti hai |
| PATCH | `/api/table-orders/settings` | `{ enabled }` (Pause ordering) |
| POST | `/api/table-orders/pos-key` | Sirf owner: key banana ya revoke |

### Offline POS (`Authorization: Bearer lpos_<48 hex>`)
| Method | Path | Note |
|---|---|---|
| POST | `/api/pos-link/menu` | `{ categories, products, tables }`, poora menu, paise mein |
| GET | `/api/pos-link/orders` | `{ orders, closed, active, ordering }` |
| POST | `/api/pos-link/orders/<id>` | `{ action: imported \| rejected \| seen, posOrderId?, reason? }` |

Galat ya revoked key par 401 `POS link key rejected` aata hai. Loopdesk mein key ka sirf SHA-256 hash aur pehle kuch characters (prefix) save hote hain.

### POS ke local routes (127.0.0.1:4310, sirf counter PC)
`GET /pos/qr-inbox`, `POST /pos/qr-inbox/:id/accept` (KOT print lines lautata hai), `/reject`, `/seen`, `GET|PUT /admin/loopdesk`, `POST /admin/loopdesk/sync`, `POST /admin/loopdesk/unlink`.

POS sirf **bahar** HTTPS call karta hai. Internet par koi naya port nahi khulta, aur VPN-only guard waisa hi hai.

---

## 8. Code kahan hai

**Loopdesk (PR 1)**

| File | Kaam |
|---|---|
| `prisma/schema.prisma` | Naye models aur fields (section 3) |
| `lib/table-order/rules.ts` | Bina DB ke logic: `priceCart`, `parseTableNames`, `canMove`, token aur key banana, `diffByPosId` |
| `lib/table-order/service.ts` | DB ka kaam: `placeOrder`, `placeRequest`, `moveOrder`, `syncMenuFromPos`, `ordersForPos`, `ackFromPos`, `locationByPosKey` |
| `lib/table-order/http.ts` | Staff auth helper (`tableStaff`), body parse, errors |
| `app/t/[token]/page.tsx`, `components/table-menu.tsx` | Customer page |
| `app/dashboard/table-orders/page.tsx` (+ `qr/page.tsx`) | Dashboard tabs aur QR print sheet |
| `components/table-orders-board.tsx`, `table-menu-editor.tsx`, `table-tables-manager.tsx`, `table-pos-link.tsx` | Dashboard UI |
| `components/dashboard-nav.tsx`, `app/dashboard/layout.tsx` | "Table orders" nav, sirf add-on wale client ko |
| `app/api/admin/businesses/[id]/route.ts`, `components/admin/business-admin-table.tsx` | Admin ka "Table QR" checkbox |
| `test/table-order.test.ts` | Tests |
| `docs/TABLE-ORDERING.md` | Restaurant/support ke liye guide |

**Offline POS (PR 2)**

| File | Kaam |
|---|---|
| `apps/local-api/migrations/002_loopdesk_qr.sql` | `qr_inbox` table |
| `apps/local-api/src/services/loopdesk.ts` | Link save/unlink, sync loop (5 sec), menu snapshot, inbox accept/reject/seen, jawab retry |
| `apps/local-api/src/routes/index.ts` | `/pos/qr-inbox*`, `/admin/loopdesk*` |
| `apps/local-api/src/server.ts` | Start par `startLoopdeskSync` |
| `apps/desktop/src/components/QrInbox.tsx` | Top bar ka orange button + drawer |
| `apps/desktop/src/screens/Admin.tsx` | "Loopdesk QR orders" tab |
| `apps/local-api/test/loopdesk.test.ts` | Tests |
| `docs/HOW-IT-WORKS.md` §5a | Counter staff ke liye |

---

## 9. Testing checklist (deploy ke baad, ek test restaurant par)

- [ ] Admin → Clients → Table QR tick → owner ke menu mein "Table orders" dikhe; untick karo to gayab ho jaye aur `/t/<token>` par "Table not found" dikhe
- [ ] 2 categories, 4 dishes, tables "1-3" banao → QR sheet print karo → phone se T1 scan karo → menu khule
- [ ] Order do → dashboard par ghanti → Accept → phone par "Confirmed" → Served
- [ ] Ek order Cancel karo wajah ke saath → phone par wahi wajah dikhe
- [ ] Dish "Sold out" karo → phone par grey dikhe aur order na ho
- [ ] "Waiter bulao" 3 baar dabao → sirf ek request bane → Done
- [ ] Pause ordering → phone par menu dikhe, order button band ho
- [ ] T2 par **New QR** → purana T2 QR "Table not found" dikhaye
- [ ] **POS:** key banao → POS mein paste → ● Connected → ek minute mein POS ka menu Loopdesk mein aa jaye
- [ ] Phone se order → POS par orange button + ghanti → Accept & send KOT → KOT print, table par order lage → phone par "Confirmed"
- [ ] POS par Reject wajah ke saath → phone par wahi wajah
- [ ] "Bill please" → POS par Done → Loopdesk mein DONE
- [ ] POS PC ka net band karo → order do → Loopdesk screen par dikhe → net wapas → POS par aa jaye
- [ ] Revoke key → POS par error dikhe, orders band

---

## 10. Dhyan rakhne wali baatein / known limits

- POS link hote hi us outlet ke **Loopdesk wale haath se banaye dishes aur tables chhup jaate hain**, kyunki POS ka menu chalta hai. Ye jaan-bujh kar kiya hai, taaki menu do jagah maintain na karna pade.
- POS ki koi dish ya table band (inactive) karo to wo Loopdesk mein bhi band ho jaati hai. POS se delete karo to Loopdesk mein hide hoti hai, delete nahi hoti, taaki purane orders ka record na toote.
- Board aur customer ka status polling se update hota hai (5 sec aur 8 sec), websocket se nahi. Ek t3.micro par ye kaafi hai.
- Rate limit memory mein hai (`lib/rate-limit`), jaise baaki Loopdesk mein. Agar kabhi 2 server chalaye to ise Redis par le jaana padega.
- Customer ka order ID aur key sirf uske phone ke browser (localStorage) mein rehte hain. Phone badla to purana status nahi dikhega, par order staff ke paas safe rehta hai.

## 11. Abhi nahi bana (agle PR ke ideas)
- Customer ke phone se online payment (UPI / Razorpay)
- Dish ki photo
- Naye order par owner ko WhatsApp alert
- Petpooja ya doosre POS ke saath link
