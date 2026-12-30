'use client';

import { useEffect, useMemo, useState } from 'react';
import { rankCupGroup } from '@/lib/cup-group-standings';

type Entry={id:string;group_id:string;manager:string;team:string};
type Group={id:string;name:string};
type Round={id:string;tournament:string;round_key:string;round_order:number;fpl_gameweek:number;revision:number};
type Score={home_points:number;away_points:number};
type Match={id:string;round_id:string;group_id:string|null;match_number:number;home_entry_id:string|null;away_entry_id:string|null;home_placeholder:string|null;away_placeholder:string|null;winner_entry_id:string|null;status:string;score:Score|null};
type Week={id:number;matches:{id:number;home:string;away:string;kickoff:string|null}[]};
type DateSet={firstDate:string;lastDate:string;fixtureIds:number[];matches:{id:number;home:string;away:string;kickoff:string}[];missingTeams:string[];repeatTeams:string[]};
export type PublishedCup={groups:Group[];entries:Entry[];rounds:Round[];matches:Match[];fixtures:{round_id:string;fpl_fixture_id:number}[]};

/** Public league-member view uses only saved published fixtures and results. */
export function CupPublished({cup,isAdmin,token,onReload}:{cup:PublishedCup;isAdmin:boolean;token:string;onReload:()=>void}) {
  const [active,setActive]=useState(0);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [choices,setChoices]=useState<Record<string,string>>({});
  const [dateSets,setDateSets]=useState<DateSet[]>([]);
  const [weeks,setWeeks]=useState<Week[]>([]);
  const [review,setReview]=useState<string|null>(null);
  async function refreshDates(){setBusy(true);try{const response=await fetch('/api/admin/cup-preview/date-sets',{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});const data=await response.json();if(!response.ok)throw new Error(data.error);setDateSets(data.sets);setMessage(`${data.sets.length} current date periods found. Review any changed fixtures.`);}catch(e){setMessage(e instanceof Error?e.message:'Unable to update fixture dates.');}finally{setBusy(false);}}
  useEffect(()=>{if(isAdmin)void refreshDates();},[isAdmin,token]);
  useEffect(()=>{let active=true;(async()=>{try{const response=await fetch('/api/cup-live/gameweeks',{headers:{Authorization:`Bearer ${token}`}});const data=await response.json();if(active&&response.ok&&Array.isArray(data.weeks))setWeeks(data.weeks);}catch{/* Display unconfirmed dates when FPL is unavailable. */}})();return()=>{active=false}},[token]);
  const weekLabel=(gw:number)=>{const dates=weeks.find(w=>w.id===gw)?.matches.map(m=>m.kickoff).filter((d):d is string=>Boolean(d)).sort();if(!dates?.length)return `GW${gw} · date unconfirmed`;const format=(d:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric'}).format(new Date(d));const first=format(dates[0]),last=format(dates[dates.length-1]);return `GW${gw} · ${first}${first===last?'':`–${last}`}`;};
  const roundLabel=(round:Round)=>{const ids=(cup.fixtures||[]).filter(f=>f.round_id===round.id).map(f=>f.fpl_fixture_id);if(!ids.length)return 'Fixtures unconfirmed';const matches=weeks.flatMap(w=>w.matches).filter(m=>ids.includes(m.id));if(matches.length!==ids.length||matches.some(m=>!m.kickoff))return 'Dates unconfirmed · review fixtures';const dates=matches.map(m=>m.kickoff!).sort(),format=(d:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric'}).format(new Date(d));const first=format(dates[0]),last=format(dates[dates.length-1]);return `${first}${first===last?'':`–${last}`}`;};
  const entries=useMemo(()=>new Map(cup.entries.map(e=>[e.id,e])),[cup.entries]);
  const knockout=active===cup.groups.length;
  const group=cup.groups[active];
  const rounds=cup.rounds.filter(r=>r.tournament===(knockout?'knockout':'group_cups'));
  const label=(id:string|null,fallback:string|null)=>id?entries.get(id)?.manager||'Manager':fallback||'To be decided';
  const groupRounds=new Set(cup.rounds.filter(r=>r.tournament==='group_cups'&&r.round_key.startsWith('group-')).map(r=>r.id));
  const groupMatches=cup.matches.filter(m=>m.group_id===group?.id&&groupRounds.has(m.round_id)&&m.home_entry_id&&m.away_entry_id);
  const standings=group?rankCupGroup(cup.entries.filter(e=>e.group_id===group.id).map(e=>({id:e.id})),groupMatches.map(m=>({homeId:m.home_entry_id!,awayId:m.away_entry_id!,homePoints:m.score?.home_points??0,awayPoints:m.score?.away_points??0,complete:m.status==='complete'&&Boolean(m.score)}))):[];
  const knockoutRounds=['opening','quarter','semi','final'].map(key=>{const round=cup.rounds.find(r=>r.tournament==='knockout'&&r.round_key===key);return cup.matches.filter(m=>m.round_id===round?.id).sort((a,b)=>a.match_number-b.match_number);});
  const openingSlots=knockoutRounds[1].flatMap(match=>[{id:match.home_entry_id,placeholder:match.home_placeholder},{id:match.away_entry_id,placeholder:match.away_placeholder}]);
  async function refresh() {
    setBusy(true);setMessage('');
    try {const response=await fetch('/api/admin/cup-live/refresh',{method:'POST',headers:{Authorization:`Bearer ${token}`}});const data=await response.json();if(!response.ok)throw new Error(data.error||'Refresh failed.');setMessage(data.started===false?data.message:data.warnings?.length?data.warnings.join(' '):'Cup scores refreshed.');onReload();}
    catch(error){setMessage(error instanceof Error?error.message:'Refresh failed.');}finally{setBusy(false);}
  }
  async function move(round:Round) {
    const selected=dateSets.find(s=>s.fixtureIds.join(',')===choices[round.id]);if(!selected)return;
    setBusy(true);setMessage('');
    try {const response=await fetch('/api/admin/cup-live/round',{method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({roundId:round.id,revision:round.revision,fixtureIds:selected.fixtureIds})});const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to change this round.');setMessage('Round updated.');onReload();}
    catch(error){setMessage(error instanceof Error?error.message:'Unable to change this round.');}finally{setBusy(false);setReview(null);}
  }
  async function coinToss(match:Match,winnerEntryId:string) {
    if(!window.confirm(`Record ${label(winnerEntryId,null)} as the offline coin-toss winner?`))return;
    setBusy(true);setMessage('');
    try {const response=await fetch('/api/admin/cup-live/coin-toss',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({matchId:match.id,winnerEntryId})});const data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to record winner.');setMessage('Coin-toss winner recorded.');onReload();}
    catch(error){setMessage(error instanceof Error?error.message:'Unable to record winner.');}finally{setBusy(false);}
  }
  return <><button className="primary" disabled={busy} onClick={refresh}>{busy?'Updating…':'Refresh cup scores'}</button>{isAdmin&&<> <button className="primary" disabled={busy} onClick={refreshDates}>Update fixture dates</button></>}{message&&<p role="status" className="sub">{message}</p>}
    <div className="score-links cup-nav" role="tablist" aria-label="Cup competitions">{[...cup.groups.map(g=>g.name),'Knock Out'].map((name,i)=><button role="tab" aria-selected={active===i} className={`table-link ${active===i?'active-cup-link':''}`} key={name} onClick={()=>setActive(i)}>{name}</button>)}</div>
    <section className="panel cup-panel"><div className="cup-panel-heading"><h2>{knockout?'Knock Out':group?.name}</h2></div>
      {knockout&&<div className="knockout-scroll" style={{padding:'0 30px 30px'}}><div className="knockout-tree">{knockoutRounds.map((matches,index)=><section className="knockout-round" key={index}><h2>{['Opening round','Quarter-finals','Semi-finals','Final'][index]}</h2><div className={`knockout-slots ${['knockout-opening','knockout-quarter','knockout-semi','knockout-final'][index]}`}>{index===0?openingSlots.map((slot,i)=>{const matchNumber=/^Winner of match (\d+)$/.exec(slot.placeholder||'');const source=matchNumber?matches.find(m=>m.match_number===Number(matchNumber[1])):null;return <div className={`knockout-slot knockout-feeder ${i%2===0?'knockout-upper':'knockout-lower'}`} key={i}><div className="knockout-match">{source?<><small>Match {source.match_number}</small><strong>{label(source.home_entry_id,source.home_placeholder)}</strong><strong>{label(source.away_entry_id,source.away_placeholder)}</strong></>:<><small>Quarter-final bye</small><strong>{label(slot.id,slot.placeholder)}</strong></>}</div></div>}):matches.map((match,i)=><div className={`knockout-slot ${index<3?'knockout-feeder':''} ${i%2===0?'knockout-upper':'knockout-lower'}`} key={match.id}><div className="knockout-match"><small>{['Match','Quarter-final','Semi-final','Final'][index]} {index===3?'':match.match_number}</small><strong>{label(match.home_entry_id,match.home_placeholder)}</strong><strong>{label(match.away_entry_id,match.away_placeholder)}</strong>{match.score&&<small>{match.score.home_points} – {match.score.away_points}{match.status==='complete'?'':' · provisional'}</small>}</div></div>)}</div></section>)}</div></div>}
      {!knockout&&<div className="cup-table-scroll"><div className="cup-table-head"><span>Place</span><span>Manager</span><strong>Points</strong><span>Played</span><span>Wins</span><span>Draws</span><span>Losses</span><span>Difference</span></div>{standings.map(row=><div className="cup-table-row" key={row.id}><b>{row.position}{row.tied?'=':''}</b><div><strong>{entries.get(row.id)?.manager}</strong><small>{entries.get(row.id)?.team}</small></div><strong>{row.points}</strong><span>{row.played}</span><span>{row.wins}</span><span>{row.draws}</span><span>{row.losses}</span><span>{row.for-row.against}</span></div>)}</div>}
      <div className="cup-fixtures-heading"><h2>Fixtures</h2></div><div className="cup-fixtures">{rounds.map(round=>{
        const matches=cup.matches.filter(m=>m.round_id===round.id&&(knockout||m.group_id===group?.id));if(!matches.length)return null;
        const title=round.round_key.startsWith('group-')?`Group round ${round.round_key.slice(6)}`:round.round_key==='playoff'?'2nd v 3rd playoff':round.round_key==='opening'?'Opening round':round.round_key==='quarter'?'Quarter-finals':round.round_key==='semi'?'Semi-finals':round.round_key.startsWith('final-replay-')?'Final replay':'Final';
        const chosen=choices[round.id]||'';const selected=dateSets.find(s=>s.fixtureIds.join(',')===chosen);
        return <div key={round.id}><div style={{padding:'14px 20px',border:'1px solid var(--line)',borderRadius:6,background:'#f5f7f1',display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><strong>{title}</strong>{isAdmin?<span><select aria-label={`${title} date period`} value={chosen} onChange={e=>{setChoices({...choices,[round.id]:e.target.value});setReview(null)}}><option value="">{roundLabel(round)}</option>{dateSets.map(s=><option key={s.fixtureIds.join(',')} value={s.fixtureIds.join(',')}>{s.firstDate} – {s.lastDate} · {s.matches.length} matches{s.matches.length!==10||s.repeatTeams.length?' · review':''}</option>)}</select> {chosen&&<button className="table-link" disabled={busy} onClick={()=>setReview(round.id)}>Review change</button>}</span>:<span>{roundLabel(round)}</span>}</div>
          {isAdmin&&review===round.id&&selected&&<div className="panel" style={{padding:16}}><p>Move this round to {selected.firstDate} – {selected.lastDate}? Other cup competitions may clash.</p>{selected.missingTeams.length>0&&<p className="sub">No fixture in this period: {selected.missingTeams.join(', ')}.</p>}{selected.repeatTeams.length>0&&<p className="form-error">More than one fixture: {selected.repeatTeams.join(', ')}.</p>}{selected.matches.map(f=><div key={f.id}>{f.home} v {f.away} · {new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(f.kickoff))}</div>)}<button className="primary" disabled={busy} onClick={()=>move(round)}>Confirm change</button> <button className="table-link" onClick={()=>setReview(null)}>Cancel</button></div>}
          {matches.map(m=><article className="cup-fixture" key={m.id}><div className="cup-fixture-meta"><span>{title} · GW{round.fpl_gameweek}</span><small>{m.status==='complete'?'Final':m.score?'Provisional':'Not started'}</small></div><div className="cup-fixture-result"><strong>{label(m.home_entry_id,m.home_placeholder)}</strong><b>{m.score?`${m.score.home_points} – ${m.score.away_points}`:'–'}</b><strong>{label(m.away_entry_id,m.away_placeholder)}</strong></div>{m.winner_entry_id&&<p>Winner: {label(m.winner_entry_id,null)}</p>}{isAdmin&&round.fpl_gameweek===38&&(round.round_key==='final'||round.round_key.startsWith('final-replay-'))&&m.status==='complete'&&!m.winner_entry_id&&m.score?.home_points===m.score?.away_points&&<div><p>Drawn final: record the offline coin-toss winner.</p>{[m.home_entry_id,m.away_entry_id].filter((id):id is string=>Boolean(id)).map(id=><button key={id} disabled={busy} className="table-link" onClick={()=>coinToss(m,id)}>{label(id,null)}</button>)}</div>}</article>)}
        </div>})}</div></section></>;
}
