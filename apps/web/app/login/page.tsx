'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, label, session } from '@/lib/api';
import { ErrorText, useAction } from '@/lib/ui';

/**
 * Development sign-in: pick a seeded user. In production this page redirects
 * to the managed auth provider (email, Google, LinkedIn; ADR-011).
 */
export default function Login() {
  const router = useRouter();
  const [users, setUsers] = useState<{ email: string; name: string; roles: string[] }[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const action = useAction();

  useEffect(() => {
    api('/dev/users', { auth: false }).then(setUsers).catch((e) => setLoadError(e.message));
  }, []);

  const signIn = (email: string) =>
    action.run(async () => {
      const { token } = await api<{ token: string }>('/dev/login', { body: { email }, auth: false });
      session.set(token);
      router.replace('/');
    });

  return (
    <main className="center">
      <div className="card" style={{ width: 'min(480px, 100%)' }}>
        <div>
          <h1>Sign in</h1>
          <p className="muted small">Development mode: choose a seeded account. Production uses the managed sign-in provider.</p>
        </div>
        <ErrorText error={loadError && `Could not reach the API (${loadError}). Is it running, and is the database seeded?`} />
        <ErrorText error={action.error} />
        <div className="stack">
          {users?.map((u) => (
            <button key={u.email} onClick={() => signIn(u.email)} disabled={action.busy} style={{ textAlign: 'left' }}>
              <b>{u.name}</b> <span className="muted small">· {u.roles.map(label).join(', ') || 'no role yet'} · {u.email}</span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
