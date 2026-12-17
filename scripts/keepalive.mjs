// Hält das kostenlose Supabase-Projekt wach: Supabase pausiert es nach 7 Tagen ohne Datenbank-Aktivität.
// Läuft per GitHub Actions alle 3 Tage (.github/workflows/keepalive.yml) und macht echte Datenbank-Zugriffe:
//  1. schreibt einen Zeitstempel (Funktion keepalive() aus supabase/setup.sql)
//  2. liest die Posts wie die App
// Schlägt ein Zugriff fehl (z. B. weil das Projekt doch pausiert ist), schlägt der Workflow fehl
// und GitHub schickt dem Repo-Besitzer eine E-Mail.
import { HUB } from '../js/hub-config.js';

const url = (HUB.url || '').trim().replace(/\/+$/, '');
const key = (HUB.anonKey || '').trim();
if (!url || !key) { console.log('Sample Hub nicht konfiguriert – nichts zu tun.'); process.exit(0); }
const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };

async function call(label, path, opts = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
      const text = await r.text();
      if (r.ok) { console.log(`${label}: OK ${text.slice(0, 80)}`); return { ok: true, status: r.status }; }
      console.log(`${label}: HTTP ${r.status} ${text.slice(0, 200)}`);
      if (r.status === 404) return { ok: false, status: 404 };
    } catch (e) { console.log(`${label}: ${e.message}`); }
    await new Promise((res) => setTimeout(res, 15000 * attempt));
  }
  return { ok: false };
}

const beat = await call('Herzschlag', '/rest/v1/rpc/keepalive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
if (beat.status === 404) console.log('Hinweis: Funktion keepalive() fehlt – supabase/setup.sql im SQL Editor erneut ausführen. Lesen reicht vorerst aus.');
const read = await call('Posts lesen', '/rest/v1/posts?select=id&limit=1');
if (!read.ok) {
  console.log('::error::Supabase nicht erreichbar – evtl. pausiert. Im Supabase-Dashboard „Restore project“ klicken.');
  process.exit(1);
}
