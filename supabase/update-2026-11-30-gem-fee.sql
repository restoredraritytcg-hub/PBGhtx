-- PBG update 2026-11-30: gem fee from the graded value, after the card comes back.
-- Safe to re-run. Does not contain a code or any secret.
-- Do not run this against a project until you mean to. It is not applied by the app.
--
-- Run this in the PBG Supabase SQL editor after
-- update-2026-11-25-repair-estimates.sql.
--
-- The gem fee is not charged at drop-off. Staff enter cards.graded_value when
-- the graded card comes back. The fee is $20 for every full $2,000 of that
-- value, rounded down, with the value capped at $50,000 (maximum fee $500).
-- The staff portal writes gem_fee, then adds the difference to the order total
-- and to pbg_share / rr_share using pricing.rules.split.pbgGemPct (70/30).
-- orders_apply_split stays BEFORE INSERT only, so saving a later gem fee does
-- not recalculate the rest of an old order's share.

alter table public.cards add column if not exists graded_value numeric(10,2);

comment on column public.cards.graded_value is
  'Graded value entered by staff when the card comes back. Gem fee is $20 per full $2,000 of this value, rounded down, capped at $50,000 ($500). Not the raw declared value. Not charged at drop-off.';
comment on column public.cards.gem_fee is
  'Gem fee from graded_value. $20 per full $2,000, capped at $50,000. Zero until staff enter the graded value.';
comment on column public.cards.gem is
  'True when gem_fee is greater than zero.';
comment on column public.orders.gem_fees is
  'Sum of card gem fees. Added to the ticket total when staff save a graded value.';
comment on column public.orders.gem_count is
  'How many cards on the order have a gem fee.';

-- Old tier list is no longer the fee. Leave the 70/30 split and every other price alone.
update public.pricing
   set rules = rules - 'gemTiers'
 where id = 1
   and rules ? 'gemTiers';

-- Customer status page can show the graded value next to the gem fee.
create or replace function public.get_order_status(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ticket', o.ticket, 'first_name', o.customer_first, 'created_at', o.created_at,
    'grader', o.grader, 'tier', o.tier, 'has_prep', o.has_prep, 'current_stage', o.current_stage,
    'total', o.total, 'payment_when', o.payment_when, 'return_tracking', o.return_tracking,
    'auction_house', o.auction_house, 'auction_mode', o.auction_mode, 'terms_version', o.terms_version,
    'repair_included', o.repair_included,
    'cards', coalesce((select json_agg(json_build_object(
        'position', c.position, 'name', c.name, 'year', c.year, 'set_name', c.set_name, 'card_number', c.card_number,
        'variant', c.variant, 'category', c.category, 'clean', c.clean, 'eval', c.eval, 'repair', c.repair, 'gem', c.gem, 'gem_fee', c.gem_fee,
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
