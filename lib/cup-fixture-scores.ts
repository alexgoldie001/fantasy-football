import type { CustomScoreStat } from '@/lib/custom-score-stats';
import type { CupMembership } from '@/lib/cup-preview-scores';

type CupFixture = { id:number; started:boolean; finished:boolean; statsFinal:boolean };
type CupScore = { status:'scheduled'|'provisional'|'complete'|'unavailable'; totals:Record<string,number>; reason?:string };

/**
 * Score the explicitly assigned fixture IDs, never an inferred date interval.
 * Callers must verify that the last successful stats refresh covers every
 * assigned fixture before passing verifiedFixtureIds. The match cannot be
 * marked complete merely because the FPL deadline or a calendar date passed.
 */
export function scoreCupRound(input:{fixtureIds:number[];fixtures:CupFixture[];verifiedFixtureIds:number[];stats:CustomScoreStat[];memberships:CupMembership[];squadIds:string[]}):CupScore {
  const ids=new Set(input.fixtureIds);
  if (!ids.size || ids.size!==input.fixtureIds.length) return {status:'unavailable',totals:{},reason:'Round fixture IDs are empty or duplicated.'};
  const fixtures=new Map(input.fixtures.map(f=>[f.id,f]));
  if ([...ids].some(id=>!fixtures.has(id))) return {status:'unavailable',totals:{},reason:'A round fixture is missing from the verified fixture list.'};
  const selected=[...ids].map(id=>fixtures.get(id)!);
  const verified=new Set(input.verifiedFixtureIds);
  if (selected.some(f=>f.started&&!verified.has(f.id))) return {status:'unavailable',totals:{},reason:'Player statistics are not verified for every started fixture.'};
  const squadSet=new Set(input.squadIds);
  const totals:Record<string,number>=Object.fromEntries(input.squadIds.map(id=>[id,0]));
  const memberships=new Map<number,CupMembership[]>();
  for (const row of input.memberships) memberships.set(row.fpl_id,[...(memberships.get(row.fpl_id)||[]),row]);
  const seen=new Set<string>();
  for (const stat of input.stats) {
    if (!ids.has(stat.fixture_id) || !fixtures.get(stat.fixture_id)?.started) continue;
    const key=`${stat.fixture_id}:${stat.fpl_id}`;
    if (seen.has(key)) return {status:'unavailable',totals:{},reason:'Duplicate player statistics for a fixture.'};
    seen.add(key);
    const kickoff=Date.parse(stat.kickoff_at);
    if (!Number.isFinite(kickoff) || !Number.isFinite(stat.points)) return {status:'unavailable',totals:{},reason:'Player statistics are invalid.'};
    const owners=(memberships.get(stat.fpl_id)||[]).filter(m=>Date.parse(m.acquired_at)<=kickoff&&(!m.released_at||Date.parse(m.released_at)>kickoff));
    if (owners.length>1) return {status:'unavailable',totals:{},reason:'Player ownership overlaps at kickoff.'};
    if (owners[0] && squadSet.has(owners[0].squad_id)) totals[owners[0].squad_id]+=stat.points;
  }
  if (selected.every(f=>!f.started)) return {status:'scheduled',totals};
  return {status:selected.every(f=>f.finished&&f.statsFinal&&verified.has(f.id))?'complete':'provisional',totals};
}
