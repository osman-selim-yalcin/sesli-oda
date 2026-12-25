# Masa — devir notu (2026-12-16)

Başka bir yerde/oturumda devam edebilmek için: ne bitti, ne bekliyor, hangi kararlar verildi.
Tasarım: `docs/superpowers/specs/2026-12-15-masa-3d-design.md` · Plan (Aşama 0-1): `docs/superpowers/plans/2026-12-15-masa-asama-0-1.md`

## Yön değişikliği (2026-12-16)
Masa kurallı oyunlara (Pişti/Batak vb.) dayanmayacak; bunlar sitede zaten ayrı oyun olarak var. Masa **serbest bir board game masası**: kural motoru, puan tutma, sıra/oyun mantığı yok; herkes parçaları kendisi oynatır, gerekirse kendi not alır.
- Kurallı katman (Aşama 2a: kart motoru oturumu, Pişti/Batak sahneleri, kural HUD'u) çıkarıldı. Kodu depoda yok (yalnız geliştiricinin bilgisayarında `masa-asama-2a-yedek` dalında).
- 2a sırasında yapılan genel düzeltmeler korundu: geniş ekranda masa sayfaya sığar (`.masa` yüksekliği), yatay telefonda dar ekran düzeni (`(max-width: 600px), (max-height: 500px)`), lobi "kurucu" çipinin İngilizcesi.
- Kamera yakınlaştırıldı: "Üstten" masadaki parçaları (eller hariç) çerçeveler (`kamera.mjs` `hazirKamera`, uzaklık 55–170); masa ilk açılışta ve dar ekranda bu görünümle başlar. "Koltuğum" 120→72 uzaklık. 1280×800'de kart ~27px yerine ~85px (Üstten, az parça), mobilde ~68px.
- Karıştırma herkeste görünür: sunucu destede `karisma` sayacını artırır (görünüme ve kayda girer), `cizim.mjs` sayaç artınca desteyi iki yarıya ayırıp kartları ortaya uçurur (900 ms, iki tur). Zar büyütüldü (`ZAR_B` 2→3.2, `YUKSEK.zar` 1.6, çoklu zar aralığı 4.5).
- Oyuncu renkleri ve kontrol çerçeveleri: sunucu masayı açan herkese bir renk sırası verir (`games/masa.js` `renkAta`, 10 renk; yenileyince aynı kalır, dolunca masası kapalı olanınki devralınır) ve `durum.renkler`le yayar. Başarılı işlem/ekle/bırak sonrası kanala `masa:dokundu { by, idler }` gider (yalnız masadaki parçalar; ele giden kart kimliği gitmez). İstemci (`oyuncu.mjs`, `cizim.mjs` `cerceveler`/`dokun`): tutulan ve sürüklenen parça, başkalarının el kartları kalıcı; son işlem 1,6 sn o kişinin renginde çerçevelenir. Sağ üstte (dar ekranda sol üstte) "Masadakiler" lejantı.
- Başkalarının eli: kartların yüzü kapalı ve yalnız sayısı gelir (`view()` 'el' özeti). `layout().eller` → masada elin önünde sahibinin renginde "Ad ▯ adet" etiketi (`oyuncu.mjs` `elEtiketleri`, `cizim.mjs` `etiketler`: tuvalin üstünde, HUD'un altında HTML katman; konum her karede kameradan yansıtılır) ve lejantta herkesin eldeki kart sayısı (`kartSayilari`). "Üstten" başkalarının el kartlarını ve masa ortasını da sığdırır; araç çubuğu/lejant (üst) ve elim şeridi (alt) payını `hudKenar` ölçer, `hazirKamera` `kenar` ile kutuyu örtülmeyen banda yerleştirir (üst sınır 220).
- Hazır setler (koddan): `public/masa/setler.json` (sunucu `require`, istemci `fetch` ile okur) arkaları, kartları ve setleri tanımlar — Gizli Meclis (5–10 kişi, gizli rol), Köylüler ve Vampirler (5–16), Renkli Sayılar (80 + 4 joker). "Setler" menüsünden kişi sayısıyla kurulur (`masa:ekle {tur:'set', set, kisi}`, `games/masa/setler.js` `setParcalari`; sınır ya hep ya hiç). Set kartı kodu `{k}`; kapalı kart/deste ve başkalarının eli yalnız arka anahtarını (`arka`, `arkalar`) gösterir. İstemci ikinci atlası (`yuzler.mjs` `setAtlas`, gölgelendiricide u+1) ilk set kartında kurar. Kural/oyun mantığı yok; oyun mevcut hareketlerle oynanır (kullanıcı JSON yüklemesi şimdilik yok, ileride jenerik yapı düşünülebilir).
- Ortam: ahşap kenar (ExtrudeGeometry), dikişli/vinyetli kumaş + ortada soluk amblem, sıcak ışık ve arka plan degradesi, pul üstü desen. Animasyonlar (`cizim.mjs`): kart/deste çevirme (`o.cev`, 420 ms, x ölçeği + kalkış), zarda sekme, uzun kaydırmada yay, zar durunca/karıştırma bitince/kart açılınca oyuncu renginde halka dalgası (`dalgaMesh`).
- Aramızdaki Yabancı (`yabanci`, 3–12): 20 açık yer kartı (`ay-*`, arka `ay-yer`) ızgarada + GİZLİ rol destesi (kisi−1 aynı yer `ay-r-*` + 1 `ay-yabanci`). Set tanımında `secim: {grup: [kart...]}` ve kartlarda `['@grup', n]`: kurulumda gruptan bir kart rastgele seçilir. `yeniTur: true` işaretli parçalar "Yeni tur" düğmesiyle yeniden kurulur (`masa:ekle {..., yeniTur:true}`): sunucu önce `turKartlari(set)`teki kartları masadan, ellerden ve destelerden toplar (yer listesi kalır), sonra yalnız işaretli parçaları yeni seçimle koyar.

- Parçalı oyunlar (2026-12-17). Araştırma: Tabletopia 2024 en çok oynananlar (Secret Hitler, Wingspan, Scythe, Sub Terra, Cartographers, Everdell, Viticulture…) ve TTS atölyesinde ortak zindan oyunları öne çıkıyor. Bu türlerde üç özgün oyun eklendi (isim/çizim/kural kopyası yok):
  - **Kervan Yolu** (`kervan`, 2–4): altıgen arazi karoları (Başkent ortada açık), sayı jetonları, 5 ürün yığını, sipariş kartları, eşkıya, 2 zar; kişi başı piyon + 5 han + 2 kale. Üretim: iki zardan biri karonun sayısını tutarsa; çift atılırsa iki kat ve eşkıya taşınır.
  - **Yayla Köyü** (`yayla`, 2–4): 10 eylem karosu (tek işçi / herkese açık), 4 mevsim karosu + küp, kaynak ve puan jetonları, 48 kartlık köy destesi; kişi başı 4 işçi (2'si mevsimlerle gelir).
  - **Batık Mağara** (`magara`, 1–5, ortak): kare mağara karoları (geçitli), tehlike destesi (4. "Su Yükseliyor" kaybettirir), 6 açık rol, can/kalıntı jetonları, 3 canavar, piyonlar, 2 zar.
  - Veriler `test/tools/masa-oyunlar.py` ile üretilir (`python3 test/tools/masa-oyunlar.py` → `setler.json`'daki bu üç seti yeniden yazar). Setlerde `kurallar` (satır listesi) var: "Setler"de "Kurallar" düğmesi.
- Yeni ilkeller: arka yüzde `bicim` (kart | kare | altigen | yuvarlak) ve `boy`; set parçalarında `figur` (piyon, isci, ev, kale, yol, kup, canavar; renk 0–9 oyuncu, 10–13 siyah/krem/gri/kahve), `zar`, `oyuncu:true` (+ sette `oyuncuYerleri`, kişi başı tekrar). Sunucu: `dondur` işlemi (altıgen 60°, figür 30°, kart/kare/tahta 90°; jeton/zar dönmez), yalnız aynı biçim birleşir, kare/altıgen karo bırakılınca (birak/masayaKoy) en yakın komşu yuvaya oturur (`karoYapistir`). İstemci: karo/jeton/figür ağları (`cizim.mjs`), karonun üstündeki parça karonun üstünden başlar (`taban`), set atlası paketli (yalnız masada görülen setlerin hücreleri, `setSurum`), `Q/E` döndür, `Z` yakından bak, araç çubuğunda "Figür", "Üstten" figürleri ve karo boyunu da çerçeveler (`hazirKamera` `yarim`).
- Tarayıcıda denendi (iki oyuncu, biri soketten sürücüyle): üç oyun kuruldu; karo çek/koy/yapış/döndür, figür taşı, jeton ele al, zar, kurallar, yakından bak çalışıyor; konsolda hata yok.
- Oynanabilirlik turu (2026-12-17): üç oyun iki oyuncuyla oyun ortasından oynandı (videolar kullanıcıya gönderildi), uç durumlar betikle denendi. Düzeltilenler:
  - Desteye yalnız aynı biçimdeki parça eklenir (`desteyeEkle` farklı biçimi reddeder; istemci uymayan destede ipucu/vurgu göstermez, `A`'da uyarır).
  - Elden aynı biçim ve yüzdeki destenin üstüne bırakılan parça desteye katılır (`masayaKoy` → `{ birlesti }`); eskiden yanına gevşek düşüyordu. Ödeme/jeton iadesi böylece tek sürükleme.
  - Ayrılanın eli biçime göre ayrı kapalı destelere döner (karışık deste olmaz).
  - Menüde "Masaya aç" kartı gerçekten açık koyar (`cek` hedefinde `acik:true`).
  - Set oyuncu figürleri masayı açanların renginde (`spec.renkler` → `setParcalari({ renkler })`); masadakiler listesi ve koltuklar odaya giren/çıkanla yenilenir (`oturanlarDegisti`).
  - Batık Mağara'da `bm-kalinti` hem karo hem jeton olarak tanımlıydı: karo destesinde 4 jeton vardı. Karo `bm-kalintioda` oldu; üreteç aynı kodun iki kez tanımlanmasını durdurur; test: her destede tek biçim/boy.
  - Dolu masaya set kurmak iki adımlı ("Eski oyunu kaldır ve kur"): yeni oyun eski oyunun set kartlarını (ellerdekiler dahil) ve setle gelen zar/figürleri kaldırır, elle eklenenler kalır; dar/kısa ekranda karo ve jetonlar da istakada küçülür.
  - Önbellek sürümü masa15. Tarayıcı testleri için `ekranda(x,z,y)` ve `sunucuDurumu()` dışa açık (geliştirici yardımcıları).
- Takılma durumları ve karşılıkları: tutan kopunca parça hemen serbest, boşta kilit `LOCK_MS` (30 sn) sonra düşer, eski sahibin geç bırakması reddedilir; aynı parçayı iki kişi alamaz; tutulan desteden çekilemez/karıştırılamaz; ayrılanın eli masaya döner (5 sn yeniden giriş payı); 300 parça ve 10 işlem/sn sınırları uyarıyla reddeder; bozuk girdiler sunucuyu düşürmez; sürüklerken Esc parçayı geri koyar; masa dışına bırakılan parça kenara kırpılır; sunucu yeniden başlarsa istemci kendiliğinden bağlanır; elde bayat kalan kart "Bu parça bulunamadı" der ve istaka yenilenir.

## Durum
- **Aşama 1 (çekirdek + Serbest masa) bitti.** Sunucu: `games/masa/serbest.js` (saf model), `games/masa.js` (bağlayıcı), server.js kancaları. İstemci: `public/masa/*.mjs`. Oyunlar sekmesinde "Masa".
- Sonradan eklenenler: kısayollar (`public/masa/kisayollar.mjs` tek tablo, `?` ile liste), çoklu kart çekme, desteye ekleme, çoklu zar; el istakası UX'i (`public/masa/el-secim.mjs`).
- Testler: `npm test` → bütün testler geçer (`.t3` gibi noktalı bir yolda da: `sendFile` artık `root` ile çağrılıyor). `test/subtitles.test.js` tam yükte ara sıra düşebilir (tek başına geçer).

## Bekleyenler
1. **Performans ölçümü (gerçek donanım):** deneme sayfası silindi; gerçek masada Safari/Chrome/Firefox'ta touchpad ile bakılır: kaydır/kıstır/⇧+kaydır doğru mu, hızlı harekette kare süresi (≤33 ms), boşta çizim yok (konsolda `(await import('/masa/masa.mjs')).olcum()`).
2. **Gerçek tarayıcıda elle kontrol:** touchpad/Safari hareketleri, döndürme yönü, uzun basma, klavye kısayolları, elden masaya sürükleme, sahip kilidi/temizleme, sayfa yenileme, ayrılanın eli, dar ekran, gerçek Alt/Option tık.
3. **Açık risk:** fare tekerleği/touchpad ayrımı (`public/masa/girdi.mjs` `tekerlek`) Mac touchpad'de hızlı dikey kaydırmayı yakınlaştırma sanabilir. Doğrulanırsa çözüm: kaydırma/yakınlaştırma kararını her tekerlek akışının ilk olayında bir kez ver ya da `wheelDeltaY` kullan.
4. **Sonraki adım (board game yönü):** kurallı oyun planı yok. Olası işler: hazır board/kutu şablonları (tahta + taşlar + deste bir arada), taş/pul çeşitleri, not kâğıdı, karıştırma animasyonu, daha okunur zar. Erteleme: masadaki parçaları klavyeyle seçme (Tab/Enter), değişiklik başına yalnız farkı gönderme.

## İşaret (ping) ve Perde (2026-12-17)
- **İşaret:** `masa:isaret {x,z}` → yalnız uyanıklara `masa:isaret {by,x,z}` iletilir, saklanmaz; soket başına 400 ms hız sınırı, koordinat masa sınırına kırpılır. İstemci: `P` tuşu (imleç masanın üstündeyken) ya da dokunmatikte boş masaya 600 ms uzun bas; HTML halka + gönderenin adı/rengi (`cizim.isaret`), 2,8 sn.
- **Perde:** `masa:perde {acik, uyanik[], mesaj}`. Uyuyanlara sunucu boş görünüm + `perde:{uyuyor:true,mesaj,yonetebilir}` yollar (el, parça, hareket, `dokundu`/`tutuldu`/`isaret`/`durum` yayını gitmez); gerçek sunucu tarafı saklama, istemci örtüsü değil. Uyuyanın dokunuşları `'Perde indi: şimdi masaya dokunamazsın.'` ile reddedilir, tuttuğu parçalar perde inerken bırakılır. Değişiklik sayacı da gitmez (`surum: 0`). Uyanıklar `perde.uyanik` listesini ve `masa:tutulanlar`ı alır; uyuyanları istemci odadakilerden çıkarır. İstemcide perde inince tutuş ağa bir şey göndermeden düşer, klavye ve araç çubuğu kapanır (`kontrol.uyku`, `inert`).
- Kim değiştirir/kaldırır: herhangi bir uyanık oyuncu; oda yöneticisi uyurken de. Çağıran uyanıksa listeye eklenir; herkes uyanık seçilirse perde kalkar. Liste oda kullanıcılarına karşı doğrulanır (`odaAdlari`). Sonradan gelen listede değilse uyur.
- Uyanık kimse kalmazsa `MASA_PERDE_BEKLE_MS` (varsayılan 10 sn) sonra perde kendiliğinden kalkar.
- UI: araç çubuğunda "Perde" grubu + seçim penceresi (`hud.mjs perdeAc`), uyuyana tam ekran örtü (`.masa-perde`). Testler: `test/masa-perde.test.js`.
- **Sınırlar:** ses kapatılmaz (anlatıcı–vampir konuşması ayrı kanal ister); perde sunucu yeniden başlayınca sıfırlanır; uyananları anlatıcı elle seçer (rolü sunucu bilmez).

## PR öncesi tur (2026-12-17)
- **Boş masa:** "Masa boş" kartı (Hazır oyun kur / Deste ekle + ipuçları), ilk parçayla kaybolur. "Setler" araç çubuğunda ilk düğme. Set kuran kişiye kurallar kendiliğinden açılır; masada set varken "Kurallar" düğmesi herkeste (`masadakiSet`).
- **Telefon:** set, pul ve figür seçicileri çekmecenin içinde akar (üstüne binince kesiliyordu), set kurulunca çekmece kapanır.
- **Kart yazıları İngilizce:** çeviriler `setler.json` → `en` tablosunda (genel sözlükte değil: "Can", "Ozan" gibi kart adları kullanıcı adlarını da çevirirdi). `setKarti`/`setArkasi` çevrilmiş kopya verir; dil değişince `setSurum` artar, atlas yeniden çizilir. Yeni kart yazısının çevirisi yoksa test düşer.
- **Setler:** bütün setlerde kurallar var. Gizli Meclis'te üyelik kartları ayrı karışık deste değil (rolle çelişebiliyordu), birer açık Sadık/Hain kartı; ret sayacı küpü. Vampir'de `anlatici: true`: kişi sayısına anlatıcı girmez, her oyuncuya halka boyunca dağılmış bir piyon.
- **Sunucu:** vazgeçilen sürükleme (`masa:birak {iptal:true}`) parçayı aldığı yere koyar, birleştirmez/yapıştırmaz; bırakma hız sınırına takılmaz; masada en çok 2000 kart (`LIMIT.KART`); resim silme bekleyen yazmayı bekler (sahipsiz dosya kalmaz); kayıttan dönerken bilinmeyen kart yalnız kendisi düşer.
- `main` birleştirildi; önbellek sürümü masa17.

## Yerelde deneme
- Sunucu yalnız test önyüklemesiyle: `PORT=4100 node -r ./test/preload.js server.js` (`npm start` canlı veritabanına bağlanır, kullanma).
- Kayıtsız giriş: test sunucusu `test:<ad>` belirteçlerini kabul eder. `http://localhost:4100` açıkken konsolda `localStorage.setItem('token', 'test:Ali')` → `/oda/genel/oyunlar/masa`. `osyalcin` adı yönetici (kilit/temizle düğmeleri). İkinci kişi için gizli pencere.
- Odaya girmeden araçlar (`python3 -m http.server 4200`, depo kökünden): `test/tools/masa.html` (çizim katmanı), `test/tools/masa-el.html` (gerçek masa arayüzü + sahte soket; el istakası ve kontroller).

## Verilen kararlar (bedeli yanında)
- Kapalı kart/deste açık destenin yakınına bırakılınca birleşmez, yalnız konur (gizlilik; spec, planın harfiyen metninden önce). Bedel: oyuncu önce çevirir.
- Başkasının eli tek bileşen `{ id:'el:'+sahip, tur:'el', sahip, adet }`; elden masaya konan kart yeni id alır ve listenin sonuna gider. Bedel: küçük yerleşim değişikliği.
- Gizlilik testleri anlık görüntüye ek olarak bilgi akışını da sınar (`test/masa-serbest.test.js`).
- Masa durumu `room.masa` yerine bağlayıcının kendi `oda → masa` haritasında (oda boşalınca da kalır). Davranış aynı.
- El istakası 3D değil HTML; oyun adları için `{tr,en}` yok, mevcut I18N sözlüğü kullanılır.
- "Yüksek" kalitede gerçek gölge haritası yerine ucuz sahte gölge katmanı; antialias bağlam kurulurken sabit. Bedel: gerekirse gölge haritasına geçilir.
- Aşama 0 ölçümü beklenmeden ilerlendi; kalite otomatik seçiliyor. Bedel: ölçümden sonra varsayılan yeniden ayarlanır.
- Fare: tekerlek yakınlaştırır (sezgisel ayrım), orta tuş sürükle döndürür, sağ tuş sürükle kaydırır (kıpırdamazsa menü). Bedel: bazı aygıtlar yanlış sınıflanabilir (bkz. açık risk).
- Kısayollar: rakamlar destenin üstünde o kadar kart çeker (kamera açıları `C`'ye taşındı); `K` karıştır, `H` ele al/çek, `A` desteye ekle, `R`/`Shift+R` zar(lar), `?` liste. Desteye bilerek eklenen kart destenin yüzünü alır (açık desteye eklenen herkese görünür). Shift+rakam da çeker (AZERTY).
- El istakası: tık yalnız seçer/kaldırır; oynamak sürükle, seçiliyken masaya tık (Alt: kapalı), desteye tık, Enter/Shift+Enter. Seçiliyken masadaki başka bir parçaya tık kartı oraya koyar (parçayı almaz).

## Ertelenen küçük konular
- Oynanabilirlik: yönetici olmayan masayı topluca temizleyemez (parça parça "Sil"); destede "Sil" onaysız; yatay telefonda sayfa içi masa ~180 px (Tam ekran önerilir); aynı jetonlar istakada tek tek durur (40+ parça iki sıra).
- Model: 1e9 kimlik sınırında elle bozulmuş kayıt.
- Sunucu: `tasi` konumu bırakılmadan kaydedilmez; `masa:ac`/`yonet` hız sınırsız; kapanan odanın boş satırı kalır; `surum` yeniden başlatmada sıfırlanır (istemci güvenmiyor); masa resimleri bellekte (oda başına en kötü ~60 MB); yenileme payında sunucu yeniden başlarsa el sahibinde kalır.
- Testler: kilit süpürmesi test edilmiyor; birkaç zayıf sıralama/koltuk testi.
- Çizim: başarısız doku yeniden denenmez; atlas hücre oranı; zar başlangıç pozu; kenarlarda üstüne gelme titremesi; tema rengi bir kez okunur (istaka atlası da); açık temada kart arkası kontrastı; `cizim.mjs` büyük; otomatik kalite tek ölçümle kaydedilir; kabul edilen "Düz görünüm" kaydedilmez; Firefox yakınlaştırma adımı ~3×; Windows orta tuş otomatik kaydırma.
- Kontroller: taşınan parça menüden silinince taşıma durumu temizlenmez; reddedilen koyma sonrası seçim kalkar; seçim yokken odaktaki el kartında Esc tuvale ulaşmaz; Android'de uzun bas + contextmenu çift menü.
