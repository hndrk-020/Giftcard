const q = new URLSearchParams(location.search);
const eur = (c) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(c / 100);
const o = await fetch('/api/payments/mock/' + encodeURIComponent(q.get('order'))).then((r) => r.json());
document.getElementById('merchant').textContent = `${o.tenant} · order ${o.number}`;
document.getElementById('amount').textContent = eur(o.total);
document.getElementById('method').textContent = `${(q.get('method') || '').toUpperCase()}${q.get('issuer') ? ' · ' + q.get('issuer') : ''}`;
async function done(result) {
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));
  await fetch('/api/payments/mock/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order: q.get('order'), ref: q.get('ref'), result }) });
  const ret = q.get('ret') || '/';
  location.href = ret.startsWith('/') ? ret : '/';
}
document.getElementById('pay').onclick = () => done('paid');
document.getElementById('fail').onclick = () => done('failed');
