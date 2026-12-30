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
