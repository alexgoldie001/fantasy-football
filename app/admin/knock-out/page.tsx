'use client';

import { AppShell } from '@/components/app-shell';
import { Trophy } from 'lucide-react';

export default function KnockOutPage() {
  return <AppShell>
    <section className="page-heading"><h1>Knock out.</h1></section>
    <section className="panel cup-coming-soon">
      <Trophy size={28}/>
      <div><h2>COMING SOON</h2></div>
    </section>
  </AppShell>;
}
