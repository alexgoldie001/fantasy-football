// Read-only integration check. Set SUPABASE_DETAILS_FILE to a local credential
// file; its contents are never printed, written, or sent anywhere except the
// configured Supabase project.
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');
const details=fs.readFileSync(process.env.SUPABASE_DETAILS_FILE,'utf8');
const url=details.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0];
const key=details.match(/sb_secret_[A-Za-z0-9_-]+/)?.[0];
if(!url||!key)throw new Error('Supabase project URL or server key is unavailable.');
process.env.NEXT_PUBLIC_SUPABASE_URL=url;process.env.SUPABASE_SERVICE_ROLE_KEY=key;
const resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.resolve(name.slice(2)):name,...args)};
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,filename);
const {supabaseAdmin}=require('../lib/supabase-admin.ts');
const {scoreBoard}=require('../lib/scoreboard.ts');
const {buildCupLivePlan}=require('../lib/cup-live-plan.ts');
(async()=>{
  const db=supabaseAdmin();
  const [{data:draws,error:drawError},standings,fixturesResponse,bootstrapResponse]=await Promise.all([
    db.from('knockout_draws').select('league_id,draw').eq('season','2026/27'),scoreBoard('season'),
    fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
  ]);
  if(drawError||!fixturesResponse.ok||!bootstrapResponse.ok)throw new Error('Live read-only data was unavailable.');
  if(!draws||draws.length!==1)throw new Error('A unique saved cup draw is required for this verification.');
  const {data:squads,error:squadError}=await db.from('squads').select('id').eq('league_id',draws[0].league_id);
  if(squadError)throw squadError;
  const ids=new Set((squads||[]).map(s=>s.id));
  const managers=standings.rows.filter(r=>ids.has(r.id)).map(r=>({id:r.id,manager:r.manager}));
  const [fixtures,bootstrap]=await Promise.all([fixturesResponse.json(),bootstrapResponse.json()]);
  if(!String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026'))throw new Error('Unexpected FPL season.');
  const plan=buildCupLivePlan(managers,draws[0].draw,{groups:[19,20,21,22,23,24],playoff:24,final:36,knockout:[25,26,27,35]},fixtures);
  console.log(JSON.stringify({managers:managers.length,groups:plan.groups.map(g=>g.entries.length),groupMatches:plan.groupMatches.length,rounds:plan.rounds.length,knockoutMatches:plan.knockout.reduce((n,r)=>n+r.length,0),emptyFixtureRounds:plan.rounds.filter(r=>!r.fixtures.length).length}));
})().catch(error=>{console.error(error instanceof Error?error.message:'Read-only verification failed.');process.exitCode=1});
