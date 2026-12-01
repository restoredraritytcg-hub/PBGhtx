-- PBG update 2026-11-30: grading submissions go through Restored Rarity.
-- Safe to re-run. Does not contain a code or any secret.
-- Do not run this against a project until you mean to. It is not applied by the app.
--
-- Run this in the PBG Supabase SQL editor after
-- update-2026-11-30-gem-fee.sql.
--
-- at_partner and prep_done stay the rows already in public.grader_stages.
-- This file does not change their labels or customer text.
--
-- Who stops at Restored Rarity:
--   has_prep or (grader is not null and grader <> '' and grader <> 'None')
--   That is every grading submission, plus a no-grader order that paid for prep.
--   A standalone auction with no grader and has_prep = false does not.
--
-- What changes:
--   * set_order_stage: a partner can set at_partner and prep_done on those orders.
--     Partners still cannot set any other stage.
--   * Partner read policies: Restored Rarity can read those orders, their cards,
--     and their stage history.
--
-- What stays gated on paid prep / evaluation / repair:
--   * orders.has_prep itself (true only for prep or a full evaluation).
--   * cards_partner_update: a partner can still update only a card that has
--     clean, eval, or repair.
--   * get_order_status is unchanged. The customer page builds the stage path
--     in the browser from the same rule.

comment on column public.orders.has_prep is
  'True when the order sold prep or a full evaluation (a card with clean or eval). Grading submissions go through at_partner and prep_done either way. A no-grader order goes through those stages only when this is true. A repair-only order stays false. The Prep badge, prep counts, pricing, and the paid-prep email use this flag.';

create or replace function public.set_order_stage(p_order uuid, p_stage text, p_note text default null, p_visible boolean default true, p_email boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.staff_role();
begin
  if v_role is null then raise exception 'Not signed in as PBG staff'; end if;
  if v_role = 'partner' then
    if p_stage not in ('at_partner','prep_done') then raise exception 'Partners can only set prep stages'; end if;
    if not exists (select 1 from public.orders where id = p_order and (has_prep or (grader is not null and grader <> '' and grader <> 'None'))) then
      raise exception 'Partners can only update grading submissions and orders with prep';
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

revoke all on function public.set_order_stage(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.set_order_stage(uuid, text, text, boolean, boolean) to authenticated;

drop policy if exists orders_partner_read on public.orders;
create policy orders_partner_read on public.orders for select to authenticated
  using ((select public.is_partner()) and (has_prep or (grader is not null and grader <> '' and grader <> 'None')));

drop policy if exists cards_partner on public.cards;
create policy cards_partner on public.cards for select to authenticated
  using ((select public.is_partner()) and exists (
    select 1 from public.orders o where o.id = order_id
      and (o.has_prep or (o.grader is not null and o.grader <> '' and o.grader <> 'None'))));

drop policy if exists events_partner on public.stage_events;
create policy events_partner on public.stage_events for select to authenticated
  using ((select public.is_partner()) and exists (
    select 1 from public.orders o where o.id = order_id
      and (o.has_prep or (o.grader is not null and o.grader <> '' and o.grader <> 'None'))));
