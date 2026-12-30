import { generateCupGroupMatches, seedCupGroups } from '@/lib/cup-group-fixtures';
import { rankCupGroup, resolveCupGroupQualifiers } from '@/lib/cup-group-standings';
import { resolveCupMatch } from '@/lib/cup-match-progression';

type Manager={id:string;manager:string};
type Draw={ties:Manager[][];quarters:string[]};

/** Builds a strictly temporary integration-test plan, not a live schedule. */
export function buildCupDryRunPlan(managers:Manager[],draw:Draw,gameweek:number,fixtureIds:number[],scores:Record<string,number>) {
  if (managers.length!==13 || !Number.isInteger(gameweek) || gameweek<1 || gameweek>38 || fixtureIds.length!==10 || new Set(fixtureIds).size!==10) throw new Error('The test requires 13 managers and ten distinct fixtures.');
  if (!draw || draw.ties.length!==5 || draw.quarters.length!==8 || draw.ties.some(tie=>tie.length!==2)) throw new Error('A saved 13-manager Knock Out draw is required.');
  const ids=new Set(managers.map(m=>m.id));
  const opening=draw.ties.flat();
  if (new Set(opening.map(m=>m.id)).size!==10 || opening.some(m=>!ids.has(m.id))) throw new Error('The saved Knock Out draw does not match the current managers.');
  const groups=seedCupGroups(managers.map(m=>m.id));
  const matches=generateCupGroupMatches(groups).map(match=>({...match,homePoints:scores[match.homeId]||0,awayPoints:scores[match.awayId]||0}));
  const rounds=Array.from({length:6},(_,i)=>({round:i+1,gameweek,fixtures:fixtureIds}));
  const matchSlot=(slot:string) => {
    if (/^Winner of match [1-5]$/.test(slot)) return {homeText:slot};
    if (!slot.endsWith(' · bye')) throw new Error('Invalid Knock Out quarter-final slot.');
    const name=slot.slice(0,-6);
    const options=managers.filter(m=>m.manager===name && !opening.some(o=>o.id===m.id));
    if (options.length!==1) throw new Error('A Knock Out bye could not be matched uniquely.');
    return {homeId:options[0].id,homeText:name};
  };
  const openingSlots=draw.ties.map(tie=>({homeId:tie[0].id,awayId:tie[1].id,homePoints:scores[tie[0].id]||0,awayPoints:scores[tie[1].id]||0}));
  const quarters=Array.from({length:4},(_,i)=>{
    const a=matchSlot(draw.quarters[i*2]), b=matchSlot(draw.quarters[i*2+1]);
    return {...a,awayId:b.homeId,awayText:b.homeText};
  });
  const semis=Array.from({length:2},(_,i)=>({homeText:`Winner of quarter-final ${i*2+1}`,awayText:`Winner of quarter-final ${i*2+2}`}));
  const knockout=[openingSlots,quarters,semis,[{homeText:'Winner of semi-final 1',awayText:'Winner of semi-final 2'}]].map((slots,i)=>({round:i+1,gameweek,fixtures:fixtureIds,matches:slots}));
  const standings=groups.map(group=>{
    const results=matches.filter(m=>m.group===group.name).map(m=>({...m,complete:true}));
    const table=rankCupGroup(group.entries.map(id=>({id})),results);
    return {name:group.name,table,qualification:resolveCupGroupQualifiers(table,true).status};
  });
  // Fixed synthetic tie verifies the safety behaviour without changing results.
  const synthetic={homeId:'second',awayId:'third',homePoints:1,awayPoints:1,complete:true};
  const knockoutTie=resolveCupMatch(synthetic,'knockout',undefined,{second:3,third:8});
  const ruleChecks={playoff:resolveCupMatch(synthetic,'group-playoff','second').status,knockoutDraw:knockoutTie.status,knockoutWinner:knockoutTie.status==='decided'?knockoutTie.winner:null};
  return {groups,rounds,matches,knockout,standings,ruleChecks};
}
