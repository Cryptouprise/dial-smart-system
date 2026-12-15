-- PROPOSED, NOT APPLIED (Chief crew "assistant", 12/15/2026). Review before running on the portal database.
--
-- Why: the DoorBoss assistant (rep_actions.py on Hermes) decides "may this person see / act on this house" in Python (can_see),
-- re-checks every list row, and sends writes through the portal's own routes with the rep's own sign-in. This file moves the SAME rule
-- into the database as one function, so every server (portal routes, Hermes, future tools) can ask the database one question
-- instead of re-implementing it.
--
-- SECURITY-RULES.md is respected:
--   * NO row-level-security policy for anon or authenticated, NO grants to those roles. Tables stay locked.
--   * The functions are SECURITY DEFINER, owned by the migration role, EXECUTE granted to service_role ONLY.
--   * The caller (a server using the service role) passes the rep id it already verified (getAuthRep / /api/me). The function never
--     trusts anything else, and answers false for "not allowed" and for "does not exist" alike (a missing record and someone else's
--     record look the same).
--
-- The rule (mirrors rep_actions.can_see):
--   owner (reps.super_admin)        -> any house that exists in knocks/appointments
--   role admin / manager / owner    -> houses their company touched (a knock or an appointment of reps.company_id)
--   rep                             -> houses THEY touched in their company (their knock, or an appointment they set or close)
--   inactive rep or no company      -> nothing

create or replace function public.doorboss_lead_visible(p_rep_id uuid, p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select r.id, r.company_id, lower(coalesce(r.role, 'rep')) as role, coalesce(r.super_admin, false) as super_admin
    from reps r where r.id = p_rep_id and coalesce(r.active, true)
  )
  select coalesce((
    select case
      when me.super_admin then
        exists (select 1 from knocks k where k.property_id = p_property_id)
        or exists (select 1 from appointments a where a.property_id = p_property_id)
      when me.company_id is null then false
      when me.role in ('admin', 'manager', 'owner') then
        exists (select 1 from knocks k where k.property_id = p_property_id and k.company_id = me.company_id)
        or exists (select 1 from appointments a where a.property_id = p_property_id and a.company_id = me.company_id)
      else
        exists (select 1 from knocks k where k.property_id = p_property_id and k.company_id = me.company_id and k.user_id = me.id)
        or exists (select 1 from appointments a where a.property_id = p_property_id and a.company_id = me.company_id
                   and (a.user_id = me.id or a.closer_id = me.id))
    end
    from me), false);
$$;

-- every house id the rep may see (for list screens / the assistant's search), same rule
create or replace function public.doorboss_visible_lead_ids(p_rep_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select r.id, r.company_id, lower(coalesce(r.role, 'rep')) as role, coalesce(r.super_admin, false) as super_admin
    from reps r where r.id = p_rep_id and coalesce(r.active, true)
  )
  select distinct x.property_id from (
    select k.property_id, k.company_id, k.user_id as uid from knocks k
    union all select a.property_id, a.company_id, a.user_id from appointments a
    union all select a.property_id, a.company_id, a.closer_id from appointments a where a.closer_id is not null
  ) x, me
  where x.property_id is not null and (
        me.super_admin
     or (me.company_id is not null and x.company_id = me.company_id and me.role in ('admin', 'manager', 'owner'))
     or (me.company_id is not null and x.company_id = me.company_id and x.uid = me.id));
$$;

revoke all on function public.doorboss_lead_visible(uuid, uuid) from public, anon, authenticated;
revoke all on function public.doorboss_visible_lead_ids(uuid) from public, anon, authenticated;
grant execute on function public.doorboss_lead_visible(uuid, uuid) to service_role;
grant execute on function public.doorboss_visible_lead_ids(uuid) to service_role;

-- helpful indexes for the exists() checks (skip any that already exist under another name)
create index if not exists knocks_property_company_user_idx on knocks (property_id, company_id, user_id);
create index if not exists appointments_property_company_idx on appointments (property_id, company_id);

-- Rollback:
--   drop function if exists public.doorboss_visible_lead_ids(uuid);
--   drop function if exists public.doorboss_lead_visible(uuid, uuid);
--   drop index if exists knocks_property_company_user_idx; drop index if exists appointments_property_company_idx;
