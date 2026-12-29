const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(path) {
  const source = fs.readFileSync(path, 'utf8');
  const output = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const context = {exports:{}};
  vm.runInNewContext(output, context);
  return context.exports;
}

const {calculateCupPreviewScores} = load('lib/cup-preview-scores.ts');
const {fixtureCustomScore} = load('lib/fixture-custom-score.ts');
const {applyFixtureStatOverridesToRow} = load('lib/fpl-stat-overrides.ts');
const stat = (fixture_id,fpl_id,points,kickoff_at='2026-08-22T15:00:00Z') => ({fixture_id,fpl_id,points,kickoff_at,gameweek:1,goals:0,assists:0,clean_sheets:0,position:'MID'});
const memberships = [
  {squad_id:'a',fpl_id:1,acquired_at:'2026-08-01T00:00:00Z',released_at:'2026-08-23T00:00:00Z'},
  {squad_id:'b',fpl_id:1,acquired_at:'2026-08-23T00:00:00Z',released_at:null},
  {squad_id:'b',fpl_id:2,acquired_at:'2026-08-01T00:00:00Z',released_at:null},
];
const rows = [stat(10,1,7),stat(10,1,7),stat(10,2,-1),stat(11,1,5,'2026-08-25T15:00:00Z'),stat(12,2,99)];
const fixtures = [{id:10,event:1,started:true},{id:11,event:2,started:true},{id:12,event:3,started:false}];
const result = calculateCupPreviewScores(rows,memberships,['a','b'],fixtures);
assert.equal(result.scores['1'].a,7,'duplicate player fixture is counted once');
assert.equal(result.scores['1'].b,-1,'negative points are preserved');
assert.equal(result.scores['2'].b,5,'ownership follows the transfer at kickoff');
assert.equal(result.scores['3'],undefined,'unstarted fixtures are not scored');
assert.equal(calculateCupPreviewScores([stat(10,1,7)],memberships,['b'],fixtures).scores['1'],undefined,'outside-league owner is not credited');

const gomes = applyFixtureStatOverridesToRow({fpl_id:54,fixture_id:7,gameweek:1,kickoff_at:'2026-08-22T15:00:00Z',points_excluding_bonus:0,goals:0,assists:0,clean_sheets:0,raw:{stats:[{identifier:'starts',value:1},{identifier:'red_cards',value:1}]}});
assert.equal(fixtureCustomScore(gomes,'MID'),-2,'João Gomes retains the extra yellow card in the custom score');
console.log('Cup preview scoring checks passed.');
