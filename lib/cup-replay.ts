import { resolveCupFinal } from '@/lib/cup-match-progression';

type FinalResult={homeId:string;awayId:string;homePoints:number;awayPoints:number;complete:boolean};
type ReplayFixture={id:number;event:number|null;team_h:number;team_a:number;kickoff_time:string|null;started:boolean};

/** A replay is proposed for the immediately following FPL gameweek. */
export function defaultCupReplayGameweek(finalGameweek:number):number|null {
  if (!Number.isInteger(finalGameweek) || finalGameweek<1 || finalGameweek>38) throw new Error('Invalid final gameweek.');
  return finalGameweek<38 ? finalGameweek+1 : null;
}

/** Validate the exceptional, auditable offline decision after a GW38 draw. */
export function recordCupFinalCoinToss(result:FinalResult, finalGameweek:number, winnerId:string, adminId:string) {
  if (finalGameweek!==38 || resolveCupFinal(result).status!=='replay-required') throw new Error('A coin toss is only available after a completed, drawn gameweek 38 final.');
  if (!adminId) throw new Error('An administrator is required.');
  if (winnerId!==result.homeId && winnerId!==result.awayId) throw new Error('The coin-toss winner must be a finalist.');
  return {winnerId,adminId,method:'offline_coin_toss' as const};
}

/** Prepare the admin's review; this does not schedule or publish a replay. */
export function reviewCupReplay(result:FinalResult, originalGameweek:number, proposedGameweek:number, fixtures:ReplayFixture[], now=Date.now()) {
  if (resolveCupFinal(result).status!=='replay-required') throw new Error('A replay is available only after a completed, drawn final.');
  if (!Number.isInteger(originalGameweek) || originalGameweek<1 || originalGameweek>38 || !Number.isInteger(proposedGameweek) || proposedGameweek<=originalGameweek || proposedGameweek>38) throw new Error('Choose a gameweek after the final.');
  const matches=fixtures.filter(f=>f.event===proposedGameweek);
  if (new Set(matches.map(f=>f.id)).size!==matches.length) throw new Error('The fixture list contains duplicates.');
  const started=matches.some(f=>f.started || (f.kickoff_time && Date.parse(f.kickoff_time)<=now));
  if (started) throw new Error('A replay cannot be scheduled in a gameweek that has started.');
  const warnings:string[]=[];
  if (matches.length!==10 || new Set(matches.flatMap(f=>[f.team_h,f.team_a])).size!==20) warnings.push('This gameweek does not currently contain one fixture for each Premier League club.');
  if (matches.some(f=>!f.kickoff_time || !Number.isFinite(Date.parse(f.kickoff_time)))) warnings.push('One or more kickoff dates are unconfirmed.');
  if (!matches.length) warnings.push('No Premier League fixtures are currently assigned to this gameweek.');
  return {gameweek:proposedGameweek,matches,warnings};
}
