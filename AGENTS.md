# sesli-oda çalışma kuralları

## Canlı
- Canlı site https://agalar.app. `main`'e giren her commit yaklaşık bir dakikada yayına çıkar, sunucu yeniden başlar ve açık odalar sıfırlanır.
- `main`'e doğrudan push yok: iş `dev`'de yapılır, test edilir, pull request ile `main`'e girer.
- Bitmiş ve test edilmiş iş beklemeden birleştirilebilir. Kullanıcı o sırada bir odadaysa birleştirme, bekle.
- `npm start` ve `node server.js`, `.env` varsa canlı veritabanına bağlanır. Deneme için kullanma.

## Deneme ve test
- Test sunucusu: `PORT=4100 node -r ./test/preload.js server.js` (Supabase'e bağlanmaz, `.env` okumaz).
- Testler: `npm test`. Başsız Chrome'u hep `--mute-audio` ile aç.
- Ön yüz değişikliğini önce `dev` dalında, https://dev.agalar.app'te dene. Bu adres canlı veritabanını kullanır: açılan oda, yazılan mesaj ve kazanılan skor gerçektir.
- Sunucu değişiklikleri dev.agalar.app'te çalışmaz. Onları testlerle ve test sunucusuyla dene.

## Yazım
- Commit mesajları Türkçe. Arayüz metinlerinin İngilizcesi için README "Dil" bölümüne bak.
- Ayrıntı README'de: "Testler ve test sunucusu", "Katkı ve yayın", "Geliştirme akışı".
