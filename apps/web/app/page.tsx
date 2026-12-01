'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { api, session } from '@/lib/api';

const HOME: [string, string][] = [
  ['admin', '/admin'],
  ['finance', '/finance'],
  ['reviewer', '/review'],
  ['investor', '/investor'],
  ['investor_team', '/investor'],
  ['startup_owner', '/startup'],
  ['startup_member', '/startup'],
  ['accelerator_admin', '/accelerator'],
  ['accelerator_member', '/accelerator'],
];

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    if (!session.get()) return router.replace('/login');
    api<{ roles: string[] }>('/me')
      .then((me) => router.replace(HOME.find(([r]) => me.roles.includes(r))?.[1] ?? '/onboard'))
      .catch(() => router.replace('/login'));
  }, [router]);
  return <main className="center"><p className="muted">Loading…</p></main>;
}
