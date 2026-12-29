import type { CustomScoreStat } from '@/lib/custom-score-stats';

export type CupMembership = { squad_id:string; fpl_id:number; acquired_at:string; released_at:string|null };

/** Score by actual fixture identity and ownership at kickoff, matching the league. */
export function calculateCupPreviewScores(stats:CustomScoreStat[], memberships:CupMembership[], squadIds:string[], fixtures:{id:number;event:number|null;started:boolean}[]) {
  const official = new Map(fixtures.filter(f => f.event && f.started).map(f => [f.id, f.event as number]));
  const membershipsByPlayer = new Map<number,CupMembership[]>();
  for (const row of memberships) membershipsByPlayer.set(row.fpl_id,[...(membershipsByPlayer.get(row.fpl_id)||[]),row]);
  const squadSet = new Set(squadIds);
  const scores:Record<string,Record<string,number>> = {};
  const recorded = new Set<string>();
  const seen = new Set<string>();
  for (const stat of stats) {
    const week = official.get(stat.fixture_id);
    if (!week) continue;
    const key = `${stat.fixture_id}:${stat.fpl_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    recorded.add(String(week));
    const kickoff = new Date(stat.kickoff_at).getTime();
    const owner = (membershipsByPlayer.get(stat.fpl_id)||[]).find(m => new Date(m.acquired_at).getTime() <= kickoff && (!m.released_at || new Date(m.released_at).getTime() > kickoff));
    if (!owner || !squadSet.has(owner.squad_id)) continue;
    const row = scores[String(week)] ||= {};
    row[owner.squad_id] = (row[owner.squad_id] || 0) + stat.points;
  }
  return { scores, recordedWeeks:[...recorded].map(Number).sort((a,b)=>a-b) };
}
