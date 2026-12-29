-- PBG update 2026-12-29: restoration tickets get their own Restored Rarity steps.
-- Safe to re-run. Does not contain a code or any secret.
-- Do not run this against a project until you mean to. The app does not apply it.
--
-- Run after update-2026-12-19-intake-paths.sql.
--
-- Restoration Only and Restoration & Then Grading tickets:
--   rr_received      Received at Restored Rarity
--   rr_in_progress   Restoration in progress
--   rr_complete      Restoration complete (cards still with Restored Rarity)
--   back_at_pbg      Back at PBG
-- Then the existing Ready for pickup / Picked up steps, or the existing
-- grading stages after Back at PBG on a Restoration & Then Grading ticket.
--
-- Grading-prep, Evaluate & choose, and auction tickets keep at_partner and prep_done.
-- Old restoration rows still on at_partner or prep_done are mapped:
--   at_partner -> rr_received
--   prep_done  -> back_at_pbg
-- History rows for those tickets are remapped the same way. No ticket is deleted.

insert into public.grader_stages (grader, position, code, label, customer_text, notify_customer) values
  ('*restore', 1, 'rr_received',    'Received at Restored Rarity', 'Restored Rarity has received your cards.', false),
  ('*restore', 2, 'rr_in_progress', 'Restoration in progress',     'Restored Rarity is restoring your cards.', false),
  ('*restore', 3, 'rr_complete',    'Restoration complete',        'Restoration is finished. Your cards are still with Restored Rarity.', true),
  ('*restore', 4, 'back_at_pbg',    'Back at PBG',                 'Your cards are back at PBG.', true)
on conflict (code) do update set
  grader = excluded.grader,
  position = excluded.position,
  label = excluded.label,
  customer_text = excluded.customer_text,
  notify_customer = excluded.notify_customer;

comment on column public.orders.has_prep is
  'True when the order sold prep or a full evaluation (a card with clean or eval). It does not decide the stage path: grading-prep, evaluate, and auction tickets go through at_partner and prep_done. Restoration Only and Restoration & Then Grading tickets go through rr_received, rr_in_progress, rr_complete, and back_at_pbg. A repair-only order stays false. The Prep badge, prep counts, pricing, and the paid-prep email use this flag.';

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

-- Map existing restoration tickets before new writes use the new keys.
update public.orders o
   set current_stage = case o.current_stage
         when 'at_partner' then 'rr_received'
         when 'prep_done' then 'back_at_pbg'
         else o.current_stage
       end,
       updated_at = now()
 where public.is_restoration_ticket(o)
   and o.current_stage in ('at_partner', 'prep_done');

update public.stage_events e
   set stage = case e.stage
         when 'at_partner' then 'rr_received'
         when 'prep_done' then 'back_at_pbg'
         else e.stage
       end
  from public.orders o
 where e.order_id = o.id
   and public.is_restoration_ticket(o)
   and e.stage in ('at_partner', 'prep_done');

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

revoke all on function public.set_order_stage(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.set_order_stage(uuid, text, text, boolean, boolean) to authenticated;
