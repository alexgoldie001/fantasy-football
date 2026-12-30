/** A proposed cup date set, calculated from the latest FPL fixture list. */
export type CupDateFixture={id:number;homeId:number;awayId:number;kickoff:string|null;started?:boolean};
export type CupDateSet={firstDate:string;lastDate:string;fixtureIds:number[]};

const londonDate=(iso:string)=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(iso));const get=(type:string)=>parts.find(p=>p.type===type)?.value;return `${get('year')}-${get('month')}-${get('day')}`;};
const dayNumber=(date:string)=>Date.parse(`${date}T00:00:00Z`)/86400000;

/** Validate an explicit selection against the latest fixtures, not stale labels. */
export function validateCupDateSet(ids:number[],fixtures:CupDateFixture[],now=Date.now()):CupDateSet {
  if(ids.length!==10 || new Set(ids).size!==10) throw new Error('Choose exactly 10 different fixtures.');
  const byId=new Map(fixtures.map(f=>[f.id,f]));
  if(byId.size!==fixtures.length) throw new Error('The fixture list contains duplicate IDs.');
  const matches=ids.map(id=>byId.get(id));
  if(matches.some(f=>!f || !f.kickoff || !Number.isFinite(Date.parse(f.kickoff)) || f.started || Date.parse(f.kickoff)<=now)) throw new Error('A selected fixture is missing, undated or has started. Refresh the fixture list.');
  const selected=matches as CupDateFixture[];
  if(new Set(selected.flatMap(f=>[f.homeId,f.awayId])).size!==20) throw new Error('Each club must appear exactly once.');
  const dates=selected.map(f=>londonDate(f.kickoff!)).sort();
  return {firstDate:dates[0],lastDate:dates[9],fixtureIds:[...ids].sort((a,b)=>a-b)};
}

/**
 * Find complete, non-overlapping-by-club sets within up to seven London calendar
 * days. Include every fixture in the window: never hide a conflicting match to
 * manufacture a full set. These are suggestions, not saved cup assignments.
 */
export function suggestCupDateSets(fixtures:CupDateFixture[],now=Date.now()):CupDateSet[] {
  const dated=fixtures.filter(f=>f.kickoff && Number.isFinite(Date.parse(f.kickoff)) && Date.parse(f.kickoff)>now && !f.started)
    .map(f=>({...f,date:londonDate(f.kickoff!)}));
  const days=[...new Set(dated.map(f=>f.date))].sort();
  const result:CupDateSet[]=[];
  for(let i=0;i<days.length;i++) for(let j=i;j<days.length && dayNumber(days[j])-dayNumber(days[i])<=6;j++) {
    const matches=dated.filter(f=>f.date>=days[i]&&f.date<=days[j]);
    const clubs=matches.flatMap(f=>[f.homeId,f.awayId]);
    if(matches.length===10 && new Set(clubs).size===20 && new Set(matches.map(f=>f.id)).size===10)
      result.push({firstDate:days[i],lastDate:days[j],fixtureIds:matches.map(f=>f.id).sort((a,b)=>a-b)});
  }
  return result;
}
