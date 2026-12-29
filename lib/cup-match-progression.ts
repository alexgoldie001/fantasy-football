type Result = { homeId:string; awayId:string; homePoints:number; awayPoints:number; complete:boolean };

/** A Knock Out tie is intentionally left undecided until its rule is agreed. */
export function resolveCupMatch(result:Result, kind:'group-playoff'|'knockout', secondPlaceId?:string) {
  if (!result.complete) return {status:'awaiting-result' as const};
  if (result.homeId===result.awayId || !Number.isFinite(result.homePoints) || !Number.isFinite(result.awayPoints)) throw new Error('Invalid cup result');
  if (result.homePoints!==result.awayPoints) return {status:'decided' as const,winner:result.homePoints>result.awayPoints?result.homeId:result.awayId};
  if (kind==='knockout') return {status:'awaiting-knockout-tiebreak' as const};
  if (!secondPlaceId || (secondPlaceId!==result.homeId && secondPlaceId!==result.awayId)) throw new Error('The second-place manager is required for a drawn playoff');
  return {status:'decided' as const,winner:secondPlaceId};
}
