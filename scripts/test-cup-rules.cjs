const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(path){const context={exports:{},require:name=>{if(!name.startsWith('@/lib/'))throw new Error(`Unexpected import: ${name}`);return load('lib/'+name.slice(6)+'.ts');}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,context);return context.exports;}
const {rankCupGroup,resolveCupGroupQualifiers}=load('lib/cup-group-standings.ts');
const {resolveCupMatch}=load('lib/cup-match-progression.ts');
const {scoreCupRound}=load('lib/cup-fixture-scores.ts');
const {seedCupGroups,generateCupGroupMatches}=load('lib/cup-group-fixtures.ts');
const {buildCupDryRunPlan}=load('lib/cup-dry-run-plan.ts');
const entries=['a','b','c','d'].map(id=>({id}));
const m=(homeId,awayId,homePoints,awayPoints,complete=true)=>({homeId,awayId,homePoints,awayPoints,complete});
// Three teams tie on six points. B beat C, but the mini-league points and
// goal difference are level; C's better overall difference wins the next test.
const three=[m('a','b',3,0),m('b','c',4,0),m('c','a',5,0),m('a','d',1,0),m('b','d',1,0),m('c','d',2,0)];
const ranked=rankCupGroup(entries,three);
assert.equal(ranked.map(r=>r.id).join(','),'c,b,a,d','multi-team tie does not restart head-to-head');
assert.equal(ranked[0].points,6);
assert.equal(ranked[0].wins,2);
// A finishes above B by head-to-head despite B's superior overall difference.
const two=[m('a','b',1,0),m('a','c',1,0),m('d','a',1,0),m('b','c',1,0),m('b','d',20,0)];
assert.equal(rankCupGroup(entries,two).filter(r=>r.points===6).map(r=>r.id).join(','),'a,b','two-team tie uses head-to-head first');
const pending=rankCupGroup([{id:'a'},{id:'b'}],[m('a','b',99,0,false)]);
assert.equal(pending[0].played,0,'unfinished fixtures do not award table points');
assert.equal(pending[0].tied,true,'exact ties remain unresolved');
assert.equal(resolveCupGroupQualifiers(pending,false).status,'awaiting-group-results');
assert.equal(resolveCupGroupQualifiers(pending,true).status,'unresolved-tie');
const five=[...ranked,{id:'e',played:0,wins:0,draws:0,losses:0,for:0,against:0,points:0,position:5,tied:false}];
assert.equal(resolveCupGroupQualifiers(five,true).status,'playoff');
const draw={homeId:'b',awayId:'c',homePoints:20,awayPoints:20,complete:true};
assert.equal(resolveCupMatch(draw,'group-playoff','b').winner,'b');
assert.equal(resolveCupMatch(draw,'knockout').status,'awaiting-knockout-tiebreak');
assert.equal(resolveCupMatch({...draw,complete:false},'knockout').status,'awaiting-result');
assert.throws(()=>resolveCupMatch(draw,'group-playoff'));
const fixtures=[{id:10,started:true,finished:true,statsFinal:true},{id:11,started:false,finished:false,statsFinal:false}];
const stats=[{fixture_id:10,fpl_id:1,kickoff_at:'2026-08-22T15:00:00Z',points:7}];
const memberships=[{fpl_id:1,squad_id:'a',acquired_at:'2026-08-01T00:00:00Z',released_at:null}];
const round={fixtureIds:[10,11],fixtures,verifiedFixtureIds:[10],stats,memberships,squadIds:['a','b']};
assert.equal(scoreCupRound(round).status,'provisional');
assert.equal(scoreCupRound(round).totals.a,7);
assert.equal(scoreCupRound({...round,verifiedFixtureIds:[]}).status,'unavailable');
assert.equal(scoreCupRound({...round,fixtureIds:[10,10]}).status,'unavailable');
assert.equal(scoreCupRound({...round,stats:[...stats,...stats]}).status,'unavailable');
assert.equal(scoreCupRound({...round,memberships:[...memberships,{...memberships[0],squad_id:'b'}]}).status,'unavailable');
assert.equal(scoreCupRound({...round,fixtureIds:[10]}).status,'complete');
assert.equal(scoreCupRound({...round,fixtureIds:[11]}).status,'scheduled');
const groups=seedCupGroups(Array.from({length:13},(_,i)=>`s${i+1}`));
assert.equal(groups.map(group=>group.entries.length).join(','),'5,4,4');
const generated=generateCupGroupMatches(groups);
assert.equal(generated.length,34,'five-team single and four-team double group fixtures');
for (const group of groups) for (let round=1;round<=6;round++) {
  const matches=generated.filter(match=>match.group===group.name&&match.round===round);
  const squads=matches.flatMap(match=>[match.homeId,match.awayId]);
  assert.equal(new Set(squads).size,squads.length,'a squad cannot play twice in one group round');
}
assert.throws(()=>seedCupGroups(['a','a','b','c']));
assert.throws(()=>seedCupGroups(['a','b','c']));
const managers=Array.from({length:13},(_,i)=>({id:`s${i+1}`,manager:`Manager ${i+1}`}));
const draw13={ties:Array.from({length:5},(_,i)=>managers.slice(i*2,i*2+2)),quarters:['Winner of match 1','Winner of match 2','Winner of match 3','Winner of match 4','Winner of match 5','Manager 11 · bye','Manager 12 · bye','Manager 13 · bye']};
const plan=buildCupDryRunPlan(managers,draw13,17,Array.from({length:10},(_,i)=>i+1),Object.fromEntries(managers.map((m,i)=>[m.id,30-i])));
assert.equal(plan.matches.length,34);
assert.equal(plan.knockout.reduce((sum,round)=>sum+round.matches.length,0),12);
assert.equal(plan.ruleChecks.knockoutDraw,'awaiting-knockout-tiebreak');
assert.equal(plan.ruleChecks.playoff,'decided');
assert.throws(()=>buildCupDryRunPlan(managers,draw13,17,[1,1],{}));
console.log('Cup group standings and progression checks passed.');
