import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function POST(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const body=await request.json();
    if(typeof body.matchId!=='string'||typeof body.winnerEntryId!=='string') return NextResponse.json({error:'Choose a finalist.'},{status:400});
    const {error}=await supabaseAdmin().rpc('cup_v2_record_final_coin_toss',{p_league:admin.leagueId,p_actor:admin.id,p_match:body.matchId,p_winner:body.winnerEntryId});
    if(error) throw new Error('A coin-toss winner can only be recorded for a completed, drawn gameweek 38 final or replay.');
    return NextResponse.json({saved:true},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {return NextResponse.json({error:error instanceof Error?error.message:'Unable to save the decision.'},{status:400});}
}
