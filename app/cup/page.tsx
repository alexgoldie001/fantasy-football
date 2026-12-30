'use client';

import { AppShell } from '@/components/app-shell';
import { CupPublished, type PublishedCup } from '@/components/cup-published';
import { cupKnockoutProgression } from '@/lib/cup-knockout-progression';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { ChevronDown, Trophy } from 'lucide-react';
import { createContext, useContext, useEffect, useState } from 'react';

type Manager = { id:string; name:string; team:string };
type Draw = { ties:{ id:string; manager:string }[][]; quarters:string[] };
type Schedule = { groups:number[]; playoff:number; final:number; knockout:number[] };
type Preview = { managers:Manager[]; owner:string; schedule?:Schedule; fixtureSets?:Record<string,number[]> };
type Match = { home:string; away:string | null; homeId:string; awayId:string|null };
type Week = { id:number; deadline:string; completeSet:boolean; matches:{id:number;home:string;away:string;kickoff:string|null}[] };
type PreviewScores = { scores:Record<string,Record<string,number>>; recordedWeeks:number[] };
type DateSet={firstDate:string;lastDate:string;fixtureIds:number[];matches:{id:number;home:string;away:string;kickoff:string}[];missingTeams:string[];repeatTeams:string[]};
const DateSetContext=createContext<{sets:DateSet[];assignments:Record<string,number[]>;setAssignment:(key:string,ids:number[])=>void}>({sets:[],assignments:{},setAssignment:()=>{}});

// Illustrative only: fixture dates are obtained from FPL and can change.
const defaultSchedule:Schedule = { groups:[19,20,21,22,23,24], playoff:24, final:36, knockout:[25,26,27,35] };

function weekLabel(id:number, weeks:Week[]) {
  const dates = weeks.find(w => w.id === id)?.matches.map(m => m.kickoff).filter((d):d is string => Boolean(d)).sort();
  if (!dates?.length) return `GW${id} · date unconfirmed`;
  const fmt = (d:string) => new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric'}).format(new Date(d));
  const first=fmt(dates[0]), last=fmt(dates[dates.length-1]);
  return `GW${id} · ${first}${first === last ? '' : `–${last}`}`;
}

function RoundControl({label, current, weeks, weeksAvailable, blocked, conflicts, onSave}:{label:string;current:number;weeks:Week[];weeksAvailable:boolean;blocked:(value:number)=>string;conflicts:(value:number)=>string[];onSave:(value:number)=>void}) {
  const dateSets=useContext(DateSetContext);
  const assigned=dateSets.assignments[label]||[];
  const selected=assigned.join(',');
  const [draft,setDraft]=useState(selected);
  useEffect(()=>setDraft(selected),[selected]);
  const option=dateSets.sets.find(s=>s.fixtureIds.join(',')===draft);
  return <div style={{padding:'14px 20px',border:'1px solid var(--line)',borderRadius:6,background:'#f5f7f1'}}><div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap'}}><strong>{label}</strong><span className="cup-gameweek-select"><select aria-label={`${label} date period`} value={draft} onChange={e=>setDraft(e.target.value)}><option value="">Select a date period</option>{selected&&!dateSets.sets.some(s=>s.fixtureIds.join(',')===selected)&&<option value={selected}>Saved selection needs review</option>}{dateSets.sets.map(s=><option key={s.fixtureIds.join(',')} value={s.fixtureIds.join(',')}>{s.firstDate} – {s.lastDate} · {s.matches.length} matches{s.matches.length!==10||s.repeatTeams.length?' · review':''}</option>)}</select><ChevronDown size={16} strokeWidth={2.4} aria-hidden="true"/></span></div>{draft!==selected&&option&&<div style={{marginTop:12}}><p>Review these {option.matches.length} Premier League fixtures before saving:</p>{option.missingTeams.length>0&&<p className="sub">No fixture in this period: {option.missingTeams.join(', ')}.</p>}{option.repeatTeams.length>0&&<p className="form-error">More than one fixture: {option.repeatTeams.join(', ')}.</p>}{option.matches.map(m=><div key={m.id}>{m.home} v {m.away} · {new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(m.kickoff))}</div>)}<button className="primary" onClick={()=>dateSets.setAssignment(label,option.fixtureIds)}>Save date period</button> <button className="table-link" onClick={()=>setDraft(selected)}>Cancel</button></div>}</div>;
}

function previewRounds(group:Manager[]):Match[][] {
  const pool:(Manager | null)[] = [...group];
  if (pool.length % 2) pool.push(null);
  const rounds:Match[][] = [];
  for (let round = 0; round < pool.length - 1; round++) {
    const fixtures:Match[] = [];
    for (let i = 0; i < pool.length / 2; i++) {
      const a = pool[i], b = pool[pool.length - 1 - i];
      fixtures.push(a && b ? { home:a.name, away:b.name, homeId:a.id, awayId:b.id } : { home:(a || b)!.name, away:null, homeId:(a || b)!.id, awayId:null });
    }
    rounds.push(fixtures);
    pool.splice(1, 0, pool.pop()!);
  }
  return group.length <= 4 ? [...rounds, ...rounds.map(round => round.map(m => m.away && m.awayId ? {home:m.away, away:m.home,homeId:m.awayId,awayId:m.homeId} : m))] : rounds;
}

function Fixture({title,date,home,away,score}:{title:string;date:string;home:string;away:string|null;score?:[number,number]|null}) {
  return <article className="cup-fixture"><div className="cup-fixture-meta"><span>{title}</span><small>See selected date period above · provisional</small></div><div className="cup-fixture-result"><strong>{home}</strong><b>{score ? `${score[0]} – ${score[1]}` : '–'}</b><strong>{away || 'Bye'}</strong></div></article>;
}

function KnockoutTree({draw}:{draw:Draw}) {
  return <div className="knockout-scroll" style={{padding:'0 30px 30px'}}><div className="knockout-tree">
    <section className="knockout-round"><h2>Opening round</h2><div className="knockout-slots knockout-opening">{draw.quarters.map((slot, i) => { const match = /^Winner of match (\d+)$/.exec(slot); const number = match ? Number(match[1]) : null; return <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match">{number ? <><small>Match {number}</small>{(draw.ties[number-1] || []).map(manager => <strong key={manager.id}>{manager.manager}</strong>)}</> : <><small>Quarter-final bye</small><strong>{slot.replace(' · bye', '')}</strong></>}</div></div>; })}</div></section>
    <section className="knockout-round"><h2>Quarter-finals</h2><div className="knockout-slots knockout-quarter">{Array.from({length:4},(_,i) => <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Quarter-final {i+1}</small><strong>{draw.quarters[i*2]}</strong><strong>{draw.quarters[i*2+1]}</strong></div></div>)}</div></section>
    <section className="knockout-round"><h2>Semi-finals</h2><div className="knockout-slots knockout-semi">{Array.from({length:2},(_,i) => <div className={`knockout-slot knockout-feeder ${i === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Semi-final {i+1}</small><strong>Winner of quarter-final {i*2+1}</strong><strong>Winner of quarter-final {i*2+2}</strong></div></div>)}</div></section>
    <section className="knockout-round"><h2>Final</h2><div className="knockout-slots knockout-final"><div className="knockout-slot"><div className="knockout-match"><small>Final</small><strong>Winner of semi-final 1</strong><strong>Winner of semi-final 2</strong></div></div></div></section>
  </div></div>;
}

function CupPreview({ managers, draw, schedule, setSchedule, weeks, weeksAvailable, previewScores }:{ managers:Manager[]; draw:Draw|null; schedule:Schedule; setSchedule:(value:Schedule)=>void; weeks:Week[]; weeksAvailable:boolean; previewScores:PreviewScores|null }) {
  const [scores, setScores] = useState<Record<string, [string,string]>>({});
  const [active, setActive] = useState(0);
  const names = managers.length <= 10 ? ['Olivier Giroud Trophy', 'Ian Dowie Plate'] : ['Olivier Giroud Trophy', 'James Milner Cup', 'Ian Dowie Plate'];
  let offset = 0;
  const groups = names.map((name, index) => {
    const size = Math.floor(managers.length / names.length) + (index < managers.length % names.length ? 1 : 0);
    const group = managers.slice(offset, offset + size); offset += size;
    return { name, group };
  });
  const isKnockout = active === groups.length;
  const selected = groups[active];
  const hasPlayoff = groups.some(g => g.group.length >= 5);
  const matchupScore = (gw:number, homeId:string|null, awayId:string|null):[number,number]|null => {
    // Gameweek totals cannot represent a selected subset of its fixtures.
    return null;
  };
  const groupClashes = (n:number) => schedule.knockout.includes(n) ? ['This clashes with a Knock Out round; you can still confirm it.'] : [];
  const knockoutClashes = (n:number) => [...schedule.groups,...(hasPlayoff?[schedule.playoff]:[]),schedule.final].includes(n) ? ['This clashes with a group-cup round; you can still confirm it.'] : [];
  const updateGroup = (index:number, value:number) => { const next=[...schedule.groups]; next[index]=value; setSchedule({...schedule,groups:next}); };
  const updateKnockout = (index:number, value:number) => { const next=[...schedule.knockout]; next[index]=value; setSchedule({...schedule,knockout:next}); };
  const groupOrder = (i:number, n:number) => (i>0 && n<=schedule.groups[i-1]) || (i<5 && n>=schedule.groups[i+1]) ? 'Group rounds must remain in order and use different gameweeks.' : (n>=schedule.final || (hasPlayoff && i<5 && n>=schedule.playoff)) ? 'This round must finish before the relevant playoff and final.' : '';
  const koOrder = (i:number, n:number) => (i>0 && n<=schedule.knockout[i-1]) || (i<3 && n>=schedule.knockout[i+1]) ? 'Knock Out rounds must remain in order and use different gameweeks.' : '';
  return <><p className="sub" style={{margin:'18px 0'}}>Admin preview only · Select and review a date period for every round. Fixtures can move, so refresh them before publishing. Group standings and playoff test inputs are examples; no cup results are saved. Scores for selected fixture sets are not shown in this preview. When a player has two fixtures in one FPL gameweek, the live refresh may need manual review because some statistics are not separated by fixture.</p>
    <div className="score-links cup-nav" role="tablist" aria-label="Cup competitions">{[...names, 'Knock Out'].map((name, i) => <button role="tab" aria-selected={active===i} className={`table-link ${active===i?'active-cup-link':''}`} key={name} onClick={() => setActive(i)}>{name}</button>)}</div>
    {isKnockout ? <section className="panel cup-panel"><div className="cup-panel-heading"><h2>Knock Out</h2><p className="sub">The saved draw is shown below; later opponents are decided by previous results.</p></div>
      {draw && <KnockoutTree draw={draw}/>}
      <div className="cup-fixtures-heading"><div><p className="eyebrow">Match centre</p><h2>Fixtures</h2></div></div>
      <div className="cup-fixtures">{['Opening round','Quarter-finals','Semi-finals','Final'].map((label,i)=><div key={label}><RoundControl label={`Knock Out · ${label}`} current={schedule.knockout[i]} weeks={weeks} weeksAvailable={weeksAvailable} blocked={n=>koOrder(i,n)} conflicts={n=>[...knockoutClashes(n),...(i===3 && n+1!==schedule.final?['The group-cup finals are no longer in the following gameweek; check the intended final dates.']:[])]} onSave={n=>updateKnockout(i,n)}/>
        {!draw ? <p className="sub">No saved Knock Out draw found. Generate the tree on the Knock Out admin page to see its matchups here.</p> : i===0 ? draw.ties.map((tie,j)=><Fixture key={j} title={`Match ${j+1}`} date={weekLabel(schedule.knockout[i],weeks)} home={tie[0].manager} away={tie[1].manager} score={matchupScore(schedule.knockout[i],tie[0].id,tie[1].id)}/>) : i===1 ? Array.from({length:4},(_,j)=><Fixture key={j} title={`Quarter-final ${j+1}`} date={weekLabel(schedule.knockout[i],weeks)} home={draw.quarters[2*j]} away={draw.quarters[2*j+1]}/>) : i===2 ? Array.from({length:2},(_,j)=><Fixture key={j} title={`Semi-final ${j+1}`} date={weekLabel(schedule.knockout[i],weeks)} home={`Winner of quarter-final ${2*j+1}`} away={`Winner of quarter-final ${2*j+2}`}/>) : <Fixture title="Final" date={weekLabel(schedule.knockout[i],weeks)} home="Winner of semi-final 1" away="Winner of semi-final 2"/>}</div>)}</div>
    </section> : selected && (() => {
      const {name, group} = selected;
      const rounds = previewRounds(group);
      const [home, away] = scores[name] || ['', ''];
      const standings = group.map(m => ({ squadId:m.id }));
      const result = cupKnockoutProgression(standings, true, group.length >= 5 && home !== '' && away !== '' ? { homeSquadId:group[1].id, awaySquadId:group[2].id, homePoints:Number(home), awayPoints:Number(away), complete:true } : undefined);
      const opponent = result.stage === 'final' ? group.find(m => m.id === result.awaySquadId)?.name : 'Winner of 2nd v 3rd';
      return <section className="panel cup-panel"><div className="cup-panel-heading"><h2>{name}</h2><p className="sub">Example group standings · seeded from current league positions, not actual cup results</p></div>
        <div className="cup-table-scroll"><div className="cup-table-head"><span>Place</span><span>Manager</span><strong>Points</strong><span>Played</span><span>Wins</span><span>Draws</span><span>Losses</span><span>Difference</span></div>{group.map((m,i) => <div className="cup-table-row" key={m.id}><b>{i+1}</b><div><strong>{m.name}</strong><small>{m.team}</small></div><strong>–</strong><span>–</span><span>–</span><span>–</span><span>–</span><span>–</span></div>)}</div>
        <div className="cup-fixtures-heading"><div><p className="eyebrow">Match centre</p><h2>Example fixtures</h2></div></div>
        <div className="cup-fixtures">{schedule.groups.map((gw,i) => <div key={i}><RoundControl label={`Group round ${i+1} · all three cups`} current={gw} weeks={weeks} weeksAvailable={weeksAvailable} blocked={n=>groupOrder(i,n)} conflicts={groupClashes} onSave={n=>updateGroup(i,n)}/>{(rounds[i] || []).map((m,j) => <Fixture key={j} title={`Group · Round ${i+1}`} date={weekLabel(gw,weeks)} home={m.home} away={m.away} score={matchupScore(gw,m.homeId,m.awayId)}/>)}{!rounds[i] && <p className="sub">No group fixture in this cup for this round.</p>}</div>)}
          {rounds.length > 6 && <p className="form-error">This group needs additional dates; the six-round provisional schedule is not sufficient.</p>}
          {hasPlayoff && <RoundControl label="2nd v 3rd playoffs · all qualifying cups" current={schedule.playoff} weeks={weeks} weeksAvailable={weeksAvailable} blocked={n=>n<=schedule.groups[4]||n>=schedule.final?'The playoff must follow the qualifying group rounds and precede the final.':''} conflicts={groupClashes} onSave={n=>setSchedule({...schedule,playoff:n})}/>}
          {group.length >= 5 && <><Fixture title="Playoff · 2nd v 3rd" date={weekLabel(schedule.playoff,weeks)} home={group[1].name} away={group[2].name} score={matchupScore(schedule.playoff,group[1].id,group[2].id)}/><p className="sub">Enter example scores to test the final; 2nd advances if drawn.</p><div style={{display:'flex',gap:12,flexWrap:'wrap'}}>{[home,away].map((value,i) => <label key={i}>{group[i+1].name} <input aria-label={`${group[i+1].name} example playoff score`} type="number" value={value} onChange={event => setScores(old => ({...old,[name]:i===0?[event.target.value,away]:[home,event.target.value]}))} style={{width:75,marginLeft:8}}/></label>)}</div></>}
          <RoundControl label="Cup finals · all three cups" current={schedule.final} weeks={weeks} weeksAvailable={weeksAvailable} blocked={n=>n<=Math.max(...schedule.groups,...(hasPlayoff?[schedule.playoff]:[]))?'The finals must follow all group rounds and playoffs.':''} conflicts={n=>[...groupClashes(n),...(n!==schedule.knockout[3]+1?['This no longer follows the Knock Out final in the next gameweek; check the intended final dates.']:[])]} onSave={n=>setSchedule({...schedule,final:n})}/>
          <Fixture title="Final" date={weekLabel(schedule.final,weeks)} home={group[0]?.name || '1st place'} away={opponent || '2nd place'} score={matchupScore(schedule.final,group[0]?.id || null,result.stage==='final'?result.awaySquadId:null)}/>
        </div>
      </section>;
    })()}
  </>;
}

export default function CupPage() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [draw, setDraw] = useState<Draw | null>(null);
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [weeksAvailable, setWeeksAvailable] = useState(false);
  const [previewScores, setPreviewScores] = useState<PreviewScores|null>(null);
  const [dateSets,setDateSets]=useState<DateSet[]>([]);
  const [dateMessage,setDateMessage]=useState('');
  async function refreshFixtureDates(token=accessToken) {
    setDateMessage('Checking the latest fixtures…');
    try {const r=await fetch('/api/admin/cup-preview/date-sets',{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});const data=await r.json();if(!r.ok)throw new Error(data.error);setDateSets(data.sets);setDateMessage(`${data.sets.length} date periods available. Review saved selections when fixtures move.`);}catch(e){setDateMessage(e instanceof Error?e.message:'Unable to update fixtures.');}
  }
  const [testing,setTesting]=useState(false);
  const [testMessage,setTestMessage]=useState('');
  const [showPublishWarning,setShowPublishWarning]=useState(false);
  const [published,setPublished]=useState<PublishedCup|null>(null);
  const [accessToken,setAccessToken]=useState('');
  const [isAdmin,setIsAdmin]=useState(false);
  const [publishing,setPublishing]=useState(false);
  const [publishError,setPublishError]=useState('');
  const [liveLoading,setLiveLoading]=useState(true);
  const [liveError,setLiveError]=useState('');
  async function reloadPublished(token=accessToken) {
    const response=await fetch('/api/cup-live',{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
    if(!response.ok) throw new Error('Unable to load the published cups.');
    const data=await response.json();setPublished(data.competition?data:null);
  }
  async function publishCups() {
    if(!preview||!accessToken)return;
    setPublishing(true);setPublishError('');
    try {
      const response=await fetch('/api/admin/cup-live/publish',{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({managerIds:preview.managers.map(m=>m.id),schedule:preview.schedule||defaultSchedule,fixtureSets:preview.fixtureSets||{},draw})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to publish cups.');
      setShowPublishWarning(false);
      try {await reloadPublished(accessToken);} catch {setLiveError('The cups were published, but the page could not reload them. Refresh the page to view them.');}
    } catch(error) {
      // A network timeout can occur after the atomic transaction committed.
      // Check published state before encouraging anyone to retry.
      try {const check=await fetch('/api/cup-live',{headers:{Authorization:`Bearer ${accessToken}`},cache:'no-store'});if(check.ok){const state=await check.json();if(state.competition){setPublished(state);setShowPublishWarning(false);return;}}} catch {/* The result is still unknown. */}
      setPublishError(`${error instanceof Error?error.message:'Unable to publish cups.'} If the connection failed, refresh this page before trying again.`);
    }finally{setPublishing(false);}
  }
  const [refreshingCups,setRefreshingCups]=useState(false);
  const [refreshMessage,setRefreshMessage]=useState('');
  async function refreshCupPreview() {
    setRefreshingCups(true);setRefreshMessage('');
    try {
      const {data:{session}}=await supabaseBrowser().auth.getSession();
      if (!session) throw new Error('Please sign in again.');
      const response=await fetch('/api/admin/cup-preview/refresh',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`}});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error || 'Cup preview refresh failed.');
      setPreviewScores({scores:data.scores,recordedWeeks:data.recordedWeeks});
      const warning=data.unverifiedWeeks?.length ? ` GW${data.unverifiedWeeks.join(', GW')} cannot be scored reliably because a player has multiple fixtures; those weeks are omitted.` : '';
      setRefreshMessage(`Cup preview refreshed from FPL. League records were not changed.${warning}`);
    } catch(error) {setRefreshMessage(error instanceof Error?error.message:'Cup preview refresh failed.');}
    finally {setRefreshingCups(false);}
  }
  async function runBackendTest() {
    setTesting(true);setTestMessage('');
    try {
      const {data:{session}}=await supabaseBrowser().auth.getSession();
      if (!session) throw new Error('Please sign in again.');
      const response=await fetch('/api/admin/cup-preview/dry-run',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`}});
      const data=await response.json();
      if (!response.ok) throw new Error(data.error || 'Backend test failed.');
      setTestMessage(`Backend test passed using FPL GW${data.gameweek}: ${data.result.groups} groups, ${data.result.entries} managers, ${data.result.rounds} rounds, ${data.result.matches} matches and ${data.result.scoreSnapshots} score snapshots. All test records were rolled back. In a drawn Knock Out test, the higher league position advances.`);
    } catch(error) { setTestMessage(error instanceof Error?error.message:'Backend test failed.'); }
    finally {setTesting(false);}
  }
  useEffect(() => { let active = true; (async () => {
    const { data:{session} } = await supabaseBrowser().auth.getSession();
    if (!session) {if(active)setLiveLoading(false);return;}
    if(active)setAccessToken(session.access_token);
    const headers = {Authorization:`Bearer ${session.access_token}`};
    let response:Response;
    try {
      const [me,live]=await Promise.all([fetch('/api/me', { headers, cache:'no-store' }),fetch('/api/cup-live',{headers,cache:'no-store'})]);
      if(!live.ok)throw new Error('Unable to check published cups.');
      const data=await live.json();if(active&&data.competition)setPublished(data);
      response=me;
    } catch {if(active){setLiveError('Unable to check published cups. Please try again.');setLiveLoading(false);}return;}
    if(active)setLiveLoading(false);
    if (!response.ok || !(await response.json()).user?.isAdmin) return;
    if(active)setIsAdmin(true);
    try {
      const value = JSON.parse(sessionStorage.getItem('bg-cup-preview-2026-27') || 'null');
      if (active && value?.owner === session.user.id && Array.isArray(value.managers)) {
        setPreview(value);
        void refreshFixtureDates(session.access_token);
        const [saved, fixtures, scores] = await Promise.all([fetch('/api/admin/knock-out', {headers, cache:'no-store'}),fetch('/api/admin/cup-preview/gameweeks', {headers, cache:'no-store'}),fetch('/api/admin/cup-preview/scores', {headers, cache:'no-store'})]);
        if (saved.ok) { const data = await saved.json(); if (active && data.draw?.ties?.length === 5 && data.draw?.quarters?.length === 8) setDraw(data.draw); }
        if (fixtures.ok) { const data = await fixtures.json(); if (active && Array.isArray(data.weeks)) { setWeeks(data.weeks); setWeeksAvailable(true); } }
        if (scores.ok) { const data = await scores.json(); if (active && data.scores && Array.isArray(data.recordedWeeks)) setPreviewScores(data); }
      }
    } catch { /* No usable preview or saved draw. */ }
  })(); return () => { active = false; }; }, []);
  return <AppShell><section className="page-heading"><p className="eyebrow">Head-to-head competition</p><h1>Cup.</h1></section>
    {liveLoading ? <p className="sub">Loading cups…</p> : liveError ? <p role="alert" className="form-error">{liveError}</p> : published ? <CupPublished cup={published} isAdmin={isAdmin} token={accessToken} onReload={()=>{void reloadPublished().catch(()=>setLiveError('Unable to reload cup results.'));}}/> : preview ? <DateSetContext.Provider value={{sets:dateSets,assignments:preview.fixtureSets||{},setAssignment:(key,ids)=>{const updated={...preview,fixtureSets:{...preview.fixtureSets,[key]:ids}};sessionStorage.setItem('bg-cup-preview-2026-27',JSON.stringify(updated));setPreview(updated);}}}><div style={{display:'flex',gap:12,flexWrap:'wrap'}}><button className="primary" onClick={() => { sessionStorage.removeItem('bg-cup-preview-2026-27'); setPreview(null); }}>Close preview</button><button className="primary" disabled={testing} onClick={runBackendTest}>{testing?'Testing backend…':'Run backend test'}</button><button className="primary" disabled={refreshingCups} onClick={refreshCupPreview}>{refreshingCups?'Refreshing cup preview…':'Refresh cup preview'}</button><button className="primary" onClick={()=>void refreshFixtureDates()}>Update fixture dates</button><button className="primary" onClick={()=>setShowPublishWarning(true)}>Go live</button></div>{dateMessage&&<p role="status" className="sub">{dateMessage}</p>}{refreshMessage&&<p role="status" className="sub">{refreshMessage}</p>}{showPublishWarning&&<section className="panel" role="dialog" aria-modal="true" aria-labelledby="cup-publish-title" style={{marginTop:16,padding:24}}><h2 id="cup-publish-title">Go live</h2><p>This will publish all cup competitions to other managers - the draw is final and you will not be able to make changes, are you sure you want to proceed</p><p className="sub">Admins can still change gameweeks after publication.</p>{publishError&&<p role="alert" className="form-error">{publishError}</p>}<div style={{display:'flex',gap:12,alignItems:'center'}}><button className="primary" disabled={publishing} onClick={publishCups}>{publishing?'Publishing…':'Publish cups'}</button><button className="table-link" onClick={()=>setShowPublishWarning(false)}>Cancel</button></div></section>}{testMessage&&<p role="status" className="sub">{testMessage}</p>}<CupPreview managers={preview.managers} draw={draw} weeks={weeks} weeksAvailable={weeksAvailable} previewScores={previewScores} schedule={preview.schedule || defaultSchedule} setSchedule={schedule=>{const updated={...preview,schedule};sessionStorage.setItem('bg-cup-preview-2026-27',JSON.stringify(updated));setPreview(updated);}}/></DateSetContext.Provider> : <section className="panel cup-coming-soon"><Trophy size={28}/><div><h2>COMING SOON</h2><p className="sub">The cup competitions will be generated by the commissioner midway through the 2026/27 season.</p></div></section>}
  </AppShell>;
}
