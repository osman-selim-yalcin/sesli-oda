#!/usr/bin/env node
/**
 * Exports 100% of sesli-oda's 6 tables directly via PostgREST using
 * SUPABASE_URL + SUPABASE_SECRET_KEY (no Postgres password needed) and
 * emits a self-contained SQL restore script to stdout.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SECRET_KEY=... node deploy/postgres/export-via-api.mjs > agalar_data.sql
 */

const BASE = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_SECRET_KEY || '';
if (!BASE || !KEY) {
  console.error('SUPABASE_URL ve SUPABASE_SECRET_KEY gerekli.');
  process.exit(1);
}

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };

// Foreign-key safe insertion order
const TABLES = [
  'accounts',
  'sessions',
  'room_state',
  'rooms',
  'room_requests',
  'room_members',
];

function sqlVal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') {
    return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

async function fetchAll(table) {
  const rows = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const res = await fetch(`${BASE}/rest/v1/${table}?select=*`, {
      headers: { ...headers, Range: `${offset}-${offset + page - 1}` },
    });
    if (!res.ok) throw new Error(`${table}: ${res.status} ${await res.text()}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < page) break;
  }
  return rows;
}

(async () => {
  const out = ['-- Exported from sesli-oda via PostgREST API', 'begin;'];
  for (const table of TABLES) {
    const rows = await fetchAll(table);
    console.error(`  exported ${table}: ${rows.length} rows`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const colList = cols.map((c) => `"${c}"`).join(', ');
      const valList = cols.map((c) => sqlVal(row[c])).join(', ');
      out.push(`insert into public."${table}" (${colList}) values (${valList}) on conflict do nothing;`);
    }
  }
  out.push(
    "select setval(pg_get_serial_sequence('public.room_requests', 'id'), coalesce((select max(id) from public.room_requests), 1), true);",
  );
  out.push('commit;');
  process.stdout.write(out.join('\n') + '\n');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
