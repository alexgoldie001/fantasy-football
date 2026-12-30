const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(path){const context={exports:{},require:name=>{if(!name.startsWith('@/lib/'))throw new Error(`Unexpected import: ${name}`);return load('lib/'+name.slice(6)+'.ts');}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,context);return context.exports;}
const {seedCupGroups,generateCupGroupMatches}=load('lib/cup-group-fixtures.ts');
const {groupProgression,knockoutWinner,nextKnockoutRound}=load('lib/cup-live-progression.ts');
const {recordCupFinalCoinToss,defaultCupReplayGameweek}=load('lib/cup-replay.ts');
const ids=Array.from({length:13},(_,i)=>`s${i+1}`);
const groups=seedCupGroups(ids);
const fixtures=generateCupGroupMatches(groups);
assert.equal(fixtures.length,34);
for(const group of groups){
  const expected=fixtures.filter(f=>f.group===group.name);
  const results=expected.map(f=>({...f,homePoints:ids.indexOf(f.homeId)<ids.indexOf(f.awayId)?10:0,awayPoints:ids.indexOf(f.awayId)<ids.indexOf(f.homeId)?10:0,complete:true}));
  const pending=groupProgression(group.entries,results.slice(0,-1),expected);
  assert.equal(pending.final,null);
  const end=groupProgression(group.entries,results,expected);
  assert.equal(end.final.homeId,group.entries[0]);
  if(group.entries.length===5){
    assert.equal(end.final.awayId,undefined);
    const playoff={homeId:group.entries[1],awayId:group.entries[2],homePoints:5,awayPoints:5,complete:true};
    assert.equal(groupProgression(group.entries,results,expected,playoff).final.awayId,group.entries[1]);
  } else assert.equal(end.final.awayId,group.entries[1]);
}
const makeMatch=(a,b)=>({home:{entryId:a,label:a},away:{entryId:b,label:b},result:{homeId:a,awayId:b,homePoints:2,awayPoints:2,complete:true},leaguePositions:{[a]:ids.indexOf(a)+1,[b]:ids.indexOf(b)+1}});
const quarter=Array.from({length:4},(_,i)=>makeMatch(ids[i*2],ids[i*2+1]));
const semi=nextKnockoutRound(quarter,'quarter-final');
for(const m of semi) Object.assign(m,makeMatch(m.home.entryId,m.away.entryId));
const final=nextKnockoutRound(semi,'semi-final')[0];
Object.assign(final,makeMatch(final.home.entryId,final.away.entryId));
assert.equal(knockoutWinner(final,true).status,'replay-required');
assert.equal(defaultCupReplayGameweek(37),38);
const decision=recordCupFinalCoinToss(final.result,38,final.home.entryId,'admin');
assert.equal(decision.winnerId,final.home.entryId);
console.log('Synthetic group, playoff, Knock Out, replay and GW38 decision checks passed. No database writes.');
