'use client';

import { AppShell } from '@/components/app-shell';
import { cupKnockoutProgression } from '@/lib/cup-knockout-progression';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';

type Manager = { id:string; name:string; team:string };
type Draw = { ties:{ id:string; manager:string }[][]; quarters:string[] };
type Preview = { managers:Manager[]; owner:string };
type Match = { home:string; away:string | null };

// Illustrative only: dates must be confirmed once PL postponements are known.
const groupDates = ['GW19 · 1–3 Jan', 'GW20 · 5–7 Jan', 'GW21 · 16–18 Jan', 'GW22 · 23–25 Jan', 'GW23 · 30 Jan–1 Feb', 'GW24 · 5–7 Feb'];
const playoffDate = 'GW24 · 5–7 Feb';
const finalDate = 'GW36 · weekend of 15 May';
const knockoutDates = ['GW25 · 9–11 Feb', 'GW26 · 20–22 Feb', 'GW27 · 26–28 Feb', 'GW35 · weekend of 8 May'];

function previewRounds(group:Manager[]):Match[][] {
  const pool:(Manager | null)[] = [...group];
  if (pool.length % 2) pool.push(null);
  const rounds:Match[][] = [];
  for (let round = 0; round < pool.length - 1; round++) {
    const fixtures:Match[] = [];
    for (let i = 0; i < pool.length / 2; i++) {
      const a = pool[i], b = pool[pool.length - 1 - i];
      fixtures.push(a && b ? { home:a.name, away:b.name } : { home:(a || b)!.name, away:null });
    }
    rounds.push(fixtures);
    pool.splice(1, 0, pool.pop()!);
  }
  return group.length <= 4 ? [...rounds, ...rounds.map(round => round.map(m => m.away ? {home:m.away, away:m.home} : m))] : rounds;
}

function Fixture({title,date,home,away}:{title:string;date:string;home:string;away:string|null}) {
  return <article className="cup-fixture"><div className="cup-fixture-meta"><span>{title}</span><small>{date} 2027 · provisional</small></div><div className="cup-fixture-result"><strong>{home}</strong><b>–</b><strong>{away || 'Bye'}</strong></div></article>;
}

function CupPreview({ managers, draw }:{ managers:Manager[]; draw:Draw|null }) {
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
  return <><p className="sub" style={{margin:'18px 0'}}>Admin preview only · Dates are provisional and include midweek Premier League rounds. Postponements or double gameweeks may require changes. Group positions and scores are examples; no real fixtures or results are saved.</p>
    <div className="score-links cup-nav" role="tablist" aria-label="Cup competitions">{[...names, 'Knock Out'].map((name, i) => <button role="tab" aria-selected={active===i} className={`table-link ${active===i?'active-cup-link':''}`} key={name} onClick={() => setActive(i)}>{name}</button>)}</div>
    {isKnockout ? <section className="panel cup-panel"><div className="cup-panel-heading"><h2>Knock Out</h2><p className="sub">The saved draw is shown below; later opponents are decided by previous results.</p></div>
      {!draw ? <p className="cup-note">No saved Knock Out draw found. Generate the tree on the Knock Out admin page to see its matchups here.</p> : <div className="cup-fixtures">
        {draw.ties.map((tie,i) => <Fixture key={`o${i}`} title={`Opening round · Match ${i+1}`} date={knockoutDates[0]} home={tie[0].manager} away={tie[1].manager}/>)}
        {Array.from({length:4},(_,i) => <Fixture key={`q${i}`} title={`Quarter-final ${i+1}`} date={knockoutDates[1]} home={draw.quarters[2*i]} away={draw.quarters[2*i+1]}/>)}
        {Array.from({length:2},(_,i) => <Fixture key={`s${i}`} title={`Semi-final ${i+1}`} date={knockoutDates[2]} home={`Winner of quarter-final ${2*i+1}`} away={`Winner of quarter-final ${2*i+2}`}/>)}
        <Fixture title="Final" date={knockoutDates[3]} home="Winner of semi-final 1" away="Winner of semi-final 2"/>
      </div>}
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
        <div className="cup-fixtures">{rounds.flatMap((round,i) => round.map((m,j) => <Fixture key={`${i}-${j}`} title={`Group · Round ${i+1}`} date={groupDates[i] || 'Date to be confirmed'} home={m.home} away={m.away}/>))}
          {rounds.length > 6 && <p className="form-error">This group needs additional dates; the six-round provisional schedule is not sufficient.</p>}
          {group.length >= 5 && <><Fixture title="Playoff · 2nd v 3rd" date={playoffDate} home={group[1].name} away={group[2].name}/><p className="sub">The playoff overlaps the other groups’ sixth round. Enter example scores to test the final; 2nd advances if drawn.</p><div style={{display:'flex',gap:12,flexWrap:'wrap'}}>{[home,away].map((value,i) => <label key={i}>{group[i+1].name} <input aria-label={`${group[i+1].name} example playoff score`} type="number" value={value} onChange={event => setScores(old => ({...old,[name]:i===0?[event.target.value,away]:[home,event.target.value]}))} style={{width:75,marginLeft:8}}/></label>)}</div></>}
          <Fixture title="Final" date={finalDate} home={group[0]?.name || '1st place'} away={opponent || '2nd place'}/>
        </div>
      </section>;
    })()}
  </>;
}

export default function CupPage() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [draw, setDraw] = useState<Draw | null>(null);
  useEffect(() => { let active = true; (async () => {
    const { data:{session} } = await supabaseBrowser().auth.getSession();
    if (!session) return;
    const headers = {Authorization:`Bearer ${session.access_token}`};
    const response = await fetch('/api/me', { headers, cache:'no-store' });
    if (!response.ok || !(await response.json()).user?.isAdmin) return;
    try {
      const value = JSON.parse(sessionStorage.getItem('bg-cup-preview-2026-27') || 'null');
      if (active && value?.owner === session.user.id && Array.isArray(value.managers)) {
        setPreview(value);
        const saved = await fetch('/api/admin/knock-out', {headers, cache:'no-store'});
        if (saved.ok) { const data = await saved.json(); if (active && data.draw?.ties?.length === 5 && data.draw?.quarters?.length === 8) setDraw(data.draw); }
      }
    } catch { /* No usable preview or saved draw. */ }
  })(); return () => { active = false; }; }, []);
  return <AppShell><section className="page-heading"><p className="eyebrow">Head-to-head competition</p><h1>Cup.</h1></section>
    {preview ? <><button className="primary" onClick={() => { sessionStorage.removeItem('bg-cup-preview-2026-27'); setPreview(null); }}>Close preview</button><CupPreview managers={preview.managers} draw={draw}/></> : <section className="panel cup-coming-soon"><Trophy size={28}/><div><h2>COMING SOON</h2><p className="sub">The cup competitions will be generated by the commissioner midway through the 2026/27 season.</p></div></section>}
  </AppShell>;
}
