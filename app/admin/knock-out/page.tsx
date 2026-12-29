'use client';

import { AppShell } from '@/components/app-shell';
import { Shuffle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

type Manager = { id:string; manager:string; rank:number };
type Draw = { signature:string; ties:Manager[][]; quarters:string[] };
const storageKey = 'bg-knock-out-draw-2026-27';

async function authHeaders() {
  const { data:{ session } } = await supabaseBrowser().auth.getSession();
  if (!session) throw new Error('Please sign in as an admin.');
  return { Authorization:`Bearer ${session.access_token}`, 'Content-Type':'application/json' };
}

export default function KnockOutPage() {
  const [draw, setDraw] = useState<Draw | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const headers = await authHeaders();
      let response = await fetch('/api/admin/knock-out', { headers, cache:'no-store' });
      let data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to load the draw.');
      // Preserve the existing draw from the browser that created it, without overwriting a shared draw.
      if (!data.draw) {
        let legacy:Draw | null = null;
        try { legacy = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { /* No usable legacy draw. */ }
        if (legacy) {
          response = await fetch('/api/admin/knock-out', { method:'POST', headers, body:JSON.stringify({ action:'import', draw:legacy }) });
          data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Unable to preserve the existing draw.');
        }
      }
      if (active) setDraw(data.draw || null);
    })().catch(error => { if (active) setError(error instanceof Error ? error.message : 'Unable to load the draw.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function generate() {
    setSaving(true); setError('');
    try {
      const response = await fetch('/api/admin/knock-out', { method:'POST', headers:await authHeaders(), body:JSON.stringify({ action:'generate' }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to generate the draw.');
      setDraw(data.draw);
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to generate the draw.'); }
    finally { setSaving(false); }
  }

  return <AppShell>
    <section className="page-heading knockout-heading"><div><p className="eyebrow">Head-to-head competition</p><h1>Knock out.</h1><p className="sub">The bottom three in the league receive a bye into the quarter-finals.</p></div><button className="primary knockout-generate" onClick={generate} disabled={loading || saving}><Shuffle size={16}/> {saving ? 'Generating…' : 'Generate tree'}</button></section>
    {error && <p className="form-error">{error}</p>}
    {loading ? <p className="helper">Loading saved draw…</p> : !draw ? <p className="helper">No draw has been saved yet. Generate a tree to get started.</p> : <>
      <p className="knockout-note">This draw stays the same until an admin generates a new tree.</p>
      <div className="knockout-scroll"><div className="knockout-tree">
        <section className="knockout-round"><h2>Opening round</h2><div className="knockout-slots knockout-opening">{draw.quarters.map((slot, i) => { const match = /^Winner of match (\d+)$/.exec(slot); const matchNumber = match ? Number(match[1]) : null; return <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match">{matchNumber ? <><small>Match {matchNumber}</small>{draw.ties[matchNumber - 1].map(manager => <strong key={manager.id}>{manager.manager}</strong>)}</> : <><small>Quarter-final bye</small><strong>{slot.replace(' · bye', '')}</strong></>}</div></div>; })}</div></section>
        <section className="knockout-round"><h2>Quarter-finals</h2><div className="knockout-slots knockout-quarter">{Array.from({ length:4 }, (_, i) => <div className={`knockout-slot knockout-feeder ${i % 2 === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Quarter-final {i + 1}</small><strong>{draw.quarters[i * 2]}</strong><strong>{draw.quarters[i * 2 + 1]}</strong></div></div>)}</div></section>
        <section className="knockout-round"><h2>Semi-finals</h2><div className="knockout-slots knockout-semi">{Array.from({ length:2 }, (_, i) => <div className={`knockout-slot knockout-feeder ${i === 0 ? 'knockout-upper' : 'knockout-lower'}`} key={i}><div className="knockout-match"><small>Semi-final {i + 1}</small><strong>Winner of quarter-final {i * 2 + 1}</strong><strong>Winner of quarter-final {i * 2 + 2}</strong></div></div>)}</div></section>
        <section className="knockout-round"><h2>Final</h2><div className="knockout-slots knockout-final"><div className="knockout-slot"><div className="knockout-match"><small>Final</small><strong>Winner of semi-final 1</strong><strong>Winner of semi-final 2</strong></div></div></div></section>
      </div></div>
    </>}
  </AppShell>;
}
