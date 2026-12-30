import { NextRequest, NextResponse } from 'next/server';
import { leagueMemberFromRequest } from '@/lib/api-auth';

export async function GET(request:NextRequest) {
  const member=await leagueMemberFromRequest(request);
  if(!member?.leagueId) return NextResponse.json({error:'League membership required.'},{status:403});
  try {
    const [bootstrapResponse,fixturesResponse]=await Promise.all([fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'})]);
    if(!bootstrapResponse.ok||!fixturesResponse.ok) throw new Error('FPL unavailable');
    const [bootstrap,fixtures]=await Promise.all([bootstrapResponse.json(),fixturesResponse.json()]);
    if(!Array.isArray(bootstrap.events)||!Array.isArray(bootstrap.teams)||!Array.isArray(fixtures)||!String(bootstrap.events[0]?.deadline_time||'').startsWith('2026')) throw new Error('Season unavailable');
    const clubs=new Map<number,string>(bootstrap.teams.map((t:{id:number;name:string})=>[t.id,t.name]));
    const weeks=bootstrap.events.map((e:{id:number})=>({id:e.id,matches:fixtures.filter((f:{event:number|null})=>f.event===e.id).map((f:{id:number;team_h:number;team_a:number;kickoff_time:string|null})=>({id:f.id,home:clubs.get(f.team_h)||'Unknown club',away:clubs.get(f.team_a)||'Unknown club',kickoff:f.kickoff_time}))}));
    return NextResponse.json({weeks},{headers:{'Cache-Control':'no-store'}});
  } catch {return NextResponse.json({error:'FPL fixtures are unavailable.'},{status:503});}
}
