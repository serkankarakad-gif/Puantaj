# Puantaj Defterim 0.1.6.37 yayın kontrolü

## Tarayıcıda kontrol edilenler

Yerel denemelerde örnek hesaplar ve taklit servis yanıtları kullanıldı. 21 ekranın açılışı, PIN doğrulama, hareket ayarı, yağış sırasında yazma, fiş ve dekont işlemleri, tahsilat, yıl değişimi ve geç gelen yanıtlar kontrol edildi. Ay geçişi örneğinde 30 Kasım yevmiyesi Aralık PDF’ine girmedi.

## Cihazda doğrulanacaklar

- Android ve iPhone’da uzun süreli akıcılığı, pil tüketimini, ekran kilidinden dönüşü ve klavyeyi kontrol et.
- Gerçek GPS, mikrofon, hareket sensörü ve WhatsApp'a PDF teslimini cihazda dene.
- Ayrı bir test hesabında bağlantıyı kesip geri getirerek kayıt işlemlerini ve iki cihaz çakışmasını kontrol et.

## Paket

- ZIP’in kökünde özgün adlarıyla 20 dosya bulunmalı. `index.html`, `app.js`, `sw.js` ve diğer dosyalar aynı klasörde olmalı.
- GitHub Pages’in kullandığı yayın klasöründe yeni dosyaları birlikte yükle.
- Eski sürüm açıkken hazır sürümü ertele, formunu tamamla ve ardından yükle. Ayarlar’daki sürümü kontrol et.

## Gerçek cihazda yayın doğrulaması

- Her iki hesapla kendi cihazında giriş yap. Mevcut PIN’i, kayıtlarını ve bekleyen yerel işlemleri kontrol et.
- Cihaz destekliyorsa PIN ile giriş yaptıktan sonra biyometrik kilidi yeniden tanıt ve kapatıp açarak dene.
- Telefonun sol kenarından menüyü sürükle. Bir günü aç, ücretini ve kayıt notunu kontrol et.
- Maaşlar’dan geçmiş bir aya gir. Başka ayda girilip bu aya sayılan avansın seçilen ayın raporunda göründüğünü kontrol et.
- Bir raporu PDF olarak telefondaki paylaşım ekranından gönder.
- Kullandığın özelliklere göre mutabakat ve yoklama bağlantılarını, bildirim izinlerini ve dış yayın köprüsünü kendi cihazlarında dene.

Tarayıcı denemelerinde örnek kayıtlar kullanıldı. Gerçek hesaplar ve telefonların bildirim, biyometri ve paylaşım izinleri cihaz üzerinde kontrol edilir.

## 0.1.6.27 - 0.1.6.30 ek kontroller

- Güncellenen firestore.rules dosyasını Firebase Konsolu → Firestore Database → Kurallar bölümüne yapıştırıp Yayınla. Dosya yüklemek tek başına kuralları değiştirmez.
- İki hesapla dene: birinde kayıt gir, ötekinden göremediğini doğrula.
- Bir mutabakat bağlantısı oluştur, onaylat, ardından işçi hesabından belgeyi silmeyi dene. Onaylanmış belge silinememeli. Onaylanmamış belge hâlâ silinebilmeli.
- Asistana "bugün çalıştım" ya da "bugün yarım" de. Gün penceresi açılmalı (sesli komut düzeltmesi).
- Haber, TV ve video bağlantılarının yeni sekmede açıldığını kontrol et.
- Ana ekrandaki hareket listesinde şantiye adı özel karakter içerse bile düz yazı olarak görünmeli.
- Rakam doğrulaması: yayından önce ve sonra aynı ayın hakediş, alınan ve kalan tutarı aynı olmalı. Bu sürüm FIFO ve ödeme hesabına dokunmaz.
- Ölü kod temizliği sonrası: giriş yap, bir gün işle, Maaşlar ve PDF ekranını aç, ana ekrandaki gizli mod (göz simgesi) tutarları gizliyor mu bak. Beklenen: hiçbir fark yok.
- Açılış: uygulamayı kapatıp aç. Yaklaşık 1 saniye marka ve ince çizgi görünmeli, sonra giriş ekranı gelmeli. Açık ve koyu temada yazı okunmalı.
- Giriş ekranında e-posta, şifre, Şifremi unuttum ve PIN akışlarını dene. Hepsi eskisi gibi çalışmalı.
- Bir mutabakat ya da yoklama bağlantısını aç. Açılış hiç görünmeden doğrudan sayfa gelmeli.
- Hava bulutları: telefonda Ayarlar, Erişilebilirlik bölümünde "animasyonları kaldır" kapalıyken üst bölümde bulutlar soldan sağa kaymalı ve dikey çizgi görünmemeli.
- Kar yağışı (ya da hava efektini zorlayıp) ekran yenileme hızı yüksek bir telefonda izle: taneler akıcı inmeli. Zayıf telefonda eskisi gibi hafif kalması normaldir.
- Üst çubuktaki konum adında il, ilçe, köy ve mahalle (varsa mevki) görünmeli. Küçük bir köyde köy adı çıkmıyorsa servis o köyü bilmiyor olabilir; bu bir hata değildir.
- KVKK taslağındaki BigDataCloud ve OpenStreetMap ifadesini aydınlatma metnine taşı, yayından önce hukuk danışmanına göster.

## 0.1.6.32 için yapılan kontroller

- Mobil boyutta örnek hesapla 21 menü ekranı açıldı. Gün işleme, yarım gün, mesai ve aynı günün tekrar kaydedilmesi kontrol edildi.
- Bir tam gün ve sıfır mesai için haftalık kazanç 2.500 ₺ çıktı. Aralık PDF’si üretilip metni okundu. 1 Aralık kaydı yer aldı, 30 Kasım kaydı Kasım’a ait kaldı.
- Şubat’tan geçerli zam senaryosunda Ocak hakedişi 70.000 ₺ kaldı. FIFO örneğinde ilk açık ay Şubat olarak bulundu.
- Tutarın sıfırdan yükselmesi, hareket sürerken gizlenmesi, negatif bakiye ve azaltılmış hareket tercihi kontrol edildi. Yağmur ve kar altında gün formuna yazıldı.
- Konum servisi yanıt vermediğinde ikinci adres kaynağı örnek ilçe ve mahalleyi getirdi. Konum izninin reddedilmesi ve saatlik yağış olasılığında sıfır ile eksik değer ayrı ayrı denendi.
- Kullanım dışı adaylar için JavaScript çağrıları, HTML olayları ve CSS sınıflarının uygulama tarafından eklenmesi tarandı. Köprüde yönlendirme, HTTP yöntemi ve yanıt boyutu kısıtları yerel testte kontrol edildi.
- Bu kontroller örnek kayıtlar ve denetimli servis yanıtlarıyla yapıldı. Gerçek telefonun GPS alıcısı, WhatsApp’a fiziksel cihazda dosya teslimi ve yayındaki Firebase izinleri ayrıca cihaz ve dağıtım ortamı gerektirir.

## 0.1.6.33 doğrulaması

- Aralık açıkken Kasım maaş PDF’si hazırlandı. Seçici beklerken takvim Aralık’ta kaldı. Seçici açıkken Şubat’a geçildiğinde kapanışta Şubat korundu. PDF’nin metninden Kasım kaydı ve Aralık kaydının dışarıda kaldığı doğrulandı.
- Tarayıcı yeni dokunuş istediğinde hazır dosya ikinci dokunuşla paylaşıldı. Dosya paylaşımı desteklenmediğinde PDF indirildi.
- İki mantıksal çekirdeği bildiren mobil tarayıcı benzetiminde, kontrollü iki saniyede her yağış için 125 yerine 42 kare çizildi. Kare başına 57 damla ve 110 kar tanesi korundu. Yağış durunca çizim de durdu. Bu bir cihaz FPS ölçümü değildir.
- 21 menü görünümü, haftalık kazanç, ay sınırındaki PDF, FIFO sırası, yazarken yağış, ZIP önbellek yükseltmesi ve tek dosyanın açılışı sınandı.

## 0.1.6.34 doğrulaması

- İki ay sorgusu ters sırada tamamlandığında son seçilen gün ve takvim ayı korundu. Başarısız okumada form kapalı kaldı, yeniden denemede kayıtlı gün notu geri geldi.
- Masraf okuması hata verdiğinde PDF paylaşımı bekledi. Aynı önizlemeden yeniden denenince dinleyici bağlandı ve doğru ayın PDF’si hazırlandı.
- Önceki ay açıkken günlük asistan komutu ve mevcut gün kaydının korunması denendi. İzin hakkı sorusu ile izinli gün kaydı ayrıştırıldı.
- Tek dosya 320 ve 1280 piksel genişlikte açıldı. 33’ten 34’e kurulumda tarayıcıdaki yerel kontrol kaydı korundu.

İki cihazda aynı günü aç. Birinden kaydettikten sonra diğerinde kaydetme ve silmeyi dene. Ardından fotoğrafı değiştirip geri al ve eski fotoğrafı kontrol et.
