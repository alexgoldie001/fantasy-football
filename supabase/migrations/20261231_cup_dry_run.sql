-- Internal, rollback-only integration test. It never publishes a competition.
-- The server must authenticate the admin before calling this service-only RPC.
create or replace function public.cup_v2_test_draft(p_league uuid,p_actor uuid,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  cid uuid; gid uuid; rid uuid; hid uuid; aid uuid; mid uuid;
  grp jsonb; squad jsonb; rnd jsonb; match_item jsonb; fixture jsonb;
  seed_number integer := 0; match_number integer; group_number integer := 0;
  summary jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and league_id=p_league and is_admin=true) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if jsonb_typeof(p_plan->'groups')<>'array' or jsonb_typeof(p_plan->'rounds')<>'array' or jsonb_typeof(p_plan->'matches')<>'array'
    or jsonb_array_length(p_plan->'groups') not between 2 and 3 or jsonb_array_length(p_plan->'rounds')<>6
    or jsonb_array_length(p_plan->'matches')>150 or jsonb_typeof(p_plan->'knockout')<>'array' or jsonb_array_length(p_plan->'knockout')<>4 then raise exception 'Invalid test plan'; end if;
  begin
    insert into public.cup_v2_competitions(league_id,season,created_by) values(p_league,'__rollback_test__' || gen_random_uuid()::text,p_actor) returning id into cid;
    for grp in select value from jsonb_array_elements(p_plan->'groups') loop
      group_number:=group_number+1;
      if jsonb_typeof(grp->'entries')<>'array' then raise exception 'Invalid group entries'; end if;
      insert into public.cup_v2_groups(competition_id,name,sort_order) values(cid,grp->>'name',group_number) returning id into gid;
      for squad in select value from jsonb_array_elements(grp->'entries') loop
        seed_number:=seed_number+1;
        if not exists(select 1 from public.squads where id=(squad #>> '{}')::uuid and league_id=p_league) then raise exception 'Squad does not belong to this league'; end if;
        insert into public.cup_v2_entries(competition_id,group_id,squad_id,seed) values(cid,gid,(squad #>> '{}')::uuid,seed_number);
      end loop;
    end loop;
    if seed_number not between 4 and 18 then raise exception 'Invalid number of squads'; end if;
    for rnd in select value from jsonb_array_elements(p_plan->'rounds') loop
      if jsonb_typeof(rnd->'fixtures')<>'array' then raise exception 'Invalid fixture IDs'; end if;
      insert into public.cup_v2_rounds(competition_id,tournament,round_key,round_order,fpl_gameweek) values(cid,'group_cups','group_'||(rnd->>'round'),(rnd->>'round')::integer,(rnd->>'gameweek')::integer) returning id into rid;
      for fixture in select value from jsonb_array_elements(rnd->'fixtures') loop
        insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(cid,rid,(fixture #>> '{}')::integer);
      end loop;
    end loop;
    for match_item in select value from jsonb_array_elements(p_plan->'matches') loop
      select id into strict gid from public.cup_v2_groups where competition_id=cid and name=match_item->>'group';
      select id into strict rid from public.cup_v2_rounds where competition_id=cid and tournament='group_cups' and round_key='group_'||(match_item->>'round');
      select id into strict hid from public.cup_v2_entries where competition_id=cid and group_id=gid and squad_id=(match_item->>'homeId')::uuid;
      select id into strict aid from public.cup_v2_entries where competition_id=cid and group_id=gid and squad_id=(match_item->>'awayId')::uuid;
      select coalesce(max(m.match_number),0)+1 into match_number from public.cup_v2_matches m where m.round_id=rid and m.group_id=gid;
      insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_entry_id,away_entry_id) values(cid,rid,gid,match_number,hid,aid) returning id into mid;
      insert into public.cup_v2_score_snapshots(competition_id,match_id,home_points,away_points,source) values(cid,mid,(match_item->>'homePoints')::integer,(match_item->>'awayPoints')::integer,'rollback-only test');
    end loop;
    for rnd in select value from jsonb_array_elements(p_plan->'knockout') loop
      if jsonb_typeof(rnd->'matches')<>'array' or jsonb_typeof(rnd->'fixtures')<>'array' or jsonb_array_length(rnd->'matches')>8 then raise exception 'Invalid Knock Out test plan'; end if;
      insert into public.cup_v2_rounds(competition_id,tournament,round_key,round_order,fpl_gameweek) values(cid,'knockout','knockout_'||(rnd->>'round'),(rnd->>'round')::integer,(rnd->>'gameweek')::integer) returning id into rid;
      for fixture in select value from jsonb_array_elements(rnd->'fixtures') loop
        insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(cid,rid,(fixture #>> '{}')::integer);
      end loop;
      match_number:=0;
      for match_item in select value from jsonb_array_elements(rnd->'matches') loop
        match_number:=match_number+1; hid:=null; aid:=null;
        if nullif(match_item->>'homeId','') is not null then select id into strict hid from public.cup_v2_entries where competition_id=cid and squad_id=(match_item->>'homeId')::uuid; end if;
        if nullif(match_item->>'awayId','') is not null then select id into strict aid from public.cup_v2_entries where competition_id=cid and squad_id=(match_item->>'awayId')::uuid; end if;
        insert into public.cup_v2_matches(competition_id,round_id,match_number,home_entry_id,away_entry_id,home_placeholder,away_placeholder) values(cid,rid,match_number,hid,aid,match_item->>'homeText',match_item->>'awayText') returning id into mid;
        if hid is not null and aid is not null then
          insert into public.cup_v2_score_snapshots(competition_id,match_id,home_points,away_points,source) values(cid,mid,(match_item->>'homePoints')::integer,(match_item->>'awayPoints')::integer,'rollback-only test');
        end if;
      end loop;
    end loop;
    insert into public.cup_v2_audit_log(competition_id,actor_id,action) values(cid,p_actor,'rollback-only test');
    summary:=jsonb_build_object('rolledBack',true,'groups',(select count(*) from public.cup_v2_groups where competition_id=cid),'entries',(select count(*) from public.cup_v2_entries where competition_id=cid),'rounds',(select count(*) from public.cup_v2_rounds where competition_id=cid),'matches',(select count(*) from public.cup_v2_matches where competition_id=cid),'scoreSnapshots',(select count(*) from public.cup_v2_score_snapshots where competition_id=cid),'fixtureAssignments',(select count(*) from public.cup_v2_round_fpl_fixtures where competition_id=cid),'auditEntries',(select count(*) from public.cup_v2_audit_log where competition_id=cid));
    raise exception 'Rollback test records' using errcode='ZX001';
  exception when sqlstate 'ZX001' then
    return summary;
  end;
end $function$;
revoke all on function public.cup_v2_test_draft(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cup_v2_test_draft(uuid,uuid,jsonb) to service_role;
