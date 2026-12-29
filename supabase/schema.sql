-- =====================================================================
-- PBG Cards & Collectibles HTX: grading orders backend (Supabase)
-- Run this whole file once in Supabase > SQL Editor > New query.
-- Safe to re-run: it uses IF NOT EXISTS / OR REPLACE / ON CONFLICT.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Staff: who can sign in to the iPad app and the staff portal.
-- Create the user in Authentication > Users, then add a row here.
--   role 'owner'   full access, can manage stages
--   role 'staff'   full access to orders
--   role 'partner' Restored Rarity: sees every submission and can set at_partner / prep_done,
--                  or the restoration stages rr_received / rr_in_progress / rr_complete / back_at_pbg
--   role 'web'     website editor only: Website section of the staff portal, no orders
-- ---------------------------------------------------------------------
create table if not exists public.staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null,
  role       text not null default 'staff',
  created_at timestamptz not null default now()
);

alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('owner','staff','partner','web'));

create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.staff where user_id = auth.uid()
$$;
create or replace function public.is_shop() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role() in ('owner','staff'), false)
$$;
create or replace function public.is_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role() = 'partner', false)
$$;

-- ---------------------------------------------------------------------
-- Grading stages. Each grading company has its own list.
-- Special groups wrap every order:
--   *pre      before anything (checked in at PBG)
--   *partner  grading-prep, evaluate, and auction tickets, between check-in and whatever comes next
--   *restore  Restoration Only and Restoration & Then Grading tickets
--   *ship     the trip to the grading company ({grader} is filled in)
--   *generic  used for any grading company with no list of its own
--   *post     after the cards come back
-- ---------------------------------------------------------------------
create table if not exists public.grader_stages (
  id            bigserial primary key,
  grader        text not null,
  position      int  not null,
  code          text not null unique,
  label         text not null,
  customer_text text not null default '',
  notify_customer boolean not null default true,   -- email the customer when an order reaches this stage
  unique (grader, position)
);
alter table public.grader_stages add column if not exists notify_customer boolean not null default true;

insert into public.grader_stages (grader, position, code, label, customer_text) values
  ('*pre',     1, 'checked_in',        'Checked in at PBG',             'Your cards are at the shop and logged on your ticket.'),
  ('*partner', 1, 'at_partner',        'With Restored Rarity for prep', 'Your cards are with our partner, Restored Rarity TCG, for cleaning or a pre-grade evaluation.'),
  ('*partner', 2, 'prep_done',         'Prep complete',                 'Prep is finished and your cards are back at PBG.'),
  ('*restore', 1, 'rr_received',       'Received at Restored Rarity',   'Restored Rarity has received your cards.'),
  ('*restore', 2, 'rr_in_progress',    'Restoration in progress',       'Restored Rarity is restoring your cards.'),
  ('*restore', 3, 'rr_complete',       'Restoration complete',          'Restoration is finished. Your cards are still with Restored Rarity.'),
  ('*restore', 4, 'back_at_pbg',       'Back at PBG',                   'Your cards are back at PBG.'),
  ('*ship',    1, 'shipped_to_grader', 'On the way to {grader}',        'Your cards are packed and shipped to {grader} with our next submission.'),

  ('PSA', 1, 'psa_arrived',     'Arrived at PSA',  'PSA has the package. It is waiting to be opened and logged.'),
  ('PSA', 2, 'psa_order_prep',  'Order prep',      'PSA opened the submission and logged it. Their turnaround clock starts here.'),
  ('PSA', 3, 'psa_research_id', 'Research & ID',   'PSA is identifying each card so the label is correct.'),
  ('PSA', 4, 'psa_grading',     'Grading',         'Your cards are being graded.'),
  ('PSA', 5, 'psa_assembly',    'Assembly',        'Graded cards are being sealed in slabs with their labels.'),
  ('PSA', 6, 'psa_qa1',         'QA check 1',      'First quality check on the slabs and labels.'),
  ('PSA', 7, 'psa_qa2',         'QA check 2',      'Final quality check before PSA ships the order.'),
  ('PSA', 8, 'psa_shipped',     'Shipped from PSA','PSA shipped your cards back to PBG.'),

  ('CGC', 1, 'cgc_arrived',     'Arrived at CGC',                    'CGC has the package. It is waiting to be opened and logged.'),
  ('CGC', 2, 'cgc_received',    'Received',                          'CGC opened the submission and entered it into their system.'),
  ('CGC', 3, 'cgc_scheduled',   'Scheduled for grading',             'Your cards are in line for graders.'),
  ('CGC', 4, 'cgc_grading',     'Grading, encapsulation & imaging',  'Your cards are being graded, slabbed and photographed.'),
  ('CGC', 5, 'cgc_qc',          'Quality control',                   'Final quality check before CGC ships the order.'),
  ('CGC', 6, 'cgc_shipped',     'Shipped from CGC',                  'CGC shipped your cards back to PBG.'),

  ('BGS', 1, 'bgs_arrived',      'Arrived at Beckett', 'Beckett has the package. It is waiting to be opened and logged.'),
  ('BGS', 2, 'bgs_invoiced',     'Invoiced',           'Beckett logged and invoiced the submission.'),
  ('BGS', 3, 'bgs_verification', 'Verification',       'Beckett is verifying each card against the submission.'),
  ('BGS', 4, 'bgs_grading',      'Grading',            'Your cards are being graded and slabbed.'),
  ('BGS', 5, 'bgs_shipped',      'Shipped from Beckett','Beckett shipped your cards back to PBG.'),

  ('SGC', 1, 'sgc_arrived',  'Arrived at SGC',  'SGC has the package. It is waiting to be opened and logged.'),
  ('SGC', 2, 'sgc_received', 'Received',        'SGC opened the submission and entered it into their system.'),
  ('SGC', 3, 'sgc_grading',  'Grading',         'Your cards are being graded and slabbed.'),
  ('SGC', 4, 'sgc_qc',       'Quality control', 'Final quality check before SGC ships the order.'),
  ('SGC', 5, 'sgc_shipped',  'Shipped from SGC','SGC shipped your cards back to PBG.'),

  ('TAG', 1, 'tag_arrived',  'Arrived at TAG',          'TAG has the package. It is waiting to be opened and logged.'),
  ('TAG', 2, 'tag_received', 'Received',                'TAG opened the submission and entered each card.'),
  ('TAG', 3, 'tag_grading',  'Grading',                 'Your cards are being imaged and graded.'),
  ('TAG', 4, 'tag_slabbing', 'Encapsulation & imaging', 'Graded cards are being sealed in slabs and photographed.'),
  ('TAG', 5, 'tag_qa',       'Quality check',           'Final quality check before TAG ships the order.'),
  ('TAG', 6, 'tag_shipped',  'Shipped from TAG',        'TAG shipped your cards back to PBG.'),

  ('*generic', 1, 'gen_arrived', 'Arrived at {grader}', '{grader} has your cards.'),
  ('*generic', 2, 'gen_grading', 'Grading',             'Your cards are being graded.'),
  ('*generic', 3, 'gen_shipped', 'Shipped from {grader}', '{grader} shipped your cards back to PBG.'),

  ('*post', 1, 'ready',     'Ready for pickup', 'Your cards are back at PBG. Bring your ticket number and a photo ID.'),
  ('*post', 2, 'picked_up', 'Picked up',        'You picked up your cards. Thanks for submitting with PBG.'),

  -- Auction orders end here instead of *post ({house} = the auction house on the order)
  ('*auction', 1, 'auction_sent',     'Sent to {house}',     'Your cards are on the way to {house} for auction.'),
  ('*auction', 2, 'auction_received', 'Received by {house}', '{house} has your cards and is placing them in an upcoming auction.'),
  ('*auction', 3, 'auction_live',     'Auction live',        'Your cards are up for bidding. We''ll send the results when the auction closes.'),
  ('*auction', 4, 'auction_sold',     'Sold',                'Your auction closed. We''ll pay you 100% of the hammer price as soon as {house} pays us.'),
  ('*auction', 5, 'auction_paid',     'Paid out',            'We''ve paid you 100% of the hammer price. Thanks for consigning with PBG.')
on conflict (code) do nothing;

-- Quieter defaults: skip emails for short in-between steps. Change any row to true/false later.
update public.grader_stages set notify_customer = false
 where code in ('psa_order_prep','psa_qa1','psa_qa2','cgc_received','cgc_qc','bgs_invoiced','sgc_received','sgc_qc','tag_received','tag_qa','auction_received','rr_received','rr_in_progress');

-- ---------------------------------------------------------------------
-- Orders, cards, stage history
-- ---------------------------------------------------------------------
create table if not exists public.orders (
  id               uuid primary key default gen_random_uuid(),
  ticket           text not null unique,
  public_token     uuid not null unique default gen_random_uuid(),  -- the customer's private link
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  customer_first   text not null,
  customer_last    text not null,
  phone            text not null,
  email            text,
  contact_pref     text,
  customer_notes   text,
  grader           text not null,           -- 'PSA', 'CGC', 'BGS', 'SGC', ... or 'None'
  tier             text,
  grade_each       numeric(10,2) default 0,     -- customer price per graded card (company fee + PBG handling)
  grader_fee_each  numeric(10,2) default 0,     -- what the grading company charges per card
  graded_count     int default 0,
  eval_count       int default 0,               -- full evaluations sold
  prep_count       int default 0,               -- preps sold
  gem_count        int default 0,               -- cards with a gem fee (from graded value, after return)
  gem_fees         numeric(10,2) default 0,     -- $20 per full $2,000 of graded value, cap $50,000 ($500)
  grader_fees      numeric(10,2) default 0,     -- owed to the grading company
  pbg_share        numeric(10,2) default 0,     -- PBG's cut (split rules at the time of the order)
  rr_share         numeric(10,2) default 0,     -- Restored Rarity's cut
  has_prep         boolean not null default false, -- paid prep or full evaluation. Does not control the stage path.
  if_low_grade     text,
  subtotal         numeric(10,2) default 0,
  tax              numeric(10,2) default 0,
  total            numeric(10,2) default 0,
  payment_when     text,
  payment_method   text,
  signed_name      text,
  signature_path   text,
  received_by      text,             -- employee who checked the cards and entered their code
  current_stage    text not null default 'checked_in',
  grader_order_no  text,                    -- e.g. the PSA submission number
  outbound_tracking text,
  return_tracking  text,
  internal_notes   text,
  rr_code          text              -- Restored Rarity submission code for repair cards (e.g. RR-1042)
);
comment on column public.orders.has_prep is
  'True when the order sold prep or a full evaluation (a card with clean or eval). It does not decide the stage path: grading-prep, evaluate, and auction tickets go through at_partner and prep_done. Restoration Only and Restoration & Then Grading tickets go through rr_received, rr_in_progress, rr_complete, and back_at_pbg. A repair-only order stays false. The Prep badge, prep counts, pricing, and the paid-prep email use this flag.';
alter table public.orders add column if not exists rr_code text;
alter table public.orders add column if not exists mag_count int default 0;              -- matching magnetic slab cases sold ($15, handed over at pickup)
alter table public.orders add column if not exists mag_fees  numeric(10,2) default 0;
-- Pickup / unclaimed-card policy (terms section 10)
alter table public.orders add column if not exists mailing_address     text;
alter table public.orders add column if not exists pickup_policy_ack   boolean not null default false;
-- Signed terms: which version the customer signed, the full text, and their ownership/condition acknowledgement.
alter table public.orders add column if not exists terms_version text;
alter table public.orders add column if not exists terms_text    text;
alter table public.orders add column if not exists signed_at     timestamptz;
alter table public.orders add column if not exists ownership_ack boolean not null default false;
alter table public.orders add column if not exists final_notice_at     timestamptz;  -- date the certified-mail final notice was sent
alter table public.orders add column if not exists final_notice_tracking text;       -- USPS certified mail number
alter table public.orders add column if not exists pickup_deadline     date;         -- deadline stated in the final notice
alter table public.orders add column if not exists abandoned_at        timestamptz;  -- recorded only after the deadline passes
alter table public.orders add column if not exists ready_at            timestamptz;  -- first "Ready for pickup" notice; starts the 30-day free period
-- Repair dollars already inside subtotal/total. Null on orders saved before that fold-in.
alter table public.orders add column if not exists repair_included numeric(10,2);
alter table public.orders add column if not exists intake_path text;
alter table public.orders add column if not exists market_eval_count int default 0;
alter table public.orders add column if not exists market_eval_fees numeric(10,2) default 0;
alter table public.orders add column if not exists dropoff_collected numeric(10,2);
create index if not exists orders_stage_idx on public.orders (current_stage);
create index if not exists orders_created_idx on public.orders (created_at desc);

create table if not exists public.cards (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders(id) on delete cascade,
  position        int  not null,
  category        text,
  name            text not null,
  year            text,
  set_name        text,
  card_number     text,
  variant         text,
  declared_value  numeric(10,2) default 0,
  clean           boolean not null default false,
  eval            boolean not null default false,
  repair          boolean not null default false,
  gem             boolean not null default false,  -- true when gem_fee > 0 (set after grading, not at drop-off)
  gem_fee         numeric(10,2) default 0,         -- $20 per full $2,000 of graded_value, cap $50,000
  graded_value    numeric(10,2),                   -- value after grading; staff enter this when the card comes back
  repair_note     text,
  front_path      text,
  back_path       text,
  eval_result     text,      -- pre-grade evaluation result from Restored Rarity
  repair_quote    numeric(10,2), -- already-typed quote, or an over-$5,000 custom quote. Wins over the estimate when set.
  repair_estimate numeric(10,2), -- check-in estimate: Restored Rarity price + value surcharge, then 10% off
  grade           text,      -- final grade, e.g. 'PSA 10'
  cert_number     text,
  card_status     text,      -- e.g. 'Pulled, not worth grading'
  unique (order_id, position)
);
alter table public.cards add column if not exists repair_estimate numeric(10,2);
alter table public.cards add column if not exists graded_value numeric(10,2);
alter table public.cards add column if not exists market_eval boolean not null default false;
alter table public.cards add column if not exists crack_out boolean not null default false;

create table if not exists public.stage_events (
  id                 bigserial primary key,
  order_id           uuid not null references public.orders(id) on delete cascade,
  stage              text not null,
  note               text,
  visible_to_customer boolean not null default true,
  email_customer     boolean not null default false,
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  created_by_name    text
);
alter table public.stage_events add column if not exists email_customer boolean not null default false;
create index if not exists stage_events_order_idx on public.stage_events (order_id, created_at);

-- First history entry when an order is created
create or replace function public.orders_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.stage_events (order_id, stage, note, email_customer, created_by_name)
  values (new.id, new.current_stage, 'Cards accepted at PBG by ' || coalesce(new.received_by, 'staff'), true,
          (select name from public.staff where user_id = auth.uid()));
  return new;
end $$;
drop trigger if exists orders_after_insert on public.orders;
create trigger orders_after_insert after insert on public.orders
  for each row execute function public.orders_after_insert();

-- =====================================================================
-- Auction consignment (Alt, Fanatics Collect, Goldin).
-- Straight to auction after grading, or slabs brought in for auction only.
-- The customer gets 100% of the hammer price; PBG keeps any seller bonus
-- or buyer's-premium share the auction house pays.
-- =====================================================================
alter table public.orders add column if not exists auction_house   text;          -- 'Alt', 'Fanatics Collect', 'Goldin' or 'Best fit'
alter table public.orders add column if not exists auction_mode    text;          -- 'after_grading' or 'standalone'
alter table public.orders add column if not exists payout_method   text;          -- 'Wire transfer' or 'PayPal'
alter table public.orders add column if not exists payout_details  text;          -- PayPal email, or the name on the bank account for a wire (bank details are never stored here)
alter table public.orders add column if not exists auction_paid_at timestamptz;   -- when PBG paid the customer
alter table public.cards  add column if not exists hammer_price    numeric(12,2); -- final winning bid, before buyer's premium
alter table public.cards  add column if not exists auction_lot_url text;          -- link to the lot on the auction site
create index if not exists orders_auction_idx on public.orders (auction_house) where auction_house is not null;

-- Restoration Only or Restoration & Then Grading. Grading-prep tickets stay false.
create or replace function public.is_restoration_ticket(o public.orders)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if o.intake_path in ('repair', 'repair_grade') then return true; end if;
  if o.intake_path is not null then return false; end if;
  if coalesce(o.auction_mode, '') = 'standalone' then return false; end if;
  if o.grader is not null and o.grader != 'None' then return false; end if;
  if not exists (select 1 from public.cards c where c.order_id = o.id) then return false; end if;
  return not exists (
    select 1 from public.cards c
     where c.order_id = o.id
       and (not c.repair or c.clean or c.eval or coalesce(c.market_eval, false))
  );
end $$;

-- Move an order to a stage and log it (used by the staff portal)
drop function if exists public.set_order_stage(uuid, text, text, boolean);
create or replace function public.set_order_stage(p_order uuid, p_stage text, p_note text default null, p_visible boolean default true, p_email boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.staff_role();
  v_order public.orders;
  v_restore boolean;
begin
  if v_role is null then raise exception 'Not signed in as PBG staff'; end if;
  select * into v_order from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  v_restore := public.is_restoration_ticket(v_order);
  if v_restore and p_stage = 'at_partner' then p_stage := 'rr_received'; end if;
  if v_restore and p_stage = 'prep_done' then p_stage := 'back_at_pbg'; end if;
  if v_role = 'partner' then
    if v_restore then
      if p_stage not in ('rr_received','rr_in_progress','rr_complete','back_at_pbg') then
        raise exception 'Partners can only set restoration stages';
      end if;
    elsif p_stage not in ('at_partner','prep_done') then
      raise exception 'Partners can only set prep stages';
    end if;
  end if;
  if not exists (select 1 from public.grader_stages where code = p_stage) then raise exception 'Unknown stage %', p_stage; end if;
  update public.orders set current_stage = p_stage, updated_at = now(),
         ready_at = case when p_stage = 'ready' then coalesce(ready_at, now()) else ready_at end,
         auction_paid_at = case when p_stage = 'auction_paid' then coalesce(auction_paid_at, now()) else auction_paid_at end
   where id = p_order;
  insert into public.stage_events (order_id, stage, note, visible_to_customer, email_customer, created_by_name)
  values (p_order, p_stage, nullif(trim(p_note), ''), p_visible,
          p_visible and coalesce(p_email, (select notify_customer from public.grader_stages where code = p_stage), false),
          (select name from public.staff where user_id = auth.uid()));
end $$;

-- What a customer sees on their private link. No phone, email, notes or totals beyond their own ticket.
create or replace function public.get_order_status(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ticket', o.ticket, 'first_name', o.customer_first, 'created_at', o.created_at,
    'grader', o.grader, 'tier', o.tier, 'has_prep', o.has_prep, 'current_stage', o.current_stage,
    'total', o.total, 'payment_when', o.payment_when, 'return_tracking', o.return_tracking,
    'auction_house', o.auction_house, 'auction_mode', o.auction_mode, 'terms_version', o.terms_version,
    'repair_included', o.repair_included,
    'intake_path', o.intake_path, 'market_eval_count', o.market_eval_count, 'dropoff_collected', o.dropoff_collected,
    'cards', coalesce((select json_agg(json_build_object(
        'position', c.position, 'name', c.name, 'year', c.year, 'set_name', c.set_name, 'card_number', c.card_number,
        'variant', c.variant, 'category', c.category, 'clean', c.clean, 'eval', c.eval, 'repair', c.repair, 'gem', c.gem, 'gem_fee', c.gem_fee,
        'market_eval', c.market_eval, 'crack_out', c.crack_out,
        'graded_value', c.graded_value,
        'front_path', c.front_path, 'eval_result', c.eval_result, 'repair_quote', c.repair_quote,
        'repair_estimate', c.repair_estimate, 'repair_note', c.repair_note,
        'grade', c.grade, 'cert_number', c.cert_number, 'card_status', c.card_status,
        'hammer_price', c.hammer_price, 'auction_lot_url', c.auction_lot_url) order by c.position)
      from public.cards c where c.order_id = o.id), '[]'::json),
    'events', coalesce((select json_agg(json_build_object('stage', e.stage, 'note', e.note, 'at', e.created_at) order by e.created_at)
      from public.stage_events e where e.order_id = o.id and e.visible_to_customer), '[]'::json)
  )
  from public.orders o where o.public_token = p_token
$$;

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
alter table public.staff         enable row level security;
alter table public.grader_stages enable row level security;
alter table public.orders        enable row level security;
alter table public.cards         enable row level security;
alter table public.stage_events  enable row level security;

drop policy if exists staff_self on public.staff;
create policy staff_self on public.staff for select to authenticated using (user_id = auth.uid() or public.is_shop());

drop policy if exists stages_read on public.grader_stages;
create policy stages_read on public.grader_stages for select to anon, authenticated using (true);
drop policy if exists stages_write on public.grader_stages;
create policy stages_write on public.grader_stages for all to authenticated
  using (public.staff_role() = 'owner') with check (public.staff_role() = 'owner');

drop policy if exists orders_shop on public.orders;
create policy orders_shop on public.orders for all to authenticated using (public.is_shop()) with check (public.is_shop());
drop policy if exists orders_partner_read on public.orders;
create policy orders_partner_read on public.orders for select to authenticated
  using ((select public.is_partner()));

drop policy if exists cards_shop on public.cards;
create policy cards_shop on public.cards for all to authenticated using (public.is_shop()) with check (public.is_shop());
drop policy if exists cards_partner on public.cards;
create policy cards_partner on public.cards for select to authenticated
  using ((select public.is_partner()));
drop policy if exists cards_partner_update on public.cards;
create policy cards_partner_update on public.cards for update to authenticated
  using (public.is_partner() and (clean or eval or repair)) with check (public.is_partner() and (clean or eval or repair));

drop policy if exists events_shop on public.stage_events;
create policy events_shop on public.stage_events for select to authenticated using (public.is_shop());
drop policy if exists events_partner on public.stage_events;
create policy events_partner on public.stage_events for select to authenticated
  using ((select public.is_partner()));

grant execute on function public.get_order_status(uuid) to anon, authenticated;
revoke all on function public.set_order_stage(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.set_order_stage(uuid, text, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Photo storage
--   card-photos: public bucket, but every file sits under the order's
--                random private token, so paths can't be guessed.
--   signatures:  private, staff only.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('card-photos', 'card-photos', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('signatures', 'signatures', false) on conflict (id) do nothing;

drop policy if exists "pbg photos write" on storage.objects;
create policy "pbg photos write" on storage.objects for insert to authenticated
  with check (bucket_id in ('card-photos','signatures') and public.is_shop());
drop policy if exists "pbg photos update" on storage.objects;
create policy "pbg photos update" on storage.objects for update to authenticated
  using (bucket_id in ('card-photos','signatures') and public.is_shop());
drop policy if exists "pbg signatures read" on storage.objects;
drop policy if exists "pbg files read" on storage.objects;
create policy "pbg files read" on storage.objects for select to authenticated
  using (bucket_id in ('card-photos','signatures') and public.is_shop());

-- Deleting orders (owner only)

-- A short record of every deleted order (who, when, why, and a copy of the order), so a delete can be traced.
create table if not exists public.deleted_orders (
  id          bigint generated always as identity primary key,
  order_id    uuid not null,
  ticket      text,
  customer    text,
  reason      text,
  deleted_by  text,
  deleted_at  timestamptz not null default now(),
  snapshot    jsonb
);
alter table public.deleted_orders enable row level security;
drop policy if exists deleted_orders_owner on public.deleted_orders;
create policy deleted_orders_owner on public.deleted_orders for select to authenticated using (public.staff_role() = 'owner');

create or replace function public.delete_order(p_order uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; who text;
begin
  if coalesce(public.staff_role(), '') <> 'owner' then raise exception 'Only an owner can delete orders.'; end if;
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found.'; end if;
  select name into who from public.staff where user_id = auth.uid();
  insert into public.deleted_orders (order_id, ticket, customer, reason, deleted_by, snapshot)
  values (o.id, o.ticket, trim(coalesce(o.customer_first, '') || ' ' || coalesce(o.customer_last, '')), nullif(trim(p_reason), ''), who,
          to_jsonb(o) - 'terms_text' || jsonb_build_object('cards', (select coalesce(jsonb_agg(to_jsonb(c) - 'front_path' - 'back_path'), '[]'::jsonb) from public.cards c where c.order_id = o.id)));
  delete from public.orders where id = p_order;   -- cards, history and email log are removed with it
end $$;
revoke all on function public.delete_order(uuid, text) from public, anon;
grant execute on function public.delete_order(uuid, text) to authenticated;

-- Owners can remove the order's photos and signature files
drop policy if exists "pbg files delete" on storage.objects;
create policy "pbg files delete" on storage.objects for delete to authenticated
  using (bucket_id in ('card-photos','signatures') and public.staff_role() = 'owner');

-- =====================================================================
-- Email automation
-- Every new history entry calls the pbg-notify Edge Function, which
-- decides who to email (customer, PBG, Restored Rarity) and sends it
-- through Resend. See SETUP.md, step 4.
-- =====================================================================
create extension if not exists pg_net with schema extensions;

-- Private settings, readable only by the database itself (no policies on purpose)
create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;

create table if not exists public.email_log (
  id         bigserial primary key,
  order_id   uuid references public.orders(id) on delete cascade,
  event_id   bigint,
  kind       text not null,          -- receipt, update, shop_new, partner_new, partner_handoff
  to_email   text not null,
  status     text not null,          -- sent / failed / skipped
  error      text,
  created_at timestamptz not null default now(),
  unique (event_id, kind)
);
alter table public.email_log enable row level security;
drop policy if exists email_log_shop on public.email_log;
create policy email_log_shop on public.email_log for select to authenticated using (public.is_shop());

create or replace function public.stage_events_notify() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text;
begin
  select value into v_url from public.app_settings where key = 'notify_url';
  select value into v_secret from public.app_settings where key = 'notify_secret';
  if v_url is null or v_url = '' then return new; end if;
  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pbg-secret', coalesce(v_secret, '')),
    body    := jsonb_build_object('event_id', new.id)
  );
  return new;
end $$;
drop trigger if exists stage_events_notify on public.stage_events;
create trigger stage_events_notify after insert on public.stage_events
  for each row execute function public.stage_events_notify();

-- After deploying the function, run these two lines with your values (SETUP.md, step 4):
-- insert into public.app_settings values ('notify_url', 'https://YOUR-PROJECT.supabase.co/functions/v1/pbg-notify') on conflict (key) do update set value = excluded.value;
-- insert into public.app_settings values ('notify_secret', 'PASTE-THE-SAME-SECRET-YOU-SET-ON-THE-FUNCTION') on conflict (key) do update set value = excluded.value;

-- =====================================================================
-- Payouts: grading fees owed, PBG share, Restored Rarity share
-- Owners and the Restored Rarity partner can run it; no customer details.
-- =====================================================================
alter table public.orders add column if not exists grader_fee_each numeric(10,2) default 0;
alter table public.orders add column if not exists graded_count int default 0;
alter table public.orders add column if not exists eval_count int default 0;
alter table public.orders add column if not exists prep_count int default 0;
alter table public.orders add column if not exists gem_count int default 0;
alter table public.orders add column if not exists gem_fees numeric(10,2) default 0;
alter table public.cards add column if not exists gem_fee numeric(10,2) default 0;
alter table public.cards add column if not exists gem boolean not null default false;
alter table public.orders add column if not exists grader_fees numeric(10,2) default 0;
alter table public.orders add column if not exists pbg_share numeric(10,2) default 0;
alter table public.orders add column if not exists rr_share numeric(10,2) default 0;

alter table public.cards add column if not exists mag_case boolean not null default false;  -- matching magnetic slab case at pickup
drop function if exists public.payout_report(date, date);
alter table public.orders add column if not exists repair_paid        numeric(10,2);
alter table public.orders add column if not exists repair_paid_at     timestamptz;
alter table public.orders add column if not exists repair_paid_method text;

-- Amount owed for one repair card. An existing repair_quote wins (a quote typed
-- earlier, or an over-$5,000 custom quote). Otherwise the check-in estimate.
create or replace function public.card_repair_owed(p_repair boolean, p_estimate numeric, p_note text, p_quote numeric)
returns numeric language sql immutable set search_path = public as $$
  select case
    when coalesce(p_repair, false) is not true then 0
    when p_quote is not null and p_quote > 0 then round(p_quote, 2)
    when p_estimate is not null then round(p_estimate, 2)
    when coalesce(p_note, '') ~ 'est\. \$[0-9]' then round((regexp_match(p_note, 'est\. \$([0-9]+(?:\.[0-9]+)?)'))[1]::numeric, 2)
    else 0
  end
$$;
revoke all on function public.card_repair_owed(boolean, numeric, text, numeric) from public, anon, authenticated;

-- Fill repair_estimate from notes like "est. $54.00", then fold the amount owed
-- (existing quote if set, otherwise the estimate) into ticket totals once.
-- Tax is not changed. Re-running does not add the amount twice.
update public.cards
   set repair_estimate = round((regexp_match(repair_note, 'est\. \$([0-9]+(?:\.[0-9]+)?)'))[1]::numeric, 2)
 where repair
   and repair_estimate is null
   and repair_note ~ 'est\. \$[0-9]';

with owed as (
  select c.order_id,
         coalesce(sum(public.card_repair_owed(c.repair, c.repair_estimate, c.repair_note, c.repair_quote)), 0) as amt
    from public.cards c
   group by c.order_id
)
update public.orders o
   set subtotal = round(coalesce(o.subtotal, 0) + owed.amt, 2),
       total = round(coalesce(o.total, 0) + owed.amt, 2),
       repair_included = owed.amt
  from owed
 where o.id = owed.order_id
   and o.repair_included is null
   and owed.amt <> 0;

-- Payouts report returns repair money owed from check-in (repair_owed) and
-- what was recorded as collected (repair_paid). Repairs are not inside rr_share.
drop function if exists public.payout_report(date, date);
create function public.payout_report(p_from date, p_to date)
returns table (ticket text, created_at timestamptz, grader text, tier text, current_stage text, graded_count int, eval_count int,
               prep_count int, gem_count int, gem_fees numeric, mag_count int, mag_fees numeric, total numeric, tax numeric, grader_fees numeric,
               pbg_share numeric, rr_share numeric, repair_paid numeric, repair_paid_at timestamptz, repair_owed numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.staff_role(), '') not in ('owner','partner') then raise exception 'Only owners and the partner can see payouts'; end if;
  return query
    select o.ticket, o.created_at, o.grader, o.tier, o.current_stage, o.graded_count, o.eval_count, o.prep_count, o.gem_count, o.gem_fees, o.mag_count, o.mag_fees,
           o.total, o.tax, o.grader_fees, o.pbg_share, o.rr_share, o.repair_paid, o.repair_paid_at,
           (select coalesce(sum(public.card_repair_owed(c.repair, c.repair_estimate, c.repair_note, c.repair_quote)), 0)
              from public.cards c where c.order_id = o.id)
    from public.orders o
    where o.created_at >= p_from and o.created_at < (p_to + 1)
    order by o.created_at;
end $$;
grant execute on function public.payout_report(date, date) to authenticated;

-- Payments from PBG to Restored Rarity (year-to-date payout tracker)
create table if not exists public.rr_payments (
  id          uuid primary key default gen_random_uuid(),
  paid_on     date not null,
  amount      numeric(10,2) not null check (amount > 0),
  method      text,
  reference   text,
  note        text,
  created_by  text,
  created_at  timestamptz not null default now()
);
alter table public.rr_payments enable row level security;
drop policy if exists rr_payments_read on public.rr_payments;
create policy rr_payments_read on public.rr_payments for select to authenticated
  using (coalesce(public.staff_role(), '') in ('owner','partner'));
drop policy if exists rr_payments_add on public.rr_payments;
create policy rr_payments_add on public.rr_payments for insert to authenticated
  with check (coalesce(public.staff_role(), '') in ('owner','partner'));
drop policy if exists rr_payments_delete on public.rr_payments;
create policy rr_payments_delete on public.rr_payments for delete to authenticated
  using (coalesce(public.staff_role(), '') = 'owner');
grant select, insert, delete on public.rr_payments to authenticated;

-- ---------------------------------------------------------------------
-- Repair money is owed to Scott / Restored Rarity on its own, from check-in:
-- an existing repair_quote if one was typed, otherwise the estimate.
-- It is not added into rr_share. repair_paid is what was recorded as collected.
-- Payouts PBG makes to Scott for that money live in repair_payouts.
-- Adding, changing, or deleting one requires Scott's code, checked
-- inside the RPCs below. Set or change the code with the one-line SQL
-- in HANDOFF.md. Never put the code in this file.
-- ---------------------------------------------------------------------
create table if not exists public.repair_payout_code (
  id         int primary key default 1 check (id = 1),
  code_hash  text,
  updated_at timestamptz not null default now()
);
alter table public.repair_payout_code add column if not exists code_hash text;
alter table public.repair_payout_code add column if not exists updated_at timestamptz not null default now();
insert into public.repair_payout_code (id) values (1) on conflict (id) do nothing;
alter table public.repair_payout_code enable row level security;
revoke all on table public.repair_payout_code from public, anon, authenticated;

create table if not exists public.repair_payout_attempts (
  id      bigserial primary key,
  user_id uuid,
  ok      boolean not null,
  at      timestamptz not null default now()
);
create index if not exists repair_payout_attempts_user_idx on public.repair_payout_attempts (user_id, at desc);
alter table public.repair_payout_attempts enable row level security;
revoke all on table public.repair_payout_attempts from public, anon, authenticated;

create table if not exists public.repair_payouts (
  id          uuid primary key default gen_random_uuid(),
  paid_on     date not null,
  amount      numeric(10,2) not null check (amount > 0),
  note        text,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz,
  updated_by  text
);
alter table public.repair_payouts add column if not exists note text;
alter table public.repair_payouts add column if not exists created_by text;
alter table public.repair_payouts add column if not exists created_at timestamptz not null default now();
alter table public.repair_payouts add column if not exists updated_at timestamptz;
alter table public.repair_payouts add column if not exists updated_by text;
alter table public.repair_payouts enable row level security;
drop policy if exists repair_payouts_read on public.repair_payouts;
create policy repair_payouts_read on public.repair_payouts for select to authenticated
  using (coalesce(public.staff_role(), '') in ('owner','partner'));
revoke all on table public.repair_payouts from public, anon, authenticated;
grant select on table public.repair_payouts to authenticated;

create or replace function public.repair_payouts_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('pbg.repair_payout_write', true), '') is distinct from 'on' then
    raise exception 'Repair payouts can only be changed with Scott''s code.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists repair_payouts_guard on public.repair_payouts;
create trigger repair_payouts_guard before insert or update or delete on public.repair_payouts
  for each row execute function public.repair_payouts_guard();
revoke all on function public.repair_payouts_guard() from public, anon, authenticated;

create or replace function public.repair_payout_assert_code(p_code text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text; uid uuid := auth.uid(); fails int;
begin
  if coalesce(public.staff_role(), '') not in ('owner','partner') then
    raise exception 'Only an owner or Restored Rarity can change repair payouts, and only with Scott''s code.';
  end if;
  select count(*) into fails from public.repair_payout_attempts
   where user_id = uid and ok = false and at > now() - interval '15 minutes';
  if fails >= 5 then
    raise exception 'Too many wrong repair payout codes. Wait 15 minutes and try again.';
  end if;
  select code_hash into h from public.repair_payout_code where id = 1;
  if h is null or h = '' then
    raise exception 'The repair payout code is not set yet. Scott sets it with the one-line SQL in HANDOFF.md.';
  end if;
  if p_code is null or length(btrim(p_code)) = 0 or h is distinct from crypt(p_code, h) then
    insert into public.repair_payout_attempts (user_id, ok) values (uid, false);
    raise exception 'That repair payout code is not right.';
  end if;
  insert into public.repair_payout_attempts (user_id, ok) values (uid, true);
end $$;
revoke all on function public.repair_payout_assert_code(text) from public, anon, authenticated;

create or replace function public.repair_payout_unlock(p_code text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.repair_payout_assert_code(p_code);
  return true;
end $$;
revoke all on function public.repair_payout_unlock(text) from public, anon;
grant execute on function public.repair_payout_unlock(text) to authenticated;

create or replace function public.repair_payout_summary()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare due numeric; collected numeric; paid numeric;
begin
  if coalesce(public.staff_role(), '') not in ('owner','partner') then
    raise exception 'Only owners and Restored Rarity can see repair payouts';
  end if;
  select coalesce(sum(public.card_repair_owed(c.repair, c.repair_estimate, c.repair_note, c.repair_quote)), 0)
    into due from public.cards c;
  select coalesce(sum(repair_paid), 0) into collected from public.orders;
  select coalesce(sum(amount), 0) into paid from public.repair_payouts;
  return jsonb_build_object('repairs_due', due, 'repairs_collected', collected, 'payouts_recorded', paid, 'still_owed', due - paid);
end $$;
revoke all on function public.repair_payout_summary() from public, anon;
grant execute on function public.repair_payout_summary() to authenticated;

create or replace function public.repair_payout_add(p_code text, p_amount numeric, p_paid_on date, p_note text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare new_id uuid; who text;
begin
  perform public.repair_payout_assert_code(p_code);
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter an amount greater than zero.'; end if;
  if p_paid_on is null then raise exception 'Enter the date PBG paid Scott.'; end if;
  if p_paid_on > (current_date + 1) then raise exception 'That date is in the future.'; end if;
  perform set_config('pbg.repair_payout_write', 'on', true);
  select name into who from public.staff where user_id = auth.uid();
  insert into public.repair_payouts (paid_on, amount, note, created_by)
  values (p_paid_on, round(p_amount, 2), nullif(left(btrim(coalesce(p_note, '')), 500), ''), who)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.repair_payout_add(text, numeric, date, text) from public, anon;
grant execute on function public.repair_payout_add(text, numeric, date, text) to authenticated;

create or replace function public.repair_payout_update(p_code text, p_id uuid, p_amount numeric, p_paid_on date, p_note text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare who text;
begin
  perform public.repair_payout_assert_code(p_code);
  if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter an amount greater than zero.'; end if;
  if p_paid_on is null then raise exception 'Enter the date PBG paid Scott.'; end if;
  if p_paid_on > (current_date + 1) then raise exception 'That date is in the future.'; end if;
  if not exists (select 1 from public.repair_payouts where id = p_id) then
    raise exception 'That payout was not found.';
  end if;
  perform set_config('pbg.repair_payout_write', 'on', true);
  select name into who from public.staff where user_id = auth.uid();
  update public.repair_payouts
     set paid_on = p_paid_on, amount = round(p_amount, 2),
         note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
         updated_at = now(), updated_by = who
   where id = p_id;
end $$;
revoke all on function public.repair_payout_update(text, uuid, numeric, date, text) from public, anon;
grant execute on function public.repair_payout_update(text, uuid, numeric, date, text) to authenticated;

create or replace function public.repair_payout_delete(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.repair_payout_assert_code(p_code);
  perform set_config('pbg.repair_payout_write', 'on', true);
  delete from public.repair_payouts where id = p_id;
  if not found then raise exception 'That payout was not found.'; end if;
end $$;
revoke all on function public.repair_payout_delete(text, uuid) from public, anon;
grant execute on function public.repair_payout_delete(text, uuid) to authenticated;


-- =====================================================================
-- Pricing rules (single source of truth for every iPad)
-- The iPad loads these on start and saves changes here from Staff > Settings.
-- The database works out PBG's and Restored Rarity's shares itself when an
-- order is created, so the split can't drift between iPads. Changing the
-- rules only affects new orders; past orders keep the shares they were given.
-- =====================================================================
create table if not exists public.pricing (
  id          int primary key default 1 check (id = 1),
  rules       jsonb not null,          -- markup, add-on prices, gem tiers, split
  graders     jsonb,                   -- grading companies, levels, fees, open/paused
  updated_at  timestamptz not null default now(),
  updated_by  text
);
insert into public.pricing (id, rules) values (1, '{"markup": 20, "evalPrice": 17, "marketEvalPrice": 20, "prepPrice": 7, "magPrice": 15, "split": {"pbgPerGrade": 12, "rrPerGrade": 8, "pbgPerEval": 2, "pbgPerPrep": 2, "pbgPerMarketEval": 10, "pbgGemPct": 70, "pbgMagPct": 100}, "pricesChecked": "Nov 9, 2026"}'::jsonb)
on conflict (id) do update set rules = excluded.rules, updated_at = now(), updated_by = 'schema.sql';

alter table public.pricing enable row level security;
drop policy if exists pricing_read on public.pricing;
create policy pricing_read on public.pricing for select to authenticated using (public.is_shop() or public.is_partner());
drop policy if exists pricing_write on public.pricing;
create policy pricing_write on public.pricing for update to authenticated using (public.is_shop()) with check (public.is_shop());

-- Shares are calculated here from the order's counts and the current rules.
create or replace function public.orders_apply_split() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; sp jsonb; pct numeric; mpct numeric;
begin
  select rules into r from public.pricing where id = 1;
  if r is null then return new; end if;
  sp := r->'split'; pct := coalesce((sp->>'pbgGemPct')::numeric, 0); mpct := coalesce((sp->>'pbgMagPct')::numeric, 100);
  new.pbg_share := round(
      coalesce(new.graded_count,0) * coalesce((sp->>'pbgPerGrade')::numeric,0)
    + coalesce(new.eval_count,0)   * coalesce((sp->>'pbgPerEval')::numeric,0)
    + coalesce(new.prep_count,0)   * coalesce((sp->>'pbgPerPrep')::numeric,0)
    + coalesce(new.market_eval_count,0) * coalesce((sp->>'pbgPerMarketEval')::numeric, 10)
    + coalesce(new.gem_fees,0) * pct / 100
    + coalesce(new.mag_fees,0) * mpct / 100, 2);
  new.rr_share := round(
      coalesce(new.graded_count,0) * coalesce((sp->>'rrPerGrade')::numeric,0)
    + coalesce(new.eval_count,0)   * (coalesce((r->>'evalPrice')::numeric,0) - coalesce((sp->>'pbgPerEval')::numeric,0))
    + coalesce(new.prep_count,0)   * (coalesce((r->>'prepPrice')::numeric,0) - coalesce((sp->>'pbgPerPrep')::numeric,0))
    + coalesce(new.market_eval_count,0) * (coalesce((r->>'marketEvalPrice')::numeric, 20) - coalesce((sp->>'pbgPerMarketEval')::numeric, 10))
    + coalesce(new.gem_fees,0) * (100 - pct) / 100
    + coalesce(new.mag_fees,0) * (100 - mpct) / 100, 2);
  return new;
end $$;
drop trigger if exists orders_apply_split on public.orders;
create trigger orders_apply_split before insert on public.orders
  for each row execute function public.orders_apply_split();


-- =====================================================================
-- Website content (staff portal > Website). One row per section.
-- Owners and 'web' accounts can edit; anyone can read through site_get(),
-- which the public website calls on every page load. Sections that were
-- never saved are missing and the site shows the text built into index.html.
-- =====================================================================
create or replace function public.can_edit_site() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role() in ('owner','web'), false)
$$;

create table if not exists public.site_content (
  key        text primary key check (key in ('business','announcement','hero','promos','events','shop','instagram')),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.site_content enable row level security;
drop policy if exists site_edit on public.site_content;
create policy site_edit on public.site_content for all to authenticated
  using (public.can_edit_site()) with check (public.can_edit_site());

create or replace function public.site_content_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select name from public.staff where user_id = auth.uid()), auth.jwt() ->> 'email', new.updated_by);
  return new;
end $$;
drop trigger if exists site_content_touch on public.site_content;
create trigger site_content_touch before insert or update on public.site_content
  for each row execute function public.site_content_touch();

-- Everything the public website needs: the saved sections plus the public grading prices.
create or replace function public.site_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(key, value) from public.site_content), '{}'::jsonb)
      || jsonb_build_object('pricing', (select jsonb_build_object(
           'markup', rules->'markup', 'evalPrice', rules->'evalPrice', 'prepPrice', rules->'prepPrice',
           'gemTiers', rules->'gemTiers', 'magPrice', rules->'magPrice') from public.pricing where id = 1));
$$;
grant execute on function public.site_get() to anon, authenticated;

-- Photos uploaded from the Website section (hero, promos, events, Instagram, shop).
insert into storage.buckets (id, name, public) values ('site-media', 'site-media', true) on conflict (id) do nothing;
drop policy if exists site_media_insert on storage.objects;
create policy site_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-media' and public.can_edit_site());
drop policy if exists site_media_update on storage.objects;
create policy site_media_update on storage.objects for update to authenticated
  using (bucket_id = 'site-media' and public.can_edit_site());
drop policy if exists site_media_delete on storage.objects;
create policy site_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-media' and public.can_edit_site());

-- =====================================================================
-- Staff portal PIN sign-in.
-- Each person signs in to the staff portal with their own 6-digit PIN.
-- The Edge Function `staff-auth` checks the PIN and hands back a normal
-- Supabase session, so every security rule above still applies by role.
-- PINs are stored bcrypt-hashed in a table no browser can read (RLS on,
-- no policies); only the Edge Function (service role) uses it.
-- Owners add people, change PINs and remove people from the portal's Team page.
-- =====================================================================
alter table public.staff add column if not exists active boolean not null default true;

create table if not exists public.staff_pins (
  user_id    uuid primary key references public.staff(user_id) on delete cascade,
  pin_hash   text not null,
  updated_at timestamptz not null default now()
);
alter table public.staff_pins enable row level security;   -- no policies: browsers can't read or write it

create table if not exists public.pin_attempts (
  id  bigserial primary key,
  ip  text,
  ok  boolean not null,
  at  timestamptz not null default now()
);
create index if not exists pin_attempts_at_idx on public.pin_attempts (at desc);
alter table public.pin_attempts enable row level security; -- no policies

-- staff_role() only counts active people
create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.staff where user_id = auth.uid() and active
$$;

-- Used only by the staff-auth Edge Function (service role).
create or replace function public.staff_pin_match(p_pin text)
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select p.user_id from public.staff_pins p join public.staff s on s.user_id = p.user_id
   where s.active and p.pin_hash = crypt(p_pin, p.pin_hash) limit 1
$$;
create or replace function public.staff_pin_set(p_user uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pin !~ '^[0-9]{6}$' then raise exception 'PIN must be 6 digits'; end if;
  if exists (select 1 from public.staff_pins where user_id <> p_user and pin_hash = crypt(p_pin, pin_hash)) then
    raise exception 'That PIN is already used by someone else. Pick another.';
  end if;
  insert into public.staff_pins (user_id, pin_hash) values (p_user, crypt(p_pin, gen_salt('bf', 10)))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $$;
revoke all on function public.staff_pin_match(text) from public, anon, authenticated;
revoke all on function public.staff_pin_set(uuid, text) from public, anon, authenticated;
grant execute on function public.staff_pin_match(text) to service_role;
grant execute on function public.staff_pin_set(uuid, text) to service_role;

