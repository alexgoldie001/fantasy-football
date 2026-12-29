export type GroupEntry = { id:string };
export type GroupMatch = { homeId:string; awayId:string; homePoints:number; awayPoints:number; complete:boolean };
export type GroupStanding = { id:string; played:number; wins:number; draws:number; losses:number; for:number; against:number; points:number; position:number; tied:boolean };

type Total = Omit<GroupStanding, 'position' | 'tied'>;

function totals(ids:string[], matches:GroupMatch[]) {
  const included = new Set(ids);
  const rows = new Map<string,Total>(ids.map(id => [id,{id,played:0,wins:0,draws:0,losses:0,for:0,against:0,points:0}]));
  for (const match of matches) {
    if (!match.complete || !included.has(match.homeId) || !included.has(match.awayId)) continue;
    if (match.homeId === match.awayId || !Number.isFinite(match.homePoints) || !Number.isFinite(match.awayPoints)) throw new Error('Invalid completed cup result');
    const home=rows.get(match.homeId)!, away=rows.get(match.awayId)!;
    home.played++; away.played++;
    home.for+=match.homePoints; home.against+=match.awayPoints;
    away.for+=match.awayPoints; away.against+=match.homePoints;
    if (match.homePoints>match.awayPoints) {home.wins++;home.points+=3;away.losses++;}
    else if (match.awayPoints>match.homePoints) {away.wins++;away.points+=3;home.losses++;}
    else {home.draws++;away.draws++;home.points++;away.points++;}
  }
  return rows;
}

/**
 * Tie-breaks are applied once to the entire equal-points cohort. When a
 * multi-team mini-league separates some teams, the remaining teams do not
 * restart head-to-head. Exact ties remain visibly tied; no winner is invented.
 */
export function rankCupGroup(entries:GroupEntry[], matches:GroupMatch[]):GroupStanding[] {
  const ids=entries.map(e=>e.id);
  if (new Set(ids).size!==ids.length) throw new Error('Duplicate cup entry');
  const overall=totals(ids,matches);
  const cohorts=new Map<number,Total[]>();
  for (const row of overall.values()) cohorts.set(row.points,[...(cohorts.get(row.points)||[]),row]);
  const result:GroupStanding[]=[];
  for (const [,cohort] of [...cohorts.entries()].sort((a,b)=>b[0]-a[0])) {
    const mini=totals(cohort.map(r=>r.id),matches);
    const key=(r:Total) => cohort.length===1 ? [] : cohort.length===2
      ? [mini.get(r.id)!.points,r.for-r.against,r.for]
      : [mini.get(r.id)!.points,mini.get(r.id)!.for-mini.get(r.id)!.against,r.for-r.against,r.for];
    const compare=(a:Total,b:Total) => { const ak=key(a),bk=key(b);for(let i=0;i<ak.length;i++)if(ak[i]!==bk[i])return bk[i]-ak[i];return 0; };
    cohort.sort((a,b)=>compare(a,b)||a.id.localeCompare(b.id));
    for (let i=0;i<cohort.length;i++) {
      const tied=(i>0&&compare(cohort[i-1],cohort[i])===0)||(i<cohort.length-1&&compare(cohort[i],cohort[i+1])===0);
      const position=i>0&&compare(cohort[i-1],cohort[i])===0 ? result[result.length-1].position : result.length+1;
      result.push({...cohort[i],position,tied});
    }
  }
  return result;
}

/** Refuse to choose participants from incomplete or unresolved standings. */
export function resolveCupGroupQualifiers(standings:GroupStanding[], allGroupFixturesComplete:boolean) {
  if (!allGroupFixturesComplete) return {status:'awaiting-group-results' as const};
  const count=standings.length>=5?3:2;
  if (standings.length<count) return {status:'insufficient-entries' as const};
  if (standings.slice(0,count).some(row=>row.tied)) return {status:'unresolved-tie' as const};
  return standings.length>=5
    ? {status:'playoff' as const,finalist:standings[0].id,second:standings[1].id,third:standings[2].id}
    : {status:'final' as const,first:standings[0].id,second:standings[1].id};
}
