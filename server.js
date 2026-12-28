const path = require('path');
const crypto = require('crypto');
const http = require('http');
const zlib = require('zlib');
const express = require('express');
const { Server } = require('socket.io');

// Bilgisayarda .env dosyasından ortam değişkenleri (Render'da panelden gelir).
try {
  process.loadEnvFile();
} catch {}
const store = require('./store');
const videos = require('./videos'); // yüklenen video dosyaları (parça parça yükleme, oynatma, silme)
const { clientKey } = require('./clientip'); // deneme sınırı anahtarı: gerçek adres (CLIENT_IP_HEADER), IPv6'da /64
const accounts = require('./accounts');
const roomStore = require('./rooms'); // oda kayıtları (canlı durum aşağıdaki rooms haritasında)
const merge = require('./merge'); // oda birleştirme durumu (aşağıda "Oda birleştirme" bölümü bağlar)
const mutes = require('./mutes'); // moderatör susturması (aşağıda "Susturma" bölümü bağlar)
const colors = require('./colors'); // oda içi avatar renkleri
const hedef = require('./games/hedef');

const PORT = process.env.PORT || 3030;
const MAX_USERS = 10; // oda başına; birleşik odada her odadan bu kadar (toplam iki katı)
const SHARED = 'ortak';    // room_state'te bütün odaların ortak kaydı (skor tabloları, öneriler); oda adı olamaz
const JOINED = '@joined';  // Socket.IO odası: bir odaya girmiş bütün soketler (ortak tablolar buraya yayılır)
const LOBBY = '@lobby';    // Socket.IO odası: oda listesinde bekleyen (hello demiş, odada olmayan) soketler
const RADIO_COOLDOWN = 1000; // ms; bir kişi radyoyu bu sıklıktan fazla değiştiremez
const VIDEO_ID = /^[\w-]{11}$/;
const TWEET_ID = /^x:(\d{1,25})$/; // X (Twitter) postu; videoId olarak "x:<post no>" tutulur
const FILE_ID = /^f:([0-9a-f-]{36})$/; // yüklenen video dosyası; videoId olarak "f:<dosya no>" tutulur
const SFX_IDS = new Set(['clap', 'rimshot', 'ding', 'sad', 'tada', 'boom']);
const SFX_COOLDOWN = 600; // ms; efekt spam'ini engeller
const CUSTOM_SFX_MAX = 12;               // odadaki en fazla özel efekt; dolunca en eski silinir
const CUSTOM_SFX_MAX_BYTES = 300 * 1024; // istemci 4 sn mono WAV'a çevirip gönderir (~170 KB)
const CUSTOM_SFX_COOLDOWN = 5000;        // ms
const REACTIONS = ['🔥', '😂', '😍', '👏', '💀', '😴'];
const CHAT_HISTORY = 50;
const PLAY_HISTORY = 200; // önceden çalanlar listesinde tutulan şarkı sayısı  // odaya yeni girene gösterilen son mesaj sayısı
const CHAT_MAX_LENGTH = 500;
const CHAT_COOLDOWN = 300; // ms
const TIERLIST_MAX = 50;       // odadaki en fazla tier list
const TIERLIST_PER_USER = 10;  // bir kişinin en fazla tier listi
const TIERLIST_TITLE_MAX = 60;
const TIER_MAX = 12;           // bir listedeki en fazla satır (S, A, B...)
const TIER_NAME_MAX = 24;
const CARD_MAX = 100;          // bir listedeki en fazla kart
const CARD_TEXT_MAX = 60;
const CARD_IMAGE_MAX_BYTES = 200 * 1024; // istemci küçültüp gönderir (~20-40 KB)
const CARD_COOLDOWN = 300;     // ms
const DEFAULT_TIERS = ['S', 'A', 'B', 'C', 'D'];
const TIMING_TARGET_MIN = 3;   // sn; süre tahmini oyununun hedefi
const TIMING_TARGET_MAX = 120;
const TIMING_RANDOM = [5, 30]; // "rastgele" hedef bu aralıktan
const RACE_TARGETS = [3, 10];   // yarış hedefleri bu aralıktan (sn)
const RACE_COUNTDOWN = 3000;    // ms; her turdan önce ortak geri sayım
const RACE_REVEAL = 3500;       // ms; tur sonuçları bu kadar görünür, sonra sonraki tur
const RACE_MISS = 10000;        // ms; durdurmayan o tur için bu kadar fark yemiş sayılır
const TIMING_RESULTS = 100;    // istemciye giden son deneme sayısı (her kişinin her hedefteki en iyisi de gider)
const TIMING_LOG = 5000;       // kayıtta tutulan en fazla deneme
const TIMING_COOLDOWN = 1000;  // ms
const ESEK_COOLDOWN = 4000;    // ms; yöneticinin eşeği art arda çıkarması
const RACE_ROUNDS = [3, 5, 10]; // yarışta seçilebilen tur sayıları
const DINO_COUNTDOWN = 5000;   // ms; dinozor oyunu başlamadan önce
const DINO_MAX_TIME = 20 * 60 * 1000; // bundan uzun süren oyun bitmiş sayılır
// Jef (kusursuz koşan bot) hep azami hızda koşar; azami hız zamanla artar (oyundaki DINO_PACE ile aynı olmalı).
const DINO_PACE = { runStart: 460, runAccel: 30, runMax: 1400 };
const DINO_SILENT = 3000; // ms; bu kadar konum göndermeyen oyuncu (sekmesi kapalı, bağlantısı kopmuş) ölmüş sayılır
const DINO_BOARD = 10; // her mod için saklanan en iyi skor sayısı
const DINO_BOARD_MODES = ['auto', 'hold', 'tap']; // 'auto' şu anki tek mod; diğerleri eski skorlar // en öndekinin bu kadar gerisinde kalan ölür (oyundaki ekran payı + gecikme payı)
const KELIME_TIME = 7 * 60 * 1000; // ms; her turda bilenlerin hedef kelimeyi bulmak için süresi
const KELIME_TURN = 10000;       // ms; anlatıcının gelen her kelimeyi yerleştirme süresi
const KELIME_QUEUE = 4;          // yerleştirilmeyi bekleyen bu kadar kelime varken yeni tahmin yazılamaz
const KELIME_COOLDOWN = 5000;    // ms; bir oyuncunun iki tahmini arasında en az
const KELIME_REVEAL = 3000;      // ms; tur başlayınca hedef kelime anlatıcının ekranında kalır
const KELIME_COUNTDOWN = 3000;   // ms; ardından herkeste 3, 2, 1
const KELIME_ROLLS = 6;          // "rastgele": ilk kelime + 5 kez değiştirme
const KELIME_PLAYERS = 6;        // bir anlatıcı + 5 bilen (odada 10 kişi olsa da)
const DINO_PLAYERS = 7;          // dinozor lobisi (bot dahil): daha fazlası tuvalin solundan taşar
const KELIME_MAX_LENGTH = 50;
const KELIME_POOL_MAX = 1000;    // odanın kelime havuzundaki en fazla kelime
const KELIME_WORDS_MAX = 200;    // bir turda yazılabilecek en fazla tahmin
const KELIME_TOP = 15;           // puan alan ilk kelime sayısı (1. kelime 15 puan, 15. kelime 1 puan)
const KELIME_NARRATOR = 10;      // anlatıcı: kelime bulunursa +10, bulunamazsa -10
const KELIME_RECENT = 20;        // son çıkan bu kadar kelime tekrar seçilmez (havuz yeterliyse)
const KELIME_COLORS = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#cc5de8', '#ff922b', '#20c997'];
// Bot: tek başına oynarken oyunların gidişatını görmek için rastgele oynar (iyi oynamaz).
// Adında emoji olduğu için hiçbir hesabın adıyla çakışmaz.
const BOT = 'Bot 🤖';
const BOT_WORDS = ['ev', 'deniz', 'kitap', 'araba', 'güneş', 'kedi', 'ağaç', 'su', 'ateş', 'telefon', 'müzik', 'okul', 'yol',
  'kahve', 'çay', 'bulut', 'yağmur', 'kar', 'dağ', 'şehir', 'para', 'zaman', 'rüya', 'oyun', 'film', 'renk', 'ışık', 'gece',
  'sabah', 'yemek', 'ekmek', 'elma', 'balık', 'kuş', 'köpek', 'çiçek', 'masa', 'kapı', 'pencere', 'saat', 'ayakkabı', 'şapka',
  'tren', 'uçak', 'gemi', 'futbol', 'şarkı', 'resim', 'kalem', 'defter', 'bilgisayar', 'internet', 'yaz', 'kış', 'bahar',
  'sonbahar', 'dost', 'aile', 'bebek', 'doktor', 'hastane', 'market', 'pazar', 'tatil', 'plaj', 'orman', 'nehir', 'göl'];
const rand = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Oyun önerileri: alan adı -> en fazla uzunluk (istemcideki formla aynı alanlar)
const ONERI_FIELDS = {
  ad: 60, ozet: 200, tur: 40, ilham: 300,
  minOyuncu: 2, maxOyuncu: 2, takim: 60, roller: 1000, ses: 60,
  baslangic: 1000, akis: 2000, bitis: 1000, sure: 20, turSayisi: 200,
  ekran: 2000, pc: 1000, telefon: 1000, zaman: 1000,
  puan: 1500, kazanan: 1000, skorTablosu: 60,
  icerik: 1500, kenar: 1500, notlar: 2000, onem: 2,
};
const ONERI_REQUIRED = ['ad', 'ozet', 'baslangic', 'akis', 'bitis', 'puan'];
const ONERI_STATUS = ['bekliyor', 'eklenecek', 'eklenmeyecek', 'eklendi', 'silindi'];
const ONERI_PER_USER = 20;      // bir kişinin bekleyen en fazla önerisi
const ONERI_COOLDOWN = 20000;   // ms
const ONERI_REFRESH = 60000;    // ms; kayıttaki durum değişiklikleri bu aralıkla okunur
const IMAGE_MAX_BYTES = 3 * 1024 * 1024; // istemci zaten küçültüp gönderir
const YAPBOZ_MAX_BYTES = 6 * 1024 * 1024; // yapboz resmi (uzun kenar 4000 px'e kadar, keskin parça için)
const IMAGE_COOLDOWN = 2000; // ms
// Dosyanın ilk baytlarıyla gerçekten resim olduğunu doğrularız (uzantıya/türe güvenmeyiz).
const IMAGE_TYPES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  'image/gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

const app = express();
// Cloudflare hiçbir yanıtı önbelleğe almasın: dağıtım anında gelen bir 404'ü saatlerce saklayıp yeni dosyayı
// göstermemişti. "no-cache" ile Cloudflare geçirir (BYPASS); tarayıcı her seferinde ETag ile sorar, değişmediyse 304.
// Kendi Cache-Control'ünü koyan yollar (resimler, ses kayıtları: private) bunu ezer; onlar da Cloudflare'de tutulmaz.
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});
app.use('/sfx', express.static(path.join(__dirname, 'public/sfx'), { cacheControl: false }));
app.use(express.static(path.join(__dirname, 'public'), { cacheControl: false }));
// Radyo haritasının istasyon listesi (bir kez indirilir, tarayıcı saklar; Cloudflare saklamaz)
app.get('/radio/stations', async (req, res) => {
  try {
    await (radioPayload ? null : loadRadio());
  } catch {
    return res.status(503).json({ error: 'Radyo listesi şu an alınamıyor.' });
  }
  const { json, gzip, etag } = radioPayload;
  res.set({ 'Cache-Control': 'private, max-age=3600', ETag: etag, 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' });
  if (req.get('if-none-match') === etag) return res.status(304).end();
  if (/\bgzip\b/.test(req.get('accept-encoding') || '')) return res.set('Content-Encoding', 'gzip').send(gzip);
  res.send(json);
});
// Sayfanın ekranları kendi adresinde açılır; hepsi aynı sayfadır: / oda listesi, /uyeler, /oda/<id> ve
// odanın içindeki ekranlar (/oda/<id>/gecmis, /oda/<id>/oyunlar/kelime, /oda/<id>/radyo ...).
app.get(/^\/(uyeler|oda\/[\w-]+(\/[\w-]*)*)\/?$/, (req, res) => res.sendFile('index.html', { root: path.join(__dirname, 'public') }));
// Tek oda zamanının adresleri genel odasına gider (kayıtlı linkler bozulmasın).
app.get(/^\/(gecmis|oyunlar|radyo)(\/[\w-]*)*\/?$/, (req, res) => res.redirect(302, `/oda/genel${req.url}`));
accounts.setup(app, {
  imageTypes: IMAGE_TYPES,
  onProfile: (name, avatar) => io.emit('profile', { name, avatar }),
  online: () => [...rooms.values()].flatMap((room) => [...room.users.values()].map((u) => u.name)),
  onRevoke: (key, opts) => revokeSockets(key, opts),
});
roomStore.setup(app, {
  live: mergeLive,
  onChange: (kind, info) => {
    if (kind === 'settings') io.to(info.id).emit('room:theme', { id: info.id, theme: info.theme });
    // Sahip değişti: odadakiler (birleşikse misafir kökenlilerin bulunduğu ev sahibi oda dahil) rollerini tazeler.
    else if (kind === 'roles') io.to([...new Set([info.id, merge.hostOf(info.id)])]).emit('room:roles', { id: info.id });
    else if (kind === 'closed') closeRoom(info);
    else if (kind === 'rooms') roomsChanged();
    else if (kind === 'request') {
      // Site yöneticisinin bütün soketlerine (listede ya da odada)
      for (const [key, set] of socketsByKey) {
        if (accounts.isAdmin(key)) for (const s of set) s.emit('room-request', { pending: info.pending });
      }
      // İsteyen hesabın bütün soketlerine karar (listedeki durum satırı yenilenmeden güncellensin)
      if (info.decided) {
        const { key, status, name } = info.decided;
        for (const s of onlineSockets(key)) s.emit('room-request:decided', { status, name });
      }
    }
  },
});

// ---------- Oda listesi (canlı) ----------

const socketsByKey = new Map(); // hesap anahtarı -> Set<soket>: hello ya da join ile kimliklenmiş bağlı soketler
// Bir hesabın bağlı bütün soketleri (listede ya da odada).
const onlineSockets = (key) => [...(socketsByKey.get(key) || [])];

// Soketi hesaba bağlar; soket ömrü boyunca tek hesaba aittir. Başka hesaba bağlıysa false.
function bindAccount(socket, account) {
  const bound = socket.data.account;
  if (bound) return bound.key === account.key;
  socket.data.account = account;
  if (!socketsByKey.has(account.key)) socketsByKey.set(account.key, new Set());
  socketsByKey.get(account.key).add(socket);
  return true;
}
// Soketin hangi oturumla bağlandığı (oturum kapanınca bağlantı da kesilsin). Test belirteçleri de aynı özetle.
function bindToken(socket, token) {
  socket.data.tokenHash = accounts.sha256(String(token));
}
// Kapanan oturumların soketleri: keepHash dışındakiler ya da yalnız onlyHash. Soket atılır; normal
// kopma yolu onu odasından çıkarır (odadakilere user-left gider).
function revokeSockets(key, { keepHash, onlyHash } = {}) {
  for (const socket of onlineSockets(key)) {
    const hash = socket.data.tokenHash;
    if (onlyHash ? hash !== onlyHash : hash === keepHash) continue;
    socket.emit('kicked', { reason: 'Oturumun kapatıldı, tekrar giriş yap.', auth: true });
    socket.disconnect(true);
  }
}
function unbindAccount(socket) {
  const key = socket.data.account?.key;
  const set = key && socketsByKey.get(key);
  if (!set) return;
  set.delete(socket);
  if (!set.size) socketsByKey.delete(key);
}
const OTHER_ACCOUNT = { error: 'Bu bağlantı başka bir hesaba ait; sayfayı yenile.', auth: true };
const SESSION_GONE = { error: 'Oturumun kapanmış, tekrar giriş yap.', auth: true };

const roomList = (account) => roomStore.all().map((r) => roomStore.view(r, account));

// Liste değişti: art arda değişiklikler ROOMS_COALESCE içinde toplanır, sonra listedeki her sokete
// kendi hesabına göre (role) hesaplanmış liste gider.
const ROOMS_COALESCE = 300; // ms
let roomsTimer = null;
function roomsChanged() {
  if (roomsTimer) return;
  roomsTimer = setTimeout(() => {
    roomsTimer = null;
    for (const id of io.sockets.adapter.rooms.get(LOBBY) || []) {
      const socket = io.sockets.sockets.get(id);
      if (!socket?.data.account) continue;
      try {
        socket.emit('rooms', { rooms: roomList(socket.data.account) });
      } catch (err) {
        console.warn('oda listesi', err.message); // bozuk bir kayıt yalnız bu soketi atlatsın, sunucu düşmesin
      }
    }
  }, ROOMS_COALESCE);
}
// Odadan çıkan (atılan, oda kapanan, girişi yarım kalan) kimlikli soket listeye döner.
function backToLobby(socket) {
  if (socket.connected && socket.data.account) socket.join(LOBBY);
}

// ICE sunucuları: STUN herkese yeter, ama mobil hat ve bazı modemlerde (CGNAT) doğrudan
// bağlantı kurulamaz; o zaman ses TURN sunucusu üzerinden geçer.
// Cloudflare TURN (CF_TURN_KEY_ID + CF_TURN_API_TOKEN, ayda 1 TB ücretsiz) ya da
// sabit bir TURN sunucusu (TURN_URL, TURN_USERNAME, TURN_CREDENTIAL) kullanılabilir.
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const TURN_TTL = 24 * 3600; // sn
let cfTurn = null; // { iceServers, expires }

async function cloudflareTurn() {
  if (cfTurn && cfTurn.expires > Date.now()) return cfTurn.iceServers;
  const res = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${process.env.CF_TURN_KEY_ID}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TURN_TTL }),
      signal: AbortSignal.timeout(5000),
    }
  );
  if (!res.ok) throw new Error(`Cloudflare TURN ${res.status}`);
  const { iceServers } = await res.json();
  // Bilgiler süresi dolmadan yenilensin: yarı ömürde tazelenir.
  cfTurn = { iceServers: [].concat(iceServers), expires: Date.now() + (TURN_TTL / 2) * 1000 };
  return cfTurn.iceServers;
}

// Yüklenen videolar: parçalar PUT ile gelir (her biri 8 MB; Cloudflare tek istekte 100 MB'tan fazlasını almaz),
// izleyiciler dosyayı aralık istekleriyle çeker (sarma için).
app.put('/video-upload/:id/:index', videos.chunkHandler);
app.get('/video-file/:name', videos.serveHandler);

// Odalarda çalan ya da sırada bekleyen yüklenmiş videolar silinmez.
function videosInUse() {
  const ids = new Set();
  for (const room of rooms.values()) {
    for (const item of [room.current, ...room.queue]) {
      const id = item?.videoId?.match(FILE_ID)?.[1];
      if (id) ids.add(id);
    }
  }
  return ids;
}
// Oda başına yüklenen videolar listesi; dosya eklenince/silinince odaya gönderilir.
videos.setOnChange((code) => io.to(code).emit('videos', videos.list(code)));
// 720p kopya hazır olunca çalan/sıradaki öğelerin kaynakları güncellenir; "otomatik" kalitedekiler ona geçer.
videos.setOnTranscoded((id) => {
  for (const room of rooms.values()) {
    let changed = false;
    for (const item of [room.current, ...room.queue]) {
      if (item?.videoId === `f:${id}`) {
        Object.assign(item, videos.item(id));
        changed = true;
      }
    }
    if (changed) broadcastMedia(room.code);
  }
});
setInterval(() => videos.sweep().catch((err) => console.warn('video temizliği', err.message)), 10 * 60 * 1000).unref();

app.get('/config', async (req, res) => {
  const iceServers = [...STUN];
  if (process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN) {
    try {
      iceServers.push(...(await cloudflareTurn()));
    } catch (err) {
      console.warn('turn', err.message);
    }
  }
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(','),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  res.json({ iceServers, search: Boolean(process.env.YT_API_KEY), videoUpload: videos.enabled() ? videos.maxBytes : 0 });
});

// Sohbet fotoğrafları: sadece hafızada; mesaj sohbet geçmişinden düşünce ya da oda boşalınca silinir.
const images = new Map(); // id -> { buf, type, code }

app.get('/sfx-custom/:room/:id', async (req, res) => {
  const fx = customSfxByRoom.get(req.params.room)?.get(req.params.id);
  if (!fx) return res.status(404).end();
  // Kayıttan yüklenen efektin sesi ilk istendiğinde depodan alınır.
  fx.buf ??= (await store.getFile(`sfx/${req.params.id}.wav`))?.buf;
  if (!fx.buf) return res.status(404).end();
  res.set({ 'Content-Type': 'audio/wav', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.send(fx.buf);
});

app.get('/card-img/:id', async (req, res) => {
  if (!/^[\w-]{36}$/.test(req.params.id)) return res.status(404).end();
  let img = cardImages.get(req.params.id);
  if (!img) {
    img = await store.getFile(`cards/${req.params.id}`);
    if (!img || !Object.hasOwn(IMAGE_TYPES, img.type)) return res.status(404).end();
    cardImages.set(req.params.id, img);
  }
  res.set({ 'Content-Type': img.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.send(img.buf);
});

// Yapboz için yüklenen resimler (games/yapboz.js); hazır set /art/yapboz/ altında statik.
app.get('/yapboz-img/:id', async (req, res) => {
  const img = await yapboz.getImage(req.params.id);
  if (!img) return res.status(404).end();
  res.set({ 'Content-Type': img.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.send(img.buf);
});

app.get('/img/:id', (req, res) => {
  const img = images.get(req.params.id);
  if (!img) return res.status(404).end();
  res.set({ 'Content-Type': img.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.send(img.buf);
});

function deleteRoomImages(code) {
  for (const [id, img] of images) if (img.code === code) images.delete(id);
}

// YouTube araması (YouTube Data API v3). Anahtar Render'da YT_API_KEY ortam değişkeninde durur.
// Arama 100, süre bilgisi 1 kota birimi harcar (günlük ücretsiz kota 10.000 ≈ 100 arama);
// aynı arama 1 saat önbellekte tutulur.
const YT_API = process.env.YT_API_BASE || 'https://www.googleapis.com/youtube/v3';
const SEARCH_CACHE_MS = 60 * 60 * 1000;
const SEARCH_CACHE_MAX = 200;
const searchCache = new Map(); // sorgu -> { at, results }

const decodeEntities = (s) =>
  s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);

// ISO 8601 süre (PT1H2M3S) -> saniye
function isoSeconds(iso = '') {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

async function youtubeSearch(q) {
  const key = process.env.YT_API_KEY;
  const search = new URL(`${YT_API}/search`);
  search.search = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '10',
    regionCode: 'TR', relevanceLanguage: 'tr', q, key,
  });
  const res = await fetch(search, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`YouTube ${res.status}`);
  const items = (await res.json()).items || [];
  const ids = items.map((it) => it.id.videoId).filter(Boolean);
  if (!ids.length) return [];

  const details = new URL(`${YT_API}/videos`);
  details.search = new URLSearchParams({ part: 'contentDetails', id: ids.join(','), key });
  const durations = {};
  try {
    const d = await (await fetch(details, { signal: AbortSignal.timeout(8000) })).json();
    for (const v of d.items || []) durations[v.id] = isoSeconds(v.contentDetails?.duration);
  } catch {}

  return items.filter((it) => it.id.videoId).map((it) => ({
    videoId: it.id.videoId,
    title: decodeEntities(it.snippet.title),
    channel: decodeEntities(it.snippet.channelTitle),
    duration: durations[it.id.videoId] ?? null,
  }));
}

app.get('/search', async (req, res) => {
  if (!process.env.YT_API_KEY) return res.status(503).json({ error: 'Arama kapalı: sunucuda YouTube API anahtarı yok.' });
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ results: [] });

  const cacheKey = q.toLocaleLowerCase('tr-TR');
  const hit = searchCache.get(cacheKey);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_MS) return res.json({ results: hit.results });
  try {
    const results = await youtubeSearch(q);
    searchCache.set(cacheKey, { at: Date.now(), results });
    if (searchCache.size > SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value);
    res.json({ results });
  } catch (err) {
    console.warn('arama', err.message);
    res.status(502).json({ error: 'YouTube araması şu an yapılamıyor (günlük kota dolmuş olabilir).' });
  }
});

// Giriş ekranı için: sitede (bütün odalarda) kaç kişi var. Adlar oturumsuz ziyaretçiye verilmez.
app.get('/status', (req, res) => {
  let online = 0;
  for (const room of rooms.values()) online += room.users.size;
  res.json({ online });
});

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: Math.max(IMAGE_MAX_BYTES, YAPBOZ_MAX_BYTES) + 64 * 1024 });

// oda kodu -> { users: Map<socketId, {name, muted}>, current, queue, playing, position, updatedAt }
const rooms = new Map();
hedef.init({ io, rooms, postSystem, rand, pick, BOT, store, SHARED, JOINED });
const boards = require('./games/boards').create({ io, getRoom, BOT, store, SHARED, JOINED }); // Mantık, Hızlı okuma, Dört Taş, Duvar tabloları
const mantik = require('./games/mantik').create({ io, postSystem, getRoom, rooms, BOT, onDone: boards.mantikDone }); // Mantık tablosu

// Önceden çalanlar, özel efektler ve tier listler oda boşalınca silinmez; Supabase ayarlıysa
// kalıcıdır (store.js), değilse sunucu yeniden başlayana kadar durur.
const histories = new Map(); // oda kodu -> [{ videoId, title, by, playedAt }]
const customSfxByRoom = new Map(); // oda kodu -> Map<id, { buf, label, by }>
const tierListsByRoom = new Map(); // oda kodu -> [tier list] (aşağıda)
const kelimePools = new Map(); // oda kodu -> [{ text, by }] kelime oyununun havuzu
// Skor tabloları bütün odalarda ortak: her oda aynı nesneleri bağlar, kayıt SHARED satırında durur.
// (Daktilo ve hedef sayının tabloları kendi dosyalarında, aynı kuralla.)
const shared = {
  dinoBoard: { auto: [], hold: [], tap: [] }, // { auto: [{ name, dist, at }], ... } en iyi skorlar
  memoryLog: [], // [{ at, pairs, ms, full, players: [{ name, pairs, moves }] }] biten Eşini Bul oyunları
  klotskiLog: [], // [{ level, name, moves, ms, at }] bitirilen Kaydırmaca bulmacaları
  timingLog: [], // [{ name, target, elapsed, at, race? }] süre tahmini denemeleri
};
const oneriler = []; // oyun önerileri (bütün odalarda ortak): [{ id, by, at, fields, status, note, updatedAt }]

function getRoom(code) {
  if (!rooms.has(code)) {
    if (!histories.has(code)) histories.set(code, []);
    if (!customSfxByRoom.has(code)) customSfxByRoom.set(code, new Map());
    if (!tierListsByRoom.has(code)) tierListsByRoom.set(code, []);
    if (!kelimePools.has(code)) kelimePools.set(code, []);
    rooms.set(code, {
      code,
      history: histories.get(code),
      customSfx: customSfxByRoom.get(code),
      tierLists: tierListsByRoom.get(code),
      timing: { target: 10, results: shared.timingLog, race: null }, // süre tahmini; hedef ve yarış odanın, denemeler ortak (timingboard), istemciye timingView gider
      dinoBoard: shared.dinoBoard,
      kelimePool: kelimePools.get(code),
      kelime: null, // kelime oyunu (aşağıda); hedef kelime sadece anlatıcıya gider
      kelimeRecent: [],
      memory: null, // eşini bul (aşağıda)
      sayi: null, // sayı bulmaca (aşağıda); gizli sayılar sadece sahibine gider
      hedef: null, // hedef sayı (games/hedef.js)
      takimada: null, yedikapi: null,
      yorunge: null,
      yaprak: null, // Kızıl Yaprak (games/yaprak.js)
      kural: null, // gizli kural (games/kural.js); kural oyun bitene kadar istemciye gitmez
      mantik: null, // mantık tablosu (games/mantik.js); çözüm bitene kadar gönderilmez
      daktilo: null, // daktilo düellosu (games/daktilo.js)
      xox: null, // ittirmeli XOX (games/xox.js)
      dorttas: null, // Dört Taş (games/dorttas.js)
      duvar: null, // Duvar (games/duvar.js)
      kodadi: null, // Kod Adı / Codenames (games/kodadi.js)
      frekans: null, // Frekans / Wavelength (games/frekans.js); hedef açılana kadar yalnız medyuma gider
      kart: {}, // kağıt oyunları (games/kart.js): blackjack, arasinda, poker, pisti, batak, kemal
      memoryLog: shared.memoryLog,
      klotskiLog: shared.klotskiLog,
      radio: null, // odada çalan radyo istasyonu
      memorySeen: new Map(),
      lobbyOpts: {}, // oyun -> son başlatılan lobinin ayarları
      lobbies: {}, // oyun -> { game, host, players, opts } grup oyunlarının lobisi
      bot: false, // açıkken yeni başlayan oyunlara Bot da katılır
      dino: null, // dinozor koşusu: { id, mode, seed, startAt, players: { isim: { dist, dead, seen } }, done, jef }
      users: new Map(),
      current: null,
      sharer: null, // ekranını paylaşan kişinin soket kimliği
      chat: [],     // geçici: sadece hafızada, herkes çıkınca oda ile birlikte silinir
      queue: [],
      playing: false,
      loop: false, // tek video döngüsü: çalan video bitince baştan başlar
      position: 0,
      updatedAt: Date.now(),
    });
  }
  return rooms.get(code);
}

// Oynatma konumunu "şu an" itibarıyla dondurur.
const LOOP_GRACE = 5000; // ms; döngüde baştan başlattıktan sonra gelen geç "bitti" bildirimleri yok sayılır

// Oynatma hızı odanındır (herkes aynı hızda izler); yeni video normal hızla başlar.
// YouTube oynatıcısı en çok 2x oynatır; 3x yalnız dosya ve X videolarında seçilebilir.
const RATES = [1, 1.25, 1.5, 1.75, 2, 3];
const YT_MAX_RATE = 2;

function currentPosition(room) {
  if (!room.playing) return room.position;
  return room.position + ((Date.now() - room.updatedAt) / 1000) * (room.rate || 1);
}

function setPlayback(room, playing, position) {
  room.playing = playing;
  room.position = Math.max(0, Number(position) || 0);
  room.updatedAt = Date.now();
}

// Beğeni ve tepkiler kişi başı tutulur (anahtar: sekme kimliği); istemciye isim listesi olarak gider.
const names = (map) => [...map.values()];

function itemView(item) {
  if (!item) return null;
  const reactions = {};
  for (const [emoji, who] of item.reactions) if (who.size) reactions[emoji] = names(who);
  return {
    id: item.id,
    videoId: item.videoId,
    title: item.title,
    thumb: item.thumb,
    sources: item.sources,
    subtitles: item.subtitles,
    by: item.by,
    likes: names(item.likes),
    dislikes: names(item.dislikes),
    reactions,
  };
}

function findItem(room, id) {
  if (room.current?.id === id) return room.current;
  return room.queue.find((item) => item.id === id);
}

let nextItemId = 1;

function mediaState(room) {
  return {
    current: itemView(room.current),
    queue: room.queue.map(itemView),
    playing: room.playing,
    loop: room.loop,
    rate: room.rate || 1,
    position: room.position,
    updatedAt: room.updatedAt,
  };
}

function broadcastMedia(code) {
  io.to(code).emit('media', mediaState(getRoom(code)));
}

async function fetchTitle(videoId) {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    return (await res.json()).title || null;
  } catch {
    return null;
  }
}

// X postundaki ilk videoyu FxTwitter'ın herkese açık API'siyle buluruz (giriş gerektirmez).
// Kaynaklar düşük kaliteden yükseğe sıralı mp4'ler; istemci kalite ayarına göre seçer.
async function fetchTweet(id) {
  try {
    const res = await fetch(`https://api.fxtwitter.com/status/${id}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const { tweet } = await res.json();
    const video = tweet?.media?.videos?.[0];
    if (!video) return null;
    const mp4 = (video.formats || video.variants || [])
      .filter((f) => f.container === 'mp4' || /\.mp4(\?|$)/.test(f.url || ''))
      .map((f) => ({ url: f.url, bitrate: f.bitrate || 0 }));
    const sources = (mp4.length ? mp4 : [{ url: video.url, bitrate: 0 }])
      .filter((f) => /^https:\/\/video\.twimg\.com\//.test(f.url))
      .sort((a, b) => a.bitrate - b.bitrate);
    if (!sources.length) return null;
    const text = (tweet.text || '').replace(/\s+/g, ' ').trim();
    const name = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : 'X';
    return {
      title: text ? `${name}: ${text.length > 90 ? `${text.slice(0, 90)}…` : text}` : `${name} videosu`,
      thumb: video.thumbnail_url || null,
      sources,
    };
  } catch {
    return null;
  }
}

const customSfxList = (room) => [...room.customSfx].map(([id, fx]) => ({ id, label: fx.label, by: fx.by }));
const saveCustomSfx = (room) => store.save(room.code, 'sfx', () => customSfxList(room));

// Giriş/çıkış sohbete yazılır. Sayfayı yenileyen kişi için iki mesaj da yazılmasın diye
// çıkış mesajı biraz bekletilir; o sürede aynı hesap (aynı ya da başka sekmeden) geri dönerse ikisi de atlanır.
const REJOIN_GRACE = Number(process.env.REJOIN_GRACE_MS) || 5000; // ms; testler kısaltır
const pendingLeaves = new Map(); // `${oda}:${hesap}` -> zamanlayıcı
const pendingHomes = new Map();  // aynı anahtar -> çıkışı bekleyen kişinin kökeni (susturma temizliği için)

function postSystem(room, text, extra) {
  postChat(room, { system: true, text, ts: Date.now(), ...extra });
}

function postChat(room, msg) {
  room.chat.push(msg);
  if (room.chat.length > CHAT_HISTORY) {
    const old = room.chat.shift();
    if (old.image) images.delete(old.image.slice('img/'.length));
  }
  io.to(room.code).emit('chat', msg);
}

function stopSharing(room, code, id) {
  if (room.sharer !== id) return;
  room.sharer = null;
  io.to(code).emit('screen', null);
}

// Çalan şarkıyı değiştirir ve önceden çalanlar listesine ekler.
// Döngü videoya bağlıdır: başka bir video başlayınca kapanır.
function setCurrent(room, item) {
  room.current = item || null;
  room.loop = false;
  room.rate = 1;
  setPlayback(room, Boolean(room.current), 0);
  if (!item) return;
  const entry = { videoId: item.videoId, title: item.title, thumb: item.thumb, by: item.by, playedAt: Date.now() };
  room.history.push(entry);
  if (room.history.length > PLAY_HISTORY) room.history.shift();
  store.save(room.code, 'history', () => room.history);
  io.to(room.code).emit('history:add', entry);
}

function playNext(room) {
  setCurrent(room, room.queue.shift());
}

// ---------- Oyunlar: tier list ----------
// Odada birden fazla tier list olabilir. Her liste oluşturanındır: kartları, satırları ve adı sadece
// o değiştirir, diğerleri izler. Başkasının listesi şablon gibi kopyalanabilir; kopyada kartlar
// yerleşmemiş gelir, herkes kendi sıralamasını yapar. Listeler oda boşalınca silinmez, kart resimleri
// de sunucu yeniden başlayana kadar hafızada durur.

const cardImages = new Map(); // id -> { buf, type }
let nextTierId = 1; // listeler, satırlar ve kartlar için ortak sayaç

const newTierRow = (name) => ({ id: nextTierId++, name, cards: [] });

// Oda ya da kişi sınırı doluysa hata metni, değilse boş
function tierListFull(room, by) {
  if (room.tierLists.length >= TIERLIST_MAX) return `Odada en fazla ${TIERLIST_MAX} tier list olabilir; eskilerden biri silinmeli.`;
  if (room.tierLists.filter((l) => l.by === by).length >= TIERLIST_PER_USER) return `En fazla ${TIERLIST_PER_USER} tier listin olabilir; birini sil.`;
  return '';
}

function tierListView(list) {
  return {
    id: list.id,
    title: list.title,
    by: list.by,
    from: list.from || null, // kopyalandığı listenin sahibi
    cover: list.cover || null, // listenin kendi kapak resmi; yoksa ilk kartın resmi gösterilir
    tiers: list.tiers.map((t) => ({ id: t.id, name: t.name, cards: t.cards })),
    pool: list.pool,
    cards: [...list.cards.values()],
  };
}

function broadcastTierLists(room) {
  io.to(room.code).emit('tierlists', room.tierLists.map(tierListView));
  store.save(room.code, 'tierlists', () => room.tierLists.map(tierListView));
}

// Kartı bulunduğu yerden (havuz ya da bir satır) çıkarır.
function takeCard(list, cardId) {
  for (const arr of [list.pool, ...list.tiers.map((t) => t.cards)]) {
    const i = arr.indexOf(cardId);
    if (i >= 0) return arr.splice(i, 1);
  }
}

// Kopyalanan listeler aynı resmi paylaşır; resim, odada onu kullanan son kart ya da kapak gidince silinir.
function dropImage(room, image) {
  if (!image) return;
  const used = room.tierLists.some((l) => l.cover === image || [...l.cards.values()].some((c) => c.image === image));
  if (used) return;
  forgetCardImage(image);
}

// Soketten gelen resim: tür metin ve tanınan bir tür, içerik o türe uyuyor, boyut sınırda.
const imageOk = (data, type, max) => Buffer.isBuffer(data) && data.length <= max
  && typeof type === 'string' && Object.hasOwn(IMAGE_TYPES, type) && IMAGE_TYPES[type](data);

// Gelen resmi saklar; adresini, uygun değilse null döner.
const imageWrites = new Map(); // resim no -> süren yazma: silme onu bekler, yoksa dosya sonradan yazılıp sahipsiz kalır
function keepImage(data, type, max = CARD_IMAGE_MAX_BYTES) {
  if (!imageOk(data, type, max)) return null;
  const imageId = crypto.randomUUID();
  cardImages.set(imageId, { buf: data, type });
  const write = Promise.resolve(store.putFile(`cards/${imageId}`, data, type)).catch(() => {}).finally(() => imageWrites.delete(imageId));
  imageWrites.set(imageId, write);
  return `card-img/${imageId}`;
}

// Tekil resmi kullanım denetimi olmadan siler (Masa resimleri tek kullanımlık uuid).
function forgetCardImage(image) {
  if (typeof image !== 'string' || !image.startsWith('card-img/')) return;
  const imageId = image.slice('card-img/'.length);
  cardImages.delete(imageId);
  const remove = () => store.deleteFile(`cards/${imageId}`);
  const write = imageWrites.get(imageId);
  if (write) write.then(remove);
  else remove();
}

function deleteCard(room, list, cardId) {
  takeCard(list, cardId);
  const card = list.cards.get(cardId);
  list.cards.delete(cardId);
  dropImage(room, card?.image);
}

// ---------- Odaya giriş ve çıkış ----------

const ROOM_PASS_FAIL_MAX = 10;                 // yanlış oda şifresi: bu kadar denemeden sonra...
const ROOM_PASS_FAIL_WINDOW = 10 * 60 * 1000;  // ...bu süre beklenir
const roomPassTries = accounts.attemptLimiter(ROOM_PASS_FAIL_MAX, ROOM_PASS_FAIL_WINDOW);

// join'in izin kısmı: oturum, oda, şifre. Hata ya da { account, clientId, roomId } döner.
// Şifre yanlışsa oda hakkında hiçbir veri dönmez.
async function admit(socket, { token, clientId, roomId, password }) {
  clientId = String(clientId || '').slice(0, 64);
  const account = accounts.accountByToken(token);
  if (!account) return { error: 'Oturumun kapanmış, tekrar giriş yap.', auth: true };
  accounts.seen(account.key);
  const gone = { error: 'Böyle bir oda yok.', gone: true };
  const reg = typeof roomId === 'string' ? roomStore.get(roomId) : undefined;
  if (!reg) return gone;
  if (roomStore.role(reg, account) === 'none') {
    if (password == null || password === '') return { error: 'Bu oda şifreli.', needPassword: true };
    // Deneme await'ten önce sayılır (paralel denemeler sınırı aşamasın); doğru şifrede geri alınır.
    const releaseIp = roomPassTries.reserve(`ip:${clientKey(socket)}`);
    const releaseKey = releaseIp && roomPassTries.reserve(`hesap:${account.key}:${reg.id}`);
    if (!releaseKey) {
      releaseIp?.();
      return { error: 'Çok fazla yanlış deneme oldu; 10 dakika sonra tekrar dene.', wait: true };
    }
    const hash = reg.passHash; // denetlenirken şifre değişirse eski şifre üyelik kazandırmasın
    const changed = () => {
      const now = roomStore.get(reg.id);
      return now && now.passHash !== hash ? { error: 'Oda şifresi değişti; tekrar dene.', needPassword: Boolean(now.passHash) } : null;
    };
    let ok;
    try {
      ok = typeof password === 'string' && password.length <= 200 && await accounts.checkPassword(password, hash);
    } catch (err) {
      releaseIp(); // denetim yapılamadı: yanlış deneme sayılmaz
      releaseKey();
      throw err;
    }
    if (!ok) return changed() || { error: 'Şifre yanlış.', needPassword: true };
    releaseIp();
    releaseKey();
    if (!roomStore.get(reg.id)) return gone; // denetlenirken oda kapanmış olabilir
    if (changed()) return changed();
    try {
      await roomStore.addMember(reg.id, account.key); // kayıt sürerken şifre değişirse üyeliği kendisi geri alır
    } catch (err) {
      console.warn('oda üyeliği yazılamadı', err.message); // hafızada üye; yeniden başlayınca şifre yine sorulur
    }
    if (!roomStore.get(reg.id)) return gone;
    if (changed()) return changed();
    // Denetlenirken oturum kapanmış olabilir (şifre değişti, çıkış yapıldı)
    if (!accounts.accountByToken(token)) return { error: 'Oturumun kapanmış, tekrar giriş yap.', auth: true };
  }
  return { account, clientId, roomId: reg.id };
}

// Soketi odaya yerleştirir ve join cevabını kurar (izin denetimi çağıranda).
// Hesabın başka bir odadaki soketi oradan düşürülür; aynı odadaki eski soketi (aynı sekme ya da hesap) kapatılır.
// home: kişinin kökeni (birleşik odada misafir odanın id'si; değilse girdiği oda).
// Döner: join cevabı ve rejoined (sayfa yenilendi: "katıldı" mesajı yazılmaz) ya da { error }.
function enterRoom(socket, account, clientId, roomId, home = roomId) {
  const reg = roomStore.get(roomId);
  if (!reg) return { error: 'Böyle bir oda yok.', gone: true }; // canlı durum yalnız açık kayıtlı odaya kurulur
  const roomCode = reg.id;
  const { name } = account;
  const room = getRoom(roomCode);

  // Sayfa yenilenince eski bağlantı hemen kapanmayabilir; aynı sekmenin eski kaydını sileriz.
  // Aynı hesapla başka bir sekmeden/cihazdan girilirse eskisi odadan çıkarılır.
  // Bekleyen çıkış hesaba bağlıdır: sekme kapanıp yeni sekmeden (yeni clientId) dönülse de iptal olur.
  const leaveKey = `${roomCode}:${account.key}`;
  let rejoined = pendingLeaves.has(leaveKey);
  const pendingHome = pendingHomes.get(leaveKey); // payı iptal edilen eski girişin kökeni (aşağıda süpürülür)
  clearTimeout(pendingLeaves.get(leaveKey));
  pendingLeaves.delete(leaveKey);
  pendingHomes.delete(leaveKey);

  for (const [id, user] of room.users) {
    if (!(clientId && user.clientId === clientId) && user.name !== name) continue;
    rejoined = true;
    room.users.delete(id);
    stopSharing(room, roomCode, id);
    io.to(roomCode).emit('user-left', id);
    io.sockets.sockets.get(id)?.disconnect(true);
  }

  // Birleşik odada doluluk kökene göre: her odadan en fazla MAX_USERS. Site yöneticisi sayılmaz ve dolu odaya da
  // girer (dolu odayı yönetebilsin, susturduğunu kaldırabilsin); oda kartı onu saymadan n/10 gösterir.
  const merged = Boolean(merge.partnerOf(roomCode));
  const count = [...room.users.values()].filter((u) => !u.admin && (!merged || u.home === home)).length;
  if (count >= MAX_USERS && !accounts.isAdmin(account.key)) {
    return { error: `Oda dolu (en fazla ${MAX_USERS} kişi).` };
  }

  // Hesap aynı anda tek odada: başka odadaki soketi oradan çıkar (soket bağlı kalır).
  for (const other of rooms.values()) {
    if (other === room) continue;
    for (const [id, user] of other.users) {
      if (user.key !== account.key) continue;
      const old = io.sockets.sockets.get(id);
      old?.emit('kicked', { reason: 'Başka bir odaya girdin.' });
      if (old) leaveRoom(old, { grace: false });
    }
  }

  const peers = [...room.users].map(([id, u]) => peerView(id, u));
  socket.data.setCode(roomCode);
  // Her girişte (taşınma dahil) yeni dönem: önceki bağlantının geç kalan sinyalleri yeni odaya geçmesin.
  const epoch = socket.data.epoch = (socket.data.epoch || 0) + 1;
  // Susturulmuş (köken odası + hesap) kişi girerken de sessizdedir; kendi mikrofonunu açamaz.
  const modMuted = modMuteOf(home, account.key)?.by || null;
  // Avatar rengi: odadakilerle çakışmayan renk (herkes aynısını görür; odada kaldıkça değişmez)
  const color = colors.pick(name, [...room.users.values()].map((u) => u.color));
  const user = { name, key: account.key, home, muted: Boolean(modMuted), color, clientId, recording: false, admin: Boolean(accounts.isAdmin?.(account.key)) };
  room.users.set(socket.id, user);
  socket.leave(LOBBY);
  socket.join([roomCode, JOINED]);
  socket.to(roomCode).emit('user-joined', peerView(socket.id, user));
  // Payı iptal edilen eski giriş başka kökendense ve o odanın canlı durumu yoksa, birleşik de değilse süpürülür
  // (o kökenden kimse kalmadıysa sahip kayıtları silinir; sahipsiz kayıt kalmasın).
  if (pendingHome && pendingHome !== home && !rooms.get(pendingHome) && !merge.partnerOf(pendingHome)) sweepMutes(pendingHome);
  roomsChanged();
  const homeReg = (home !== roomCode && roomStore.get(home)) || reg;
  return { rejoined, id: socket.id, epoch, room: roomStore.view(reg, account), home: roomStore.view(homeReg, account), modMuted, color, peers, media: mediaState(room), videos: videos.list(room.code), sharer: room.sharer, chat: room.chat, history: room.history, customSfx: customSfxList(room), tierLists: room.tierLists.map(tierListView), timing: timingView(room), dino: room.dino, dinoBoard: room.dinoBoard, bot: room.bot, oneriler: oneriView(), kelimePool: room.kelimePool, kelime: kelimeView(room.kelime, name), memory: memoryView(room.memory), sayi: sayiView(room.sayi, name), hedef: hedef.view(room.hedef, name), hedefBoard: hedef.board(), takimada: room.takimada, yedikapi: kutu.yedikapiView(room.yedikapi, name), yedikapiInventory: true, yorunge: room.yorunge, yaprak: yaprak.view(room.yaprak), kural: kural.view(room.kural, name), mantik: mantik.view(room.mantik, name), mantikBoard: boards.mantikBoard(), okumaBoard: boards.okumaBoard(), duelBoards: boards.duelBoards(), daktilo: daktilo.view(room.daktilo), daktiloBoard: daktilo.board(), xox: xox.view(room.xox), dorttas: dorttas.view(room.dorttas), duvar: duvar.view(room.duvar), kodadi: kodadi.view(room.kodadi, name), frekans: frekans.view(room.frekans, name), yapboz: yapboz.summaries(room.code), besharf: besharf.view(name), kart: kartGames.views(room, name), memoryBoard: memoryBoard(room), klotski: { levels: KLOTSKI_LEVELS, board: klotskiBoard(room) }, radio: radioView(room), lobbies: room.lobbies, profiles: accounts.profiles() };
}

// Soketi bulunduğu odadan çıkarır (soket bağlı kalabilir). grace: sayfa yenilemesi için "ayrıldı"
// mesajı ve oyun/lobi temizliği REJOIN_GRACE kadar bekletilir; false iken hemen yapılır.
// quiet: "ayrıldı" yazılmaz (birleşmede taşınan kişi).
function leaveRoom(socket, { grace, quiet = false }) {
  const roomCode = socket.data.code;
  if (!roomCode) return;
  socket.data.setCode(null);
  socket.data.yaprakRoom = null;
  socket.leave(roomCode);
  socket.leave(JOINED);
  backToLobby(socket);
  const room = rooms.get(roomCode);
  // Yenileme sırasında zaten silinmiş olabilir.
  const user = room?.users.get(socket.id);
  if (!room || !room.users.delete(socket.id)) return;
  yapboz.left(socket); // tuttuğu parçalar hemen serbest kalır
  masa.left(socket); // Masa: tuttuğu parça serbest, kanaldan çıkar
  stopSharing(room, roomCode, socket.id);
  io.to(roomCode).emit('user-left', socket.id);
  roomsChanged();

  const leaveKey = `${roomCode}:${user.key}`;
  const depart = () => {
    pendingLeaves.delete(leaveKey);
    pendingHomes.delete(leaveKey);
    // Gerçek çıkışta (taşınmada değil: quiet yalnız moveSocket'te) kökenin canlı durumu yoksa ve birleşik değilse
    // ve kökenden kimse kalmadıysa o kökenin susturmaları silinir. Taşınmaları splitRooms/endMerge kendisi süpürür.
    // Köken canlıyken süpürülmez: birleşik ev sahibinde yalnız misafir kökenliler kaldıysa ev sahibi kökenli
    // kayıtlar ev sahibinin canlı durumu silinene kadar kalır (fazla susturma yönünde; kabul).
    if (!quiet && !rooms.get(user.home) && !merge.partnerOf(user.home)) sweepMutes(user.home);
    // (Yönetici susturması hesaba bağlıdır; hiçbir süpürme ona dokunmaz.)
    masa.ayrildi(roomCode, user.name); // oda boşalıp düşse de elindeki kartlar masaya döner
    const current = rooms.get(roomCode);
    if (!current) return;
    if (!quiet) postSystem(current, `${user.name} ayrıldı`, { event: 'leave' });
    checkRaceRound(current); // çıkan kişi durdurmamışsa kalanlar beklemesin
    killDino(current, user.name);
    kelimeLeft(current, user.name);
    memoryLeft(current, user.name);
    sayiLeft(current, user.name);
    hedef.left(current, user.name);
    kutu.left(current, user.name);
    yorunge.left(current, user.name);
    yaprak.left(current, user.name);
    kural.left(current, user.name);
    mantik.left(current, user.name);
    daktilo.left(current, user.name);
    xox.left(current, user.name);
    dorttas.left(current, user.name);
    duvar.left(current, user.name);
    kodadi.left(current, user.name);
    frekans.left(current, user.name);
    kartGames.left(current, user.name);
    for (const game of Object.keys(current.lobbies)) leaveLobby(current, game, user.name);
  };
  if (grace) {
    clearTimeout(pendingLeaves.get(leaveKey));
    pendingLeaves.set(leaveKey, setTimeout(depart, REJOIN_GRACE));
    pendingHomes.set(leaveKey, user.home);
  } else {
    clearTimeout(pendingLeaves.get(leaveKey)); // aynı hesabın bekleyen çıkışı bununla birlikte yapılır
    depart();
  }
  if (room.users.size === 0) roomEmptied(roomCode);
}

// Kapatılan odadakiler çıkarılır (oyun ve lobi temizliği hemen yapılır) ve sokete haber verilir;
// soket bağlı kalır, başka odaya girebilir.
function closeRoom({ id, name }) {
  mergeRoomClosed(id, name);
  for (const socketId of [...(rooms.get(id)?.users.keys() || [])]) {
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    leaveRoom(socket, { grace: false });
    socket.emit('room:closed', { name });
  }
  // Kapanan odanın kökenlilerinin yenileme payı iptal (dönecekleri oda yok). Öteki kökenlilerin (birleşik ev sahibi
  // kapandıysa misafir odanın kişileri) payı sürer: kendi odasına dönebilir; dönmezse normal çıkışları susturmayı süpürür.
  for (const [key, timer] of pendingLeaves) {
    if (!key.startsWith(`${id}:`) || (pendingHomes.has(key) && pendingHomes.get(key) !== id)) continue;
    clearTimeout(timer);
    pendingLeaves.delete(key);
    pendingHomes.delete(key);
  }
  if (rooms.has(id)) dropRoom(id);
  yapboz.purge(id); // kapanan odanın yapbozları ve resimleri
  masa.purge(id); // kapanan odanın masası ve resimleri
  mutes.clearRoom(id); // sahip susturmaları; yönetici susturmaları hesaba bağlı, kalır
}

// Boşalan odanın canlı durumunu ve zamanlayıcılarını siler (kalıcı kayıtları silmez).
function dropRoom(roomCode) {
  clearKelimeTimers(roomCode);
  clearMemoryTimers(roomCode);
  clearTimeout(sayiTimers.get(roomCode));
  hedef.clearTimers(roomCode);
  kural.clear(roomCode);
  mantik.clear(roomCode);
  daktilo.clear(roomCode);
  xox.clear(roomCode);
  dorttas.clear(roomCode);
  duvar.clear(roomCode);
  yaprak.clear(roomCode);
  kodadi.clear(roomCode);
  frekans.clear(roomCode);
  kartGames.clear(roomCode);
  sweepMutes(roomCode); // bu kökenli susturmalar odanın canlı durumuyla gider (yenileme payındakiler dönene kadar kalır)
  rooms.delete(roomCode);
  deleteRoomImages(roomCode);
}

// ---------- Oda birleştirme ----------
// Durum merge.js'te (saf). Burada soketler taşınır: misafir odadakiler ev sahibi odanın canlı durumuna
// girer, kullanıcı kaydındaki home kökenlerini (misafir odanın id'si) tutar. Ayrılınca home'u misafir
// oda olanlar geri taşınır. Birleşme yalnız hafızadadır; sunucu yeniden başlayınca biter.

const MERGE_EXPIRE_EVERY = 5000; // ms; 60 sn'yi geçen istekler bu aralıkla düşürülür
setInterval(() => settleMergeNotices('cancelled'), MERGE_EXPIRE_EVERY).unref();
const NO_MERGE_RIGHT = { error: 'Birleştirmeyi yalnız oda sahibi ya da yönetici yapabilir.' };
const MERGE_GONE = { error: 'Birleşme isteği bulunamadı ya da süresi doldu.' };

const canMerge = (reg, account) => ['owner', 'admin'].includes(roomStore.role(reg, account));

// Oda listesi (rooms.js live): birleşik iki oda birbirini gösterir, kişiler kökene göre ayrılır.
function mergeLive(id) {
  const partner = merge.partnerOf(id);
  const live = rooms.get(merge.hostOf(id));
  const inside = [...(live?.users.values() || [])].filter((u) => !partner || u.home === id);
  // users: içeridekilerin hepsi (yönetici dahil); count: doluluğa sayılanlar (yönetici hariç), max ile karşılaştırılır.
  return { users: inside.map((u) => u.name), count: inside.filter((u) => !u.admin).length, max: MAX_USERS, mergedWith: partner };
}

// Kişi sınırı: her taraf en fazla MAX_USERS, toplam en fazla iki katı. Taraf, odanın canlı durumundaki
// herkestir (başka odayla birleşmiş ev sahibinde iki kökenin toplamı).
function mergeCapacityError(from, to) {
  const members = (id) => [...(rooms.get(id)?.users.values() || [])].filter((u) => !u.admin).length; // yönetici sayılmaz
  const a = members(from);
  const b = members(to);
  if (a > MAX_USERS || b > MAX_USERS || a + b > 2 * MAX_USERS) {
    return { error: `Birleşik oda en fazla ${2 * MAX_USERS} kişi olabilir (her odadan en fazla ${MAX_USERS}).` };
  }
  return null;
}

// Onay ekranının uyarısı: misafir odada süren oyun/açık lobi, çalan müzik ya da radyo.
function mergeWarn(id) {
  const room = rooms.get(id);
  if (!room) return { game: false, music: false };
  return {
    game: Object.keys(room.lobbies).length > 0 || Object.keys(LOBBY_GAMES).some((game) => gameRunning(room, game)),
    music: Boolean((room.current && room.playing) || room.radio),
  };
}

// İsteği görüp cevaplayabilecekler: hedef odanın sahibinin ve çevrimiçi site yöneticilerinin soketleri.
function mergeDeciders(reg) {
  const out = new Set(onlineSockets(reg.ownerId));
  for (const [key, set] of socketsByKey) if (accounts.isAdmin(key)) for (const s of set) out.add(s);
  return out;
}

// Bekleyen isteğin ilgilileri: isteyen hesap (bütün soketleri) ve merge:incoming alan soketler.
// İstek kapanınca hepsine merge:closed { id, reason } gider
// (reason: 'declined' | 'expired' | 'merged' | 'cancelled').
const mergeNotices = new Map(); // istek id -> { key, deciders: Set<soket> }

function closeMergeNotice(id, reason) {
  const notice = mergeNotices.get(id);
  if (!notice) return;
  mergeNotices.delete(id);
  for (const s of new Set([...onlineSockets(notice.key), ...notice.deciders])) {
    if (s.connected) s.emit('merge:closed', { id, reason });
  }
}

// Süresi dolanlar 'expired'; artık bekleyen olmayan öteki istekler (odası başka odayla birleşti ya da
// kapandı) reason ile kapanır.
function settleMergeNotices(reason) {
  for (const q of merge.expire()) closeMergeNotice(q.id, 'expired');
  for (const id of [...mergeNotices.keys()]) if (!merge.pending(id)) closeMergeNotice(id, reason);
}

// Ev sahibi odadakilere (taşınanlar dahil) birleşme durumu: room:merge { mergedWith, name }; bitince ikisi null.
// Taşınanların room:moved görünümü de aynı mergedWith'i taşır (çağıranlar önce merge durumunu değiştirir).
function sendMergeState(host, partner) {
  io.to(host).emit('room:merge', { mergedWith: partner || null, name: (partner && roomStore.get(partner)?.name) || null });
}

// Soketi başka odaya taşır: odadakilere normal çıkış/giriş gibi user-left / user-joined gider,
// sohbete "ayrıldı"/"katıldı" yazılmaz; sokete room:moved { reason, ...join cevabı } gider.
function moveSocket(socket, target, home, reason) {
  const user = rooms.get(socket.data.code)?.users.get(socket.id);
  const account = socket.data.account;
  if (!user || !account) return;
  leaveRoom(socket, { grace: false, quiet: true });
  const { rejoined, ...payload } = enterRoom(socket, account, user.clientId, target, home);
  if (payload.error) return socket.emit('kicked', { reason: payload.error }); // soket listede kalır
  socket.emit('room:moved', { reason, ...payload });
}

// Birleşme anı: misafir odanın müziği duraklar (sıra durur), radyosu kapanır, lobileri kapanır, oyunları
// çıkan kişilerin temizliğiyle biter; herkes ev sahibi odaya taşınır. Misafir odanın canlı durumu
// (şarkı, sıra, sohbet) birleşik kaldıkça boş haliyle bekler (roomEmptied silmez).
function startMerge({ host, guest }) {
  const room = rooms.get(guest);
  if (room) {
    if (room.playing) {
      setPlayback(room, false, currentPosition(room));
      broadcastMedia(guest);
    }
    if (room.radio) {
      room.radio = null;
      io.to(guest).emit('radio', null);
    }
    if (Object.keys(room.lobbies).length) {
      for (const game of Object.keys(room.lobbies)) delete room.lobbies[game];
      sendLobbies(room);
    }
    for (const id of [...room.users.keys()]) {
      const socket = io.sockets.sockets.get(id);
      if (socket) moveSocket(socket, host, guest, 'merge');
      else room.users.delete(id); // bağlantısı çoktan gitmiş eski kayıt
    }
  }
  const hostRoom = rooms.get(host);
  if (hostRoom) {
    sendMergeState(host, guest);
    postSystem(hostRoom, `${roomStore.get(guest)?.name || guest} odası birleşti`);
  } else endMerge(host); // iki oda da boştu: boş ev sahibi birleşik kalmaz
  roomsChanged();
}

// Birleşmeyi taşımasız bitirir; bekleyen misafir oda boşsa canlı durumu silinir.
function endMerge(roomId) {
  const pair = merge.split(roomId);
  if (pair && rooms.get(pair.guest)?.users.size === 0) dropRoom(pair.guest);
  if (pair) sweepMutes(pair.guest);
  return pair;
}

// Birleşme bitince misafir odanın kökenlilerinden kimse kalmadıysa susturmaları silinir (misafir odanın canlı
// durumu hiç kurulmamış olsa da: boş odayla birleşmede B kökenliler doğrudan A'nın canlı durumuna girer).
// Yenileme payı içindeki (bağlantısı kopmuş, dönmesi beklenen) kişiler de sayılır; payı dolunca yeniden bakılır.
function sweepMutes(roomId) {
  for (const room of rooms.values()) for (const u of room.users.values()) if (u.home === roomId) return;
  for (const home of pendingHomes.values()) if (home === roomId) return;
  mutes.clearRoom(roomId);
}

// Ayrılma: home'u misafir oda olanlar kendi odasına döner. Birleşik değilse null.
function splitRooms(roomId) {
  const pair = merge.split(roomId);
  if (!pair) return null;
  for (const [id, user] of [...(rooms.get(pair.host)?.users || [])]) {
    if (user.home !== pair.guest) continue;
    const socket = io.sockets.sockets.get(id);
    if (socket) moveSocket(socket, pair.guest, pair.guest, 'split');
  }
  if (rooms.get(pair.guest)?.users.size === 0) dropRoom(pair.guest); // geri dönen kimse yok
  sweepMutes(pair.guest);
  sendMergeState(pair.host, null);
  const hostRoom = rooms.get(pair.host);
  if (hostRoom) postSystem(hostRoom, `${roomStore.get(pair.guest)?.name || pair.guest} odası ayrıldı`);
  roomsChanged();
  return pair;
}

// Kapanan oda (closeRoom'dan önce): bekleyen istekleri düşer. Ev sahibi kapanıyorsa önce ayrılır
// (misafirler kendi odasına döner); misafir kapanıyorsa onun kökenlileri ev sahibinden listeye döner.
function mergeRoomClosed(id, name) {
  merge.forget(id);
  settleMergeNotices('cancelled');
  const partner = merge.partnerOf(id);
  if (!partner) return;
  if (merge.hostOf(id) === id) {
    splitRooms(id);
    return;
  }
  merge.split(id);
  for (const [socketId, user] of [...(rooms.get(partner)?.users || [])]) {
    if (user.home !== id) continue;
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    leaveRoom(socket, { grace: false });
    socket.emit('room:closed', { name });
  }
  sendMergeState(partner, null);
  const hostRoom = rooms.get(partner);
  if (hostRoom) postSystem(hostRoom, `${name} odası ayrıldı`);
  roomsChanged();
}

// Canlı oda boşaldı. Birleşik misafir oda silinmez (içeriği ayrılmayı bekler). Ev sahibiyse birleşme
// biter (içeride misafir kökenli kimse kalmadı; boş bekleyen misafir oda da silinir), durum silinir.
function roomEmptied(roomCode) {
  const partner = merge.partnerOf(roomCode);
  if (partner && merge.hostOf(roomCode) !== roomCode) return;
  if (partner) {
    endMerge(roomCode);
    roomsChanged();
  }
  dropRoom(roomCode);
}

// Soket olayları; hepsi ack'li, hepsi hello ya da join ile kimliklenmiş soketten.
function bindMergeEvents(socket) {
  const caller = (ack) => {
    if (typeof ack !== 'function') return null;
    if (!socket.data.account) ack(SESSION_GONE);
    return socket.data.account || null;
  };
  const regOf = (id) => (typeof id === 'string' ? roomStore.get(id) : undefined);

  // from odasının sahibi (ya da yönetici) to odasıyla birleşmek ister. Yönetici isterse hemen birleşir.
  socket.on('merge:request', ({ from, to } = {}, ack) => {
    const account = caller(ack);
    if (!account) return;
    const fromReg = regOf(from);
    const toReg = regOf(to);
    if (!fromReg || !toReg) return ack({ error: 'Böyle bir oda yok.' });
    if (!canMerge(fromReg, account)) return ack(NO_MERGE_RIGHT);
    const admin = accounts.isAdmin(account.key);
    // Sahip başka odanın sahibini art arda isteklerle rahatsız edemez (yönetici muaf).
    const slow = !admin && merge.throttle(account.key, fromReg.id, toReg.id);
    if (slow) return ack(slow);
    const full = mergeCapacityError(fromReg.id, toReg.id);
    if (full) return ack(full);
    if (!admin && !onlineSockets(toReg.ownerId).length) return ack({ error: 'Karşı odanın sahibi şu an çevrimiçi değil.' });
    const req = merge.propose(fromReg.id, toReg.id, account.name);
    if (req.error) return ack(req);
    if (admin) {
      const pair = merge.answer(req.id, true);
      if (pair.error) return ack(pair);
      startMerge(pair);
      settleMergeNotices('cancelled'); // iki odadan birini içeren öteki istekler düştü
      return ack({ merged: true });
    }
    const incoming = { id: req.id, from: { id: fromReg.id, name: fromReg.name }, to: { id: toReg.id, name: toReg.name }, by: account.name, warn: mergeWarn(toReg.id) };
    const deciders = mergeDeciders(toReg);
    mergeNotices.set(req.id, { key: account.key, deciders });
    for (const s of deciders) s.emit('merge:incoming', incoming);
    ack({ id: req.id });
  });

  // Hedef odanın sahibi (ya da yönetici) cevaplar; ilk geçerli cevap kazanır.
  socket.on('merge:answer', ({ id, accept } = {}, ack) => {
    const account = caller(ack);
    if (!account) return;
    const req = typeof id === 'string' ? merge.pending(id) : undefined;
    const toReg = req && regOf(req.to);
    if (!toReg || !regOf(req.from)) return ack(MERGE_GONE);
    if (!canMerge(toReg, account)) return ack(NO_MERGE_RIGHT);
    if (accept) {
      const full = mergeCapacityError(req.from, req.to); // istek beklerken kişi sayısı değişmiş olabilir
      if (full) {
        merge.answer(id, false);
        closeMergeNotice(id, 'cancelled');
        return ack(full);
      }
    }
    const pair = merge.answer(id, Boolean(accept));
    if (pair?.error) {
      settleMergeNotices('cancelled'); // istek bu arada geçersizleşti
      return ack(pair);
    }
    closeMergeNotice(id, pair ? 'merged' : 'declined');
    if (pair) {
      startMerge(pair);
      settleMergeNotices('cancelled');
    }
    ack({ merged: Boolean(pair) });
  });

  // İki odadan birinin sahibi (ya da yönetici) ayırır.
  socket.on('merge:split', ({ room } = {}, ack) => {
    const account = caller(ack);
    if (!account) return;
    const reg = regOf(room);
    const partner = reg && merge.partnerOf(reg.id);
    if (!partner) return ack({ error: 'Bu oda birleşik değil.' });
    const partnerReg = roomStore.get(partner);
    if (!canMerge(reg, account) && !(partnerReg && canMerge(partnerReg, account))) return ack(NO_MERGE_RIGHT);
    splitRooms(reg.id);
    ack({});
  });
}

// ---------- Susturma (oda sahibi ve site yöneticisi) ----------
// Ses tarayıcılar arasında doğrudan gider; sunucu yalnız durumu tutar ve yayar. Susturulanın istemcisi mikrofonu
// kapatır ve kilitler; ötekiler ne gelirse gelsin o kişinin sesini çalmaz. Durum mutes.js'te (köken oda + hesap).

const MOD_RATE = { max: 8, window: 4000 }; // bir soket 4 sn'de en çok 8 susturma/kaldırma yapabilir

// Kişi satırı (join cevabındaki peers ve user-joined): modMuted 'owner' | 'admin' | null, home köken oda.
function peerView(id, u) {
  return { id, name: u.name, muted: u.muted, recording: u.recording, home: u.home, admin: Boolean(u.admin), color: u.color, modMuted: modMuteOf(u.home, u.key)?.by || null };
}

// Etkin susturma (model: mutes.js başı): hesabın yönetici kaydı, yoksa kökeninin (girdiği kapı) sahip kaydı.
// Bütün okuma ve denetim yerleri (join cevabı, peers, user-joined, room:moved, user-modmuted, kendi mikrofonu,
// ses efekti) bunu kullanır.
const modMuteOf = (home, key) => mutes.effective(home, key);

// Sahip, kendi odasının kapısından girenleri (kökeni o oda) yönetir; yöneticinin susturduğuna dokunamaz.
// Kişi tek bir canlı odadadır: o odanın yayını herkese yeter (yönetici susturması da).
function bindModEvents(socket) {
  let times = [];
  // { id: hedefin soket kimliği (aynı odada), muted: true sustur | false kaldır }
  socket.on('mod:mute', (payload, ack) => {
    if (typeof ack !== 'function') return;
    const account = socket.data.account;
    const code = socket.data.code;
    if (!account || !code) return ack({ error: 'Odada değilsin.' });
    const { id, muted } = payload && typeof payload === 'object' ? payload : {};
    if (typeof id !== 'string' || typeof muted !== 'boolean') return ack(BAD_REQUEST);
    times = times.filter((t) => Date.now() - t < MOD_RATE.window);
    if (times.length >= MOD_RATE.max) return ack({ error: 'Biraz bekle, çok hızlı.' });
    const room = rooms.get(code);
    const target = room?.users.get(id);
    if (!target) return ack({ error: 'Bu kişi odada değil.' });
    const existing = modMuteOf(target.home, target.key);
    const error = mutes.check({
      actor: { key: account.key, admin: accounts.isAdmin(account.key), ownsOrigin: roomStore.get(target.home)?.ownerId === account.key },
      target: { key: target.key, admin: accounts.isAdmin(target.key) },
      existing,
    });
    if (error) return ack({ error });
    times.push(Date.now());
    const by = accounts.isAdmin(account.key) ? 'admin' : 'owner';
    // Yayın ve cevap, kayda yazıldıktan sonra okunan etkin durumu taşır.
    const effective = () => modMuteOf(target.home, target.key)?.by || null;
    if (muted) {
      if (by === 'admin') mutes.setAdmin(target.key, account.name); // hesaba: her odada, kalkana kadar
      else mutes.setOwner(target.home, target.key, account.name); // kökenin odasına
      target.muted = true; // kendi mikrofonu da kapalı sayılır
      io.to(code).emit('user-muted', { id, muted: true });
      io.to(code).emit('user-modmuted', { id, muted: Boolean(effective()), by: effective() });
      postSystem(room, `${target.name} susturuldu (susturan: ${account.name})`);
    } else {
      if (!existing) return ack({ modMuted: effective() });
      // Yönetici tek seferde duyulur yapar: hesabın her odadaki sahip kayıtları da silinir. Sahibin kaldırması
      // yalnız kendi odasının kaydını siler.
      if (by === 'admin') {
        mutes.removeAdmin(target.key);
        mutes.removeOwnerEverywhere(target.key);
      } else mutes.removeOwner(target.home, target.key);
      // Mikrofon kendiliğinden açılmaz: kişi kendisi açana kadar sessizde kalır.
      io.to(code).emit('user-modmuted', { id, muted: Boolean(effective()), by: effective() });
      postSystem(room, `${target.name} artık konuşabilir (susturmayı kaldıran: ${account.name})`);
    }
    ack({ modMuted: effective() });
  });
}

const BAD_REQUEST = { error: 'İstek işlenemedi.' };

// Soketin bütün işleyicileri korumalı kaydedilir: bozuk istek (ör. null gövde, açılamayan argüman)
// işleyicide hata atarsa ya da async işleyici reddedilirse süreç düşmez; uyarı yazılır (gövde yazılmaz),
// ack'li istek cevap almadıysa BAD_REQUEST alır.
function guardHandlers(socket) {
  const on = socket.on.bind(socket);
  socket.on = (event, handler) => on(event, (...args) => {
    let acked = false;
    const last = args.length - 1;
    if (typeof args[last] === 'function') {
      const reply = args[last];
      args[last] = (...res) => { acked = true; reply(...res); };
    }
    const fail = (err) => {
      console.warn(`soket işleyicisi hata verdi (${event}):`, err?.message || err);
      if (!acked && typeof args[last] === 'function') args[last](BAD_REQUEST);
    };
    try {
      const out = handler(...args);
      if (out && typeof out.catch === 'function') out.catch(fail);
    } catch (err) {
      fail(err);
    }
  });
}

io.on('connection', (socket) => {
  guardHandlers(socket);
  let code = null;
  // leaveRoom/enterRoom (ve ileride oda taşıma) soketin odasını dışarıdan değiştirir.
  socket.data.code = null;
  socket.data.setCode = (c) => { code = c; socket.data.code = c; };

  socket.on('time', (ack) => typeof ack === 'function' && ack(Date.now()));

  // İsim hesaptan gelir; herkes kendi hesabıyla girer. Şifreli odada üye olmayan şifre yazar.
  let joining = false; // şifre denetlenirken ikinci join gelmesin
  // Yarım kalan girişi geri alır: "ayrıldı" mesajı ve oyun temizliği yok (katılma tamamlanmadı).
  const undoEnter = () => {
    const roomCode = code;
    const room = rooms.get(roomCode);
    if (room?.users.delete(socket.id)) {
      io.to(roomCode).emit('user-left', socket.id);
      roomsChanged();
    }
    socket.data.yaprakRoom = null;
    socket.leave(roomCode);
    socket.leave(JOINED);
    backToLobby(socket);
    socket.data.setCode(null);
    if (room && room.users.size === 0) roomEmptied(roomCode);
  };
  socket.on('join', async ({ token, clientId, room: roomId = 'genel', password } = {}, ack) => {
    if (typeof ack !== 'function' || code || joining) return;
    const bound = socket.data.account;
    if (bound) {
      const account = accounts.accountByToken(token);
      if (!account) return ack(SESSION_GONE);
      if (account.key !== bound.key) return ack(OTHER_ACCOUNT);
    }
    joining = true;
    let res, rejoined, payload;
    try {
      res = await admit(socket, { token, clientId, roomId, password });
      if (!socket.connected) return; // şifre denetlenirken ayrıldı
      if (res.error) return ack(res);
      if (!bindAccount(socket, res.account)) return ack(OTHER_ACCOUNT); // denetlenirken hello başka hesapla bağladı
      bindToken(socket, token);
      // Birleşik misafir odaya giren ev sahibi odaya yerleşir; kökeni misafir oda kalır.
      ({ rejoined, ...payload } = enterRoom(socket, res.account, res.clientId, merge.hostOf(res.roomId), res.roomId));
    } catch (err) {
      // Beklenmeyen hata sunucuyu düşürmesin (yakalanmayan ret süreci kapatır); istemci cevapsız kalmasın.
      console.warn('odaya giriş', err.message);
      if (code) undoEnter(); // enterRoom yarıda kaldıysa code dolu kalır ve yeniden deneme yok sayılırdı
      else backToLobby(socket); // kimliklendi ama odaya giremedi: listede beklesin
      return ack({ error: 'Odaya girilemedi, biraz sonra tekrar dene.' });
    } finally {
      joining = false;
    }
    if (payload.error) backToLobby(socket); // kimliklendi ama odaya giremedi (oda dolu): listede beklesin
    ack(payload);
    // Cevaptan sonra: giren kişi bu mesajı hem geçmişte hem bildirimde iki kez görmesin.
    if (!payload.error && !rejoined) postSystem(getRoom(code), `${res.account.name} odaya katıldı`, { event: 'join', from: socket.id });
  });

  // Oda listesi ekranı: soketi hesaba bağlar ve (odada değilse) listeye alır. Yalnız dinleme hakkı
  // verir; aynı hesabın odadaki soketine dokunmaz.
  socket.on('hello', ({ token } = {}, ack) => {
    if (typeof ack !== 'function') return;
    const account = accounts.accountByToken(token);
    if (!account) return ack(SESSION_GONE);
    if (!bindAccount(socket, account)) return ack(OTHER_ACCOUNT);
    bindToken(socket, token);
    accounts.seen(account.key);
    if (!code) socket.join(LOBBY);
    const res = { rooms: roomList(account) };
    if (accounts.isAdmin(account.key)) res.pending = roomStore.pendingCount();
    ack(res);
  });

  // WebRTC sinyal mesajlarını (offer/answer/ice) aynı odadaki hedefe iletir. epoch: gönderen bağlantının
  // kurulduğu giriş; eski girişinkiler düşer (epoch'suz eski istemci sekmeleri yine iletilir).
  socket.on('signal', ({ to, data, epoch } = {}) => {
    if (!code || !getRoom(code).users.has(to)) return;
    if (epoch != null && epoch !== socket.data.epoch) return;
    io.to(to).emit('signal', { from: socket.id, data });
  });

  // Kayıt yapan herkes odadakilere bildirilir; kimse habersiz kaydedilmesin.
  socket.on('rec', (on) => {
    if (!code) return;
    const user = getRoom(code).users.get(socket.id);
    user.recording = Boolean(on);
    socket.to(code).emit('rec', { id: socket.id, on: user.recording });
  });

  socket.on('mute', (muted) => {
    if (!code) return;
    const user = getRoom(code).users.get(socket.id);
    if (!user) return;
    if (!muted && modMuteOf(user.home, user.key)) return; // susturulan kendi mikrofonunu açamaz
    user.muted = Boolean(muted);
    socket.to(code).emit('user-muted', { id: socket.id, muted: user.muted });
  });

  socket.on('screen:start', (ack) => {
    if (!code || typeof ack !== 'function') return;
    const room = getRoom(code);
    if (room.sharer && room.sharer !== socket.id) {
      return ack({ error: `${room.users.get(room.sharer)?.name || 'Biri'} zaten ekran paylaşıyor.` });
    }
    room.sharer = socket.id;
    socket.to(code).emit('screen', socket.id);
    ack({});
  });

  socket.on('screen:stop', () => {
    if (!code) return;
    stopSharing(getRoom(code), code, socket.id);
  });

  // Kişinin videosu donuyor mu; diğerlerinin listesinde ⏳ olarak görünür.
  socket.on('video-state', (state) => {
    if (!code || (state !== 'buffering' && state !== 'ok')) return;
    socket.to(code).emit('video-state', { id: socket.id, state });
  });

  let lastChat = 0;
  socket.on('chat', (text) => {
    if (!code || typeof text !== 'string' || Date.now() - lastChat < CHAT_COOLDOWN) return;
    text = text.trim().slice(0, CHAT_MAX_LENGTH);
    if (!text) return;
    lastChat = Date.now();
    const room = getRoom(code);
    postChat(room, { from: socket.id, name: room.users.get(socket.id).name, text, ts: Date.now() });
  });

  let lastImage = 0;
  socket.on('chat:image', ({ data, type, caption } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) return ack({ error: 'Odada değilsin.' });
    if (Date.now() - lastImage < IMAGE_COOLDOWN) return ack({ error: 'Biraz bekle, çok hızlı gönderiyorsun.' });
    if (!imageOk(data, type, IMAGE_MAX_BYTES)) {
      return ack({ error: 'Bu dosya gönderilemedi (desteklenmeyen tür ya da çok büyük).' });
    }
    lastImage = Date.now();
    const id = crypto.randomUUID();
    images.set(id, { buf: data, type, code });
    const room = getRoom(code);
    const text = typeof caption === 'string' ? caption.trim().slice(0, CHAT_MAX_LENGTH) : '';
    postChat(room, { from: socket.id, name: room.users.get(socket.id).name, text, image: `img/${id}`, ts: Date.now() });
    ack({});
  });

  let lastSfx = 0;
  // Susturulan kişi ses efektiyle de konuşamaz (çalamaz, yükleyemez).
  const silenced = () => {
    const user = code && getRoom(code).users.get(socket.id);
    return Boolean(user && modMuteOf(user.home, user.key));
  };
  const SILENCED_SFX = 'Susturuldun; susturman kalkana kadar ses efekti çalamazsın.';
  socket.on('sfx', (id) => {
    if (!code || typeof id !== 'string' || Date.now() - lastSfx < SFX_COOLDOWN) return;
    if (silenced()) return socket.emit('notice', SILENCED_SFX);
    if (!SFX_IDS.has(id) && !getRoom(code).customSfx.has(id)) return;
    lastSfx = Date.now();
    socket.to(code).emit('sfx', { id, by: getRoom(code).users.get(socket.id).name });
  });

  // Kullanıcının yüklediği efekt: istemci 16-bit mono WAV'a çevirip gönderir.
  let lastUpload = 0;
  socket.on('sfx:upload', ({ data, label } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) return ack({ error: 'Odada değilsin.' });
    if (silenced()) return ack({ error: 'Susturuldun; susturman kalkana kadar ses efekti yükleyemezsin.' });
    if (Date.now() - lastUpload < CUSTOM_SFX_COOLDOWN) return ack({ error: 'Biraz bekle, çok hızlı yüklüyorsun.' });
    label = typeof label === 'string' ? label.trim().slice(0, 16) : '';
    const isWav = Buffer.isBuffer(data) && data.length > 44 && data.length <= CUSTOM_SFX_MAX_BYTES &&
      data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WAVE';
    if (!label) return ack({ error: 'Efekte bir isim ver.' });
    if (!isWav) return ack({ error: 'Ses dosyası işlenemedi.' });
    lastUpload = Date.now();
    const room = getRoom(code);
    const by = room.users.get(socket.id).name;
    const id = crypto.randomUUID();
    room.customSfx.set(id, { buf: data, label, by });
    store.putFile(`sfx/${id}.wav`, data, 'audio/wav');
    if (room.customSfx.size > CUSTOM_SFX_MAX) {
      const oldest = room.customSfx.keys().next().value;
      room.customSfx.delete(oldest);
      store.deleteFile(`sfx/${oldest}.wav`);
    }
    saveCustomSfx(room);
    io.to(code).emit('sfx:list', customSfxList(room));
    io.to(code).emit('notice', `${by} yeni efekt ekledi: ${label}`);
    ack({});
  });

  socket.on('sfx:remove', (id) => {
    if (!code || !getRoom(code).customSfx.delete(id)) return;
    store.deleteFile(`sfx/${id}.wav`);
    saveCustomSfx(getRoom(code));
    io.to(code).emit('sfx:list', customSfxList(getRoom(code)));
  });

  // Video dosyası yükleme: begin yer ayırır ve bir anahtar verir, parçalar HTTP ile gelir, finish sıraya ekler.
  socket.on('video:begin', async ({ name, size, type } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) return ack({ error: 'Odada değilsin.' });
    if (silenced()) return ack({ error: 'Susturuldun; susturman kalkana kadar video yükleyemezsin.' });
    ack(await videos.begin({ owner: socket.id, name, size, type }));
  });

  socket.on('video:finish', async ({ id, token, thumb } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) {
      await videos.abort(id, socket.id);
      return ack({ error: 'Odada değilsin.' });
    }
    const roomCode = code;
    const uploader = getRoom(roomCode).users.get(socket.id);
    const res = await videos.finish({ id, token, owner: socket.id, thumb, room: roomCode, by: uploader?.name, byKey: uploader?.key });
    if (res.error) return ack(res);
    if (!rooms.has(roomCode) || !getRoom(roomCode).users.has(socket.id)) return ack({ error: 'Odadan çıktın; video eklenmedi.' });
    const room = getRoom(roomCode);
    const by = room.users.get(socket.id).name;
    const item = { id: nextItemId++, videoId: `f:${id}`, ...videos.item(id), by, likes: new Map(), dislikes: new Map(), reactions: new Map() };
    if (room.current) room.queue.push(item);
    else setCurrent(room, item);
    io.to(roomCode).emit('notice', `${by} ekledi: ${item.title}`);
    broadcastMedia(roomCode);
    ack({});
  });

  socket.on('video:abort', (id) => typeof id === 'string' && videos.abort(id, socket.id));

  socket.on('video:remove', async (id, ack) => {
    if (typeof ack !== 'function') return;
    if (!code || typeof id !== 'string') return ack({ error: 'Odada değilsin.' });
    const user = getRoom(code).users.get(socket.id);
    ack(await videos.remove(id, { key: user.key, admin: user.admin }, videosInUse()));
  });

  socket.on('media:add', async (videoId) => {
    if (!code || typeof videoId !== 'string') return;
    const tweetId = videoId.match(TWEET_ID)?.[1];
    const fileId = videoId.match(FILE_ID)?.[1];
    if (!tweetId && !fileId && !VIDEO_ID.test(videoId)) return;
    const roomCode = code;
    const by = getRoom(roomCode).users.get(socket.id).name;
    let info;
    if (tweetId) {
      info = await fetchTweet(tweetId);
      if (!info) return socket.emit('notice', 'Bu X postunda oynatılabilir video bulunamadı.');
    } else if (fileId) {
      info = videos.item(fileId);
      if (!info) return socket.emit('notice', 'Bu video dosyası artık sunucuda yok.');
    } else {
      info = { title: (await fetchTitle(videoId)) || videoId };
    }
    if (!rooms.has(roomCode)) return;
    const room = getRoom(roomCode);
    const { title, thumb = null, sources = null, subtitles = null } = info;
    const item = { id: nextItemId++, videoId, title, thumb, sources, subtitles, by, likes: new Map(), dislikes: new Map(), reactions: new Map() };
    if (room.current) {
      room.queue.push(item);
    } else {
      setCurrent(room, item);
    }
    io.to(roomCode).emit('notice', `${by} ekledi: ${title}`);
    broadcastMedia(roomCode);
  });

  const voter = () => {
    const user = getRoom(code).users.get(socket.id);
    return { key: user.clientId || socket.id, name: user.name };
  };

  // vote: 1 beğen, -1 beğenme; aynı oya tekrar basmak geri alır.
  socket.on('media:vote', ({ itemId, vote } = {}) => {
    if (!code || (vote !== 1 && vote !== -1)) return;
    const item = findItem(getRoom(code), itemId);
    if (!item) return;
    const { key, name } = voter();
    const [mine, other] = vote === 1 ? [item.likes, item.dislikes] : [item.dislikes, item.likes];
    other.delete(key);
    if (mine.has(key)) mine.delete(key);
    else mine.set(key, name);
    broadcastMedia(code);
  });

  socket.on('media:react', ({ itemId, emoji } = {}) => {
    if (!code || !REACTIONS.includes(emoji)) return;
    const item = findItem(getRoom(code), itemId);
    if (!item) return;
    const { key, name } = voter();
    if (!item.reactions.has(emoji)) item.reactions.set(emoji, new Map());
    const who = item.reactions.get(emoji);
    if (who.has(key)) who.delete(key);
    else who.set(key, name);
    broadcastMedia(code);
  });

  socket.on('media:play', (position) => {
    if (!code || !getRoom(code).current) return;
    setPlayback(getRoom(code), true, position);
    broadcastMedia(code);
  });

  socket.on('media:pause', (position) => {
    if (!code || !getRoom(code).current) return;
    setPlayback(getRoom(code), false, position);
    broadcastMedia(code);
  });

  socket.on('media:seek', (position) => {
    if (!code || !getRoom(code).current) return;
    const room = getRoom(code);
    setPlayback(room, room.playing, position);
    broadcastMedia(code);
  });

  // Hız değişince konum o anki yerinde dondurulur, sonrası yeni hızla akar.
  socket.on('media:rate', (rate) => {
    const room = code && getRoom(code);
    if (!room?.current || !RATES.includes(rate)) return;
    if (!/^[xf]:/.test(room.current.videoId) && rate > YT_MAX_RATE) return;
    if (rate === (room.rate || 1)) return;
    setPlayback(room, room.playing, currentPosition(room));
    room.rate = rate;
    broadcastMedia(code);
  });

  socket.on('media:next', () => {
    if (!code) return;
    playNext(getRoom(code));
    broadcastMedia(code);
  });

  socket.on('media:loop', (on) => {
    if (!code || typeof on !== 'boolean') return;
    const room = getRoom(code);
    if (!room.current || room.loop === on) return;
    room.loop = on;
    const by = room.users.get(socket.id).name;
    io.to(code).emit('notice', on ? `${by} döngüyü açtı: ${room.current.title}` : `${by} döngüyü kapattı`);
    broadcastMedia(code);
  });

  // Video bittiğinde her istemci bildirir; yalnızca hâlâ çalan video için ilerlenir.
  // Döngü açıksa video baştan başlar. Geç kalan istemcinin "bitti"si yeni turu bozmasın diye
  // baştan başlatmadan sonraki birkaç saniye gelen bildirim yok sayılır.
  socket.on('media:ended', (videoId) => {
    if (!code) return;
    const room = getRoom(code);
    if (room.current?.videoId !== videoId || currentPosition(room) < 1) return;
    if (room.loop) {
      if (Date.now() - (room.loopedAt || 0) < LOOP_GRACE) return;
      room.loopedAt = Date.now();
      setPlayback(room, true, 0);
    } else {
      playNext(room);
    }
    broadcastMedia(code);
  });

  // Video oynatılamıyorsa (gömme kapalı, silinmiş) atlanır. Tek kişinin cihazındaki sorun
  // (reklam engelleyici, tarayıcı) herkesin şarkısını geçmesin: odanın yarısı bildirince atlanır.
  socket.on('media:error', (data, ack) => {
    if (!code) return;
    const { videoId, error } = typeof data === 'string' ? { videoId: data } : data || {};
    const room = getRoom(code);
    const done = (skipped) => typeof ack === 'function' && ack(skipped);
    if (room.current?.videoId !== videoId) return done(false);
    const failed = (room.current.failed ??= new Set());
    failed.add(socket.id);
    if (failed.size * 2 < room.users.size) return done(false);
    const why = Number.isInteger(error) ? ` (YouTube hata ${error})` : '';
    io.to(code).emit('notice', `Oynatılamadı, atlandı: ${room.current.title}${why}`);
    playNext(room);
    broadcastMedia(code);
    done(true);
  });

  socket.on('media:remove', (index) => {
    if (!code) return;
    const room = getRoom(code);
    if (!Number.isInteger(index) || !room.queue[index]) return;
    room.queue.splice(index, 1);
    broadcastMedia(code);
  });

  socket.on('media:playNow', (index) => {
    if (!code) return;
    const room = getRoom(code);
    if (!Number.isInteger(index) || !room.queue[index]) return;
    setCurrent(room, room.queue.splice(index, 1)[0]);
    broadcastMedia(code);
  });

  // Tier list olayları listenin kimliğiyle gelir; liste yoksa ya da başkasınınsa yok sayılır.
  const withList = (listId, fn) => {
    if (!code) return;
    const room = getRoom(code);
    const list = room.tierLists.find((l) => l.id === listId);
    if (!list || list.by !== room.users.get(socket.id).name) return;
    if (fn(list, room) !== false) broadcastTierLists(room);
  };
  const cleanText = (text, max) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  socket.on('tierlist:create', (title, ack) => {
    if (!code || typeof ack !== 'function') return;
    const room = getRoom(code);
    title = cleanText(title, TIERLIST_TITLE_MAX);
    if (!title) return ack({ error: 'Listeye bir isim ver.' });
    const by = room.users.get(socket.id).name;
    const full = tierListFull(room, by);
    if (full) return ack({ error: full });
    const list = { id: nextTierId++, title, by, tiers: DEFAULT_TIERS.map(newTierRow), pool: [], cards: new Map() };
    room.tierLists.push(list);
    broadcastTierLists(room);
    socket.to(code).emit('notice', `${by} yeni tier list oluşturdu: ${title}`);
    ack({ id: list.id });
  });

  // Kendine al: aynı başlık, satır adları ve kartlarla yeni bir liste; kartlar yerleşmemiş gelir.
  socket.on('tierlist:copy', (listId, ack) => {
    if (!code || typeof ack !== 'function') return;
    const room = getRoom(code);
    const from = room.tierLists.find((l) => l.id === listId);
    if (!from) return ack({ error: 'Bu liste silinmiş.' });
    const by = room.users.get(socket.id).name;
    const full = tierListFull(room, by);
    if (full) return ack({ error: full });
    const order = [...from.tiers.flatMap((t) => t.cards), ...from.pool];
    const list = { id: nextTierId++, title: from.title, by, from: from.by, cover: from.cover || null, tiers: from.tiers.map((t) => newTierRow(t.name)), pool: [], cards: new Map() };
    for (const oldId of order) {
      const card = from.cards.get(oldId);
      if (!card) continue;
      const copy = { ...card, id: nextTierId++ };
      list.cards.set(copy.id, copy);
      list.pool.push(copy.id);
    }
    room.tierLists.push(list);
    broadcastTierLists(room);
    ack({ id: list.id });
  });

  socket.on('tierlist:delete', (listId) => withList(listId, (list, room) => {
    room.tierLists.splice(room.tierLists.indexOf(list), 1);
    for (const id of [...list.cards.keys()]) deleteCard(room, list, id);
    dropImage(room, list.cover);
  }));

  // Kapak: data null ise kapak kaldırılır (ilk kartın resmine döner).
  socket.on('tierlist:cover', ({ listId, data, type } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) return ack({ error: 'Odada değilsin.' });
    if (Date.now() - lastCard < CARD_COOLDOWN) return ack({ error: 'Biraz bekle, çok hızlı ekliyorsun.' });
    const room = getRoom(code);
    const list = room.tierLists.find((l) => l.id === listId);
    if (!list) return ack({ error: 'Bu liste silinmiş.' });
    if (list.by !== room.users.get(socket.id).name) return ack({ error: 'Bu liste senin değil.' });
    let cover = null;
    if (data != null && !(cover = keepImage(data, type))) return ack({ error: 'Bu resim eklenemedi (desteklenmeyen tür ya da çok büyük).' });
    lastCard = Date.now();
    withList(listId, (l, room) => {
      const old = l.cover;
      l.cover = cover;
      dropImage(room, old);
    });
    ack({});
  });

  socket.on('tierlist:rename', ({ listId, title } = {}) => withList(listId, (list) => {
    title = cleanText(title, TIERLIST_TITLE_MAX);
    if (!title) return false;
    list.title = title;
  }));

  socket.on('tier:add', (listId) => withList(listId, (list) => {
    if (list.tiers.length >= TIER_MAX) return false;
    list.tiers.push(newTierRow(String(list.tiers.length + 1)));
  }));

  // Silinen satırdaki kartlar havuza döner.
  socket.on('tier:remove', ({ listId, tierId } = {}) => withList(listId, (list) => {
    const i = list.tiers.findIndex((t) => t.id === tierId);
    if (i < 0 || list.tiers.length <= 1) return false;
    list.pool.push(...list.tiers.splice(i, 1)[0].cards);
  }));

  socket.on('tier:rename', ({ listId, tierId, name } = {}) => withList(listId, (list) => {
    const tier = list.tiers.find((t) => t.id === tierId);
    name = cleanText(name, TIER_NAME_MAX);
    if (!tier || !name) return false;
    tier.name = name;
  }));

  // dir: -1 yukarı, 1 aşağı
  socket.on('tier:shift', ({ listId, tierId, dir } = {}) => withList(listId, (list) => {
    const i = list.tiers.findIndex((t) => t.id === tierId);
    const j = i + (dir === -1 ? -1 : 1);
    if (i < 0 || j < 0 || j >= list.tiers.length) return false;
    [list.tiers[i], list.tiers[j]] = [list.tiers[j], list.tiers[i]];
  }));

  let lastCard = 0;
  socket.on('card:add', ({ listId, text, data, type } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!code) return ack({ error: 'Odada değilsin.' });
    if (Date.now() - lastCard < CARD_COOLDOWN) return ack({ error: 'Biraz bekle, çok hızlı ekliyorsun.' });
    const room = getRoom(code);
    const list = room.tierLists.find((l) => l.id === listId);
    if (!list) return ack({ error: 'Bu liste silinmiş.' });
    if (list.by !== room.users.get(socket.id).name) return ack({ error: 'Bu liste senin değil; kendine alıp düzenleyebilirsin.' });
    if (list.cards.size >= CARD_MAX) return ack({ error: `Bir listede en fazla ${CARD_MAX} kart olabilir.` });
    text = cleanText(text, CARD_TEXT_MAX);
    let image = null;
    if (data != null && !(image = keepImage(data, type))) return ack({ error: 'Bu resim eklenemedi (desteklenmeyen tür ya da çok büyük).' });
    if (!text && !image) return ack({ error: 'Karta bir isim yaz ya da resim seç.' });
    lastCard = Date.now();
    withList(listId, (l, room) => {
      const card = { id: nextTierId++, text, image, by: room.users.get(socket.id).name };
      l.cards.set(card.id, card);
      l.pool.push(card.id);
    });
    ack({});
  });

  socket.on('card:remove', ({ listId, cardId } = {}) => withList(listId, (list, room) => {
    if (!list.cards.has(cardId)) return false;
    deleteCard(room, list, cardId);
  }));

  // to: satır kimliği ya da havuz için null; index: o yerdeki sırası.
  socket.on('card:move', ({ listId, cardId, to, index } = {}) => withList(listId, (list) => {
    if (!list.cards.has(cardId)) return false;
    const target = to == null ? list.pool : list.tiers.find((t) => t.id === to)?.cards;
    if (!target) return false;
    takeCard(list, cardId);
    const at = Number.isInteger(index) ? Math.max(0, Math.min(index, target.length)) : target.length;
    target.splice(at, 0, cardId);
  }));

  // ---------- Lobi ----------
  // Grup oyunları (süre yarışı, dinozor, kelime) lobiyle başlar: biri lobi kurar, isteyen girer ya da çıkar,
  // kuran başlatınca oyun lobideki ekiple başlar. Lobide olmayanlar oyunu izler.

  const lobbyAction = (fn) => (arg = {}) => {
    if (!code || !LOBBY_GAMES[arg.game]) return;
    const room = getRoom(code);
    fn(room, room.users.get(socket.id).name, arg.game, arg);
  };
  const lobbyError = (text) => socket.emit('notice', text);

  // again: biten oyunun ekibi (odada olanlar) lobiye hazır girer.
  socket.on('lobby:open', lobbyAction((room, name, game, { again }) => {
    if (room.lobbies[game]) return lobbyError('Bu oyunun lobisi zaten açık.');
    if (gameRunning(room, game)) return lobbyError('Bu oyun sürüyor; bitince yeni lobi kurulabilir.');
    const players = [name, ...(again ? lastPlayers(room, game).filter((n) => n !== name && n !== BOT) : [])].slice(0, LOBBY_GAMES[game].max);
    if (room.bot && players.length < LOBBY_GAMES[game].max) players.push(BOT);
    // Ayarlar (tur sayısı, tahta) son başlatılan lobiden kalır; kelimede anlatıcı her seferinde yeniden seçilir.
    const opts = { ...LOBBY_GAMES[game].opts, ...(game === 'kelime' ? {} : room.lobbyOpts[game]) };
    room.lobbies[game] = { game, host: name, players, opts, max: LOBBY_GAMES[game].max };
    sendLobbies(room);
    postSystem(room, `${name} ${LOBBY_GAMES[game].label} lobisi kurdu; katılmak isteyen girsin.`);
  }));

  socket.on('lobby:join', lobbyAction((room, name, game) => {
    const lobby = room.lobbies[game];
    if (!lobby || lobby.players.includes(name)) return;
    // Lobi doluysa ve botsa içeride, bot yerini insana bırakır.
    if (lobby.players.length >= LOBBY_GAMES[game].max && lobby.players.includes(BOT)) lobby.players = lobby.players.filter((n) => n !== BOT);
    if (lobby.players.length >= LOBBY_GAMES[game].max) return lobbyError(`Lobi dolu (en fazla ${LOBBY_GAMES[game].max} kişi).`);
    lobby.players.push(name);
    sendLobbies(room);
  }));

  socket.on('lobby:leave', lobbyAction((room, name, game) => leaveLobby(room, game, name)));

  // Kurallar: tur sayısı (yarış) kuranındır; kelimede anlatıcı koltuğunu lobideki herkes alabilir.
  socket.on('lobby:opts', lobbyAction((room, name, game, { rounds, narrator, numbers, colors, digits, level, secs, target, lang }) => {
    const lobby = room.lobbies[game];
    if (!lobby?.players.includes(name)) return;
    if (kartGames.KEYS.includes(game) && name === lobby.host) return (kartGames.lobbyOpts(lobby, game, { rounds, target }), sendLobbies(room));
    if (game === 'mantik') mantik.lobbyOpts(lobby, name, { level });
    if (game === 'dorttas' && name === lobby.host && dorttas.LEVELS.includes(level)) lobby.opts.level = level;
    if (game === 'duvar' && name === lobby.host && duvar.LEVELS.includes(level)) lobby.opts.level = level;
    if (game === 'kodadi' && name === lobby.host) {
      if (kodadi.LANGS.includes(lang)) lobby.opts.lang = lang;
      if (secs !== undefined && kodadi.TIMERS.includes(Number(secs))) lobby.opts.secs = Number(secs);
    }
    if (game === 'daktilo' && name === lobby.host && daktilo.DURATIONS.includes(secs)) lobby.opts.secs = secs;
    if (game === 'race' && name === lobby.host && RACE_ROUNDS.includes(rounds)) lobby.opts.rounds = rounds;
    if (game === 'hedef' && name === lobby.host && hedef.ROUNDS.includes(rounds)) lobby.opts.rounds = rounds;
    if (game === 'sayi' && name === lobby.host && Number.isInteger(digits) && digits >= SAYI_DIGITS[0] && digits <= SAYI_DIGITS[1]) lobby.opts.digits = digits;
    if (game === 'memory' && name === lobby.host) {
      const set = memoryBoard(numbers ?? lobby.opts.numbers, colors ?? lobby.opts.colors);
      if (!set) return;
      Object.assign(lobby.opts, set);
    }
    if (game === 'kelime' && narrator !== undefined) {
      const who = narrator === 'bot' ? BOT : narrator === 'me' ? name : null;
      if (who && !lobby.players.includes(who)) return;
      if (who && lobby.opts.narrator && lobby.opts.narrator !== who) return lobbyError(`Anlatıcı ${lobby.opts.narrator} oldu.`);
      if (!who && lobby.opts.narrator !== name && lobby.opts.narrator !== BOT) return;
      lobby.opts.narrator = who;
    }
    sendLobbies(room);
  }));

  socket.on('lobby:start', lobbyAction((room, name, game) => {
    const lobby = room.lobbies[game];
    if (!lobby || lobby.host !== name) return;
    if (lobby.players.length < LOBBY_GAMES[game].min) return lobbyError(`Bu oyun için lobide en az ${LOBBY_GAMES[game].min} kişi olmalı${room.bot ? '' : '; tek başınaysan botu ekle'}.`);
    if (gameRunning(room, game)) return;
    delete room.lobbies[game];
    room.lobbyOpts[game] = lobby.opts;
    sendLobbies(room);
    LOBBY_GAMES[game].start(room, name, lobby.players, lobby.opts);
  }));

  socket.on('lobby:cancel', lobbyAction((room, name, game) => {
    if (room.lobbies[game]?.host !== name) return;
    delete room.lobbies[game];
    sendLobbies(room);
  }));

  // ---------- Kaydırmaca ----------

  socket.on('klotski:win', ({ level, steps, ms } = {}) => {
    if (!code || typeof level !== 'string' || !Array.isArray(steps) || steps.length > 5000) return;
    const room = getRoom(code);
    klotskiWin(room, room.users.get(socket.id).name, level, steps, ms);
  });

  // ---------- Eşini bul ----------

  socket.on('memory:flip', (id) => {
    if (!code || !Number.isInteger(id)) return;
    const room = getRoom(code);
    memoryFlip(room, room.users.get(socket.id).name, id);
  });

  socket.on('memory:end', () => {
    if (!code) return;
    const room = getRoom(code);
    const name = room.users.get(socket.id).name;
    if (!room.memory || room.memory.done || !room.memory.players.includes(name)) return;
    finishMemory(room, `${name} oyunu bitirdi.`);
  });

  socket.on('memory:close', () => {
    if (!code) return;
    const room = getRoom(code);
    if (!room.memory?.done) return;
    room.memory = null;
    sendMemory(room);
  });

  // ---------- Hedef sayı ----------

  hedef.attach(socket, () => (code ? { room: getRoom(code), name: getRoom(code).users.get(socket.id)?.name } : null));

  // ---------- Sayı bulmaca ----------

  const sayiAction = (fn) => (value) => {
    if (!code || typeof value !== 'string') return;
    const room = getRoom(code);
    fn(room, room.users.get(socket.id).name, value);
  };
  socket.on('sayi:secret', sayiAction(sayiSecret));
  socket.on('sayi:guess', sayiAction(sayiGuess));

  socket.on('sayi:end', () => {
    if (!code) return;
    const room = getRoom(code);
    const name = room.users.get(socket.id).name;
    if (!room.sayi || room.sayi.done || !room.sayi.players.includes(name)) return;
    // Bulan varsa puana göre biter; yoksa kazanan yok.
    if (room.sayi.phase === 'play' && Object.keys(room.sayi.finished).length) return finishSayiByPoints(room, `${name} oyunu bitirdi.`);
    finishSayi(room, [], `${name} oyunu bitirdi.`);
  });

  socket.on('sayi:close', () => {
    if (!code) return;
    const room = getRoom(code);
    if (!room.sayi?.done) return;
    room.sayi = null;
    sendSayi(room);
  });

  kutu.bind(socket, () => code);
  yorunge.bind(socket, () => code);
  yaprak.bind(socket, () => code);
  kural.bind(socket, () => code); // Gizli kural olayları (games/kural.js)
  // ---------- Mantık tablosu ----------

  mantik.bind(socket, () => code);
  daktilo.bind(socket, () => code); // Daktilo düellosu (games/daktilo.js)
  xox.bind(socket, () => code); // İttirmeli XOX (games/xox.js)
  dorttas.bind(socket, () => code); // Dört Taş (games/dorttas.js)
  duvar.bind(socket, () => code); // Duvar (games/duvar.js)
  kodadi.bind(socket, () => code); // Kod Adı / Codenames (games/kodadi.js)
  frekans.bind(socket, () => code); // Frekans / Wavelength (games/frekans.js)
  yapboz.bind(socket, () => code); // Yapboz (games/yapboz.js)
  masa.bind(socket, () => code); // Masa (games/masa.js)
  besharf.bind(socket, () => code); // Beş Harf (games/besharf.js)
  boards.bind(socket, () => code); // Hızlı okuma sonuçları (games/boards.js)
  kartGames.bind(socket, () => code); // Kağıt oyunları (games/kart.js)

  // ---------- Radyo ----------
  // Seçilen istasyon odanın ortak radyosudur; Radyo sayfasındaki herkes onu dinler.

  let lastRadio = 0;
  const radioAction = (fn) => (...args) => {
    if (!code || Date.now() - lastRadio < RADIO_COOLDOWN) return;
    lastRadio = Date.now();
    const room = getRoom(code);
    fn(room, room.users.get(socket.id).name, ...args);
  };

  socket.on('radio:play', radioAction((room, name, id) => {
    const station = radioStations.get(id);
    if (station && room.radio?.id !== id) setRadio(room, station, name);
  }));

  socket.on('radio:random', radioAction((room, name) => {
    if (!radioStations.size) return socket.emit('notice', 'Radyo listesi yükleniyor, birazdan tekrar dene.');
    setRadio(room, pick([...radioStations.values()]), name);
  }));

  socket.on('radio:stop', radioAction((room, name) => {
    if (!room.radio) return;
    room.radio = null;
    io.to(room.code).emit('radio', null);
    postSystem(room, `📻 ${name} radyoyu kapattı`);
  }));

  // ---------- Amuda kalkan eşek ----------
  // Yalnızca yönetici çıkarır; odadaki herkesin ekranında ortada belirir (public/esek.js). Art arda basılmasın diye bekleme var.
  let lastEsek = 0;
  socket.on('esek:show', () => {
    if (!code || Date.now() - lastEsek < ESEK_COOLDOWN) return;
    const user = getRoom(code).users.get(socket.id);
    if (!user?.admin) return;
    lastEsek = Date.now();
    io.to(code).emit('esek', { by: user.name, seed: Math.floor(Math.random() * 1e9) });
  });

  // ---------- Süre tahmini ----------
  // Süreyi oyuncunun tarayıcısı ölçer; sunucu sadece sonuçları odaya dağıtır.

  socket.on('timing:target', (target) => {
    if (!code) return;
    const room = getRoom(code);
    if (target === 'random') {
      const [min, max] = TIMING_RANDOM;
      target = min + Math.floor(Math.random() * (max - min + 1));
    }
    if (!Number.isInteger(target) || target < TIMING_TARGET_MIN || target > TIMING_TARGET_MAX) return;
    room.timing.target = target;
    sendTiming(room);
    socket.to(code).emit('notice', `${room.users.get(socket.id).name} süre tahmini hedefini ${target} sn yaptı`);
  });

  let lastTiming = 0;
  socket.on('timing:result', ({ elapsed, target } = {}) => {
    if (!code || Date.now() - lastTiming < TIMING_COOLDOWN) return;
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 10 * 60 * 1000) return;
    if (!Number.isInteger(target) || target < TIMING_TARGET_MIN || target > TIMING_TARGET_MAX) return;
    lastTiming = Date.now();
    const room = getRoom(code);
    logTiming(room, [{ name: room.users.get(socket.id).name, target, elapsed: Math.round(elapsed), at: Date.now() }]);
  });

  // Yarış: turlar herkeste aynı anda başlar (ortak geri sayımdan sonra), herkes sadece durdurur.
  // Herkes durdurunca ya da süre dolunca tur kapanır, sonuçlar açılır, sonraki tur kendiliğinden gelir.

  socket.on('race:result', ({ id, round, elapsed } = {}) => {
    if (!code) return;
    const room = getRoom(code);
    const race = room.timing.race;
    if (!race || race.done || race.id !== id || round !== race.round || race.revealUntil) return;
    const name = room.users.get(socket.id).name;
    const mine = race.scores[name];
    if (!mine || mine.length !== round || Date.now() < race.roundStart - 500) return;
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > raceRoundTime(race)) return;
    mine.push(Math.round(elapsed));
    sendTiming(room);
    checkRaceRound(room);
  });

  socket.on('race:end', () => {
    if (!code) return;
    const room = getRoom(code);
    const name = room.users.get(socket.id).name;
    if (!room.timing.race || room.timing.race.done || !room.timing.race.players.includes(name)) return;
    finishRace(room, name);
  });

  socket.on('race:close', () => {
    if (!code) return;
    const room = getRoom(code);
    if (!room.timing.race?.done) return;
    room.timing.race = null;
    sendTiming(room);
  });

  // ---------- Dinozor koşusu ----------
  // Engeller tohumdan (seed) herkesin tarayıcısında aynı üretilir. Her oyuncu kendi dinozorunu
  // kendi tarayıcısında oynatır, konumunu sunucu üzerinden diğerlerine yollar.

  // Tek mod: hız otomatik, oyuncu sadece zıplar ve eğilir. (Eski 'hold' ve 'tap' modlarının skorları
  // kayıtta ayrı durur; tıklama modu ileride "Tavus kuşu" oyunu olacak.)
  // Zıplama/eğilme anında (ev) güvenilir, arada düzeltme için volatile gelir. Diğerleri bu anlık
  // durumdan (oyun saati t, y, dikey hız vy) fiziği kendileri sürdürür; gecikme konumu kaydırmaz.
  socket.on('dino:state', ({ id, x, t, y, vy, duck, hold, ev } = {}) => {
    if (!code || ![x, t, y, vy].every(Number.isFinite)) return;
    const room = getRoom(code);
    const name = room.users.get(socket.id).name;
    const me = room.dino?.id === id && room.dino.players[name];
    if (!me || me.dead) return;
    me.dist = Math.max(me.dist, Math.min(x, dinoJefNow(room.dino))); // Jef'ten ileri gidilemez
    me.seen = Date.now();
    const pos = { name, t, y, vy, duck: Boolean(duck), hold: Boolean(hold) };
    if (ev) socket.to(code).emit('dino:pos', pos);
    else socket.to(code).volatile.emit('dino:pos', pos);
  });

  socket.on('dino:dead', ({ id, x } = {}) => {
    if (!code) return;
    const room = getRoom(code);
    if (room.dino?.id !== id) return;
    killDino(room, room.users.get(socket.id).name, x);
  });

  socket.on('bot:set', (on) => {
    if (!code) return;
    const room = getRoom(code);
    if (room.bot === Boolean(on)) return;
    room.bot = Boolean(on);
    io.to(code).emit('bot', room.bot);
    // Açık lobilere girer ya da çıkar; kelimede anlatıcıysa oyundan ayrılmış sayılır.
    for (const [game, lobby] of Object.entries(room.lobbies)) {
      if (!room.bot) leaveLobby(room, game, BOT);
      else if (!lobby.players.includes(BOT) && lobby.players.length < LOBBY_GAMES[game].max) lobby.players.push(BOT);
    }
    sendLobbies(room);
    if (!room.bot) kelimeLeft(room, BOT);
    if (!room.bot) sayiLeft(room, BOT);
    if (!room.bot) hedef.left(room, BOT);
    if (!room.bot) kutu.left(room, BOT);
    if (!room.bot) yorunge.left(room, BOT);
    if (!room.bot && room.yaprak?.withRoomBot) yaprak.left(room, BOT);
    if (!room.bot) kural.left(room, BOT);
    if (!room.bot) mantik.left(room, BOT);
    kelimeBotLater(room);
    postSystem(room, `${room.users.get(socket.id).name} botu ${room.bot ? 'ekledi; lobilere katılır' : 'çıkardı'}`);
  });

  // ---------- Oyun önerileri ----------

  let lastOneri = 0;
  socket.on('oneri:add', (data, ack) => {
    if (!code || typeof ack !== 'function' || !data || typeof data !== 'object') return;
    const by = getRoom(code).users.get(socket.id).name;
    if (Date.now() - lastOneri < ONERI_COOLDOWN) return ack({ error: 'Biraz bekleyip tekrar gönder.' });
    if (oneriler.filter((o) => o.by === by && o.status === 'bekliyor').length >= ONERI_PER_USER) {
      return ack({ error: `En fazla ${ONERI_PER_USER} bekleyen önerin olabilir.` });
    }
    const fields = {};
    for (const [key, max] of Object.entries(ONERI_FIELDS)) {
      const value = typeof data[key] === 'string' ? data[key].trim().slice(0, max) : '';
      if (value) fields[key] = value;
    }
    const missing = ONERI_REQUIRED.filter((k) => !fields[k]);
    if (missing.length) return ack({ error: 'Zorunlu alanlar boş.', missing });
    lastOneri = Date.now();
    const now = Date.now();
    oneriler.push({ id: crypto.randomUUID(), by, at: now, fields, status: 'bekliyor', note: '', updatedAt: now });
    saveOneriler();
    io.emit('oneriler', oneriView());
    ack({ ok: true });
  });

  // Kişi sadece kendi bekleyen önerisini geri çekebilir.
  socket.on('oneri:remove', (id) => {
    if (!code) return;
    const by = getRoom(code).users.get(socket.id).name;
    const o = oneriler.find((x) => x.id === id);
    if (!o || o.by !== by || o.status !== 'bekliyor') return;
    Object.assign(o, { status: 'silindi', updatedAt: Date.now() });
    saveOneriler();
    io.emit('oneriler', oneriView());
  });

  // ---------- Kelime ----------
  // Oyun kurulunca odadakiler "anlat" ya da "bil" seçer. Her tur bir anlatıcı hedef kelimeyi seçer ve görür;
  // bilenler tahmin yazar, anlatıcı her tahmini sıcak-soğuk çubuğuna yerleştirir (pos: 0 en soğuk, 1 en sıcak).
  // Herkes bir kez anlatınca oyun biter.

  const kelimeGame = (fn) => (...args) => {
    if (!code) return;
    const room = getRoom(code);
    const game = room.kelime;
    if (!game || game.phase === 'done') return;
    fn(game, room, room.users.get(socket.id).name, ...args);
  };

  socket.on('kelime:pool:add', (text) => {
    if (!code || typeof text !== 'string') return;
    const room = getRoom(code);
    const by = room.users.get(socket.id).name;
    const have = new Set(room.kelimePool.map((w) => kelimeKey(w.text)));
    let added = 0;
    for (const raw of text.slice(0, 200000).split(/[,;\t\n]/)) {
      const word = kelimeClean(raw);
      if (!word || have.has(kelimeKey(word)) || room.kelimePool.length >= KELIME_POOL_MAX) continue;
      have.add(kelimeKey(word));
      room.kelimePool.push({ text: word, by });
      added++;
    }
    if (!added) return;
    saveKelimePool(room);
    io.to(code).emit('kelime:pool', room.kelimePool);
  });

  socket.on('kelime:pool:remove', (text) => {
    if (!code || typeof text !== 'string') return;
    const room = getRoom(code);
    const i = room.kelimePool.findIndex((w) => w.text === text);
    if (i < 0) return;
    room.kelimePool.splice(i, 1);
    saveKelimePool(room);
    io.to(code).emit('kelime:pool', room.kelimePool);
  });

  // Anlatıcı kelimeyi kendisi yazar ya da havuzdan rastgele çeker; sadece kendisi görür.
  socket.on('kelime:word', kelimeGame((game, room, name, text) => {
    if (game.phase !== 'pick' || name !== game.narrator || typeof text !== 'string') return;
    const word = kelimeClean(text);
    if (!word) return;
    game.target = word;
    sendKelime(room);
  }));

  socket.on('kelime:roll', kelimeGame((game, room, name) => {
    if (game.phase !== 'pick' || name !== game.narrator) return;
    const error = kelimeRoll(room);
    if (error) socket.emit('notice', error);
  }));

  socket.on('kelime:begin', kelimeGame((game, room, name) => {
    if (game.phase !== 'pick' || name !== game.narrator || !game.target) return;
    if (game.players.length < 2) return socket.emit('notice', 'En az bir kişinin "bil" seçmesi gerekli.');
    kelimeBegin(room);
  }));

  socket.on('kelime:guess', kelimeGame((game, room, name, text) => {
    const error = kelimeGuess(room, name, text);
    if (error) socket.emit('notice', error);
  }));

  // Anlatıcı sürüklerken kelimenin yeri diğerlerine anlık gider (kaydedilmez).
  socket.on('kelime:drag', kelimeGame((game, room, name, { id, pos } = {}) => {
    if (!kelimePlacing(game, name) || !(pos === null || Number.isFinite(pos))) return;
    // pos null: sürükleme bırakıldı, kelime yerleştirilmedi
    socket.to(code).volatile.emit('kelime:drag', { gameId: game.id, id, pos: pos === null ? null : Math.min(1, Math.max(0, pos)) });
  }));

  // Gelen kelimeler de çubuktakiler de tur boyunca yerleştirilebilir.
  socket.on('kelime:place', kelimeGame((game, room, name, { id, pos } = {}) => {
    if (!kelimePlacing(game, name) || !Number.isFinite(pos)) return;
    const w = game.words.find((x) => x.id === id);
    if (!w) return;
    w.pos = Math.min(1, Math.max(0, pos));
    w.until = null;
    sendKelime(room);
    kelimeBotLater(room);
  }));

  // Yanlış yazılmış kelime çöpe atılır; yazan doğrusunu yeniden yazabilir.
  socket.on('kelime:trash', kelimeGame((game, room, name, id) => {
    if (!kelimePlacing(game, name)) return;
    const i = game.words.findIndex((x) => x.id === id);
    if (i < 0) return;
    game.words.splice(i, 1);
    sendKelime(room);
    kelimeBotLater(room);
  }));

  socket.on('kelime:stop', kelimeGame((game, room, name) => {
    if (game.phase !== 'play' || name !== game.narrator) return;
    endKelimeRound(room, `${name} turu bitirdi.`);
  }));

  // Oyunculardan biri oyunu bitirebilir; süren tur sayılmaz.
  socket.on('kelime:end', kelimeGame((game, room, name) => {
    if (!kelimePlayer(game, name)) return;
    finishKelime(room, `${name} kelime oyununu bitirdi.`);
  }));

  socket.on('kelime:close', () => {
    if (!code) return;
    const room = getRoom(code);
    if (room.kelime?.phase !== 'done') return;
    room.kelime = null;
    sendKelime(room);
  });

  bindMergeEvents(socket);
  bindModEvents(socket);

  socket.on('disconnect', () => {
    videos.abortOwner(socket.id);
    leaveRoom(socket, { grace: true });
    unbindAccount(socket);
  });
});

// ---------- Süre yarışı ----------

const raceTimers = new Map(); // oda kodu -> zamanlayıcı (yarış nesnesi odaya gönderildiği için onun içinde tutulmaz)
// ---------- Lobi ----------

const lobbyHere = (room) => {
  const here = new Set([...room.users.values()].map((u) => u.name));
  if (room.bot) here.add(BOT);
  return here;
};

// Oyun sürerken aynı oyunun lobisi kurulamaz, başlatılamaz.
function gameRunning(room, game) {
  if (game === 'race') return Boolean(room.timing.race && !room.timing.race.done);
  if (game === 'dino') return Boolean(room.dino && !room.dino.done && Date.now() - room.dino.startAt < DINO_MAX_TIME);
  if (game === 'memory') return Boolean(room.memory && !room.memory.done);
  if (game === 'sayi') return Boolean(room.sayi && !room.sayi.done);
  if (game === 'hedef') return hedef.running(room);
  if (['yaprak', 'yorunge', 'takimada', 'yedikapi'].includes(game)) return Boolean(room[game] && !room[game].done);
  if (game === 'kural') return kural.running(room);
  if (game === 'mantik') return mantik.running(room);
  if (game === 'daktilo') return daktilo.running(room);
  if (game === 'xox') return xox.running(room);
  if (game === 'dorttas') return dorttas.running(room);
  if (game === 'duvar') return duvar.running(room);
  if (game === 'kodadi') return kodadi.running(room);
  if (game === 'frekans') return frekans.running(room);
  if (kartGames.KEYS.includes(game)) return kartGames.running(room, game);
  return Boolean(room.kelime && room.kelime.phase !== 'done');
}

// Son oynanan oyunun ekibinden odada olanlar ("aynı ekiple tekrar")
function lastPlayers(room, game) {
  const names = game === 'race' ? room.timing.race?.players
    : game === 'dino' ? room.dino && Object.keys(room.dino.players)
      : game === 'memory' ? room.memory?.players
      : game === 'sayi' ? room.sayi?.players
      : game === 'hedef' ? room.hedef?.players
      : ['yaprak', 'yorunge', 'takimada', 'yedikapi'].includes(game) ? room[game]?.players
      : game === 'kural' ? room.kural?.players
      : game === 'mantik' ? room.mantik?.players
      : game === 'daktilo' ? room.daktilo?.players
      : game === 'xox' ? room.xox?.players
      : game === 'dorttas' ? room.dorttas?.players
      : game === 'duvar' ? room.duvar?.players
      : game === 'kodadi' ? room.kodadi?.players
      : game === 'frekans' ? room.frekans?.players
      : kartGames.KEYS.includes(game) ? kartGames.players(room, game)
        : room.kelime?.players.map((p) => p.name);
  const here = lobbyHere(room);
  return (names || []).filter((n) => here.has(n));
}

function sendLobbies(room) {
  io.to(room.code).emit('lobbies', room.lobbies);
}

// Kuran çıkarsa lobideki sıradaki kişi kurucu olur; içeride kimse kalmazsa lobi kapanır.
function leaveLobby(room, game, name) {
  const lobby = room.lobbies[game];
  if (!lobby?.players.includes(name)) return;
  lobby.players = lobby.players.filter((n) => n !== name);
  if (lobby.opts.narrator === name) lobby.opts.narrator = null;
  if (lobby.host === name) lobby.host = lobby.players.find((n) => n !== BOT) || null;
  if (!lobby.host) delete room.lobbies[game];
  sendLobbies(room);
}

const LOBBY_GAMES = {
  // max: lobideki en çok kişi (bot dahil). MAX_USERS + 1: odadaki herkes ve bot. Dinozor 7'de kalır: oyuncular Jef'in
  // 60 px arkasına dizilir (Jef tuvalin 420. pikselinde), 8. oyuncu ekranın dışında başlardı. Kelime 6 (bir anlatıcı
  // + 5 bilen; renkler ve tur sayısı buna göre). Sayı bulmaca ve İttirmeli XOX iki kişilik.
  race: { label: 'süre yarışı', min: 1, max: MAX_USERS + 1, opts: { rounds: 5 }, start: (room, by, players, opts) => startRace(room, by, players, opts.rounds) },
  dino: { label: 'dinozor', min: 1, max: DINO_PLAYERS, opts: {}, start: (room, by, players) => startDino(room, by, players) },
  memory: { label: 'Eşini Bul', min: 1, max: MAX_USERS + 1, opts: { numbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], colors: ['yesil', 'turuncu', 'mavi', 'kirmizi'] }, start: (room, by, players, opts) => startMemory(room, by, players, opts) },
  hedef: { label: 'Hedef sayı', min: 1, max: MAX_USERS + 1, opts: { rounds: 5 }, start: (room, by, players, opts) => hedef.start(room, by, players, opts) },
  sayi: { label: 'Sayı bulmaca', min: 1, max: 2, opts: { digits: 4 }, start: (room, by, players, opts) => startSayi(room, by, players, opts) },
  takimada: { label: 'Takımada', min: 2, max: 4, opts: {}, start: (room, by, players) => kutu.start(room, 'takimada', players) },
  yedikapi: { label: 'Yedi Kapı', min: 2, max: 4, opts: {}, start: (room, by, players) => kutu.start(room, 'yedikapi', players) },
  yaprak: { label: 'Kızıl Yaprak', min: 1, max: 2, opts: {}, start: (room, by, players) => yaprak.start(room, by, players) },
  yorunge: { label: 'Yörünge Kuşatması', min: 2, max: 2, opts: {}, start: (room, by, players) => yorunge.start(room, by, players) },
  kural: { label: 'Gizli kural', min: 1, max: MAX_USERS + 1, opts: {}, start: (room, by, players) => kural.start(room, by, players) },
  mantik: { label: 'Mantık tablosu', min: 1, max: MAX_USERS + 1, opts: { level: 'kolay' }, start: (room, by, players, opts) => mantik.start(room, by, players, opts) },
  daktilo: { label: 'daktilo düellosu', min: 1, max: MAX_USERS + 1, opts: { secs: 60 }, start: (room, by, players, opts) => daktilo.start(room, by, players, opts) },
  xox: { label: 'İttirmeli XOX', min: 1, max: 2, opts: {}, start: (room, by, players) => xox.start(room, by, players) },
  dorttas: { label: 'Dört Taş', min: 1, max: 2, opts: { level: 'orta' }, start: (room, by, players, opts) => dorttas.start(room, by, players, opts) },
  duvar: { label: 'Duvar', min: 1, max: 2, opts: { level: 'orta' }, start: (room, by, players, opts) => duvar.start(room, by, players, opts) },
  kodadi: { label: 'Kod Adı', min: 2, max: MAX_USERS + 1, opts: { lang: 'tr', secs: 0 }, start: (room, by, players, opts) => kodadi.start(room, by, players, opts) },
  frekans: { label: 'Frekans', min: 2, max: MAX_USERS + 1, opts: {}, start: (room, by, players) => frekans.start(room, by, players) },
  kelime: { label: 'kelime', min: 2, max: KELIME_PLAYERS, opts: { narrator: null }, start: (room, by, players, opts) => startKelime(room, by, players, opts.narrator) },
};

// Lobiden gelen ekiple başlar.
function startRace(room, by, players, rounds) {
  const [min, max] = RACE_TARGETS;
  const targets = Array.from({ length: rounds }, () => min + Math.floor(Math.random() * (max - min + 1)));
  room.timing.race = {
    id: Date.now(), by, targets, players, scores: Object.fromEntries(players.map((n) => [n, []])),
    round: 0, ended: 0, roundStart: 0, revealUntil: null, done: false,
  };
  postSystem(room, `${by} ${rounds} turluk süre yarışını başlattı: ${players.join(', ')}`);
  startRaceRound(room, 0);
}

const raceDiff = (race, ms, i) => (ms == null ? RACE_MISS : Math.abs(ms - race.targets[i] * 1000));
const raceTotal = (race, name) => race.scores[name].slice(0, race.ended).reduce((sum, ms, i) => sum + raceDiff(race, ms, i), 0);
// Durdurmak için verilen süre: hedefin iki katı + 5 sn
const raceRoundTime = (race) => race.targets[race.round] * 2000 + 5000;

function raceTimer(room, ms, fn) {
  clearTimeout(raceTimers.get(room.code));
  raceTimers.set(room.code, setTimeout(fn, ms));
}

function startRaceRound(room, i) {
  const race = room.timing.race;
  Object.assign(race, { round: i, roundStart: Date.now() + RACE_COUNTDOWN, revealUntil: null });
  sendTiming(room);
  raceTimer(room, RACE_COUNTDOWN + raceRoundTime(race), () => endRaceRound(room));
  // Bot hedefin ±1,5 sn yakınında durdurur.
  if (race.scores[BOT]) {
    const elapsed = Math.max(300, race.targets[i] * 1000 + rand(-1500, 1500));
    setTimeout(() => {
      if (room.timing.race !== race || race.done || race.round !== i || race.revealUntil || race.scores[BOT].length !== i) return;
      race.scores[BOT].push(Math.round(elapsed));
      sendTiming(room);
      checkRaceRound(room);
    }, RACE_COUNTDOWN + elapsed);
  }
}

// Odada olan oyuncuların hepsi durdurduysa tur kapanır.
function checkRaceRound(room) {
  const race = room.timing.race;
  if (!race || race.done || race.revealUntil) return;
  const here = new Set([...room.users.values()].map((u) => u.name));
  here.add(BOT);
  if (race.players.filter((n) => here.has(n)).every((n) => race.scores[n].length > race.round)) endRaceRound(room);
}

function endRaceRound(room) {
  const race = room.timing.race;
  if (!race || race.done || race.revealUntil) return;
  for (const n of race.players) if (race.scores[n].length === race.round) race.scores[n].push(null); // durdurmadı
  race.ended = race.round + 1;
  race.revealUntil = Date.now() + RACE_REVEAL;
  if (race.ended === race.targets.length) return finishRace(room);
  sendTiming(room);
  raceTimer(room, RACE_REVEAL, () => startRaceRound(room, race.round + 1));
}

// Kazanan, biten turlardaki toplam farkı en az olandır.
function finishRace(room, endedBy) {
  const race = room.timing.race;
  clearTimeout(raceTimers.get(room.code));
  race.done = true;
  sendTiming(room);
  // Yarışta durdurulan turlar da denemelere (ve en iyiler tablosuna) girer; bot girmez.
  const at = Date.now();
  logTiming(room, race.players.filter((n) => n !== BOT).flatMap((name) => race.scores[name].slice(0, race.ended)
    .map((ms, i) => (ms == null ? null : { name, target: race.targets[i], elapsed: ms, at: at + i, race: true })).filter(Boolean)));
  const prefix = endedBy ? `${endedBy} yarışı bitirdi. ` : 'Süre yarışı bitti! ';
  if (!race.ended) return postSystem(room, `${prefix}Biten tur olmadı.`);
  const ranked = [...race.players].sort((a, b) => raceTotal(race, a) - raceTotal(race, b));
  const best = raceTotal(race, ranked[0]);
  const winners = ranked.filter((n) => raceTotal(race, n) === best);
  const secs = (best / 1000).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  postSystem(room, `${prefix}🏆 Kazanan: ${winners.join(', ')} (toplam ${secs} sn fark)`);
}

// ---------- Süre tahmini kaydı ----------
// Bütün denemeler kayıtta durur (room_state 'timingboard'); istemciye son denemeler ve herkesin her hedefteki
// en iyisi gider. Bilgisayardaki sunucu da aynı kaydı kullanır; kaydetmeden önce kayıttakilerle birleştirilir.

function timingView(room) {
  const log = room.timing.results;
  const keep = new Set(log.slice(-TIMING_RESULTS));
  const best = new Map();
  for (const r of log) {
    const key = `${r.name}|${r.target}`;
    const old = best.get(key);
    if (!old || Math.abs(r.elapsed - r.target * 1000) < Math.abs(old.elapsed - old.target * 1000)) best.set(key, r);
  }
  for (const r of best.values()) keep.add(r);
  return { target: room.timing.target, race: room.timing.race, results: log.filter((r) => keep.has(r)) };
}

const sendTiming = (room) => io.to(room.code).emit('timing', timingView(room));
// Denemeler ortak olduğundan sonuç değişince açık her odaya kendi görünümü (hedefi, yarışı) gider.
const sendTimingAll = () => { for (const room of rooms.values()) sendTiming(room); };

function mergeTimingLog(log, from) {
  const seen = new Set();
  const all = [...log, ...(Array.isArray(from) ? from : [])].filter((r) => {
    const key = `${r.at}|${r.name}|${r.target}|${r.elapsed}`;
    return !seen.has(key) && seen.add(key);
  });
  all.sort((a, b) => a.at - b.at);
  log.splice(0, log.length, ...all.slice(-TIMING_LOG));
}

async function logTiming(room, entries) {
  if (!entries.length) return sendTiming(room);
  room.timing.results.push(...entries);
  sendTimingAll(); // önce hemen göster, kayıtla birleştirince yeniden gönder
  if (store.enabled) {
    try {
      const [row] = await store.select('room_state', `room=eq.${SHARED}&kind=eq.timingboard&select=data`);
      mergeTimingLog(room.timing.results, row?.data);
    } catch (err) {
      console.warn('süre tahmini kaydı okuma', err.message);
    }
  }
  mergeTimingLog(room.timing.results);
  store.save(SHARED, 'timingboard', () => room.timing.results);
  sendTimingAll();
}

// ---------- Oyun önerileri ----------
// Durumları (eklenecek / eklenmeyecek / eklendi) site sahibi kayıttan değiştirir. Hem bilgisayardaki hem canlı
// sunucu aynı kaydı kullandığından yazmadan önce kayıttakiyle birleştirilir: her öneride en son değişen sürüm kalır.
// Silinen öneri de "silindi" olarak kalır, yoksa birleştirmede geri gelirdi.

const oneriView = () => oneriler.filter((o) => o.status !== 'silindi');

function mergeOneriler(from) {
  if (!Array.isArray(from)) return false;
  let changed = false;
  for (const o of from) {
    const i = oneriler.findIndex((x) => x.id === o.id);
    if (i < 0) oneriler.push(o);
    else if ((o.updatedAt || 0) > (oneriler[i].updatedAt || 0)) oneriler[i] = o;
    else continue;
    changed = true;
  }
  oneriler.sort((a, b) => a.at - b.at);
  return changed;
}

async function readOneriler() {
  if (!store.enabled) return false;
  try {
    const [row] = await store.select('room_state', `room=eq.${SHARED}&kind=eq.oneriler&select=data`);
    return mergeOneriler(row?.data);
  } catch (err) {
    console.warn('öneri okuma', err.message);
    return false;
  }
}

async function saveOneriler() {
  await readOneriler();
  store.save(SHARED, 'oneriler', () => oneriler);
}

setInterval(async () => {
  if (await readOneriler()) io.emit('oneriler', oneriView());
}, ONERI_REFRESH);

// ---------- Kelime ----------

const kelimeClean = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, KELIME_MAX_LENGTH);
// Karşılaştırma büyük/küçük harfe ve Türkçe i/ı'ya duyarsız değil: "Işık" = "ışık", ama "isik" değil.
const kelimeKey = (text) => kelimeClean(text).toLocaleLowerCase('tr');
const saveKelimePool = (room) => store.save(room.code, 'kelimeler', () => room.kelimePool);
const kelimePlayer = (game, name) => game.players.some((p) => p.name === name);
// Anlatıcı geri sayım bitince kelimeleri yerleştirebilir.
const kelimePlacing = (game, name) => game.phase === 'play' && name === game.narrator && Date.now() >= game.startAt;
const kelimeUnplaced = (game) => game.words.filter((w) => w.pos == null).length;

// Her oyuncunun kendi rengi olur; kelimeler yazanın renginde görünür.
function kelimeJoin(game, name) {
  if (kelimePlayer(game, name)) return true;
  if (game.players.length >= KELIME_PLAYERS) return false;
  const used = new Set(game.players.map((p) => p.color));
  game.players.push({ name, color: KELIME_COLORS.find((c) => !used.has(c)) });
  return true;
}

// Lobiden gelen ekiple başlar; anlatıcı koltuğunu alan yoksa lobiyi kuran ilk turu anlatır.
function startKelime(room, by, names, narrator) {
  const game = {
    id: Date.now(), phase: 'pick', round: 1, players: [], narrator: null, narrated: [],
    target: null, rolls: 0, seen: [], startAt: null, endAt: null,
    words: [], nextId: 1, lastGuess: {}, found: null, rounds: [], totals: [],
  };
  for (const n of names) kelimeJoin(game, n);
  game.narrator = names.includes(narrator) ? narrator : by;
  room.kelime = game;
  sendKelime(room);
  kelimeBotLater(room);
  postSystem(room, `${by} kelime oyununu başlattı: ${names.join(', ')}. İlk anlatıcı ${game.narrator}.`);
}

// Hedef kelime (ve anlatıcının çektiği rastgele kelimeler) tur bitene kadar sadece anlatıcıya gönderilir.
function kelimeView(game, name) {
  if (!game) return null;
  if (name === game.narrator) return game;
  return { ...game, target: null, seen: [] };
}

function sendKelime(room) {
  for (const [id, user] of room.users) io.to(id).emit('kelime', kelimeView(room.kelime, user.name));
}

const kelimeTimers = new Map(); // `${oda}:${tür}` -> zamanlayıcı

function kelimeTimer(room, kind, ms, fn) {
  const key = `${room.code}:${kind}`;
  clearTimeout(kelimeTimers.get(key));
  kelimeTimers.set(key, setTimeout(() => {
    kelimeTimers.delete(key);
    if (rooms.get(room.code) === room) fn();
  }, ms));
}

function clearKelimeTimers(code) {
  for (const kind of ['game', 'start', 'turn', 'bot']) {
    clearTimeout(kelimeTimers.get(`${code}:${kind}`));
    kelimeTimers.delete(`${code}:${kind}`);
  }
}

// Havuzdan daha önce çekilmemiş (mümkünse son oyunlarda da çıkmamış) bir kelime. Hata varsa açıklamasını döner.
function kelimeRoll(room) {
  const game = room.kelime;
  if (!room.kelimePool.length) return 'Havuz boş; kelimeyi kendin yaz ya da havuza kelime ekle.';
  if (game.rolls >= KELIME_ROLLS) return 'Rastgele hakkın bitti; çıkanlardan birini seç ya da kendin yaz.';
  const options = room.kelimePool.filter((w) => !game.seen.includes(kelimeKey(w.text)));
  if (!options.length) return 'Havuzda başka kelime kalmadı.';
  const fresh = options.filter((w) => !room.kelimeRecent.includes(kelimeKey(w.text)));
  const word = pick(fresh.length ? fresh : options).text;
  game.target = word;
  game.seen.push(kelimeKey(word));
  game.rolls++;
  sendKelime(room);
  return null;
}

// Hedef kelime 3 sn anlatıcıda kalır, sonra herkeste 3-2-1; ardından tur 7 dk sürer.
function kelimeBegin(room) {
  const game = room.kelime;
  const now = Date.now();
  const keep = Math.min(KELIME_RECENT, room.kelimePool.length - 1);
  room.kelimeRecent = keep > 0 ? [...room.kelimeRecent, kelimeKey(game.target)].slice(-keep) : [];
  game.startAt = now + KELIME_REVEAL + KELIME_COUNTDOWN;
  game.endAt = game.startAt + KELIME_TIME;
  Object.assign(game, { phase: 'play', words: [], nextId: 1, lastGuess: {}, found: null });
  game.narrated.push(game.narrator);
  kelimeTimer(room, 'start', game.startAt - now, () => {
    sendKelime(room);
    kelimeBotLater(room);
  });
  kelimeTimer(room, 'game', game.endAt - now, () => endKelimeRound(room, 'Süre doldu.'));
  sendKelime(room);
  postSystem(room, `Kelime ${game.round}. tur başlıyor; anlatıcı ${game.narrator}.`);
}

// Tahmin: hedefse tur biter, değilse anlatıcının yerleştireceği kelimelere eklenir. Hata varsa açıklamasını döner.
function kelimeGuess(room, name, text) {
  const game = room.kelime;
  if (!game || game.phase !== 'play' || name === game.narrator || !kelimePlayer(game, name) || typeof text !== 'string') return null;
  if (Date.now() < game.startAt) return null;
  const word = kelimeClean(text);
  if (!word) return null;
  if (kelimeUnplaced(game) >= KELIME_QUEUE) return 'Anlatıcı bekleyen kelimeleri yerleştirene kadar bekle.';
  const wait = (game.lastGuess[name] || 0) + KELIME_COOLDOWN - Date.now();
  if (wait > 0) return `${Math.ceil(wait / 1000)} sn sonra yeni tahmin yazabilirsin.`;
  if (kelimeKey(word) === kelimeKey(game.target)) {
    game.found = name;
    endKelimeRound(room, `🎉 ${name} kelimeyi buldu!`);
    return null;
  }
  if (game.words.some((w) => kelimeKey(w.text) === kelimeKey(word))) return 'Bu kelime zaten yazıldı.';
  if (game.words.length >= KELIME_WORDS_MAX) return null;
  game.lastGuess[name] = Date.now();
  game.words.push({ id: game.nextId++, text: word, by: name, pos: null, until: Date.now() + KELIME_TURN });
  kelimeDue(room);
  sendKelime(room);
  kelimeBotLater(room);
  return null;
}

// Süresinde yerleştirilmeyen kelime çubuğun en altına (en soğuk yere) konur; anlatıcı sonra taşıyabilir.
function kelimeDue(room) {
  const game = room.kelime;
  if (!game || game.phase !== 'play') return;
  const now = Date.now();
  let next = Infinity;
  for (const w of game.words) {
    if (w.pos != null) continue;
    if (w.until <= now) Object.assign(w, { pos: 0, until: null });
    else next = Math.min(next, w.until);
  }
  if (next < Infinity) {
    kelimeTimer(room, 'turn', next - now, () => {
      kelimeDue(room);
      sendKelime(room);
      kelimeBotLater(room);
    });
  }
}

// Bot birkaç saniye "düşünüp" rastgele oynar: anlatıcıysa kelime seçip başlatır ve gelen kelimeleri rastgele
// yerlere koyar, bilense rastgele kelime yazar (arada bir de hedefi tutturur ki turun bitişi de görülsün).
function kelimeBotLater(room) {
  const game = room.kelime;
  if (!room.bot || !game || game.phase === 'done' || kelimeTimers.has(`${room.code}:bot`)) return;
  const still = (phase) => room.kelime === game && game.phase === phase && room.bot;
  const narrating = game.narrator === BOT;
  if (game.phase === 'pick') {
    if (!narrating || game.players.length < 2) return;
    return kelimeTimer(room, 'bot', rand(1500, 3000), () => {
      if (!still('pick') || game.narrator !== BOT) return;
      if (!game.target && kelimeRoll(room)) game.target = pick(BOT_WORDS); // havuz boşsa kendi listesinden
      kelimeBegin(room);
    });
  }
  if (Date.now() < game.startAt) return; // tur başlayınca yeniden çağrılır
  if (narrating) {
    if (!kelimeUnplaced(game)) return;
    return kelimeTimer(room, 'bot', rand(1500, 4000), () => {
      const w = still('play') && game.words.find((x) => x.pos == null);
      if (!w) return;
      Object.assign(w, { pos: Math.random(), until: null });
      sendKelime(room);
      kelimeBotLater(room);
    });
  }
  if (!kelimePlayer(game, BOT) || kelimeUnplaced(game) >= KELIME_QUEUE) return;
  const wait = Math.max(0, (game.lastGuess[BOT] || 0) + KELIME_COOLDOWN - Date.now());
  kelimeTimer(room, 'bot', wait + rand(1500, 6000), () => {
    if (!still('play')) return;
    const used = new Set(game.words.map((w) => kelimeKey(w.text)));
    const lucky = Date.now() - game.startAt > 30000 && Math.random() < 0.08;
    const options = [...BOT_WORDS, ...room.kelimePool.map((w) => w.text)].filter((t) => !used.has(kelimeKey(t)) && kelimeKey(t) !== kelimeKey(game.target));
    kelimeGuess(room, BOT, lucky || !options.length ? game.target : pick(options));
    kelimeBotLater(room);
  });
}

// Çubukta hedefe en yakın 15 kelime 15'ten 1'e puan getirir; hedefi bulan kelime en üstte, 1. sayılır.
// Anlatıcı kelime bulunursa +10, bulunamazsa -10 alır.
function kelimeScores(game) {
  const placed = game.words.filter((w) => w.pos != null).sort((a, b) => b.pos - a.pos || a.id - b.id);
  const ranked = game.found ? [{ text: game.target, by: game.found }, ...placed] : placed;
  const scores = new Map();
  const add = (name) => scores.get(name) || scores.set(name, { name, points: 0, words: [] }).get(name);
  for (const p of game.players) add(p.name);
  const narrator = add(game.narrator);
  narrator.narrator = true;
  narrator.points += game.found ? KELIME_NARRATOR : -KELIME_NARRATOR;
  ranked.slice(0, KELIME_TOP).forEach((w, i) => {
    const s = add(w.by);
    s.points += KELIME_TOP - i;
    s.words.push(w.text);
  });
  return [...scores.values()].sort((a, b) => b.points - a.points);
}

function kelimeTotals(game) {
  const totals = new Map(game.players.map((p) => [p.name, { name: p.name, points: 0 }]));
  for (const r of game.rounds) {
    for (const s of r.scores) (totals.get(s.name) || totals.set(s.name, { name: s.name, points: 0 }).get(s.name)).points += s.points;
  }
  return [...totals.values()].sort((a, b) => b.points - a.points);
}

// Sıradaki anlatıcı: henüz anlatmamış, odada olan ilk oyuncu (katılma sırasıyla).
function kelimeNext(room) {
  const game = room.kelime;
  const here = new Set([...room.users.values()].map((u) => u.name));
  if (room.bot) here.add(BOT);
  return game.players.find((p) => !game.narrated.includes(p.name) && here.has(p.name))?.name || null;
}

// Tur biter; çubuk ve sonuçlar sıradaki tur başlayana kadar görünür. Herkes anlattıysa oyun biter.
function endKelimeRound(room, reason) {
  const game = room.kelime;
  if (!game || game.phase !== 'play') return;
  clearKelimeTimers(room.code);
  for (const w of game.words) if (w.pos == null) Object.assign(w, { pos: 0, until: null });
  game.rounds.push({ no: game.round, narrator: game.narrator, target: game.target, found: game.found, scores: kelimeScores(game) });
  game.totals = kelimeTotals(game);
  postSystem(room, `${reason} Kelime: ${game.target}`);
  kelimeNextRound(room);
}

function kelimeNextRound(room) {
  const game = room.kelime;
  const narrator = kelimeNext(room);
  if (!narrator) return finishKelime(room, 'Herkes anlattı, kelime oyunu bitti.');
  Object.assign(game, { phase: 'pick', round: game.rounds.length + 1, narrator, target: null, rolls: 0, seen: [], startAt: null, endAt: null });
  sendKelime(room);
  kelimeBotLater(room);
}

// Ayrılan oyuncu geri gelip devam edebilir. Anlatıcı ayrılırsa turu biter (kelime seçiyorsa sırası atlanır).
function kelimeLeft(room, name) {
  const game = room.kelime;
  if (!game || game.phase === 'done') return;
  if (game.narrator !== name) return;
  if (game.phase === 'play') return endKelimeRound(room, `Anlatıcı ${name} ayrıldı, tur bitti.`);
  game.narrated.push(name);
  kelimeNextRound(room);
}

// Süren tur sayılmaz; hiç tur bitmediyse oyun kapanır.
function finishKelime(room, reason) {
  const game = room.kelime;
  if (!game || game.phase === 'done') return;
  clearKelimeTimers(room.code);
  if (!game.rounds.length) {
    room.kelime = null;
    sendKelime(room);
    return postSystem(room, reason);
  }
  Object.assign(game, { phase: 'done', narrator: null, target: null, startAt: null, endAt: null, endedAt: Date.now() });
  sendKelime(room);
  const best = game.totals[0];
  postSystem(room, reason + (best?.points > 0 ? ` 🏆 ${best.name} (${best.points} puan)` : ''));
}

// ---------- Radyo ----------
// Dünya radyoları Radio Browser'dan gelir (radio-browser.info: açık, ücretsiz, anahtar istemez). Sadece haritada
// yeri belli, HTTPS yayın yapan (site HTTPS, düz HTTP çalınamaz) ve tarayıcıda doğrudan çalan istasyonlar alınır;
// HLS (.m3u8) yayınları Chrome ek kütüphane olmadan çalamadığı için dışarıda kalır. Liste günde bir yenilenir.

const RADIO_API = ['https://all.api.radio-browser.info', 'https://de1.api.radio-browser.info'];
const RADIO_HEADERS = { 'User-Agent': 'sesli-oda/1.0' }; // Radio Browser uygulama adı istiyor
const RADIO_REFRESH = 24 * 60 * 60 * 1000;
const RADIO_CODECS = new Set(['MP3', 'AAC', 'AAC+', 'OGG']);
const radioStations = new Map(); // id -> { id, name, cc, lat, lon, tags, url, codec, bitrate }
let radioPayload = null; // istemciye giden liste: { json, gzip, etag }
let radioLoading = null;
const regionNames = new Intl.DisplayNames(['tr'], { type: 'region' });
const countryName = (cc) => {
  try {
    return regionNames.of(cc);
  } catch {
    return cc;
  }
};

// Şehir adları: Radio Browser'da şehir çoğu zaman boş, istasyonun yerine en yakın şehir GeoNames'ten bulunur
// (nüfusu 15 binden büyük ~34 bin şehir, CC-BY). Alınamazsa istasyonun kendi bölge bilgisi kullanılır.
const CITIES_URL = 'https://download.geonames.org/export/dump/cities15000.zip';
const CITY_RADIUS = 40; // km; bundan uzaktaki şehir sayılmaz

// Tek dosyalı zip'i açar: merkez dizinden dosyanın yerini ve boyunu okur, veriyi zlib ile çözer.
function unzipSingle(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const dir = buf.readUInt32LE(end + 16);
  const method = buf.readUInt16LE(dir + 10);
  const size = buf.readUInt32LE(dir + 20);
  const local = buf.readUInt32LE(dir + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  return method === 8 ? zlib.inflateRawSync(data) : data;
}

// 1°×1° hücrelere bölünmüş şehir listesi: 'enlem:boylam' -> [{ name, lat, lon, pop }]
async function fetchCities() {
  const res = await fetch(CITIES_URL, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`şehirler ${res.status}`);
  const grid = new Map();
  for (const line of unzipSingle(Buffer.from(await res.arrayBuffer())).toString('utf8').split('\n')) {
    const f = line.split('\t');
    if (f.length < 15) continue;
    const city = { name: f[1], lat: Number(f[4]), lon: Number(f[5]), pop: Number(f[14]) || 0 };
    const key = `${Math.floor(city.lat)}:${Math.floor(city.lon)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(city);
  }
  return grid;
}

// Yakındaki (25 km) en kalabalık şehir, yoksa 40 km içindeki en yakın şehir: banliyö değil büyük şehrin adı çıksın.
function nearestCity(grid, lat, lon) {
  const km = (c) => Math.hypot((c.lat - lat) * 111, (c.lon - lon) * 111 * Math.cos((lat * Math.PI) / 180));
  const near = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      for (const c of grid.get(`${Math.floor(lat) + dy}:${Math.floor(lon) + dx}`) || []) {
        const d = km(c);
        if (d <= CITY_RADIUS) near.push({ c, d });
      }
    }
  }
  const close = near.filter((x) => x.d <= 25).sort((a, b) => b.c.pop - a.c.pop)[0];
  return (close || near.sort((a, b) => a.d - b.d)[0])?.c.name || '';
}

async function fetchRadio() {
  let lastError;
  for (const base of RADIO_API) {
    try {
      const res = await fetch(`${base}/json/stations/search?has_geo_info=true&hidebroken=true&is_https=true&limit=100000`, { headers: RADIO_HEADERS, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

// Liste bir kez çekilir; aynı anda gelen istekler aynı yüklemeyi bekler. Başarısız olursa sonraki istek yeniden dener.
function loadRadio() {
  radioLoading ||= Promise.all([fetchRadio(), fetchCities().catch((err) => console.warn('Şehir listesi alınamadı:', err.message))]).then(([rows, cities]) => {
    radioStations.clear();
    for (const s of rows) {
      if (s.hls === 1 || !RADIO_CODECS.has(s.codec) || !s.url_resolved.startsWith('https://')) continue;
      if (!Number.isFinite(s.geo_lat) || !Number.isFinite(s.geo_long)) continue;
      radioStations.set(s.stationuuid, {
        id: s.stationuuid, name: s.name.trim().slice(0, 80) || 'İsimsiz', cc: s.countrycode || '',
        state: ((cities && nearestCity(cities, s.geo_lat, s.geo_long)) || s.state || '').trim().slice(0, 40), // şehir (yoksa bölge)
        lat: Math.round(s.geo_lat * 1e4) / 1e4, lon: Math.round(s.geo_long * 1e4) / 1e4,
        tags: s.tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 3).join(', ').slice(0, 60),
        url: s.url_resolved, codec: s.codec, bitrate: s.bitrate,
      });
    }
    // Haritaya sadece gereken alanlar gider: [id, ad, ülke kodu, enlem, boylam, etiketler, şehir]; yayın adresi seçilince gelir.
    const json = JSON.stringify([...radioStations.values()].map((s) => [s.id, s.name, s.cc, s.lat, s.lon, s.tags, s.state]));
    radioPayload = { json, gzip: zlib.gzipSync(json), etag: `"r${Date.now()}"` };
    console.log(`Radyo: ${radioStations.size} istasyon yüklendi.`);
    setTimeout(() => {
      radioLoading = null;
      loadRadio().catch(() => {});
    }, RADIO_REFRESH);
  }).catch((err) => {
    radioLoading = null;
    console.warn('Radyo listesi alınamadı:', err.message);
    throw err;
  });
  return radioLoading;
}

const radioView = (room) => room.radio;

function setRadio(room, station, by) {
  room.radio = { ...station, country: countryName(station.cc), by, at: Date.now() };
  io.to(room.code).emit('radio', radioView(room));
  postSystem(room, `📻 ${by} radyoyu açtı: ${station.name}` + (station.cc ? ` (${countryName(station.cc)})` : ''));
  // Radio Browser'ın istediği gibi tıklama sayılır (popüler istasyonlar sıralamada yukarı çıkar).
  fetch(`${RADIO_API[0]}/json/url/${station.id}`, { headers: RADIO_HEADERS, signal: AbortSignal.timeout(10000) }).catch(() => {});
}

// ---------- Eşini bul ----------
// Taşlar sayı (0-9) ve renkten oluşur, her taştan iki tane vardır. Sırası gelen iki taş açar: eşse (sayı ve renk
// aynı) çifti alır ve yeniden oynar; değilse taşlar kısa süre herkese açık kalıp kapanır, sıra geçer.
// Taş kalmayınca en çok çift toplayan kazanır. Kapalı taşların yüzü sunucuda kalır, istemciye gitmez.

// Tahtayı lobide kurucu kurar: seçilen her sayı-renk ikilisinden iki taş olur.
const MEMORY_COLORS = ['yesil', 'turuncu', 'mavi', 'kirmizi', 'mor', 'pembe', 'sari', 'turkuaz', 'kahve', 'siyah'];
const MEMORY_MAX_NUMBER = 30;
const MEMORY_PAIRS = [2, 60]; // en az / en çok çift (60 çift = 120 taş)
const MEMORY_TURN = 15000;  // ms; sırası gelenin hamle süresi (dolarsa sıra geçer)
const MEMORY_REVEAL = 1500; // ms; eş olmayan iki taşın açık kaldığı süre
const memoryTimers = new Map(); // `${oda}:${tür}` -> zamanlayıcı

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function memoryTimer(room, kind, ms, fn) {
  const key = `${room.code}:${kind}`;
  clearTimeout(memoryTimers.get(key));
  memoryTimers.set(key, setTimeout(() => {
    memoryTimers.delete(key);
    if (rooms.get(room.code) === room) fn();
  }, ms));
}

function clearMemoryTimers(code) {
  for (const kind of ['turn', 'bot']) {
    clearTimeout(memoryTimers.get(`${code}:${kind}`));
    memoryTimers.delete(`${code}:${kind}`);
  }
}

const memoryCurrent = (game) => game.players[game.turn];

// Lobide seçilen sayılar ve renkler: geçerliyse sıralı ve tekrarsız hali, değilse null.
function memoryBoard(numbers, colors) {
  if (!Array.isArray(numbers) || !Array.isArray(colors)) return null;
  const ns = [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= 0 && n <= MEMORY_MAX_NUMBER).sort((a, b) => a - b);
  const cs = MEMORY_COLORS.filter((c) => colors.includes(c));
  const pairs = ns.length * cs.length;
  if (ns.length !== numbers.length || cs.length !== colors.length || pairs < MEMORY_PAIRS[0] || pairs > MEMORY_PAIRS[1]) return null;
  return { numbers: ns, colors: cs };
}

function memoryView(game) {
  if (!game) return null;
  return { ...game, tiles: game.tiles.map((t) => (t.owner || game.open.includes(t.id) || game.done ? t : { id: t.id })) };
}

function sendMemory(room) {
  io.to(room.code).emit('memory', memoryView(room.memory));
}

// Lobiden gelen ekiple başlar; sırayı lobideki sıra belirler.
function startMemory(room, by, players, { numbers, colors }) {
  const pairs = numbers.flatMap((n) => colors.map((c) => ({ n, c })));
  const tiles = shuffle([...pairs, ...pairs]).map(({ n, c }, id) => ({ id, n, c, owner: null }));
  room.memory = {
    id: Date.now(), players, turn: -1, tiles, open: [], revealUntil: null, turnUntil: null,
    scores: Object.fromEntries(players.map((n) => [n, 0])), moves: Object.fromEntries(players.map((n) => [n, 0])),
    startedAt: Date.now(), endedAt: null, done: false,
  };
  room.memorySeen = new Map(); // botun aklında kalan taşlar: id -> 'sayı-renk'
  postSystem(room, players.length > 1 ? `${by} Eşini Bul'u başlattı: ${players.join(', ')}` : `${by} tek başına Eşini Bul oynuyor`);
  memoryNextTurn(room);
}

// Sıra, odada olan sıradaki oyuncuya geçer; kimse kalmadıysa oyun biter.
function memoryNextTurn(room) {
  const game = room.memory;
  const here = lobbyHere(room);
  for (let step = 1; step <= game.players.length; step++) {
    const i = (game.turn + step) % game.players.length;
    if (!here.has(game.players[i])) continue;
    game.turn = i;
    return memoryStartTurn(room);
  }
  finishMemory(room, 'Oyunda kimse kalmadı.');
}

function memoryStartTurn(room) {
  const game = room.memory;
  Object.assign(game, { open: [], revealUntil: null, turnUntil: Date.now() + MEMORY_TURN });
  memoryTimer(room, 'turn', MEMORY_TURN, () => memoryNextTurn(room));
  sendMemory(room);
  memoryBotLater(room);
}

function memoryFlip(room, name, id) {
  const game = room.memory;
  if (!game || game.done || game.revealUntil || memoryCurrent(game) !== name) return;
  const tile = game.tiles[id];
  if (!tile || tile.owner || game.open.includes(id) || game.open.length >= 2) return;
  game.open.push(id);
  if (room.bot && Math.random() < 0.6) room.memorySeen.set(id, `${tile.n}-${tile.c}`);
  if (game.open.length === 1) {
    sendMemory(room);
    return memoryBotLater(room);
  }
  game.moves[name]++;
  const [a, b] = game.open.map((i) => game.tiles[i]);
  if (a.n !== b.n || a.c !== b.c) {
    game.revealUntil = Date.now() + MEMORY_REVEAL;
    memoryTimer(room, 'turn', MEMORY_REVEAL, () => memoryNextTurn(room));
    return sendMemory(room);
  }
  a.owner = b.owner = name;
  game.scores[name]++;
  if (game.tiles.every((t) => t.owner)) return finishMemory(room);
  memoryStartTurn(room); // eşini bulan yeniden oynar
}

// Bot hep aynı şekilde oynar: aklında kalan bir çift varsa onu, açtığı taşın eşini biliyorsa onu, yoksa rastgele açar.
function memoryBotLater(room) {
  const game = room.memory;
  if (!game || game.done || game.revealUntil || memoryCurrent(game) !== BOT || !room.bot) return;
  memoryTimer(room, 'bot', rand(700, 1400), () => {
    if (room.memory !== game || game.done || memoryCurrent(game) !== BOT) return;
    const closed = game.tiles.filter((t) => !t.owner && !game.open.includes(t.id)).map((t) => t.id);
    const known = (id) => room.memorySeen.get(id);
    let choice;
    if (game.open.length) {
      const want = `${game.tiles[game.open[0]].n}-${game.tiles[game.open[0]].c}`;
      choice = closed.find((id) => known(id) === want);
    } else {
      const byKey = new Map();
      for (const id of closed) {
        if (!known(id)) continue;
        if (byKey.has(known(id))) choice = byKey.get(known(id));
        byKey.set(known(id), id);
      }
    }
    if (choice == null) {
      const unknown = closed.filter((id) => !known(id));
      choice = pick(unknown.length ? unknown : closed);
    }
    memoryFlip(room, BOT, choice);
  });
}

// Ayrılan oyuncunun sırasıysa sıra geçer.
function memoryLeft(room, name) {
  const game = room.memory;
  if (!game || game.done || memoryCurrent(game) !== name || game.revealUntil) return;
  memoryNextTurn(room);
}

function finishMemory(room, reason) {
  const game = room.memory;
  if (!game || game.done) return;
  clearMemoryTimers(room.code);
  Object.assign(game, { done: true, open: [], revealUntil: null, turnUntil: null, endedAt: Date.now() });
  sendMemory(room);
  const left = game.tiles.filter((t) => !t.owner).length / 2;
  logMemory(room, game, !left);
  const secs = Math.round((game.endedAt - game.startedAt) / 1000);
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const prefix = reason ? `${reason} ` : '';
  if (game.players.length === 1) {
    const [name] = game.players;
    return postSystem(room, left ? `${prefix}Eşini Bul bitti: ${name} ${game.scores[name]} çift buldu.` : `${name} Eşini Bul'u ${game.moves[name]} hamlede, ${time} sürede bitirdi 🎉`);
  }
  const ranked = [...game.players].sort((a, b) => game.scores[b] - game.scores[a]);
  const best = game.scores[ranked[0]];
  const winners = ranked.filter((n) => game.scores[n] === best);
  postSystem(room, `${prefix}Eşini Bul bitti! ` + (best ? `🏆 ${winners.join(', ')} (${best} çift)` : 'Kimse çift bulamadı.'));
}

// ---------- Sayı bulmaca ----------
// İki kişi birbirinin gizli sayısını bulmaya çalışır (tek başına oynanırsa sayıyı bilgisayar tutar). Sayı 1-10
// basamaklı, rakamları farklı, 0 ile başlamaz. Tahminin yerini bilen rakamları +, sayıda olup yeri yanlış olanları -
// diye sayılır; sayıda olmayan rakamlardan bahsedilmez. Sırayla tahmin edilir; önce başlayan bulursa ötekinin
// bir son hakkı olur (o da bulursa berabere). Gizli sayılar sadece sahibine gider, oyun bitince herkese açılır.

const SAYI_DIGITS = [1, 10];
const SAYI_CPU = 'Bilgisayar';
const sayiTimers = new Map(); // oda kodu -> bot zamanlayıcısı

const sayiValid = (s, n) => typeof s === 'string' && s.length === n && /^[1-9]\d*$/.test(s) && new Set(s).size === n;

function sayiScore(secret, guess) {
  let plus = 0;
  let minus = 0;
  for (let i = 0; i < guess.length; i++) {
    if (secret[i] === guess[i]) plus++;
    else if (secret.includes(guess[i])) minus++;
  }
  return { plus, minus };
}

function sayiRandom(n) {
  const first = String(Math.floor(rand(1, 10)));
  return first + shuffle([...'0123456789'].filter((d) => d !== first)).slice(0, n - 1).join('');
}

// Botun tahmini: hatırladığı bilgilerle çelişmeyen bir sayı. Az basamakta hepsini tarar, çok basamakta
// rastgele başlayıp rakam değiştirerek çelişkiyi en aza indirir (bulamazsa en yakınını söyler).
// Bot her bilgiyi hatırlamaz (insana karşı fazla güçlü olmasın): her eski tahmini %35 ihtimalle unutur.
function sayiBotGuess(n, all) {
  const tried = new Set(all.map((h) => h.guess));
  const history = all.filter(() => Math.random() > 0.35);
  const cost = (c) => history.reduce((sum, h) => {
    const s = sayiScore(c, h.guess);
    return sum + Math.abs(s.plus - h.plus) + Math.abs(s.minus - h.minus);
  }, 0);
  if (n <= 5) {
    const all = [];
    const walk = (prefix) => {
      if (prefix.length === n) return all.push(prefix);
      for (const d of '0123456789') if (!prefix.includes(d) && !(d === '0' && !prefix)) walk(prefix + d);
    };
    walk('');
    const ok = all.filter((c) => !tried.has(c) && !cost(c));
    return ok.length ? pick(ok) : pick(all.filter((c) => !tried.has(c)));
  }
  let best = null;
  let bestCost = Infinity;
  for (let restart = 0; restart < 8 && bestCost; restart++) {
    let cur = sayiRandom(n).split('');
    let curCost = cost(cur.join(''));
    for (let step = 0; step < 1500 && curCost; step++) {
      const next = [...cur];
      const i = Math.floor(Math.random() * n);
      if (Math.random() < 0.5) {
        const j = Math.floor(Math.random() * n);
        [next[i], next[j]] = [next[j], next[i]];
      } else {
        const free = [...'0123456789'].filter((d) => !next.includes(d));
        if (!free.length) continue;
        next[i] = pick(free);
      }
      if (next[0] === '0') continue;
      const c = cost(next.join(''));
      if (c <= curCost) [cur, curCost] = [next, c];
    }
    const s = cur.join('');
    if (curCost < bestCost && !tried.has(s)) [best, bestCost] = [s, curCost];
  }
  return best || sayiRandom(n);
}

// Herkese oyun gider; gizli sayılardan sadece kendininki (bitince hepsi).
function sayiView(game, name) {
  if (!game) return null;
  const { secrets, ...rest } = game;
  return {
    ...rest,
    ready: Object.fromEntries(game.players.map((p) => [p, Boolean(secrets[p])])),
    now: Date.now(), // istemci sayaç için saat farkını buradan hesaplar
    secrets: game.done ? secrets : (secrets[name] ? { [name]: secrets[name] } : {}),
  };
}

function sendSayi(room) {
  for (const [id, user] of room.users) io.to(id).emit('sayi', sayiView(room.sayi, user.name));
}

// Bir oyuncunun bulmaya çalıştığı sayının sahibi
const sayiTarget = (game, name) => (game.players.length === 1 ? SAYI_CPU : game.players.find((p) => p !== name));

function startSayi(room, by, players, { digits }) {
  clearTimeout(sayiTimers.get(room.code));
  const secrets = {};
  if (players.length === 1) secrets[SAYI_CPU] = sayiRandom(digits);
  if (players.includes(BOT)) secrets[BOT] = sayiRandom(digits);
  room.sayi = {
    id: Date.now(), digits, players, secrets, phase: 'secret', finished: {},
    guesses: Object.fromEntries(players.map((p) => [p, []])), winners: [], startedAt: Date.now(), endedAt: null, done: false, reason: null,
  };
  postSystem(room, players.length > 1 ? `${by} Sayı bulmaca başlattı (${digits} basamak): ${players.join(' – ')}` : `${by} tek başına Sayı bulmaca oynuyor (${digits} basamak)`);
  sayiMaybePlay(room);
}

// Herkes sayısını tutunca tahminler başlar.
function sayiMaybePlay(room) {
  const game = room.sayi;
  if (game.phase === 'secret' && game.players.every((p) => game.secrets[p] || game.players.length === 1)) {
    game.phase = 'play';
    game.startedAt = Date.now();
  }
  sendSayi(room);
  sayiBotLater(room);
}

function sayiSecret(room, name, secret) {
  const game = room.sayi;
  if (!game || game.done || game.phase !== 'secret' || !game.players.includes(name) || game.players.length === 1) return;
  if (!sayiValid(secret, game.digits)) return;
  game.secrets[name] = secret;
  sayiMaybePlay(room);
}

// Puan: hem tahmin sayısı hem süre sayılır. Başlangıç 500 + 250 × basamak; her tahmin 50, her 20 sn 50 puan götürür
// (1 tahmin = 20 sn). Bulamayan 0 alır.
const sayiBase = (digits) => 500 + 250 * digits;
const sayiPoints = (digits, guesses, ms) => Math.max(0, Math.round(sayiBase(digits) - 50 * guesses - 2.5 * (ms / 1000)));

// Sıra yok: herkes kendi hızında tahmin eder. Bulan bitirir (puanı o an hesaplanır); herkes bulunca oyun biter.
function sayiGuess(room, name, guess) {
  const game = room.sayi;
  if (!game || game.done || game.phase !== 'play' || !game.players.includes(name) || game.finished[name] || !sayiValid(guess, game.digits)) return;
  const mine = game.guesses[name];
  if (mine.some((g) => g.guess === guess)) return;
  const score = sayiScore(game.secrets[sayiTarget(game, name)], guess);
  const at = Date.now();
  mine.push({ guess, ...score, at });
  if (score.plus === game.digits) {
    const ms = at - game.startedAt;
    game.finished[name] = { guesses: mine.length, ms, points: sayiPoints(game.digits, mine.length, ms) };
    if (game.players.length > 1 && !sayiSettled(game)) postSystem(room, `${name} sayıyı ${mine.length} tahminde buldu: ${game.finished[name].points} puan.`);
  }
  if (sayiSettled(game)) return finishSayiByPoints(room);
  sendSayi(room);
  sayiBotLater(room);
}

// Oyun herkes bulunca biter.
const sayiSettled = (game) => game.players.every((p) => game.finished[p]);

// Kazanan en yüksek puanlı; bulamayan 0 sayılır (kimse bulmadıysa kazanan yok).
function finishSayiByPoints(room, reason) {
  const game = room.sayi;
  const pts = (p) => game.finished[p]?.points ?? -1;
  const best = Math.max(...game.players.map(pts));
  finishSayi(room, best < 0 ? [] : game.players.filter((p) => pts(p) === best), reason);
}

// Bot sıra beklemeden kendi aralığında tahmin eder.
function sayiBotLater(room) {
  const game = room.sayi;
  clearTimeout(sayiTimers.get(room.code));
  if (!game || game.done || game.phase !== 'play' || !room.bot || !game.players.includes(BOT) || game.finished[BOT]) return;
  sayiTimers.set(room.code, setTimeout(() => {
    sayiTimers.delete(room.code);
    if (room.sayi !== game || game.done || rooms.get(room.code) !== room) return;
    sayiGuess(room, BOT, sayiBotGuess(game.digits, game.guesses[BOT]));
  }, rand(5000, 11000)));
}

// Oyunculardan biri ayrılırsa oyun biter, kalan kazanır.
function sayiLeft(room, name) {
  const game = room.sayi;
  if (!game || game.done || !game.players.includes(name)) return;
  const rest = game.players.filter((p) => p !== name);
  finishSayi(room, game.phase === 'play' ? rest : [], `${name} ayrıldı.`);
}

function finishSayi(room, winners, reason) {
  const game = room.sayi;
  if (!game || game.done) return;
  clearTimeout(sayiTimers.get(room.code));
  Object.assign(game, { done: true, winners, endedAt: Date.now(), reason: reason || null });
  sendSayi(room);
  const prefix = reason ? `${reason} ` : '';
  const fmt = (ms) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const line = (p) => (game.finished[p] ? `${p} ${game.finished[p].guesses} tahmin, ${fmt(game.finished[p].ms)} → ${game.finished[p].points} puan` : `${p} bulamadı`);
  if (game.players.length === 1) {
    const [name] = game.players;
    return postSystem(room, winners.length ? `${line(name)} 🎉` : `${prefix}Sayı bulmaca bitti; sayı ${game.secrets[SAYI_CPU]} idi.`);
  }
  const summary = game.players.map(line).join(' · ');
  if (winners.length === 2) return postSystem(room, `${prefix}Sayı bulmaca berabere! ${summary}`);
  if (winners.length === 1) return postSystem(room, `${prefix}Sayı bulmaca bitti: 🏆 ${winners[0]}. ${summary}`);
  postSystem(room, `${prefix}Sayı bulmaca bitti. ${summary}`);
}

// ---------- Gizli kural ----------
// Oyunun kodu games/kural.js içinde.
const kutu = require('./games/kutu')({ io, getRoom, rooms, BOT, postSystem });
const yaprak = require('./games/yaprak').setup({ io, getRoom, postSystem, BOT });
const yorunge = require('./games/yorunge').setup({ io, getRoom, postSystem, BOT });
const kural = require('./games/kural')({ io, rooms, getRoom, postSystem, rand, pick, BOT });

// ---------- Daktilo düellosu ----------
// Oyunun kodu games/daktilo.js içinde.
const daktilo = require('./games/daktilo').create({ io, rooms, getRoom, postSystem, rand, pick, BOT, store, SHARED, JOINED });
// İttirmeli XOX: games/xox.js
const xox = require('./games/xox').create({ io, rooms, getRoom, postSystem, rand, BOT });
// Dört Taş: games/dorttas.js
const dorttas = require('./games/dorttas').create({ io, rooms, getRoom, postSystem, rand, BOT, onDone: (game) => boards.duelDone('dorttas', game) });
// Duvar: games/duvar.js (kurallar public/duvar-core.js)
const yapboz = require('./games/yapboz').create({ io, getRoom, postSystem, store, IMAGE_TYPES, IMAGE_MAX_BYTES: YAPBOZ_MAX_BYTES }); // Yapboz (ortak, kalıcı)
const masa = require('./games/masa').create({ io, getRoom, store, keepImage, forgetImage: forgetCardImage, canManage: (code, socket) => ['owner', 'admin'].includes(roomStore.role(roomStore.get(code), socket.data.account)) }); // Masa (ortak, kalıcı)
const duvar = require('./games/duvar').create({ io, rooms, getRoom, postSystem, rand, BOT, onDone: (game) => boards.duelDone('duvar', game) });
// Kod Adı / Codenames: games/kodadi.js
const kodadi = require('./games/kodadi').create({ io, rooms, getRoom, postSystem, rand, BOT });

// Frekans / Wavelength: games/frekans.js
const frekans = require('./games/frekans').create({ io, rooms, getRoom, postSystem, rand, BOT });
// Beş Harf (günlük kelime): games/besharf.js
const besharf = require('./games/besharf').create({ io, rooms, getRoom, postSystem, BOT, store, SHARED, JOINED });
// Kağıt oyunları (Blackjack, Arasında, Texas Hold'em, Pişti, Batak, Kemal): games/kart.js
const kartGames = require('./games/kart').create({ io, rooms, getRoom, postSystem, rand, BOT });
Object.assign(LOBBY_GAMES, kartGames.lobbyGames(MAX_USERS + 1));

// ---------- Kaydırmaca (Klotski) ----------
// 4×5 tahtada parçalar kaydırılır; büyük kare alttaki çıkışa (alt orta) gelince bulmaca biter. Oyun tarayıcıda
// oynanır; bitince adımlar sunucuya gelir, sunucu her adımı yeniden oynatıp doğrular ve hamleyi kendisi sayar
// (aynı parçanın art arda adımları tek hamle). Tablo: her bölümde herkesin en iyisi, en az hamle, eşitse en kısa süre.
// Harfler parçaları ayırır (aynı harf aynı parça), '.' boş. En az hamleler çözücüyle hesaplandı.
const KLOTSKI_LEVELS = [
  { id: 'isinma', name: 'Isınma', min: 21, rows: ['HHII', 'aBBb', 'aBBb', 'cdef', 'g..h'] },
  { id: 'kolay', name: 'Kolay', min: 26, rows: ['aBBc', 'dBBe', 'fHHg', 'hIIi', 'j..k'] },
  { id: 'kalabalik', name: 'Kalabalık', min: 28, rows: ['aBBb', 'aBBb', 'cdef', 'gijk', 'l..m'] },
  { id: 'yatay', name: 'Yatay yollar', min: 49, rows: ['aBBb', 'aBBb', 'HHII', 'cdef', 'g..h'] },
  { id: 'uzun', name: 'Uzun yol', min: 70, rows: ['aBBb', 'aBBb', 'cdef', 'cHHf', 'g..h'] },
  { id: 'klasik', name: 'Klasik', min: 81, rows: ['aBBb', 'aBBb', 'cHHd', 'cefd', 'g..h'] },
  { id: 'usta', name: 'Usta işi', min: 103, rows: ['aBBc', 'aBBc', 'HHII', 'dJJe', 'f..g'] },
];
const KLOTSKI_LOG = 3000;
const KLOTSKI_BOARD = 10;

// Satırlardan parçalar: [{ x, y, w, h, big }]
function klotskiPieces(rows) {
  const pieces = [];
  const seen = new Set();
  for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) {
    const c = rows[y][x];
    if (c === '.' || seen.has(c)) continue;
    seen.add(c);
    let w = 1, h = 1;
    while (rows[y][x + w] === c) w++;
    while (rows[y + h]?.[x] === c) h++;
    pieces.push({ x, y, w, h, big: w === 2 && h === 2 });
  }
  return pieces;
}

// Adımlar [parça no, dx, dy] (birer kare). Geçersizse null, bitmiyorsa da null; geçerliyse hamle sayısı.
function klotskiReplay(level, steps) {
  const pieces = klotskiPieces(level.rows);
  let moves = 0, last = -1;
  for (const step of steps) {
    if (!Array.isArray(step)) return null;
    const [k, dx, dy] = step;
    const p = pieces[k];
    if (!p || Math.abs(dx) + Math.abs(dy) !== 1) return null;
    const nx = p.x + dx, ny = p.y + dy;
    if (nx < 0 || ny < 0 || nx + p.w > 4 || ny + p.h > 5) return null;
    const hit = pieces.some((q, i) => i !== k && nx < q.x + q.w && q.x < nx + p.w && ny < q.y + q.h && q.y < ny + p.h);
    if (hit) return null;
    p.x = nx;
    p.y = ny;
    if (k !== last) moves++;
    last = k;
  }
  const big = pieces.find((p) => p.big);
  return big.x === 1 && big.y === 3 ? moves : null;
}

function klotskiWin(room, name, levelId, steps, ms) {
  const level = KLOTSKI_LEVELS.find((l) => l.id === levelId);
  if (!level || name === BOT) return;
  const moves = klotskiReplay(level, steps);
  if (moves == null) return;
  ms = Math.max(Math.round(Number(ms) || 0), steps.length * 40);
  room.klotskiLog.push({ level: level.id, name, moves, ms, at: Date.now() });
  saveKlotski(room);
}

function mergeKlotskiLog(log, from) {
  const seen = new Set();
  const all = [...log, ...(from || [])].filter((r) => {
    const key = `${r.at}|${r.name}|${r.level}`;
    return !seen.has(key) && seen.add(key);
  });
  all.sort((a, b) => a.at - b.at);
  log.splice(0, log.length, ...all.slice(-KLOTSKI_LOG));
}

function klotskiBoard(room) {
  const best = {}; // bölüm -> isim -> en iyi
  for (const r of room.klotskiLog) {
    const per = (best[r.level] ||= {});
    const old = per[r.name];
    if (!old || r.moves < old.moves || (r.moves === old.moves && r.ms < old.ms)) per[r.name] = r;
  }
  const board = {};
  for (const [level, per] of Object.entries(best)) {
    board[level] = Object.values(per).sort((a, b) => a.moves - b.moves || a.ms - b.ms).slice(0, KLOTSKI_BOARD);
  }
  return board;
}

// Bilgisayardaki sunucu da aynı kaydı kullanır; kaydetmeden önce kayıttakilerle birleştirilir.
async function saveKlotski(room) {
  if (store.enabled) {
    try {
      const [row] = await store.select('room_state', `room=eq.${SHARED}&kind=eq.klotskiboard&select=data`);
      mergeKlotskiLog(room.klotskiLog, row?.data);
    } catch (err) {
      console.warn('kaydırmaca tablosu okuma', err.message);
    }
  }
  mergeKlotskiLog(room.klotskiLog);
  store.save(SHARED, 'klotskiboard', () => room.klotskiLog);
  io.to(JOINED).emit('klotski:board', klotskiBoard(room));
}

// ---------- Eşini bul skor tablosu ----------
// Biten her oyun kayda girer (hiç hamle yapılmadıysa girmez). Tablolar kayıttan hesaplanır:
// tek başına rekorlar (tahta büyüklüğüne göre, en az hamle, eşitse en kısa süre) ve
// birden çok kişiyle oynananlarda kazanma sayıları. Bot tablolara girmez.
const MEMORY_LOG = 3000; // saklanan en fazla oyun
const MEMORY_BOARD = 10; // her tabloda gösterilen sıra

function mergeMemoryLog(log, from) {
  const seen = new Set();
  const all = [...log, ...(from || [])].filter((g) => {
    const key = `${g.at}|${g.players.map((p) => p.name).join(',')}`;
    return !seen.has(key) && seen.add(key);
  });
  all.sort((a, b) => a.at - b.at);
  log.splice(0, log.length, ...all.slice(-MEMORY_LOG));
}

function memoryBoard(room) {
  const solo = {}; // çift sayısı -> en iyi denemeler
  const wins = new Map();
  for (const g of room.memoryLog) {
    const humans = g.players.filter((p) => p.name !== BOT);
    if (g.players.length === 1) {
      if (g.full && humans.length) (solo[g.pairs] ||= []).push({ name: humans[0].name, moves: humans[0].moves, ms: g.ms, at: g.at });
      continue;
    }
    const best = Math.max(...g.players.map((p) => p.pairs));
    for (const p of humans) {
      const w = wins.get(p.name) || wins.set(p.name, { name: p.name, wins: 0, games: 0, pairs: 0 }).get(p.name);
      w.games++;
      w.pairs += p.pairs;
      if (best > 0 && p.pairs === best) w.wins++;
    }
  }
  for (const k of Object.keys(solo)) solo[k] = solo[k].sort((a, b) => a.moves - b.moves || a.ms - b.ms).slice(0, MEMORY_BOARD);
  const winList = [...wins.values()].sort((a, b) => b.wins - a.wins || a.games - b.games || b.pairs - a.pairs).slice(0, MEMORY_BOARD);
  return { solo, wins: winList };
}

async function logMemory(room, game, full) {
  if (!Object.values(game.moves).some(Boolean)) return;
  room.memoryLog.push({
    at: game.endedAt, pairs: game.tiles.length / 2, ms: game.endedAt - game.startedAt, full,
    players: game.players.map((name) => ({ name, pairs: game.scores[name], moves: game.moves[name] })),
  });
  // Bilgisayardaki sunucu da aynı kaydı kullanır; kaydetmeden önce kayıttakilerle birleştirilir.
  if (store.enabled) {
    try {
      const [row] = await store.select('room_state', `room=eq.${SHARED}&kind=eq.memoryboard&select=data`);
      mergeMemoryLog(room.memoryLog, row?.data);
    } catch (err) {
      console.warn('eşini bul tablosu okuma', err.message);
    }
  }
  mergeMemoryLog(room.memoryLog);
  store.save(SHARED, 'memoryboard', () => room.memoryLog);
  io.to(JOINED).emit('memory:board', memoryBoard(room));
}

// ---------- Dinozor koşusu ----------

// Başlangıçtan t sn sonra Jef'in yeri
function dinoJefX(t) {
  const { runStart: v, runAccel: a, runMax } = DINO_PACE;
  const full = (runMax - v) / a;
  if (t <= 0) return 0;
  if (t < full) return v * t + (a * t * t) / 2;
  return v * full + (a * full * full) / 2 + runMax * (t - full);
}

const dinoJefNow = (game) => dinoJefX((Date.now() - game.startAt) / 1000);

// Bot engellere bakmaz: rastgele aralıklarla zıplar, 8-45 sn arası bir anda ölür.
function dinoBot(room, game) {
  const dieAt = game.startAt + rand(8000, 45000);
  const slot = Object.keys(game.players).indexOf(BOT) + 1;
  const step = () => {
    const me = game.players[BOT];
    if (room.dino !== game || game.done || me.dead || rooms.get(room.code) !== room) return;
    const now = Date.now();
    const t = (now - game.startAt) / 1000;
    me.seen = now;
    if (now >= dieAt) return killDino(room, BOT, dinoJefX(t) - 60 * slot);
    if (t > 0) {
      me.dist = Math.max(me.dist, dinoJefX(t) - 60 * slot);
      io.to(room.code).emit('dino:pos', { name: BOT, t, y: 0, vy: 860, duck: false, hold: false }); // DINO.jump
    }
    setTimeout(step, rand(400, 1600));
  };
  setTimeout(step, Math.max(0, game.startAt - Date.now()) + 500);
}

// Ölmeyi oyuncunun tarayıcısı denetler; sekmesi kapalı ya da bağlantısı kopmuş biri hiç ölmez,
// oyun da bitmezdi. Bir süredir konum göndermeyen oyuncu, son haber aldığımız yerde ölmüş sayılır.
function dinoSweep(room) {
  const game = room.dino;
  if (!game || game.done) return;
  const now = Date.now();
  for (const [name, p] of Object.entries(game.players)) {
    const seen = Math.max(p.seen || 0, game.startAt);
    if (!p.dead && now - seen > DINO_SILENT) killDino(room, name, dinoJefX((seen - game.startAt) / 1000));
  }
}

// Kimse konum yollamasa da (herkes sekmeyi kapattıysa) oyun biter.
setInterval(() => {
  for (const room of rooms.values()) dinoSweep(room);
}, 1000);

// Skorları tabloya ekler. Bilgisayardaki sunucu da canlıyla aynı kaydı kullandığından kaydetmeden önce
// kayıttakilerle birleştirilir; yoksa her sunucu yalnız kendi hafızasındakini yazıp ötekinin skorlarını siler.
function mergeDinoBoard(board, from) {
  for (const mode of DINO_BOARD_MODES) {
    const seen = new Set();
    board[mode] = [...(board[mode] || []), ...(from?.[mode] || [])]
      .filter((r) => {
        const key = `${r.name}|${r.at}|${r.dist}`;
        return !seen.has(key) && seen.add(key);
      })
      .sort((a, b) => b.dist - a.dist)
      .slice(0, DINO_BOARD);
  }
}

async function addDinoScores(room, mode, scores) {
  room.dinoBoard[mode].push(...scores);
  if (store.enabled) {
    try {
      const [row] = await store.select('room_state', `room=eq.${SHARED}&kind=eq.dinoboard&select=data`);
      mergeDinoBoard(room.dinoBoard, row?.data);
    } catch (err) {
      console.warn('skor tablosu okuma', err.message);
    }
  }
  mergeDinoBoard(room.dinoBoard);
  store.save(SHARED, 'dinoboard', () => room.dinoBoard);
  io.to(JOINED).emit('dino:board', room.dinoBoard);
}

// Lobiden gelen ekiple başlar. Tek mod: hız otomatik, oyuncu sadece zıplar ve eğilir. (Eski 'hold' ve 'tap'
// modlarının skorları kayıtta ayrı durur; tıklama modu ileride "Tavus kuşu" oyunu olacak.)
function startDino(room, by, names) {
  const players = Object.fromEntries(names.map((n) => [n, { dist: 0, dead: false }]));
  room.dino = { id: Date.now(), mode: 'auto', seed: Math.floor(Math.random() * 2 ** 31), startAt: Date.now() + DINO_COUNTDOWN, players, done: false };
  io.to(room.code).emit('dino', room.dino);
  if (players[BOT]) dinoBot(room, room.dino);
  postSystem(room, `${by} dinozor koşusunu başlattı: ${names.join(', ')}`);
}

// Oyuncuyu öldürür; herkes öldüyse oyun biter ve en uzağa giden kazanır.
function killDino(room, name, x) {
  const game = room.dino;
  const player = game?.players[name];
  if (!player || player.dead || game.done) return;
  player.dead = true;
  if (Number.isFinite(x)) player.dist = Math.max(player.dist, Math.min(x, dinoJefNow(game) + 200));
  const players = Object.entries(game.players);
  if (players.every(([, p]) => p.dead)) {
    game.done = true;
    game.jef = Math.round(dinoJefX((Date.now() - game.startAt) / 1000));
    players.sort((a, b) => b[1].dist - a[1].dist);
    // Skor tablosu: her mod ayrı, en iyi 10 skor (aynı kişi birden çok kez girebilir)
    const at = Date.now();
    addDinoScores(room, game.mode, players.filter(([n, p]) => p.dist > 0 && n !== BOT).map(([n, p]) => ({ name: n, dist: Math.round(p.dist), at })));
    const [winner, { dist }] = players[0];
    const jef = ` · Yunus 🤖 ${Math.round(game.jef / 10)} m`;
    postSystem(room, players.length > 1
      ? `Dinozor koşusu bitti! 🏆 Kazanan: ${winner} (${Math.round(dist / 10)} m)${jef}`
      : `Dinozor koşusu bitti: ${winner} ${Math.round(dist / 10)} m gitti${jef}`);
  }
  io.to(room.code).emit('dino', game);
}

// Kayıtlı durumu hafızaya alır. Okunamazsa kayıt da kapatılır ki boş hafıza eskilerin üstüne yazılmasın.
async function loadSaved() {
  if (!store.enabled) {
    await roomStore.load();
    return console.log('Supabase ayarlı değil; hesaplar, odalar, geçmiş, efektler ve tier listler sadece hafızada.');
  }
  let rows;
  try {
    rows = await store.loadAll();
    await accounts.load();
  } catch (err) {
    store.enabled = false;
    await roomStore.load(); // kayıt kapalı: genel odası hafızada açılır
    return console.warn('Kayıtlar okunamadı, bu oturumda kaydetme kapalı:', err.message);
  }
  // Canlıya alma koruması: Supabase'e ulaşılıyor ama oda tabloları ya da ortak skorlar hazır değilse sunucu
  // hiç açılmaz (açılsaydı yeni hesaplar, şifreler, skorlar ilk yeniden başlatmada kaybolurdu).
  const refuse = (why) => {
    console.error(`SUNUCU AÇILMIYOR: ${why} Sıra: rooms.sql, eski sunucuyu durdur, golive.sql, yeni sunucuyu aç.`);
    process.exit(1);
  };
  let roomIds;
  try {
    roomIds = await roomStore.load();
  } catch (err) {
    return refuse(`rooms / room_requests / room_members tabloları okunamadı (db/2026-11-22-rooms.sql uygulanmış mı?): ${err.message}.`);
  }
  const problem = roomStore.startupProblem({ roomIds, stateRows: rows });
  if (problem) return refuse(problem);
  for (const { room, kind, data } of rows) {
    // Ortak tablolar ve öneriler yalnız SHARED satırından okunur; eski oda satırları ('genel') yok sayılır.
    if (room === SHARED) {
      if (kind === 'memoryboard' && Array.isArray(data)) shared.memoryLog.push(...data);
      if (kind === 'klotskiboard' && Array.isArray(data)) shared.klotskiLog.push(...data);
      if (kind === 'timingboard' && Array.isArray(data)) shared.timingLog.push(...data);
      if (kind === 'daktiloboard') daktilo.loadBoard(data);
      if (kind === 'besharfboard') besharf.loadBoard(data);
      if (boards.KINDS.includes(kind)) boards.load(kind, data);
      if (kind === 'hedefboard') hedef.loadBoard(data);
      if (kind === 'oneriler') mergeOneriler(data);
      if (kind === 'dinoboard') Object.assign(shared.dinoBoard, data);
      continue;
    }
    if (kind === 'history') histories.set(room, data);
    if (kind === 'kelimeler') kelimePools.set(room, data);
    if (kind === 'yapboz') yapboz.load(room, data);
    if (kind === 'masa') masa.load(room, data);
    if (kind === 'sfx') customSfxByRoom.set(room, new Map(data.map((fx) => [fx.id, { buf: null, label: fx.label, by: fx.by }])));
    if (kind === 'tierlists') {
      tierListsByRoom.set(room, data.map((l) => ({ ...l, cards: new Map(l.cards.map((c) => [c.id, c])) })));
      for (const l of data) {
        for (const id of [l.id, ...l.tiers.map((t) => t.id), ...l.cards.map((c) => c.id)]) nextTierId = Math.max(nextTierId, id + 1);
      }
    }
  }
  console.log(`Supabase: ${rows.length} kayıt yüklendi.`);
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await store.flush();
    process.exit(0);
  });
}

Promise.all([loadSaved(), videos.init()]).then(() => {
  loadRadio().catch(() => {}); // harita açılmadan önce hazır olsun
  server.listen(PORT, () => {
    console.log(`Sesli Oda çalışıyor: http://localhost:${PORT}`);
  });
});
