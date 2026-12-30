const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
let member=true,claim=true,events=[];
const tables={
  cup_v2_competitions:{id:'cup'},
  cup_v2_entries:[{id:'e1',squad_id:'a',group_id:'g'},{id:'e2',squad_id:'b',group_id:'g'}],
  cup_v2_rounds:[{id:'r',tournament:'group_cups',round_key:'group-1',round_order:1,fpl_gameweek:1}],
  cup_v2_round_fpl_fixtures:[{round_id:'r',fpl_fixture_id:100}],
  cup_v2_matches:[{id:'m',round_id:'r',group_id:'g',home_entry_id:'e1',away_entry_id:'e2',winner_entry_id:null,status:'ready'}],
  squads:[{id:'a',name:'A'},{id:'b',name:'B'}],
  squad_players:[{squad_id:'a',fpl_id:1,acquired_at:'2026-08-01T00:00:00Z',released_at:null},{squad_id:'b',fpl_id:2,acquired_at:'2026-08-01T00:00:00Z',released_at:null}],
  fpl_players_2026_27:[{fpl_id:1,position:'MID'},{fpl_id:2,position:'MID'}],
};
const db={from(table){const q={select(){return q},eq(){return q},in(){return q},order(){return q},maybeSingle:async()=>({data:tables[table],error:null}),then(resolve){return Promise.resolve({data:tables[table]||[],error:null}).then(resolve)}};return q},rpc:async(name,args)=>{events.push({name,args});if(name==='cup_v2_claim_refresh')return {data:claim,error:null};return {data:true,error:null}}};
const mock={
  'next/server':{NextResponse:{json:(data,init={})=>({data,status:init.status||200})}},
  '@/lib/api-auth':{cronAuthorised:()=>false,leagueMemberFromRequest:async()=>member?{id:'member',leagueId:'league'}:null},
  '@/lib/supabase-admin':{supabaseAdmin:()=>db},
  '@/lib/fixture-sync':{collectFixtureScores:async()=>[]},
  '@/lib/fixture-custom-score':{fixtureCustomScore:()=>0},
  '@/lib/tff-position':{leaguePosition:p=>p.position},
  '@/lib/cup-snapshots':{loadLatestCupSnapshots:async()=>new Map()},
};
function load(path){const context={exports:{},Date,Map,Set,Promise,fetch:async url=>({ok:true,json:async()=>url.includes('bootstrap')?{events:[{id:1,deadline_time:'2026-08-01',data_checked:false}]}:[{id:100,event:1,started:false,finished:false,kickoff_time:'2099-01-01T12:00:00Z'}]}),require:name=>{if(name==='node:crypto')return require(name);if(mock[name])return mock[name];if(name.startsWith('@/lib/'))return load('lib/'+name.slice(6)+'.ts');throw new Error(name)}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,context);return context.exports;}
const {POST}=load('app/api/admin/cup-live/refresh/route.ts');
(async()=>{
  member=false;assert.equal((await POST({})).status,403);assert.equal(events.length,0);
  member=true;claim=false;const waiting=await POST({});assert.equal(waiting.status,202);assert.equal(waiting.data.started,false);assert.deepEqual(events.map(e=>e.name),['cup_v2_claim_refresh']);
  events=[];claim=true;const refreshed=await POST({});assert.equal(refreshed.status,200);assert.equal(refreshed.data.started,true);assert.deepEqual(events.map(e=>e.name),['cup_v2_claim_refresh','cup_v2_finish_refresh']);assert.equal(events[0].args.p_token,events[1].args.p_token);
  console.log('Cup live refresh authorization, cooldown and isolated unlock checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
