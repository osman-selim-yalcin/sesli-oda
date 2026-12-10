// Kalıcı depolama (Supabase veya kendi sunucundaki Postgres + PostgREST + yerel MEDIA_DIR).
// Oda başına durum (önceden çalanlar, özel efektler, tier listler) room_state tablosunda JSON olarak;
// efekt sesleri, avatarlar ve kart resimleri MEDIA_DIR ayarlıysa yerel diskte, değilse Supabase "media" bölmesinde durur.
// Ne POSTGREST_URL ne de SUPABASE_URL + SUPABASE_SECRET_KEY varsa hiçbir şey kaydedilmez, her şey hafızada kalır.

const fs = require('node:fs/promises');
const path = require('node:path');

const BASE = process.env.SUPABASE_URL?.replace(/\/$/, '') || '';
const REST_BASE = process.env.POSTGREST_URL?.replace(/\/$/, '') || (BASE ? `${BASE}/rest/v1` : '');
const KEY = process.env.SUPABASE_SECRET_KEY || '';
const MEDIA_DIR = process.env.MEDIA_DIR ? path.resolve(process.env.MEDIA_DIR) : '';
const BUCKET = 'media';
const SAVE_DELAY = 1500;  // ms; art arda gelen değişiklikler tek yazmada birleşir
const RETRY_DELAY = 10000; // ms

const headers = () => ({ apikey: KEY, Authorization: `Bearer ${KEY}` });
const timeout = () => AbortSignal.timeout(10000);

const store = {
  // Açılışta okuma başarısız olursa yazma da kapatılır; yoksa boş hafıza eski kayıtların üstüne yazılır.
  enabled: Boolean(REST_BASE && KEY),
};

async function check(res, what) {
  if (!res.ok) throw new Error(`${what} ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

function safeMediaPath(relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  if (!clean || clean.includes('\0')) return null;
  const full = path.resolve(MEDIA_DIR, clean);
  if (full !== MEDIA_DIR && !full.startsWith(MEDIA_DIR + path.sep)) return null;
  return full;
}

// [{ room, kind, data }]
store.loadAll = async () => {
  const res = await fetch(`${REST_BASE}/room_state?select=room,kind,data`, { headers: headers(), signal: timeout() });
  return (await check(res, 'okuma')).json();
};

async function upsert(room, kind, data) {
  const res = await fetch(`${REST_BASE}/room_state`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ room, kind, data, updated_at: new Date().toISOString() }),
    signal: timeout(),
  });
  await check(res, 'yazma');
}

// Hesap ve oturum tabloları için: hata olursa fırlatır, çağıran karar verir.
// filter PostgREST biçiminde, ör. "id=eq.osman".

store.select = async (table, filter) => {
  const res = await fetch(`${REST_BASE}/${table}?${filter}`, { headers: headers(), signal: timeout() });
  return (await check(res, `${table} okuma`)).json();
};

store.insert = async (table, row) => {
  if (!store.enabled) return;
  const res = await fetch(`${REST_BASE}/${table}`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
    signal: timeout(),
  });
  await check(res, `${table} ekleme`);
};

// Eklenen satırı geri döndürür (veritabanının verdiği id gerekince); kayıt kapalıyken null.
store.insertReturning = async (table, row) => {
  if (!store.enabled) return null;
  const res = await fetch(`${REST_BASE}/${table}`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(row),
    signal: timeout(),
  });
  await check(res, `${table} ekleme`);
  return (await res.json())[0] ?? null;
};

store.update = async (table, filter, patch) => {
  if (!store.enabled) return;
  const res = await fetch(`${REST_BASE}/${table}?${filter}`, {
    method: 'PATCH',
    headers: { ...headers(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(patch),
    signal: timeout(),
  });
  await check(res, `${table} güncelleme`);
};

store.remove = async (table, filter) => {
  if (!store.enabled) return;
  const res = await fetch(`${REST_BASE}/${table}?${filter}`, { method: 'DELETE', headers: headers(), signal: timeout() });
  await check(res, `${table} silme`);
};

const pending = new Map(); // `${oda}\n${tür}` -> { timer, room, kind, getData }

// Kaydı biraz geciktirir; o sürede gelen değişiklikler de aynı yazmaya girer.
store.save = (room, kind, getData) => {
  if (!store.enabled) return;
  const key = `${room}\n${kind}`;
  clearTimeout(pending.get(key)?.timer);
  const job = { room, kind, getData, timer: null };
  job.timer = setTimeout(() => run(key, job), SAVE_DELAY);
  pending.set(key, job);
};

async function run(key, job) {
  if (pending.get(key) === job) pending.delete(key);
  try {
    await upsert(job.room, job.kind, job.getData());
  } catch (err) {
    console.warn('kayıt', job.kind, err.message);
    if (!pending.has(key)) {
      job.timer = setTimeout(() => run(key, job), RETRY_DELAY);
      pending.set(key, job);
    }
  }
}

// Kapanırken bekleyen kayıtları hemen yazar.
store.flush = () =>
  Promise.all([...pending].map(([key, job]) => {
    clearTimeout(job.timer);
    return run(key, job);
  }));

// Başarılıysa true döner (kayıt kapalıyken de: yazılacak yer yok).
store.putFile = async (relPath, buf, type) => {
  if (!store.enabled) return true;
  if (MEDIA_DIR) {
    const full = safeMediaPath(relPath);
    if (!full) return false;
    try {
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, buf);
      if (type) await fs.writeFile(`${full}.type`, String(type), 'utf8');
      return true;
    } catch (err) {
      console.warn('dosya', relPath, err.message);
      return false;
    }
  }
  if (!BASE) return false;
  try {
    const res = await fetch(`${BASE}/storage/v1/object/${BUCKET}/${relPath}`, {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': type, 'x-upsert': 'true' },
      body: buf,
      signal: timeout(),
    });
    await check(res, 'yükleme');
    return true;
  } catch (err) {
    console.warn('dosya', relPath, err.message);
    return false;
  }
};

// { buf, type } ya da yoksa null
store.getFile = async (relPath) => {
  if (!store.enabled) return null;
  if (MEDIA_DIR) {
    const full = safeMediaPath(relPath);
    if (!full) return null;
    try {
      const buf = await fs.readFile(full);
      let type = 'application/octet-stream';
      try {
        type = (await fs.readFile(`${full}.type`, 'utf8')).trim() || type;
      } catch {
        if (relPath.endsWith('.wav')) type = 'audio/wav';
        else if (relPath.endsWith('.webp')) type = 'image/webp';
        else if (relPath.endsWith('.png')) type = 'image/png';
        else if (relPath.endsWith('.jpg') || relPath.endsWith('.jpeg')) type = 'image/jpeg';
      }
      return { buf, type };
    } catch {
      return null;
    }
  }
  if (!BASE) return null;
  try {
    const res = await fetch(`${BASE}/storage/v1/object/${BUCKET}/${relPath}`, { headers: headers(), signal: timeout() });
    if (!res.ok) return null;
    return { buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') };
  } catch {
    return null;
  }
};

store.deleteFile = (relPath) => {
  if (!store.enabled) return;
  if (MEDIA_DIR) {
    const full = safeMediaPath(relPath);
    if (!full) return;
    fs.unlink(full).catch(() => {});
    fs.unlink(`${full}.type`).catch(() => {});
    return;
  }
  if (!BASE) return;
  fetch(`${BASE}/storage/v1/object/${BUCKET}/${relPath}`, { method: 'DELETE', headers: headers(), signal: timeout() })
    .catch((err) => console.warn('dosya silme', relPath, err.message));
};

module.exports = store;
