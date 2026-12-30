-- The server validates FPL fixtures and ordering before calling this function.
-- Only cup tables are modified; the shared group round affects all three cups.
create or replace function public.cup_v2_change_round(p_league uuid,p_actor uuid,p_round uuid,p_revision integer,p_gameweek integer,p_fixture_ids integer[])
returns integer language plpgsql security definer set search_path='' as $function$
declare
  round_row public.cup_v2_rounds%rowtype;
  competition_league uuid; competition_status text; fixture integer;
begin
  if not exists(select 1 from public.profiles where id=p_actor and league_id=p_league and is_admin=true) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  select * into strict round_row from public.cup_v2_rounds where id=p_round for update;
  select league_id,status into strict competition_league,competition_status from public.cup_v2_competitions where id=round_row.competition_id;
  if competition_league<>p_league or competition_status<>'published' then raise exception 'Cup competition unavailable'; end if;
  if p_revision is null or round_row.revision<>p_revision then raise exception 'Round was changed by another admin'; end if;
  if round_row.status not in ('draft','scheduled') or exists(select 1 from public.cup_v2_matches where round_id=p_round and status in ('in_progress','complete')) then raise exception 'A started or completed round cannot be moved'; end if;
  if p_gameweek is null or p_gameweek not between 1 and 38 or p_fixture_ids is null or cardinality(p_fixture_ids)>30 or exists(select 1 from unnest(p_fixture_ids) x where x is null or x<1) or (select count(distinct x) from unnest(p_fixture_ids) x)<>cardinality(p_fixture_ids) then raise exception 'Invalid gameweek fixtures'; end if;
  delete from public.cup_v2_round_fpl_fixtures where round_id=p_round and competition_id=round_row.competition_id;
  -- A new gameweek needs a fresh pre-kickoff league-order snapshot.
  delete from public.cup_v2_round_league_positions where round_id=p_round and competition_id=round_row.competition_id;
  foreach fixture in array p_fixture_ids loop
    insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(round_row.competition_id,p_round,fixture);
  end loop;
  update public.cup_v2_rounds set fpl_gameweek=p_gameweek,revision=revision+1 where id=p_round;
  insert into public.cup_v2_audit_log(competition_id,actor_id,action,details)
    values(round_row.competition_id,p_actor,'round_changed',jsonb_build_object('round_id',p_round,'previous_gameweek',round_row.fpl_gameweek,'gameweek',p_gameweek,'previous_revision',round_row.revision,'fixture_ids',to_jsonb(p_fixture_ids)));
  return round_row.revision+1;
end $function$;
revoke all on function public.cup_v2_change_round(uuid,uuid,uuid,integer,integer,integer[]) from public,anon,authenticated;
grant execute on function public.cup_v2_change_round(uuid,uuid,uuid,integer,integer,integer[]) to service_role;
