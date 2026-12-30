import { supabaseAdmin } from '@/lib/supabase-admin';

/** Keep the newest score for every match even after many live refreshes. */
export async function loadLatestCupSnapshots(competitionId:string) {
  const latest=new Map<string,{id:number;match_id:string;home_points:number;away_points:number;source:string;recorded_at:string}>();
  const db=supabaseAdmin(),pageSize=1000;
  for(let page=0;page<100;page++) {
    const {data,error}=await db.from('cup_v2_score_snapshots').select('id,match_id,home_points,away_points,source,recorded_at').eq('competition_id',competitionId).order('id',{ascending:false}).range(page*pageSize,(page+1)*pageSize-1);
    if(error) throw error;
    for(const row of data||[]) if(!latest.has(row.match_id)) latest.set(row.match_id,row);
    if((data||[]).length<pageSize) return latest;
  }
  throw new Error('Cup score history is too large to load safely.');
}
