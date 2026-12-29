# PBG Cards & Collectibles HTX: website, iPad app, order tracking and email

## What's in this repo

| Folder | What it is | Where it goes |
|---|---|---|
| repo root | Public website (`index.html`), customer status page (`status.html`), staff portal (`staff/`), shared `pbg-config.js` / `pbg-api.js` | GitHub Pages |
| `intake/` | The shop iPad app (installable, works offline). Uses the root `pbg-config.js` | Same site, at `/intake/` |
| `supabase/schema.sql` | Database, security rules, grading stages, email triggers | Run once in Supabase |
| `supabase/functions/pbg-notify/` | Email automation | Deployed to Supabase |

Everything runs in **demo mode** with sample orders until you fill in `pbg-config.js`. The Apps Script / Google Sheets backend from the first version is retired.

## How it works day to day

1. **Customer fills out the iPad**: info, grading company and level, cards with photos, cleaning / pre-grade evaluation / repair, payment, terms and signature.
2. **Customer hands the iPad to an employee.** The employee checks the cards against the list (count, photos, values, payment) and enters **their own 4-digit code** to accept the cards. Their name is saved on the order.
3. The customer gets a ticket number and a **QR code** to their private status page (also printed on the receipt and emailed).
4. Staff (and Restored Rarity) use the **staff portal** to move orders through each grading company's stages, enter evaluation results, grades and cert numbers. Several orders can move at once, such as a whole PSA batch.
5. **Emails go out automatically**: receipt at check-in, updates at key stages, "ready for pickup". PBG gets a copy of every new order. Restored Rarity gets a check-in notice when the order paid for prep or a full evaluation, and a handoff email when any order is marked With Restored Rarity.

## 1. Create the Supabase project

1. Sign in at supabase.com and create a project named "PBG" (the free plan is fine).
2. **SQL Editor > New query**: paste all of `supabase/schema.sql` and click **Run**.
3. **Authentication > Sign In / Providers > Email**: turn **off** "Allow new users to sign up", so nobody can create an account from outside.
4. **Deploy the PIN sign-in function** (needs the Supabase CLI once: `npm i -g supabase`, then `supabase login` and `supabase link --project-ref <your project ref>` from this repo's folder):

```bash
supabase functions deploy staff-auth --no-verify-jwt
```

   It needs no secrets. It checks PINs, locks out a device after 5 wrong PINs in 15 minutes (and pauses PIN sign-in for everyone after 30 wrong PINs in 15 minutes), and lets owners manage the team.
5. **Create the owner.** After section 2 (Fill in the config) is done, open `/staff/`. With no owner yet, it shows **Set up the owner**: enter your name and a 6-digit PIN. This screen disappears once an owner exists.
6. **Add everyone else** from the portal's **Team** page (owner only): name, role and a 6-digit PIN each. Add a person called **Shop iPad** with role Staff; its PIN connects the iPad (iPad > Staff > Settings > Connect this iPad). No Supabase dashboard work is needed for people after this.

PINs are stored bcrypt-hashed in `staff_pins`, a table no browser can read. Each PIN must be unique. Turning someone off (Team > untick "Can sign in") or removing them stops their PIN immediately. The portal signs out after 30 minutes without use (`staffIdleMinutes` in `pbg-config.js`). Accounts made the old way, with an email and password in Supabase, can still use **Sign in with email instead**.

Roles: `owner` can do everything, including editing stage lists. `staff` handles all orders. `partner` (Restored Rarity) sees every submission. On grading-prep, Evaluate & choose, and auction tickets the partner can set only "With Restored Rarity" and "Prep complete". On Restoration Only and Restoration & Then Grading tickets the partner can set Received at Restored Rarity, Restoration in progress, Restoration complete, and Back at PBG. PBG staff can also set Back at PBG. The partner can enter evaluation results and repair quotes on cards that paid for prep, an evaluation, or a repair. The order page hides customer phone, email, and the customer total. `web` only sees the **Website** section of the staff portal: no orders, customers or payouts. Owners see both.

## 2. Fill in the config

**Project Settings > API**: copy the Project URL and the `anon` public key into `pbg-config.js` at the repo root (the website, staff portal and iPad app all use this one file):

```js
window.PBG_CONFIG = {
  supabaseUrl: "https://xxxx.supabase.co",
  supabaseAnonKey: "eyJ...",
  statusUrl: "https://pbgcardshtx.com/status.html",
  staffUrl: "https://pbgcardshtx.com/staff/"
};
```

The anon key is meant to be public. The security rules in `schema.sql` decide what each account can see.

## 3. Host the site and the iPad app

- This repo is served by GitHub Pages (Settings > Pages > Deploy from a branch > `main` / root). The domain is `https://pbgcardshtx.com` (set by the `CNAME` file in this repo).
  - Website: `/`  ·  Customer status page: `/status.html`  ·  Staff portal: `/staff/` (not linked from the public site)  ·  iPad app: `/intake/`
- **Domain DNS** (at the registrar for pbgcardshtx.com): four `A` records for `@` pointing to 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153, and a `CNAME` for `www` pointing to `restoredraritytcg-hub.github.io`. Then in Settings > Pages confirm the custom domain shows `pbgcardshtx.com` and tick "Enforce HTTPS" once the certificate is ready.
- **iPad**: open `/intake/` in Safari, Share > Add to Home Screen. It must be served over https to install and work offline.
- When you change app files later, bump `VERSION` at the top of `intake/sw.js` so the iPad picks up the update.
- When you change `pbg-config.js`, `pbg-api.js`, `site-content.js` or the other app scripts, also change the `?v=` number on their `<script>` tags (in `index.html`, `status.html`, `staff/index.html`, `intake/index.html`) so browsers load the new copy right away instead of a cached one.

## 4. Turn on email (Resend + Supabase Edge Function)

1. Create a free account at resend.com. **Domains > Add domain**: add PBG's domain and put the DNS records it shows into the domain's DNS (Namecheap > Advanced DNS). Wait for "Verified".
2. **API Keys > Create**: copy the key.
3. Install the Supabase CLI, then from this package's folder:

```bash
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase secrets set \
  RESEND_API_KEY=re_xxx \
  PBG_NOTIFY_SECRET=$(openssl rand -hex 24) \
  FROM_EMAIL="PBG Cards & Collectibles <orders@pbgcardshtx.com>" \
  REPLY_TO=<shop gmail> \
  SHOP_EMAIL=<shop gmail> \
  PARTNER_EMAIL=restoredraritytcg@gmail.com \
  STATUS_URL=https://pbgcardshtx.com/status.html
supabase functions deploy pbg-notify --no-verify-jwt
```

Generate the secret first (`openssl rand -hex 24`), save it, and use that same value here and in the next step. Replace the `$(openssl ...)` part above with it.

4. In the SQL Editor, point the database at the function:

```sql
insert into public.app_settings values ('notify_url', 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/pbg-notify')
  on conflict (key) do update set value = excluded.value;
insert into public.app_settings values ('notify_secret', 'THE-SAME-SECRET')
  on conflict (key) do update set value = excluded.value;
```

5. Test it: submit an order on the iPad with your own email. Check **Table Editor > email_log** for `sent`, `failed` (with the error) or nothing (meaning the trigger didn't fire; recheck step 4).

**Which stages email the customer**: every stage whose `notify_customer` is true in the `grader_stages` table. Short in-between steps (PSA Order prep, QA 1/2, CGC Received/QC, Beckett Invoiced, SGC Received/QC) start switched off. Flip any row in the Table Editor. Staff can also turn the email on or off for a single update in the portal.

## 5. Set up the shop iPad

1. Open the iPad app URL in Safari, tap **Share > Add to Home Screen**, and open it from the new icon.
2. Tap the gear and enter the manager PIN (**1234** to start).
3. **Settings**:
   - Set the real prices: partner rates for cleaning and evaluation, and the grading levels with their max declared values. The "Prices not set" badge disappears after you save.
   - **Employees**: add each employee's name and a 4-digit code. Codes are stored scrambled on the iPad. Until at least one employee exists, the manager PIN accepts cards.
   - **Connect this iPad**: enter the Shop iPad PIN from the Team page once. It stays connected.
   - Review the terms and change the manager PIN.
4. Lock the iPad to the app with **Settings > Accessibility > Guided Access** (triple-click to start).

If the internet drops, orders are saved on the iPad and upload automatically when it's back. "Waiting to upload" shows in the header.

## 6. Pricing and the profit split

**Grading**: the customer pays the grading company's fee plus **$20 PBG handling** per card. Fees in the app were checked on Nov 9, 2026:

| Company | Open | Paused (greyed out on the iPad) |
|---|---|---|
| PSA | Value $39.99, Standard $59.99, Priority $79.99, Express $199, Super Express $349, Premier $599 | Value Bulk $24.99, Value Plus $49.99, Value Max $64.99 |
| CGC | Bulk $17 (25-card min), Economy $20, Standard $55, Express $100, WalkThrough $300 | None |
| Beckett | Express $79.95 | Base $14.95 / $17.95 with subgrades, Standard $34.95, Priority $124.95 |
| TAG | Value $29.95 (10-card min), Base $39.95 (5-card min), Standard $59.95, Priority $79.95, Express $149.95, Premier $299.95 | None |

Grading companies change prices and pause levels often. Check monthly and update under **Staff > Settings > Grading companies**: edit the company fee and tick or untick **Open**. Minimums (CGC Bulk, TAG Value/Base) apply to PBG's batch to the grader, not to each customer.

**Add-ons (Restored Rarity)**: Full evaluation with magnification **$17**, Prep **$7** per card.

**Where the rules live**: prices, add-ons, gem tiers, the split and the grading company list are stored in Supabase (`pricing` table). Every iPad loads them on start and keeps a copy for offline use. Saving under **Staff > Settings** on any iPad updates them for all iPads. The database calculates PBG's and Restored Rarity's shares itself when an order comes in, so the split can't drift; changes only affect new orders.

**Split** (shown under **Payouts** in the staff portal):

| | PBG | Restored Rarity |
|---|---|---|
| Each graded card ($20 handling) | $12 | $8 |
| Full evaluation ($17) | $2 | $15 |
| Prep ($7) | $2 | $5 |
| Gem fee, charged when the graded card comes back: $20 per full $2,000 of graded value, cap $50,000 (max $500). Not charged at drop-off. Magnetic case is separate. | 70% | 30% |

Grading company fees are tracked separately as "owed to grading companies". Sales tax isn't part of the split. Owners and the Restored Rarity partner account can see Payouts; shop staff accounts can't.

## 7. Prep, pre-grade evaluation and repairs go to Restored Rarity as one order

PBG is an authorized drop-off location for Restored Rarity. When a card is marked **Prep**, **Full evaluation** (pre-grade), or **Repair by Restored Rarity** (Base repair, Major repair or "Not sure"), the employee accepts the cards and the iPad opens **one Restored Rarity order** for those cards. Repair cards also require the customer to agree to Restored Rarity's Terms & Conditions. The order is sent the same way Restored Rarity's own intake form does:

1. Restored Rarity portal (`intake_submit`), with the customer's name, email and phone, the card photos, and each card's service
2. Restored Rarity's Apps Script, so the order lands in the Restored Rarity sheet

The order is marked **From PBG**. The Restored Rarity order number (like `RR-1042`) is saved on the PBG order as `rr_code`, and the PBG ticket is stored on the Restored Rarity order (its service line, private notes, and the sheet address). The staff portal shows both numbers together: Restored Rarity order RR-1042 is tied to that PBG ticket. One PBG ticket makes one Restored Rarity order, so a retry does not create a second one. If the internet is down, the iPad retries automatically.

Prep, pre-grade evaluation, and the repair estimate are paid at PBG. The Restored Rarity order is the work ticket, not a second bill. The repair estimate uses Restored Rarity's prices with PBG's 10% off, and is adjusted later if Restored Rarity's final price differs. A raw card over $5,000 has no estimate until staff enter the custom quote. Nothing is sent while PBG is in demo mode.

Settings are in `restoredRarity` inside `pbg-config.js` (the same public values the Restored Rarity site uses). Nothing is sent while PBG is in demo mode. Optional: set `referralCode` to a Restored Rarity referral code to tag PBG drop-offs.

## 8. Card-name suggestions

When "Pokémon" is picked on a card, typing a name or number (like "charizard 4/102") suggests matching cards. Picking one fills in the year, set and card number. The list is the same one used by restoredraritytcg.com, RipperDoc and PH Restoration Lab: about 21,000 English cards from TCGdex.

- The iPad loads it live from `https://restoredraritytcg.com/portal/cards.json`, which updates itself on the 1st and 15th. If that's unreachable, it uses the GitHub copy, then the `cards.json` bundled with the app (for offline use).
- Don't move, rename or change the format of `portal/cards.json` in the Restored Rarity repo without updating this app (`intake/cardsearch.js`).
- Sports and other TCG cards are typed in by hand. The list has Pokémon cards only.

## 11. Auction consignment (Alt, Fanatics Collect, Goldin)

Customers can send cards to auction two ways from the iPad: **Send straight to auction** after picking a grading level, or **Auction only** for slabs they already own. They pick Alt, Fanatics Collect, Goldin or "PBG picks", and how they want to be paid (wire transfer or PayPal; for a wire only the account holder's name is taken at the counter, and bank details are collected and confirmed by phone when the card sells, never stored in the system). They get 100% of the hammer price; the auction house's buyer's premium is paid by the buyer, and any seller bonus the house pays goes to PBG (terms section 11).

Auction tickets end with their own stages instead of "Ready for pickup": Sent to the house, Received, Auction live, Sold, Paid out. The staff portal's **Auctions** page (owner and staff) tracks every consignment: filters by status, house and type, totals owed to customers, a **Mark paid out** button and a CSV export. Enter each card's hammer price (and lot link) on the order when the auction closes. The auction houses offered are listed in `pbg-config.js` (`auctionHouses`).

## 10. Editing the website (staff portal > Website)

Owners and `web` accounts get a **Website** button in the staff portal (`/staff/#site`). Each tab saves straight to the live site, no code or GitHub needed:

| Tab | Changes |
|---|---|
| Business info | Phone, address, Instagram handle, hours for each day, an hours note (holidays). Drives the call buttons, "Open now", the hours strip, the Visit section, map and footer |
| Announcement bar | A strip across the top of the site, with optional link, color and an auto-hide date |
| Homepage top | Headline, intro, the "Just in" badge and the three fanned photos |
| Promotions | Any number of deals with start/end dates, a flyer photo and a Show switch. Expired ones hide themselves |
| Events | Tournaments, release nights, meetups. Upcoming ones show in an "Events at the shop" section; past ones drop off |
| In the shop | The "What's in the cases" intro, two photos with captions and the four categories |
| Instagram grid | Six photos, each linking to its Instagram post |

Photos are resized in the browser and stored in the `site-media` bucket. Grading prices on the site (handling fee, evaluation, prep, gem tiers, mag case) always match the pricing set on the iPad (Staff > Settings), so they're not edited here. The text in `index.html` stays as the fallback: add `?nocms` to the site address to see it.

## 9. Changing grading stages

Stages live in the `grader_stages` table. Each company has its own list:

- **PSA**: Arrived, Order prep, Research & ID, Grading, Assembly, QA check 1, QA check 2, Shipped
- **CGC**: Arrived, Received, Scheduled for grading, Grading/encapsulation/imaging, Quality control, Shipped
- **Beckett**: Arrived, Invoiced, Verification, Grading, Shipped
- **TAG**: Arrived, Received, Grading, Encapsulation & imaging, Quality check, Shipped
- **SGC** stages are also included in case PBG adds SGC later

Every order also gets PBG's own steps. Grading-prep, Evaluate & choose, and auction tickets use Checked in, With Restored Rarity, Prep complete, On the way to the grader (when a grading company is selected), Ready for pickup, and Picked up. Restoration Only and Restoration & Then Grading tickets use Checked in, Received at Restored Rarity, Restoration in progress, Restoration complete (cards still with Restored Rarity), Back at PBG, then Ready for pickup and Picked up, or the existing grading stages after Back at PBG. Restored Rarity is on every submission, including a standalone auction with no grader and no paid prep. On a project that already ran `schema.sql`, run `supabase/update-2026-11-30-partner-path.sql` once so the partner login can open every order and set `at_partner` and `prep_done`. That file does not change the stage wording. After `supabase/update-2026-12-19-intake-paths.sql`, run `supabase/update-2026-12-29-restoration-stages.sql` so restoration tickets use the four Restored Rarity steps. That file is safe to run again and maps old restoration `at_partner` / `prep_done` rows to the closest new steps. To add a company, such as SGC on the iPad, add it under Staff > Settings; its stages are already in the table. Any company without its own rows uses a short generic list. Labels and the customer-facing description can be edited at any time.

## 12. Submission terms (one copy, saved on every order)
- The terms live in **terms.js** at the top of the repo. The iPad, the public page **pbgcardshtx.com/terms.html** and every receipt read from that one file, so they always match.
- To change them: edit the text, set `version` to today's date, bump the `?v=` on the script tags, and push.
- Each order saves the terms version, the **full text the customer signed**, the time they signed, and their ownership/condition acknowledgement. Staff portal > order > **View the exact terms they signed** opens a printable copy with the signature.
- Database: run `supabase/update-2026-11-13-terms.sql` once in the SQL Editor. Until it's run, orders still save, just without the terms copy.
- Have a Texas attorney review the terms before relying on sections 4, 9, 12 and 13.

## 13. Deleting an order
- Owners only: staff portal > open the order > **Delete order** (bottom of the right column). Type the ticket number to confirm, then give a reason.
- Removes the order, cards, photos, signature, history and email log. A short record (ticket, customer, who, when, why, and a copy of the order without photos) is kept in the `deleted_orders` table.
- It doesn't delete a linked Restored Rarity repair submission; delete that in the Restored Rarity portal.
- Database: run `supabase/update-2026-11-16-delete-order.sql` once.

## 14. Restored Rarity repairs and payouts
- **Repair estimates on the iPad**: Restored Rarity's repair price + the card-value surcharge (none up to $250, 10% of value to $1,500, 12% through $5,000, custom quote above $5,000), then 10% off the total for PBG customers. Base repair prices still load live from restoredraritytcg.com each time the app opens. If that site's surcharge table still ends at $3,000, the iPad extends the last band through $5,000. The estimate is stored on the card (`cards.repair_estimate`) and in the note, and it is part of the customer's ticket total. PBG collects it at payment. Adjust later if Restored Rarity's final price differs. Sales tax is not applied to the repair amount.
- **Amount owed:** a `repair_quote` already typed on the card (shown as "Quoted earlier", and not editable), otherwise the estimate. Staff cannot type a new quote. The only exception is **RR custom quote (cards over $5,000)** when the card has no estimate. That quote column stays in the database.
- **Gem fee:** not charged at drop-off and not based on the raw declared value. When the card comes back, staff enter the graded value. The fee is $20 per full $2,000, rounded down, capped at $50,000 ($500), from `gem-fee.js`. Saving it adds the fee to the order total and applies the 70/30 split to that fee. Run `supabase/update-2026-11-30-gem-fee.sql` once so `cards.graded_value` exists. The magnetic slab case stays a separate $15 add-on.
- **Repairs owed** are their own total, owed to Scott from check-in, not only after `repair_paid` is recorded. `repair_paid` is what was collected. Repairs are not inside Restored Rarity's service share (`rr_share`). **Owed to Restored Rarity** on an order and on the payout screens is the service share plus the repair amounts.
- **Repair payouts** (staff portal > Payouts, at the top): amount PBG has paid Scott, the date, and an optional note. Still owed = repairs owed minus payouts recorded. The balance is visible to the owner and Restored Rarity. Recording, changing, or deleting a payout needs Scott's code. The database checks that code; hiding the form is not the lock. Shop staff cannot change the log without it. How Scott sets the code is in [HANDOFF.md](HANDOFF.md).
- **Paid to Restored Rarity** (the section under Repair payouts): the service share, earned vs paid by year and month, plus repair amounts still unpaid. The payment log itself is the service share. Owners and Restored Rarity can log those service payments; only an owner can delete one.
- Database, in order: `supabase/update-2026-11-16-rr-payments.sql`, `supabase/update-2026-11-16-repair-paid.sql`, `supabase/update-2026-11-19-repair-payouts.sql`, then `supabase/update-2026-11-25-repair-estimates.sql`. Each one is safe to run again. After the payout file, set Scott's code (HANDOFF.md). Until that code is set, the balance shows and payout entry is refused.
- **Four intake paths:** repairs only, a grading company, Evaluate & choose ($37/card), and auction only. Evaluate & choose starts with no grader; staff assign the company later. The $37 split is $12 PBG / $25 Restored Rarity. Run `supabase/update-2026-12-19-intake-paths.sql` after the 2026-11-30 files, then redeploy `pbg-notify`.
- **Restoration stages:** Restoration Only and Restoration & Then Grading use Received at Restored Rarity, Restoration in progress, Restoration complete, and Back at PBG. Run `supabase/update-2026-12-29-restoration-stages.sql` after the 2026-12-19 file, then redeploy `pbg-notify`. Do not run that SQL or redeploy until you mean to use the new steps on the live shop.
