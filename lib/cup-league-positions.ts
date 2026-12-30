import type { CustomScoreStat } from '@/lib/custom-score-stats';
import type { CupMembership } from '@/lib/cup-preview-scores';

type Entry={entryId:string;squadId:string;team:string};

/** Rank the league using the same points and team-name tie-break as its table. */
export function rankLeagueForCup(entries:Entry[],stats:CustomScoreStat[],memberships:CupMembership[],cutoff:string) {
  const cutoffMs=Date.parse(cutoff);
  if(!Number.isFinite(cutoffMs)||new Set(entries.map(e=>e.entryId)).size!==entries.length||new Set(entries.map(e=>e.squadId)).size!==entries.length) throw new Error('Invalid league snapshot input.');
  const totals=new Map(entries.map(e=>[e.squadId,0]));
  const owners=new Map<number,CupMembership[]>();
  for(const m of memberships) {
    const start=Date.parse(m.acquired_at),end=m.released_at?Date.parse(m.released_at):null;
    if(!Number.isFinite(start)||(end!==null&&(!Number.isFinite(end)||end<=start))) throw new Error('Invalid player ownership dates.');
    owners.set(m.fpl_id,[...(owners.get(m.fpl_id)||[]),m]);
  }
  const seen=new Set<string>();
  for(const stat of stats) {
    const at=Date.parse(stat.kickoff_at),key=`${stat.fpl_id}:${stat.fixture_id}`;
    if(!Number.isFinite(at)||!Number.isFinite(stat.points)) throw new Error('Invalid player statistics.');
    if(at>=cutoffMs) continue;
    if(seen.has(key)) throw new Error('Duplicate player fixture.');
    seen.add(key);
    const active=(owners.get(stat.fpl_id)||[]).filter(m=>Date.parse(m.acquired_at)<=at&&(!m.released_at||Date.parse(m.released_at)>at));
    if(active.length>1) throw new Error('Player ownership overlaps at kickoff.');
    if(active[0]&&totals.has(active[0].squad_id)) totals.set(active[0].squad_id,totals.get(active[0].squad_id)!+stat.points);
  }
  return [...entries].sort((a,b)=>totals.get(b.squadId)!-totals.get(a.squadId)!||a.team.localeCompare(b.team)).map((e,i)=>({entryId:e.entryId,position:i+1}));
}
