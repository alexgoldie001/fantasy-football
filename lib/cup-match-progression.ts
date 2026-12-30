type Result = { homeId:string; awayId:string; homePoints:number; awayPoints:number; complete:boolean };

/** Knock Out ties use a verified, frozen league-position snapshot from before kickoff. */
export function resolveCupMatch(result:Result, kind:'group-playoff'|'knockout', secondPlaceId?:string, leaguePositions?:Record<string,number>) {
  if (!result.complete) return {status:'awaiting-result' as const};
  if (result.homeId===result.awayId || !Number.isFinite(result.homePoints) || !Number.isFinite(result.awayPoints)) throw new Error('Invalid cup result');
  if (result.homePoints!==result.awayPoints) return {status:'decided' as const,winner:result.homePoints>result.awayPoints?result.homeId:result.awayId};
  if (kind==='knockout') {
    const home=leaguePositions?.[result.homeId], away=leaguePositions?.[result.awayId];
    if (!Number.isInteger(home) || !Number.isInteger(away) || !home || !away || home<1 || away<1 || home===away) return {status:'awaiting-league-position' as const};
    return {status:'decided' as const,winner:home<away?result.homeId:result.awayId};
  }
  if (!secondPlaceId || (secondPlaceId!==result.homeId && secondPlaceId!==result.awayId)) throw new Error('The second-place manager is required for a drawn playoff');
  return {status:'decided' as const,winner:secondPlaceId};
}

/** A final remains undecided after a draw until a replay produces a winner. */
export function resolveCupFinal(result:Result) {
  if (!result.complete) return {status:'awaiting-result' as const};
  if (result.homeId===result.awayId || !Number.isFinite(result.homePoints) || !Number.isFinite(result.awayPoints)) throw new Error('Invalid cup result');
  if (result.homePoints===result.awayPoints) return {status:'replay-required' as const};
  return {status:'decided' as const,winner:result.homePoints>result.awayPoints?result.homeId:result.awayId};
}
