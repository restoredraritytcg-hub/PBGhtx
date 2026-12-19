-- PBG update 2026-12-19: four intake paths (repairs only, specific grader,
-- evaluate & choose, auction only). Safe to re-run. Does not contain a code.
-- Do not run this against a project until you mean to. The app does not apply it.
--
-- Run after update-2026-11-30-partner-path.sql and update-2026-11-30-gem-fee.sql.
--
-- Evaluate & choose is $37/card ($17 full grade eval + $20 market evaluation).
-- Confirmed split: $12 PBG / $25 Restored Rarity per card.
-- The $17 keeps the existing eval split. The extra $20 is tracked in
-- market_eval_count / market_eval_fees and split.pbgPerMarketEval.

alter table public.orders add column if not exists intake_path text;
alter table public.orders add column if not exists market_eval_count int default 0;
alter table public.orders add column if not exists market_eval_fees numeric(10,2) default 0;
alter table public.orders add column if not exists dropoff_collected numeric(10,2);

comment on column public.orders.intake_path is
  'Intake path: repair, grade, repair_grade, evaluate, or auction. Evaluate starts with grader None until staff assign a company.';
comment on column public.orders.market_eval_count is
  'Cards sold Evaluate & choose market evaluation ($20 of the $37 path).';
comment on column public.orders.market_eval_fees is
  'Market evaluation dollars on an Evaluate & choose ticket.';
comment on column public.orders.dropoff_collected is
  'Amount collected at drop-off. On Evaluate & choose this is the $37 fee plus any repair estimate, never a grading company fee.';

alter table public.cards add column if not exists market_eval boolean not null default false;
alter table public.cards add column if not exists crack_out boolean not null default false;

comment on column public.cards.market_eval is
  'True when the card is on the Evaluate & choose path ($37 includes the $17 eval and the $20 market evaluation).';
comment on column public.cards.crack_out is
  'True when the customer asked Restored Rarity to crack the card out of a graded slab.';

-- Keep existing prices. Add the $20 market evaluation and the confirmed $10 PBG share of that $20
-- (with the existing $2 PBG share of the $17 eval, the $37 path is $12 PBG / $25 Restored Rarity).
update public.pricing
   set rules = rules
     || jsonb_build_object('marketEvalPrice', coalesce(rules->'marketEvalPrice', '20'::jsonb))
     || jsonb_build_object('split', coalesce(rules->'split', '{}'::jsonb)
          || jsonb_build_object('pbgPerMarketEval', coalesce(rules->'split'->'pbgPerMarketEval', '10'::jsonb))),
       updated_at = now()
 where id = 1;

-- Shares include the extra $20 on Evaluate & choose cards.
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

-- Customer status page needs the intake path so Evaluate & choose and repairs-only read cleanly.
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
grant execute on function public.get_order_status(uuid) to anon, authenticated;
