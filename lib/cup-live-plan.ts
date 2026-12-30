import { generateCupGroupMatches, seedCupGroups } from '@/lib/cup-group-fixtures';

type Manager={id:string;manager:string};
type Draw={ties:Manager[][];quarters:string[]};
export type CupSchedule={groups:number[];playoff:number;final:number;knockout:number[]};
type Fixture={id:number;event:number|null;team_h:number;team_a:number;kickoff_time:string|null;started:boolean};

/** Build a complete publication plan without writing to the league or cup tables. */
export function buildCupLivePlan(managers:Manager[], draw:Draw, schedule:CupSchedule, fixtures:Fixture[], now=Date.now()) {
  if (managers.length!==13 || new Set(managers.map(m=>m.id)).size!==13) throw new Error('The current draw requires 13 distinct managers.');
  if (!draw || !Array.isArray(draw.ties) || draw.ties.length!==5 || draw.ties.some(t=>!Array.isArray(t)||t.length!==2) || !Array.isArray(draw.quarters) || draw.quarters.length!==8) throw new Error('The saved Knock Out draw is invalid.');
  const members=new Set(managers.map(m=>m.id));
  const opening=draw.ties.flat();
  if (new Set(opening.map(m=>m.id)).size!==10 || opening.some(m=>!members.has(m.id))) throw new Error('The Knock Out draw no longer matches the league.');
  const matchLabels=draw.quarters.filter(s=>/^Winner of match [1-5]$/.test(s));
  if (matchLabels.length!==5 || new Set(matchLabels).size!==5) throw new Error('Each opening-round winner must appear once in the draw.');
  const byes=new Set<string>();
  const slot=(value:string) => {
    if (/^Winner of match [1-5]$/.test(value)) return {placeholder:value};
    if (!value.endsWith(' · bye')) throw new Error('Invalid quarter-final slot.');
    const candidates=managers.filter(m=>m.manager===value.slice(0,-6) && !opening.some(o=>o.id===m.id));
    if (candidates.length!==1 || byes.has(candidates[0].id)) throw new Error('The saved bye is ambiguous or duplicated.');
    byes.add(candidates[0].id);
    return {squadId:candidates[0].id};
  };
  const slots=draw.quarters.map(slot);
  if (byes.size!==3) throw new Error('Three distinct byes are required.');
  if (!schedule || !Array.isArray(schedule.groups) || schedule.groups.length!==6 || !Array.isArray(schedule.knockout) || schedule.knockout.length!==4) throw new Error('The cup schedule is incomplete.');
  const weeks=[...schedule.groups,schedule.playoff,schedule.final,...schedule.knockout];
  if (weeks.some(w=>!Number.isInteger(w)||w<1||w>38) || schedule.groups.some((w,i)=>i>0&&w<=schedule.groups[i-1]) || schedule.knockout.some((w,i)=>i>0&&w<=schedule.knockout[i-1]) || schedule.playoff<=schedule.groups[4] || schedule.playoff>=schedule.final || schedule.final<=schedule.groups[5]) throw new Error('Cup rounds must be in the correct order.');
  const assigned=(week:number)=>{
    const list=fixtures.filter(f=>f.event===week);
    if (list.length>30 || new Set(list.map(f=>f.id)).size!==list.length) throw new Error(`GW${week} has an invalid fixture list.`);
    if (list.some(f=>f.started || (f.kickoff_time && (!Number.isFinite(Date.parse(f.kickoff_time)) || Date.parse(f.kickoff_time)<=now)))) throw new Error(`GW${week} has started or has an invalid kickoff.`);
    return list.map(f=>f.id);
  };
  const groups=seedCupGroups(managers.map(m=>m.id));
  const groupMatches=generateCupGroupMatches(groups);
  const rounds=[...schedule.groups.map((gameweek,i)=>({tournament:'group_cups',key:`group-${i+1}`,order:i+1,gameweek,fixtures:assigned(gameweek)})),{tournament:'group_cups',key:'playoff',order:7,gameweek:schedule.playoff,fixtures:assigned(schedule.playoff)},{tournament:'group_cups',key:'final',order:8,gameweek:schedule.final,fixtures:assigned(schedule.final)},...schedule.knockout.map((gameweek,i)=>({tournament:'knockout',key:['opening','quarter','semi','final'][i],order:i+1,gameweek,fixtures:assigned(gameweek)}))];
  const knockout=[draw.ties.map(t=>({home:{squadId:t[0].id},away:{squadId:t[1].id}})),Array.from({length:4},(_,i)=>({home:slots[i*2],away:slots[i*2+1]})),Array.from({length:2},(_,i)=>({home:{placeholder:`Winner of quarter-final ${i*2+1}`},away:{placeholder:`Winner of quarter-final ${i*2+2}`}})),[{home:{placeholder:'Winner of semi-final 1'},away:{placeholder:'Winner of semi-final 2'}}]];
  return {groups,groupMatches,rounds,knockout};
}
