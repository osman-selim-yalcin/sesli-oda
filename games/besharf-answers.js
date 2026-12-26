// Beş Harf: günün kelimeleri, karışık sırada (her gün sıradaki). Yalnız sunucuda durur; istemciye gitmez.
// Kaynak: TDK sözlük listesi ile Türkçe altyazı sıklık listesinin kesişimi, sık kullanılanlar; kaba, özel ad ve çekimli
// biçimler elle ayıklandı. Hepsi public/besharf-words.js listesinde de var.
// Kelimeler eksiz olmalı (karga, elmas, parça): çekim eki ya da açıkça görülen yapım eki alanlar (bağlı, çözüm) ve öyle
// okunanlar (parka) eklenmez. Sprey gibi yabancılığı belli olanlar da (stres, proje) eklenmez;
// gündelik eşya adları (balon, pizza) kalır. İlk 29 kelime (28 Kasım - 26 Aralık 2026) bu kuraldan önce oynandı;
// sıra kaymasın diye durur.
module.exports = `
seçim nemli kelle kabul drama sinek öğlen azılı lütuf başka hızla alkol olmaz flora ziyan özlem
böyle kömür üzücü beter kopya huylu anons sprey havlu reşit küçük rahip parka erken yanıt tütün
ucube duvar kalça yedek bazen gizem tabak kadim detay biraz çerez mevki buhar yaban tamam karın
yalan ishal zalim gafil yulaf garaj boğaz fakir maruz hakan zaman tabip gövde amber kuşku cihaz
tarih cılız basil gölge sinsi ıslah kütle tuzak macar kondu kuruş kayıt anlam ekran talih gönül
kabin tekne revir keder asker korna miras kavga sıfır nüfus ilham kılıç aşırı dahil kubbe sahte
çadır eylül işgal cazip fişek araba şimdi tatil vücut kablo basit akşam damla rehin sığır hazır
zihin tilki düğüm bavul tavuk yelek yahut çatal somut sürat fener zarar karga kadeh kahve erzak
tablo bebek üstat cüret kusur robot erkek çekiç hüküm kazan hindi çetin firar gurur kulak değil
cadde yunus enkaz direk yirmi komşu zafer tayfa kadın büyük taksi kader engin mevzu vakum veriş
sıcak şahin kuzey astım kanca serin pamuk gayet ahşap panda şöyle masaj peruk uğraş kaset nutuk
komik ikram hasar mesai albüm paket terzi metin yüzük helal bugün acaba mesut galip konuk ciddi
nokta mekik mısır cümle liman talim bariz güveç velet rakun hamle keşiş temel şubat fayda çeşit
ihmal sebze kıyak sağır kabil kabuk temiz ihlal kitap manga ihbar müzik ıssız hücum tören yosun
damat resim mazur hukuk ceket azize bücür balon haber yaver yamuk dosya çorba çanta çünkü fırın
bahis peşin günah ergen hangi yarın kabir telaş sepet idrak salam fakat evlat sirke horoz pazar
hapis kanal ejder sınıf şarap anket sivri gitar demir köfte şirin seyir murat milli daire maske
aslan pembe vahşi tıbbi esmer rakam makul garip tenis zaten iplik kasık köprü hanım motor acele
koyun iksir ortam sıçan itaat kürek gerek kayıp terfi çukur kuduz hayal hasta zehir haşin acemi
çorak sahne reçel posta kulüp satır ithal saray banyo lazım kakao kütük sanat poşet nakil miyav
ısrar çubuk bahar tavan yılan nefis damar dümen sivil sebep lakin hücre böcek sayfa rekor tahta
pençe dolar salim kısmi ahlak taşra çevre sadık davet katır karar takas boyut çamur yazık kaşık
israf sakız genel şoför evrak engel selam yenge temas atlet çörek halka kumaş kasap goril ladin
ispat takip şehir havan lamba cephe desen ödünç dayak idari ender vasat kukla merak mermi adres
zerre emlak çelik bambu hekim ilave teker kısır savaş sihir biber makas soğuk taraf nasıl hafif
sefer borsa tarla kızıl meğer taviz narin yasak duman güneş nehir tüfek öksüz şahsi burun orman
tokat roman bıyık keşke sonuç güven sakat nisan denge nöbet şükür sahip vergi cisim şilin cahil
insan litre cemre besin müdür sefil vahim halim yürek aşağı arıza göğüs mayıs alarm kaygı limon
mahal sabun sahil siyah özgür alçak solak atlas parti metre hesap doğru banka niçin keman halat
iklim evvel kilit yiğit saman model çilek radyo cemal beleş niyet akrep kasım ancak asabi torun
bayan kimya armut canlı rahat ahbap çabuk meşru börek şahit pasta pompa kimse güreş vakıf ötürü
kemal kanat nabız neyse zarif gıcır kibar mizah tavır konut yavaş hüzün şehit kuşak falan liste
madem kadir yemin hamam dünya refah zirve davul kafes nesne hayır jilet çifte memur gerçi balta
boyun sanal kibir bedel kemer kısım serçe düzen beyan vites keşif tuğla bayat şekil barut keyif
sabah kendi elbet fiyat fıkra hafta titiz iflas harap havuç tuhaf çoban haraç fikir kiraz aşina
devir sergi gazoz kayın hitap sabit vakit omlet şahıs diğer hisse şapka sinir zebra kanun yarım
üstün çocuk hatta hayli yarış varis iddia ceviz somon pilot belki hasat kucak pilav kuzen sakin
yeşil yoğun oğlan topal nazik tipik baraj mühür mimar palto bütün tarım marka dergi melek mühim
hadım malik masum kemik tabur mumya kaide mesaj kazak nakit gübre eyvah dolap enfes soğan perde
yetim torba karış malum casus ifade nesil elmas forma yankı tamir talep bilek çorap tıpkı örgüt
yasal görev şafak alaka diyet idman tabii şayan üçgen dokuz şeref bahçe hariç tahıl madde üzere
hakem beyin hemen ileri lüzum deniz buçuk sedye pizza silah maden terim köpek köpük karşı layık
safra zemin birey sapan altın sonra sınır düzey bacak roket balık gümüş kadar beyaz dalga turşu
darbe isyan bıçak devre fırça geyik bakır çevik havuz mayın güzel bütçe hedef salon tesis fidye
şeker kalıp tıraş tayin şayet masal teyit tohum düğün ortak hayat hatun sakar belge dudak vagon
değer düdük kumar kefil polis diken ciğer itham nefes barış temin lakap alkış hamur bomba metal
tövbe çakıl sabır fazla güney siper kitle kolye çakal takla şarkı eksik talan cesur geniş göbek
vekil kapak kalem tarif teyze surat şüphe devam papel mezun kovan küvet batıl kanıt ördek minik
ücret badem sınav ıslık kurye şerit beden arazi yavru şınav leziz hurda çuval kural aylak henüz
kenar piliç çiçek kargo cevap kılık ıslak plaka kolay nişan nahoş nezle sokak telif kutup bağış
rakip bulut zorba parça kazık bilet medya kaşar nihai evren tünel cimri örnek bakir etraf zayıf
artık sekiz havai uzman şifre sanki huzur domuz hödük filan delil ampul maddi nadir dikey meyve
utanç vatan kabak beton melez sakal evrim irade derin
`.trim().split(/\s+/);
