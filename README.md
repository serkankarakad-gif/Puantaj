# Puantaj Defterim

**Sürüm 0.1.6.37** · Telefon ve masaüstü tarayıcıda çalışan şantiye puantaj defteri.

## 0.1.6.37 güncellemesi

PIN halkaları girilen rakamı gizler. Kasa açılmadan hava konumu istenmez. Hareketi azalt tercihi açılışta, kasada, hava efektlerinde ve tutar sayaçlarında uygulanır. Ekrandan çıkıldığında mikrofon ve oyun döngüleri durur.

Gün kaydı için fotoğrafın ve konumun hazırlanmasını bekle. Masraf, ödeme veya beklenen ödeme silinirken ve geri alınırken sunucudaki kayıt kontrol edilir. Bu işlemler ve beklenen ödemeyi tahsil etme internet bağlantısı gerektirir. Yıllık ödeme verisi okunamazsa rapor durur. Bağlantı geri geldiğinde yeniden dene.

Bu sürüm FIFO sırasını, ücret hesaplarını, Firebase ayarlarını ve erişim kurallarını korur. Yayın için ZIP dosyasının kök dizinini kullan. Dosyayı doğrudan telefondan açtığında bazı tarayıcı izinleri çalışmayabilir. Tüm özellikleri HTTPS üzerinden kontrol et.

## 0.1.6.36 güncellemesi

Ana ekranda yağmur damlaları, iki hızda geçen bulutlar ve rüzgârla dönen kar kristalleri bulunur. Şirket hesabı ve haftalık kazanç sayaçları aynı çizim döngüsünü paylaşır.

## 0.1.6.35 güncellemesi

Gün kaydını sunucuya işlemek için bağlantı gerekir. Açık form eskiyse gün kaydını yeniden açarak not ve sayı taslağını karşılaştırabilirsin. Yeni seçilen fotoğraf yalnızca açık formda tutulur.

## 0.1.6.34 güncellemesi

Gün arama, iş detayı ve haftalık çizelge aynı tarih açma yolunu kullanır. Aylık PDF önizlemesi, başarısız bir ay okumasını aynı pencereden yeniden başlatabilir.

## 0.1.6.33 güncellemesi

Maaşlar ekranından önceki bir ayın raporunu paylaşırken açık takvim kendi ayında kalır. Düşük performans kademelerinde yağmur ve kar çizimlerinin aralığı otomatik ayarlanır.

## 0.1.6.32 güncellemesi

Maaş detayını açtığında sayaç o ayın hesaplanan bakiyesine kadar ilerler. Göz simgesine dokunduğunda devam eden sayma işlemi de durur. Ana ekranda hava verisine göre cam damlaları, kar kristalleri, hareketli bulutlar ve fırtına efektleri görünür. Konum adında adres servisinden alınabilen il, ilçe, köy ve mahalle yer alır. Sürümün yerel testleri YAYIN-KONTROL-LISTESI.md dosyasındadır.

## Puantajı kullanma

Puantaj’da **Hafta** seçeneği seçili ayın günlerini pazartesiden pazara sıralar. Güne dokunarak not, şantiye ve mesai girebilirsin. Tamamlanmamış metin ve sayısal alanlar aynı hesapta ve cihazda taslak olarak geri gelir. Taslağı silmek için o günü açıp **Taslağı sil** düğmesine dokun.

**PDF** düğmesiyle tüm ayı, ilk 15 günü veya 16’sından ay sonuna kadar olan dönemi seç. Hakediş, alınan, varsa masraf alacağı ve kalan tutarı kontrol edip çizelgeyi açabilir, yazdırabilir veya dosyayı paylaşabilirsin.

## GitHub Pages’e yükleme

ZIP’i aç. İçindeki 20 dosyayı mevcut sitenin yayın klasörüne birlikte yükle. Bu klasörde doğrudan `index.html` bulunmalı. Mevcut site adresini kullanmak, aynı tarayıcıdaki cihaz ayarlarını ve kayıtlı oturumu korur. Yayını HTTPS üzerinden aç. Android Chrome’da tarayıcı menüsündeki uygulamayı yükleme veya ana ekrana ekleme seçeneğini kullanabilirsin.

Bu teslim web uygulamasıdır. Android APK üretiyorsan sürüm ve imza bilgileri için VERSIYONLAMA.md dosyasına bak.

## İlk giriş

E-postan ve parolanla giriş yap. Açık bir hesap algılandığında hesabı seçerek PIN adımına geç. Yeni hesap oluştururken dört haneli PIN seç ve kasa ekranında doğrula. Eski altı haneli PIN kayıtları, altı halkalı kadranla açılır. Günlük ücret ve mesai ücretini Ayarlar’dan düzenle. Önceden kullandığın PIN kasası ve mevcut kayıtlar aynı kullanıcıya aittir.

## Kartlarım ve şantiye havası

Kredi kartlarım bölümünde bankanı elle seçebilir veya ilk 6 ya da 8 haneden öneri alabilirsin. Bankayı ve kart adını kontrol et. İstersen kartı ayırt etmek için son dört haneyi ekle. Karta dokunarak arka yüzünde borcu görebilirsin. Kayıtlı karttan ödeme işlemek için internet bağlantısı gerekir. Kart ödemeleri puantaj avanslarından bağımsızdır.

Ana ekrandaki haftalık tutar pazartesiden bugüne işlenen kazançları toplar. Hava menüsünde konum ve saatlik tahmin görünür. Ekran efekti telefonun ya da elle seçilen Türkiye konumunun içinde bulunulan saatine uyar. GPS beklenirken uygulama başka bir şehir seçmez.

Yağmur ve kar, dokunmaları engellemeyen şeffaf katmanda gösterilir. 0.1.6.24 sürümüne göre damla yoğunluğu yaklaşık %25 artırılmıştır. Kar yoğunluğu korunmuştur. Hava Durumu ekranından yağmur ve gök gürültüsü sesi açılabilir. GPS adres ayrıntısı, hizmetin bildirdiği il, ilçe ve yerleşim bilgisini gösterir. Uygun cihazda yağmur cam efektiyle çizilir. Yazma ve kaydırma sırasında saniyede çizilen kare sayısı otomatik olarak azalır.

Hava panelindeki yüzdeler Open-Meteo saatlik yağış olasılığıdır. 11.00–12.00 aralığı 12.00 damgalı olasılığı kullanır. Yağış yoğunluğunu olasılık belirlemez. Cihaz verileri sunucuya gönderilmeden çizim ayrıntısı yerel olarak ayarlanır.

## Günlük kullanım

| Bölüm | Ne yapabilirsin? |
| --- | --- |
| Ana ekran | Şirket hesabındaki alacağı, avans hareketlerini ve haftalık çizelgeyi aç. Hazır olduğunda kişisel hesap kartına kaydır. |
| Puantaj | Takvimden gün seç. Çalışma durumunu, notu, şantiyeyi ve mesaiyi kaydet. Günlük yoklama veya aylık mutabakat bağlantısı oluştur. |
| Para ve hesap | Ödeme, avans, kesinti, iş masrafı, borç ve kart kayıtlarını yönet. Maaşlar’da ayı seç ve dönem dökümünü incele. |
| İş ve ekip | İşe giriş ve çıkışları, ekip yoklamasını, proje planlarını, kişileri ve notları aç. |
| Araçlar ve ayarlar | Kategoriden seç veya başlığa göre ara. Şantiye araçlarına, ücretlere, belgelere, cihaz kilidine, yedeklemeye ve bildirimlere ulaş. |
| Gündem | Haberleri, yayın rehberini ve videoları aç. Bu bölümler yayıncıların internet hizmetlerini kullanır. |

Üç çizgi sol üsttedir. Sol kenardan sağa sürükleyerek menüyü aç, menüyü sola sürükleyerek kapat. Menü açıkken klavyede Escape de kapatır. Üstteki büyüteç, favorileri olan hızlı erişim ekranını açar.

## Raporlar

Aylık çizelgede **PDF** ile tüm ayı veya yarım ayı yazdırabilirsin. PDF paylaşma işlemi seçilebilir metin ve gömülü Türkçe yazı tipi içeren bir dosya üretir. İş raporu, masraf, yıllık özet ve kişisel hesap dekontlarını kendi bölümlerinden aç. Paylaşım seçenekleri tarayıcı ve işletim sistemine bağlıdır.

Ödemenin sayıldığı ay `aitAy` alanından gelir. Örneğin Kasım’da alınıp Ekim’e sayılan avans Ekim’in ödeme dökümünde görünür. Belgelerin hesapları kayıtların ortak hesaplama işlevlerinden gelir.

## Kilit ve veri erişimi

PIN bu cihazdaki uygulama kilididir. Firestore erişimini Firebase Authentication ile projede yayınlanmış kurallar belirler. Ekip erişimi için firestore.rules dosyasını yayınla ve Kişiler ekranında izin ver. Ayrıntılar GUVENLIK-KURULUM.md dosyasında.

Biyometri kullandıysan bu sürümde PIN ile giriş yaptıktan sonra Ayarlar → PIN kilidi bölümünden cihazını hesabına yeniden tanıt. Kayıt, cihaz doğrulayıcısının desteklediği tarayıcılarda yapılabilir. Dokümanlar ve yapılandırma GUVENLIK-KURULUM.md dosyasındadır.

## Güncelleme ve çevrimdışı kullanım

Hazır sürümü daha sonra yüklemeyi seçebilirsin. Açık formunu kaydettikten sonra güncellemeyi yükle. Kurulumu tamamlanan sürüm uygulama dosyalarını ve PDF bileşenlerini cihazda tutar. İlk hesap girişi, yeni veri okumaları ve dış hizmetler internet bağlantısı gerektirebilir. PDF’in çevrimdışı içeriği cihazda erişilebilen kayıtlara bağlıdır.

KOPRU-KURULUM.md, dış yayın bağlantılarının isteğe bağlı köprüsünü anlatır. KVKK-VE-GIZLILIK.md gizlilik belgelerinin proje taslağıdır. Geçmiş değişiklikler CHANGELOG.md içinde yer alır.

## 0.1.6.31 hava durumu ve test notu

“Şu an” simgesi, metni ve yağış animasyonu aynı güncel Open-Meteo verisine dayanır. Saatlik tahmin ayrı kalır. Cihazın Hava Durumu uygulaması farklı sağlayıcı kullanıyorsa sonuçlar birebir aynı olmayabilir. Model verisi gerçek bir yerel sensör gözlemi değildir. Konuma dokunarak uygulamanın hangi yeri kullandığına, tam ekran hava panelinden de veri saatine bakabilirsin.

Yağış normal modda tarayıcının ekran yenilemesine göre çizilir; düşük performansta çizim yükü azaltılır. Gerçek 120 FPS cihazın ekranına, güç ayarına ve tarayıcısına bağlıdır. 60/90/120 Hz kare aralıkları sentetik olarak denendi; fiziksel Android veya WebView’da 120 FPS ölçülmedi.

Yerel tarayıcı testi güncel kar ve açık saatlik tahminin çelişmesini, manuel konum seçimini, geri tuşunu, giriş/PIN ekranını örnek verilerle ve 30 → 31 çevrimdışı sürüm geçişini kapsadı. Canlı Firebase’e bağlanılmadı veya veri yazılmadı.

## PDF bileşenleri

jsPDF 4.2.1 ve jsPDF-AutoTable 5.0.9 aynı paketteki kalın PDF yazı tipi dosyasının sonunda yer alır. Dağıtımın lisans metinleri aşağıdadır.

Copyright
(c) 2010-2025 James Hall, https://github.com/MrRio/jsPDF
(c) 2015-2025 yWorks GmbH, https://www.yworks.com/

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


The MIT License (MIT)

Copyright (c) 2014 Simon Bengtsson, https://github.com/simonbengtsson/jspdf-autotable

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
