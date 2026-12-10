#!/usr/bin/env node
/**
 * Downloads every object from sesli-oda's Supabase Cloud "media" bucket
 * (avatars, custom sfx, card images) into local MEDIA_DIR (/srv/sesli-oda/media)
 * alongside `.type` content-type metadata files.
 *
 * Usage:
 *   SOURCE_URL=https://<ref>.supabase.co \
 *   SOURCE_SERVICE_KEY=<eski supabase secret key> \
 *   MEDIA_DIR=/srv/sesli-oda/media \
 *   node deploy/postgres/sync-media.mjs
 */
const fs = require('node:fs/promises');
const path = require('node:path');

const SOURCE_URL = (process.env.SOURCE_URL || '').replace(/\/+$/, '');
const SOURCE_KEY = process.env.SOURCE_SERVICE_KEY || '';
const MEDIA_DIR = path.resolve(process.env.MEDIA_DIR || '/srv/sesli-oda/media');
const BUCKET = process.env.BUCKET || 'media';

if (!SOURCE_URL || !SOURCE_KEY) {
  console.error('SOURCE_URL ve SOURCE_SERVICE_KEY gerekli.');
  process.exit(1);
}

const headers = { apikey: SOURCE_KEY, Authorization: `Bearer ${SOURCE_KEY}` };

async function listPrefix(prefix = '') {
  const out = [];
  let offset = 0;
  const limit = 100;
  while (true) {
    const res = await fetch(`${SOURCE_URL}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit, offset }),
    });
    if (!res.ok) throw new Error(`list ${prefix}: ${res.status} ${await res.text()}`);
    const items = await res.json();
    if (!Array.isArray(items) || items.length === 0) break;
    for (const item of items) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        out.push(...(await listPrefix(fullPath)));
      } else {
        out.push({ path: fullPath, mime: item.metadata?.mimetype || 'application/octet-stream' });
      }
    }
    if (items.length < limit) break;
    offset += limit;
  }
  return out;
}

(async () => {
  await fs.mkdir(MEDIA_DIR, { recursive: true });
  const files = await listPrefix('');
  console.log(`"${BUCKET}" bölmesinde ${files.length} dosya bulundu -> ${MEDIA_DIR}`);
  for (const item of files) {
    const encoded = item.path.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`${SOURCE_URL}/storage/v1/object/${BUCKET}/${encoded}`, { headers });
    if (!res.ok) throw new Error(`indirilemedi ${item.path}: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const contentType = res.headers.get('content-type') || item.mime;
    const dest = path.resolve(MEDIA_DIR, item.path);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buf);
    await fs.writeFile(`${dest}.type`, contentType, 'utf8');
    console.log(`  ok ${item.path} (${contentType})`);
  }
  console.log('Tamamlandı.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
