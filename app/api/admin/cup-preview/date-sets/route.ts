import { NextRequest,NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { suggestCupDateSets } from '@/lib/cup-date-sets';

export async function GET(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if(!admin?.leagueId)return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const [a,b]=await Promise.all([fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'})]);
    if(!a.ok||!b.ok)throw new Error('Fixtures unavailable');
    const [fixtures,bootstrap]=await Promise.all([a.json(),b.json()]);
    if(!Array.isArray(fixtures)||!Array.isArray(bootstrap.teams)||!String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026'))throw new Error('Season unavailable');
    const names=new Map<number,string>(bootstrap.teams.map((t:{id:number;name:string})=>[t.id,t.name]));
    const data=fixtures.map((f:{id:number;team_h:number;team_a:number;kickoff_time:string|null;started:boolean;event:number|null})=>({id:f.id,homeId:f.team_h,awayId:f.team_a,kickoff:f.kickoff_time,started:f.started,event:f.event,home:names.get(f.team_h)||'Unknown',away:names.get(f.team_a)||'Unknown'}));
    const sets=suggestCupDateSets(data).map(set=>{const matches=set.fixtureIds.map(id=>data.find((f:{id:number})=>f.id===id)!);const counts=new Map<number,number>();for(const match of matches){for(const team of [match.homeId,match.awayId])counts.set(team,(counts.get(team)||0)+1);}return {...set,matches,missingTeams:[...names.entries()].filter(([id])=>!counts.has(id)).map(([,name])=>name),repeatTeams:[...counts.entries()].filter(([,count])=>count>1).map(([id])=>names.get(id)||'Unknown')};});
    return NextResponse.json({sets},{headers:{'Cache-Control':'no-store'}});
  }catch{return NextResponse.json({error:'Could not refresh the Premier League fixtures.'},{status:503});}
}
