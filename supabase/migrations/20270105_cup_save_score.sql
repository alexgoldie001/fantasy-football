-- Internal score snapshots only; league/player/ownership records are read-only.
-- The trusted caller must verify the FPL fixtures and statistics before using
-- p_complete=true. Existing final results cannot silently be rewritten.
create or replace function public.cup_v2_save_score(p_league uuid,p_match uuid,p_home integer,p_away integer,p_complete boolean,p_source text)
returns void language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype;
  c public.cup_v2_competitions%rowtype;
  old_home integer; old_away integer;
begin
  if p_home is null or p_away is null or p_complete is null or p_source is null or p_source not in ('fpl_provisional','fpl_verified') or (p_complete and p_source<>'fpl_verified') then raise exception 'Invalid score snapshot'; end if;
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Cup match is not ready'; end if;
  select home_points,away_points into old_home,old_away from public.cup_v2_score_snapshots where match_id=p_match and competition_id=c.id order by recorded_at desc,id desc limit 1;
  if m.status='complete' and (old_home is distinct from p_home or old_away is distinct from p_away or not p_complete) then raise exception 'A completed result needs review before correction'; end if;
  if old_home is distinct from p_home or old_away is distinct from p_away or (m.status<>'complete' and p_complete) then
    insert into public.cup_v2_score_snapshots(competition_id,match_id,home_points,away_points,source) values(c.id,p_match,p_home,p_away,p_source);
  end if;
  update public.cup_v2_matches set status=case when p_complete then 'complete' else 'in_progress' end where id=p_match;
end $function$;
revoke all on function public.cup_v2_save_score(uuid,uuid,integer,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.cup_v2_save_score(uuid,uuid,integer,integer,boolean,text) to service_role;
