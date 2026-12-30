/** A proposed cup date set, calculated from the latest FPL fixture list. */
export type CupDateFixture={id:number;homeId:number;awayId:number;kickoff:string|null;started?:boolean;event?:number|null};
export type CupDateSet={firstDate:string;lastDate:string;fixtureIds:number[]};

const londonDate=(iso:string)=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(iso));const get=(type:string)=>parts.find(p=>p.type===type)?.value;return `${get('year')}-${get('month')}-${get('day')}`;};
const dayNumber=(date:string)=>Date.parse(`${date}T00:00:00Z`)/86400000;

/** Validate an explicit selection against the latest fixtures, not stale labels. */
export function validateCupDateSet(ids:number[],fixtures:CupDateFixture[],now=Date.now()):CupDateSet {
  if(!ids.length || ids.length>30 || new Set(ids).size!==ids.length) throw new Error('Choose between 1 and 30 different fixtures.');
  const byId=new Map(fixtures.map(f=>[f.id,f]));
  if(byId.size!==fixtures.length) throw new Error('The fixture list contains duplicate IDs.');
  const matches=ids.map(id=>byId.get(id));
  if(matches.some(f=>!f || !f.kickoff || !Number.isFinite(Date.parse(f.kickoff)) || f.started || Date.parse(f.kickoff)<=now)) throw new Error('A selected fixture is missing, undated or has started. Refresh the fixture list.');
  const selected=matches as CupDateFixture[];
  const dates=selected.map(f=>londonDate(f.kickoff!)).sort();
  return {firstDate:dates[0],lastDate:dates[dates.length-1],fixtureIds:[...ids].sort((a,b)=>a-b)};
}

/**
 * Suggest date windows, including incomplete and double-fixture rounds. Include
 * every fixture in each window. Also include FPL event groups, even when fewer
 * than nine matches remain scheduled. These are not saved cup assignments.
 */
export function suggestCupDateSets(fixtures:CupDateFixture[],now=Date.now()):CupDateSet[] {
  const dated=fixtures.filter(f=>f.kickoff && Number.isFinite(Date.parse(f.kickoff)) && Date.parse(f.kickoff)>now && !f.started)
    .map(f=>({...f,date:londonDate(f.kickoff!)}));
  const days=[...new Set(dated.map(f=>f.date))].sort();
  const result:CupDateSet[]=[];const seen=new Set<string>();
  const add=(matches:typeof dated)=>{if(!matches.length||matches.length>30)return;const ids=matches.map(f=>f.id).sort((a,b)=>a-b);const key=ids.join(',');if(new Set(ids).size!==ids.length||seen.has(key))return;seen.add(key);const dates=matches.map(f=>f.date).sort();result.push({firstDate:dates[0],lastDate:dates[dates.length-1],fixtureIds:ids});};
  for(let i=0;i<days.length;i++) for(let j=i;j<days.length && dayNumber(days[j])-dayNumber(days[i])<=6;j++) {
    const matches=dated.filter(f=>f.date>=days[i]&&f.date<=days[j]);
    if(matches.length>=9) add(matches);
  }
  const events=[...new Set(dated.map(f=>f.event).filter((e):e is number=>typeof e==='number'))];
  for(const event of events)add(dated.filter(f=>f.event===event));
  return result.sort((a,b)=>a.firstDate.localeCompare(b.firstDate)||a.lastDate.localeCompare(b.lastDate)||a.fixtureIds.length-b.fixtureIds.length);
}
