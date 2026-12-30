import { NextRequest, NextResponse } from 'next/server';
import { cronAuthorised } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic='force-dynamic';

/** Independent daily cup refresh; the existing league cron is unchanged. */
export async function GET(request:NextRequest) {
  if(!cronAuthorised(request)||!process.env.CRON_SECRET) return NextResponse.json({error:'Unauthorised.'},{status:401});
  try {
    const {data,error}=await supabaseAdmin().from('cup_v2_competitions').select('league_id').eq('season','2026/27').eq('status','published');
    if(error) throw error;
    const results=await Promise.allSettled((data||[]).map(c=>fetch(new URL('/api/admin/cup-live/refresh',request.url),{method:'POST',headers:{Authorization:`Bearer ${process.env.CRON_SECRET}`,'Content-Type':'application/json'},body:JSON.stringify({leagueId:c.league_id}),cache:'no-store'})));
    const failures=results.filter(r=>r.status==='rejected'||(r.status==='fulfilled'&&!r.value.ok)).length;
    return NextResponse.json({competitions:results.length,failures},{status:failures?503:200});
  } catch {return NextResponse.json({error:'Cup refresh could not be scheduled.'},{status:503});}
}
