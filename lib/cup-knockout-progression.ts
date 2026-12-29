/** Qualification for the 2026/27 group cups after the group stage. */
export type CupQualifier = { squadId: string };
export type CupPlayoffResult = {
  homeSquadId: string;
  awaySquadId: string;
  homePoints: number;
  awayPoints: number;
  complete: boolean;
};

export type CupKnockoutProgression =
  | { stage: 'awaiting-group-results' }
  | { stage: 'playoff'; homeSquadId: string; awaySquadId: string; finalistSquadId: string }
  | { stage: 'awaiting-playoff-result'; finalistSquadId: string }
  | { stage: 'final'; homeSquadId: string; awaySquadId: string };

/**
 * Standings must be final and already sorted by the competition's ranking rules.
 * Second place advances if the playoff is drawn.
 */
export function cupKnockoutProgression(
  standings: CupQualifier[],
  groupComplete: boolean,
  playoff?: CupPlayoffResult,
): CupKnockoutProgression {
  if (!groupComplete || standings.length < 2) return { stage: 'awaiting-group-results' };
  const [first, second, third] = standings;
  if (standings.length < 5) {
    return { stage: 'final', homeSquadId: first.squadId, awaySquadId: second.squadId };
  }
  if (!playoff) {
    return { stage: 'playoff', homeSquadId: second.squadId, awaySquadId: third.squadId, finalistSquadId: first.squadId };
  }
  if (!playoff.complete || playoff.homeSquadId !== second.squadId || playoff.awaySquadId !== third.squadId) {
    return { stage: 'awaiting-playoff-result', finalistSquadId: first.squadId };
  }
  return {
    stage: 'final',
    homeSquadId: first.squadId,
    awaySquadId: playoff.homePoints >= playoff.awayPoints ? second.squadId : third.squadId,
  };
}
