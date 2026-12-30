import { applyFixtureStatOverrides } from '@/lib/fpl-stat-overrides';

type Explain={fixture:number;stats?:Array<{identifier:string;value:number}>};
type Element={id:number;stats?:Record<string,unknown>;explain?:Explain[]};
type Stored={fixture_id:number;fpl_id:number;raw?:{stats?:Array<{identifier?:string;value?:number}>}|null};
const identifiers=['minutes','starts','goals_scored','assists','red_cards','yellow_cards','penalties_missed','own_goals','saves','penalties_saved','goals_conceded','tackles'];

/**
 * Verify stored scoring inputs against a successful FPL event response.
 * Gameweek totals cannot safely be split between multiple fixtures, so those
 * players remain unverified until a reliable per-fixture source is available.
 * Missing player rows or stale values never count as a verified zero.
 */
export function verifyCupFixtureStats(fixtureIds:number[], elements:Element[], stored:Stored[], playerIds:number[]) {
  const fixtures=new Set(fixtureIds), players=new Set(playerIds);
  if (!fixtures.size || fixtures.size!==fixtureIds.length || players.size!==playerIds.length || !Array.isArray(elements)) throw new Error('Invalid verification input.');
  const byPlayer=new Map(elements.map(element=>[element.id,element]));
  if (byPlayer.size!==elements.length) throw new Error('Duplicate FPL player data.');
  const rows=new Map<string,Stored>();
  for (const row of stored) {
    const key=`${row.fpl_id}:${row.fixture_id}`;
    if (rows.has(key)) throw new Error('Duplicate saved player fixture.');
    rows.set(key,row);
  }
  const issues:string[]=[];
  for (const playerId of players) {
    const element=byPlayer.get(playerId);
    if (!element || !Array.isArray(element.explain) || !element.stats || identifiers.some(name=>element.stats?.[name]===undefined)) {issues.push(`Missing FPL data for player ${playerId}.`);continue;}
    const relevant=element.explain.filter(explain=>fixtures.has(explain.fixture));
    if (relevant.length>1 || (relevant.length && element.explain.length>1)) {issues.push(`Player ${playerId} has multiple fixtures in this gameweek.`);continue;}
    for (const explain of relevant) {
      const row=rows.get(`${playerId}:${explain.fixture}`);
      if (!row || !row.raw?.stats) {issues.push(`Missing saved statistics for player ${playerId}, fixture ${explain.fixture}.`);continue;}
      const expected=new Map<string,{identifier:string;value:number}>();
      for (const name of identifiers) {
        const value=Number(element.stats[name] ?? 0);
        if (!Number.isFinite(value)) throw new Error('Invalid FPL statistic.');
        expected.set(name,{identifier:name,value});
      }
      applyFixtureStatOverrides(playerId,explain.fixture,expected);
      const actual=new Map(row.raw.stats.filter(stat=>stat.identifier).map(stat=>[stat.identifier!,Number(stat.value ?? 0)]));
      for (const [name,stat] of expected) if (!actual.has(name) || actual.get(name)!==stat.value) {issues.push(`Out-of-date ${name} for player ${playerId}, fixture ${explain.fixture}.`);break;}
    }
  }
  return {verified:issues.length===0,issues};
}
