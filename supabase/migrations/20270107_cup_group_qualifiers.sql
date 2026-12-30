-- Called by the trusted scorer after it calculates the complete group table.
-- Locking and status checks prevent a stale calculation from replacing a draw.
create or replace function public.cup_v2_assign_group_qualifiers(p_league uuid,p_group uuid,p_first uuid,p_second uuid,p_third uuid default null)
returns void language plpgsql security definer set search_path='' as $function$
declare
  g public.cup_v2_groups%rowtype; c public.cup_v2_competitions%rowtype;
  entry_count integer; expected integer; group_count integer; final_match uuid; playoff_match uuid;
begin
  select * into strict g from public.cup_v2_groups where id=p_group for update;
  select * into strict c from public.cup_v2_competitions where id=g.competition_id;
  if c.league_id<>p_league or c.status<>'published' then raise exception 'Cup group unavailable'; end if;
  select count(*) into entry_count from public.cup_v2_entries where competition_id=c.id and group_id=g.id;
  if entry_count not in (4,5) then raise exception 'Invalid group size'; end if;
  expected:=case when entry_count=5 then 10 else 12 end;
  select count(*) into group_count from public.cup_v2_matches m join public.cup_v2_rounds r on r.id=m.round_id where m.competition_id=c.id and m.group_id=g.id and r.tournament='group_cups' and r.round_key like 'group-%' and m.status='complete';
  if group_count<>expected then raise exception 'Group results are not complete'; end if;
  if p_first is null or p_second is null or p_first=p_second or (entry_count=5 and (p_third is null or p_third in (p_first,p_second))) or (entry_count=4 and p_third is not null) then raise exception 'Invalid qualifying entries'; end if;
  if (select count(*) from public.cup_v2_entries where competition_id=c.id and group_id=g.id and id in (p_first,p_second,p_third))<>(case when entry_count=5 then 3 else 2 end) then raise exception 'Qualifiers do not belong to this group'; end if;
  select m.id into strict final_match from public.cup_v2_matches m join public.cup_v2_rounds r on r.id=m.round_id where m.competition_id=c.id and m.group_id=g.id and r.tournament='group_cups' and r.round_key='final';
  if exists(select 1 from public.cup_v2_matches where id=final_match and (status not in ('pending','ready') or (home_entry_id is not null and home_entry_id<>p_first) or (entry_count=4 and away_entry_id is not null and away_entry_id<>p_second))) then raise exception 'Final has changed or started'; end if;
  update public.cup_v2_matches set home_entry_id=p_first,away_entry_id=case when entry_count=4 then p_second else away_entry_id end where id=final_match;
  if entry_count=5 then
    select m.id into strict playoff_match from public.cup_v2_matches m join public.cup_v2_rounds r on r.id=m.round_id where m.competition_id=c.id and m.group_id=g.id and r.tournament='group_cups' and r.round_key='playoff';
    if exists(select 1 from public.cup_v2_matches where id=playoff_match and (status not in ('pending','ready','complete') or (home_entry_id is not null and home_entry_id<>p_second) or (away_entry_id is not null and away_entry_id<>p_third))) then raise exception 'Playoff has changed or started'; end if;
    update public.cup_v2_matches set home_entry_id=p_second,away_entry_id=p_third,status=case when status='pending' then 'ready' else status end where id=playoff_match;
  end if;
  update public.cup_v2_matches set status='ready' where id=final_match and status='pending' and home_entry_id is not null and away_entry_id is not null;
end $function$;
revoke all on function public.cup_v2_assign_group_qualifiers(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_assign_group_qualifiers(uuid,uuid,uuid,uuid,uuid) to service_role;

create or replace function public.cup_v2_advance_playoff(p_league uuid,p_match uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype;
  home_score integer; away_score integer; winner uuid; final_match uuid;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or r.tournament<>'group_cups' or r.round_key<>'playoff' or m.group_id is null or m.status<>'complete' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Playoff is not complete'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where match_id=m.id and competition_id=c.id order by recorded_at desc,id desc limit 1;
  -- Home is the verified second-place qualifier and wins a tied playoff.
  winner:=case when home_score>=away_score then m.home_entry_id else m.away_entry_id end;
  if m.winner_entry_id is not null and m.winner_entry_id<>winner then raise exception 'A different winner is already recorded'; end if;
  select x.id into strict final_match from public.cup_v2_matches x join public.cup_v2_rounds q on q.id=x.round_id where x.competition_id=c.id and x.group_id=m.group_id and q.tournament='group_cups' and q.round_key='final';
  if exists(select 1 from public.cup_v2_matches where id=final_match and (status not in ('pending','ready') or (away_entry_id is not null and away_entry_id<>winner))) then raise exception 'Final has changed or started'; end if;
  update public.cup_v2_matches set winner_entry_id=winner where id=m.id;
  update public.cup_v2_matches set away_entry_id=winner,status=case when home_entry_id is not null then 'ready' else status end where id=final_match;
  return winner;
end $function$;
revoke all on function public.cup_v2_advance_playoff(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_advance_playoff(uuid,uuid) to service_role;
