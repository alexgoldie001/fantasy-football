import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { scoreBoard } from '@/lib/scoreboard';
import { randomInt } from 'node:crypto';

const season = '2026/27';
type Manager = { id:string; manager:string; rank:number };
type Draw = { signature:string; ties:Manager[][]; quarters:string[] };

function validDraw(value:unknown):value is Draw {
  const draw = value as Draw;
  if (!draw || !Array.isArray(draw.ties) || draw.ties.length !== 5 || !Array.isArray(draw.quarters) || draw.quarters.length !== 8 || typeof draw.signature !== 'string') return false;
  const players = draw.ties.flat();
  if (players.length !== 10 || players.some(player => !player || typeof player.id !== 'string' || typeof player.manager !== 'string') || new Set(players.map(player => player.id)).size !== 10) return false;
  const matches = draw.quarters.filter(slot => typeof slot === 'string' && /^Winner of match [1-5]$/.test(slot));
  const byes = draw.quarters.filter(slot => typeof slot === 'string' && slot.endsWith(' · bye'));
  return matches.length === 5 && new Set(matches).size === 5 && byes.length === 3 && new Set(byes).size === 3;
}

function shuffle<T>(values:T[]):T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) { const j = randomInt(i + 1); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}

async function authorised(request:NextRequest) {
  const admin = await commissionerFromRequest(request);
  return admin?.leagueId ? admin : null;
}

export async function GET(request:NextRequest) {
  const admin = await authorised(request);
  if (!admin) return NextResponse.json({ error:'Admin access required.' }, { status:403 });
  const { data, error } = await supabaseAdmin().from('knockout_draws').select('draw').eq('league_id', admin.leagueId).eq('season', season).maybeSingle();
  if (error) return NextResponse.json({ error:'Unable to load the saved draw.' }, { status:500 });
  return NextResponse.json({ draw:data?.draw || null }, { headers:{ 'Cache-Control':'no-store' } });
}

export async function POST(request:NextRequest) {
  const admin = await authorised(request);
  if (!admin) return NextResponse.json({ error:'Admin access required.' }, { status:403 });
  try {
    const body = await request.json();
    const db = supabaseAdmin();
    const {data:published,error:publishedError}=await db.from('cup_v2_competitions').select('id').eq('league_id',admin.leagueId).eq('season',season).eq('status','published').maybeSingle();
    if(publishedError) throw publishedError;
    if(published) return NextResponse.json({error:'The cup draw is final because the competitions have been published.'},{status:409});
    if (body.action === 'import') {
      if (!validDraw(body.draw)) return NextResponse.json({ error:'The existing browser draw is invalid.' }, { status:400 });
      // Insert only: another admin's saved draw must never be overwritten by migration.
      const { error } = await db.from('knockout_draws').insert({ league_id:admin.leagueId, season, draw:body.draw, updated_by:admin.id });
      if (error && error.code !== '23505') throw error;
    } else if (body.action === 'generate') {
      const { data:squads, error:squadError } = await db.from('squads').select('id').eq('league_id', admin.leagueId);
      if (squadError) throw squadError;
      const ids = new Set((squads || []).map(row => row.id));
      const standings = await scoreBoard('season');
      const ranked:Manager[] = standings.rows.filter(row => ids.has(row.id)).map((row, i) => ({ id:row.id, manager:row.manager, rank:i + 1 }));
      if (ranked.length !== 13) return NextResponse.json({ error:`This draw requires 13 managers; the league currently has ${ranked.length}.` }, { status:400 });
      const opening = shuffle(ranked.slice(0, 10));
      const ties = Array.from({ length:5 }, (_, i) => opening.slice(i * 2, i * 2 + 2));
      const draw:Draw = { signature:ranked.map(row => row.id).join('|'), ties, quarters:shuffle([...ties.map((_, i) => `Winner of match ${i + 1}`), ...ranked.slice(10).map(row => `${row.manager} · bye`)]) };
      const { error } = await db.from('knockout_draws').upsert({ league_id:admin.leagueId, season, draw, updated_at:new Date().toISOString(), updated_by:admin.id }, { onConflict:'league_id,season' });
      if (error) throw error;
    } else return NextResponse.json({ error:'Unknown action.' }, { status:400 });
    const { data, error } = await db.from('knockout_draws').select('draw').eq('league_id', admin.leagueId).eq('season', season).single();
    if (error) throw error;
    return NextResponse.json({ draw:data.draw }, { headers:{ 'Cache-Control':'no-store' } });
  } catch { return NextResponse.json({ error:'Unable to save the draw. Please try again.' }, { status:500 }); }
}
