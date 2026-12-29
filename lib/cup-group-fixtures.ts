export type CupGroup = { name:string; entries:string[] };
export type GeneratedGroupMatch = { group:string; round:number; homeId:string; awayId:string };

/** Seed a maximum of eighteen unique squads in league order into cup groups. */
export function seedCupGroups(rankedSquadIds:string[]):CupGroup[] {
  if (rankedSquadIds.length<4 || rankedSquadIds.length>18 || new Set(rankedSquadIds).size!==rankedSquadIds.length) throw new Error('Cup generation requires 4–18 unique squads.');
  const names=rankedSquadIds.length<=10?['Olivier Giroud','Ian Dowie']:['Olivier Giroud','James Milner','Ian Dowie'];
  let offset=0;
  return names.map((name,index)=>{
    const size=Math.floor(rankedSquadIds.length/names.length)+(index<rankedSquadIds.length%names.length?1:0);
    const entries=rankedSquadIds.slice(offset,offset+size);
    offset+=size;
    return {name,entries};
  });
}

/** Four or fewer play home and away; larger groups meet once. */
export function generateCupGroupMatches(groups:CupGroup[]):GeneratedGroupMatch[] {
  const allIds=groups.flatMap(group=>group.entries);
  if (new Set(allIds).size!==allIds.length || new Set(groups.map(group=>group.name)).size!==groups.length) throw new Error('Duplicate group or squad.');
  const result:GeneratedGroupMatch[]=[];
  for (const group of groups) {
    if (group.entries.length<2) throw new Error('A cup group must have at least two squads.');
    const pool:(string|null)[]=[...group.entries];
    if (pool.length%2) pool.push(null);
    const rounds=pool.length-1;
    const first:GeneratedGroupMatch[]=[];
    for(let round=0;round<rounds;round++) {
      for(let i=0;i<pool.length/2;i++) {
        const a=pool[i],b=pool[pool.length-1-i];
        if (a && b) first.push({group:group.name,round:round+1,homeId:a,awayId:b});
      }
      pool.splice(1,0,pool.pop()!);
    }
    result.push(...first);
    if (group.entries.length<=4) result.push(...first.map(match=>({...match,round:match.round+rounds,homeId:match.awayId,awayId:match.homeId})));
  }
  return result;
}
