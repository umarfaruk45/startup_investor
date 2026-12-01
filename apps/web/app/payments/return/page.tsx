import Link from 'next/link';

export default function PaymentReturn() {
  return (
    <main className="center">
      <div className="card" style={{ width: 'min(420px, 100%)' }}>
        <h1>Payment received</h1>
        <p className="muted">It can take a few seconds to confirm. Your readiness check will appear on your startup page.</p>
        <Link href="/startup">Back to my startup</Link>
      </div>
    </main>
  );
}
