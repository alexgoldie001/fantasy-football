'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase-browser';

export function CupGenerator() {
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  async function generate() {
    setLoading(true); setMessage('');
    try {
      const { data:{ session } } = await supabaseBrowser().auth.getSession();
      if (!session) throw new Error('Please sign in again.');
      const response = await fetch('/api/admin/cup-preview', { headers:{ Authorization:`Bearer ${session.access_token}` }, cache:'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to generate preview.');
      sessionStorage.setItem('bg-cup-preview-2026-27', JSON.stringify({ managers:data.managers, owner:session.user.id }));
      router.push('/cup');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to generate preview.'); }
    finally { setLoading(false); }
  }
  return <div className="cup-generator" style={{display:'flex',alignItems:'center',gap:8}}><button onClick={generate} disabled={loading} style={{border:0,borderRadius:5,padding:'9px 12px',background:'var(--green)',color:'#fff',fontWeight:800,cursor:'pointer'}}>{loading ? 'Generating…' : 'Generate cups'}</button>{message&&<small>{message}</small>}</div>;
}
