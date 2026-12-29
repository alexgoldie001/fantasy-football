import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';

export async function GET(request:NextRequest) {
  const admin = await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'}, {status:403});
  try {
    const [bootstrapResponse, fixturesResponse] = await Promise.all([
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/', {cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/fixtures/', {cache:'no-store'}),
    ]);
    if (!bootstrapResponse.ok || !fixturesResponse.ok) throw new Error('FPL unavailable');
    const [bootstrap, fixtures] = await Promise.all([bootstrapResponse.json(), fixturesResponse.json()]);
    if (!Array.isArray(bootstrap.events) || !Array.isArray(bootstrap.teams) || !Array.isArray(fixtures) || !String(bootstrap.events[0]?.deadline_time || '').startsWith('2026')) throw new Error('FPL season cannot be verified');
    const clubs = new Map<number,string>(bootstrap.teams.map((team:{id:number;name:string}) => [team.id,team.name]));
    const weeks = bootstrap.events.map((event:{id:number;deadline_time:string}) => {
      const matches = fixtures.filter((f:{event:number}) => f.event === event.id);
      const participants:number[] = matches.flatMap((f:{team_h:number;team_a:number}) => [f.team_h,f.team_a]);
      return {
        id:event.id, deadline:event.deadline_time,
        completeSet:matches.length === 10 && participants.length === 20 && new Set(participants).size === 20 && matches.every((f:{kickoff_time:string|null}) => Boolean(f.kickoff_time)),
        matches:matches.map((f:{id:number;team_h:number;team_a:number;kickoff_time:string|null}) => ({id:f.id,home:clubs.get(f.team_h) || 'Unknown club',away:clubs.get(f.team_a) || 'Unknown club',kickoff:f.kickoff_time})),
      };
    });
    return NextResponse.json({weeks}, {headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({error:'Current-season FPL fixtures could not be verified.'}, {status:503});
  }
}
