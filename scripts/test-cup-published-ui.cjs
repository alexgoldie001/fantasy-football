const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
function load(path){const context={exports:{},require:name=>{if(name.startsWith('@/lib/'))return load('lib/'+name.slice(6)+'.ts');return require(name)}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,context);return context.exports;}
const {CupPublished}=load('components/cup-published.tsx');
const cup={groups:[{id:'g',name:'Test Cup'}],entries:[{id:'a',group_id:'g',manager:'Alice',team:'Team A'},{id:'b',group_id:'g',manager:'Bob',team:'Team B'}],rounds:[{id:'r',tournament:'group_cups',round_key:'group-1',round_order:1,fpl_gameweek:19,revision:1}],fixtures:[{round_id:'r',fpl_fixture_id:1}],matches:[{id:'m',round_id:'r',group_id:'g',match_number:1,home_entry_id:'a',away_entry_id:'b',home_placeholder:null,away_placeholder:null,winner_entry_id:null,status:'in_progress',score:{home_points:6,away_points:2}}]};
const render=isAdmin=>renderToStaticMarkup(React.createElement(CupPublished,{cup,isAdmin,token:'test',onReload:()=>{}}));
const member=render(false);
assert.match(member,/Alice/);assert.match(member,/Bob/);assert.match(member,/6 – 2/);assert.match(member,/Provisional/);assert.match(member,/Refresh cup scores/);assert.doesNotMatch(member,/<select/);assert.doesNotMatch(member,/Review change/);
const admin=render(true);assert.match(admin,/<select/);assert.match(admin,/Group round 1 date period/);assert.match(admin,/Update fixture dates/);assert.doesNotMatch(member,/Update fixture dates/);
console.log('Published cup view shows provisional scores and restricts schedule controls to admins.');
