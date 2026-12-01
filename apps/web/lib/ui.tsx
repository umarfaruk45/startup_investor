'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { api, ApiError, label, session } from './api';

export interface Me {
  id: string;
  email: string;
  name: string;
  roles: string[];
  verificationStatus: string;
}

/** Loads data with loading and error states; `reload` re-runs it. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Runs an action, shows its error, and calls `after` on success. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, after?: () => unknown) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await after?.();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

const NAV: { href: string; label: string; roles: string[] }[] = [
  { href: '/startup', label: 'My startup', roles: ['startup_owner', 'startup_member'] },
  { href: '/investor', label: 'My matches', roles: ['investor', 'investor_team'] },
  { href: '/review', label: 'Reviews', roles: ['reviewer', 'admin'] },
  { href: '/deals', label: 'Deals', roles: ['startup_owner', 'investor', 'finance', 'admin'] },
  { href: '/finance', label: 'Invoices', roles: ['finance'] },
  { href: '/accelerator', label: 'Cohorts', roles: ['accelerator_admin', 'accelerator_member'] },
  { href: '/admin', label: 'Operations', roles: ['admin'] },
];

export function Shell({ children, need }: { children: (me: Me) => ReactNode; need?: string[] }) {
  const router = useRouter();
  const path = usePathname();
  const me = useLoad(() => api<Me>('/me'), []);

  useEffect(() => {
    if (!session.get()) router.replace('/login');
  }, [router]);
  useEffect(() => {
    if (me.error && /token|401/i.test(me.error)) {
      session.clear();
      router.replace('/login');
    }
  }, [me.error, router]);

  if (me.loading && !me.data) return <main className="page"><p className="muted">Loading…</p></main>;
  if (me.error || !me.data) return <main className="page"><div className="alert">{me.error ?? 'Not signed in'}</div><Link href="/login">Sign in</Link></main>;
  const user = me.data;
  if (user.roles.length === 0 && path !== '/onboard') {
    router.replace('/onboard');
    return null;
  }
  const allowed = !need || need.some((r) => user.roles.includes(r));
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">Matchpoint</Link>
        <nav>
          {NAV.filter((n) => n.roles.some((r) => user.roles.includes(r))).map((n) => (
            <Link key={n.href} href={n.href} className={path?.startsWith(n.href) ? 'active' : ''}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <span className="muted small">{user.name} · {user.roles.map(label).join(', ')}</span>
          <button className="link" onClick={() => { session.clear(); router.replace('/login'); }}>Sign out</button>
        </div>
      </header>
      <main className="page">{allowed ? children(user) : <div className="alert">You don’t have access to this page.</div>}</main>
    </>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

const TONES: Record<string, 'good' | 'warn' | 'bad' | 'info' | 'neutral'> = {
  accepted: 'good', meeting_booked: 'info', meeting_held: 'good', closed: 'good', passed: 'good', paid: 'good', verified: 'good', clean: 'good',
  investor_confirmed: 'info', invoiced: 'info', issued: 'info', reviewer_assigned: 'info', in_review: 'info', ai_prechecked: 'info',
  declined: 'bad', not_passed: 'bad', disputed: 'bad', infected: 'bad', failed: 'bad', cancelled: 'neutral', expired: 'neutral',
  pending: 'warn', sent: 'warn', reported: 'warn', scanning: 'warn', unverified: 'warn', documents_uploaded: 'info', recheck_requested: 'warn',
};
export const Status = ({ s }: { s: string }) => <Badge tone={TONES[s] ?? 'neutral'}>{label(s)}</Badge>;

export const ErrorText = ({ error }: { error: string | null }) => (error ? <div className="alert" role="alert">{error}</div> : null);

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
