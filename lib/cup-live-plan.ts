import { generateCupGroupMatches, seedCupGroups } from '@/lib/cup-group-fixtures';
import { validateCupDateSet } from '@/lib/cup-date-sets';

type Manager={id:string;manager:string};
type Draw={ties:Manager[][];quarters:string[]};
export type CupSchedule={groups:number[];playoff:number;final:number;knockout:number[]};
type Fixture={id:number;event:number|null;team_h:number;team_a:number;kickoff_time:string|null;started:boolean};

/** Build a complete publication plan without writing to the league or cup tables. */
export function buildCupLivePlan(managers:Manager[], draw:Draw, schedule:CupSchedule, fixtures:Fixture[], now=Date.now(), fixtureSets?:Record<string,number[]>) {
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
  if (weeks.some(w=>!Number.isInteger(w)||w<1||w>38) || (!fixtureSets && (schedule.groups.some((w,i)=>i>0&&w<=schedule.groups[i-1]) || schedule.knockout.some((w,i)=>i>0&&w<=schedule.knockout[i-1]) || schedule.playoff<=schedule.groups[4] || schedule.playoff>=schedule.final || schedule.final<=schedule.groups[5]))) throw new Error('Cup rounds must be in the correct order.');
  const assigned=(week:number)=>{
    const list=fixtures.filter(f=>f.event===week);
    if (list.length>30 || new Set(list.map(f=>f.id)).size!==list.length) throw new Error(`GW${week} has an invalid fixture list.`);
    if (list.some(f=>f.started || (f.kickoff_time && (!Number.isFinite(Date.parse(f.kickoff_time)) || Date.parse(f.kickoff_time)<=now)))) throw new Error(`GW${week} has started or has an invalid kickoff.`);
    return list.map(f=>f.id);
  };
  const groups=seedCupGroups(managers.map(m=>m.id));
  const groupMatches=generateCupGroupMatches(groups);
  const selected=(label:string,week:number)=>{
    if(!fixtureSets)return {gameweek:week,fixtures:assigned(week),first:'',last:''};
    const ids=fixtureSets[label];if(!Array.isArray(ids))throw new Error(`Choose a date period for ${label}.`);
    const result=validateCupDateSet(ids,fixtures.map(f=>({id:f.id,homeId:f.team_h,awayId:f.team_a,kickoff:f.kickoff_time,started:f.started})),now);
    const events=fixtures.filter(f=>ids.includes(f.id)).map(f=>f.event);
    if(events.some(e=>!Number.isInteger(e)||!e))throw new Error(`${label} has fixtures without an FPL gameweek.`);
    return {gameweek:Math.max(...events as number[]),fixtures:result.fixtureIds,first:result.firstDate,last:result.lastDate};
  };
  const groupDates=schedule.groups.map((w,i)=>selected(`Group round ${i+1} · all three cups`,w));
  const playoff=selected('2nd v 3rd playoffs · all qualifying cups',schedule.playoff),final=selected('Cup finals · all three cups',schedule.final);
  const koDates=schedule.knockout.map((w,i)=>selected(`Knock Out · ${['Opening round','Quarter-finals','Semi-finals','Final'][i]}`,w));
  if(fixtureSets){const ordered=(list:typeof groupDates)=>list.every((s,i)=>!i||list[i-1].last<s.first);if(!ordered(groupDates)||!ordered(koDates)||groupDates[4].last>=playoff.first||playoff.last>=final.first||groupDates[5].last>=final.first)throw new Error('Cup date periods must be in order and must not overlap within the same competition.');}
  const rounds=[...groupDates.map((s,i)=>({tournament:'group_cups',key:`group-${i+1}`,order:i+1,gameweek:s.gameweek,fixtures:s.fixtures})),{tournament:'group_cups',key:'playoff',order:7,gameweek:playoff.gameweek,fixtures:playoff.fixtures},{tournament:'group_cups',key:'final',order:8,gameweek:final.gameweek,fixtures:final.fixtures},...koDates.map((s,i)=>({tournament:'knockout',key:['opening','quarter','semi','final'][i],order:i+1,gameweek:s.gameweek,fixtures:s.fixtures}))];
  const knockout=[draw.ties.map(t=>({home:{squadId:t[0].id},away:{squadId:t[1].id}})),Array.from({length:4},(_,i)=>({home:slots[i*2],away:slots[i*2+1]})),Array.from({length:2},(_,i)=>({home:{placeholder:`Winner of quarter-final ${i*2+1}`},away:{placeholder:`Winner of quarter-final ${i*2+2}`}})),[{home:{placeholder:'Winner of semi-final 1'},away:{placeholder:'Winner of semi-final 2'}}]];
  return {groups,groupMatches,rounds,knockout};
}
