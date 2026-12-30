import { rankCupGroup, resolveCupGroupQualifiers, type GroupMatch } from '@/lib/cup-group-standings';
import { resolveCupFinal, resolveCupMatch } from '@/lib/cup-match-progression';

type Result = { homeId:string; awayId:string; homePoints:number; awayPoints:number; complete:boolean };
type Slot = { entryId?:string; label:string };
type KnockoutMatch = { home:Slot; away:Slot; result?:Result; leaguePositions?:Record<string,number> };

/**
 * Calculate qualification from confirmed results only. In particular, the
 * first-place finalist is known as soon as the group has finished, even when
 * the second-place playoff has not yet been played.
 */
export function groupProgression(entryIds:string[], results:GroupMatch[], expectedFixtures:{homeId:string;awayId:string}[], playoff?:Result) {
  if (entryIds.length < 2 || new Set(entryIds).size !== entryIds.length || !expectedFixtures.length) throw new Error('Invalid group.');
  const members=new Set(entryIds);
  const key=(r:{homeId:string;awayId:string})=>`${r.homeId}\u0000${r.awayId}`;
  const expected=new Set(expectedFixtures.map(key));
  if (expected.size!==expectedFixtures.length || expectedFixtures.some(r=>!members.has(r.homeId)||!members.has(r.awayId)||r.homeId===r.awayId) || results.length>expected.size || new Set(results.map(key)).size!==results.length || results.some(r=>!expected.has(key(r)))) throw new Error('Invalid group matches.');
  const standings=rankCupGroup(entryIds.map(id=>({id})),results);
  const qualification=resolveCupGroupQualifiers(standings,results.length===expected.size && results.every(r=>r.complete));
  if (qualification.status==='final') return {standings,qualification,final:{homeId:qualification.first,awayId:qualification.second}};
  if (qualification.status!=='playoff') return {standings,qualification,final:null};
  let opponent:string|undefined;
  if (playoff) {
    if (playoff.homeId!==qualification.second || playoff.awayId!==qualification.third) throw new Error('Playoff participants do not match the group standings.');
    const decision=resolveCupMatch(playoff,'group-playoff',qualification.second);
    if (decision.status==='decided') opponent=decision.winner;
  }
  return {standings,qualification,final:{homeId:qualification.finalist,awayId:opponent}};
}

/**
 * Resolve a knockout match only if the result belongs to the actual pair.
 * A tied result must have the pre-round league positions; missing snapshots
 * stop progression rather than inventing an opponent or a winner.
 */
export function knockoutWinner(match:KnockoutMatch, isFinal=false) {
  const {home,away,result}=match;
  if (!home.entryId || !away.entryId || !result) return {status:'awaiting-result' as const};
  if (result.homeId!==home.entryId || result.awayId!==away.entryId) throw new Error('Result participants do not match the fixture.');
  return isFinal ? resolveCupFinal(result) : resolveCupMatch(result,'knockout',undefined,match.leaguePositions);
}

/** Build the next round without losing known winners or guessing pending ones. */
export function nextKnockoutRound(matches:KnockoutMatch[], roundName:string):KnockoutMatch[] {
  if (!matches.length || matches.length%2) throw new Error('A knockout round must have an even number of matches.');
  const slots=matches.map((match,i):Slot=>{
    const decision=knockoutWinner(match);
    return decision.status==='decided' ? {entryId:decision.winner,label:`Winner of ${roundName} ${i+1}`} : {label:`Winner of ${roundName} ${i+1}`};
  });
  return Array.from({length:slots.length/2},(_,i)=>({home:slots[i*2],away:slots[i*2+1]}));
}
