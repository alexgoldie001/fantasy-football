'use client';

import { AppShell } from '@/components/app-shell';
import { Shuffle } from 'lucide-react';
import { useEffect, useState } from 'react';

type Manager = { id:string; manager:string; rank:number };
type Draw = { signature:string; ties:Manager[][]; quarters:string[] };
const storageKey = 'bg-knock-out-draw-2026-27';

function shuffle<T>(values:T[]):T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function makeDraw(rows:Manager[]):Draw {
  const ranked = [...rows].sort((a, b) => a.rank - b.rank);
  const opening = shuffle(ranked.slice(0, 10));
  const ties = Array.from({ length:5 }, (_, i) => opening.slice(i * 2, i * 2 + 2));
  const quarters = shuffle([...ties.map((_, i) => `Winner of match ${i + 1}`), ...ranked.slice(10).map(row => `${row.manager} · bye`)]);
  return { signature:ranked.map(row => row.id).join('|'), ties, quarters };
}

export default function KnockOutPage() {
  const [rows, setRows] = useState<Manager[]>([]);
  const [draw, setDraw] = useState<Draw | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/scores?period=season', { cache:'no-store' }).then(async response => {
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.rows)) throw new Error('Unable to load standings');
      if (!active) return;
      const ranked:Manager[] = data.rows.map((row:Manager) => ({ id:row.id, manager:row.manager, rank:row.rank })).sort((a:Manager, b:Manager) => a.rank - b.rank);
      setRows(ranked);
      if (ranked.length !== 13) { setError(`This draw requires 13 managers; the league currently has ${ranked.length}.`); return; }
      const signature = ranked.map(row => row.id).join('|');
      let saved:Draw | null = null;
      try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { /* Generate a fresh draw. */ }
      const next = saved?.signature === signature && saved.ties?.length === 5 && saved.quarters?.length === 8 ? saved : makeDraw(ranked);
      setDraw(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep the draw for this visit. */ }
    }).catch(() => { if (active) setError('Unable to load the league standings. Please try again.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function generate() {
    if (rows.length !== 13) return;
    const next = makeDraw(rows);
    setDraw(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep the draw for this visit. */ }
  }

  return <AppShell>
    <section className="page-heading knockout-heading"><div><p className="eyebrow">Head-to-head competition</p><h1>Knock out.</h1><p className="sub">The bottom three in the league receive a bye into the quarter-finals.</p></div><button className="primary knockout-generate" onClick={generate} disabled={rows.length !== 13}><Shuffle size={16}/> Generate tree</button></section>
    {loading ? <p className="helper">Loading league standings…</p> : error ? <p className="form-error">{error}</p> : draw && <>
      <p className="knockout-note">Draw saved on this browser. Generating a new tree redraws the matchups.</p>
      <div className="knockout-scroll"><div className="knockout-tree">
        <section className="knockout-round"><h2>Opening round</h2><div className="knockout-slots knockout-opening">{draw.quarters.map((slot, i) => { const match = /^Winner of match (\d+)$/.exec(slot); const matchNumber = match ? Number(match[1]) : null; return <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match">{matchNumber ? <><small>Match {matchNumber}</small>{draw.ties[matchNumber - 1].map(manager => <strong key={manager.id}>{manager.manager}</strong>)}</> : <><small>Quarter-final bye</small><strong>{slot.replace(' · bye', '')}</strong></>}</div></div>; })}</div></section>
        <section className="knockout-round"><h2>Quarter-finals</h2><div className="knockout-slots knockout-quarter">{Array.from({ length:4 }, (_, i) => <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Quarter-final {i + 1}</small><strong>{draw.quarters[i * 2]}</strong><strong>{draw.quarters[i * 2 + 1]}</strong></div></div>)}</div></section>
        <section className="knockout-round"><h2>Semi-finals</h2><div className="knockout-slots knockout-semi">{Array.from({ length:2 }, (_, i) => <div className={`knockout-slot knockout-feeder ${i === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Semi-final {i + 1}</small><strong>Winner of quarter-final {i * 2 + 1}</strong><strong>Winner of quarter-final {i * 2 + 2}</strong></div></div>)}</div></section>
        <section className="knockout-round"><h2>Final</h2><div className="knockout-slots knockout-final"><div className="knockout-slot"><div className="knockout-match"><small>Final</small><strong>Winner of semi-final 1</strong><strong>Winner of semi-final 2</strong></div></div></div></section>
      </div></div>
    </>}
  </AppShell>;
}
