'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, ChevronDown, KeyRound, LogOut, Menu, Pencil, Shield, Trophy, Users, UserRoundCog, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';

type Account = { email?:string; name:string; isAdmin:boolean; squad:{ id:string; name:string } | null };

export function AppShell({ children }:{ children:React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data:{ session } } = await supabaseBrowser().auth.getSession();
      if (!session) { router.replace('/'); return; }
      const response = await fetch('/api/me', { headers:{ Authorization:`Bearer ${session.access_token}` }, cache:'no-store' });
      if (!response.ok) { await supabaseBrowser().auth.signOut(); router.replace('/'); return; }
      const data = await response.json();
      if (active) { setAccount(data.user); setReady(true); if (path.startsWith('/admin/') && !data.user.isAdmin) router.replace('/league'); }
    }
    load();
    return () => { active = false; };
  }, [path, router]);

  async function logout() { await supabaseBrowser().auth.signOut(); router.replace('/'); router.refresh(); }
  if (!ready || !account || (path.startsWith('/admin/') && !account.isAdmin)) return <div className="app-loading">Loading your league…</div>;

  const links = [
    { href:'/league', label:'League', icon:Trophy },
    { href:account.squad ? `/team/${account.squad.id}` : '/team', label:'My team', icon:Shield },
    { href:'/players', label:'Players', icon:Users },
    { href:'/transfers', label:'Transfers', icon:BarChart3 },
    { href:'/cup', label:'Cup', icon:Trophy },
    ...(account.isAdmin ? [{ href:'/admin/managers', label:'Manage', icon:UserRoundCog }, { href:'/admin/knock-out', label:'Knock out', icon:Trophy }] : []),
  ];
  const initials = account.name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();

  return <div className="app-shell"><header className="topbar">
    <Link href="/league" className="brand brand-logo-link" aria-label="Bails & Goldie Fantasy Football home"><img className="brand-logo-image" src="/branding/bails-goldie-header.png" alt="B&G Fantasy Football"/></Link>
    <nav className="desktop-nav">{links.map(({ href, label, icon:Icon }) => <Link key={href} href={href} className={path === href ? 'active' : ''}><Icon size={17}/>{label}</Link>)}</nav>
    <button className="mobile-nav-trigger" aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(open => !open)}>{mobileNavOpen ? <X size={20}/> : <Menu size={21}/>}</button>
    <div className="account-menu"><button className="profile" title={`Signed in as ${account.name}`} onClick={() => setMenuOpen(open => !open)}>{initials}<ChevronDown size={13}/></button>{menuOpen && <div className="account-dropdown"><span>{account.name}</span><small>{account.email}</small><Link href="/account/password" onClick={() => setMenuOpen(false)}><KeyRound size={15}/> Change password</Link><Link href="/account/team-name" onClick={() => setMenuOpen(false)}><Pencil size={15}/> Change team name</Link><button onClick={logout}><LogOut size={15}/> Log out</button></div>}</div>
    {mobileNavOpen && <nav className="mobile-nav">{links.map(({ href, label, icon:Icon }) => <Link key={href} href={href} onClick={() => setMobileNavOpen(false)} className={path === href ? 'active' : ''}><Icon size={18}/><span>{label}</span></Link>)}</nav>}
  </header><main>{children}</main></div>;
}
