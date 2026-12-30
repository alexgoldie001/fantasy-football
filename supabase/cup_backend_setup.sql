-- Cup-only backend setup. This does not publish cups or modify league records.
-- Run this entire script as a single transaction in the Supabase SQL editor.
BEGIN;

-- Additive cup-only publication. No existing league, squad or player records
-- are changed. The server validates FPL fixture data before calling this RPC.
create or replace function public.cup_v2_publish(p_league uuid,p_actor uuid,p_plan jsonb)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  cid uuid; gid uuid; rid uuid; hid uuid; aid uuid;
  grp jsonb; squad jsonb; rnd jsonb; item jsonb; fixture jsonb; round_items jsonb;
  seed_no integer:=0; group_no integer:=0; match_no integer; ko_no integer:=0;
begin
  if not exists(select 1 from public.profiles where id=p_actor and league_id=p_league and is_admin=true) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if jsonb_typeof(p_plan->'groups') is distinct from 'array' or jsonb_array_length(p_plan->'groups')<>3
    or jsonb_typeof(p_plan->'rounds') is distinct from 'array' or jsonb_array_length(p_plan->'rounds')<>12
    or jsonb_typeof(p_plan->'groupMatches') is distinct from 'array' or jsonb_array_length(p_plan->'groupMatches')<>34
    or jsonb_typeof(p_plan->'knockout') is distinct from 'array' or jsonb_array_length(p_plan->'knockout')<>4 then
    raise exception 'Invalid publication plan';
  end if;
  insert into public.cup_v2_competitions(league_id,season,status,created_by)
    values(p_league,'2026/27','published',p_actor) returning id into cid;
  for grp in select value from jsonb_array_elements(p_plan->'groups') loop
    group_no:=group_no+1;
    insert into public.cup_v2_groups(competition_id,name,sort_order) values(cid,grp->>'name',group_no) returning id into gid;
    for squad in select value from jsonb_array_elements(grp->'entries') loop
      seed_no:=seed_no+1;
      if not exists(select 1 from public.squads where id=(squad #>> '{}')::uuid and league_id=p_league) then raise exception 'Squad does not belong to this league'; end if;
      insert into public.cup_v2_entries(competition_id,group_id,squad_id,seed) values(cid,gid,(squad #>> '{}')::uuid,seed_no);
    end loop;
  end loop;
  if seed_no<>13 or (select count(*) from public.squads where league_id=p_league)<>13 then raise exception 'The league managers changed; regenerate the preview'; end if;
  for rnd in select value from jsonb_array_elements(p_plan->'rounds') loop
    if jsonb_typeof(rnd->'fixtures') is distinct from 'array' or jsonb_array_length(rnd->'fixtures')>30 then raise exception 'Invalid assigned fixtures'; end if;
    insert into public.cup_v2_rounds(competition_id,tournament,round_key,round_order,fpl_gameweek,status)
      values(cid,rnd->>'tournament',rnd->>'key',(rnd->>'order')::integer,(rnd->>'gameweek')::integer,'scheduled') returning id into rid;
    for fixture in select value from jsonb_array_elements(rnd->'fixtures') loop
      insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(cid,rid,(fixture #>> '{}')::integer);
    end loop;
  end loop;
  for item in select value from jsonb_array_elements(p_plan->'groupMatches') loop
    select id into strict gid from public.cup_v2_groups where competition_id=cid and name=item->>'group';
    select id into strict rid from public.cup_v2_rounds where competition_id=cid and tournament='group_cups' and round_key='group-'||(item->>'round');
    select id into strict hid from public.cup_v2_entries where competition_id=cid and group_id=gid and squad_id=(item->>'homeId')::uuid;
    select id into strict aid from public.cup_v2_entries where competition_id=cid and group_id=gid and squad_id=(item->>'awayId')::uuid;
    select coalesce(max(m.match_number),0)+1 into match_no from public.cup_v2_matches m where m.round_id=rid and m.group_id=gid;
    insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_entry_id,away_entry_id,status) values(cid,rid,gid,match_no,hid,aid,'ready');
  end loop;
  for grp in select value from jsonb_array_elements(p_plan->'groups') loop
    select id into strict gid from public.cup_v2_groups where competition_id=cid and name=grp->>'name';
    if jsonb_array_length(grp->'entries')>=5 then
      select id into strict rid from public.cup_v2_rounds where competition_id=cid and tournament='group_cups' and round_key='playoff';
      insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_placeholder,away_placeholder) values(cid,rid,gid,1,'2nd place','3rd place');
    end if;
    select id into strict rid from public.cup_v2_rounds where competition_id=cid and tournament='group_cups' and round_key='final';
    insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_placeholder,away_placeholder)
      values(cid,rid,gid,1,'1st place',case when jsonb_array_length(grp->'entries')>=5 then 'Winner of playoff' else '2nd place' end);
  end loop;
  for round_items in select value from jsonb_array_elements(p_plan->'knockout') loop
    ko_no:=ko_no+1; match_no:=0;
    if jsonb_array_length(round_items)<>(array[5,4,2,1])[ko_no] then raise exception 'Invalid Knock Out round'; end if;
    select id into strict rid from public.cup_v2_rounds where competition_id=cid and tournament='knockout' and round_order=ko_no;
    for item in select value from jsonb_array_elements(round_items) loop
      match_no:=match_no+1; hid:=null; aid:=null;
      if item->'home'->>'squadId' is not null then select id into strict hid from public.cup_v2_entries where competition_id=cid and squad_id=(item->'home'->>'squadId')::uuid; end if;
      if item->'away'->>'squadId' is not null then select id into strict aid from public.cup_v2_entries where competition_id=cid and squad_id=(item->'away'->>'squadId')::uuid; end if;
      insert into public.cup_v2_matches(competition_id,round_id,match_number,home_entry_id,away_entry_id,home_placeholder,away_placeholder,status)
        values(cid,rid,match_no,hid,aid,item->'home'->>'placeholder',item->'away'->>'placeholder',case when hid is not null and aid is not null then 'ready' else 'pending' end);
    end loop;
  end loop;
  insert into public.cup_v2_audit_log(competition_id,actor_id,action) values(cid,p_actor,'published');
  return cid;
end $function$;
revoke all on function public.cup_v2_publish(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cup_v2_publish(uuid,uuid,jsonb) to service_role;


-- Service-only exceptional result: does not touch league or squad records.
create or replace function public.cup_v2_record_final_coin_toss(p_league uuid,p_actor uuid,p_match uuid,p_winner uuid)
returns void language plpgsql security definer set search_path='' as $function$
declare
  match_row public.cup_v2_matches%rowtype;
  competition_league uuid; competition_status text; round_key text; gameweek integer;
  score_home integer; score_away integer; prior_id uuid;
begin
  if not exists(select 1 from public.profiles where id=p_actor and league_id=p_league and is_admin=true) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  select * into strict match_row from public.cup_v2_matches where id=p_match for update;
  select league_id,status into strict competition_league,competition_status from public.cup_v2_competitions where id=match_row.competition_id;
  select r.round_key,r.fpl_gameweek into strict round_key,gameweek from public.cup_v2_rounds r where r.id=match_row.round_id and r.competition_id=match_row.competition_id;
  if competition_league<>p_league or competition_status<>'published' or (round_key<>'final' and round_key not like 'final-replay-%') or gameweek<>38 or match_row.status<>'complete' or match_row.winner_entry_id is not null then
    raise exception 'Coin toss is not available for this match';
  end if;
  if p_winner is null or (p_winner is distinct from match_row.home_entry_id and p_winner is distinct from match_row.away_entry_id) then
    raise exception 'Winner must be a finalist';
  end if;
  select s.home_points,s.away_points into score_home,score_away from public.cup_v2_score_snapshots s where s.match_id=p_match and s.competition_id=match_row.competition_id order by s.recorded_at desc,s.id desc limit 1;
  if score_home is null or score_home<>score_away then raise exception 'The completed final must be drawn'; end if;
  update public.cup_v2_matches set winner_entry_id=p_winner where id=p_match;
  while round_key like 'final-replay-%' loop
    prior_id:=substring(round_key from length('final-replay-')+1)::uuid;
    select * into strict match_row from public.cup_v2_matches where id=prior_id and competition_id=match_row.competition_id for update;
    if (p_winner is distinct from match_row.home_entry_id and p_winner is distinct from match_row.away_entry_id) or (match_row.winner_entry_id is not null and match_row.winner_entry_id<>p_winner) then raise exception 'The prior final cannot accept this winner'; end if;
    update public.cup_v2_matches set winner_entry_id=p_winner where id=match_row.id;
    select r.round_key into strict round_key from public.cup_v2_rounds r where r.id=match_row.round_id and r.competition_id=match_row.competition_id;
  end loop;
  insert into public.cup_v2_audit_log(competition_id,actor_id,action,details)
    values(match_row.competition_id,p_actor,'final_coin_toss',jsonb_build_object('match_id',p_match,'winner_entry_id',p_winner,'gameweek',gameweek,'home_points',score_home,'away_points',score_away));
end $function$;
revoke all on function public.cup_v2_record_final_coin_toss(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_record_final_coin_toss(uuid,uuid,uuid,uuid) to service_role;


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


-- A Knock Out tie uses the league position frozen before that round starts.
-- If the snapshot was not recorded on time, progression must wait.
create table if not exists public.cup_v2_round_league_positions (
  competition_id uuid not null,
  round_id uuid not null,
  entry_id uuid not null,
  league_position integer not null check (league_position>0),
  captured_at timestamptz not null,
  foreign key (competition_id,round_id) references public.cup_v2_rounds(competition_id,id),
  foreign key (competition_id,entry_id) references public.cup_v2_entries(competition_id,id),
  primary key (round_id,entry_id),
  unique (round_id,league_position)
);
alter table public.cup_v2_round_league_positions enable row level security;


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


-- Advance a completed Knock Out match only when its result and tie-break can
-- be verified from cup records. A drawn final is reserved for a replay.
create or replace function public.cup_v2_advance_knockout(p_league uuid,p_match uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype;
  c public.cup_v2_competitions%rowtype; home_score integer; away_score integer;
  home_rank integer; away_rank integer; winner uuid; feeder text;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or r.tournament<>'knockout' or m.status<>'complete' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Knock Out match is not complete'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where competition_id=c.id and match_id=m.id order by recorded_at desc,id desc limit 1;
  if home_score>away_score then winner:=m.home_entry_id;
  elsif away_score>home_score then winner:=m.away_entry_id;
  elsif r.round_key='final' or r.round_key like 'final-replay-%' then return null;
  else
    select league_position into home_rank from public.cup_v2_round_league_positions where round_id=r.id and entry_id=m.home_entry_id and competition_id=c.id;
    select league_position into away_rank from public.cup_v2_round_league_positions where round_id=r.id and entry_id=m.away_entry_id and competition_id=c.id;
    if home_rank is null or away_rank is null or home_rank=away_rank then return null; end if;
    winner:=case when home_rank<away_rank then m.home_entry_id else m.away_entry_id end;
  end if;
  if m.winner_entry_id is not null and m.winner_entry_id<>winner then raise exception 'A different winner is already recorded'; end if;
  update public.cup_v2_matches set winner_entry_id=winner where id=m.id;
  feeder:=case r.round_key when 'opening' then 'Winner of match '||m.match_number when 'quarter' then 'Winner of quarter-final '||m.match_number when 'semi' then 'Winner of semi-final '||m.match_number else null end;
  if feeder is not null then
    if exists(select 1 from public.cup_v2_matches next_match join public.cup_v2_rounds nr on nr.id=next_match.round_id where next_match.competition_id=c.id and nr.tournament='knockout' and (next_match.home_placeholder=feeder or next_match.away_placeholder=feeder) and next_match.status not in ('pending','ready')) then raise exception 'The next match has already started'; end if;
    if exists(select 1 from public.cup_v2_matches next_match join public.cup_v2_rounds nr on nr.id=next_match.round_id where next_match.competition_id=c.id and nr.tournament='knockout' and ((next_match.home_placeholder=feeder and next_match.home_entry_id is not null and next_match.home_entry_id<>winner) or (next_match.away_placeholder=feeder and next_match.away_entry_id is not null and next_match.away_entry_id<>winner))) then raise exception 'The next match has a different participant'; end if;
    update public.cup_v2_matches next_match set
      home_entry_id=case when home_placeholder=feeder then winner else home_entry_id end,
      away_entry_id=case when away_placeholder=feeder then winner else away_entry_id end
    where next_match.competition_id=c.id and (home_placeholder=feeder or away_placeholder=feeder) and exists(select 1 from public.cup_v2_rounds nr where nr.id=next_match.round_id and nr.tournament='knockout');
    update public.cup_v2_matches set status='ready' where competition_id=c.id and status='pending' and home_entry_id is not null and away_entry_id is not null;
  end if;
  return winner;
end $function$;
revoke all on function public.cup_v2_advance_knockout(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_advance_knockout(uuid,uuid) to service_role;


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


-- Create a replay for a completed drawn final, in the next FPL gameweek.
-- The admin can subsequently move its round using cup_v2_change_round.
create or replace function public.cup_v2_create_final_replay(p_league uuid,p_match uuid,p_fixture_ids integer[])
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype;
  home_score integer; away_score integer; replay_round uuid; replay_match uuid; next_order integer; fixture integer;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id for update;
  if c.league_id<>p_league or c.status<>'published' or (r.round_key<>'final' and r.round_key not like 'final-replay-%') or r.fpl_gameweek is null or r.fpl_gameweek>=38 or m.status<>'complete' or m.winner_entry_id is not null or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Replay is not available'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where match_id=m.id and competition_id=c.id order by recorded_at desc,id desc limit 1;
  if home_score<>away_score then raise exception 'Final is not drawn'; end if;
  if p_fixture_ids is null or cardinality(p_fixture_ids)>30 or exists(select 1 from unnest(p_fixture_ids) x where x is null or x<1) or (select count(distinct x) from unnest(p_fixture_ids) x)<>cardinality(p_fixture_ids) then raise exception 'Invalid replay fixtures'; end if;
  select id into replay_round from public.cup_v2_rounds where competition_id=c.id and tournament=r.tournament and round_key='final-replay-'||m.id::text;
  if replay_round is not null then select id into strict replay_match from public.cup_v2_matches where competition_id=c.id and round_id=replay_round; return replay_match; end if;
  select coalesce(max(round_order),0)+1 into next_order from public.cup_v2_rounds where competition_id=c.id and tournament=r.tournament;
  insert into public.cup_v2_rounds(competition_id,tournament,round_key,round_order,fpl_gameweek,status) values(c.id,r.tournament,'final-replay-'||m.id::text,next_order,r.fpl_gameweek+1,'scheduled') returning id into replay_round;
  foreach fixture in array p_fixture_ids loop insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(c.id,replay_round,fixture); end loop;
  insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_entry_id,away_entry_id,status) values(c.id,replay_round,m.group_id,1,m.home_entry_id,m.away_entry_id,'ready') returning id into replay_match;
  insert into public.cup_v2_audit_log(competition_id,action,details) values(c.id,'final_replay_scheduled',jsonb_build_object('original_match_id',m.id,'replay_match_id',replay_match,'gameweek',r.fpl_gameweek+1));
  return replay_match;
end $function$;
revoke all on function public.cup_v2_create_final_replay(uuid,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.cup_v2_create_final_replay(uuid,uuid,integer[]) to service_role;


-- Award a non-drawn final or replay, propagating a replay winner to its final.
create or replace function public.cup_v2_award_final(p_league uuid,p_match uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype;
  home_score integer; away_score integer; winner uuid; prior_id uuid;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or (r.round_key<>'final' and r.round_key not like 'final-replay-%') or m.status<>'complete' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Final is not complete'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where match_id=m.id and competition_id=c.id order by recorded_at desc,id desc limit 1;
  if home_score=away_score then return null; end if;
  winner:=case when home_score>away_score then m.home_entry_id else m.away_entry_id end;
  loop
    if m.winner_entry_id is not null and m.winner_entry_id<>winner then raise exception 'A different winner is already recorded'; end if;
    if winner not in (m.home_entry_id,m.away_entry_id) then raise exception 'Winner does not belong to the final'; end if;
    update public.cup_v2_matches set winner_entry_id=winner where id=m.id;
    exit when r.round_key='final';
    prior_id:=substring(r.round_key from length('final-replay-')+1)::uuid;
    select * into strict m from public.cup_v2_matches where id=prior_id and competition_id=c.id for update;
    select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=c.id;
  end loop;
  return winner;
end $function$;
revoke all on function public.cup_v2_award_final(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_award_final(uuid,uuid) to service_role;


-- Record the pre-round league order in cup-only storage. The caller must
-- obtain p_kickoff from FPL and refuse to capture while earlier fixtures are
-- in progress or still to be played. Snapshots are frozen at kickoff.
create or replace function public.cup_v2_capture_positions(p_league uuid,p_round uuid,p_kickoff timestamptz,p_positions jsonb)
returns void language plpgsql security definer set search_path='' as $function$
declare r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype; item jsonb; total integer; seen integer;
begin
  select * into strict r from public.cup_v2_rounds where id=p_round for update;
  select * into strict c from public.cup_v2_competitions where id=r.competition_id;
  if c.league_id<>p_league or c.status<>'published' or r.tournament<>'knockout' or r.round_key not in ('opening','quarter','semi') or r.status not in ('draft','scheduled') then raise exception 'Round is not available for a position snapshot'; end if;
  if p_kickoff is null or p_kickoff<=now() or p_kickoff>now()+interval '48 hours' then raise exception 'Snapshot must be captured within 48 hours before kickoff'; end if;
  if jsonb_typeof(p_positions) is distinct from 'array' then raise exception 'Invalid position snapshot'; end if;
  select count(*) into total from public.cup_v2_entries where competition_id=c.id;
  if jsonb_array_length(p_positions)<>total then raise exception 'A position is required for every cup entry'; end if;
  select count(distinct (x->>'entryId')::uuid) into seen from jsonb_array_elements(p_positions) x;
  if seen<>total then raise exception 'Duplicate or missing cup entry'; end if;
  select count(distinct (x->>'position')::integer) into seen from jsonb_array_elements(p_positions) x;
  if seen<>total or exists(select 1 from jsonb_array_elements(p_positions) x where (x->>'position')::integer not between 1 and total or not exists(select 1 from public.cup_v2_entries e where e.competition_id=c.id and e.id=(x->>'entryId')::uuid)) then raise exception 'Invalid league position'; end if;
  delete from public.cup_v2_round_league_positions where competition_id=c.id and round_id=r.id;
  for item in select value from jsonb_array_elements(p_positions) loop
    insert into public.cup_v2_round_league_positions(competition_id,round_id,entry_id,league_position,captured_at) values(c.id,r.id,(item->>'entryId')::uuid,(item->>'position')::integer,now());
  end loop;
end $function$;
revoke all on function public.cup_v2_capture_positions(uuid,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.cup_v2_capture_positions(uuid,uuid,timestamptz,jsonb) to service_role;

-- Independent cup refresh lock; never touches the league refresh or scores.
create table if not exists public.cup_v2_refresh_control (
  competition_id uuid primary key references public.cup_v2_competitions(id),
  next_allowed_at timestamptz not null default '-infinity',
  locked_until timestamptz not null default '-infinity',
  lock_token uuid
);
alter table public.cup_v2_refresh_control enable row level security;

create or replace function public.cup_v2_claim_refresh(p_league uuid,p_competition uuid,p_token uuid)
returns boolean language plpgsql security definer set search_path='' as $function$
declare changed integer;
begin
  if p_token is null or not exists(select 1 from public.cup_v2_competitions where id=p_competition and league_id=p_league and status='published') then raise exception 'Cup competition unavailable'; end if;
  insert into public.cup_v2_refresh_control(competition_id) values(p_competition) on conflict do nothing;
  update public.cup_v2_refresh_control set next_allowed_at=now()+interval '1 minute',locked_until=now()+interval '3 minutes',lock_token=p_token
    where competition_id=p_competition and next_allowed_at<=now() and locked_until<=now();
  get diagnostics changed=row_count;
  return changed=1;
end $function$;
revoke all on function public.cup_v2_claim_refresh(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_claim_refresh(uuid,uuid,uuid) to service_role;

create or replace function public.cup_v2_finish_refresh(p_league uuid,p_competition uuid,p_token uuid)
returns void language plpgsql security definer set search_path='' as $function$
begin
  if not exists(select 1 from public.cup_v2_competitions where id=p_competition and league_id=p_league and status='published') then raise exception 'Cup competition unavailable'; end if;
  update public.cup_v2_refresh_control set locked_until='-infinity',lock_token=null where competition_id=p_competition and lock_token=p_token;
end $function$;
revoke all on function public.cup_v2_finish_refresh(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_finish_refresh(uuid,uuid,uuid) to service_role;

-- Prevent a refresh started against an old schedule from saving scores after
-- an admin has moved the round. Both operations lock the same cup round row.
create or replace function public.cup_v2_save_score_for_revision(p_league uuid,p_match uuid,p_revision integer,p_home integer,p_away integer,p_complete boolean,p_source text)
returns void language plpgsql security definer set search_path='' as $function$
declare r public.cup_v2_rounds%rowtype;
begin
  select round_row.* into strict r from public.cup_v2_rounds round_row join public.cup_v2_matches m on m.round_id=round_row.id and m.competition_id=round_row.competition_id where m.id=p_match for update of round_row;
  if p_revision is null or r.revision<>p_revision then raise exception 'Cup round changed during refresh'; end if;
  perform public.cup_v2_save_score(p_league,p_match,p_home,p_away,p_complete,p_source);
end $function$;
revoke all on function public.cup_v2_save_score_for_revision(uuid,uuid,integer,integer,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.cup_v2_save_score_for_revision(uuid,uuid,integer,integer,integer,boolean,text) to service_role;

COMMIT;

SELECT 'Cup backend functions installed. Cups remain unpublished.' AS result;

