## 0.1.6.19 erişim kurulumu

Firebase Console → Firestore Database → Kurallar bölümünde bu paketin firestore.rules dosyasını yayınla. Kuralları ve aynı sürümün web dosyalarını kendi projenin ilgili veritabanında birlikte kullan. ZIP ya da HTML yüklemek tek başına sunucunun kurallarını güncellemez.

Özel profil ve alt koleksiyonlar hesap sahibine aittir. Kişiler → Defterime kimler erişebilir? bölümünde diğer kişinin hesap kodunu girerek okuma izni ver. Karşılıklı erişim için iki kullanıcı da ayrı ayrı izin verir. Yetkili kişi ücret özetini, okuyucu kodlarını, gün ve ödeme belgelerini, içlerindeki not ve konumları okuyabilir. Ayrı fotoğraf, kart ve borç koleksiyonları sahibine özeldir. İzni kaldırmak sonraki sunucu okumalarını engeller. Önceden alınan kopyalar alıcıda kalabilir. Mutabakat ve yoklama bağlantılarını elinde bulunduranlar ilgili tek belgeye erişebilir.

Yayından sonra iki hesapla izin verme, kaldırma ve özel belgelerin erişim reddini kontrol et. Cihaz PIN’i ve sunucudaki hesap izni ayrı korumalardır.

**PIN.** Yeni kasalar dört hanelidir. Önceki altı haneli PIN mevcut özetiyle doğrulanır. Aynı hesabı kullanan cihazları yeni sürüme güncelledikten sonra yeni PIN belirleyin. Beş yanlış PIN girişinden sonra bu tarayıcıdaki ilgili hesap 30 saniye bekler. Sonraki hatalarda süre en çok beş dakikaya çıkar. Başarılı PIN girişi sayacı temizler.

**Biyometri.** Önce PIN ile girip Ayarlar → PIN kilidi bölümünde kayıt yap. Eski sürümde saklanan hesap kimliğinden bağımsız cihaz anahtarı yeniden kayıt gerektirir. Yeni kayıt her hesap için ayrı tutulur. Tarayıcı, cihaz onayının imzasını, tek kullanımlık istek değerini ve site adresini doğrular. Firestore erişim izinleri Firebase tarafından uygulanır.

## 2) Firebase App Check ekle (ÖNERİLİR, zorunlu değil)

Bu, botların/sahte kayıtların Firestore'una saldırmasını zorlaştıran ek bir
katman. Eklemesen de uygulama çalışmaya devam eder (kodda "anahtar boşsa
atla" diye ayarladım), ama eklersen daha güvenli olur.

**Adımlar:**
1. Firebase konsolu → sol menüden **App Check**
2. **Web app**'ini seç → **reCAPTCHA v3** sağlayıcısını seç → kayıt ol
3. Sana bir **site key** (uzun bir kod) verecek, onu kopyala
4. **firebase-config.js** dosyasını aç, şu satırı bul:
   ```js
   const RECAPTCHA_SITE_KEY = "BURAYA-RECAPTCHA-V3-SITE-KEY-YAPISTIR";
   ```
   Tırnakların arasına yapıştır.
5. Firebase konsolu → App Check → **Firestore** satırının yanında önce
   **Monitor** (izle) modunu seç, 1 gün bekle, App Check sekmesindeki
   grafikte gerçek kullanıcı isteklerinin reddedilmediğini gör.
6. Sorun yoksa **Enforce** (zorunlu kıl) yap. Enforce'u monitor'den önce
   yaparsan gerçek kullanıcılar da (App Check henüz doğrulanmadıysa)
   engellenebilir, o yüzden sırayla ilerle.

## 3) Content-Security-Policy (CSP) eklendi — TEST ETMEDEN GÜVENME

index.html'e sıkı bir CSP eklendi. Bu, kodun XSS ile başka bir siteye
veri göndermesini/script çalıştırmasını zorlaştırıyor. **AMA** ben bunu canlı
tarayıcıda çalıştırıp test edemiyorum — sadece kodu okuyup hangi adreslere
gittiğini tek tek çıkardım. **Yayınladıktan hemen sonra şunu yap:**

1. Uygulamayı telefon/bilgisayarda aç, **F12 → Console** (bilgisayarda) sekmesini aç
2. Uygulamada gezin: giriş yap, bir gün işle, haberlere bak, TV'yi aç, hava durumuna bak
3. Konsolda kırmızı **"Refused to connect/load..."** gibi bir CSP hatası görürsen,
   hatada geçen adresi index.html'deki `Content-Security-Policy` satırındaki
   `connect-src` (veya `img-src`/`script-src`) listesine ekle
4. Özellikle **kendi Cloudflare köprü adresini** (KOPRU-KURULUM.md'de kurduysan)
   `connect-src` listesine eklemen gerekebilir — ben senin adresini bilmiyorum,
   `https://*.workers.dev` genel deseni ekledim ama özel bir alan adı
   (custom domain) kullanıyorsan onu da elle eklemelisin.
5. İleride app.js'e yeni bir haber/video kaynağı (yeni bir "yedek sunucu")
   eklersen, CSP'deki `connect-src` listesine de eklemen lazım — yoksa o
   özellik CSP tarafından sessizce engellenir.

## 4) HTTPS, X-Frame-Options, Permissions-Policy — barındırma ayarı

Bunlar HTTP **başlığı (header)** ile ayarlanır, HTML dosyasına gömülemez
(CSP'nin aksine). Nereye yayınladığına göre değişir:

- **Firebase Hosting kullanıyorsan:** proje köküne bir `firebase.json` dosyası
  ekleyip `"headers"` bölümüne şunları yazabilirsin (Firebase dokümantasyonunda
  "Hosting → headers" ara). HTTPS zaten Firebase Hosting'de otomatik zorunlu.
- **Cloudflare Pages / Netlify kullanıyorsan:** bir `_headers` dosyası ekleyip
  içine `X-Frame-Options: DENY` ve `Permissions-Policy: geolocation=(self), camera=(), microphone=()`
  gibi satırlar yazabilirsin. HTTPS otomatik.
- **GitHub Pages kullanıyorsan:** ⚠️ özel header eklemeye izin vermiyor.
  HTTPS otomatik zorunlu (iyi haber), ama X-Frame-Options/Permissions-Policy
  gibi başlıkları koyamazsın. Bunu istiyorsan Cloudflare Pages'e geçmen gerekir.

Bana hangi platforma yayınladığını söylersen, o platforma özel dosyayı
(`firebase.json` ya da `_headers`) hazırlarım.

## 5) Giriş denemesi sınırı ve güvenlik logları — zaten Firebase'de var

- **Giriş denemesi sınırlama:** Firebase Authentication, aynı hesaba art arda
  yanlış şifre girilmesini kendi tarafında zaten sınırlıyor/geciktiriyor
  (Google'ın kendi altyapı seviyesi koruması). Ek bir şey yapmana gerek yok.
- **Güvenlik logları:** Firebase konsolu → **Authentication → Users** sekmesinde
  son giriş zamanlarını görebilirsin. Daha detaylı erişim logları (kim hangi
  belgeyi ne zaman okudu) istiyorsan, Google Cloud Console → **Audit Logs**
  bölümünden Firestore için "Data Access" loglarını açman gerekir — bu Blaze
  (ücretli) plana geçiş ve GCP tarafında ayrı bir ayar ister, kodla yapılmaz.


- **Rate limit / DDoS:** Firebase, App Check + Cloud Firestore'un kendi
  altyapı seviyesinde abuse koruması var. Gerçek "X istek/dakika" sınırı
  istiyorsan bu, sunucu tarafı kod (Cloud Functions) gerektirir — şu an bu
  proje sadece istemci + Firestore, sunucu kodu yok. İstersen ayrı bir
  oturumda Cloud Functions ekleyip bunu kurabiliriz (Blaze planına geçiş
  gerektirir, küçük bir maliyeti olur).
- **Firestore indeksleri:** Kodundaki tüm sorgular tek alan üzerinde aralık
  sorgusu — Firebase'in otomatik indeksleri yeterli, composite index
  oluşturman gerekmiyor.
- **Offline veri çakışması:** `enablePersistence` zaten açık, Firestore
  kendi "son yazan kazanır" (last-write-wins) mantığıyla senkronize ediyor,
  ek bir şey yapmana gerek yok.

## index.html içindeki satır içi açılış scripti

index.html içinde tek bir satır içi script var (açılış ekranı). CSP, bu scripti içeriğinin SHA-256 özetiyle tanır (`script-src` içindeki `'sha256-...'` değeri). Bu scriptin içine tek bir harf bile eklenirse özet uyuşmaz ve tarayıcı scripti engeller. Düzenlersen yeni özeti hesaplayıp CSP satırına yazman gerekir. Bunu yapamıyorsan scripte dokunma.

Bir şey ters giderse sabitler.js sonundaki güvenlik ağı 4,5 saniye sonra giriş ekranını yine de açar, yani uygulama kilitli kalmaz.
