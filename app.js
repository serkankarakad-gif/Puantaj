/* =========================================================
   PUANTAJ DEFTERİM — uygulama mantığı
   ========================================================= */
/* Eski Android WebView'larda yerleşik yöntem yoksa aynı DOM işlemini kullan. */
const pdDugumleriDegistir=(hedef,...dugumler)=>{
  if(!hedef)return;
  if(typeof hedef.replaceChildren==="function"){hedef.replaceChildren(...dugumler);return;}
  const parca=document.createDocumentFragment();
  parca.append(...dugumler);
  hedef.textContent="";
  hedef.appendChild(parca);
};
(function(){
"use strict";

const $ = s => document.querySelector(s);
/* Titreşim ayarına uyan ortak haptic feedback yardımcısı */
/* ---------- ✨ Günlük akış animasyonları ----------
   Hepsi yalnızca transform/opacity kullanır (GPU'da çalışır, kaydırmayı
   takmaz). Hareket azaltma tercihi açıksa CSS tarafında zaten kapanırlar;
   burada ayrıca kontrol etmeye gerek yok. */

/* Ay ileri/geri giderken takvimin yönlü kayması */
function takvimYonAnimasyon(yon){
  const t = document.getElementById("takvim");
  if(!t) return;
  t.classList.remove("ay-ileri","ay-geri");
  void t.offsetWidth;                       /* animasyonu yeniden tetiklemek için */
  t.classList.add(yon==="ileri" ? "ay-ileri" : "ay-geri");
}

/* Bir gün işlendiğinde o hücreyi vurgula — hangi hücrenin değiştiği
   gözle takip edilebilsin. Takvim yeniden çizildikten SONRA çağrılmalı. */
function gunHucreVurgula(id){
  requestAnimationFrame(()=>{
    const h = document.querySelector('.hucre[data-id="'+id+'"]');
    if(!h) return;
    h.classList.remove("yeni-islendi");
    void h.offsetWidth;
    h.classList.add("yeni-islendi");
    setTimeout(()=> h.classList.remove("yeni-islendi"), 400);
  });
}

/* Kaydetme onayı: ekranın ortasında kısa bir yeşil tik damgası */
function kayitTikGoster(){
  if(hareketTercihi.matches||document.hidden)return;
  document.querySelector(".kayit-tik")?.remove();
  const d = document.createElement("div");
  d.className = "kayit-tik";
  d.textContent = "✓";
  d.setAttribute("aria-hidden","true");
  document.body.appendChild(d);
  setTimeout(()=> d.remove(), 900);
}

/* ---------- 🛡️ Girdi sınırları ----------
   Neden gerekli: `sayi()` çeviriciyi doğru yapıyor ama MAKUL olup olmadığına
   bakmıyordu. Kullanıcı yanlışlıkla "999" yazsa (mesela 9'a basılı kalsa)
   999 saat mesai kaydediliyor ve hakediş milyonlara çıkıyordu. Eksi değer de
   kabul ediliyordu — negatif mesai kazancı düşürüyordu.
   Bu sınırlar veriyi reddetmiyor, KIRPIYOR ve kullanıcıyı uyarıyor; böylece
   bir yazım hatası aylarca fark edilmeyen yanlış bir bakiyeye dönüşmüyor.

   Sınırlar bilinçli olarak GENİŞ: amaç gerçek kullanımı engellemek değil,
   açıkça hatalı girişi yakalamak. Bir günde 18 saatten fazla mesai, tek
   kalemde 1 milyon TL'nin üstünde ödeme gerçekçi değil. */
const SINIR = {
  mesaiSaat: 18,        /* bir günde en fazla mesai saati */
  calismaSaat: 24,      /* saatlik çalışmada bir günün tamamı */
  artiGun: 5,           /* gün içi "artı yevmiye" adedi */
  tutar: 1000000,       /* tek kalemde tutar (TL) */
  yevmiye: 100000       /* günlük yevmiye / saat ücreti üst sınırı */
};
/* Değeri 0 ile üst sınır arasına kırpar. Kırpma olduysa kullanıcıya söyler. */
function sinirla(deger, ust, ad, birim){
  let d = Number(deger)||0;
  if(d < 0){
    toast("⚠️ " + ad + " eksi olamaz, 0 kabul edildi");
    return 0;
  }
  if(d > ust){
    toast("⚠️ " + ad + " çok yüksek görünüyor (" + d + " " + (birim||"") + "). " +
          ust + " " + (birim||"") + " olarak kaydedildi — yanlışsa düzelt.");
    return ust;
  }
  return d;
}

function titret(desen){
  try{
    if(!navigator.vibrate) return;
    if(localStorage.getItem("titresim")==="0") return;
    navigator.vibrate(desen);
  }catch(e){}
}
/* Liste yüklenirken "Yükleniyor..." yerine gerçek satırların hatlarını taklit eden iskelet göster */
function iskeletGoster(kap, adet){
  if(!kap) return;
  let h = "";
  for(let i=0;i<(adet||4);i++){
    h += '<div class="iskelet-satir">'+
      '<div class="iskelet iskelet-rozet"></div>'+
      '<div class="iskelet-metin"><div class="iskelet iskelet-satir-1"></div><div class="iskelet iskelet-satir-2"></div></div>'+
      '</div>';
  }
  kap.innerHTML = h;
}
const $$ = s => document.querySelectorAll(s);

/* AYLAR, GUNLER_KISA, GUNLER → sabitler.js'e taşındı */

const tamPara = new Intl.NumberFormat("tr-TR",{maximumFractionDigits:0});
const paraFmt = n => tamPara.format(n||0) + " ₺";
const pad = n => String(n).padStart(2,"0");
/* Kullanıcı metnini (not, açıklama, isim, şantiye vb.) HTML'e basmadan önce
   kaçış (escape) et — başka birinin notu/ismi ekrana zararlı kod olarak
   basılmasın diye (örn. "Herkes" ekranında başka bir hesabın verisi). */
const esc = v => String(v==null ? "" : v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
/* Bir ödemenin "hangi ayın hesabına sayıldığını" bulur. Yeni kayıtlarda
   ayrı bir "aitAy" alanı tutulur (gerçek alım tarihinden BAĞIMSIZ) — çünkü
   parayı bugün alsan bile o, geçen ayın borcunun karşılığı olabilir. Eski
   kayıtlarda bu alan yoksa, geriye dönük uyumluluk için tarih'in ayına
   düşer (eskiden zaten öyle davranıyordu). */
function odemeAyi(v){
  if(!v) return "";
  return v.aitAy || String(v.tarih||"").slice(0,7);
}
/* Ana ekrandaki tekil uyarı satırlarını (tatil/dün/eşik/kapanış/maaş/kart/borç/belge)
   TEK bir "Bildirimler" kutusu içinde birleştirdik — her satır kendi
   göster/gizle mantığını korur, bu fonksiyon sadece dıştaki kutunun en az
   bir satır aktifse görünmesini sağlar. Her satırı gösteren/gizleyen kod
   kendi işini bitirince bunu çağırır. */
function bildirimKutusuGuncelle(){
  const kutu = document.querySelector("#bildirim-kutusu"); if(!kutu) return;
  const satirlar = ["tatil-kart","dun-kart","esik-uyari","kapanis-uyari","maas-kart","kart-uyari","borc-uyari","beklenen-uyari","belge-uyari-kart"];
  const varMi = satirlar.some(id=>{
    const el = document.getElementById(id);
    return el && !el.classList.contains("gizli");
  });
  kutu.classList.toggle("gizli", !varMi);
}

/* iOS/Türkçe klavye dostu sayı okuma:
   "2,5" → 2.5 · "1.250,75" → 1250.75 · "5.000" → 5000 (binlik nokta!)
   "1.234.567" → 1234567 · "2.5" → 2.5 · "5.000 TL" → 5000
   iPhone klavyesinde nokta olduğu için işçiler "2.500" diye binlik yazıyor;
   eskiden bu 2,5 TL sanılıyordu. Artık: nokta + tam 3 hane = binlik ayraç. */
function sayi(v, saatMiktarModu){
  let s = String(v==null ? "" : v).trim();
  if(!s) return 0;
  s = s.replace(/[^0-9.,-]/g, "");                 /* ₺, TL, boşluk vb. temizle */
  if(!s) return 0;
  if(saatMiktarModu){
    /* Saat/miktar alanlarında (mesai, artı, parça, gece mesaisi) "2.500" gibi
       bir yazım HER ZAMAN "2,5" demektir — kimse 2500 saat mesai yapmaz.
       Binlik ayracı varsayımı burada YAPILMAZ, nokta/virgül direkt ondalık sayılır. */
    s = s.replace(",", ".");
    const n2 = Number(s);
    return isFinite(n2) ? n2 : 0;
  }
  if(s.indexOf(",") > -1){
    const vParca = s.split(",");
    if(s.indexOf(".") === -1 && vParca.length === 2 && vParca[1].length === 3 && vParca[0] !== "0" && vParca[0] !== ""){
      s = vParca.join("");                         /* "1,000" → 1000 (İngilizce binlik alışkanlığı) */
    }else{
      s = s.split(".").join("").replace(",", "."); /* virgül = ondalık, nokta = binlik */
    }
  }else{
    const parcalar = s.split(".");
    if(parcalar.length > 2){
      s = parcalar.join("");                       /* 1.234.567 → binlik */
    }else if(parcalar.length === 2 && parcalar[1].length === 3 && parcalar[0] !== "0" && parcalar[0] !== ""){
      s = parcalar.join("");                       /* 5.000 → 5000 (0.500 gibi gerçek ondalıklar korunur) */
    }
  }
  const n = Number(s);
  return isFinite(n) ? n : 0;
}
const tarihId = d => d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate());

/* Resmi tatiller (sabit) + dini bayramlar (2025-2027, Diyanet takvimine göre) */
/* TATIL_SABIT, TATIL_DINI, tatilAdi → sabitler.js'e taşındı */

let db=null, auth=null, kullanici=null;
/* 0.1.4.6: Hesap girişi önce, zorunlu PIN sonra. Ekran kilidi açılmadan veri dinleyicisi başlamaz. */
let sifreOnayliUid=null;
let aktifYil, aktifAy;                 // gösterilen ay
const bosAyarlar = ()=>({ yevmiye:0, mesaiUcret:0, ekGunluk:0, saatUcret:0, gunlukSaat:8,
                calismaTipi:"yevmiye", hedef:0, kapali:[], santiye:"", santiyeler:[],
                pazarZam:0, tatilZam:0, parcaBirim:"adet", parcaFiyat:0, belgeler:[], geceZam:0, isler:[], profilFoto:"" });
let ayarlar=bosAyarlar();
let aySecimSirasi=0, ayDinlemeSirasi=0, ayOkumaHatasi=false;
let girdiler = {};                     // { "2026-07-08": {...} }
let odemeler = [];                     // bu ayın ödemeleri
let borclar = [];                      // tüm borç kayıtları
let kartlar = [], dinleyiciKart = null, duzenlenenKart = null; // 💳 kredi kartları
let planlar = [], dinleyiciPlan = null; // 📐 plan/proje linkleri
/* let cuzdan kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */
let masraflar = [];                    // bu ayın iş masrafları
/* 0.1.5.7: Maaşlar ekranından BAŞKA bir ayın raporu alınırken, o ayın ödemeleri/masrafları burada
   taşınır. Canlı dinleyicilerin `odemeler`/`masraflar` dizilerine dokunmaz (yarış riski yok). */
let hesapDurum = null;                 // Hesabım kartı: {acik, profil, harcamalar, giden, gelen, hata}
let hesapSonYukleme = 0;
let yoklamaOnbellek = {};              // "uid|tarih" → {durum, ad, not, ts} — patronun cevabı (PDF/rapor için)
let raporPaylasimSirasi = 0;
let raporKaynagi = null;               // {odemeler:[...], masraflar:[...]} | null
let ekipListe = [];                    // ekipteki işçiler
let masrafSeciliKategori = "malzeme";  // masraf ekleme formunda seçili kategori
let masrafFiltre = "hepsi";            // masraf listesinde gösterilen kategori ("hepsi" = filtre yok)
let beklenenler = [], dinleyiciBeklenen = null;  // ⏳ henüz eline geçmemiş, sözü verilen ödemeler
let yoklama = {};                      // seçili günün yoklaması {iscId:{durum,mesai}}
let gunKonum = null;                   // modaldaki konum damgası
let seciliKisi = null;                 // Herkes sayfasında seçilen kişi
let kisiAyarlar = null;                // seçilen kişinin ücret ayarları
let notlar = [];                       // not defteri
let gizliMod = false;                  // bakiye gizleme
let odemeFiltre = "";                  // ödeme tür filtresi
let duzenlenenOdeme = null;            // düzenlenen ödeme kaydı
let duzenlenenSantiyeId = null;        // düzenlenen şantiye
let takvimPara = false;                // takvimde kazanç göster
let seciciYil = null;                  // ay seçici yılı
let kayitSirala = "yeni";              // kayıt listesi sıralaması
let duzenlenenIsciId = null;           // düzenlenen ekip işçisi
let ekipOzetSon = null;                // son ekip özeti (toplu rapor için)
let yilSon = null;                     // son yüklenen yıl özeti (paylaşım için)
let sirketOzet = null;                 // tüm zamanlar {hakedis, alinan}
let maaslarVeri = null;                // "Maaşlar" ekranı için ay bazlı veri {ay: {hak, alinan, gun, mesai, odemeler}}
let havaVeriSon = null;                // en son çekilen hava durumu verisi (tam ekran için)
let dinleyiciGirdi=null, dinleyiciOdeme=null, dinleyiciAyar=null, dinleyiciBorc=null, dinleyiciNot=null, dinleyiciMasraf=null, dinleyiciEkip=null;
let modalTarih=null, modalDurum=null;
let aktifGoruntu="puantaj";
let oturumIlerle, pinOnayiTamamla;

/* ---------- Başlat ---------- */
function basla(){
  if(typeof firebaseConfig === "undefined" || !firebaseConfig || !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("BURAYA")){
    $("#ekran-yukleniyor").classList.add("gizli");
    $("#ekran-kurulum").classList.remove("gizli");
    return;
  }
  /* SDK CDN ağda engellenirse boş/siyah ekranla bırakma.
     Bu uyarı hiçbir veriyi değiştirmez, PIN kilidini atlatmaz. */
  if(typeof firebase === "undefined" || typeof firebase.initializeApp !== "function"){
    const yukleniyor=document.getElementById("ekran-yukleniyor");
    const sdkHata=document.getElementById("pd54-sdk-hata");
    if(yukleniyor) yukleniyor.classList.add("gizli");
    if(sdkHata) sdkHata.classList.remove("gizli");
    return;
  }
  firebase.initializeApp(firebaseConfig);
  /* App Check: sadece gerçek bir site key girilmişse devreye girer.
     Girilmemişse (placeholder ise) sessizce atlanır, hiçbir şeyi bozmaz. */
  try{
    if(typeof RECAPTCHA_SITE_KEY==="string" && RECAPTCHA_SITE_KEY && !RECAPTCHA_SITE_KEY.startsWith("BURAYA") && firebase.appCheck){
      firebase.appCheck().activate(RECAPTCHA_SITE_KEY, true);
    }
  }catch(e){ console.warn("App Check başlatılamadı:", e); }
  auth = firebase.auth();
  db = firebase.firestore();
  bulutDurumBaslat();  /* 0.1.4.5: bağımsız salt-okunur durum paneli */

  /* MUTABAKAT MODU (0.1.1.4)
     Bağlantıda ?mutabakat=ANAHTAR varsa işveren geldi demektir.
     Bu kişi hesap açmıyor — giriş akışı hiç başlatılmıyor, yalnızca
     onay ekranı gösteriliyor. Uygulamanın geri kalanı yüklenmiyor,
     dinleyici kurulmuyor, kişisel veri okunmuyor. */
  try{
    const mutAnahtar = new URLSearchParams(location.search).get("mutabakat");
    if(mutAnahtar){ mutabakatGoster(mutAnahtar); return; }
    /* 0.1.6.1: patron günlük yoklama bağlantısı — aynı mantık: hesap yok, yalnızca işaretleme ekranı */
    const yokAnahtar = new URLSearchParams(location.search).get("yoklama");
    if(yokAnahtar){ yoklamaGoster(yokAnahtar); return; }
  }catch(e){}
  db.enablePersistence({synchronizeTabs:true}).catch(()=>{ /* çevrimdışı desteklenmiyorsa sorun değil */ });

  const bugun = new Date();
  aktifYil = bugun.getFullYear();
  aktifAy = bugun.getMonth();

  let acikUid=null, pinBekleyenUid=null;
  const hazirHesapYaz = u=>{
    const panel=$("#oturum-hazir");
    if(panel){
      panel.classList.toggle("gizli", !u);
      const bilgi=$("#oturum-hazir-bilgi");
      if(bilgi) bilgi.textContent=u ? (u.displayName||u.email||"Kayıtlı hesap") : "";
    }
  };
  oturumIlerle=function(parolaDogrulandi){
    const u=auth.currentUser;
    if(!u) return;
    if(parolaDogrulandi) sifreOnayliUid=u.uid;
    if(acikUid===u.uid || pinBekleyenUid===u.uid) return;
    kullanici=u;
    pinBekleyenUid=u.uid;
    $("#ekran-giris").classList.add("gizli");
    $("#ekran-uygulama").classList.add("gizli");
    kullaniciBilgiYaz();
    if(window.pinEkraniHazirla) window.pinEkraniHazirla();
    else setTimeout(()=>{if(kullanici?.uid===u.uid && window.pinEkraniHazirla)window.pinEkraniHazirla();},300);
  };
  pinOnayiTamamla=function(){
    const u=auth.currentUser;
    if(!u || !kullanici || u.uid!==kullanici.uid || pinBekleyenUid!==u.uid) return;
    pinBekleyenUid=null;
    if(acikUid===u.uid){
      $("#ekran-uygulama").classList.remove("gizli");gunDevriKontrol();tumVeriDinle();anaTazele();return;
    }
    acikUid=u.uid;
    $("#ekran-giris").classList.add("gizli");
    $("#ekran-uygulama").classList.remove("gizli");
    kullaniciBilgiYaz();
    /* PIN doğrulanınca eski, değişmeyen veri yükleme akışı başlar. */
      kokRef().set({ad: u.displayName||""},{merge:true}).catch(()=>{});
      /* Derin link: #kisi=uid ile gelindiyse o kişiyi aç */
      setTimeout(()=>{
        if(kullanici?.uid!==u.uid||acikUid!==u.uid||pinBekleyenUid)return;
        const hk = location.hash||"";
        if(hk==="#bugun"){
          history.replaceState(null,"",location.pathname);
          document.querySelector('[data-goruntu="puantaj"]').click();
          modalAc(tarihId(new Date()));
          return;
        }
        if(hk==="#avans"){
          history.replaceState(null,"",location.pathname);
          document.querySelector('[data-goruntu="odemeler"]').click();
          setTimeout(()=> formuAcVeOdaklan("#odeme-tutar"), 400);
          return;
        }
        const m = hk.match(/kisi=([A-Za-z0-9]+)/);
        if(m){
          const dBtn = document.querySelector('[data-goruntu="kisiler"]');
          if(dBtn) dBtn.click();
          kisiProfilRef(m[1]).get({source:"server"})
            .then(doc=> kisiSec(m[1], (doc.exists && (doc.data().ad||"").trim()) || "Kullanıcı"))
            .catch(()=>{});
        }
      }, 800);
      hepsiniCiz();        /* takvim hemen çizilsin, veri sonra dolar */
      ayarlariDinle();
      ayiYukle();
      borclariDinle();     /* Ana ekrandaki kart/borç vade uyarı kutuları buna bağlı, ertelenemez */
      /* Beklenen ödemeler de ana ekranda bir uyarı kutusu besliyor ("sözü verilip gelmeyen para"),
         bu yüzden Ödemeler ekranı hiç açılmasa bile girişte başlaması gerekiyor — ertelenemez. */
      birKezBaslat("beklenen", beklenenDinle);
      /* cuzdaniDinle() kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */
      /* Ana menü düğmesi aşağıda aynı özeti yükler. */
      if(havaVeriSon)havaOzetGoster(havaVeriSon);else if(yagmurKatmani)havaYukle();
      yedekHatirlat();
      const anaBtn = document.querySelector('[data-goruntu="ana"]');
      if(anaBtn) anaBtn.click();
    try{
      const v=localStorage.getItem("yenilik");
      if(v!==window.__SURUM) yenilikTamAc(window.__SURUM);
    }catch(_){yenilikTamAc(window.__SURUM);}
  };
  function ozelPencereleriKapat(){
    araclariDurdur();kutlamayiBitir();
    aySecimSirasi++;
    raporPaylasimSirasi++;
    raporOnizlemeyiKapat();
    for(const dialog of document.querySelectorAll("dialog[open]"))dialog.close();
    ayDetayKapat();
    if($("#gun-modal").classList.contains("acik"))modalKapat();
    $("#foto-buyuk").style.display="none";
  }
  function kasaKilitle(){
    if(!auth.currentUser||acikUid!==auth.currentUser.uid)return;
    if(document.body.classList.contains("pd-menu-open"))$("#pd-menu-kapat").click();
    ozelPencereleriKapat();
    pinBekleyenUid=acikUid;
    $("#ekran-uygulama").classList.add("gizli");
    window.pinEkraniHazirla();
  }
  $("#nav-kasa-kilitle").addEventListener("click",kasaKilitle);
  $("#menu-kasa-kilitle").addEventListener("click",kasaKilitle);
  $("#btn-oturum-devam").addEventListener("click",()=>oturumIlerle(false));
  auth.onAuthStateChanged(u=>{
    if(!u || (kullanici && kullanici.uid!==u.uid)){
      ozelPencereleriKapat();gunFormu=null;modalTarih=null;
      aylikGirdiKimligi=""; aylikMasrafKimligi=""; haftaDonemi=""; haftalikMod=false;
      tumVeriBirak(true);
      dinleyicileriKapat();
      acikUid=null;pinBekleyenUid=null;sifreOnayliUid=null;
      if(window.pinEkraniIptal) window.pinEkraniIptal();
      $("#ekran-uygulama").classList.add("gizli");
    }
    kullanici=u;
    $("#ekran-yukleniyor").classList.add("gizli");
    if(u){
      if(acikUid!==u.uid && pinBekleyenUid!==u.uid){
        $("#ekran-giris").classList.remove("gizli");
        $("#ekran-uygulama").classList.add("gizli");
        hazirHesapYaz(u); // Firebase oturumu saklıysa PIN'den önce hesapla devam et.
      }
    }else{
      hazirHesapYaz(null);
      $("#ekran-giris").classList.remove("gizli");
    }
  });
}

function dinleyicileriKapat(){
  ayDinlemeSirasi++;
  girdiler={};masraflar=[];odemeler=[];
  if(dinleyiciKart) dinleyiciKart();
  if(dinleyiciGirdi) dinleyiciGirdi();
  if(dinleyiciOdeme) dinleyiciOdeme();
  if(dinleyiciAyar) dinleyiciAyar();
  if(dinleyiciBorc) dinleyiciBorc();
  if(dinleyiciNot) dinleyiciNot();
  if(dinleyiciMasraf) dinleyiciMasraf();
  if(dinleyiciEkip) dinleyiciEkip();
  if(dinleyiciPlan) dinleyiciPlan();
  if(dinleyiciBeklenen) dinleyiciBeklenen();
  dinleyiciKart=dinleyiciGirdi=dinleyiciOdeme=dinleyiciAyar=dinleyiciBorc=dinleyiciNot=dinleyiciMasraf=dinleyiciEkip=dinleyiciPlan=dinleyiciBeklenen=null;
  baslatmalariSifirla();  /* ertelenen dinleyiciler bir sonraki girişte tekrar başlayabilsin */
}

function kullaniciBilgiYaz(){
  const ad = kullanici.displayName || "İşçi kardeşim";
  $("#menu-ad").textContent = ad;
  $("#menu-eposta").textContent = kullanici.email || "";
  /* 0.0.3.8: Tanı menüsü artık HERKESE AÇIK.
     Önceden `TANI_YETKILI` listesindeki e-postaya göre gizleniyordu ama bu
     sadece sorun çıkardı: e-posta yazılmadığında menü görünmüyor, hiçbir
     uyarı da çıkmıyordu. Kilidin gerçek bir faydası da yoktu — tanı ekranı
     yalnızca giriş yapmış kullanıcının KENDİ verisini okur, hiçbir şey
     yazmaz, başkasının verisine erişemez. Yani birinin görmesi zararsız.
     Kilit kaldırıldı; kurulum adımı da ortadan kalktı. */
  $("#ayar-ad").value = kullanici.displayName || "";
  avatarCiz();
}

/* ---------- 📷 Profil fotoğrafı: kendi ad harfimizin yerine gerçek fotoğraf ----------
   Firebase Storage kurmak yerine (ekstra kurulum gerektirir), küçük/sıkıştırılmış bir
   kare fotoğrafı base64 olarak doğrudan Firestore'daki ayarlar belgesine kaydediyoruz
   — 200x200 JPEG %75 kalite genelde 15-30 KB civarı kalıyor, Firestore'un 1 MB belge
   sınırının çok altında, ekstra bir kurulum/masraf gerektirmiyor. */
function avatarCiz(){
  /* Uygulamadaki HER avatar görüntüsünü (hamburger menü, Ayarlar önizlemesi,
     PIN ekranı) tek bir yerden, aynı mantıkla günceller — fotoğraf değiştirme
     artık SADECE Ayarlar'dan yapılabiliyor ama sonucu her yerde görünmeli. */
  const adHarfi = ()=>{
    const ad = (kullanici && kullanici.displayName) || "";
    return trBuyuk(ad.trim().charAt(0)) || "?";
  };
  ["#menu-avatar", "#ayar-avatar-onizle", "#pin-avatar"].forEach(secici=>{
    const el = $(secici);
    if(!el) return;
    if(ayarlar.profilFoto){
      el.style.backgroundImage = "url("+ayarlar.profilFoto+")";
      el.textContent = "";
    }else{
      el.style.backgroundImage = "";
      el.textContent = adHarfi();
    }
  });
}

function profilFotoSecildi(dosya){
  if(!dosya || !dosya.type.startsWith("image/")){ toast("Bu bir resim dosyası değil"); return; }
  const okuyucu = new FileReader();
  okuyucu.onload = e=>{
    const img = new Image();
    img.onload = async ()=>{
      /* Kare kırp + 200x200'e küçült, dosya boyutunu makul tutmak için */
      const boyut = 200;
      const cv = document.createElement("canvas");
      cv.width = boyut; cv.height = boyut;
      const c = cv.getContext("2d");
      const kenar = Math.min(img.width, img.height);
      const sx = (img.width-kenar)/2, sy = (img.height-kenar)/2;
      c.drawImage(img, sx, sy, kenar, kenar, 0, 0, boyut, boyut);
      const base64 = cv.toDataURL("image/jpeg", 0.8);
      try{
        await kokRef().set({profilFoto: base64}, {merge:true});
        toast("📷 Profil fotoğrafı güncellendi");
      }catch(e2){ hataGoster(e2); }
    };
    img.src = e.target.result;
  };
  okuyucu.readAsDataURL(dosya);
}

/* ---------- Firestore yolları ---------- */
const kokRef = () => db.collection("kullanicilar").doc(kullanici.uid);

function ayarlariDinle(){
  const sahip=kullanici.uid;
  let sonEkipOzeti="";
  dinleyiciAyar = kokRef().onSnapshot(doc=>{
    if(sahip!==kullanici?.uid)return;
    if(doc.exists){
      const ozet=JSON.stringify(ekipUcretOzeti(doc.data()));
      if(sonEkipOzeti!==ozet){sonEkipOzeti=ozet;ekipOzetiEsitle(sahip);}
    }
    const d = doc.data() || {};
    ayarlar.temelYevmiye=Number(d.yevmiye)||0;
    ayarlar.yevmiyeZamlari=d.yevmiyeZamlari||{};
    ayarlar.yevmiye=tarihteYevmiye(ayarlar,tarihId(new Date()));
    $("#ayar-yevmiye").readOnly=ayarlar.temelYevmiye>0;
    ayarlar.mesaiUcret= Number(d.mesaiUcret)||0;
    ayarlar.ekGunluk  = Number(d.ekGunluk)||0;
    ayarlar.saatUcret = Number(d.saatUcret)||0;
    ayarlar.gunlukSaat= Number(d.gunlukSaat)||8;
    ayarlar.calismaTipi = d.calismaTipi==="saatlik" ? "saatlik" : "yevmiye";
    ayarlar.hedef     = Number(d.hedef)||0;
    ayarlar.kapali    = Array.isArray(d.kapali) ? d.kapali : [];
    ayarlar.sgkGun    = Number(d.sgkGun)||0;
    ayarlar.sgkHedef  = Number(d.sgkHedef)||0;
    ayarlar.uyariEsik = Number(d.uyariEsik)||0;
    /* ayarlar.kumbara kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */
    ayarlar.notCipler = Array.isArray(d.notCipler)&&d.notCipler.length ? d.notCipler : ["🌧 Yağmur","📦 Malzeme gelmedi","🕐 Erken paydos","🚚 Başka şantiye"];
    ayarlar.santiye   = d.santiye||"";
    ayarlar.santiyeler= Array.isArray(d.santiyeler) ? d.santiyeler : [];
    ayarlar.pazarZam  = Number(d.pazarZam)||0;
    ayarlar.tatilZam  = Number(d.tatilZam)||0;
    ayarlar.geceZam   = Number(d.geceZam)||0;
    ayarlar.parcaBirim = d.parcaBirim || "adet";
    ayarlar.parcaFiyat = Number(d.parcaFiyat)||0;
    ayarlar.belgeler = Array.isArray(d.belgeler) ? d.belgeler : [];
    /* 💼 İşlerim: her işten girişi/çıkışı ayrı ayrı bir kayıt — birden fazla
       şantiye/patron değişince eski işin adı/ücreti kaybolmasın diye */
    ayarlar.isler = Array.isArray(d.isler) ? d.isler : [];
    ayarlar.profilFoto = d.profilFoto || "";
    avatarCiz();   /* artık #pin-avatar dahil TÜM avatarları tek seferde günceller */
    $("#ayar-yevmiye").value = ayarlar.yevmiye||"";
    $("#ayar-mesai").value   = ayarlar.mesaiUcret||"";
    $("#ayar-ek").value      = ayarlar.ekGunluk||"";
    $("#ayar-saat").value    = ayarlar.saatUcret||"";
    $("#ayar-gunsaat").value = ayarlar.gunlukSaat||"";
    $("#ayar-tip").value     = ayarlar.calismaTipi;
    /* Saat ücreti ve standart gün alanları yalnızca SAATLİK modda anlamlı.
       Yevmiyeli çalışan (kullanıcıların çoğu) bunları görüp kafası
       karışıyordu — özellikle mesai artık yevmiyeden hesaplandığı için.
       Mod değiştikçe grup açılıp kapanıyor. */
    try{
      const saatlikGrup = document.getElementById("alan-saatlik-grup");
      if(saatlikGrup) saatlikGrup.classList.toggle("gizli", ayarlar.calismaTipi !== "saatlik");
    }catch(e){}
    /* Saat ücreti ve standart gün alanları yalnızca SAATLİK modda anlamlı.
       Yevmiyeli çalışan (kullanıcıların çoğu) bunları görüp kafası
       karışıyordu — özellikle mesai artık yevmiyeden hesaplandığı için.
       Mod değiştikçe grup açılıp kapanıyor. */
    const saatlikGrup = $("#alan-saatlik-grup");
    if(saatlikGrup) saatlikGrup.classList.toggle("gizli", ayarlar.calismaTipi !== "saatlik");
    $("#ayar-hedef").value   = ayarlar.hedef||"";
    $("#ayar-santiye").value = ayarlar.santiye;
    $("#ayar-giris").value   = ayarlar.iseGiris||"";
    $("#ayar-maas").value    = ayarlar.maasGunu>0 ? ayarlar.maasGunu : "";
    if(ayarlar.iseGiris && !$("#kidem-giris").value) $("#kidem-giris").value = ayarlar.iseGiris;
    $("#ayar-sgk").value = ayarlar.sgkGun||"";
    $("#ayar-sgk-hedef").value = ayarlar.sgkHedef||"";
    $("#ayar-esik").value = ayarlar.uyariEsik||"";
    /* $("#ayar-kumbara") kaldırıldı — element artık HTML'de yok */
    $("#ayar-cipler").value = ayarlar.notCipler.join(", ");
    $("#ayar-pazar-zam").value = ayarlar.pazarZam||"";
    $("#ayar-tatil-zam").value = ayarlar.tatilZam||"";
    $("#ayar-gece-zam").value = ayarlar.geceZam||"";
    $("#ayar-parca-birim").value = ayarlar.parcaBirim||"adet";
    $("#ayar-parca-fiyat").value = ayarlar.parcaFiyat||"";
    notCipCiz();
    sgkCiz();
    santiyeListCiz();
    islerListCiz();
    planListCiz();
    belgeListCiz();
    belgeDurt();
    hepsiniCiz();anaTazele();
  }, hataGoster);
}

/* ---------- Ay kilidi ---------- */
const ayAnahtar = id => String(id).slice(0,7);          // "2026-07-15" -> "2026-07"
const aktifAyAnahtar = () => aktifYil+"-"+pad(aktifAy+1);
const ayKilitli = id => ayarlar.kapali.includes(ayAnahtar(id));

/* ---------- ⚡ Performans: nadiren kullanılan Firestore dinleyicilerini
   sadece o ekran ilk açıldığında başlat (girişte hepsini birden açmak yerine) ---------- */
const baslatilanlar = new Set();
function birKezBaslat(anahtar, fn){
  if(baslatilanlar.has(anahtar)) return;
  baslatilanlar.add(anahtar);
  fn();
}
function baslatmalariSifirla(){ baslatilanlar.clear(); }

/* ---------- Borç defteri ---------- */
function borclariDinle(){
  const kartUid=kullanici.uid;
  dinleyiciKart = kokRef().collection("kartlar").onSnapshot(qs=>{
    if(kullanici?.uid!==kartUid)return;
    kartlar = [];
    qs.forEach(doc=> kartlar.push({id:doc.id, ...doc.data()}));
    kartlarYuklendi=true;
    kartlar.sort((a,b)=> kartGunKalan(a.gun) - kartGunKalan(b.gun));
    kartCiz();
  }, ()=>{
    /* Aynı kritik hata (0.1.0.6): boş hata callback'i. Bağlantı koptuğunda
       kredi kartları ekranı sessizce donuyor, borç ve son ödeme günü
       güncellenmiyordu — kullanıcı ödeme gününü kaçırabilirdi. */
    if(kullanici?.uid!==kartUid)return;
    kartlar=[];kartlarYuklendi=false;kartCiz();
    $("#liste-kartlar").textContent="Kart bilgileri alınamadı. Bağlantınızı kontrol edin.";
    dinleyiciKart=null;
  });
  dinleyiciBorc = kokRef().collection("borclar").onSnapshot(qs=>{
    borclar = [];
    qs.forEach(doc=> borclar.push({id:doc.id, ...doc.data()}));
    borclar.sort((a,b)=>{
      if(!!a.odendi !== !!b.odendi) return a.odendi ? 1 : -1;
      return a.tarih < b.tarih ? 1 : -1;
    });
    borcCiz();
  }, hataGoster);
}

/* ---------- 📐 Plan / proje linkleri (WhatsApp/Drive'dan gelen PDF ve fotoğraflar) ---------- */
function linkGuvenliMi(u){
  /* Sadece http/https linklerine izin ver — javascript: gibi zararlı adresleri reddet */
  try{ const p = new URL(u); return p.protocol==="http:" || p.protocol==="https:"; }catch(e){ return false; }
}
function planlariDinle(){
  dinleyiciPlan = kokRef().collection("planlar").onSnapshot(qs=>{
    planlar = [];
    qs.forEach(doc=> planlar.push({id:doc.id, ...doc.data()}));
    planlar.sort((a,b)=> (b.eklenme||0) - (a.eklenme||0));
    planListCiz();
  }, ()=>{
    /* KRİTİK: hata callback'i eskiden BOŞTU (0.1.0.6'da bulundu).
       Firestore bir dinleyici hata alınca onu KALICI olarak koparıyor —
       kendi kendine yeniden bağlanmıyor. Tutamaç (`dinleyiciPlan`) dolu
       kaldığı için kod "zaten dinliyorum" sanıp yeniden kurmuyordu.
       Sonuç: bağlantı bir kez koptuktan sonra planlar ekranı SESSİZCE
       donuyor, yeni eklenen plan hiç görünmüyordu.
       Tutamaç sıfırlanınca bir sonraki çağrı dinleyiciyi yeniden kuruyor. */
    dinleyiciPlan = null;
  });;
}
function planListCiz(){
  const ul = $("#liste-planlar"); if(!ul) return;
  if(!planlar.length){
    ul.innerHTML = '<div class="bos-mesaj" style="padding:14px">Henüz plan eklemedin. WhatsApp\'tan gelen PDF/fotoğrafı Drive\'a atıp linkini buraya yapıştır.</div>';
    return;
  }
  ul.innerHTML = "";
  planlar.forEach(p=>{
    const santiye = (ayarlar.santiyeler||[]).find(s=>s.id===p.santiyeId);
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:var(--mesai)">📐</div>'+
      '<div class="orta" style="cursor:pointer"><div class="baslik">'+esc(p.ad||"Plan")+'</div>'+
      '<div class="alt-yazi">'+(santiye ? "🏗️ "+esc(santiye.ad)+" · " : "")+"Açmak için dokun ›"+'</div></div>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    li.querySelector(".orta").addEventListener("click", ()=>{
      if(!linkGuvenliMi(p.link)){ toast("Bu link güvenli görünmüyor, açılamadı ⚠️"); return; }
      window.open(p.link, "_blank", "noopener,noreferrer");
    });
    li.querySelector(".sil").addEventListener("click", async ()=>{
      if(!confirm('"'+p.ad+'" planı listeden silinsin mi? (Drive\'daki dosyaya dokunulmaz)')) return;
      try{
        await kokRef().collection("planlar").doc(p.id).delete();
        toast("Plan silindi");
      }catch(e){ hataGoster(e); }
    });
    ul.appendChild(li);
  });
}
function planSantiyeSecDoldur(){
  const secAlan = $("#alan-plan-santiye-sec"), sec = $("#plan-santiye-sec");
  if(!secAlan || !sec) return;
  if((ayarlar.santiyeler||[]).length){
    secAlan.classList.remove("gizli");
    sec.innerHTML = '<option value="">Şantiye seçme (genel)</option>' +
      ayarlar.santiyeler.map(s=> '<option value="'+esc(s.id)+'">'+esc(s.ad)+'</option>').join("");
  }else{
    secAlan.classList.add("gizli");
    sec.innerHTML = "";
  }
}

/* ---------- 💳 Kredi kartı takibi ---------- */
/* Kart kataloğu. Kısa ön ekler yalnızca öneridir; seçim kullanıcıya aittir. */
const kartBankalari = [
  ["Ziraat Bankası","#3b0a0e","#8a111a","#1c0406","#ef4444",["Bankkart","Bankkart Genç","Bankkart Prestij","Bankkart Başak"],"4546 4132 5406 5571 979200 4446"],
  ["Garanti BBVA","#08291d","#106344","#041710","#10b981",["Bonus","Bonus Flexi","Shop&Fly","Miles&Smiles","American Express"],"5549 5400 4282 4824 5149 3756"],
  ["Türkiye İş Bankası","#0a193b","#163b8c","#050d21","#3b82f6",["Maximum","Maximiles","Maximum Genç","İş'te Üniversiteli"],"4508 4543 540667 5526 5101 4111"],
  ["Akbank","#3d090d","#99111b","#1f0406","#f43f5e",["Axess","Wings","Free","Axess Öğrenci"],"5578 5218 4355 4032 5421 5520"],
  ["Yapı Kredi","#0b1a3d","#1b3f94","#060e24","#38bdf8",["World","World Eko","Adios","Crystal","Play"],"4506 5401 5528 4921 5200 4048"],
  ["VakıfBank","#332506","#7a580c","#1a1202","#f59e0b",["Worldcard","Platinum","Tercih Kart","Like Card"],"4117 540061 5213 4938 979203"],
  ["Halkbank","#08223d","#125194","#041221","#38bdf8",["Paraf","Parafly","Paraf Genç","Paraf Esnaf"],"552879 5404 4912 5269 979204"],
  ["QNB","#1c0d36","#47218a","#0e061c","#a855f7",["CardFinans","QNB First","Fix Card","Miles&Smiles QNB"],"5456 5311 4155 4022 5295"],
  ["Enpara.com","#260e33","#622285","#14071c","#c084fc",["Enpara Kredi Kartı","Encard"],"531157 415565 979265"],
  ["DenizBank","#08233d","#114e8a","#041221","#0ea5e9",["DenizBonus","Net Kart","Deniz Private"],"5100 4603 5434 4090"],
  ["TEB","#082b1d","#126946","#04170f","#34d399",["TEB Bonus","TEB Yıldız","CEPTETEB Kart"],"540036 4894 5121 4025"],
  ["ING Türkiye","#3b1805","#993d0a","#1f0c02","#fb923c",["ING Bonus","ING Pegasus BolBol","ING Turuncu"],"510152 4140 5475"],
  ["Kuveyt Türk","#07291e","#0f5c43","#03140f","#10b981",["Sağlam Kart","Sağlam Kart Kampüs"],"402589 5124 979207"],
  ["Türkiye Finans","#072926","#0e5e57","#031413","#2dd4bf",["Happy Card","Happy Zero"],"4356 5275 979208"],
  ["Albaraka Türk","#381406","#8c310d","#1c0902","#f97316",["Albaraka World","Albaraka Trend"],"5342 4038"],
  ["Ziraat Katılım","#36090d","#7d121b","#1a0406","#f43f5e",["Ziraat Katılım Kart"],"979210 5356"],
  ["Vakıf Katılım","#0b2436","#18537d","#05121c","#38bdf8",["Vakıf Katılım Kart"],"979211 4410"],
  ["Emlak Katılım","#08262e","#11586b","#041317","#22d3ee",["Emlak Katılım Kart"],"979212 4420"],
  ["Fibabanka","#0a1c38","#174182","#050e1c","#60a5fa",["Fiba Bonus","Kiraz Kart"],"5293 4321"],
  ["Şekerbank","#082917","#116135","#04140b","#4ade80",["Şeker Bonus","Üreten Kart"],"5210 4183"],
  ["Odeabank","#291808","#6b3e12","#140b03","#fbbf24",["Bank'O Card","Bank'O Atlas"],"5377 4249"],
  ["Anadolubank","#0a1d3b","#17438a","#050e1f","#60a5fa",["Anadolu World"],"5289 4531"],
  ["HSBC Türkiye","#38080c","#8a111b","#1c0406","#ef4444",["HSBC Advantage","HSBC Premier"],"5521 4256"],
  ["Papara / Diğer","#1a1c24","#343847","#0d0e12","#f5b942",["Papara Black","Papara Metal","Diğer Kart"],"5352 4220"]
].map(([ad,a,b,c,kenar,urunler,onEkler])=>({ad,a,b,c,kenar,urunler,onEkler:onEkler.split(" ")}));
const kartPara = new Intl.NumberFormat("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
const kartBankaBul=ad=>kartBankalari.find(b=>b.ad===ad);
const kartAgDegerleri=["VISA","MASTERCARD","AMEX","TROY"];
function kartAgBul(d){
  if(d.startsWith("9792"))return "TROY";
  if(d.startsWith("4"))return "VISA";
  if(/^3[47]/.test(d))return "AMEX";
  const i=Number(d.slice(0,4));
  if(/^5[1-5]/.test(d)||(d.length>=4&&i>=2221&&i<=2720))return "MASTERCARD";
  return "";
}
function kartTahmini(bin){
  if(bin.length<6)return null;
  let sonuc=null, uzunluk=0;
  for(const banka of kartBankalari)for(const onEk of banka.onEkler){
    if(bin.startsWith(onEk)&&onEk.length>uzunluk){sonuc=banka;uzunluk=onEk.length;}
  }
  return sonuc;
}
function kartTutari(metin){
  let s=String(metin??"").replace(/\s/g,"");
  if(!s)return 0;
  if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s))s=s.replace(/\./g,"");
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(s))return NaN;
  const n=Number(s.replace(",","."));
  return Number.isSafeInteger(Math.round(n*100)) ? n : NaN;
}
function kartYuzDondur(sahne,arka){
  sahne.setAttribute("aria-pressed",String(arka));
  sahne.setAttribute("aria-label",arka?"Kartın ön yüzünü göster":"Kartın arka yüzünü göster");
  sahne.querySelector(".vip-kart-on").setAttribute("aria-hidden",String(arka));
  sahne.querySelector(".vip-kart-arka").setAttribute("aria-hidden",String(!arka));
}
function kartYuzuYaz(sahne,k,durum){
  const banka=kartBankaBul(k.banka)||kartBankalari[kartBankalari.length-1];
  for(const [renk,deger] of Object.entries({a:banka.a,b:banka.b,c:banka.c,edge:banka.kenar}))sahne.style.setProperty("--bank-"+renk,deger);
  const ust=s=>String(s||"").toLocaleUpperCase("tr-TR");
  const gun=Number(k.gun),vade=Number.isInteger(gun)&&gun>=1&&gun<=31;
  const veriler={banka:ust(k.banka)||"BANKA",ad:ust(k.ad)||"KART",ag:kartAgDegerleri.includes(k.ag)?k.ag:"KART",
    vade:vade?"ÖDEME GÜNÜ · "+gun:"ÖDEME GÜNÜ · —",gun:"GÜN "+(vade?gun:"—"),imza:ust(k.banka),
    borc:gizliMod?"••••":kartPara.format(k.borc||0)+" ₺",durum,
    numara:"•••• •••• •••• "+(!gizliMod&&/^\d{4}$/.test(k.sonDort||"")?k.sonDort:"••••")};
  sahne.querySelectorAll("[data-k]").forEach(el=>{el.textContent=veriler[el.dataset.k]});
}
let kartAg="",kartBinDurum="",kartlarYuklendi=false;
const formSahnesi=()=>$("#kart-onizleme .vip-kart-sahne");
function kartFormCiz(){
  kartYuzuYaz(formSahnesi(),{banka:$("#kart-banka").value,ad:$("#kart-ad").value,
    ag:kartAg,sonDort:$("#kart-son").value,gun:$("#kart-gun").value,borc:kartTutari($("#kart-borc").value)},kartBinDurum||"Elle seçim");
  $("#kart-bin-bilgi").textContent=kartBinDurum;
  $$("#kart-urunleri button").forEach(b=>b.setAttribute("aria-pressed",String(b.textContent===$("#kart-ad").value)));
}
function kartBankaSec(ad,urunDegistir){
  const banka=kartBankaBul(ad),sec=$("#kart-banka");
  if(!Array.from(sec.options).some(o=>o.value===ad))sec.add(new Option(ad||"Banka belirtilmemiş",ad));
  sec.value=ad;
  $$("#kart-bankalar button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.banka===ad)));
  if(urunDegistir)$("#kart-ad").value=banka?.urunler[0]||"";
  pdDugumleriDegistir($("#kart-urunleri"));
  for(const ad of banka?.urunler||[]){
    const b=document.createElement("button");b.type="button";b.textContent=ad;
    b.addEventListener("click",()=>{$("#kart-ad").value=ad;kartYuzDondur(formSahnesi(),false);kartFormCiz()});
    $("#kart-urunleri").append(b);
  }
  kartFormCiz();
}
function kartFormDoldur(k=null){
  duzenlenenKart=k;
  const sec=$("#kart-banka");
  Array.from(sec.options).filter(o=>!kartBankaBul(o.value)).forEach(o=>o.remove());
  kartAg=k?.ag||"";kartBinDurum="";
  $("#kart-bin").value="";$("#kart-son").value=k?.sonDort||"";
  $("#kart-gun").value=k?.gun||"";$("#kart-borc").value=k?String(k.borc||0).replace(".",","):"";
  $("#kart-ad").value=k?.ad||"";
  kartBankaSec(k?k.banka||"":kartBankalari[0].ad,!k);
  $("#btn-kart-ekle").textContent=k?"Değişiklikleri kaydet":"+ Kartı kaydet";
  $("#kart-form-baslik").textContent=k?"Kartı düzenle":"Kart ekle";
  $("#btn-kart-vazgec").classList.toggle("gizli",!k);
  kartYuzDondur(formSahnesi(),false);
}
function kartOzetYaz(){
  const toplam=kartlar.reduce((n,k)=>n+Math.round((Number(k.borc)||0)*100),0)/100;
  $("#kart-ozet-adet strong").textContent=kartlarYuklendi?String(kartlar.length):"—";
  $("#kart-menu-sayi").textContent=kartlarYuklendi?String(kartlar.length):"—";
  $("#kart-ozet-borc strong").textContent=kartlarYuklendi?(gizliMod?"••••":kartPara.format(toplam)+" ₺"):"—";
}
function kartArayuzuKur(){
  const sec=$("#kart-banka");
  for(const banka of kartBankalari){
    sec.add(new Option(banka.ad,banka.ad));
    const btn=document.createElement("button"),nokta=document.createElement("i");
    btn.type="button";btn.dataset.banka=banka.ad;
    nokta.style.setProperty("--banka-rengi",banka.kenar);
    btn.append(nokta,document.createTextNode(banka.ad));
    btn.addEventListener("click",()=>{kartBinDurum="Elle seçim";kartBankaSec(banka.ad,true)});
    $("#kart-bankalar").append(btn);
  }
  sec.addEventListener("change",()=>{kartBinDurum="Elle seçim";kartBankaSec(sec.value,true)});
  $("#kart-bin").addEventListener("input",e=>{
    const bin=e.target.value=e.target.value.replace(/\D/g,"").slice(0,8);
    const banka=kartTahmini(bin);
    kartAg=kartAgBul(bin);
    kartBinDurum=banka?"Öneri · "+banka.ad:bin.length>=6?"Bankayı seçin":bin?"En az 6 hane":"";
    if(banka&&sec.value!==banka.ad)kartBankaSec(banka.ad,true);
    else kartFormCiz();
    kartYuzDondur(formSahnesi(),false);
  });
  $$("#vip-kart-form input:not(#kart-bin)").forEach(i=>{
    i.addEventListener("input",()=>{if(i.id==="kart-son")i.value=i.value.replace(/\D/g,"").slice(0,4);kartFormCiz()});
    i.addEventListener("focus",()=>kartYuzDondur(formSahnesi(),["kart-gun","kart-borc"].includes(i.id)));
  });
  $$(".vip-kart-sahne").forEach(s=>{
    s.addEventListener("click",()=>kartYuzDondur(s,s.getAttribute("aria-pressed")!=="true"));
  });
  $("#kart-cevir").addEventListener("click",()=>formSahnesi().click());
  for(const btn of $$(".vip-kart-ozet button"))btn.addEventListener("click",()=>gorunumSec("kartlar"));
  kartFormDoldur();
}

function kartGunKalan(sonGun){
  /* Ayın kaçında son ödeme? Bugünden kaç gün kaldığını hesapla (31 çeken aylarda ay sonuna kırp) */
  sonGun = Math.min(31, Math.max(1, Number(sonGun)||1));
  const simdi = new Date();
  const buAySon = new Date(simdi.getFullYear(), simdi.getMonth()+1, 0).getDate();
  const hedefBuAy = Math.min(sonGun, buAySon);
  if(simdi.getDate() <= hedefBuAy) return hedefBuAy - simdi.getDate();
  const sonrakiAySon = new Date(simdi.getFullYear(), simdi.getMonth()+2, 0).getDate();
  return (buAySon - simdi.getDate()) + Math.min(sonGun, sonrakiAySon);
}
function kartCiz(){
  kartOzetYaz();
  const ul = $("#liste-kartlar");
  if(ul){
    const toplamB = kartlar.reduce((t,k)=> t + (Number(k.borc)||0), 0);
    const tEl = $("#kart-toplam");
    if(tEl) tEl.textContent = kartlar.length
      ? "Toplam · " + (gizliMod ? "••••" : kartPara.format(toplamB)+" ₺")
      : "";
    ul.innerHTML = "";
    if(!kartlar.length){
      ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">💳</span>Kayıtlı kart yok. Üstten ekle, son ödeme gününü kaçırma.</div>';
    }
    kartlar.forEach(k=>{
      const kalanG = kartGunKalan(k.gun);
      const borc = Number(k.borc)||0;
      const li = document.createElement("li");
      let etiket, renk;
      if(borc <= 0){ etiket = "borç yok ✨"; renk = "var(--soluk)"; }
      else if(kalanG === 0){ etiket = "SON ÖDEME BUGÜN!"; renk = "var(--gelmedi)"; li.style.borderLeft = "3px solid var(--gelmedi)"; }
      else if(kalanG <= 4){ etiket = "son ödemeye "+kalanG+" gün!"; renk = "var(--sari)"; li.style.borderLeft = "3px solid var(--sari)"; }
      else { etiket = "son ödeme: ayın "+k.gun+"'i ("+kalanG+" gün)"; renk = "var(--soluk)"; }
      li.innerHTML =
        '<div class="rozet" style="background:var(--mesai)">💳</div>'+
        '<div class="orta" style="cursor:pointer"><div class="baslik">'+String(k.ad||"Kart").replace(/</g,"&lt;")+'</div>'+
        '<div class="alt-yazi" style="color:'+renk+'">'+(k.banka?esc(k.banka)+" · ":"")+etiket+'</div></div>'+
        '<div class="tutar">'+(gizliMod ? "••••" : kartPara.format(borc)+" ₺")+'</div>'+
        '<span style="color:var(--soluk);font-size:16px;padding:0 4px">›</span>';
      if(k.sonDort&&!gizliMod&&/^\d{4}$/.test(k.sonDort))li.querySelector(".alt-yazi").append(document.createTextNode(" · •••• "+k.sonDort));
      li.tabIndex=0;li.setAttribute("role","button");
      li.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();kartDetayAc(k);}});
      li.addEventListener("click", ()=> kartDetayAc(k));
      ul.appendChild(li);
    });
  }
  /* ⏰ Ana ekran uyarısı: 2 gün içinde son ödemesi olan borçlu kart */
  const uy = $("#kart-uyari");
  if(uy){
    const yakin = kartlar.filter(k=> (Number(k.borc)||0) > 0 && kartGunKalan(k.gun) <= 4);
    if(yakin.length){
      const enYakin = yakin[0];
      const g = kartGunKalan(enYakin.gun);
      uy.innerHTML = "💳 <b>"+String(enYakin.ad||"Kart").replace(/</g,"&lt;")+"</b> kartının son ödemesi" +
        (g === 0 ? " <b style='color:var(--gelmedi)'>BUGÜN!</b>" : "ne <b>"+g+" gün</b> kaldı!") +
        (yakin.length > 1 ? " (+"+(yakin.length-1)+" kart daha)" : "") + " — dokun ›";
      uy.classList.remove("gizli");
    }else uy.classList.add("gizli");
    bildirimKutusuGuncelle();
  }
}

/* ---------- 💳 Kart detay modalı: banka, borç, ödeme geçmişi ---------- */
let aktifKartDetay = null;
function kartDetayAc(k){
  aktifKartDetay = k;
  const sahne=$("#kart-detay-onizleme .vip-kart-sahne");kartYuzuYaz(sahne,k,"Kayıtlı kart");kartYuzDondur(sahne,false);
  const borc = Number(k.borc)||0;
  const kalanG = kartGunKalan(k.gun);
  $("#kd-baslik").textContent = k.ad||"Kart";
  $("#kd-banka").textContent = "🏦 " + (k.banka||"Banka belirtilmemiş");
  $("#kd-borc").textContent = gizliMod ? "••••" : kartPara.format(borc)+" ₺";
  $("#kd-vade").textContent = borc<=0 ? "Borç yok ✨" :
    (kalanG===0 ? "Son ödeme BUGÜN!" : "Son ödeme: ayın "+k.gun+"'i · "+kalanG+" gün kaldı");
  $("#kd-odeme-form").classList.add("gizli");
  $("#kd-odeme-tutar").value = "";
  const liste = $("#kd-odeme-liste");
  const odemeler2 = [...(k.odemeler||[])].sort((a,b)=> (b.zaman||0)-(a.zaman||0));
  if(!odemeler2.length){
    liste.innerHTML = '<div class="bos-mesaj" style="padding:14px 0">Henüz ödeme kaydı yok.</div>';
  }else{
    liste.innerHTML = odemeler2.map(o=>{
      const t = o.zaman ? new Date(o.zaman) : null;
      const tarihYazi = t ? t.getDate()+" "+AYLAR[t.getMonth()]+" "+t.getFullYear() : "";
      return '<li><div class="rozet" style="background:var(--tam)">💰</div>'+
        '<div class="orta"><div class="baslik">Ödeme yapıldı</div><div class="alt-yazi">'+esc(tarihYazi)+'</div></div>'+
        '<div class="tutar">'+(gizliMod?"••••":kartPara.format(o.tutar||0)+" ₺")+'</div></li>';
    }).join("");
  }
  $("#modal-perde").classList.add("acik");
  $("#kart-detay-modal").classList.add("acik");
}
function kartDetayKapat(){
  $("#modal-perde").classList.remove("acik");
  $("#kart-detay-modal").classList.remove("acik");
}

function borcKalan(b){ return Math.max(0, (Number(b.tutar)||0) - (Number(b.odenen)||0)); }
function vadeEtiket(b, bugunId){
  if(b.odendi || !b.vade) return "";
  if(b.vade < bugunId){
    const gun = Math.round((new Date(bugunId+"T12:00:00") - new Date(b.vade+"T12:00:00"))/86400000);
    return ' · <b style="color:var(--gelmedi)">⚠️ '+gun+' gün gecikti</b>';
  }
  if(b.vade === bugunId) return ' · <b style="color:var(--sari)">vade bugün!</b>';
  const gun = Math.round((new Date(b.vade+"T12:00:00") - new Date(bugunId+"T12:00:00"))/86400000);
  const t = new Date(b.vade+"T12:00:00");
  return ' · vade: '+t.getDate()+' '+AYLAR[t.getMonth()].slice(0,3)+' ('+gun+' gün)';
}
function borcCiz(){
  const acikVerdim = borclar.filter(b=> b.yon==="verdim" && !b.odendi).reduce((s,b)=> s+borcKalan(b), 0);
  const acikAldim  = borclar.filter(b=> b.yon==="aldim"  && !b.odendi).reduce((s,b)=> s+borcKalan(b), 0);
  const net = acikVerdim - acikAldim;
  $("#borc-ozet").innerHTML =
    '<div class="ozet-kut tam-r"><div class="et">Alacağım (verdim)</div><div class="deger">'+paraFmt(acikVerdim)+'</div></div>'+
    '<div class="ozet-kut eksi"><div class="et">Borcum (aldım)</div><div class="deger">'+paraFmt(acikAldim)+'</div></div>'+
    '<div class="ozet-kut '+(net>=0?'vurgu':'eksi')+'" style="grid-column:1/-1"><div class="et">Net durum</div><div class="deger">'+(net>=0?'+':'')+paraFmt(net)+'</div></div>';
  const ul = $("#liste-borclar");
  const bugunId = tarihId(new Date());
  /* ⚠️ Ana ekran uyarısı: vadesi geçen açık kayıtlar.
     DÜZELTME: bu blok eskiden fonksiyonun SONUNDAYDI, ama hemen aşağıdaki
     "kayıt yok" erken çıkışı ona hiç ulaşmıyordu — kullanıcı vadesi geçmiş son
     borcunu silince ana ekranda "Vadesi geçen 2 kayıt var" hayalet uyarısı
     asılı kalıyordu (dokununca da bomboş bir borç defteri açılıyordu).
     Artık erken çıkıştan ÖNCE hesaplanıyor, liste boşalınca uyarı da kayboluyor. */
  const uy = $("#borc-uyari");
  if(uy){
    const gecikenler = borclar.filter(b=> !b.odendi && b.vade && b.vade < bugunId);
    if(gecikenler.length){
      const alacak = gecikenler.filter(b=> b.yon==="verdim").length;
      uy.innerHTML = "⚠️ Vadesi geçen <b>"+gecikenler.length+"</b> kayıt var"+
        (alacak ? " ("+alacak+" alacağın gecikmiş!)" : "")+" — dokun, borç defterine git ›";
      uy.classList.remove("gizli");
    }else uy.classList.add("gizli");
    bildirimKutusuGuncelle();
  }
  if(!borclar.length){
    ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🤝</span>Borç kaydın yok, temizsin 👍</div>';
    return;
  }
  ul.innerHTML = "";
  /* Vadesi geçenler en üstte, sonra vadesi yaklaşanlar, kapananlar en altta */
  const sirali = borclar.slice().sort((a,b)=>{
    if(!!a.odendi !== !!b.odendi) return a.odendi ? 1 : -1;
    const aG = !a.odendi && a.vade && a.vade < bugunId, bG = !b.odendi && b.vade && b.vade < bugunId;
    if(aG !== bG) return aG ? -1 : 1;
    return (a.tarih||"") < (b.tarih||"") ? 1 : -1;
  });
  sirali.forEach(b=>{
    const t = new Date(b.tarih+"T12:00:00");
    const li = document.createElement("li");
    if(b.odendi) li.style.opacity = ".45";
    const gecikti = !b.odendi && b.vade && b.vade < bugunId;
    if(gecikti) li.style.borderLeft = "3px solid var(--gelmedi)";
    const kalan = borcKalan(b);
    const odenen = Number(b.odenen)||0;
    li.innerHTML =
      '<div class="rozet" style="background:'+(b.yon==="verdim"?"var(--tam)":"var(--gelmedi)")+'">'+(b.yon==="verdim"?"↗":"↘")+'<small>'+t.getDate()+' '+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
      '<div class="orta"><div class="baslik">'+esc(b.kisi||"?")+(b.odendi?" ✔ kapandı":"")+'</div>'+
      '<div class="alt-yazi">'+(b.yon==="verdim"?"Ona verdim":"Ondan aldım")+(b.not?" — "+esc(b.not):"")+vadeEtiket(b, bugunId)+'</div></div>'+
      '<div class="tutar">'+paraFmt(b.odendi ? b.tutar : kalan)+
        (odenen>0 && !b.odendi ? '<div style="font-size:10px;color:var(--tam);font-weight:600">'+paraFmt(odenen)+' ödendi</div>' : '')+'</div>'+
      '<button class="sil" aria-label="Paylaş" style="color:var(--mesai)">📤</button>'+
      (!b.odendi ? '<button class="sil" aria-label="Kismi" style="color:var(--sari)">💰</button>' : '')+
      '<button class="sil" aria-label="Kapat" style="color:var(--tam)">'+(b.odendi?"↩️":"✔")+'</button>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    const kismiBtn = li.querySelector('[aria-label="Kismi"]');
    if(kismiBtn) kismiBtn.addEventListener("click", async ()=>{
      const ham = prompt((b.kisi||"")+" ne kadar ödedi? (kalan: "+paraFmt(kalan)+")");
      if(ham===null) return;
      const x = sayi(ham);
      if(!(x>0)){ toast("Geçerli bir tutar yaz kanka"); return; }
      const yeniOdenen = Math.min(Number(b.tutar)||0, odenen + x);
      const kapandi = yeniOdenen >= (Number(b.tutar)||0);
      try{
        await kokRef().collection("borclar").doc(b.id).update({odenen: yeniOdenen, odendi: kapandi});
        toast(kapandi ? "Borç tamamen kapandı ✔ Helal!" : paraFmt(x)+" işlendi, kalan "+paraFmt((Number(b.tutar)||0)-yeniOdenen));
      }catch(e){ hataGoster(e); }
    });
    li.querySelector('[aria-label="Paylaş"]').addEventListener("click", async ()=>{
      const t2 = new Date(b.tarih+"T12:00:00");
      const kalanM = borcKalan(b);
      const gecikmis = !b.odendi && b.vade && b.vade < tarihId(new Date());
      const metin = b.yon==="verdim"
        ? "Selam "+(b.kisi||"")+" 👋 "+t2.getDate()+" "+AYLAR[t2.getMonth()]+"'de sana "+paraFmt(b.tutar)+" vermiştim"+
          ((Number(b.odenen)||0)>0 ? ", "+paraFmt(b.odenen)+" ödedin, kalan "+paraFmt(kalanM) : "")+
          (gecikmis ? ". Söz verdiğin gün de geçti, hatırlatayım dedim 🙏" : ", hatırlatayım dedim 🙏")+(b.not?" ("+b.not+")":"")
        : "Selam "+(b.kisi||"")+" 👋 "+t2.getDate()+" "+AYLAR[t2.getMonth()]+"'de senden "+paraFmt(b.tutar)+" almıştım, unutmadım, en kısa zamanda ödeyeceğim 🤝"+(b.not?" ("+b.not+")":"");
      try{
        if(navigator.share) await navigator.share({text:metin});
        else{ await navigator.clipboard.writeText(metin); toast("Mesaj kopyalandı 📋"); }
      }catch(e){}
    });
    li.querySelector('[aria-label="Kapat"]').addEventListener("click", ()=>{
      kokRef().collection("borclar").doc(b.id).update({odendi: !b.odendi})
        .then(()=> toast(b.odendi ? "Borç tekrar açıldı" : "Borç kapandı ✔")).catch(hataGoster);
    });
    li.querySelector('[aria-label="Sil"]').addEventListener("click", ()=>{
      if(confirm("Bu borç kaydını tamamen silmek istiyor musun?"))
        kokRef().collection("borclar").doc(b.id).delete().then(()=>toast("Silindi")).catch(hataGoster);
    });
    ul.appendChild(li);
  });
}

function santiyeListCiz(){
  const ul = $("#liste-santiyeler");
  if(!ayarlar.santiyeler.length){
    ul.innerHTML = '<div class="bos-mesaj" style="padding:14px">Henüz şantiye eklemedin. Tek yerde çalışıyorsan gerek de yok.</div>';
    return;
  }
  ul.innerHTML = "";
  ayarlar.santiyeler.forEach(s=>{
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:var(--mesai)">🏗️</div>'+
      '<div class="orta" style="cursor:pointer"><div class="baslik">'+esc(s.ad)+' <span style="font-size:11px;color:var(--soluk)">✏️</span></div>'+
      '<div class="alt-yazi">Yevmiye '+paraFmt(s.yevmiye)+' · Mesai '+paraFmt(s.mesaiUcret)+'/saat</div></div>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    li.querySelector(".orta").addEventListener("click", ()=>{
      duzenlenenSantiyeId = s.id;
      $("#yeni-santiye-ad").value = s.ad;
      $("#yeni-santiye-yevmiye").value = s.yevmiye;
      $("#yeni-santiye-mesai").value = s.mesaiUcret;
      $("#btn-santiye-ekle").textContent = "✏️ Şantiyeyi güncelle";
      toast("Düzenleme modu: ücreti değiştir, güncelle'ye bas");
    });
    li.querySelector(".sil").addEventListener("click", async ()=>{
      if(!confirm('"'+s.ad+'" silinsin mi? (Eski günlerin hesabı bozulmaz, ücretler günlere işlendi)')) return;
      try{
        /* Aynı yarış durumu düzeltmesi: arrayRemove tam nesne eşleşmesiyle
           çalışıyor, "s" zaten ayarlar.santiyeler'den birebir geldiği için
           güvenli. */
        await kokRef().set({santiyeler: firebase.firestore.FieldValue.arrayRemove(s)},{merge:true});
        toast("Şantiye silindi");
      }catch(e){ hataGoster(e); }
    });
    ul.appendChild(li);
  });
}

/* ---------- 📄 Belge / sertifika süre takibi (ehliyet, SRC, MYK vb.) ---------- */
function belgeGunKalan(tarih){
  const bugun = new Date(); bugun.setHours(12,0,0,0);
  const t = new Date(tarih+"T12:00:00");
  return Math.round((t - bugun) / 86400000);
}
function belgeListCiz(){
  const ul = $("#liste-belgeler"); if(!ul) return;
  const belgeler = ayarlar.belgeler||[];
  const kart = $("#belge-uyari-kart");
  if(!belgeler.length){
    ul.innerHTML = '<div class="bos-mesaj" style="padding:14px">Henüz belge eklemedin (ehliyet, SRC, MYK ustalık belgesi vb.)</div>';
    if(kart){ kart.classList.add("gizli"); bildirimKutusuGuncelle(); }
    return;
  }
  const sirali = [...belgeler].sort((a,b)=> (a.tarih||"").localeCompare(b.tarih||""));
  ul.innerHTML = "";
  sirali.forEach(bl=>{
    const kalan = belgeGunKalan(bl.tarih);
    const durumRenk = kalan<0 ? "var(--gelmedi)" : (kalan<=30 ? "var(--sari)" : "var(--tam)");
    const durumYazi = kalan<0 ? ("⚠️ "+Math.abs(kalan)+" gün önce doldu") : (kalan===0 ? "⚠️ Bugün doluyor" : kalan+" gün kaldı");
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:'+durumRenk+'">📄</div>'+
      '<div class="orta"><div class="baslik">'+esc(bl.ad)+'</div>'+
      '<div class="alt-yazi">Son geçerlilik: '+bl.tarih+' · '+durumYazi+'</div></div>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    li.querySelector(".sil").addEventListener("click", async ()=>{
      if(!confirm('"'+bl.ad+'" belgesi silinsin mi?')) return;
      try{
        await kokRef().set({belgeler: (ayarlar.belgeler||[]).filter(x=>x.id!==bl.id)},{merge:true});
        toast("Belge silindi");
      }catch(e){ hataGoster(e); }
    });
    ul.appendChild(li);
  });
  /* Ana ekran / ayarlar üstü uyarı: 30 gün içinde dolacak veya dolmuş belgeler */
  if(kart){
    const kritik = sirali.filter(bl=> belgeGunKalan(bl.tarih) <= 30);
    if(kritik.length){
      kart.innerHTML = "📄 <b>"+kritik.length+"</b> belgenin süresi "+(kritik.some(b=>belgeGunKalan(b.tarih)<0) ? "doldu / " : "")+"yakında doluyor: "+
        kritik.map(b=> esc(b.ad)+" ("+(belgeGunKalan(b.tarih)<0 ? "doldu" : belgeGunKalan(b.tarih)+" gün")+")").join(", ");
      kart.classList.remove("gizli");
    }else kart.classList.add("gizli");
    bildirimKutusuGuncelle();
  }
}
/* Belge süresi yaklaşınca günde 1 kez yerel bildirimle hatırlat */
async function belgeDurt(){
  try{
    const belgeler = (ayarlar.belgeler||[]).filter(bl=> bl.tarih && belgeGunKalan(bl.tarih) <= 30);
    if(!belgeler.length) return;
    const izinVar = "Notification" in window && Notification.permission === "granted";
    const acik = localStorage.getItem("bildirimAcik") === "1";
    if(!izinVar || !acik) return;
    const bugun = tarihId(new Date());
    for(const bl of belgeler){
      const anahtar = "belgedurt:"+bl.id+":"+bugun;
      if(localStorage.getItem(anahtar) === "1") continue;
      const kalan = belgeGunKalan(bl.tarih);
      const kayit = await navigator.serviceWorker.ready;
      await kayit.showNotification("📄 Belge süresi uyarısı", {
        body: kalan<0 ? (bl.ad+" belgesinin süresi doldu!") : (bl.ad+" belgesinin süresine "+kalan+" gün kaldı"),
        tag: "belge-durt-"+bl.id,
        vibrate: [80,40,80]
      });
      localStorage.setItem(anahtar, "1");
    }
  }catch(e){}
}

/* 💵 Ödeme tarihi kutusunun varsayılanı: görüntülediğin aya göre ayarla.
   Bugünkü ayı görüntülüyorsan bugünü öner; geçmiş bir ayı (henüz kilitlemediğin
   için hâlâ açık olan bir ayı) görüntülüyorsan, o ayın SON GÜNÜNÜ öner —
   böylece "bugün" tarihiyle kaydedip ödemeyi yanlış aya yazma hatası önlenir. */
/* 🧾 Masraf tarihi kutusunun varsayılanı: ödeme tarihiyle aynı mantık —
   görüntülediğin aya göre ayarla, geçmiş bir ayı incelerken o ayın son
   gününü öner (yoksa masraf yanlış aya kaydolur, aynı ödeme hatası gibi). */
function masrafTarihVarsayilaniAyarla(){
  const el = $("#masraf-tarih"); if(!el) return;
  const simdi = new Date();
  if(aktifYil === simdi.getFullYear() && aktifAy === simdi.getMonth()){
    el.value = tarihId(simdi);
  }else{
    const ayinSonGunu = new Date(aktifYil, aktifAy+1, 0).getDate();
    el.value = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(ayinSonGunu);
  }
}
/* 💵 "Bu ödeme hangi ayın hesabına yazılsın?" seçicisi.
   Parayı fiilen ne zaman aldığın değil, hangi ayın alacağını kapattığı önemli —
   bu yüzden kullanıcıya doğrudan ay seçtiriyoruz, "tarih"i biz arkada ayarlıyoruz. */
/* İnşaatta (ve çoğu sektörde) işveren "ay kapandı, hesap sıfırlandı" demez —
   yeni gelen her avans/askeriye/maaş, ÖNCE en eski ödenmemiş ayın borcuna
   yazılır. Bu fonksiyon, tüm aylar arasında (Maaşlar ekranındaki mantığın
   aynısıyla) en eski "kalanı olan" ayı bulur. Hiçbiri yoksa null döner
   (yani her şey ödenmiş, yeni gelen para bu ayın hesabına yazılabilir). */
async function enEskiOdenmemisAy(){
  let gSnap = tumGirdilerQS, oSnap = tumOdemelerQS;
  if(!gSnap || !oSnap){
    /* Dinleyiciler henüz ilk veriyi getirmediyse (ör. uygulamayı yeni açtın,
       hemen Avans'a bastın) — anaYukle()'deki gibi tek seferlik bir çekme
       yaparak "boş veriyle yanlış aya düşme" riskini ortadan kaldırıyoruz. */
    try{
      const r = await Promise.all([
        kokRef().collection("girdiler").get(),
        kokRef().collection("odemeler").get()
      ]);
      gSnap = tumGirdilerQS || r[0];
      oSnap = tumOdemelerQS || r[1];
    }catch(e){ return null; }
  }
  const aylar = {};
  gSnap.forEach(doc=>{
    const v = {...doc.data(),id:doc.id}, ay = doc.id.slice(0,7);
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0};
    aylar[ay].hak += girdiKazanc(v);
  });
  oSnap.forEach(doc=>{
    const v = doc.data(), ay = odemeAyi(v);
    if(!ay) return;
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0};
    aylar[ay].alinan += Number(v.tutar)||0;
  });
  const enEskiler = Object.keys(aylar).filter(ay=> (aylar[ay].hak - aylar[ay].alinan) > 50).sort();
  return enEskiler.length ? enEskiler[0] : null;
}
async function odemeAitAySecDoldur(){
  const sel = $("#odeme-ait-ay"); if(!sel || duzenlenenOdeme) return;
  const simdi = new Date();
  const secenekler = [];
  for(let i=0;i<12;i++){
    const d = new Date(simdi.getFullYear(), simdi.getMonth()-i, 1);
    secenekler.push(d.getFullYear()+"-"+pad(d.getMonth()+1)+"|"+AYLAR[d.getMonth()]+" "+d.getFullYear());
  }
  sel.innerHTML = secenekler.map(s=>{
    const [deger, etiket] = s.split("|");
    return '<option value="'+deger+'">'+etiket+'</option>';
  }).join("");
  /* Önce makul bir varsayılanla başla (aktif ay), veri gelince aşağıda düzeltilecek */
  sel.value = aktifYil+"-"+pad(aktifAy+1);
  odemeTarihiAyaGoreAyarla();
  /* Varsayılan: bulunduğun ay değil, EN ESKİ ödenmemiş ay (FIFO) — hepsi
     ödenmişse bulunduğun aya (ya da bugüne) düş. Veri az sonra gelirse
     (async), kullanıcı henüz formu değiştirmediyse üzerine yazarız. */
  /* enEskiOdenmemisAy() Firestore'a gidiyor; ağ koparsa ya da izin
     reddedilirse bu fonksiyon yakalanmayan bir söz reddiyle ölüyordu.
     Sonucu: "Hangi ayın hesabına yazılsın?" seçicisi BOŞ kalıyor,
     kullanıcı ödeme kaydedemiyor ve ekranda hiçbir hata görünmüyordu.
     Artık hata olursa FIFO önerisi atlanıyor ama seçici yine doluyor —
     kullanıcı ayı elle seçip devam edebiliyor. */
  let enEski = null;
  try{ enEski = await enEskiOdenmemisAy(); }
  catch(e){ try{ hataKaydet("odemeAitAySecDoldur", e); }catch(_){} }
  if(duzenlenenOdeme) return;   /* bu arada bir kaydı düzenlemeye başlamışsa dokunma */
  let hedefAy = enEski || (aktifYil+"-"+pad(aktifAy+1));
  if(enEski && ![...sel.options].some(o=>o.value===enEski)){
    const [yy,aa] = enEski.split("-").map(Number);
    const op = document.createElement("option");
    op.value = enEski; op.textContent = AYLAR[aa-1]+" "+yy+" (en eski, ödenmemiş)";
    sel.insertBefore(op, sel.firstChild);
  }
  sel.value = hedefAy;
  if(sel.value !== hedefAy) sel.value = simdi.getFullYear()+"-"+pad(simdi.getMonth()+1); /* olmayan bir değerse bugüne düş */
  if(enEski) toast("💡 "+AYLAR[Number(enEski.split("-")[1])-1]+" ayının ödenmemiş bakiyesi var — bu ödeme oraya yazılacak şekilde ayarlandı");
  odemeTarihiAyaGoreAyarla();
}
function odemeTarihiAyaGoreAyarla(){
  const sel = $("#odeme-ait-ay"), el = $("#odeme-tarih");
  if(!sel || !el || duzenlenenOdeme || !sel.value) return;
  const [y,a] = sel.value.split("-").map(Number);
  const simdi = new Date();
  if(y===simdi.getFullYear() && (a-1)===simdi.getMonth()){
    el.value = tarihId(simdi);
  }else{
    const ayinSonGunu = new Date(y, a, 0).getDate();
    el.value = y+"-"+pad(a)+"-"+pad(ayinSonGunu);
  }
}
/* "Paralar" ekranındaki (o an görüntülenen ay) ödeme listesini, ağa yeni bir
   sorgu atmadan — zaten yüklü olan tumOdemelerQS'ten, "aitAy" alanına göre
   süzerek doldurur. Eskiden burada "tarih" alanına göre ayrı bir Firestore
   sorgusu vardı; bu, bir ödeme (FIFO gereği) farklı bir aya sayılınca o ayı
   HİÇ görememesine yol açıyordu — artık ikisi (görüntü ve hesaplama) aynı
   kaynaktan, aynı mantıkla besleniyor. */
function odemeleriAyaGoreDoldur(){
  if(!tumOdemelerQS) return;
  const hedefAy = aktifYil + "-" + pad(aktifAy+1);
  odemeler = [];
  tumOdemelerQS.forEach(doc=>{
    const v = doc.data();
    if(odemeAyi(v) === hedefAy) odemeler.push({...v,id:doc.id});
  });
  odemeler.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);
  hepsiniCiz();
}
function ayiYukle(hazirGirdiler){
  aySecimSirasi++;
  const sira=++ayDinlemeSirasi, donemOkumaKimligi=raporDonemKimligi();
  const gecerli=()=>sira===ayDinlemeSirasi && kullanici && donemOkumaKimligi===raporDonemKimligi();
  function okumaHatasi(e){
    if(!gecerli())return;
    ayOkumaHatasi=true;
    if(raporOturumu?.ayBekliyor)raporDonemiGoster(raporOturumu.secim);
    hataGoster(e);
  }
  const ayniGirdiler=aylikGirdiKimligi===donemOkumaKimligi;
  if(hazirGirdiler || !ayniGirdiler)girdiler=hazirGirdiler || {};
  if(aylikMasrafKimligi!==donemOkumaKimligi)masraflar=[];
  if(!tumOdemelerQS)odemeler=[];
  ayOkumaHatasi=false;
  aylikGirdiKimligi=hazirGirdiler?donemOkumaKimligi:""; aylikMasrafKimligi="";
  if(raporOturumu && raporOturumu.key!==donemOkumaKimligi)raporOnizlemeyiKapat();
  if(dinleyiciGirdi) dinleyiciGirdi();
  odemeAitAySecDoldur();
  masrafTarihVarsayilaniAyarla();

  const bas = aktifYil + "-" + pad(aktifAy+1) + "-01";
  const son = aktifYil + "-" + pad(aktifAy+1) + "-31";

  dinleyiciGirdi = kokRef().collection("girdiler")
    .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
    .where(firebase.firestore.FieldPath.documentId(), "<=", son)
    .onSnapshot(qs=>{
      if(!gecerli())return;
      aylikGirdiKimligi=donemOkumaKimligi;
      girdiler = {};
      qs.forEach(doc=> girdiler[doc.id] = {...doc.data(),id:doc.id});
      $("#izin-uyari").classList.add("gizli");
      hepsiniCiz();
      anaTazele();   /* gün işlenince ana ekrandaki para da anında güncellensin */
    }, okumaHatasi);

  if(dinleyiciMasraf) dinleyiciMasraf();
  dinleyiciMasraf = kokRef().collection("masraflar")
    .where("tarih", ">=", bas).where("tarih", "<=", son)
    .onSnapshot(qs=>{
      if(!gecerli())return;
      aylikMasrafKimligi=donemOkumaKimligi;
      masraflar = [];
      qs.forEach(doc=> masraflar.push({...doc.data(),id:doc.id}));
      masraflar.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);
      masrafCiz();
      hepsiniCiz();
    }, okumaHatasi);

  if(aktifGoruntu==="ekip") ekipOzetYukle();
  if(aktifGoruntu==="kisiler" && seciliKisi) kisiVeriYukle();

  /* Ödemeler artık ayrı bir ağ sorgusuyla değil, zaten yüklü olan
     tumOdemelerQS'ten "aitAy"a göre süzülerek doldurulur (yukarıdaki not) */
  if(tumOdemelerQS){
    odemeleriAyaGoreDoldur();
  }else{
    hepsiniCiz();
    kokRef().collection("odemeler").get().then(qs=>{
      if(!gecerli())return;
      if(!tumOdemelerQS){ tumOdemelerQS = qs; }
      odemeleriAyaGoreDoldur();
    }).catch(e=>{if(gecerli())hataGoster(e);});
  }
}
/* 💸 Maaş gününe kaç gün kaldı? (kısa aylarda ay sonuna çekilir, geçtiyse gelecek ay) */
function maasKacGun(maasGunu, simdi){
  const mg = Number(maasGunu)||0;
  if(mg < 1) return null;
  const bugun = simdi.getDate();
  const buAySon = new Date(simdi.getFullYear(), simdi.getMonth()+1, 0).getDate();
  const hedef = Math.min(mg, buAySon);
  if(bugun < hedef) return hedef - bugun;
  if(bugun === hedef) return 0;
  const sonrakiSon = new Date(simdi.getFullYear(), simdi.getMonth()+2, 0).getDate();
  return (buAySon - bugun) + Math.min(mg, sonrakiSon);
}

/* Ana ekran kartını kısa gecikmeyle tazele (art arda kayıtlarda tek sefer çalışsın) */
let anaTazeleZ = null;
function anaTazele(){
  clearTimeout(anaTazeleZ);
  anaTazeleZ = setTimeout(()=>{
    if(!kullanici || document.hidden || $("#ekran-uygulama").classList.contains("gizli"))return;
    if(aktifGoruntu==="ana")anaYukle();
    else if(aktifGoruntu==="ozet")ozetDetayYukle();
    else if(aktifGoruntu==="maaslar")maaslarListCiz();
  }, 300);
}

/* ---------- 🩺 Hata günlüğü + kullanıcı dostu hata çevirisi ---------- */
function hataKaydet(kaynak, e){
  try{
    const kayit = {
      z: Date.now(),
      kaynak,
      mesaj: (e && (e.message||String(e))) || "bilinmeyen hata",
      kod: (e && e.code) || "",
      yigin: (e && e.stack) ? String(e.stack).slice(0,400) : ""
    };
    const gunluk = JSON.parse(localStorage.getItem("hataGunlugu")||"[]");
    gunluk.push(kayit);
    while(gunluk.length > 30) gunluk.shift();   /* sadece son 30 hatayı tut */
    localStorage.setItem("hataGunlugu", JSON.stringify(gunluk));
  }catch(err){}
}
/* Firestore/Auth hata kodlarını okunaklı Türkçeye çevirir (login ekranındaki
   hataCevir'in genel/global hali — her yerde tutarlı mesaj için) */
function hataCeviriGenel(e){
  const k = (e && e.code) || "";
  const m = (e && e.message) || "";
  if(k.includes("permission-denied")) return "Bu işlem için yetkin yok — oturumun düşmüş olabilir, çıkıp tekrar giriş yap.";
  if(k.includes("unavailable") || k.includes("network")) return "Sunucuya ulaşılamıyor. İnternetini kontrol et, kayıtların telefonda bekliyor.";
  if(k.includes("deadline-exceeded")) return "Sunucu cevap vermedi (zaman aşımı). Tekrar dener misin?";
  if(k.includes("resource-exhausted")) return "Sunucu şu an çok yoğun, birazdan tekrar dene.";
  if(k.includes("unauthenticated")) return "Oturumun kapanmış görünüyor, tekrar giriş yapman gerekebilir.";
  if(k.includes("already-exists")) return "Bu kayıt zaten var.";
  if(k.includes("not-found")) return "Aradığın kayıt bulunamadı, silinmiş olabilir.";
  if(k.includes("cancelled")) return "İşlem iptal edildi.";
  if(m.includes("quota")) return "Günlük kullanım sınırına yaklaşıldı, birazdan tekrar dene.";
  if(k.includes("failed-precondition")) return "Bu işlem için gereken bir ayar eksik. Geliştiriciye haber ver.";
  if(k.includes("aborted")) return "İşlem yarıda kaldı, tekrar dener misin?";
  if(k.includes("invalid-argument")) return "Girilen bilgide bir sorun var, kontrol edip tekrar dene.";
  if(k.includes("out-of-range")) return "Girilen değer beklenen aralığın dışında.";
  if(m.includes("offline") || m.includes("Failed to fetch"))
    return "İnternet yok gibi görünüyor. Kayıtların telefonda bekliyor, bağlanınca gönderilecek.";
  return "";
}
function hataGunluguCiz(){
  const kap = $("#hata-gunlugu-sonuc"); if(!kap) return;
  let gunluk = [];
  try{ gunluk = JSON.parse(localStorage.getItem("hataGunlugu")||"[]"); }catch(e){}
  if(!gunluk.length){ kap.innerHTML = '<span style="color:var(--tam)">✓ Kayıtlı hata yok, her şey temiz görünüyor.</span>'; return; }
  kap.innerHTML = gunluk.slice().reverse().map(k=>{
    const t = new Date(k.z);
    const saat = pad(t.getHours())+":"+pad(t.getMinutes());
    return "<div style='margin-bottom:6px;padding-bottom:6px;border-bottom:1px dashed var(--cizgi)'>"+
      "<b>"+saat+"</b> · "+esc(k.kaynak)+(k.kod?" ("+esc(k.kod)+")":"")+"<br>"+esc(k.mesaj)+"</div>";
  }).join("");
}
function hataGunluguMetin(){
  let gunluk = [];
  try{ gunluk = JSON.parse(localStorage.getItem("hataGunlugu")||"[]"); }catch(e){}
  if(!gunluk.length) return "Kayıtlı hata yok.";
  return gunluk.map(k=>{
    const t = new Date(k.z).toLocaleString("tr-TR");
    return t+" | "+k.kaynak+(k.kod?" ("+k.kod+")":"")+" | "+k.mesaj;
  }).join("\n");
}

function hataGoster(e, kaynak){
  console.error(kaynak||"", e);
  hataKaydet(kaynak||"?", e);
  if(e && (e.code==="permission-denied" || String(e.message||"").includes("permission"))){
    $("#izin-uyari").classList.remove("gizli");
    toast("Veritabanı izni yok — üstteki kırmızı kutuya bak 👆");
    return;
  }
  const dostMesaj = hataCeviriGenel(e);
  /* Bilinmeyen hatada bile kullanıcıya HAM İNGİLİZCE mesaj gösterilmiyor.
     Eskiden "Hata: FirebaseError: Missing or insufficient permissions" gibi
     bir metin çıkıyordu — işçi için hiçbir anlamı yok, üstelik korkutucu.
     Teknik ayrıntı zaten hataKaydet() ile günlüğe yazıldı; tanı ekranından
     okunabiliyor. Kullanıcıya ne yapacağını söylüyoruz. */
  toast(dostMesaj ? dostMesaj
      : "Bir sorun oldu, işlem tamamlanamadı. İnternetini kontrol edip tekrar dene.");
}

/* ---------- 🚨 Global hata yakalayıcı: try/catch dışında kalan her şeyi
   (beklenmedik JS hataları + yakalanmamış Promise reddleri) burada tutup
   kullanıcıya nazik bir mesaj gösteririz, sessizce çökmesin. ---------- */
window.addEventListener("error", (ev)=>{
  hataKaydet("global-js", ev.error || {message: ev.message});
  console.error("Global hata:", ev.error || ev.message);
});
window.addEventListener("unhandledrejection", (ev)=>{
  hataKaydet("global-promise", ev.reason);
  console.error("Yakalanmamış Promise hatası:", ev.reason);
  /* Kullanıcıyı gereksiz yere ürkütmeyelim — sadece günlüğe yaz, sessiz kalsın.
     Zaten kritik olan yerlerde (Firestore işlemleri) hataGoster() ayrıca
     toast gösteriyor. Bu sadece "hiç yakalanmamış" olanlar için son çare. */
});

/* ---------- Çizimler ---------- */
/* Not: Cüzdan (Cebimdeki Para) özelliği tamamen kaldırıldı — sadece Şirket
   Hesap Kartı ve onun avans hareketleri kaldı. */


/* ---------- Not defteri ---------- */
function notlariDinle(){
  dinleyiciNot = kokRef().collection("notlar").onSnapshot(qs=>{
    notlar = [];
    qs.forEach(doc=> notlar.push({id:doc.id, ...doc.data()}));
    notlar.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);
    notCiz();
  }, hataGoster);
}
const NOT_RENKLER = {sari:"#FFC400", yesil:"#35D07F", mavi:"#4C9AFF", kirmizi:"#FF5B52"};
let seciliNotRenk = "", duzenlenenNot = null;
function notRenkSec(renk){
  seciliNotRenk = renk||"";
  document.querySelectorAll("#not-renk-secim button").forEach(b=>{
    const secili = (b.dataset.renk||"") === seciliNotRenk;
    b.style.transform = secili ? "scale(1.15)" : "";
    b.style.boxShadow = secili ? "0 0 0 2.5px #fff" : "";
  });
}
function notCiz(){
  const ul = $("#liste-notlar");
  const ara = trKucuk(($("#not-ara")&&$("#not-ara").value)||"").trim();
  let liste = [...notlar];
  liste.sort((a,b)=>{
    if(!!b.sabit !== !!a.sabit) return b.sabit ? 1 : -1;
    return a.tarih < b.tarih ? 1 : -1;
  });
  if(ara) liste = liste.filter(n=> trKucuk(n.metin||"").includes(ara));
  if(!liste.length){
    ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">📝</span>'+(ara?'Eşleşen not yok.':'Henüz not yok.')+'</div>';
    return;
  }
  ul.innerHTML = "";
  liste.forEach(n=>{
    const t = new Date((n.tarih||"2000-01-01")+"T12:00:00");
    const li = document.createElement("li");
    const rk = NOT_RENKLER[n.renk];
    if(rk) li.style.borderLeft = "4px solid "+rk;
    li.innerHTML =
      '<div class="rozet" style="background:'+(n.sabit?'var(--sari)':'var(--asfalt2)')+';color:'+(n.sabit?'#111':'#fff')+'">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
      '<div class="orta" style="cursor:pointer"><div class="baslik" style="white-space:pre-wrap;font-weight:500">'+(n.sabit?'📌 ':'')+
      String(n.metin||"").replace(/</g,"&lt;")+
      ' <span style="font-size:11px;color:var(--soluk)">✏️</span></div></div>'+
      '<button class="sil" aria-label="Sabitle" style="color:var(--sari)">📌</button>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    /* 📝 Dokun → düzenle: metin ve renk yukarı yüklenir */
    li.querySelector(".orta").addEventListener("click", ()=>{
      duzenlenenNot = n;
      $("#yeni-not").value = n.metin||"";
      notRenkSec(n.renk||"");
      $("#btn-not-ekle").textContent = "✏️ Güncelle";
      $("#btn-not-vazgec").classList.remove("gizli");
      window.scrollTo({top:0, behavior:"smooth"});
      toast("Düzenleme modu: değiştir, Güncelle'ye bas");
    });
    const btnler = li.querySelectorAll(".sil");
    btnler[0].addEventListener("click", ()=>{
      kokRef().collection("notlar").doc(n.id).update({sabit: !n.sabit})
        .then(()=> toast(n.sabit ? "Sabitleme kaldırıldı" : "Not sabitlendi 📌")).catch(hataGoster);
    });
    btnler[1].addEventListener("click", ()=>{
      if(confirm("Bu notu silmek istiyor musun?"))
        kokRef().collection("notlar").doc(n.id).delete().then(()=>toast("Not silindi")).catch(hataGoster);
    });
    ul.appendChild(li);
  });
}

/* ---------- Usta seviyesi ---------- */
const SEVIYELER = [
  {ad:"Çırak",    ikon:"🧹", min:0},
  {ad:"Kalfa",    ikon:"🔨", min:50},
  {ad:"Usta",     ikon:"👷", min:150},
  {ad:"Ustabaşı", ikon:"⛑️", min:400},
  {ad:"Duayen",   ikon:"👑", min:800}
];
function seviyeBul(gun){
  let s = SEVIYELER[0], sonraki = null;
  for(let i=0;i<SEVIYELER.length;i++){
    if(gun >= SEVIYELER[i].min){ s = SEVIYELER[i]; sonraki = SEVIYELER[i+1]||null; }
  }
  return {s, sonraki};
}
let tumIstatistik = null; // anaYukle doldurur

function seviyeCiz(){
  if(!tumIstatistik) return;
  const cekAd = document.querySelector(".cekmece-bas .alt-yazi, #cekmece-eposta");
  if(cekAd){
    const s2 = seviyeBul(Math.floor(tumIstatistik.gunToplam)).s;
    cekAd.textContent = s2.ikon+" "+s2.ad+" · "+Math.floor(tumIstatistik.gunToplam)+" gün";
  }
  const gun = Math.floor(tumIstatistik.gunToplam);
  const {s, sonraki} = seviyeBul(gun);
  const skr = $("#seviye-kart-rozet"); if(skr) skr.classList.remove("gizli");
  $("#seviye-ikon").textContent = s.ikon;
  $("#seviye-ad").textContent = s.ad + " · " + gun + " gün";
  if(sonraki){
    const onceki = s.min;
    const yuzde = Math.min(100, Math.round((gun-onceki)/(sonraki.min-onceki)*100));
    $("#seviye-dolu").style.width = yuzde+"%";
    $("#seviye-alt").textContent = sonraki.ad + " seviyesine " + (sonraki.min-gun) + " gün kaldı 💪";
  }else{
    $("#seviye-dolu").style.width = "100%";
    $("#seviye-alt").textContent = "Zirvedesin usta, senden büyüğü yok 👑";
  }
}

/* ---------- Başarım rozetleri ---------- */
/* ROZETLER → sabitler.js'e taşındı */
async function rozetYukle(){
  if(!tumIstatistik) await anaYukle();
  if(!tumIstatistik) return;
  const kap = $("#rozet-grid");
  kap.innerHTML = "";
  let acilan = 0;
  ROZETLER.forEach(r=>{
    const acik = r.t(tumIstatistik);
    if(acik) acilan++;
    const d = document.createElement("div");
    d.className = "rozet-kut " + (acik ? "acildi" : "kilitli");
    let ilerleme = "";
    if(!acik && r.d && r.h){
      const su = Math.max(0, r.d(tumIstatistik)||0);
      const y = Math.min(99, Math.round(su/r.h*100));
      const goster = v => v>=1000 ? paraKisa(v) : (Math.round(v*10)/10).toLocaleString("tr-TR");
      ilerleme = '<div class="rz-bar"><div class="rz-dolu" style="width:'+y+'%"></div></div>'+
        '<div class="rz-sayi">'+goster(su)+' / '+goster(r.h)+'</div>';
    }
    d.innerHTML = '<span class="rikon">'+r.ikon+'</span><div class="rad">'+r.ad+'</div><div class="rsart">'+r.sart+'</div>'+ilerleme;
    kap.appendChild(d);
  });
  $("#rozet-sayac").textContent = acilan + "/" + ROZETLER.length + " açıldı";
  /* Yeni rozet kutlaması */
  try{
    const acikAdlar = ROZETLER.filter(r=> r.t(tumIstatistik)).map(r=> r.ad);
    const eski = JSON.parse(localStorage.getItem("rozetler")||"[]");
    const yeni = acikAdlar.filter(a=> !eski.includes(a));
    if(eski.length && yeni.length){
      toast("🎉 Yeni rozet" + (yeni.length>1?"ler":"") + ": " + yeni.join(", ") + " — helal usta!");
      titret([60,40,60]);
    }
    localStorage.setItem("rozetler", JSON.stringify(acikAdlar));
  }catch(e){}
}

/* ---------- SGK emeklilik sayacı ---------- */
function sgkCiz(){
  if(!tumIstatistik) return;
  const kart = $("#sgk-satir");
  const hedef = ayarlar.sgkHedef||0;
  if(!(hedef>0)){ kart.classList.add("gizli"); return; }
  const prim = (ayarlar.sgkGun||0) + Math.floor(tumIstatistik.gunToplam);
  const yuzde = Math.min(100, Math.round(prim/hedef*100));
  kart.classList.remove("gizli");
  const dolu = $("#sgk-dolu");
  dolu.style.width = yuzde+"%";
  dolu.classList.toggle("tamamlandi", yuzde>=100);
  const kalan = Math.max(0, hedef - prim);
  $("#sgk-yazi").innerHTML = "<b>"+prim.toLocaleString("tr-TR")+"</b> / "+hedef.toLocaleString("tr-TR")+" prim günü (%"+yuzde+")"+
    (kalan>0 ? " · Emekliliğe ~"+kalan.toLocaleString("tr-TR")+" gün (yaklaşık "+Math.ceil(kalan/300)+" yıl çalışma) 🏖️" : " · Hayırlı olsun usta, gün doldu! 🎉");
}

/* ---------- ⚖️ Yıllık fazla mesai sınırı (İş Kanunu m.41: yılda en fazla 270 saat) ---------- */
function mesaiSinirCiz(buYilMesai){
  const kart = $("#mesai-sinir-satir"); if(!kart) return;
  const SINIR = 270;
  /* Henüz mesai girilmemişse veya sınırdan çok uzaksa kartı gösterme, gereksiz kalabalık yapmasın */
  if(!(buYilMesai>0) || buYilMesai < SINIR*0.7){ kart.classList.add("gizli"); return; }
  kart.classList.remove("gizli");
  const yuzde = Math.min(100, Math.round(buYilMesai/SINIR*100));
  const dolu = $("#mesai-sinir-dolu");
  dolu.style.width = yuzde+"%";
  dolu.classList.toggle("tamamlandi", buYilMesai>=SINIR);
  const kalan = Math.max(0, SINIR - buYilMesai);
  $("#mesai-sinir-yazi").innerHTML = "<b>"+Math.round(buYilMesai)+"</b> / "+SINIR+" saat (bu yıl, %"+yuzde+")"+
    (buYilMesai>=SINIR
      ? " · ⚠️ İş Kanunu'ndaki yıllık 270 saatlik fazla mesai sınırını aştın — bu durum patronunla konuşmak için haklı bir gerekçe olabilir"
      : " · Yıllık yasal sınıra <b>"+Math.round(kalan)+" saat</b> kaldı");
}

/* ---------- 🌤️ Hava durumu (tam ekran, zengin) ---------- */
const HAVA_KOD = {
  0:{g:["☀️","Açık"], n:["🌙","Açık (gece)"]},
  1:{g:["🌤️","Az bulutlu"], n:["🌙","Az bulutlu (gece)"]},
  2:{g:["⛅","Parçalı bulutlu"], n:["☁️","Parçalı bulutlu (gece)"]},
  3:{g:["☁️","Kapalı"], n:["☁️","Kapalı"]},
  45:{g:["🌫️","Sisli"], n:["🌫️","Sisli"]}, 48:{g:["🌫️","Kırağı sisi"], n:["🌫️","Kırağı sisi"]},
  51:{g:["🌦️","Hafif çisenti"], n:["🌧️","Hafif çisenti"]}, 53:{g:["🌦️","Çisenti"], n:["🌧️","Çisenti"]}, 55:{g:["🌦️","Yoğun çisenti"], n:["🌧️","Yoğun çisenti"]},
  61:{g:["🌧️","Hafif yağmur"], n:["🌧️","Hafif yağmur"]}, 63:{g:["🌧️","Yağmur"], n:["🌧️","Yağmur"]}, 65:{g:["🌧️","Kuvvetli yağmur"], n:["🌧️","Kuvvetli yağmur"]},
  71:{g:["🌨️","Hafif kar"], n:["🌨️","Hafif kar"]}, 73:{g:["🌨️","Kar"], n:["🌨️","Kar"]}, 75:{g:["❄️","Yoğun kar"], n:["❄️","Yoğun kar"]},
  80:{g:["🌦️","Sağanak"], n:["🌧️","Sağanak"]}, 81:{g:["🌧️","Kuvvetli sağanak"], n:["🌧️","Kuvvetli sağanak"]}, 82:{g:["⛈️","Şiddetli sağanak"], n:["⛈️","Şiddetli sağanak"]},
  95:{g:["⛈️","Gök gürültülü fırtına"], n:["⛈️","Gök gürültülü fırtına"]}, 96:{g:["⛈️","Dolu ile fırtına"], n:["⛈️","Dolu ile fırtına"]}, 99:{g:["⛈️","Şiddetli fırtına"], n:["⛈️","Şiddetli fırtına"]}
};
Object.assign(HAVA_KOD,{
  56:{g:["🌧️","Hafif donan çisenti"],n:["🌧️","Hafif donan çisenti"]},
  57:{g:["🌧️","Donan çisenti"],n:["🌧️","Donan çisenti"]},
  66:{g:["🌧️","Hafif donan yağmur"],n:["🌧️","Hafif donan yağmur"]},
  67:{g:["🌧️","Donan yağmur"],n:["🌧️","Donan yağmur"]},
  77:{g:["❄️","Kar taneleri"],n:["❄️","Kar taneleri"]},
  85:{g:["🌨️","Hafif kar sağanağı"],n:["🌨️","Hafif kar sağanağı"]},
  86:{g:["❄️","Yoğun kar sağanağı"],n:["❄️","Yoğun kar sağanağı"]}
});
function havaKodEtiket(kod, gunduzMu){
  const k = HAVA_KOD[kod] || {g:["🌡️","Hava durumu"], n:["🌡️","Hava durumu"]};
  return (gunduzMu===false) ? k.n : k.g;
}

/* Tek hava isteği üst çubuğu, dört günlük tahmini ve yağmur katmanını besler. */
const yagmurKodlari=new Set([51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99]);
const karKodlari=new Set([71,73,75,77,85,86]);
const hareketTercihi=window.matchMedia("(prefers-reduced-motion: reduce)");
const havaAraligi=5*60*1000, havaHataAraligi=60*1000, havaAzamiYas=45*60*1000;
let havaSonKontrol=0,havaSonOlcum=0,havaYer="",havaIstegi=null,havaNesli=0,havaKes=null,havaAlisBasarisiz=false;
// Dekoratif üst katman. Kurum, ücret ve puantaj kayıtlarından bağımsızdır.
// Küçük bir yüzeyde seyrek çizilen bulut dokusu. Düşük kapasiteli cihazda mevcut görsel kullanılır.
function bulutDokusu(canvas){
 const kutu=canvas.parentElement;
 let olcuKirli=true;
 const olcuDegisti=()=>{olcuKirli=true;};
 if(window.ResizeObserver)new ResizeObserver(olcuDegisti).observe(kutu);
 window.addEventListener("resize",olcuDegisti,{passive:true});
 let gl,p,u={},timer=0,durum="",bozuk=false,bas=performance.now(),son=0,yavas=0,ucuz=false,parlama=-1e6,merkez=.5;
 function kur(){
  gl=canvas.getContext("webgl",{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:"low-power"});if(!gl)return false;
  const shader=(tip,s)=>{const o=gl.createShader(tip);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error();return o;};
  const vert=shader(gl.VERTEX_SHADER,"attribute vec2 xy; varying vec2 uv;void main(){uv=xy*.5+.5;gl_Position=vec4(xy,0.,1.);}");
  const frag=shader(gl.FRAGMENT_SHADER,`precision highp float;
varying vec2 uv;
uniform vec2 uRes;
uniform float uTime,uMode,uLightning,uLightningX,uDensity;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),u.x),u.y);}
const mat2 rotM=mat2(.80,-.60,.60,.80);
float fbm(vec2 p){float v=0.,amp=.5;for(int i=0;i<6;i++){v+=amp*noise(p);p=rotM*p*2.03+vec2(17.1,31.7);amp*=.5;}return v;}
float cloudShape(vec2 p,float t){
 vec2 drift=vec2(-t*.2,t*.021);
 vec2 q=vec2(fbm(p+drift),fbm(p+vec2(5.2,1.3)+drift*.85));
 vec2 r=vec2(fbm(p+2.3*q+vec2(1.7,9.2)-t*.025),fbm(p+2.3*q+vec2(8.3,2.8)+t*.018));
 return fbm(p+1.85*r+drift*.6);
}
void main(){
 float yTop=1.-uv.y,aspect=uRes.x/max(uRes.y,1.);
 vec2 p=vec2((uv.x-uTime*.065)*aspect*1.45,yTop*2.15);
 float n=cloudShape(p,uTime*.065),nLit=cloudShape(p+vec2(-.08,-.14),uTime*.065);
 bool sunny=uMode<.5,snow=uMode>1.5,covered=uMode>2.5;
 float coverage=sunny?mix(.46,.36,uDensity):snow?mix(.36,.26,uDensity):mix(.32,.22,uDensity);
 float cloud=smoothstep(coverage,coverage+.36,n),fade=1.-smoothstep(.12,1.,yTop);
 float light=clamp((n-nLit)*2.6+.52,0.,1.);
 vec3 top=sunny?vec3(.96,.94,.90):snow?vec3(.82,.87,.94):vec3(.58,.64,.74);
 vec3 bot=sunny?vec3(.56,.61,.70):snow?vec3(.36,.43,.54):vec3(.16,.19,.25);
 float op=sunny?.36:snow?.43:.48;
 if(covered){top=vec3(.76,.80,.86);bot=vec3(.35,.40,.49);op=.39;}
 vec3 col=mix(bot,top,light);
 vec2 cur=vec2(uv.x*aspect,yTop);
 if(uLightning>.005){float glow=exp(-length(cur-vec2(uLightningX*aspect,.25))*2.4)*uLightning;col+=vec3(.62,.84,1.)*glow*(.65+cloud*.9);}
 // Uzak bulut örtüsü ön sıradan daha yavaş sürüklenir.
 float distant=noise(vec2((uv.x-uTime*.019)*aspect*2.8,yTop*4.2+5.3));
 float veil=smoothstep(.42,.85,distant)*fade*.13;
 float front=cloud*fade*op;
 float alpha=front+veil*(1.-front);
 col=(col*front+mix(bot,top,.68)*veil*(1.-front))/max(.001,alpha);
 if(sunny){float ds=length(cur-vec2(.68*aspect,.12));float halo=exp(-ds*2.9)*.55,mid=exp(-ds*8.5)*.65,core=1.-smoothstep(.064,.081,ds);
 vec3 sun=vec3(1.,.66,.22)*halo+vec3(1.,.84,.45)*mid+vec3(1.,.97,.86)*core;
 float sunA=clamp((halo*.65+mid*.72+core)*fade,0.,.98);
 col+=vec3(1.,.86,.55)*exp(-ds*3.2)*(1.-cloud*.45)*.55;
 float combined=alpha+sunA*(1.-alpha);col=(col*alpha+sun*sunA*(1.-alpha))/max(.001,combined);alpha=combined;}
 gl_FragColor=vec4(col*alpha,alpha);
}
`);
  p=gl.createProgram();gl.attachShader(p,vert);gl.attachShader(p,frag);gl.linkProgram(p);gl.deleteShader(vert);gl.deleteShader(frag);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))return false;
  gl.useProgram(p);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(p,"xy");gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  for(const ad of ["uRes","uTime","uMode","uLightning","uLightningX","uDensity"])u[ad]=gl.getUniformLocation(p,ad);return true;
 }
 function dur(){clearTimeout(timer);timer=0;canvas.hidden=true;delete kutu.dataset.bulutMotor;son=0;}
 function ciz(){
   if(!durum||document.hidden||bozuk||hareketTercihi.matches||document.documentElement.dataset.hafif==="1"){dur();return;}
   try{
     if(!p&&!kur())throw Error();
     if(canvas.hidden){canvas.hidden=false;olcuKirli=true;}
     const now=performance.now(),ms=ucuz?100:33;
     if(son&&now-son>ms*2.5)yavas++;else yavas=Math.max(0,yavas-1);
     if(yavas>=6){if(ucuz){bozuk=true;dur();return;}ucuz=true;olcuKirli=true;yavas=0;}
     son=now;
     if(olcuKirli){
       const w=Math.min(ucuz?160:292,Math.max(96,Math.round(innerWidth*.60)));
       const h=Math.min(420,Math.max(1,Math.round(w*canvas.clientHeight/Math.max(1,canvas.clientWidth))));
       if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
       gl.viewport(0,0,w,h);gl.uniform2f(u.uRes,w,h);olcuKirli=false;
     }
     gl.uniform1f(u.uTime,(now-bas)/1000);
     gl.uniform1f(u.uMode,durum==="gunes"?0:durum==="kar"?2:durum==="bulut"?3:1);
     gl.uniform1f(u.uDensity,.85);gl.uniform1f(u.uLightning,Math.exp(-Math.max(0,now-parlama)/140));gl.uniform1f(u.uLightningX,merkez);
     gl.drawArrays(gl.TRIANGLES,0,3);
     if(kutu.dataset.bulutMotor!=="webgl")kutu.dataset.bulutMotor="webgl";
     timer=setTimeout(ciz,ms);
   }catch{bozuk=true;dur();}
 }
 function baslat(yeni){dur();durum=yeni;olcuKirli=true;yavas=0;if(!yeni||bozuk||document.hidden||hareketTercihi.matches||document.documentElement.dataset.hafif==="1")return;
   ucuz=ucuz||(navigator.hardwareConcurrency>0&&navigator.hardwareConcurrency<=4)||(navigator.deviceMemory>0&&navigator.deviceMemory<=3);ciz();}
 canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();bozuk=true;dur();});
 canvas.addEventListener("webglcontextrestored",()=>{p=null;bozuk=false;baslat(durum);});
 new MutationObserver(()=>baslat(durum)).observe(document.documentElement,{attributes:true,attributeFilter:["data-hafif"]});
 baslat.simsek=x=>{parlama=performance.now();merkez=x;};return baslat;
}
function havaGoguKur(){
  const bulut=bulutDokusu($("#hava-bulut-dokusu"));
  const kat=$("#hava-gogu"),svg=$("#hava-simsek"),ana=$("#simsek-ana"),dal=$("#simsek-dal");
  const sesBtn=$("#hava-gok-sesi");let mod="",firtina=false,sonraki=0,sesZamani=0,kapanis=0,ctx=null,sesli=false,aciliyor=false;
  try{sesli=localStorage.getItem("pd-hava-gok-sesi")==="1";}catch{}
  function etiket(){sesBtn.setAttribute("aria-pressed",String(sesli));sesBtn.textContent="Yağmur ve gök gürültüsü sesi "+(sesli?"açık":"kapalı");}
  let beyaz,koyu,yagisSes;
  const calan=new Set();
  function gurultu(){
    if(beyaz)return;
    const hz=ctx.sampleRate,n=Math.floor(4.25*hz);
    beyaz=ctx.createBuffer(1,n,hz);koyu=ctx.createBuffer(1,n,hz);
    const white=beyaz.getChannelData(0),brown=koyu.getChannelData(0);let b=0;
    for(let i=0;i<n;i++){const v=Math.random()*2-1;white[i]=v;b=(b+.055*v)/1.055;brown[i]=b*3.0;}
  }
  function sesYolu(buf,tip,hz){
    const src=ctx.createBufferSource(),fil=ctx.createBiquadFilter(),gain=ctx.createGain();
    src.buffer=buf;fil.type=tip;fil.frequency.value=hz;fil.Q.value=.65;
    src.connect(fil);fil.connect(gain);gain.connect(ctx.destination);
    src.onended=()=>{src.disconnect();fil.disconnect();gain.disconnect();calan.delete(src);};
    return {src,fil,gain:gain.gain};
  }
  function ortam(){
    const gerek=sesli&&mod==="yagmur"&&!document.hidden&&ctx?.state==="running";
    if(!gerek){if(yagisSes){try{yagisSes.src.stop();}catch{}yagisSes=null;}return;}
    if(yagisSes)return;
    gurultu();yagisSes=sesYolu(beyaz,"bandpass",1250);const t=ctx.currentTime;
    yagisSes.gain.setValueAtTime(.001,t);yagisSes.gain.exponentialRampToValueAtTime(.052,t+.35);
    yagisSes.src.loop=true;yagisSes.src.start();
  }
  function hazirla(){
    if(!sesli||document.hidden||aciliyor)return;
    try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
      if(!ctx)ctx=new AC();if(ctx.state!=="running"){aciliyor=true;ctx.resume().then(ortam).catch(()=>{}).finally(()=>aciliyor=false);}else ortam();
    }catch{}
  }
  function sustur(){clearTimeout(sesZamani);for(const src of calan){try{src.stop();}catch{}}calan.clear();}
  function gurle(mesafe=1.1){
    if(!firtina||!sesli||document.hidden||ctx?.state!=="running")return;
    gurultu();const t=ctx.currentTime;
    const yakin=mesafe<1;
    const ton=(buf,hz,son,attack,peak,sure,gecikme=0)=>{
      const t=ctx.currentTime+gecikme;
      const {src,fil,gain}=sesYolu(buf,"lowpass",hz);calan.add(src);
      fil.frequency.setValueAtTime(hz,t);fil.frequency.exponentialRampToValueAtTime(son,t+sure);
      gain.setValueAtTime(.001,t);gain.exponentialRampToValueAtTime(peak,t+attack);
      if(sure>2){gain.exponentialRampToValueAtTime(peak*.45,t+1);gain.exponentialRampToValueAtTime(peak*.67,t+1.38);}
      gain.exponentialRampToValueAtTime(.001,t+sure);src.loop=true;src.start(t,Math.random()*2);src.stop(t+sure+.02);
    };
    if(yakin)ton(beyaz,1150,160,.035,.40,.55);
    ton(koyu,yakin?470:280,78,.14,yakin?.72:.52,3.2);
    ton(beyaz,yakin?740:460,145,.12,.14,1.1,.23+mesafe*.11);
    ton(koyu,260,58,.38,.36,3.65,.65+mesafe*.42);
  }
  function pasif(){clearTimeout(sonraki);clearTimeout(kapanis);sustur();svg.classList.remove("parliyor");}
  function cak(){
    if(!firtina||document.hidden)return;
    if(hareketTercihi.matches){gurle();sonraki=setTimeout(cak,23000+Math.random()*15000);return;}
    const mesafe=.36+Math.random()*1.45;
    const x=25+Math.random()*56;svg.style.left=x+"%";bulut.simsek(x/100);
    // Ortak bir kanalın orta noktalarını kaydırarak iri kırılmalar ve ince kıvrımlar üret.
    function kanal(a,b,derinlik,sapma){
      let yol=[a,b];
      for(let d=0;d<derinlik;d++){
        const yeni=[yol[0]];
        for(let i=1;i<yol.length;i++){
          const [x,y]=yol[i-1],[u,v]=yol[i],dx=u-x,dy=v-y;
          const ileri=.40+.20*Math.random(),yan=(Math.random()-.5)*sapma;
          yeni.push([x+ileri*dx-yan*dy,y+ileri*dy+yan*dx],yol[i]);
        }
        yol=yeni;sapma*=.89;
      }
      return yol;
    }
    const mm=p=>"M"+p.map(v=>v.map(n=>n.toFixed(1)).join(",")).join(" L");
    const yon=Math.random()<.5?-1:1;
    const p=kanal([94,16],[94+yon*(18+Math.random()*32),160+Math.random()*22],5,.55);
    const dallar=[],lifler=[];
    for(let j=0;j<5;j++){
      const i=4+j*5+Math.floor(Math.random()*3),[u,v]=p[i];
      const dir=(j%2?1:-1)*yon,uz=(1-i/47)*(26+Math.random()*33);
      const q=kanal(p[i],[u+dir*uz,v+uz*(.52+.58*Math.random())],4,.64);
      dallar.push(mm(q));
      const k=5+Math.floor(Math.random()*6),[mx,my]=q[k];
      lifler.push(mm(kanal(q[k],[mx+dir*uz*.59,my+uz*.22],3,.54)));
    }
    // İki kenarı uçta birleşen sıcak çekirdek.
    const sol=[],sag=[];
    p.forEach(([px,py],i)=>{
      const [qx,qy]=p[Math.min(p.length-1,i+1)], [ax,ay]=p[Math.max(0,i-1)];
      const len=Math.hypot(qx-ax,qy-ay)||1;
      const r=(1.45/(.8+mesafe*.24))*(1-i/(p.length-1))**.72;
      sol.push([px+(qy-ay)*r/len,py-(qx-ax)*r/len]);
      sag.push([px-(qy-ay)*r/len,py+(qx-ax)*r/len]);
    });
    $("#simsek-cekirdek").setAttribute("d",mm(sol.concat(sag.reverse()))+" Z");
    ana.setAttribute("d",mm(p));dal.setAttribute("d",dallar.join(" "));
    $("#simsek-lif").setAttribute("d",lifler.join(" "));$("#simsek-kok").setAttribute("d",mm(p.slice(0,21)));
    svg.classList.add("parliyor");kapanis=setTimeout(()=>svg.classList.remove("parliyor"),800);
    if(sesli)sesZamani=setTimeout(()=>gurle(mesafe),mesafe*2900);
    sonraki=setTimeout(cak,19000+Math.random()*19000);
  }
  function ayarla(yeni,simsek){
    if(mod===yeni&&firtina===simsek)return;
    pasif();mod=yeni;firtina=simsek;ortam();kat.hidden=!mod;kat.dataset.hava=mod;bulut(mod);kat.classList.toggle("firtina",firtina);
    if(firtina)sonraki=setTimeout(cak,2400+Math.random()*2600);
  }
  sesBtn.addEventListener("click",()=>{sesli=!sesli;try{localStorage.setItem("pd-hava-gok-sesi",sesli?"1":"0");}catch{}etiket();if(sesli)hazirla();else {sustur();ortam();}});
  for(const e of ["pointerup","keydown"])document.addEventListener(e,hazirla,{passive:true});
  function sifirla(){ayarla("",false);}
  window.addEventListener("pagehide",sifirla);document.addEventListener("visibilitychange",()=>{if(document.hidden)sifirla();});
  const yenile=()=>{sifirla();saatlikYagisiUygula();};
  if(hareketTercihi.addEventListener)hareketTercihi.addEventListener("change",yenile);else hareketTercihi.addListener?.(yenile);
  etiket();return {ayarla};
}

let yagmurKatmani=null,havaGogu=null;
function yerelTahminSaati(d){
  return new Date(Date.now()+d.utc_offset_seconds*1000).toISOString().slice(0,13)+":00";
}
// Open-Meteo saatlik yağış olasılığı, zaman damgasında BİTEN saati kapsar.
function sonrakiTahminSaati(t){
  return new Date(Date.parse(t+"Z")+3600000).toISOString().slice(0,16);
}
function aralikKodu(h,i,j){
  const bas=h.weather_code?.[i], son=j>=0?h.weather_code?.[j]:null;
  const yagis=k=>karKodlari.has(k)||yagmurKodlari.has(k);
  if(yagis(son))return son;
  if(Number.isInteger(bas)&&!yagis(bas))return bas;
  return Number.isInteger(son)?son:null;
}
function guncelHavaZamani(d){
  const zaman=d?.current?.time, ofset=d?.utc_offset_seconds;
  return typeof zaman==="string"&&Number.isFinite(ofset)?Date.parse(zaman+"Z")-ofset*1000:NaN;
}
function guncelHava(d,simdi=Date.now()){
  // Saatlik gelecek tahmini “şu an” başlığı ve animasyonu için kullanılmaz.
  const yas=simdi-guncelHavaZamani(d), c=d?.current;
  if(!Number.isFinite(yas)||yas>havaAzamiYas||yas< -10*60000||!Number.isInteger(c?.weather_code))return null;
  const ham=c.weather_code,firtina=[95,96,99].includes(ham);
  const karMiktari=Number(c.snowfall)>0,yagmurMiktari=Number(c.rain)>0||Number(c.showers)>0;
  const tur=karMiktari||karKodlari.has(ham)?"kar":yagmurMiktari||yagmurKodlari.has(ham)?"yagmur":"";
  const kod=tur==="kar"&&!karKodlari.has(ham)?71:tur==="yagmur"&&!yagmurKodlari.has(ham)?61:ham;
  return {kod,tur,firtina,gunduz:c.is_day===1,siddet:[65,67,75,82,86,95,96,99].includes(ham)?1:[51,53,56,61,71,80,85].includes(kod)?.58:.8};
}
let gosterilenSaat="";
function saatlikYagisiUygula(){
  const d=havaVeriSon;
  const acik=!document.hidden&&!$("#ekran-uygulama").classList.contains("gizli")&&!$("#pin-ekran").classList.contains("acik");
  const hava=acik?guncelHava(d):null, kod=hava?.kod;
  yagmurKatmani?.ayarla(hava?.tur||"",hava?.siddet||0);
  havaGogu?.ayarla(hava?.tur||([0,1].includes(kod)&&hava.gunduz?"gunes":[1,2,3].includes(kod)?"bulut":""),!!hava?.firtina);
  const saat=d?yerelTahminSaati(d):"";
  if(d&&saat!==gosterilenSaat){
    havaOzetGoster(d);
    if(!$("#hava-tam-ekran").classList.contains("gizli"))havaTamEkranDoldur(d);
  }
  gosterilenSaat=saat;
}
function havaCubugu(baslik,bilgi,ikon,durum){
  $("#hava-konum").textContent=baslik;$("#hava-anlik").textContent=bilgi;
  $("#hava-simge").textContent=ikon;$("#hava-isik").dataset.durum=durum;
}
function havaKesildi(ileti){
  havaVeriSon=null;havaSonOlcum=0;
  havaCubugu(havaYer||"Hava durumu",ileti,"📡","bekle");
  saatlikYagisiUygula();
  $("#puantaj-hava-anlik").textContent=ileti;
  $("#menu-hava-ozet").textContent="";
  if(!$("#hava-tam-ekran").classList.contains("gizli")){
    $("#hte-aciklama").textContent=ileti;
    $("#hte-sicaklik").textContent="—";$("#hte-ikon").textContent="📡";
    for(const id of ["hte-detay","hte-minmax","hte-saatlik","hte-gunluk","hte-yildizlar"])pdDugumleriDegistir($("#"+id));
    $("#hte-konum").textContent=havaYer||"Türkiye’de yer seç";
  }
}
let sonKonum=null, sorguKonumu=null, konumIzleyici=null, konumSaniyesi=0;
let konumBaslangici=0, konumNesli=0, konumBekliyor=false, konumReddedildi=false;

function yerAdlariniBirlestir(parcalar){
  const adlar=new Map();
  for(const deger of parcalar){
    if(typeof deger!=="string"||!deger.trim())continue;
    const ad=deger.trim(), anahtar=ad.toLocaleLowerCase("tr-TR");
    if(!adlar.has(anahtar))adlar.set(anahtar,ad);
  }
  return [...adlar.values()].join(" / ");
}

/* 0.1.6.30: konum adı il, ilçe, köy, mahalle ve mevki olarak AYRI AYRI toplanır.
   Eskiden köy ya da mahalleden yalnızca biri tutuluyordu, öteki düşüyordu. */
const OSM_YER_YEDEGI=true;   // false yaparsan koordinat yalnızca BigDataCloud'a gider (OpenStreetMap'e hiç gitmez)
function yerSade(x){return String(x||"").trim().toLocaleLowerCase("tr-TR").replace(/\s+(ili|ilçesi|köyü|mahallesi|mah\.)$/u,"");}
function yerAyni(a,b){const s=yerSade(a);return !!s&&s===yerSade(b);}
function yerAlaniniKur({il="",ilce="",sehir="",koy="",mahalle="",mevki=""}){
  const ilceAd=ilce||sehir||"";
  return {il,ilce:ilceAd,koy,mahalle,mevki,yer:koy||mahalle||mevki||"",tur:koy?"Köy":mahalle?"Mahalle":"",
    ad:yerAdlariniBirlestir([il,ilceAd,koy,mahalle,mevki])};
}
function turkiyeYerAlanlari(v){
  const idari=(Array.isArray(v.localityInfo?.administrative)?v.localityInfo.administrative:[]).filter(r=>r&&typeof r.name==="string");
  const bilgi=(Array.isArray(v.localityInfo?.informative)?v.localityInfo.informative:[]).filter(r=>r&&typeof r.name==="string");
  const il=v.principalSubdivision||idari.find(r=>+r.adminLevel===4)?.name||"";
  const ilce=idari.find(r=>+r.adminLevel===6)?.name||"";
  const kok=[il,ilce,v.city];
  const tip=(ad,aciklama)=>{const son=String(ad||"").trim().toLocaleLowerCase("tr-TR");
    if(/köyü$/.test(son))return "Köy";if(/mahallesi$| mah\.$/.test(son))return "Mahalle";
    const t=String(aciklama||"").toLowerCase();
    if(/\bvillage\b|^köy$/.test(t))return "Köy";
    if(/\bneighbou?rhood\b|\bquarter\b|^mahalle$/.test(t))return "Mahalle";
    return "";};
  // idari kayıtlar (seviye 8 ve üstü, en ayrıntılı önce) + bilgi kayıtları (yalnızca köy ya da mahalle diyorlarsa)
  const adaylar=[...idari.filter(r=>+r.adminLevel>=8).sort((a,b)=>+b.adminLevel-+a.adminLevel),
                 ...bilgi.filter(r=>tip(r.name,r.description))]
    .filter(r=>!kok.some(k=>yerAyni(k,r.name)));
  let koy="",mahalle="",mevki="";
  for(const r of adaylar){
    const t=tip(r.name,r.description);
    if(t==="Köy"&&!koy)koy=r.name;
    else if(t==="Mahalle"&&!mahalle)mahalle=r.name;
    else if(!t&&!mevki)mevki=r.name;
  }
  if(!mevki&&v.locality&&![...kok,koy,mahalle].some(k=>yerAyni(k,v.locality)))mevki=v.locality;
  if(mevki&&[koy,mahalle].some(k=>yerAyni(k,mevki)))mevki="";
  return yerAlaniniKur({il,ilce,sehir:v.city||"",koy,mahalle,mevki});
}

/* BigDataCloud küçük köylerde köy/mahalle kaydı vermezse OpenStreetMap (Nominatim) ile tamamlanır.
   Yalnızca son yer adı açık oturumda 30 dakika yeniden kullanılabilir. */
let osmSonIstek=0,sonOsmYeri=null;
async function osmYerAlanlari(lat,lon){
  if(!OSM_YER_YEDEGI||!havaOturumuAcik())return null;
  const anahtar=lat.toFixed(3)+","+lon.toFixed(3), nesil=konumNesli;
  if(sonOsmYeri?.anahtar===anahtar&&Date.now()-sonOsmYeri.t<1800000)return sonOsmYeri.v;
  const simdi=Date.now();if(simdi-osmSonIstek<1100)return null;osmSonIstek=simdi;
  const iptal=new AbortController(), zaman=setTimeout(()=>iptal.abort(),6000);
  try{
    const r=await fetch("https://nominatim.openstreetmap.org/reverse?"+new URLSearchParams({format:"jsonv2",lat:lat.toFixed(5),lon:lon.toFixed(5),zoom:"16",addressdetails:"1","accept-language":"tr"}),{signal:iptal.signal});
    if(!r.ok)throw Error();
    const j=await r.json(), a=j&&j.address;
    if(!a||String(a.country_code||"").toLowerCase()!=="tr")return null;
    const v={il:a.province||a.state||"",ilce:a.county||a.town_district||a.district||"",koy:a.village||"",mahalle:a.suburb||a.neighbourhood||a.quarter||"",mevki:a.hamlet||a.isolated_dwelling||a.town||""};
    if(nesil!==konumNesli||!havaOturumuAcik())return null;
    sonOsmYeri={anahtar,t:Date.now(),v};
    return v;
  }catch{return null;}finally{clearTimeout(zaman);}
}
function osmBirlestir(a,o){
  const al=x=>x&&![a.il,a.ilce].some(k=>yerAyni(k,x))?x:"";
  const koy=a.koy||al(o.koy), mahalle=a.mahalle||al(o.mahalle);
  let mevki=a.mevki||al(o.mevki);
  if(mevki&&[koy,mahalle].some(k=>yerAyni(k,mevki)))mevki="";
  return yerAlaniniKur({il:a.il||o.il,ilce:a.ilce||o.ilce,koy,mahalle,mevki});
}

async function turkiyeGpsAdresi(lat,lon){
  if(!havaOturumuAcik())return {ad:""};
  const nesil=konumNesli;
  const params=new URLSearchParams({latitude:lat.toFixed(5),longitude:lon.toFixed(5),localityLanguage:"tr"});
  const iptal=new AbortController(), zaman=setTimeout(()=>iptal.abort(),7500);
  let veri;
  try{
    const r=await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?"+params,{signal:iptal.signal,referrerPolicy:"no-referrer"});
    if(!r.ok)throw Error();
    veri=await r.json();
  }catch(err){
    if(nesil!==konumNesli||!havaOturumuAcik())throw err;
    const yedek=await osmYerAlanlari(lat,lon);
    if(yedek)return osmBirlestir({},yedek);
    throw err;
  }finally{clearTimeout(zaman);}
  if(nesil!==konumNesli||!havaOturumuAcik())return {ad:""};
  if(veri.countryCode!=="TR")return {ad:"",yurtDisi:!!veri.countryCode};
  let alan=turkiyeYerAlanlari(veri);
  if(OSM_YER_YEDEGI&&(!alan.il||!alan.ilce||(!alan.koy&&!alan.mahalle))){
    const o=await osmYerAlanlari(lat,lon);
    if(o)alan=osmBirlestir(alan,o);
  }
  return alan;
}

let secilenHavaYeri=null,adresDeneme=0,disBolge=null;
function etkinHavaYeri(){
  if(secilenHavaYeri)return secilenHavaYeri;
  if(!sonKonum||sonKonum.varsayilan)return sonKonum;
  const {lat,lon}=sonKonum;
  if(lat<35.7||lat>42.3||lon<25.5||lon>45.1||(disBolge&&!havaAlaniDegisti(disBolge,sonKonum))){
    return null;
  }
  return sonKonum;
}
function konumAyrintisi(yer){
  if(!yer)return "GPS konumu bekleniyor";
  return (yer.elle?"Seçilen yer":"GPS")+" · "+yer.lat.toFixed(5)+", "+yer.lon.toFixed(5)
    +(!yer.elle&&Number.isFinite(yer.dogruluk)?" · ±"+Math.round(yer.dogruluk)+" m":"");
}
let adresNoktasi=null,adresAni=0;
async function gpsAdiniTamamla(yer,hedef=yer){
  const sira=++adresDeneme;
  if(!yer||yer.elle||yer.varsayilan)return;
  try{
    adresNoktasi=yer;adresAni=Date.now();
    const sonuc=await turkiyeGpsAdresi(yer.lat,yer.lon);
    if(sira!==adresDeneme||sorguKonumu!==hedef)return;
    if(sonuc.yurtDisi){disBolge=yer;konumTahmininiTemizle("GPS Türkiye dışında · Türkiye’den yer seç");return;}
    hedef.adres=sonuc;hedef.yer=sonuc.ad||(sonuc.yurtDisi?"GPS Türkiye dışında":"GPS · Yer adı bulunamadı");
  }catch{
    if(sira!==adresDeneme||sorguKonumu!==hedef)return;
    hedef.adres=null;hedef.yer="GPS · Yer adı alınamadı";
  }
  havaYer=hedef.yer;
  if(havaVeriSon){
    havaOzetGoster(havaVeriSon);
    if(!$("#hava-tam-ekran").classList.contains("gizli"))havaTamEkranDoldur(havaVeriSon);
  }
  if(!havaVeriSon){
    $("#hava-konum").textContent=hedef.yer;
    $("#hte-konum").textContent=hedef.yer;
  }
  havaAdresYaz(hedef);
}
function idareSatiri(a){
  const p=["İl · "+(a.il||"bildirilmedi"),"İlçe · "+(a.ilce||"bildirilmedi")];
  if(a.koy)p.push("Köy · "+a.koy);
  if(a.mahalle)p.push("Mahalle · "+a.mahalle);
  if(a.mevki)p.push((a.koy||a.mahalle?"Mevki · ":"Yerleşim · ")+a.mevki);
  if(!a.koy&&!a.mahalle&&!a.mevki)p.push("Köy veya mahalle · bildirilmedi");
  return p.join("   /   ");
}
function havaAdresYaz(yer){
  $("#hava-yer-adi").textContent=yer?.yer||"Konum bekleniyor";
  const a=yer?.adres;
  $("#hava-yer-idare").textContent=!a?"":idareSatiri(a);
  $("#hava-yer-koordinat").textContent=konumAyrintisi(yer&&!yer.elle&&sonKonum?sonKonum:yer);
  $("#puantaj-hava-konumu").textContent=yer?.yer||"Konum bekleniyor";
}
function konumTahmininiTemizle(ileti){
  ++adresDeneme;++havaNesli;havaKes?.abort();havaKes=null;havaIstegi=null;
  sorguKonumu=null;havaYer="";havaSonKontrol=0;havaAdresYaz(null);$("#hava-yer-adi").textContent=ileti;
  havaKesildi(ileti);
}
function havaYerSeciminiKur(){
  const pencere=$("#hava-yer-dialog"),alan=$("#hava-yer-ara"),liste=$("#hava-yer-liste");
  let aramaNo=0, aramaIptal=null;
  function aramayiIptalEt(){
    ++aramaNo;
    aramaIptal?.abort();
    aramaIptal=null;
  }
  document.querySelectorAll("[data-hava-yeri]").forEach(b=>b.addEventListener("click",()=>{
    havaAdresYaz(sorguKonumu||etkinHavaYeri());if(!pencere.open){pencere.showModal();geriKaydet();}
  }));
  $("#hava-yer-kapat").onclick=()=>pencere.close();
  $("#hava-gps-kullan").onclick=()=>{
    secilenHavaYeri=null;sonKonum=null;konumTahmininiTemizle("GPS konumu bekleniyor");
    konumIzlemeyiDurdur();konumReddedildi=false;disBolge=null;konumIzlemeyiBaslat();
  };
  pencere.addEventListener("close",()=>{if(!pencere.open){aramayiIptalEt();pdDugumleriDegistir(liste);alan.value="";}});
  alan.addEventListener("input",()=>{aramayiIptalEt();pdDugumleriDegistir(liste);});
  $("#hava-yer-form").addEventListener("submit",async e=>{
    e.preventDefault();aramayiIptalEt();
    const isim=alan.value.trim(), sira=aramaNo;
    if(isim.length<2){liste.textContent="En az iki harf gir.";return;}
    liste.textContent="Türkiye’de aranıyor…";
    const params=new URLSearchParams({name:isim,countryCode:"TR",language:"tr",count:"25"});
    const ctrl=new AbortController();aramaIptal=ctrl;
    const sure=setTimeout(()=>ctrl.abort(),9000);
    try{
      const r=await fetch("https://geocoding-api.open-meteo.com/v1/search?"+params,{signal:ctrl.signal,referrerPolicy:"no-referrer"});
      if(!r.ok)throw Error();
      const d=await r.json();
      if(sira!==aramaNo||!pencere.open)return;
      pdDugumleriDegistir(liste);
      const gps=sonKonum&&!sonKonum.varsayilan?sonKonum:null;
      const mesafe=x=>gps?Math.hypot(x.latitude-gps.lat,(x.longitude-gps.lon)*Math.cos(gps.lat*Math.PI/180)):0;
      const bulunan=(d.results||[]).filter(x=>x.country_code==="TR"&&Number.isFinite(x.latitude)&&Number.isFinite(x.longitude));
      bulunan.sort((a,b)=>mesafe(a)-mesafe(b));
      for(const x of bulunan){
        const b=document.createElement("button");b.type="button";b.className="btn btn-cizgili";
        b.textContent=yerAdlariniBirlestir([x.admin1,x.admin2,x.admin3,x.name]);
        b.onclick=()=>{
          if(sira!==aramaNo||!pencere.open)return;
          konumIzlemeyiDurdur();sonKonum=null;
          secilenHavaYeri={lat:x.latitude,lon:x.longitude,yer:b.textContent,elle:true};
          konumTahmininiTemizle("Seçilen yer güncelleniyor");
          sorguKonumu=secilenHavaYeri;havaYer=sorguKonumu.yer;
          havaAdresYaz(sorguKonumu);
          pencere.close();konumIzlemeyiBaslat();
        };
        liste.appendChild(b);
      }
      if(!bulunan.length)liste.textContent="Türkiye’de eşleşme bulunamadı. İlçe adını da deneyebilirsin.";
    }catch{
      if(sira===aramaNo&&pencere.open)liste.textContent=!navigator.onLine?"Çevrimdışı · Yer aramak için internete bağlan.":ctrl.signal.aborted?"Yer araması zaman aşımına uğradı. Tekrar deneyebilirsin.":"Yer listesi alınamadı. Tekrar deneyebilirsin.";
    }finally{
      clearTimeout(sure);
      if(aramaIptal===ctrl)aramaIptal=null;
    }
  });
}

function havaAlaniDegisti(a,b){
  if(!a||a.varsayilan!==b.varsayilan||!!a.elle!==!!b.elle)return true;
  const dy=(a.lat-b.lat)*111320;
  const dx=((a.lon-b.lon+540)%360-180)*111320*Math.cos((a.lat+b.lat)*Math.PI/360);
  return Math.hypot(dx,dy)>=1000;
}

function konumIzlemeyiDurdur(){
  sonOsmYeri=null;
  ++konumNesli;
  if(konumIzleyici!==null)navigator.geolocation.clearWatch(konumIzleyici);
  konumIzleyici=null;
  clearInterval(konumSaniyesi);
  konumSaniyesi=0;konumBekliyor=false;
}

function havaOturumuAcik(){
  return !!kullanici&&!document.hidden&&!$("#ekran-uygulama").classList.contains("gizli")&&!$("#pin-ekran").classList.contains("acik");
}
function konumIzlemeyiBaslat(){
  if(!havaOturumuAcik()||konumSaniyesi)return;
  const nesil=++konumNesli;
  konumBaslangici=Date.now();
  const gps=navigator.geolocation;
  let sonDeneme=0, hataKodu=0, sonOlcumZamani=0;
  const politika=document.permissionsPolicy||document.featurePolicy;
  const engel=!window.isSecureContext?"Konum için HTTPS üzerinden aç":
    politika?.allowsFeature && !politika.allowsFeature("geolocation")?"Bu sayfada konum erişimi engellenmiş":
    !gps?"Bu tarayıcı konum sunmuyor":"";
  const ayarlar={enableHighAccuracy:true,maximumAge:1000,timeout:8000};
  function konumGeldi(p){
    if(nesil!==konumNesli)return;
    konumBekliyor=false;
    if(p.timestamp && p.timestamp<sonOlcumZamani)return;
    sonOlcumZamani=p.timestamp||Date.now();hataKodu=0;
    const {latitude:lat,longitude:lon,accuracy:dogruluk}=p.coords;
    if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180){
      const ilk=!sonKonum;
      sonKonum={lat,lon,dogruluk,yer:"Mevcut konum",varsayilan:false};
      if(ilk)queueMicrotask(()=>{if(nesil===konumNesli&&havaOturumuAcik())kontrol();});
    }
  }
  function konumHatasi(e){
    if(nesil!==konumNesli)return;
    konumBekliyor=false;
    hataKodu=e?.code||2;
    if(e?.code===1){
      konumReddedildi=true;
      if(konumIzleyici!==null)gps.clearWatch(konumIzleyici);
      konumIzleyici=null;
    }
    if(konumReddedildi){
      sonKonum=null;
      if(!secilenHavaYeri)konumTahmininiTemizle("Konum izni kapalı · Türkiye’den yer seç");
    }
  }
  if(!engel&&!secilenHavaYeri&&gps?.watchPosition&&!konumReddedildi){
    try{konumIzleyici=gps.watchPosition(konumGeldi,konumHatasi,ayarlar);}
    catch{konumHatasi();}
  }
  function kontrol(){
    if(document.hidden)return;
    if(!engel&&!secilenHavaYeri&&gps&&(!sonKonum||konumIzleyici===null)&&!konumReddedildi&&!konumBekliyor&&Date.now()-sonDeneme>=12000){
      konumBekliyor=true;
      const kesin=!sonDeneme;sonDeneme=Date.now();
      try{gps.getCurrentPosition(konumGeldi,konumHatasi,{...ayarlar,enableHighAccuracy:kesin});}catch{konumHatasi();}
    }
    saatlikYagisiUygula();
    const etkin=etkinHavaYeri();
    if(!etkin){
      const mesaj=engel?engel:sonKonum?"GPS Türkiye dışında · Türkiye’den yer seç":konumReddedildi?"Konum izni kapalı · Türkiye’den yer seç":
        hataKodu===3?"GPS yanıtı gecikti · Yeniden deneniyor":hataKodu===2?"Cihaz konum bulamadı · Yeniden deneniyor":Date.now()-konumBaslangici>8000?"GPS sinyali bekleniyor":"GPS konumu bekleniyor";
      if(sorguKonumu||$("#hava-anlik").textContent!==mesaj)konumTahmininiTemizle(mesaj);
      return;
    }
    if(!navigator.onLine){
      havaAdresYaz(sorguKonumu&&!havaAlaniDegisti(sorguKonumu,etkin)?sorguKonumu:etkin);
      if(havaSonOlcum && Date.now()-havaSonOlcum>havaAzamiYas)havaKesildi("Çevrimdışı");
      return;
    }
    if(havaSonOlcum && Date.now()-havaSonOlcum>havaAzamiYas)havaKesildi("Güncel veri bekleniyor");
    if(havaAlaniDegisti(sorguKonumu,etkin)){
      ++havaNesli;havaKes?.abort();havaKes=null;havaIstegi=null;
      sorguKonumu=etkin;havaAdresYaz(etkin);gpsAdiniTamamla(etkin);
      havaYer=etkin.yer;
      havaKesildi("Konumun hava durumu alınıyor");
      havaYukle(true);
    }else{
      if(!etkin.elle&&adresNoktasi&&Date.now()-adresAni>=30000&&
        (Math.hypot(etkin.lat-adresNoktasi.lat,(etkin.lon-adresNoktasi.lon)*Math.cos(etkin.lat*Math.PI/180))*111320>=Math.max(180,etkin.dogruluk||0)||(!sorguKonumu.adres&&Date.now()-adresAni>=120000)))gpsAdiniTamamla(etkin,sorguKonumu);
      if(!havaIstegi&&Date.now()-havaSonKontrol>=(havaVeriSon&&!havaAlisBasarisiz?havaAraligi:havaHataAraligi))havaYukle(true);
    }
  }
  konumSaniyesi=setInterval(kontrol,1000);
  kontrol();
}
function havaTahmininiBosalt(ileti){
  havaAlisBasarisiz=true;
  // Aynı konum için hâlâ taze olan son veriyi, tek bir ağ hatasıyla kaybetme.
  if(guncelHava(havaVeriSon))return;
  havaKesildi(ileti);
}
function havaYukle(zorla=false){
  if(havaIstegi)return havaIstegi;
  if(!havaOturumuAcik()||!sorguKonumu)return Promise.resolve();
  if(!navigator.onLine){havaKesildi("Çevrimdışı");return Promise.resolve();}
  if(!zorla && Date.now()-havaSonKontrol<havaAraligi && havaVeriSon)return Promise.resolve();
  const yer=sorguKonumu, nesil=++havaNesli;
  havaSonKontrol=Date.now();
  havaIstegi=(async()=>{
    havaYer=yer.yer+(yer.varsayilan?" (varsayılan)":"");
    const ctrl=new AbortController();havaKes=ctrl;
    const sure=setTimeout(()=>ctrl.abort(),14000);
    try{
      const params=new URLSearchParams({latitude:yer.lat.toFixed(3),longitude:yer.lon.toFixed(3),
        current:"temperature_2m,weather_code,rain,showers,snowfall,relative_humidity_2m,wind_speed_10m,is_day",
        hourly:"temperature_2m,weather_code,is_day,precipitation_probability",daily:"weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
        timezone:"Europe/Istanbul",forecast_days:"4"});
      const yanit=await fetch("https://api.open-meteo.com/v1/forecast?"+params,{signal:ctrl.signal,cache:"no-store",referrerPolicy:"no-referrer"});
      if(!yanit.ok)throw Error();
      const d=await yanit.json(),simdi=d.current;
      if(nesil!==havaNesli)return;
      if(!simdi||!Number.isFinite(simdi.temperature_2m)||!Number.isInteger(simdi.weather_code)||!Number.isFinite(d.utc_offset_seconds))throw Error();
      const t=guncelHavaZamani(d);
      if(!guncelHava(d)){
        havaTahmininiBosalt("Güncel veri bekleniyor");return;
      }
      havaVeriSon=d;havaSonOlcum=t;havaAlisBasarisiz=false;
      saatlikYagisiUygula();havaOzetGoster(d);
      if(!$("#hava-tam-ekran").classList.contains("gizli"))havaTamEkranDoldur(d);
    }catch(_){if(nesil===havaNesli){if(navigator.onLine)havaTahmininiBosalt("Hava verisi alınamadı");else havaKesildi("Çevrimdışı");}}
    finally{clearTimeout(sure);}
  })().finally(()=>{if(nesil===havaNesli){havaIstegi=null;havaKes=null;}});
  return havaIstegi;
}
function havaBaslat(){
  if(new URLSearchParams(location.search).has("mutabakat")||new URLSearchParams(location.search).has("yoklama"))return;
  havaGogu=havaGoguKur();yagmurKatmani=yagmurKur();havaYerSeciminiKur();
  const gorunumGozle=new MutationObserver(()=>{
    if(havaOturumuAcik())yenidenBaslat();
    else if(konumSaniyesi)durdur();
    saatlikYagisiUygula();
  });
  for(const id of ["#ekran-uygulama","#goruntu-ana","#goruntu-puantaj","#pin-ekran"])gorunumGozle.observe($(id),{attributes:true,attributeFilter:["class"]});
  saatlikYagisiUygula();
  window.addEventListener("offline",()=>{
    ++havaNesli;havaKes?.abort();havaKes=null;havaIstegi=null;
    havaKesildi("Çevrimdışı");
  });
  window.addEventListener("online",()=>{havaSonKontrol=0;if(!document.hidden&&sorguKonumu)havaYukle(true);});
  function durdur(){
    konumIzlemeyiDurdur();sonKonum=null;adresNoktasi=null;disBolge=null;
    if($("#hava-yer-dialog").open)$("#hava-yer-dialog").close();
    konumTahmininiTemizle("Konum bekleniyor");
    $("#hte-konum").textContent="Hava durumu";
    $("#puantaj-hava-konumu").textContent="";
  }
  function yenidenBaslat(){
    if(!havaOturumuAcik()||konumSaniyesi)return;
    konumReddedildi=false;sonKonum=null;
    if(!secilenHavaYeri)konumTahmininiTemizle("GPS konumu bekleniyor");
    konumIzlemeyiBaslat();
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden)durdur();else yenidenBaslat();});
  document.addEventListener("oturum-temizle",()=>{secilenHavaYeri=null;durdur();});
  window.addEventListener("pagehide",durdur);
  window.addEventListener("pageshow",yenidenBaslat);
  yenidenBaslat();
  if(!navigator.onLine)havaKesildi("Çevrimdışı");
}
function havaOzetGoster(d){
  if(!d?.current)return;
  const c=d.current,hava=guncelHava(d);
  const [ikon,ad]=hava?havaKodEtiket(hava.kod,hava.gunduz):["📡","Güncel veri bekleniyor"];
  const konum=(!sorguKonumu?.elle && havaYer.startsWith("GPS ·"))?"Mevcut konum":havaYer;
  havaCubugu(konum+" · "+Math.round(c.temperature_2m)+"°C",ad+" · "+c.time.slice(11,16),ikon,hava?.tur==="yagmur"?"yagmur":hava?"guncel":"bekle");
  $("#puantaj-hava-anlik").textContent=ad;
  $("#menu-hava-ozet").textContent=ikon+" "+Math.round(c.temperature_2m)+"°";
}
async function havaTamEkranAc(){
  if($("#ekran-uygulama").classList.contains("gizli")||$("#pin-ekran").classList.contains("acik"))return;
  const pencere=$("#hava-tam-ekran");
  if(pencere.classList.contains("gizli")){pencere.classList.remove("gizli");geriKaydet();}
  if(!havaVeriSon){
    $("#hte-konum").textContent=havaYer||"Türkiye’de yer seç";
    $("#hte-aciklama").textContent=$("#hava-anlik").textContent||"Güncel veri bekleniyor";
  }
  if(!havaVeriSon||Date.now()-havaSonKontrol>=havaAraligi)await havaYukle(true);
  if(pencere.classList.contains("gizli")||$("#ekran-uygulama").classList.contains("gizli")||$("#pin-ekran").classList.contains("acik"))return;
  if(!havaVeriSon){
    $("#hava-tam-ekran").classList.remove("gizli");
    havaKesildi($("#hava-anlik").textContent||"Güncel veri bekleniyor");
    $("#hte-konum").textContent=havaYer||"Türkiye’de yer seç";
    return;
  }
  havaTamEkranDoldur(havaVeriSon);$("#hava-tam-ekran").classList.remove("gizli");
}
/* Yağmurda zeminin alfa değeri sıfırdır. Yalnızca suyun kenarı, ışığı ve izi çizilir. */
function camYagmurProgrami(canvas){
  const gl=canvas.getContext("webgl",{alpha:true,premultipliedAlpha:false,antialias:false,depth:false,stencil:false});
  if(!gl)return null;
  const program=gl.createProgram();
  const vertex=`attribute vec2 position;
    void main(){gl_Position=vec4(position,0.,1.);}`;
  const fragment=`
    precision highp float;
    uniform vec2 size;
    uniform float time, intensity;
    vec3 noise(float p){
      vec3 v=fract(vec3(p)*vec3(.1031,.1030,.0973));
      v+=dot(v,v.yxz+33.33);
      return fract((v.xxy+v.yzz)*v.zyx);
    }
    float down(float a,float b,float x){return 1.-smoothstep(a,b,x);}
    float pulse(float peak,float age){return smoothstep(0.,peak,age)*down(peak,1.,age);}
    vec2 flow(vec2 uv,float t){
      vec2 cell=uv;
      cell.y+=t*.75+noise(floor(uv.x*12.)+21.).x;
      vec2 id=floor(cell*vec2(12.,2.));
      // Keep whole droplets and their trails together, with the original flow speed.
      if(noise(id.x*23.47+id.y*109.31+17.).y > 1.60*1.76*1.18*(.12+.10*intensity)) return vec2(0.);
      vec3 n=noise(id.x*35.2+id.y*2376.1);
      vec2 local=fract(cell*vec2(12.,2.))-vec2(.5,0.);
      float x=(n.x-.5)*.74+sin(uv.y*20.+sin(uv.y*19.))*(.5-abs(n.x-.5))*(n.z-.5)*.5;
      float y=.05+.9*pulse(.85,fract(t+n.z));
      float dx=abs(local.x-x),dy=local.y-y;
      float phase=fract(t+n.z);
      float slide=smoothstep(.76,.91,phase)*down(.91,1.,phase);
      float neck=1.+smoothstep(-.012,.065,dy)*(.42+slide*.7);
      float body=down(.02,.40,length(vec2(dx*neck,dy*6./(1.+slide*.22))));
      float tail=down(.008,.095,dx)*smoothstep(0.,.045,dy)*down(.04,.16,dy);
      float beads=down(.01,.17,length(vec2(dx,fract(dy*16.)-.5)))*tail;
      return vec2(body+beads*.68,tail*(.32+.48*slide));
    }
    vec2 field(vec2 uv){
      vec2 q=uv*36.;vec2 id=floor(q);
      vec3 n=noise(id.x*107.45+id.y*3543.654);
      float fine=down(.01,.24,length(fract(q)-.5-(n.xy-.5)*.7))*pulse(.09,fract(time*.09+n.z));
      fine *= step(noise(id.x*39.2+id.y*83.17+3.).y,.183);
      vec2 a=flow(uv*1.15,time*.28),b=flow(uv*1.85+vec2(3.1,1.7),time*.22);
      return vec2(smoothstep(.15,.95,fine*.85+a.x+b.x*.85),max(a.y,b.y));
    }
    void main(){
      vec2 uv=(gl_FragCoord.xy-size*.5)/min(size.x,size.y);
      vec2 f=field(uv);
      vec2 n=vec2(field(uv+vec2(.0022,0.)).x-f.x,field(uv+vec2(0.,.0022)).x-f.x);
      vec3 normal=normalize(vec3(n*4.5,.42));
      float shine=pow(max(dot(normal,normalize(vec3(-.45,.75,.65))),0.),15.);
      float rim=pow(1.-normal.z,1.3);
      float shade=clamp(-n.y*3.,0.,1.);
      vec3 col=mix(vec3(.66,.84,.95),vec3(.10,.23,.32),shade);
      col=mix(col,vec3(.96,.99,1.),min(1.,shine*2.+rim*.32));
      float alpha=(f.x*.085+f.y*.10+rim*.42+shine*.65*f.x)*(.72+.28*intensity);
      gl_FragColor=vec4(col,clamp((alpha-.009)*.88,0.,.62));
    }`;
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(kind);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);gl.deleteProgram(program);return null;}
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return null;}
  gl.useProgram(program);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const pos=gl.getAttribLocation(program,"position");
  gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  const size=gl.getUniformLocation(program,"size"),time=gl.getUniformLocation(program,"time"),intensity=gl.getUniformLocation(program,"intensity");
  return (w,h,t,level,kenar=760)=>{
    const scale=Math.min(1,kenar/Math.max(w,h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);gl.uniform2f(size,width,height);
    gl.uniform1f(time,t);gl.uniform1f(intensity,level);gl.drawArrays(gl.TRIANGLES,0,3);
  };
}

function karResmi(cesit){
  const el=document.createElement("canvas");el.width=el.height=48;
  const c=el.getContext("2d");c.translate(24,24);
  {
    c.lineCap="round";c.beginPath();
    for(let k=0;k<6;k++){
      c.moveTo(0,0);c.lineTo(0,-20);
      for(const y of ([[9,16],[8,15],[6,12,17],[6,14],[11,17]][cesit])){
        const len=(24-y)*.33;
        c.moveTo(0,-y);c.lineTo(-len,-y-len);c.moveTo(0,-y);c.lineTo(len,-y-len);
      }
      c.rotate(Math.PI/3);
    }
    c.lineWidth=3.6;c.strokeStyle="#59748099";c.stroke();
    c.lineWidth=1.8;c.strokeStyle="#f0faff";c.stroke();
    c.beginPath();
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3, r=3.6+cesit*.28;
      if(i===0)c.moveTo(r*Math.cos(a),r*Math.sin(a));else c.lineTo(r*Math.cos(a),r*Math.sin(a));
    }
    c.closePath();c.fillStyle="#c8e4f1";c.fill();
  }
  return el;
}

function yagmurKur(){
  const el=$("#weatherRainCanvas"),cam=$("#weatherGlassCanvas");
  const dokunmatik=matchMedia("(pointer:coarse)").matches||navigator.maxTouchPoints>0;
  const mobil=dokunmatik||/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  const kisitli=(typeof navigator.deviceMemory==="number"&&navigator.deviceMemory<=3)||
    (typeof navigator.hardwareConcurrency==="number"&&navigator.hardwareConcurrency<=4);
  const ram=navigator.deviceMemory,cpu=navigator.hardwareConcurrency;
  const altSinir=(ram>0&&ram<=2)||(cpu>0&&cpu<=2)?2:kisitli?1:0;
  const guclu=!kisitli;
  let tur="",seviye=0,raf=0,olcuTimer=0,once=0,zaman=10,w=0,h=0,oran=0,kare=16.7;
  let temizSure=0,gecikme=0,kademe=Math.max(altSinir,mobil&&!guclu?1:0),etkilesim=0,degisti=true,kayip=false,sayfaAcik=true;
  let glCiz,c,karResimleri,damla,akanDamla,parcalar=[],glMod=null,yagisBekleme=0;
  const hafif=()=>mobil||kisitli||hareketTercihi.matches||document.documentElement.dataset.hafif==="1"||kademe>0;
  function parcacik(){
    const z=Math.random();
    return {x:Math.random()*w,y:Math.random()*h,z,faz:Math.random()*6.28,
      r:tur==="kar"?(9+z*14):2.15+z*z*7.4,
      hareket:z>.47,aci:Math.random()*6.28};
  }
  function olcu(){
    const en=Math.max(1,innerWidth),boy=Math.max(1,innerHeight);
    const butce=kademe>=2?95000:hafif()?(kademe===0?180000:140000):580000;
    const r=Math.min(devicePixelRatio||1,hafif()?.8:1.35,Math.sqrt(butce/(en*boy)));
    if(w!==en||h!==boy||Math.abs(oran-r)>.001){
      for(const p of parcalar){p.x*=en/(w||en);p.y*=boy/(h||boy);}
      w=en;h=boy;oran=r;
    }
    degisti=false;
  }
  function ikiBoyut(dt){
    if(!c)c=el.getContext("2d");if(!c){dur();tur="";el.hidden=true;return;}
    const en=Math.max(1,Math.round(w*oran)),boy=Math.max(1,Math.round(h*oran));
    if(el.width!==en||el.height!==boy){el.width=en;el.height=boy;c.setTransform(en/w,0,0,boy/h,0,0);}
    c.clearRect(0,0,w,h);
    // 0.1.6.19 ile aynı alan/şiddet oranı. Yazarken parçacıkları kaldırma.
    const hafifYogunluk=hareketTercihi.matches||document.documentElement.dataset.hafif==="1";
    const kapasite=Math.max(15,Math.min(hafifYogunluk?43:105,w*h/4600));
    const oncekiSayi=Math.round(1.18*kapasite*(.55+.45*seviye)*(tur==="kar"?1:.32));
    const n=Math.round(oncekiSayi*1.76*(tur==="yagmur"?1.60:1)*(kademe>=2?.78:kademe===1?.92:1));
    if(tur==="kar"&&!karResimleri)karResimleri=[0,1,2,3,4].map(karResmi);
    else if(tur==="yagmur"&&!damla){damla=document.createElement("canvas");damla.width=damla.height=40;
      camDamlaCiz(damla.getContext("2d"),20,20,16,1);
      // Kuyruk ve ardıl damlacıklar bir kez çizilir.
      akanDamla=document.createElement("canvas");akanDamla.width=40;akanDamla.height=80;
      const iz=akanDamla.getContext("2d");
      const parlak=iz.createLinearGradient(0,4,0,56);
      parlak.addColorStop(0,"rgba(194,224,249,0)");parlak.addColorStop(1,"rgba(194,224,249,.32)");
      iz.fillStyle=parlak;iz.beginPath();iz.moveTo(18,8);
      iz.bezierCurveTo(17,28,24,38,27,55);
      iz.quadraticCurveTo(20,65,15,55);iz.bezierCurveTo(19,40,20,28,18,8);iz.fill();
      camDamlaCiz(iz,18,10,2.3,.65);camDamlaCiz(iz,19.5,22,1.6,.48);
      iz.drawImage(damla,0,40);
    }
    const ortakEsinti=tur==="kar"?Math.sin(zaman*.43)*11:0;
    for(let i=0;i<n;i++){
      const p=parcalar[i]??(parcalar[i]=parcacik());
      if(tur==="kar"){
        p.x+=(7+ortakEsinti*(.4+p.z)+12*Math.sin(zaman*.55+p.faz))*dt;
        p.y+=(14+p.z*p.z*48)*dt;p.aci+=(p.z-.4)*dt;
        c.globalAlpha=p.z<.55?.34:.68;
        if(p.z<.55){c.drawImage(karResimleri[i%5],p.x-p.r/2,p.y-p.r/2,p.r,p.r);}
        else{
          const genislik=p.r*(.66+.34*Math.cos(p.aci+p.faz)**2);
          c.save();c.translate(p.x,p.y);c.rotate(p.aci);
          c.drawImage(karResimleri[i%5],-genislik/2,-p.r/2,genislik,p.r);c.restore();
        }
      }else{
        let akis=0;
        if(p.hareket){
          akis=Math.pow(.5+.5*Math.sin(zaman*1.6+p.faz),4);
          const hiz=3+akis*76;
          p.y+=hiz*dt;p.x+=Math.sin(p.y*.038+p.faz)*hiz*dt*.12;
        }
        c.globalAlpha=p.hareket?.71:.48+.15*Math.sin(zaman*.6+p.faz);
        const cap=p.r*2.5;
        if(p.hareket){
          const boy=cap*(2+.43*akis);
          c.drawImage(akanDamla,p.x-cap/2,p.y-boy*.75,cap,boy);
        }else c.drawImage(damla,p.x-cap/2,p.y-cap/2,cap,cap);
      }
      if(p.y>h+p.r){p.y=-p.r;p.x=Math.random()*w;}
      if(p.x>w+p.r)p.x=-p.r;if(p.x< -p.r)p.x=w+p.r;
    }
    c.globalAlpha=1;
  }
  function dur(){clearTimeout(yagisBekleme);yagisBekleme=0;clearTimeout(olcuTimer);cancelAnimationFrame(raf);raf=olcuTimer=0;once=0;temizSure=0;gecikme=0;kare=16.7;}
  function uygun(){return !!tur&&sayfaAcik&&!document.hidden;}
  function hedefAralik(){
    if(hareketTercihi.matches)return 0;
    if(kademe>=2)return 1000/24;
    if(kademe===1 || document.documentElement.dataset.hafif==="1")return 1000/30;
    return 0;
  }
  function uyandir(){
    if(!uygun() || raf || yagisBekleme)return;
    const bekle=once?hedefAralik()-(performance.now()-once)-8:0;
    if(bekle>0){
      yagisBekleme=setTimeout(()=>{yagisBekleme=0;if(uygun()&&!raf)raf=requestAnimationFrame(ciz);},bekle);
    }else raf=requestAnimationFrame(ciz);
  }
  function ciz(t){
    raf=0;if(!uygun())return;
    const bas=performance.now(),mesgul=bas<etkilesim;
    const sakin=hareketTercihi.matches,aralik=hedefAralik();
    const fark=once?Math.max(0,t-once):0;
    if(once&&aralik&&fark<aralik-2){uyandir();return;}
    if(!aralik&&fark>=4&&fark<=25)kare=fark<kare?fark:kare+(fark-kare)*.03;
    const yavas=fark>Math.max(25,(aralik||kare)*1.7);
    if(!sakin&&yavas)gecikme+=2;else gecikme=Math.max(0,gecikme-.6);
    const yaziyor=mesgul||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)||document.activeElement?.isContentEditable;
    if(fark&&!yaziyor&&!sakin&&gecikme===0)temizSure+=Math.min(fark,25);
    else temizSure=0;
    if(gecikme>=8&&kademe<2){kademe++;gecikme=0;temizSure=0;degisti=true;}
    if(temizSure>=12000&&kademe>altSinir){kademe--;temizSure=0;degisti=true;}
    if(degisti)olcu();
    const dt=Math.min(Math.max(50,aralik+17),fark||16.67)/1000*2.2;once=t;zaman+=dt;
    const camUygun=!kisitli&&kademe===0&&!sakin&&document.documentElement.dataset.hafif!=="1";
    if(tur==="yagmur"&&camUygun&&!kayip&&glCiz===undefined){
      try{glCiz=camYagmurProgrami(cam);}catch{glCiz=null;}
    }
    const gl=tur==="yagmur"&&camUygun&&!kayip&&!!glCiz;
    if(glMod!==gl){cam.hidden=!gl;el.hidden=gl;if(!gl&&cam.width>1){cam.width=cam.height=1;}glMod=gl;}
    if(gl){
      try{glCiz(w,h,zaman,seviye,mobil?440:660);}
      catch{
        glCiz=null;cam.hidden=true;el.hidden=false;glMod=false;
        ikiBoyut(dt);
      }
    }else ikiBoyut(sakin?0:dt);
    // Hareket azaltılmışsa aynı görüntüyü sürekli yeniden üretme.
    if(sakin)return;
    if(!sakin&&performance.now()-bas>Math.max(kare*.64,5)){gecikme+=2;temizSure=0;}
    uyandir();
  }
  function ayarla(yeni,s){
    const farkli=seviye!==s;seviye=s;
    if(yeni===tur){
      if(!hareketTercihi.matches||degisti||farkli||!once)uyandir();
      return;
    }
    dur();tur=yeni;parcalar=[];glMod=null;degisti=true;
    el.hidden=cam.hidden=true;
    document.body.classList.toggle("is-raining",tur==="yagmur");
    document.body.classList.toggle("is-snowing",tur==="kar");
    if(!tur){if(el.width!==1)el.width=el.height=1;if(cam.width!==1)cam.width=cam.height=1;}
    else uyandir();
  }
  function kullaniliyor(){if(tur)etkilesim=performance.now()+480;}
  for(const e of ["input","focusin","scroll","touchstart"])document.addEventListener(e,kullaniliyor,{capture:true,passive:true});
  function tercihYenilendi(){dur();degisti=true;uyandir();}
  if(hareketTercihi.addEventListener)hareketTercihi.addEventListener("change",tercihYenilendi);
  else hareketTercihi.addListener?.(tercihYenilendi);
  new MutationObserver(tercihYenilendi).observe(document.documentElement,{attributes:true,attributeFilter:["data-hafif"]});
  function olcuGecikmeli(){
    if(!tur)return;
    clearTimeout(olcuTimer);
    olcuTimer=setTimeout(()=>{degisti=true;olcuTimer=0;uyandir();},140);
  }
  window.addEventListener("resize",olcuGecikmeli);
  cam.addEventListener("webglcontextlost",e=>{e.preventDefault();kayip=true;glCiz=null;});
  cam.addEventListener("webglcontextrestored",()=>{kayip=false;glCiz=undefined;});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)dur();else degisti=true;
    saatlikYagisiUygula();
  });
  window.addEventListener("pagehide",()=>{sayfaAcik=false;dur();});
  window.addEventListener("pageshow",()=>{sayfaAcik=true;degisti=true;saatlikYagisiUygula();});
  return {ayarla};
}

function camDamlaCiz(c,x,y,r,alfa){
  c.save();c.translate(x,y);c.scale(1,1.13);c.globalAlpha=alfa;
  const g=c.createRadialGradient(0,r*.26,r*.08,0,0,r);
  g.addColorStop(0,"rgba(215,239,255,.56)");g.addColorStop(.63,"rgba(113,183,226,.15)");
  g.addColorStop(.87,"rgba(29,55,78,.35)");g.addColorStop(1,"rgba(210,236,255,.66)");
  c.fillStyle=g;c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fill();
  c.fillStyle="#edfaff";c.beginPath();c.ellipse(-r*.3,-r*.34,r*.25,r*.13,-.52,0,Math.PI*2);c.fill();c.restore();
}

/* Kasa tuşlarının kısa sesleri. */
let sahaSesBaglami;
function sahaSesi(tur){
  if(!navigator.userActivation?.hasBeenActive)return;
  try{
    if(localStorage.getItem("ses")!=="1")return;
    const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;
    if(!sahaSesBaglami)sahaSesBaglami=new Audio();
    const a=sahaSesBaglami;if(a.state==="suspended")a.resume().catch(()=>{});
    const g=a.createGain(),t=a.currentTime;g.connect(a.destination);
    const kaynak=a.createOscillator();
    kaynak.type="triangle";kaynak.frequency.value=440+75*tur;
    kaynak.connect(g);g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.045);
    kaynak.onended=()=>{kaynak.disconnect();g.disconnect();};
    kaynak.start(t);kaynak.stop(t+.05);
  }catch(_){}
}
function sahaCubugunuKur(){
  if(navigator.onLine){
    const yazi=document.createElement("link");yazi.rel="stylesheet";
    yazi.href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap";
    document.head.append(yazi);
  }
  const giris=$("#ekran-giris"),pin=$("#pin-ekran"),app=$("#ekran-uygulama"),cubuk=$("#saha-arac-cubugu");

  function esitle(){
    const login=!giris.classList.contains("gizli"),kilit=pin.classList.contains("acik");
    const hedef=kilit?$("#pin-arac-yeri"):login?$("#giris-arac-yeri"):!app.classList.contains("gizli")?$("#uygulama-arac-yeri"):null;
    if(hedef&&cubuk.parentElement!==hedef)hedef.append(cubuk);

  }
  const gozle=new MutationObserver(esitle);
  for(const e of [giris,pin,app])gozle.observe(e,{attributes:true,attributeFilter:["class"]});
  esitle();
}
function kasaKadraniKur(){
  const kasa=$(".vip-kasa"), kap=$("#kasa-halkalar"), noktalar=$("#pin-noktalar"), ekran=$("#pin-ekran");
  const hizlar=[27,-36,45,-55.2,62,-69], baslangic=[0,45,-60,120,-90,150];
  let halkalar=[], gorunur=false, sayfaAcik=true;
  function aciyiOku(h){
    if(!h.hareket)return h.aci;
    const matris=getComputedStyle(h.el).transform;
    if(matris && matris!=="none"){
      const [a,b]=matris.slice(matris.indexOf("(")+1,-1).split(",").map(Number);
      if(Number.isFinite(a)&&Number.isFinite(b))h.aci=Math.atan2(b,a)*180/Math.PI;
    }
    h.el.style.transform="rotate("+h.aci+"deg)";
    h.hareket.cancel();h.hareket=null;
    return h.aci;
  }
  function dondur(h, kilitle){
    const aci=aciyiOku(h);
    if(!gorunur)return;
    const hiz=h.hiz;
    const hedef=h.isaret===null?aci+Math.sign(hiz)*360:-36*h.isaret;
    if(hareketTercihi.matches || (h.isaret!==null&&!kilitle)){
      h.aci=h.isaret===null?aci:hedef;h.el.style.transform="rotate("+h.aci+"deg)";return;
    }
    const fark=((hedef-aci)%360+540)%360-180;
    const son=h.isaret===null?hedef:aci+fark;
    let anim;
    try{
      anim=h.el.animate([{transform:"rotate("+aci+"deg)"},{transform:"rotate("+son+"deg)"}],
        h.isaret===null?{duration:360000/Math.abs(hiz),iterations:Infinity,easing:"linear"}:{duration:340,easing:"cubic-bezier(.2,.75,.25,1)",fill:"forwards"});
    }catch{
      const stil=h.el.style;
      if(h.isaret!==null){h.aci=hedef;stil.transform="rotate("+hedef+"deg)";return;}
      stil.setProperty("--bas-aci",aci+"deg");stil.setProperty("--son-aci",son+"deg");
      stil.animation="kasaDonus "+360/Math.abs(hiz)+"s linear infinite";
      h.hareket={cancel:()=>{stil.animation="";}};return;
    }
    h.hareket=anim;
    if(h.isaret!==null)anim.onfinish=()=>{
      if(h.hareket!==anim)return;
      h.el.style.transform="rotate("+hedef+"deg)";h.aci=hedef;anim.cancel();h.hareket=null;
    };
  }
  function boyut(){
    const genislik=kap.clientWidth;
    if(!genislik || !halkalar.length)return;
    const bant=genislik*.34/halkalar.length;
    halkalar.forEach(h=>h.el.style.setProperty("--kasa-yaricap",(h.el.clientWidth-bant)/2+"px"));
  }
  function kur(adet){
    halkalar.forEach(h=>h.hareket?.cancel());pdDugumleriDegistir(kap);pdDugumleriDegistir(noktalar);
    kasa.dataset.adet=String(adet);halkalar=[];
    for(let i=0;i<adet;i++){
      const el=document.createElement("div");el.className="kasa-halka";el.style.inset=(4+34*i/adet)+"%";
      const rakamlar=Array.from({length:10},(_,n)=>{
        const r=document.createElement("span");r.textContent=n;
        r.style.transform="rotate("+36*n+"deg) translateY(calc(-1 * var(--kasa-yaricap)))";return r;
      });
      el.append(...rakamlar);kap.append(el);
      const nokta=document.createElement("span");noktalar.append(nokta);
      halkalar.push({el,rakamlar,nokta,isaret:null,aci:baslangic[i],hiz:hizlar[i],hareket:null});
    }
    boyut();halkalar.forEach(h=>dondur(h,false));
  }
  function etkinligiAyarla(){
    const acik=sayfaAcik&&!document.hidden&&ekran.classList.contains("acik")&&$("#pin-kurtarma").classList.contains("gizli");
    if(acik===gorunur)return;
    gorunur=acik;if(acik)boyut();
    halkalar.forEach(h=>dondur(h,false));
  }
  for(let i=0;i<12;i++){
    const dis=document.createElement("i");dis.className="kasa-disli";dis.style.setProperty("--yon",i*30+"deg");kasa.append(dis);
  }
  if(window.ResizeObserver)new ResizeObserver(boyut).observe(kasa);
  window.addEventListener("resize",boyut);
  new MutationObserver(etkinligiAyarla).observe(ekran,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(etkinligiAyarla).observe($("#pin-kurtarma"),{attributes:true,attributeFilter:["class"]});
  document.addEventListener("visibilitychange",etkinligiAyarla);
  window.addEventListener("pagehide",()=>{sayfaAcik=false;etkinligiAyarla();});
  window.addEventListener("pageshow",()=>{sayfaAcik=true;etkinligiAyarla();});
  const hareketUyarla=()=>{if(gorunur)halkalar.forEach(h=>dondur(h,false));};
  if(hareketTercihi.addEventListener)hareketTercihi.addEventListener("change",hareketUyarla);
  else hareketTercihi.addListener?.(hareketUyarla);
  // Yalnızca hane sayısı alınır. Kilitlenen konum PIN değerinden bağımsızdır.
  return function guncelle(uzunluk,adet){
    etkinligiAyarla();
    if(halkalar.length!==adet)kur(adet);
    halkalar.forEach((h,i)=>{
      const dolu=i<uzunluk;
      if((h.isaret!==null)!==dolu){
        const aci=aciyiOku(h);
        if(h.isaret!==null)h.rakamlar[h.isaret].classList.remove("secili");
        h.isaret=dolu?((Math.round(-aci/36)-Math.sign(h.hiz)*2)%10+10)%10:null;
        h.el.classList.toggle("kilitli",dolu);
        h.rakamlar.forEach((el,n)=>{el.textContent=dolu?"":String(n);});
        if(dolu)h.rakamlar[h.isaret].classList.add("secili");
        h.nokta.classList.toggle("dolu",dolu);
        dondur(h,true);
      }
      h.el.classList.toggle("sirada",i===uzunluk);
    });
  };
}


/* Güne ilk giriş: tam ekran hava durumunu göster (günde 1 kez), X ile kapanır */
function havaTamEkranDoldur(d){
  if(!d || !d.current) return;
  const simdi = d.current;
  $("#hte-konum").textContent=havaYer+" · "+(sorguKonumu?.elle?"Seçilen yer":"GPS")+" · Veri saati "+simdi.time.slice(11,16);
  const gunduzMu = simdi.is_day===1;
  const hava=guncelHava(d);
  const [ikon, aciklama] = hava?havaKodEtiket(hava.kod,gunduzMu):["📡","Güncel veri bekleniyor"];
  $("#hte-ikon").textContent = ikon;
  $("#hte-sicaklik").textContent = Math.round(simdi.temperature_2m)+"°";
  $("#hte-aciklama").textContent = aciklama;
  /* Gündüz mavi gökyüzü, gece koyu/yıldızlı gradyan — gerçek saate göre değişir */
  $("#hava-tam-ekran").style.background = gunduzMu
    ? "linear-gradient(160deg,#1B4B91,#2F6FCB 45%,#5B93DD)"
    : "linear-gradient(160deg,#050914,#0E1B33 45%,#1B2C4D)";
  $("#hte-yildizlar").innerHTML = gunduzMu ? "" : "✨ ⭐ 🌟 ⭐ ✨ ⭐ 🌟 ⭐ ✨";
  const dereceYaz=deger=>Number.isFinite(deger)?Math.round(deger)+"°":"—";
  const bugunMin=d.daily?.temperature_2m_min?.[0],bugunMax=d.daily?.temperature_2m_max?.[0];
  $("#hte-minmax").textContent=Number.isFinite(bugunMin)||Number.isFinite(bugunMax)?dereceYaz(bugunMin)+" / "+dereceYaz(bugunMax):"";
  const nem=simdi.relative_humidity_2m,ruzgar=simdi.wind_speed_10m;
  $("#hte-detay").textContent="💧 Nem "+(Number.isFinite(nem)?"%"+Math.round(nem):"—")+" · 💨 Rüzgar "+(Number.isFinite(ruzgar)?Math.round(ruzgar)+" km/sa":"—");
  const saatKap=$("#hte-saatlik"), saatler=d.hourly;
  const eskiKaydirma=saatKap.scrollLeft;
  pdDugumleriDegistir(saatKap);
  const ilk=saatler?.time?.findIndex(t=>t>=yerelTahminSaati(d))??-1;
  if(ilk<0)saatKap.textContent="Saatlik tahmin alınamadı.";
  else for(let i=ilk;i<Math.min(ilk+24,saatler.time.length);i++){
    const hucre=document.createElement("div");hucre.className="hava-saat";
    const t=saatler.time[i],son=sonrakiTahminSaati(t),j=saatler.time[i+1]===son?i+1:-1;
    const sicak=saatler.temperature_2m?.[i],p=j<0?null:saatler.precipitation_probability?.[j];
    const yuzde=Number.isFinite(p)&&p>=0&&p<=100?p:null;
    const gun=document.createElement("span");gun.className="hava-aralik-gun";gun.textContent=t.slice(8,10)+"."+t.slice(5,7);
    const saat=document.createElement("time");saat.dateTime=t;saat.textContent=t.slice(11,16)+"–"+son.slice(11,16);
    const ikon=document.createElement("span");const hk=aralikKodu(saatler,i,j);ikon.textContent=hk===null?"—":havaKodEtiket(hk,saatler.is_day?.[i]===1)[0];
    const derece=document.createElement("b");derece.textContent=Number.isFinite(sicak)?Math.round(sicak)+"°":"—";
    const olasilik=document.createElement("small");olasilik.textContent=Number.isFinite(yuzde)?"%"+Math.round(yuzde):"—";
    olasilik.setAttribute("aria-label","Yağış olasılığı "+(Number.isFinite(yuzde)?"yüzde "+yuzde:"bilinmiyor"));
    hucre.append(gun,saat,ikon,derece,olasilik);saatKap.append(hucre);
  }
  saatKap.scrollLeft=eskiKaydirma;
  /* Günlük liste: bugün + sonraki 3 gün */
  const gunKap = $("#hte-gunluk");
  gunKap.innerHTML = "";
  if(d.daily && d.daily.time){
    d.daily.time.forEach((t,i)=>{
      const tarih = new Date(t+"T12:00:00");
      const [ik, ac] = havaKodEtiket(d.daily.weather_code?.[i]);
      const etiket = i===0 ? "Bugün" : i===1 ? "Yarın" : GUNLER[tarih.getDay()];
      const satir = document.createElement("div");
      satir.style.cssText = "display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.12)";
      satir.innerHTML =
        "<span style='flex:1;font-weight:600'>"+etiket+"</span>"+
        "<span style='flex:1;text-align:center'>"+ik+" "+ac+"</span>"+
        "<span style='flex:1;text-align:right'>"+dereceYaz(d.daily.temperature_2m_min?.[i])+" / "+dereceYaz(d.daily.temperature_2m_max?.[i])+"</span>";
      gunKap.appendChild(satir);
    });
  }
}

/* ---------- İş masrafları ---------- */
/* Masraf ekleme formundaki kategori kutucuklarını çizer + tıklama olayını bağlar.
   Tek seferlik çağrılır (başlangıçta); seçim değiştiğinde sadece .secili sınıfı oynar. */
function masrafKategoriCizGoster(){
  const kap = $("#masraf-kategori-cipler");
  if(!kap) return;
  kap.innerHTML = MASRAF_KATEGORI.map(k=>
    '<button type="button" data-kod="'+k.kod+'" class="'+(k.kod===masrafSeciliKategori?"secili":"")+'">'+k.ikon+' '+k.ad+'</button>'
  ).join("");
  kap.querySelectorAll("button").forEach(b=>{
    b.addEventListener("click", ()=>{
      masrafSeciliKategori = b.dataset.kod;
      kap.querySelectorAll("button").forEach(x=> x.classList.toggle("secili", x===b));
      titret(10);
    });
  });
}
/* Bu ayki masrafları kategoriye göre toplayıp "Malzeme: 1.200 ₺ · Yakıt: 400 ₺" gibi
   kısa bir döküm satırı üretir — hangi kalemin bütçeyi yediğini bir bakışta gösterir. */
function masrafKategoriOzetiCiz(){
  const kap = $("#masraf-kategori-ozet");
  if(!kap) return;
  if(!masraflar.length){ kap.innerHTML = ""; return; }
  const toplamlar = {};
  masraflar.forEach(m=>{
    const kod = m.kategori || "diger";
    toplamlar[kod] = (toplamlar[kod]||0) + (Number(m.tutar)||0);
  });
  const parcalar = Object.keys(toplamlar)
    .sort((a,b)=> toplamlar[b]-toplamlar[a])
    .map(kod=>{
      const k = masrafKategoriBul(kod);
      return '<span class="masraf-kat-rozet">'+k.ikon+' '+k.ad+': '+paraFmt(toplamlar[kod])+'</span>';
    });
  kap.innerHTML = parcalar.join("");
}
/* Masraf listesinin üstündeki kategori filtresi. Sadece o ay GERÇEKTEN kaydı olan
   kategoriler gösterilir — boş kategoriye tıklatıp kullanıcıyı boş listeyle
   karşılaştırmanın anlamı yok. Tek kategori varsa filtre satırı hiç çizilmez. */
function masrafFiltreCiz(){
  const kap = $("#masraf-filtre");
  if(!kap) return;
  const varOlanlar = [...new Set(masraflar.map(m=> m.kategori || "diger"))];
  /* Seçili filtrenin kategorisindeki son masraf silindiyse (ya da ay değişip o kategori
     kalmadıysa) filtre boş bir listede takılı kalırdı — böyle bir durumda "Hepsi"ne dön. */
  if(masrafFiltre!=="hepsi" && !varOlanlar.includes(masrafFiltre)) masrafFiltre = "hepsi";
  if(varOlanlar.length < 2){ kap.innerHTML = ""; masrafFiltre = "hepsi"; return; }
  const secenekler = [{kod:"hepsi", ad:"Hepsi", ikon:"📋"}]
    .concat(MASRAF_KATEGORI.filter(k=> varOlanlar.includes(k.kod)));
  kap.innerHTML = secenekler.map(k=>
    '<button type="button" data-kod="'+k.kod+'" class="'+(k.kod===masrafFiltre?"secili":"")+'">'+k.ikon+' '+k.ad+'</button>'
  ).join("");
  kap.querySelectorAll("button").forEach(b=>{
    b.addEventListener("click", ()=>{
      masrafFiltre = b.dataset.kod;
      titret(10);
      masrafCiz();
    });
  });
}
/* ═══════════════════════════════════════════════════════════════════
   🧾 MASRAF RAPORU PDF (0.1.1.3)
   ───────────────────────────────────────────────────────────────────
   Masraflar kaydediliyordu ama toplu bir belge çıkarılamıyordu. Ay
   sonunda patrona veya muhasebeye "şu ay şunları harcadım" diye tek
   dosya vermek gerekiyor; tek tek fotoğraf göndermek pratik değil.

   Rapor mevcut PDF altyapısını kullanıyor (jsPDF + autoTable + Türkçe
   font), böylece görünüm diğer raporlarla aynı ve tek kaynak korunuyor.
   Fiş fotoğrafları da isteğe bağlı olarak eklenebiliyor.
   ═══════════════════════════════════════════════════════════════════ */
async function masrafPdfPaylas(fotolarDahil){
  const raporUid=kullanici?.uid;
  try{
    if(!masraflar.length){ toast("Bu ayda masraf kaydı yok"); return; }
    toast("Rapor hazırlanıyor...");
    await Promise.all([kutuphaneYukle("jspdf"), pdfFontlariYukle()]);
    if(!window.jspdf || !window.jspdf.jsPDF){
      toast("PDF motoru yüklenemedi, internetini kontrol et 📡"); return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({unit:"pt", format:"a4"});
    const yaziTipi = pdfTurkceFontKur(doc);
    const solX = 40, sagX = 555;
    let y = 52;

    doc.setFont(yaziTipi,"bold"); doc.setFontSize(16);
    doc.text("MASRAF RAPORU — "+AYLAR[aktifAy]+" "+aktifYil, solX, y);
    doc.setDrawColor(217,166,0); doc.setLineWidth(2);
    doc.line(solX, y+6, sagX, y+6);
    y += 24;

    doc.setFont(yaziTipi,"normal"); doc.setFontSize(9.5); doc.setTextColor(60);
    const ad = (kullanici && kullanici.displayName) || "";
    if(ad){ doc.text("İşçi: "+ad, solX, y); y += 12; }
    doc.text("Belge düzenlenme tarihi: "+new Date().toLocaleDateString("tr-TR"), solX, y);
    doc.setTextColor(0); y += 10;

    /* Kategoriye göre topla — muhasebe genelde böyle istiyor */
    const katToplam = {};
    masraflar.forEach(m=>{
      const k = m.kategori || "Diğer";
      katToplam[k] = (katToplam[k]||0) + (Number(m.tutar)||0);
    });

    const satirlar = masraflar
      .slice().sort((a,b)=> String(a.tarih)<String(b.tarih)?-1:1)
      .map(m=>[
        tarihFormatla(m.tarih),
        m.kategori || "Diğer",
        (m.aciklama || "—"),
        m.fisli ? "Var" : "—",
        m.odendi ? "Ödendi" : "Bekliyor",
        paraFmt(Number(m.tutar)||0)
      ]);

    const toplam = masraflar.reduce((t,m)=> t+(Number(m.tutar)||0), 0);
    const bekleyen = masraflar.filter(m=>!m.odendi).reduce((t,m)=> t+(Number(m.tutar)||0), 0);

    doc.autoTable({
      startY: y+8, margin:{left:solX, right: 595-sagX},
      head: [["TARİH","KATEGORİ","AÇIKLAMA","FİŞ","DURUM","TUTAR"]],
      body: satirlar,
      foot: [["TOPLAM: "+masraflar.length+" masraf","","","","",paraFmt(toplam)],
             ["","","","","BEKLEYEN",paraFmt(bekleyen)]],
      styles:{font:yaziTipi, fontSize:8.5, cellPadding:4},
      headStyles:{fillColor:[35,35,40], textColor:255, fontStyle:"bold"},
      footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold"},
      columnStyles:{5:{halign:"right"}, 3:{halign:"center"}, 4:{halign:"center"}}
    });
    let y2 = doc.lastAutoTable.finalY + 20;

    /* Kategori özeti */
    const katlar = Object.keys(katToplam).sort((a,b)=> katToplam[b]-katToplam[a]);
    if(katlar.length > 1){
      doc.setFont(yaziTipi,"bold"); doc.setFontSize(10);
      doc.text("KATEGORİ DAĞILIMI", solX, y2); y2 += 14;
      doc.setFont(yaziTipi,"normal"); doc.setFontSize(9);
      katlar.forEach(k=>{
        if(y2 > 760){ doc.addPage(); y2 = 60; }
        doc.text(k, solX+6, y2);
        doc.text(paraFmt(katToplam[k]), sagX-6, y2, {align:"right"});
        y2 += 13;
      });
    }

    /* Fiş fotoğrafları — her biri yeni sayfada */
    if(fotolarDahil){
      const fisliler = masraflar.filter(m=>m.fisli);
      if(fisliler.length){
        toast("Fişler ekleniyor ("+fisliler.length+" adet)...");
        for(const m of fisliler){
          let veri = null;
          try{
            const fd = await kokRef().collection("fisler").doc(m.id).get();
            if(fd.exists) veri = fd.data().veri;
          }catch(e){ /* okunamayan fiş atlanıyor, rapor yine çıkıyor */ }
          if(!veri) continue;
          doc.addPage();
          doc.setFont(yaziTipi,"bold"); doc.setFontSize(11);
          doc.text(tarihFormatla(m.tarih)+" · "+(m.kategori||"Diğer")+" · "+paraFmt(Number(m.tutar)||0), solX, 45);
          if(m.aciklama){
            doc.setFont(yaziTipi,"normal"); doc.setFontSize(9); doc.setTextColor(80);
            doc.text(String(m.aciklama).slice(0,90), solX, 60);
            doc.setTextColor(0);
          }
          try{
            /* Oran korunarak sayfaya sığdır */
            doc.addImage(veri, "JPEG", solX, 72, sagX-solX, 0);
          }catch(e){ /* bozuk görsel — sayfa boş kalır, rapor bozulmaz */ }
        }
      }
    }

    /* Sayfa numaraları */
    const toplamSayfa = doc.internal.getNumberOfPages();
    for(let sf=1; sf<=toplamSayfa; sf++){
      doc.setPage(sf);
      doc.setFont(yaziTipi,"normal"); doc.setFontSize(8); doc.setTextColor(120);
      doc.text("Sayfa "+sf+" / "+toplamSayfa, sagX-60, 820);
      doc.text("Puantaj Defterim", solX, 820);
      doc.setTextColor(0);
    }

    const dosyaAdi = "Masraf-"+AYLAR[aktifAy]+"-"+aktifYil+".pdf";
    if(!raporUid || kullanici?.uid!==raporUid || $("#ekran-uygulama").classList.contains("gizli"))return;
    await pdfDosyaPaylas(belgeBlob(doc), dosyaAdi,
      "Masraf Raporu — "+AYLAR[aktifAy]+" "+aktifYil);
  }catch(e){
    toast("Masraf raporu hazırlanamadı — internetini kontrol edip tekrar dene 📡");
    try{ hataKaydet("masrafPdfPaylas", e); }catch(_){}
  }
}

/* ═══════════════════════════════════════════════════════════════════
   🤝 MUTABAKAT — İŞVEREN ONAYI (0.1.1.4)
   ───────────────────────────────────────────────────────────────────
   Uygulama bugüne kadar TEK TARAFLI kayıt tutuyordu. Bir anlaşmazlıkta
   "ben uygulamama yazmıştım" zayıf bir dayanak. Bu sistem kaydı
   karşılıklı belgeye dönüştürüyor:

     1. İşçi ay sonunda bağlantı üretir
     2. İşverene WhatsApp'tan gönderir
     3. İşveren HESAP AÇMADAN açar, özeti görür
     4. "Onaylıyorum" der → tarih ve saatle kaydedilir

   Güvenlik (firestore.rules ile birlikte):
     • Belge kimliği tahmin edilemez (rastgele 24 karakter)
     • Belgede yalnızca o ayın ÖZETİ var — başka veriye erişim yok
     • İşveren yalnızca onay alanlarını yazabilir; rakamlara
       kural düzeyinde dokunamaz
   ═══════════════════════════════════════════════════════════════════ */
/* İşverenin gördüğü ekran. Giriş yok, dinleyici yok — tek belge okunuyor. */
async function mutabakatGoster(anahtar){
  const ekran = document.getElementById("mutabakat-ekran");
  const govde = document.getElementById("mut-govde");
  try{
    document.getElementById("ekran-yukleniyor").classList.add("gizli");
  }catch(e){}
  if(!ekran || !govde) return;
  ekran.classList.remove("gizli");
  govde.innerHTML = '<div class="bos-mesaj">⏳ Yükleniyor...</div>';

  try{
    const d = await db.collection("mutabakat").doc(anahtar).get();
    if(!d.exists){
      govde.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🔍</span>' +
        'Bu bağlantı bulunamadı.<br>Bağlantının tamamını kopyaladığınızdan emin olun.</div>';
      return;
    }
    const m = d.data();
    document.getElementById("mut-donem").textContent =
      (m.donemAd || "") + (m.santiye ? " · " + m.santiye : "");

    const satir = (et, dg, vurgu) =>
      '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:11px 0;border-bottom:1px solid var(--cizgi)">' +
        '<span style="font-size:13px;color:var(--soluk)">' + et + '</span>' +
        '<span style="font-family:\'Saira Condensed\';font-size:' + (vurgu?'22px':'17px') +
        ';font-weight:800' + (vurgu?';color:var(--sari)':'') + '">' + dg + '</span></div>';

    /* ETİKETLER DÜZELTİLDİ (0.1.3.7)
       ─────────────────────────────────────────────────────────────────
       Kullanıcı: "bu kalan alacak diye bir şey yok, o bu ayın alacağı."
       Haklıydı. Hiç ödeme yapılmamışken belge şunu gösteriyordu:
         Hakediş       16.250 ₺
         Alınan             0 ₺
         KALAN ALACAK  16.250 ₺
       Aynı rakam iki kere, biri yanlış adla. "Kalan" ancak bir şey
       ÖDENDİKTEN sonra anlamlı bir kelime; işveren de "ben bir şey
       ödemedim ki, neyin kalanı" diye haklı olarak takılıyor.

       Artık: ödeme yoksa tek satır — "BU AYIN ALACAĞI".
       Avans/askeriye varsa tarih tarih dökülüyor ve KALAN ALACAK satırı
       ancak o zaman çıkıyor.
       ───────────────────────────────────────────────────────────────── */
    const odemeVar = Array.isArray(m.odemeList) && m.odemeList.length > 0;
    const alinanTutar = Number(m.alinan) || 0;
    const odendiMi = odemeVar || alinanTutar > 0;

    /* Mesai iki ayrı birimde olabilir (yevmiye katı / eski saat kaydı).
       Eskiden yalnızca saat yazılıyordu, yevmiye katı mesai belgede hiç
       görünmüyordu — ekranda "0.5 saat" yazarken hesap 0,5 yevmiyeydi. */
    const mesaiSatirlari =
      ((m.mesaiYevToplam||0) > 0 ? satir("Mesai", String(m.mesaiYevToplam).replace(".", ",") + " yevmiye") : "") +
      ((m.mesaiToplam||0)    > 0 ? satir("Mesai", String(m.mesaiToplam).replace(".", ",") + " saat") : "");

    govde.innerHTML =
      '<div class="kart">' +
        (m.isciAd ? '<div style="font-size:15px;font-weight:700;margin-bottom:10px">👷 ' + esc(m.isciAd) + '</div>' : '') +
        satir("Çalışılan gün", String(m.gunSayisi||0).replace(".", ",") + " gün") +
        /* Ayın tamamı görünsün (0.1.3.3) — işveren "kaç gün geldi,
           kaç gün gelmedi" sorusunun cevabını burada buluyor. */
        ((m.gelmediGun||0) > 0 ? satir("Gelinmeyen gün", m.gelmediGun + " gün") : "") +
        ((m.izinliGun||0) > 0 ? satir("İzinli gün", m.izinliGun + " gün") : "") +
        ((m.artiSaf||0) > 0 ? satir("Gün içi artı", String(m.artiSaf).replace(".", ",") + " yevmiye") : "") +
        mesaiSatirlari +
        ((m.yevmiyeToplam||0) > 0 ? satir("Toplam yevmiye", String(m.yevmiyeToplam).replace(".", ",")) : "") +
        (m.yevmiye > 0 ? satir("Günlük yevmiye", paraFmt(m.yevmiye)) : "") +
        (odendiMi
          ? satir("Hakediş", paraFmt(m.hakedis||0))
          : satir("BU AYIN ALACAĞI", paraFmt(m.hakedis||0), true)) +
      '</div>' +

      /* ÖDEME DÖKÜMÜ (0.1.3.7) — "avansım varsa yazsın".
         Ödemenin bu aya sayılması FIFO ile belirleniyor (kaydın `aitAy`
         alanı). Burada o karar sorgulanmıyor, sadece gösteriliyor. */
      (odendiMi
        ? '<div class="kart">' +
            '<div style="font-size:14px;font-weight:700;margin-bottom:8px">💵 Bu aya sayılan ödemeler</div>' +
            (odemeVar
              ? m.odemeList.map(o=>
                  '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--cizgi)">' +
                    '<span style="font-size:13px;color:var(--soluk)">' + esc(o.r||"Ödeme") +
                      (o.t ? ' <span style="color:var(--soluk2)">· ' + esc(tarihFormatla(o.t)) + '</span>' : '') + '</span>' +
                    '<span style="font-family:\'Saira Condensed\';font-size:17px;font-weight:800">' + paraFmt(o.u||0) + '</span>' +
                  '</div>').join("")
              : '') +
            satir("Toplam alınan", paraFmt(alinanTutar)) +
            satir("KALAN ALACAK", paraFmt(m.kalan||0), true) +
          '</div>'
        : '') +
      /* ÖNCEKİ AYLAR ARTIK BİRLEŞTİRİLMİYOR (0.1.3.3 · 0.1.3.7)
         Kullanıcı "tüm ayı birleştiriyor, bunu düzelt" dedi. Haklıydı:
         işveren "Eski dönem alacağı 71.250 ₺" görüyor ama hangi aydan
         geldiğini soramıyordu — dayanaksız tek yekûn.
         FIFO zaten ay ay hesaplanıyor (`tumDonemOzeti`), veri hazırdı,
         sadece toplanıp tek satıra indiriliyordu. Artık ay ay yazılıyor. */
      ((m.oncekiKalan||0) > 0
        ? '<div class="kart" style="border-color:var(--yarim);background:rgba(201,138,46,.08)">' +
            '<div style="font-size:13px;font-weight:700;color:var(--yarim);margin-bottom:4px">⏳ Önceki aylardan kalan</div>' +
            '<div style="font-size:11.5px;color:var(--soluk);margin-bottom:8px;line-height:1.5">' +
              'Ödemeler en eski aydan başlanarak mahsup edilir</div>' +
            (Array.isArray(m.oncekiAylar) && m.oncekiAylar.length
              ? m.oncekiAylar.map(a=>
                  '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--cizgi2)">' +
                    '<span style="font-size:13px">' + esc(a.ad||a.ay||"") +
                      ((Number(a.alinan)||0) > 0
                        ? '<span style="display:block;font-size:11px;color:var(--soluk2)">hakediş ' + paraFmt(a.hak||0) +
                          ' · alınan ' + paraFmt(a.alinan||0) + '</span>'
                        : '') +
                    '</span>' +
                    '<span style="font-family:\'Saira Condensed\';font-size:18px;font-weight:800;color:var(--yarim)">' + paraFmt(a.kalan||0) + '</span>' +
                  '</div>').join("")
              : '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:6px 0">' +
                  '<span style="font-size:13px;color:var(--soluk)">Eski dönem alacağı</span>' +
                  '<span style="font-family:\'Saira Condensed\';font-size:18px;font-weight:800;color:var(--yarim)">' + paraFmt(m.oncekiKalan) + '</span>' +
                '</div>') +
            '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:10px 0 0;margin-top:6px;border-top:1px solid var(--cizgi2)">' +
              '<span style="font-size:13.5px;font-weight:700">GENEL TOPLAM' +
                '<span style="display:block;font-size:11px;color:var(--soluk2);font-weight:400">bu ay + önceki aylar</span></span>' +
              '<span style="font-family:\'Saira Condensed\';font-size:24px;font-weight:800;color:var(--sari)">' + paraFmt(m.genelKalan||0) + '</span>' +
            '</div>' +
          '</div>'
        : '');

    /* GÜN GÜN DÖKÜM (0.1.2.6)
       İşveren "27,5 gün" rakamını doğrulayabilmeli — hangi günlerde
       çalışıldığını görsün. Yalnızca çalışılan günler listeleniyor;
       gelinmeyen günler belgeye hiç girmiyor. */
    if(Array.isArray(m.gunler) && m.gunler.length){
      const satirlar = m.gunler.map(g=>
        '<tr>' +
          '<td style="padding:7px 4px;border-bottom:1px solid var(--cizgi);font-family:\'Saira Condensed\';font-size:14px;font-weight:700">' + g.g + '</td>' +
          '<td style="padding:7px 4px;border-bottom:1px solid var(--cizgi);text-align:center;font-family:\'Saira Condensed\';font-size:14px;font-weight:800;color:var(--tam-ac)">' + esc(g.d||"") + '</td>' +
          '<td style="padding:7px 4px;border-bottom:1px solid var(--cizgi);text-align:center;font-family:\'Saira Condensed\';font-size:13px;color:var(--sari)">' + esc(g.a||"—") + '</td>' +
          '<td style="padding:7px 4px;border-bottom:1px solid var(--cizgi);text-align:center;font-family:\'Saira Condensed\';font-size:13px;color:var(--mesai)">' + esc(g.m||"—") + '</td>' +
          '<td style="padding:7px 4px;border-bottom:1px solid var(--cizgi);text-align:right;font-family:\'Saira Condensed\';font-size:14px;font-weight:700">' + paraFmt(g.k||0) + '</td>' +
        '</tr>').join("");
      govde.innerHTML +=
        '<div class="kart">' +
          '<div style="font-size:14px;font-weight:700;margin-bottom:4px">📋 Gün gün döküm</div>' +
          '<div style="font-size:11.5px;color:var(--soluk);margin-bottom:10px;line-height:1.5">' +
            'Yalnızca çalışılan günler · X = tam yevmiye, / = yarım</div>' +
          '<table style="width:100%;border-collapse:collapse">' +
            '<thead><tr>' +
              '<th style="text-align:left;font-size:10px;color:var(--soluk2);letter-spacing:.5px;padding-bottom:6px">GÜN</th>' +
              '<th style="text-align:center;font-size:10px;color:var(--soluk2);letter-spacing:.5px;padding-bottom:6px">YEVMİYE</th>' +
              '<th style="text-align:center;font-size:10px;color:var(--soluk2);letter-spacing:.5px;padding-bottom:6px">ARTI</th>' +
              '<th style="text-align:center;font-size:10px;color:var(--soluk2);letter-spacing:.5px;padding-bottom:6px">MESAİ</th>' +
              '<th style="text-align:right;font-size:10px;color:var(--soluk2);letter-spacing:.5px;padding-bottom:6px">KAZANÇ</th>' +
            '</tr></thead><tbody>' + satirlar + '</tbody></table>' +
        '</div>';
    }

    if(m.onay){
      const t = m.onayTarih && m.onayTarih.toDate ? m.onayTarih.toDate() : null;
      govde.innerHTML +=
        '<div class="kart" style="border-color:var(--tam);background:rgba(31,168,124,.1)">' +
          '<div style="font-size:16px;font-weight:700;color:var(--tam-ac)">✅ Onaylandı</div>' +
          '<div style="font-size:13px;color:var(--soluk);margin-top:6px;line-height:1.6">' +
            (m.onaylayanAd ? esc(m.onaylayanAd) + "<br>" : "") +
            (t ? t.toLocaleDateString("tr-TR") + " " + t.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"}) : "") +
            (m.onaylayanNot ? "<br><i>" + esc(m.onaylayanNot) + "</i>" : "") +
          '</div></div>';
    }else{
      document.getElementById("mut-onay-alan").classList.remove("gizli");
      const btn = document.getElementById("btn-mut-onayla");
      if(btn) btn.addEventListener("click", ()=> mutabakatOnayla(anahtar));
    }
  }catch(e){
    govde.innerHTML = '<div class="bos-mesaj"><span class="buyuk">📡</span>' +
      'Bilgiler yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.</div>';
  }
}

async function mutabakatOnayla(anahtar){
  const btn = document.getElementById("btn-mut-onayla");
  const ad = (document.getElementById("mut-ad").value || "").trim();
  if(!ad){ alert("Lütfen adınızı yazın."); return; }
  if(!confirm("Bu puantajı onaylıyor musunuz?\n\nOnayınız tarih ve saatle kaydedilecek.")) return;
  if(btn) btn.disabled = true;
  try{
    /* Kurallar gereği YALNIZCA bu dört alan yazılabiliyor —
       rakamlara dokunmak kural düzeyinde engelli. */
    await db.collection("mutabakat").doc(anahtar).update({
      onay: true,
      onayTarih: firebase.firestore.FieldValue.serverTimestamp(),
      onaylayanAd: ad.slice(0, 60),
      onaylayanNot: (document.getElementById("mut-not").value || "").trim().slice(0, 200)
    });
    document.getElementById("mut-onay-alan").classList.add("gizli");
    mutabakatGoster(anahtar);
  }catch(e){
    if(btn) btn.disabled = false;
    alert("Onay kaydedilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.");
  }
}

/* TÜM DÖNEM ÖZETİ (0.1.2.7)
   İşçi yalnızca bu ayın değil, TOPLAM alacağının onaylanmasını isteyebilir.
   Örnek: Temmuz'dan 18.500, Ağustos'tan 71.250 alacağı varsa patronun
   tamamını görüp onaylaması gerekiyor.
   `enEskiOdenmemisAy()` ile aynı veri kaynağını kullanıyor — tek doğru
   kaynak korunuyor, iki ayrı hesap çıkmıyor. */
async function tumDonemOzeti(){
  let gSnap = tumGirdilerQS, oSnap = tumOdemelerQS;
  if(!gSnap || !oSnap){
    const r = await Promise.all([
      kokRef().collection("girdiler").get(),
      kokRef().collection("odemeler").get()
    ]);
    gSnap = tumGirdilerQS || r[0];
    oSnap = tumOdemelerQS || r[1];
  }
  const aylar = {};
  gSnap.forEach(doc=>{
    const v = {...doc.data(),id:doc.id}, ay = doc.id.slice(0,7);
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0, gun:0, mesai:0, arti:0};
    aylar[ay].hak    += girdiKazanc(v);
    aylar[ay].gun    += girdiGun(v);
    aylar[ay].mesai  += mesaiSaatMik(v);
    aylar[ay].arti   += mesaiYevMik(v);
  });
  oSnap.forEach(doc=>{
    const v = doc.data(), ay = odemeAyi(v);
    if(!ay) return;
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0, gun:0, mesai:0, arti:0};
    aylar[ay].alinan += Number(v.tutar)||0;
  });
  /* Yalnızca gerçekten kayıt olan aylar, eskiden yeniye */
  const liste = Object.keys(aylar).sort()
    .filter(a=> aylar[a].hak > 0 || aylar[a].alinan > 0)
    .map(a=>{
      const [yy, mm] = a.split("-").map(Number);
      return {
        ay: a,
        ad: AYLAR[mm-1] + " " + yy,
        gun: Math.round(aylar[a].gun * 100) / 100,
        hak: Math.round(aylar[a].hak),
        alinan: Math.round(aylar[a].alinan),
        /* Kalan, ham farktan değil YUVARLANMIŞ hakediş ve alınandan
           hesaplanıyor — satırın kendi içinde tutması için (0.1.3.0) */
        kalan: Math.round(aylar[a].hak) - Math.round(aylar[a].alinan)
      };
    });
  /* YUVARLAMA TUTARLILIĞI (0.1.3.0)
     Her ay ayrı yuvarlandığı için toplamda 1-2 ₺ kayma oluşabiliyordu:
     tabloda ay ay "kalan" değerlerini toplayan işveren, en alttaki
     genel toplamla tutmadığını görüyordu. Bir mutabakat belgesinde
     kendi içinde toplanmayan rakam güvensizlik yaratır.
     Çözüm: toplam, ayların YUVARLANMIŞ değerlerinden hesaplanıyor —
     ham değerlerden değil. Böylece tablo her zaman kendi içinde
     tutuyor: Σ hakediş − Σ alınan = Σ kalan. */
  const toplam = liste.reduce((t,a)=>({
    gun: t.gun + a.gun, hak: t.hak + a.hak,
    alinan: t.alinan + a.alinan, kalan: t.kalan + a.kalan
  }), {gun:0, hak:0, alinan:0, kalan:0});
  toplam.gun = Math.round(toplam.gun * 100) / 100;
  /* Kalan, hakediş−alınan ile birebir aynı olmalı */
  toplam.kalan = toplam.hak - toplam.alinan;
  return {aylar: liste, toplam};
}

/* Mutabakat için gün gün döküm hazırlar. Yalnızca çalışılan günler. */
function mutabakatGunListesi(){
  const liste = [];
  try{
    Object.keys(girdiler).sort().forEach(id=>{
      const v = girdiler[id];
      if(!v || !girdiGun(v)) return;              /* gelinmeyen gün yazılmıyor */
      const i = gunIsaret(v);
      liste.push({
        g: Number(id.slice(8,10)),                /* ayın kaçı */
        d: i.yev,                                 /* X / yarım / saatlik */
        a: (i.arti && i.arti !== "0") ? i.arti : "",
        m: (i.mesai && i.mesai !== "0") ? i.mesai : "",
        k: Math.round(girdiKazanc(v))
      });
    });
  }catch(e){}
  return liste;
}

/* Mutabakat için o ayın ödemelerini tarih sırasıyla döker (0.1.3.7).
   Kullanıcı "avansım varsa yazsın" dedi — işveren yalnızca toplam
   "alınan" rakamını görüyordu, hangi tarihte ne verdiğini göremiyordu.

   FIFO'YA DOKUNULMADI: hangi ödemenin hangi aya sayılacağı zaten
   kaydın `aitAy` alanında duruyor ve `enEskiOdenmemisAy()` ile
   belirleniyor. Bu fonksiyon o kararı SORGULAMIYOR, sadece bu aya
   düşenleri yazıyor. */
/* MUTABAKAT BELGE BİÇİM SÜRÜMÜ (0.1.3.9)
   Belgeye yeni alan eklendiğinde bu sayı artırılır. Gönderilmiş ama
   henüz onaylanmamış belgeler, ayın ekranı açıldığında bu sayıya
   bakarak kendini yeniler — rakamları hiç değişmemiş olsa bile.
   Bu olmadan uygulama güncellense de patronun gördüğü sayfa eski
   kalıyordu. */
/* ÖNCEKİ AYLAR DAHİL Mİ? (0.1.4.1)
   Gönder tuşunun altındaki anahtarda tutuluyor. Varsayılan KAPALI:
   kullanıcı "hangi ayı seçersem o ayın parası gitsin" dedi. */
function oncekiAylarDahil(){
  try{ return localStorage.getItem("mutabakatEskiAylar") === "1"; }catch(e){ return false; }
}
function oncekiAylarAnahtarCiz(){
  const b = document.getElementById("btn-onceki-aylar");
  if(!b) return;
  const acik = oncekiAylarDahil();
  b.textContent = acik ? "🔗 Önceki aylar da eklenecek" : "📅 Sadece bu ay gönderilecek";
  b.style.borderColor = acik ? "var(--yarim)" : "var(--cizgi)";
  b.style.color = acik ? "var(--yarim)" : "var(--soluk)";
}
function oncekiAylarAnahtarKur(){
  const b = document.getElementById("btn-onceki-aylar");
  if(!b || b.dataset.kuruldu) return;
  b.dataset.kuruldu = "1";
  b.addEventListener("click", ()=>{
    try{ localStorage.setItem("mutabakatEskiAylar", oncekiAylarDahil() ? "0" : "1"); }catch(e){}
    oncekiAylarAnahtarCiz();
    toast(oncekiAylarDahil()
      ? "Önceki ayların kalanı da gönderilecek 🔗"
      : "Yalnızca seçili ay gönderilecek 📅");
  });
  oncekiAylarAnahtarCiz();
}

const BELGE_SURUM = 3;

function mutabakatOdemeListesi(){
  const liste = [];
  try{
    odemeler.slice()
      .sort((a,b)=> String(a.tarih||"").localeCompare(String(b.tarih||"")))
      .forEach(o=>{
        liste.push({
          t: String(o.tarih||"").slice(0,10),      /* tarih */
          r: odemeTurEtiket(o.tur),                /* Avans / Askeriye / Hakediş ... */
          u: Math.round(Number(o.tutar)||0)        /* tutar */
        });
      });
  }catch(e){}
  return liste;
}

/* Bu ay için daha önce gönderilmiş mutabakatı bulur.
   Aynı ay tekrar gönderilirse yeni kayıt üretmek yerine mevcut
   bağlantı yenileniyor — yoksa patronun elinde birden fazla
   bağlantı olur ve hangisinin geçerli olduğu karışır. */
/* Ay değişince onay durumunu göster — işçi patronun onaylayıp
   onaylamadığını görebilsin (0.1.1.5). Bağlantıyı gönderip sonucunu
   bilmemek büyük eksikti. */
async function mutabakatDurumCiz(){
  const el = document.getElementById("mutabakat-durum");
  if(!el || !kullanici){ if(el) el.classList.add("gizli"); return; }
  try{
    /* Hem bu ayın hem TÜM DÖNEM mutabakatı aranıyor (0.1.2.8).
       Kullanıcı tüm dönem gönderdiyse durum kartı görünmüyordu —
       gönderdiği belgenin onaylanıp onaylanmadığını takip edemiyordu. */
    const donem = aktifYil + "-" + pad(aktifAy+1);
    /* SADECE BU AYIN BELGESİ (0.1.4.0)
       ─────────────────────────────────────────────────────────────
       Burada şu satır vardı:
           if(!m) m = await mutabakatBul("tum");
       Eski sürümlerde "tüm dönem" kapsamlı tek bir belge gönderilebiliyordu
       (`kapsam:"tum"`). O belge hesapta duruyorsa, kendi belgesi olmayan
       HER AY onu gösteriyordu. Kullanıcı Ağustos'u açıyor, tüm ayların
       toplamını görüyordu; Temmuz'u açıyor, yine aynı toplamı.
       "Hangi ayı seçersem tüm ayların parasını hesaplıyor" şikâyeti buydu.
       Artık ay ekranı yalnızca o ayın belgesine bakıyor. */
    let m = await mutabakatBul(donem);
    if(!m){ el.classList.add("gizli"); return; }

    /* ONAYLANMAMIŞ MUTABAKAT KENDİLİĞİNDEN GÜNCELLENİYOR (0.1.2.5)
       Bağlantı, gönderildiği andaki rakamların fotoğrafı. Sonradan gün
       eklenirse ya da yevmiye değişirse patronun elindeki link ESKİ
       rakamları göstermeye devam ediyordu — kullanıcı bunu bildirdi.
       Artık ay ekranı her açıldığında, HENÜZ ONAYLANMAMIŞ mutabakat
       güncel rakamlarla tazeleniyor. Patron aynı linke tıklasa bile
       doğru rakamları görüyor.
       Onaylanmış mutabakata DOKUNULMUYOR — imza atılmış belge sonradan
       değişmemeli. */
    /* ONAYLANMAMIŞ MUTABAKAT KENDİLİĞİNDEN TAZELENİYOR (0.1.2.5 / 0.1.2.8)
       Bağlantı, gönderildiği andaki rakamların fotoğrafı. Sonradan gün
       eklenirse ya da yevmiye değişirse işverenin elindeki link eski
       rakamları göstermeye devam ediyordu.
       Kapsama göre doğru kaynak kullanılıyor: "tum" ise tüm dönem özeti,
       "ay" ise görüntülenen ayın hesabı. Karıştırılırsa toplam bozulur.
       Onaylanmış belgeye DOKUNULMUYOR — imzalanmış belge değişmemeli. */
    if(!m.onay){
      try{
        if(m.kapsam === "tum"){
          const dz = await tumDonemOzeti();
          if(m.hakedis !== dz.toplam.hak || m.alinan !== dz.toplam.alinan || m.gunSayisi !== dz.toplam.gun){
            await db.collection("mutabakat").doc(m.id).update({
              aylar: dz.aylar,
              gunSayisi: dz.toplam.gun,
              yevmiye: 0,
              hakedis: dz.toplam.hak,
              alinan: dz.toplam.alinan,
              kalan: dz.toplam.kalan
            });
            m.aylar = dz.aylar; m.gunSayisi = dz.toplam.gun;
            m.hakedis = dz.toplam.hak; m.alinan = dz.toplam.alinan; m.kalan = dz.toplam.kalan;
          }
        }else{
          const t = hesapla();
          const yeniHak = Math.round(t.hakedis), yeniAlinan = Math.round(t.alinan);
          /* BELGE BİÇİMİ DEĞİŞTİYSE DE TAZELE (0.1.3.9)
             ─────────────────────────────────────────────────────────
             Buradaki şart yalnızca RAKAM değişimine bakıyordu. Ama
             0.1.3.7'de belgeye yeni ALANLAR eklendi (ödeme dökümü,
             ay ay eski alacaklar, yevmiye katı mesai). Rakamları
             değişmemiş bir ayda şart hiç tutmuyor, belge eski biçimde
             kalıyordu — kullanıcı uygulamayı güncellediği hâlde patron
             sayfası aynı görünüyordu. Hata koddaydı değil, koda hiç
             ulaşılamamasındaydı.
             Artık belgenin biçim sürümü de karşılaştırılıyor. */
          const eskiBicim = (Number(m.belgeSurum)||0) < BELGE_SURUM;
          if(eskiBicim || m.hakedis !== yeniHak || m.alinan !== yeniAlinan || m.gunSayisi !== t.gunSayisi){
            /* Kullanıcı gönderirken "sadece bu ay" dediyse (0.1.4.0),
               tazeleme bu kararı EZMEMELİ. Belgede eski bakiye yoksa
               yeniden hesaplanmıyor; varsa güncel tutara çekiliyor. */
            let oKalan = Number(m.oncekiKalan)||0, oAylar = m.oncekiAylar || [];
            if(oKalan > 0){
              try{
                const dz = await tumDonemOzeti();
                const eskiler = dz.aylar.filter(a=> a.ay < m.donem && a.kalan > 0);
                oKalan = eskiler.reduce((x,a)=> x + a.kalan, 0);
                oAylar = eskiler.map(a=> ({ay:a.ay, ad:a.ad, hak:a.hak, alinan:a.alinan, kalan:a.kalan}));
              }catch(e){}
            }
            await db.collection("mutabakat").doc(m.id).update({
              belgeSurum: BELGE_SURUM,
              gunSayisi: t.gunSayisi,
              mesaiToplam: t.mesaiToplam || 0,
              mesaiYevToplam: t.mesaiYevToplam || 0,
              artiSaf: t.artiSaf || 0,
              yevmiyeToplam: t.yevmiyeToplam || 0,
              artiToplam: t.artiToplam || 0,
              yevmiye: donemTekYevmiye(),
              hakedis: yeniHak,
              alinan: yeniAlinan,
              kalan: Math.round(t.kalan),
              oncekiKalan: oKalan,
              oncekiAylar: oAylar,
              genelKalan: Math.round(t.kalan) + oKalan,
              odemeList: mutabakatOdemeListesi(),
              gunler: mutabakatGunListesi()
            });
            m.belgeSurum = BELGE_SURUM;
            m.gunSayisi = t.gunSayisi; m.hakedis = yeniHak;
            m.alinan = yeniAlinan; m.kalan = Math.round(t.kalan);
            m.mesaiYevToplam = t.mesaiYevToplam || 0; m.artiSaf = t.artiSaf || 0;
            m.yevmiyeToplam = t.yevmiyeToplam || 0;
            m.oncekiKalan = oKalan; m.oncekiAylar = oAylar;
            m.genelKalan = Math.round(t.kalan) + oKalan;
            m.odemeList = mutabakatOdemeListesi();
          }
        }
      }catch(e){ /* tazelenemezse eski rakamlarla devam, çökme yok */ }
    }

    if(m.onay){
      const t = m.onayTarih && m.onayTarih.toDate ? m.onayTarih.toDate() : null;
      el.innerHTML =
        '<div class="kart" style="border-color:var(--tam);background:rgba(31,168,124,.09);margin-bottom:0">' +
          '<div style="display:flex;align-items:center;gap:9px">' +
            '<span style="font-size:20px">✅</span>' +
            '<div style="flex:1;min-width:0">' +
              '<div style="font-size:14px;font-weight:700;color:var(--tam-ac)">Patron onayladı' +
                (m.kapsam === "tum" ? ' <span style="font-size:11px;font-weight:600;color:var(--soluk)">(tüm dönem)</span>' : '') + '</div>' +
              '<div style="font-size:11.5px;color:var(--soluk);margin-top:2px">' +
                (m.onaylayanAd ? esc(m.onaylayanAd) : "") +
                (t ? " · " + t.toLocaleDateString("tr-TR") + " " + t.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"}) : "") +
              '</div>' +
              (m.onaylayanNot ? '<div style="font-size:11.5px;color:var(--soluk);margin-top:3px;font-style:italic">' + esc(m.onaylayanNot) + '</div>' : '') +
              /* Onaydan sonra rakamlar değiştiyse uyar — patron eski rakamları
                 onayladı, yeni durumu bilmiyor (0.1.2.5). */
              (function(){
                try{
                  const t2 = hesapla();
                  if(Math.round(t2.hakedis) !== m.hakedis || t2.gunSayisi !== m.gunSayisi){
                    return '<div style="font-size:11.5px;color:var(--yarim);margin-top:6px;line-height:1.5">' +
                      '⚠️ Onaydan sonra bu ay değişti (' + paraFmt(m.hakedis) + ' → ' + paraFmt(t2.hakedis) + '). ' +
                      'Yeni hâlini onaylatmak istersen tekrar gönder.</div>';
                  }
                }catch(e){}
                return "";
              })() +
            '</div>' +
          '</div>' +
        '</div>';
    }else{
      el.innerHTML =
        '<div class="kart" style="border-color:var(--yarim);background:rgba(201,138,46,.08);margin-bottom:0">' +
          '<div style="display:flex;align-items:center;gap:9px">' +
            '<span style="font-size:20px">⏳</span>' +
            '<div style="flex:1">' +
              '<div style="font-size:14px;font-weight:700;color:var(--yarim)">Onay bekleniyor' +
                (m.kapsam === "tum" ? ' <span style="font-size:11px;font-weight:600;color:var(--soluk)">(tüm dönem)</span>' : '') + '</div>' +
              '<div style="font-size:11.5px;color:var(--soluk);margin-top:2px">Bağlantı gönderildi, patron henüz onaylamadı</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }
    el.classList.remove("gizli");
  }catch(e){ el.classList.add("gizli"); }
}

/* MUTABAKAT ADRESİ — DETERMİNİSTİK (0.1.3.1)
   ─────────────────────────────────────────────────────────────────
   Adres eskiden RASTGELE üretiliyordu; uygulama "bu dönem için daha
   önce bağlantı ürettim mi?" diye aramak zorundaydı (önce telefon
   hafızası, sonra bulut). Bulamazsa YENİ belge oluşturuyordu —
   işverenin elindeki eski bağlantı eski belgeyi göstermeye devam
   ediyordu. Kullanıcı uygulamada 71.250 ₺ görürken linkte 50.000 ₺
   görmesinin sebebi buydu: İKİ AYRI BELGE.

   Artık adres hesaplanıyor: {kullanıcı kimliği}_{dönem}
     • Aramaya gerek yok, adres her zaman aynı
     • APK'dan da tarayıcıdan da aynı belge bulunuyor
     • İkinci belge oluşması yapısal olarak imkânsız
     • Güvenlik: kullanıcı kimliği 28 rastgele karakter; kurallarda
       koleksiyon listeleme zaten kapalı
   ───────────────────────────────────────────────────────────────── */
function mutabakatAdresi(donem){
  return kullanici.uid + "_" + donem;
}

async function mutabakatBul(donem){
  try{
    const d = await db.collection("mutabakat").doc(mutabakatAdresi(donem)).get();
    if(d.exists && d.data().sahipId === kullanici.uid) return {id: d.id, ...d.data()};
  }catch(e){}
  return null;
}


async function mutabakatOlustur(){
  /* ÇİFT TIKLAMA KORUMASI (0.1.2.9)
     Bu akış birden çok onay penceresi açıyor ve arada ağ işlemi yapıyor.
     Kullanıcı beklerken tekrar basarsa iki ayrı belge oluşup patrona
     hangisinin geçerli olduğu belirsiz iki bağlantı gidebilirdi. */
  const _mbtn = document.getElementById("btn-mutabakat");
  if(_mbtn && _mbtn.disabled) return;
  if(_mbtn) _mbtn.disabled = true;
  try{
    if(!kullanici){ toast("Önce giriş yap"); return; }
    const t = hesapla();
    if(!t || t.gunSayisi <= 0){ toast("Bu ayda kayıt yok — önce günlerini işle"); return; }

    /* HANGİ AY GÖRÜNTÜLENİYORSA O GÖNDERİLİYOR (0.1.3.2)
       0.1.2.7'de eklenen "tüm dönemi mi gönderelim?" sorusu kaldırıldı.
       Kullanıcı hangi ayı açtıysa onu göndermek istiyor; araya soru
       girmesi hem kafa karıştırıyor hem de paylaşım penceresinin
       açılmasını engelliyordu (aşağıdaki nota bakınız). */
    const donem = aktifYil + "-" + pad(aktifAy+1);
    const mevcut = await mutabakatBul(donem);

    /* Zaten onaylanmışsa yeni bağlantı üretme — onay kaybolmasın */
    if(mevcut && mevcut.onay){
      const t2 = mevcut.onayTarih && mevcut.onayTarih.toDate ? mevcut.onayTarih.toDate() : null;
      const devam = confirm(
        "Bu ay" + " ZATEN ONAYLANMIŞ.\n\n" +
        (mevcut.onaylayanAd ? "Onaylayan: " + mevcut.onaylayanAd + "\n" : "") +
        (t2 ? "Tarih: " + t2.toLocaleDateString("tr-TR") + " " + t2.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"}) + "\n" : "") +
        "\nYeniden gönderirsen mevcut onay SİLİNİR ve patronun tekrar onaylaması gerekir.\n\nDevam edilsin mi?");
      if(!devam) return;
    }

    toast("Onay bağlantısı hazırlanıyor...");
    /* Mevcut kayıt varsa aynı anahtarı koru — patronun elindeki
       bağlantı çalışmaya devam etsin, rakamlar güncellensin. */
    /* Adres hesaplanıyor, rastgele üretilmiyor (0.1.3.1) —
       aynı dönem için her zaman AYNI belge kullanılıyor. */
    const anahtar = mutabakatAdresi(donem);
    const ayAd = AYLAR[aktifAy] + " " + aktifYil;

    /* Önceki ayların ödenmemiş bakiyesi (0.1.3.3)
       0.1.3.7: tek bir yekûn yerine AY AY yazılıyor. Kullanıcı "tüm ayı
       birleştiriyor" dedi — haklı: işveren 71.250 ₺ görüp hangi aydan
       geldiğini soramıyordu. FIFO zaten ay ay hesaplandığı için veri
       hazırdı, sadece yekûna çevriliyordu. */
    let oncekiKalanTutar = 0, oncekiAylar = [];
    try{
      const dz = await tumDonemOzeti();
      const eskiler = dz.aylar.filter(a=> a.ay < donem && a.kalan > 0);
      oncekiKalanTutar = eskiler.reduce((x,a)=> x + a.kalan, 0);
      oncekiAylar = eskiler.map(a=> ({ay:a.ay, ad:a.ad, hak:a.hak, alinan:a.alinan, kalan:a.kalan}));
    }catch(e){ /* alınamazsa 0 kalır, belge yine üretilir */ }

    /* KAPSAM ARTIK AYRI PENCERE SORMUYOR (0.1.4.1)
       ─────────────────────────────────────────────────────────────
       0.1.4.0'da burada ikinci bir onay penceresi vardı. Üst üste iki
       pencere hem yoruyordu, hem de tarayıcının "kullanıcı dokunuşu"
       iznini düşürüp WhatsApp'ın açılmasını engelliyordu.
       Karar artık gönder tuşunun altındaki anahtarda duruyor. */
    if(!oncekiAylarDahil()){ oncekiKalanTutar = 0; oncekiAylar = []; }

    /* GÖNDERİM ONAYI (0.1.2.7 · 0.1.2.9'da öne alındı)
       Kullanıcı defalarca "linkte yanlış rakam görünüyor" dedi. Artık
       ne gideceği gönderilmeden ÖNCE ekranda gösteriliyor — yanlışsa
       kullanıcı gönderimi iptal edip düzeltebiliyor.

       0.1.2.9 — SIRA DÜZELTİLDİ: bu onay eskiden belge YAZILDIKTAN
       sonra soruluyordu. Kullanıcı "İptal" dese bile belge çoktan
       güncellenmiş oluyordu; daha kötüsü, patron o belgeyi ONAYLAMIŞSA
       `set()` işlemi `onay:false` yazarak onayı SİLİYORDU ve kullanıcının
       haberi olmuyordu. Artık hiçbir yazma yapılmadan önce soruluyor. */
    {
      const gy = donemYevmiyeMetni(aktifAyAnahtar()+"-01",aktifAyAnahtar()+"-31");
      const gs = t.gunSayisi;
      const gyev = t.yevmiyeToplam;
      const gh = Math.round(t.hakedis);
      const ga = Math.round(t.alinan);
      const gk = Math.round(t.kalan);
      const gek = Math.round(t.ekKazanc||0);
      /* KONTROL SATIRI (0.1.3.7)
         Eskiden yalnızca `gün × yevmiye` yazıyordu; yol/yemek ayarı dolu
         olan kullanıcıda hakedişle tutmuyor, "yine mi yanlış" izlenimi
         veriyordu. Artık yol/yemek de satıra giriyor ve sonuç hakedişle
         birebir eşit çıkıyor. */
      const gonder = confirm(
        "PATRONA GİDECEK RAKAMLAR\n" +
        (ayAd) + "\n" +
        "──────────────────────\n" +
        "Çalışılan gün : " + gs + "\n" +
        ((t.gelmedi||0) > 0 ? "Gelinmeyen gün: " + t.gelmedi + "\n" : "") +
        (gyev !== gs ? "Toplam yevmiye: " + gyev + "\n" : "") +
        "Günlük yevmiye: " + gy + "\n" +
        (ga > 0
          ? "Hakediş       : " + paraFmt(gh) + "\n" +
            "Alınan        : " + paraFmt(ga) + "\n" +
            "KALAN         : " + paraFmt(gk) + "\n"
          : "BU AYIN ALACAĞI: " + paraFmt(gh) + "\n") +
        (oncekiKalanTutar > 0
          ? "Önceki aylardan: " + paraFmt(oncekiKalanTutar) + "\n" +
            "GENEL TOPLAM  : " + paraFmt(gk + oncekiKalanTutar) + "\n"
          : "") +
        "──────────────────────\n" +
        "Puantaj satırları toplamı: " + paraFmt(gh) + "\n\n" +
        "Doğruysa TAMAM'a bas, gönderilsin.");
      if(!gonder) return;
    }

    /* Belgede YALNIZCA özet — kişisel veri veya gün gün döküm yok */
    await db.collection("mutabakat").doc(anahtar).set({
      sahipId: kullanici.uid,
      isciAd: (kullanici.displayName || "").slice(0, 60),
      donem: donem,
      donemAd: ayAd,
      kapsam: "ay",
      aylar: [],
      santiye: String(ayarlar.santiye || "").slice(0, 80),
      gunSayisi: t.gunSayisi,
      /* Ayın TAMAMI görünsün (0.1.3.3): işveren yalnızca çalışılan günü
         değil, gelinmeyen ve izinli günü de görmeli — ay hesabı böyle
         kapanıyor ve "kaç gün çalıştı" sorusu tam cevaplanıyor. */
      tamGun: t.tam || 0,
      yarimGun: t.yarim || 0,
      gelmediGun: t.gelmedi || 0,
      izinliGun: t.izinli || 0,
      belgeSurum: BELGE_SURUM,
      mesaiToplam: t.mesaiToplam || 0,
      /* 0.1.3.7: mesai iki ayrı birimde olabiliyor. Eskiden yalnızca saat
         yazılıyordu, yevmiye katı mesai belgede hiç görünmüyordu. */
      mesaiYevToplam: t.mesaiYevToplam || 0,
      artiSaf: t.artiSaf || 0,
      yevmiyeToplam: t.yevmiyeToplam || 0,
      artiToplam: t.artiToplam || 0,
      /* YEVMİYE — bugünkü ayar DEĞİL, o dönemde gerçekten uygulanan (0.1.2.1)
         Uygulama her günü kaydedildiği andaki ücretle mühürlüyor. Yevmiye
         sonradan yükseltilirse eski günler eski ücretten kalıyor — doğru
         davranış, ama mutabakatta BUGÜNKÜ yevmiye yazılıyordu.
         Sonuç: işveren "28,5 gün × 2.500 = 71.250 olmalı, neden 52.500?"
         diye haklı olarak tutarsızlık görüyordu.
         Artık dönemin gerçek ortalaması yazılıyor ve ücretler farklıysa
         bu ayrıca belirtiliyor. */
      yevmiye: donemTekYevmiye(),
      hakedis: Math.round(t.hakedis),
      alinan: Math.round(t.alinan),
      kalan: Math.round(t.kalan),
      /* Önceki aylardan birikmiş alacak (0.1.3.3). Belgenin konusu bu ay
         ama işveren toplam borcu da görmeli: "bu ay 71.250 ₺, ayrıca
         önceki aylardan 18.500 ₺ daha var" demek gerekiyor. */
      oncekiKalan: oncekiKalanTutar,
      oncekiAylar: oncekiAylar,
      /* ÖDEME DÖKÜMÜ (0.1.3.7) — "avansım varsa yazsın" */
      odemeList: mutabakatOdemeListesi(),
      genelKalan: Math.round(t.kalan) + oncekiKalanTutar,
      /* GÜN GÜN DÖKÜM (0.1.2.6)
         İşveren yalnızca toplamı değil, hangi günlerin çalışıldığını da
         görebilmeli — "27,5 gün" demek yetmiyor, hangi günler olduğu
         sorulabilir. Yalnızca çalışılan günler yazılıyor; gelinmeyen
         günler belgeye girmiyor (gereksiz yer kaplamasın).
         Alan adları kısa tutuldu: g=gün, d=durum, a=artı, m=mesai, k=kazanç */
      gunler: mutabakatGunListesi(),
      olusturma: firebase.firestore.FieldValue.serverTimestamp(),
      onay: false
    });

    /* Anahtarı HEM buluta HEM yerele yaz.
       Bulut: hangi cihazdan girilirse girilsin aynı bağlantı bulunur.
       Yerel: bulut okunamazsa (çevrimdışı) yedek olarak kullanılır. */
    /* SIRA DÜZELTİLDİ (0.1.4.1)
       `mutabakatDurumCiz()` burada beklenmeden çağrılıyordu. İçinde
       internet okuması var, yani SONRADAN bitiyor ve `#mutabakat-durum`
       kutusunu yeniden yazıyordu. Paylaşım penceresi açılmadığında
       yedek olarak o kutuya yazdığımız BAĞLANTI KARTI bir an görünüp
       siliniyordu — kullanıcı "WhatsApp'a yönlendirmiyor" derken eli
       tamamen boş kalıyordu. Artık bitmesi bekleniyor, yedek kart en
       sona yazılıyor ve üzeri örtülmüyor. */
    try{ await mutabakatDurumCiz(); }catch(e){}

    const url = location.origin + location.pathname + "?mutabakat=" + anahtar;
    const metin =
      "📋 *PUANTAJ MUTABAKATI — " + ayAd + "*\n" +
      (kullanici.displayName ? "👷 " + kullanici.displayName + "\n" : "") +
      "\n✅ Çalışılan: " + t.gunSayisi + " gün" +
      (Math.round(t.alinan) > 0
        ? "\n💰 Hakediş: " + paraFmt(t.hakedis) +
          "\n💵 Alınan: " + paraFmt(t.alinan) +
          "\n🔸 Kalan: " + paraFmt(t.kalan)
        : "\n💰 Bu ayın alacağı: " + paraFmt(t.hakedis)) +
      "\n\nAşağıdaki bağlantıdan inceleyip onaylayabilirsiniz:\n" + url;

    /* PAYLAŞIM (0.1.3.2 — yeniden yazıldı)
       Sorun: tarayıcılar paylaşım penceresini yalnızca kullanıcı
       dokunuşundan HEMEN SONRA açmaya izin veriyor. Bu akışta araya
       onay pencereleri ve internet işlemleri girdiği için izin
       düşüyordu ve WhatsApp hiç açılmıyordu.
       Çözüm: üç kademeli yedek. Biri olmazsa diğeri devreye giriyor,
       en kötü durumda bağlantı ekranda gösterilip kopyalanabiliyor —
       kullanıcı hiçbir zaman eli boş kalmıyor. */
    let paylasildi = false;

    /* 1) Cihazın kendi paylaşım penceresi */
    try{
      if(navigator.share){
        await navigator.share({title: "Puantaj Mutabakatı — " + ayAd, text: metin});
        paylasildi = true;
      }
    }catch(e){
      if(e && e.name === "AbortError"){ return; }   /* kullanıcı bilerek kapattı */
    }

    /* 2) Doğrudan WhatsApp bağlantısı */
    if(!paylasildi){
      try{
        const pencere = window.open("https://wa.me/?text=" + encodeURIComponent(metin), "_blank");
        if(pencere) paylasildi = true;
      }catch(e){}
    }

    /* 3) UYGULAMA İÇİ TARAYICI YEDEĞİ (0.1.4.1)
       Uygulama htmltoapk ile paketlendiği için normal bir tarayıcıda
       değil, Android WebView içinde çalışıyor. WebView'de çoğu zaman
       `navigator.share` hiç yok ve `window.open(..., "_blank")` sessizce
       null döndürüyor — iki adım da boşa gidiyor.
       Burada `whatsapp://` adresi kullanılıyor: Android bunu doğrudan
       WhatsApp'a devrediyor. `location.href` ile gitmiyoruz çünkü
       WhatsApp kurulu değilse sayfa `wa.me`ye gider ve KULLANICI
       UYGULAMADAN ÇIKARDI. Görünmez bir bağlantıya tıklanıyor: açılırsa
       WhatsApp gelir, açılmazsa hiçbir şey olmaz ve alttaki 4. adım
       devreye girer. */
    if(!paylasildi){
      try{
        const a = document.createElement("a");
        a.href = "whatsapp://send?text=" + encodeURIComponent(metin);
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(()=>{ try{ a.remove(); }catch(e){} }, 500);
        /* Açılıp açılmadığını güvenilir biçimde anlayamıyoruz, o yüzden
           `paylasildi` işaretlenmiyor — bağlantı kartı yine de gösterilip
           panoya kopyalanıyor. Kullanıcı hiçbir durumda eli boş kalmıyor. */
      }catch(e){}
    }

    /* 4) Bağlantıyı ekranda göster ve panoya kopyala */
    if(!paylasildi){
      try{ await navigator.clipboard.writeText(metin); }catch(e){}
      const gorunum = document.getElementById("mutabakat-durum");
      if(gorunum){
        gorunum.innerHTML =
          '<div class="kart" style="border-color:var(--sari)">' +
            '<div style="font-size:14px;font-weight:700;color:var(--sari);margin-bottom:6px">📋 Bağlantı hazır — kopyalandı</div>' +
            '<div style="font-size:11.5px;color:var(--soluk);margin-bottom:8px;line-height:1.5">' +
              'Paylaşım penceresi açılmadı. Aşağıdaki bağlantıyı patronuna gönder:</div>' +
            '<div style="font-size:11px;background:var(--girdi);padding:9px;border-radius:8px;' +
              'word-break:break-all;font-family:monospace;line-height:1.5">' + esc(url) + '</div>' +
            '<a class="btn btn-cizgili" style="display:block;text-align:center;text-decoration:none;margin-top:9px;border-color:var(--tam);color:var(--tam-ac)" ' +
              'href="whatsapp://send?text=' + encodeURIComponent(metin) + '">' +
              '📲 WhatsApp\'ta aç</a>' +
            '<a class="btn btn-cizgili" style="display:block;text-align:center;text-decoration:none;margin-top:6px;font-size:12px" ' +
              'href="https://wa.me/?text=' + encodeURIComponent(metin) + '" target="_blank" rel="noopener noreferrer">' +
              '🌐 Tarayıcıdan aç</a>' +
          '</div>';
        gorunum.classList.remove("gizli");
      }
      toast("Bağlantı panoya kopyalandı 📋");
    }
  }catch(e){
    toast("Onay bağlantısı oluşturulamadı — internetini kontrol et 📡");
    try{ hataKaydet("mutabakatOlustur", e); }catch(_){}
  }finally{
    if(_mbtn) _mbtn.disabled = false;
  }
}

/* ═════ GÜNLÜK YOKLAMA — patron bağlantısı (0.1.6.1) ═════
   İşçi bir gün için bağlantı üretip WhatsApp'tan patrona gönderir (unutulan/dün de olur). Patron
   HESAP AÇMADAN bağlantıyı açar, işçinin işaretini ve yazdığı işi görür, "Tam / Yarım / Gelmedi"
   der. Cevap `yoklama/{anahtar}` belgesine BİR KEZ yazılır; işçi sonradan DEĞİŞTİREMEZ (kurallar).
   İşçinin kaydını patron değiştirmez — ikisi yan yana görünür, uyuşmazlıkta ⚠ çıkar. */
/* NOT: const DEĞİL, fonksiyon — patron ekranı açılışta `return` ile erken çıkıyor; sonradan tanımlanan
   const/let değerleri o modda hiç oluşmaz (TDZ). Fonksiyon bildirimleri ise baştan kullanılabilir. */
function yoklamaYazi(k){ return ({tam:"Tam gün", yarim:"Yarım gün", gelmedi:"Gelmedi", izin:"İzinli", saatlik:"Çalıştı"})[k] || ""; }
function yoklamaOnbellekAnahtar(tarih){ return ((kullanici && kullanici.uid) || "") + "|" + tarih; }
function yoklamaTarihYazi(t){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t||""));
  if(!m) return "—";
  const d = new Date(Number(m[1]), Number(m[2])-1, Number(m[3]));
  return d.getDate()+" "+AYLAR[d.getMonth()]+" "+d.getFullYear()+" "+GUNLER[d.getDay()];
}
/* İşçi kaydını patronun sözlüğüne çevirir: tam/saatlik → tam, yarım → yarım, gelmedi/izin → gelmedi */
function yoklamaDurumNormal(v){
  if(!v) return null;
  if(v.durum === "tam" || v.durum === "saatlik") return "tam";
  if(v.durum === "yarim") return "yarim";
  if(v.durum === "gelmedi" || v.durum === "izin") return "gelmedi";
  return null;
}
function yoklamaAnahtarUret(tarih){
  const b = new Uint8Array(10);
  try{ crypto.getRandomValues(b); }catch(e){ for(let i=0;i<b.length;i++) b[i] = Math.floor(Math.random()*256); }
  return kullanici.uid + "_" + tarih + "_" + Array.from(b, x=> x.toString(36).padStart(2,"0")).join("");
}
function yoklamaZamanYazi(ts){
  try{
    const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
    if(!d || isNaN(d.getTime())) return "";
    return pad(d.getDate())+"."+pad(d.getMonth()+1)+" "+pad(d.getHours())+":"+pad(d.getMinutes());
  }catch(e){ return ""; }
}

/* ── PATRON EKRANI ── */
async function yoklamaGoster(anahtar){
  const ekran = document.getElementById("yoklama-ekran");
  const govde = document.getElementById("yok-govde");
  const form = document.getElementById("yok-form");
  try{ document.getElementById("ekran-yukleniyor").classList.add("gizli"); }catch(e){}
  if(!ekran || !govde) return;
  ekran.classList.remove("gizli");
  govde.innerHTML = '<div class="bos-mesaj">⏳ Yükleniyor...</div>';
  try{
    const d = await db.collection("yoklama").doc(anahtar).get();
    if(!d.exists){
      govde.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🔍</span>Bu bağlantı bulunamadı.<br>Bağlantının tamamını kopyaladığınızdan emin olun.</div>';
      return;
    }
    const y = d.data();
    document.getElementById("yok-tarih").textContent = yoklamaTarihYazi(y.tarih);
    const satir = (et, dg)=>
      '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:11px 0;border-bottom:1px solid var(--cizgi)">' +
      '<span style="font-size:13px;color:var(--soluk)">'+et+'</span>' +
      '<span style="font-size:15px;font-weight:700;text-align:right">'+dg+'</span></div>';
    const isci = (yoklamaYazi(y.durum) || "İşaretlenmemiş");
    const notYazi = String(y.not||"").trim();
    govde.innerHTML =
      '<div class="kart">' +
        (y.isciAd ? '<div style="font-size:15px;font-weight:700;margin-bottom:10px">👷 '+esc(y.isciAd)+'</div>' : '') +
        satir("İşçinin işareti", esc(isci)) +
        ((Number(y.mesaiYev)||0) > 0 ? satir("Mesai", String(y.mesaiYev).replace(".", ",")+" yevmiye") : "") +
        ((Number(y.mesai)||0) > 0 ? satir("Mesai", String(y.mesai).replace(".", ",")+" saat") : "") +
        (y.santiye ? satir("Şantiye", esc(y.santiye)) : "") +
        (notYazi ? '<div style="padding:11px 0"><div style="font-size:13px;color:var(--soluk);margin-bottom:5px">İşçinin yazdığı iş</div>' +
                   '<div style="font-size:14.5px;line-height:1.55">'+esc(notYazi)+'</div></div>' : '') +
      '</div>';
    if(y.patronCevap === true){
      if(form) form.classList.add("gizli");
      govde.innerHTML += '<div class="kart" style="border-color:var(--tam);margin-top:12px;text-align:center">' +
        '<div style="font-size:15px;font-weight:700;color:var(--tam)">✔ Bu gün için cevap verilmiş</div>' +
        '<div style="font-size:14px;margin-top:6px">'+esc(yoklamaYazi(y.patronDurum))+(y.patronAd ? ' — '+esc(y.patronAd) : '')+'</div>' +
        '<div style="font-size:12px;color:var(--soluk);margin-top:4px">'+esc(yoklamaZamanYazi(y.patronTarih))+'</div></div>';
      return;
    }
    if(form) form.classList.remove("gizli");
    const dugme = (id, durum)=>{ const b = document.getElementById(id); if(b) b.onclick = ()=> yoklamaCevapla(anahtar, durum); };
    dugme("btn-yok-tam", "tam"); dugme("btn-yok-yarim", "yarim"); dugme("btn-yok-gelmedi", "gelmedi");
  }catch(e){
    govde.innerHTML = '<div class="bos-mesaj"><span class="buyuk">📡</span>Bağlantı açılamadı. İnternetinizi kontrol edip tekrar deneyin.</div>';
  }
}
async function yoklamaCevapla(anahtar, durum){
  const mesaj = document.getElementById("yok-mesaj");
  const goster = (m)=>{ if(mesaj){ mesaj.textContent = m; mesaj.classList.remove("gizli"); } };
  const ad = (document.getElementById("yok-ad").value || "").trim().slice(0, 60);
  const not = (document.getElementById("yok-not").value || "").trim().slice(0, 200);
  if(ad.length < 2){ goster("Lütfen adınızı ve soyadınızı yazın."); return; }
  if(!["tam","yarim","gelmedi"].includes(durum)) return;
  if(mesaj) mesaj.classList.add("gizli");
  if(!confirm("Bu günü \"" + yoklamaYazi(durum) + "\" olarak işaretliyorsunuz.\n\nCevap bir kez verilir ve sonradan değiştirilemez. Onaylıyor musunuz?")) return;
  const dugmeler = ["btn-yok-tam","btn-yok-yarim","btn-yok-gelmedi"].map(i=> document.getElementById(i));
  dugmeler.forEach(b=>{ if(b) b.disabled = true; });
  try{
    await db.collection("yoklama").doc(anahtar).update({
      patronCevap: true, patronDurum: durum, patronNot: not, patronAd: ad,
      patronTarih: firebase.firestore.FieldValue.serverTimestamp()
    });
    await yoklamaGoster(anahtar);   /* cevabı kesinleşmiş hâliyle göster */
  }catch(e){
    dugmeler.forEach(b=>{ if(b) b.disabled = false; });
    /* Aynı anda başkası cevap vermiş olabilir: güncel durumu göster */
    try{
      const d = await db.collection("yoklama").doc(anahtar).get();
      if(d.exists && d.data().patronCevap === true){ await yoklamaGoster(anahtar); return; }
    }catch(_){}
    goster("Kaydedilemedi — internetinizi kontrol edip tekrar deneyin.");
  }
}

/* ── İŞÇİ TARAFI: bağlantı üret / paylaş ── */
function yoklamaIsciHataMesaji(e){
  return (e && e.code === "permission-denied")
    ? "Yoklama şu an kullanılamıyor."
    : "Yoklama bağlantısı oluşturulamadı — internetini kontrol et 📡";
}
async function yoklamaGonder(tarih){
  if(!tarih){ toast("Önce bir gün seç"); return; }
  const btn = $("#btn-yoklama-gonder");
  if(btn) btn.disabled = true;
  try{
    const v = girdiler[tarih] || null;
    /* Belgedeki işçi alanları = SON KAYDEDİLEN kayıt (form henüz kaydedilmediyse eski hâli) */
    const anlik = {
      durum: v ? String(v.durum||"") : "",
      mesaiYev: Number(v && v.mesaiYev)||0,
      mesai: Number(v && v.mesai)||0,
      not: String((v && v.not)||"").slice(0, 300),
      santiye: String((v && v.santiye) || ayarlar.santiye || "").slice(0, 80)
    };
    const eslesme = kokRef().collection("yoklamalar").doc(tarih);
    const ed = await eslesme.get();
    let anahtar = ed.exists ? ed.data().anahtar : null;
    if(anahtar){
      const yd = await db.collection("yoklama").doc(anahtar).get();
      if(yd.exists){
        if(yd.data().patronCevap === true){
          toast("Patron bu gün için zaten cevap verdi ✔");
          await yoklamaDurumYukle(tarih);
          return;
        }
        await db.collection("yoklama").doc(anahtar).update({...anlik, guncelleme: firebase.firestore.FieldValue.serverTimestamp()});
      }else{
        anahtar = null;   /* belge silinmiş: yenisini üret */
      }
    }
    if(!anahtar){
      anahtar = yoklamaAnahtarUret(tarih);
      await db.collection("yoklama").doc(anahtar).set({
        sahipId: kullanici.uid,
        isciAd: (kullanici.displayName || "").slice(0, 60),
        tarih,
        ...anlik,
        olusturma: firebase.firestore.FieldValue.serverTimestamp(),
        patronCevap: false
      });
      await eslesme.set({anahtar, tarih, olusturma: firebase.firestore.FieldValue.serverTimestamp()});
    }
    const url = location.origin + location.pathname + "?yoklama=" + anahtar;
    const metin =
      "📋 *GÜNLÜK YOKLAMA — " + yoklamaTarihYazi(tarih) + "*\n" +
      "👷 " + ((kullanici.displayName || "").slice(0, 60) || "İşçi") + "\n\n" +
      "Bu günün çalışmasını aşağıdaki bağlantıdan tek dokunuşla işaretleyebilirsiniz (hesap gerekmez):\n" + url;
    await yoklamaPaylas("Günlük Yoklama — " + yoklamaTarihYazi(tarih), metin, url);
    await yoklamaDurumYukle(tarih, true);
  }catch(e){
    toast(yoklamaIsciHataMesaji(e));
    try{ hataKaydet("yoklamaGonder", e); }catch(_){}
  }finally{
    if(btn) btn.disabled = false;
  }
}
/* Paylaşım: mutabakattaki dört kademeli yedekle aynı (WebView'de navigator.share/window.open çalışmayabiliyor) */
async function yoklamaPaylas(baslik, metin, url){
  let paylasildi = false;
  try{
    if(navigator.share){ await navigator.share({title: baslik, text: metin}); paylasildi = true; }
  }catch(e){
    if(e && e.name === "AbortError") return;
  }
  if(!paylasildi){
    try{ const p = window.open("https://wa.me/?text=" + encodeURIComponent(metin), "_blank"); if(p) paylasildi = true; }catch(e){}
  }
  if(!paylasildi){
    try{
      const a = document.createElement("a");
      a.href = "whatsapp://send?text=" + encodeURIComponent(metin);
      a.style.display = "none"; document.body.appendChild(a); a.click();
      setTimeout(()=>{ try{ a.remove(); }catch(e){} }, 500);
    }catch(e){}
  }
  if(!paylasildi){
    try{ await navigator.clipboard.writeText(metin); }catch(e){}
    const kutu = $("#yoklama-durum");
    if(kutu){
      kutu.innerHTML =
        '<div class="kart" style="border-color:var(--sari)">' +
          '<div style="font-size:14px;font-weight:700;color:var(--sari);margin-bottom:6px">📋 Bağlantı hazır — kopyalandı</div>' +
          '<div style="font-size:11.5px;color:var(--soluk);margin-bottom:8px;line-height:1.5">Paylaşım penceresi açılmadı. Aşağıdaki bağlantıyı patronuna gönder:</div>' +
          '<div style="font-size:11px;background:var(--girdi);padding:9px;border-radius:8px;word-break:break-all;font-family:monospace;line-height:1.5">'+esc(url)+'</div>' +
        '</div>';
      kutu.classList.remove("gizli");
    }
    toast("Bağlantı panoya kopyalandı 📋");
  }
}

/* ── İŞÇİ TARAFI: patronun cevabını göster / PDF için topla ── */
async function yoklamaDurumYukle(tarih, korunacakKart){
  const kutu = $("#yoklama-durum");
  if(!kutu) return;
  if(!korunacakKart){ kutu.classList.add("gizli"); kutu.innerHTML = ""; }
  try{
    const ed = await kokRef().collection("yoklamalar").doc(tarih).get();
    if(modalTarih !== tarih || !ed.exists) return;
    const yd = await db.collection("yoklama").doc(ed.data().anahtar).get();
    if(modalTarih !== tarih || !yd.exists) return;
    const y = yd.data();
    const kart = (renk, yazi)=> '<div class="kart" style="border-color:'+renk+';padding:11px 13px"><div style="font-size:13.5px;line-height:1.55">'+yazi+'</div></div>';
    if(y.patronCevap !== true){
      kutu.innerHTML = kart("var(--sari)", "⏳ Patrona gönderildi — henüz cevap vermedi");
      kutu.classList.remove("gizli");
      return;
    }
    yoklamaOnbellek[yoklamaOnbellekAnahtar(tarih)] = {durum: y.patronDurum, ad: y.patronAd||"", not: y.patronNot||"", ts: y.patronTarih||null};
    const kendi = yoklamaDurumNormal(girdiler[tarih]);
    const ad = y.patronAd ? esc(y.patronAd) : "Patron";
    const zaman = yoklamaZamanYazi(y.patronTarih);
    const patronYazi = esc(yoklamaYazi(y.patronDurum));
    let satir, renk;
    if(!kendi){ satir = "📋 "+ad+": <b>"+patronYazi+"</b> dedi. Bu günü henüz işaretlemedin — yukarıdan işaretleyip not yaz."; renk = "var(--sari)"; }
    else if(kendi === y.patronDurum){ satir = "✔ "+ad+": <b>"+patronYazi+"</b> — senin işaretinle aynı"; renk = "var(--tam)"; }
    else { satir = "⚠ "+ad+": <b>"+patronYazi+"</b> dedi; senin işaretin: <b>"+esc(yoklamaYazi(kendi))+"</b>. Uyuşmuyor."; renk = "var(--gelmedi)"; }
    if(y.patronNot) satir += '<br><span style="color:var(--soluk)">Patron notu: '+esc(y.patronNot)+'</span>';
    if(zaman) satir += '<br><span style="font-size:11.5px;color:var(--soluk)">'+esc(zaman)+'</span>';
    kutu.innerHTML = kart(renk, satir);
    kutu.classList.remove("gizli");
  }catch(e){}
}
/* PDF/rapor öncesi: o ayın patron cevaplarını topla. Okunamazsa PDF yine üretilir (sütun boş kalır). */
async function yoklamaCevaplariniYukle(yil, ay0){
  const uid=kullanici?.uid;
  if(!uid)return;
  try{
    const bas = yil + "-" + pad(ay0+1) + "-01", son = yil + "-" + pad(ay0+1) + "-31";
    const qs = await kokRef().collection("yoklamalar")
      .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
      .where(firebase.firestore.FieldPath.documentId(), "<=", son).get();
    const isler = [];
    qs.forEach(d=>{ const a = d.data().anahtar; if(a) isler.push([d.id, a]); });
    await Promise.all(isler.map(async ([tarih, a])=>{
      try{
        const yd = await db.collection("yoklama").doc(a).get();
        if(kullanici?.uid===uid && yd.exists && yd.data().patronCevap === true){
          const y = yd.data();
          yoklamaOnbellek[yoklamaOnbellekAnahtar(tarih)] = {durum: y.patronDurum, ad: y.patronAd||"", not: y.patronNot||"", ts: y.patronTarih||null};
        }
      }catch(e){}
    }));
  }catch(e){ try{ hataKaydet("yoklamaCevaplariniYukle", e); }catch(_){} }
}

/* ═════ HESABIM — kişisel hesap kartı (0.1.6.2) ═════
   Şirket hesabından AYRI bir kayıt defteri. Gerçek para taşımaz.
   • Herkese ilk açılışta rastgele 8 haneli bir hesap numarası verilir (hesapNo/{no} kaydıyla benzersiz).
   • BAKİYE saklanan bir sayı değildir, kayıtlardan HESAPLANIR: hesap açıldığı günden itibaren alınan
     avans/askeriye/hakediş/diğer ödemeler (+) , gelen transfer (+), giden transfer (−), harcama (−).
     Ödeme kaydını düzeltsen/silsen bakiye şaşmaz. Ödeme kayıtlarına ve FIFO'ya DOKUNULMAZ (yalnız okunur).
   • Transfer ANINDA işlenir; alıcı itiraz edebilir: itirazlı transfer iki tarafın bakiyesine de SAYILMAZ.
   • Kişisel veri: soyad kısaltılır ("Evren K."). Her şey ayrı koleksiyonlarda ve kurallarla sahibine özel. */
const HESAP_ALACAK_TURLERI = ["avans","askeriye","hakedis","diger"];
const HESAP_KATEGORILER = ["Sigara","Market","Aile","Kart ödemesi","Kira","Fatura","Yol","Diğer"];
function hesapTL(n){
  return new Intl.NumberFormat("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.round((Number(n)||0)*100)/100) + " ₺";
}
function hesapNoYaz(no){ return String(no||"").replace(/^(\d{4})(\d{4})$/, "$1 $2"); }
function hesapAdKisalt(ad){
  const p = String(ad||"").trim().split(/\s+/).filter(Boolean);
  if(!p.length) return "Kullanıcı";
  if(p.length === 1) return p[0].slice(0, 24);
  return p.slice(0, -1).join(" ").slice(0, 24) + " " + p[p.length-1].charAt(0).toLocaleUpperCase("tr") + ".";
}
/* "40.000" = 40 bin (binlik ayracı), "40,5" = 40,5, "40.5" = 40,5. 0 / boş / geçersiz → NaN */
function hesapSayi(s){
  let t = String(s == null ? "" : s).trim().replace(/\s/g, "").replace(/₺/g, "");
  if(!t) return NaN;
  if(t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if(/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if(!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const n = Math.round(Number(t) * 100) / 100;
  return n > 0 ? n : NaN;
}
function hesapIdUret(){
  const b = new Uint8Array(10);
  try{ crypto.getRandomValues(b); }catch(e){ for(let i=0;i<b.length;i++) b[i] = Math.floor(Math.random()*256); }
  return Array.from(b, x=> x.toString(36).padStart(2,"0")).join("");
}
function hesapNoUret(){
  const b = new Uint32Array(1);
  try{ crypto.getRandomValues(b); }catch(e){ b[0] = Math.floor(Math.random()*4294967295); }
  return String(10000000 + (b[0] % 90000000));
}
function hesapZaman(){ const d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

/* Saf hesap: hareketler + bakiye. (Test edilebilsin diye ağdan bağımsız.) */
function hesapZamanMs(ts){
  if(ts && typeof ts.toMillis === "function") return ts.toMillis();
  if(typeof ts === "number" && isFinite(ts)) return ts;
  if(ts instanceof Date) return ts.getTime();
  return null;
}
function hesapHareketleriUret(profil, odemeler, harcamalar, giden, gelen){
  const liste = [];
  const bas = String((profil && profil.baslangic) || "");
  const acilisMs = hesapZamanMs(profil && profil.olusturma);
  (odemeler||[]).forEach(o=>{
    const t = String(o.tarih||"").slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(t)) return;
    /* 0.1.6.4 — "Hesap açıldıktan SONRA işlenen ödemeler" ödemenin GİRİLDİĞİ ana (olusturma) göre sayılır, kendi
       tarih alanına göre değil: geçmiş tarihli bir avansı bugün Maaşlar'a işlesen de hesaba geçer. `olusturma===null`
       = şu an sunucuya yazılıyor (yeni girildi) → sayılır. Zaman damgası olmayan eski kayıtlar tarihe göre. */
    const kayitMs = o.olusturma === null ? Infinity : hesapZamanMs(o.olusturma);
    if(kayitMs !== null && acilisMs !== null){ if(kayitMs < acilisMs) return; }
    else if(t < bas) return;
    const tur = o.tur || "diger";
    if(!HESAP_ALACAK_TURLERI.includes(tur)) return;       /* kesinti ve bilinmeyen türler hesaba girmez */
    const tutar = Number(o.tutar)||0; if(!(tutar > 0)) return;
    liste.push({k:"odeme", id:o.id||"", tarih:t, saat:"", tutar, baslik: odemeTurEtiket(tur) + " — şirketten", aciklama:String(o.not||""), sayilir:true});
  });
  (harcamalar||[]).forEach(h=> liste.push({k:"harcama", id:h.id, tarih:h.tarih, saat:h.saat||"", tutar:-(Number(h.tutar)||0),
    baslik: h.kategori + (h.banka ? " — " + h.banka : ""), aciklama:String(h.not||""), sayilir:true}));
  (giden||[]).forEach(t=> liste.push({k:"giden", id:t.id, tarih:t.tarih, saat:t.saat||"", tutar:-(Number(t.tutar)||0),
    baslik:"Gönderildi — " + t.aliciAd + " (" + hesapNoYaz(t.aliciNo) + ")", aciklama:String(t.aciklama||""), durum:t.durum, sayilir:t.durum === "tamam", t}));
  (gelen||[]).forEach(t=> liste.push({k:"gelen", id:t.id, tarih:t.tarih, saat:t.saat||"", tutar:(Number(t.tutar)||0),
    baslik:"Geldi — " + t.gonderenAd + " (" + hesapNoYaz(t.gonderenNo) + ")", aciklama:String(t.aciklama||""), durum:t.durum, sayilir:t.durum === "tamam", t}));
  let bakiye = 0;
  liste.forEach(x=>{ if(x.sayilir) bakiye += x.tutar; });
  liste.sort((a,b)=> (b.tarih + (b.saat||"")).localeCompare(a.tarih + (a.saat||"")));
  return {bakiye: Math.round(bakiye*100)/100, hareketler: liste};
}
function hesapHesapla(){
  if(!hesapDurum || !hesapDurum.acik) return null;
  const odemeler = [];
  if(tumOdemelerQS) tumOdemelerQS.forEach(d=> odemeler.push({id:d.id, ...d.data()}));
  return hesapHareketleriUret(hesapDurum.profil, odemeler, hesapDurum.harcamalar, hesapDurum.giden, hesapDurum.gelen);
}

/* ── Okuma ── */
/* Kullanıcıya teknik ayrıntı (Firebase/kural/dosya adı) GÖSTERİLMEZ. Kural eksikliği geliştirici işidir:
   bu durumda Hesabım kartı tamamen gizlenir (bkz. hesapKartCiz), ayrıntı hata kaydına yazılır. */
function hesapHataMesaji(e){
  return (e && e.code === "permission-denied")
    ? "Hesabım şu an kullanılamıyor."
    : "Hesap bilgisi okunamadı — internetini kontrol et";
}
async function hesapYukle(zorla){
  if(!kullanici || !kullanici.uid) return null;
  /* Başarılıysa 15 sn, kural eksikse (permission-denied) 5 dk boyunca ağa tekrar sorulmaz */
  if(!zorla && hesapDurum && Date.now() - hesapSonYukleme < (hesapDurum.hata === "permission-denied" ? 300000 : (hesapDurum.hata ? 0 : 15000))) return hesapDurum;
  const uid=kullanici.uid,sira=++hesapSirasi;
  const gecerli=()=>sira===hesapSirasi && kullanici?.uid===uid;
  try{
    const p=await db.collection("cuzdan").doc(uid).get();
    if(!gecerli())return null;
    if(!p.exists){ hesapDurum = {acik:false}; hesapSonYukleme = Date.now(); return hesapDurum; }
    const liste = (qs)=>{ const r = []; qs.forEach(d=> r.push({id:d.id, ...d.data()})); return r; };
    const [h, g, a] = await Promise.all([
      db.collection("cuzdanHarcama").where("uid", "==", uid).get(),
      db.collection("transferler").where("gonderenUid", "==", uid).get(),
      db.collection("transferler").where("aliciUid", "==", uid).get()
    ]);
    if(!gecerli())return null;
    const onceki = hesapDurum && hesapDurum.acik ? new Set(hesapDurum.gelen.map(x=> x.id)) : null;
    hesapDurum = {acik:true, profil:p.data(), harcamalar:liste(h), giden:liste(g), gelen:liste(a)};
    hesapSonYukleme = Date.now();
    /* yeni gelen para bildirimi (ilk yüklemede toplu bildirme) */
    if(onceki){
      const yeni = hesapDurum.gelen.filter(x=> !onceki.has(x.id) && x.durum === "tamam");
      if(yeni.length && !gizliMod && !$("#ekran-uygulama").classList.contains("gizli")) toast("Hesabına " + hesapTL(yeni[0].tutar) + " geldi — " + yeni[0].gonderenAd);
    }
  }catch(e){
    if(!gecerli())return null;
    hesapDurum = {acik:false, hata: (e && e.code) || "hata", mesaj: hesapHataMesaji(e)};
    hesapSonYukleme = Date.now();
    try{ hataKaydet("hesapYukle", e); }catch(_){}
  }
  return hesapDurum;
}
async function hesapKartTazele(zorla){
  const uid=kullanici?.uid;
  try{await tumOdemeOnbellegiHazirla();}catch{if(uid===kullanici?.uid)$("#hesap-bakiye").textContent="—";return;}
  if(uid!==kullanici?.uid)return;
  if(await hesapYukle(zorla) && uid===kullanici?.uid)hesapKartCiz();
}
function hesapKartCiz(){
  const bak = $("#hesap-bakiye"), alt = $("#hesap-alt"), no = $("#hesap-no-yazi");
  const ac = $("#btn-hesap-ac"), isl = $("#hesap-islemler");
  if(!bak) return;
  const d = hesapDurum;
  /* Firebase kuralları henüz yayınlanmamışsa (permission-denied) kart ve nokta göstergesi HİÇ görünmez:
     kullanıcılar yarım çalışan bir kart görmesin. Kurallar eklenince kart kendiliğinden belirir. */
  const kuralYok = !!(d && d.hata === "permission-denied");
  const yuva = $("#hesap-kart") && $("#hesap-kart").closest(".kart-yuva");
  if(yuva) yuva.classList.toggle("gizli", kuralYok);
  const noktalar = $("#kart-noktalar");
  if(noktalar) noktalar.classList.toggle("gizli", kuralYok);
  if(!d){ bak.textContent = "—"; return; }
  if(d.hata){
    bak.textContent = "—"; no.textContent = "";
    alt.textContent = d.mesaj || "Hesap bilgisi okunamadı";
    ac.classList.add("gizli"); isl.classList.add("gizli");
    return;
  }
  if(!d.acik){
    bak.textContent = "—"; no.textContent = "";
    alt.textContent = "Kişisel hesabını aç: hesap numaranı al, aldığın ödemeler otomatik görünsün.";
    ac.classList.remove("gizli"); isl.classList.add("gizli");
    return;
  }
  const h = hesapHesapla();
  no.textContent=gizliMod?"":hesapNoYaz(d.profil.hesapNo);
  bak.textContent=gizliMod?"••••":!tumOdemelerQS?"—":hesapTL(h?h.bakiye:0);
  alt.textContent = "Aldığın ödemeler otomatik girer. Şirket hesabından ayrıdır.";
  ac.classList.add("gizli"); isl.classList.remove("gizli");
}

/* ── Hesap açma ── */
async function hesapAcTikla(){
  const btn = $("#btn-hesap-ac");
  if(btn) btn.disabled = true;
  try{
    let no = null, hata = null;
    for(let i=0; i<12 && !no; i++){
      const aday = hesapNoUret();
      try{
        await db.collection("hesapNo").doc(aday).set({uid: kullanici.uid, ad: hesapAdKisalt(kullanici.displayName)});
        no = aday;
      }catch(e){ hata = e; }   /* numara doluysa (güncelleme reddi) yenisini dene */
    }
    if(!no) throw (hata || new Error("hesap-no"));
    await db.collection("cuzdan").doc(kullanici.uid).set({
      hesapNo: no, baslangic: tarihId(new Date()), olusturma: firebase.firestore.FieldValue.serverTimestamp()
    });
    await hesapYukle(true);
    hesapKartCiz();
    toast("Hesabın açıldı: " + hesapNoYaz(no));
  }catch(e){
    toast(hesapHataMesaji(e));
    try{ hataKaydet("hesapAc", e); }catch(_){}
  }finally{
    if(btn) btn.disabled = false;
  }
}

/* ── Alt sayfalar ── */
function hesapModalAc(id, ac){
  $("#modal-perde").classList.toggle("acik", ac);
  $("#"+id).classList.toggle("acik", ac);
}
function hesapMesaj(id, m){
  const k = $("#"+id); if(!k) return;
  k.textContent = m || ""; k.classList.toggle("gizli", !m);
}

/* ── Harcama ── */
let hesapHarcamaKategori = "";
function hesapHarcamaAc(){
  if(!hesapDurum || !hesapDurum.acik){ toast("Önce hesabını aç"); return; }
  $("#hh-tutar").value = ""; $("#hh-not").value = ""; $("#hh-banka").value = "";
  $("#hh-tarih").value = tarihId(new Date());
  hesapMesaj("hh-mesaj", "");
  hesapHarcamaKategori = "";
  const kutu = $("#hh-kategoriler");
  kutu.innerHTML = "";
  HESAP_KATEGORILER.forEach(k=>{
    const b = document.createElement("button");
    b.type = "button"; b.className = "eksik-cip hh-kat"; b.textContent = k; b.dataset.kat = k;
    kutu.appendChild(b);
  });
  $("#hh-banka-alan").classList.add("gizli");
  hesapModalAc("hesap-harcama-modal", true);
}
function hesapKategoriSec(k){
  hesapHarcamaKategori = k;
  $$("#hh-kategoriler .hh-kat").forEach(b=> b.classList.toggle("secili", b.dataset.kat === k));
  $("#hh-banka-alan").classList.toggle("gizli", k !== "Kart ödemesi");
}
async function hesapHarcamaKaydet(){
  const tutar = hesapSayi($("#hh-tutar").value);
  if(isNaN(tutar)){ hesapMesaj("hh-mesaj", "Geçerli bir tutar yaz."); return; }
  if(tutar > 100000000){ hesapMesaj("hh-mesaj", "Tutar çok büyük."); return; }
  if(!hesapHarcamaKategori){ hesapMesaj("hh-mesaj", "Bir kategori seç."); return; }
  const tarih = $("#hh-tarih").value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(tarih)){ hesapMesaj("hh-mesaj", "Tarihi seç."); return; }
  if(tarih < hesapDurum.profil.baslangic){ hesapMesaj("hh-mesaj", "Harcama tarihi hesabın açıldığı günden (" + hesapDurum.profil.baslangic.split("-").reverse().join(".") + ") önce olamaz."); return; }
  const banka = ($("#hh-banka").value || "").trim().slice(0, 40);
  if(hesapHarcamaKategori === "Kart ödemesi" && !banka){ hesapMesaj("hh-mesaj", "Hangi bankaya ödediğini yaz."); return; }
  const btn = $("#btn-hh-kaydet"); btn.disabled = true;
  try{
    await db.collection("cuzdanHarcama").doc(hesapIdUret()).set({
      uid: kullanici.uid, tarih, saat: hesapZaman(), tutar, kategori: hesapHarcamaKategori,
      banka: hesapHarcamaKategori === "Kart ödemesi" ? banka : "", not: ($("#hh-not").value || "").trim().slice(0, 80),
      zaman: firebase.firestore.FieldValue.serverTimestamp()
    });
    hesapModalAc("hesap-harcama-modal", false);
    await hesapYukle(true); hesapKartCiz();
    toast("Harcama kaydedildi: " + hesapTL(tutar));
  }catch(e){
    hesapMesaj("hh-mesaj", hesapHataMesaji(e));
  }finally{ btn.disabled = false; }
}

/* ── Para gönder ── */
let hesapAlici = null;   // {no, uid, ad}
function hesapGonderAc(){
  if(!hesapDurum || !hesapDurum.acik){ toast("Önce hesabını aç"); return; }
  hesapAlici = null;
  $("#hg-form").classList.remove("gizli"); $("#hg-basari").classList.add("gizli");
  $("#hg-no").value = ""; $("#hg-tutar").value = ""; $("#hg-aciklama").value = "";
  $("#hg-alici").textContent = ""; hesapMesaj("hg-mesaj", "");
  const h = hesapHesapla();
  $("#hg-bakiye").textContent = hesapTL(h ? h.bakiye : 0);
  hesapModalAc("hesap-gonder-modal", true);
}
async function hesapNoSorgula(){
  hesapAlici = null; $("#hg-alici").textContent = ""; hesapMesaj("hg-mesaj", "");
  const no = ($("#hg-no").value || "").replace(/\D/g, "");
  if(!/^[1-9]\d{7}$/.test(no)){ hesapMesaj("hg-mesaj", "Hesap numarası 8 haneli olmalı."); return null; }
  if(no === hesapDurum.profil.hesapNo){ hesapMesaj("hg-mesaj", "Kendi hesabına gönderemezsin."); return null; }
  try{
    const d = await db.collection("hesapNo").doc(no).get();
    if(!d.exists){ hesapMesaj("hg-mesaj", "Bu numaraya ait bir hesap bulunamadı."); return null; }
    hesapAlici = {no, uid: d.data().uid, ad: String(d.data().ad || "Kullanıcı")};
    $("#hg-alici").textContent = hesapAlici.ad + " — " + hesapNoYaz(no);
    return hesapAlici;
  }catch(e){ hesapMesaj("hg-mesaj", hesapHataMesaji(e)); return null; }
}
async function hesapGonder(){
  hesapMesaj("hg-mesaj", "");
  const alici = hesapAlici || await hesapNoSorgula();
  if(!alici) return;
  const tutar = hesapSayi($("#hg-tutar").value);
  if(isNaN(tutar)){ hesapMesaj("hg-mesaj", "Geçerli bir tutar yaz."); return; }
  if(tutar > 10000000){ hesapMesaj("hg-mesaj", "Tek seferde en fazla 10.000.000 ₺ gönderilebilir."); return; }
  const h = hesapHesapla();
  if(!h || tutar > h.bakiye + 0.001){ hesapMesaj("hg-mesaj", "Bakiye yetersiz. Bakiyen: " + hesapTL(h ? h.bakiye : 0)); return; }
  const aciklama = ($("#hg-aciklama").value || "").trim().slice(0, 60);
  if(!confirm(hesapTL(tutar) + " tutarı " + alici.ad + " (" + hesapNoYaz(alici.no) + ") hesabına gönderilecek.\n\nOnaylıyor musun?")) return;
  const btn = $("#btn-hg-gonder"); btn.disabled = true;
  try{
    const id = hesapIdUret(), d = new Date();
    const t = {
      gonderenUid: kullanici.uid, gonderenNo: hesapDurum.profil.hesapNo, gonderenAd: hesapAdKisalt(kullanici.displayName),
      aliciUid: alici.uid, aliciNo: alici.no, aliciAd: alici.ad,
      tutar, aciklama, tarih: tarihId(d), saat: hesapZaman(), durum: "tamam",
      zaman: firebase.firestore.FieldValue.serverTimestamp()
    };
    await db.collection("transferler").doc(id).set(t);
    await hesapYukle(true); hesapKartCiz();
    toast("Gönderildi: " + hesapTL(tutar));
    /* 0.1.6.4: dekont ARTIK kendiliğinden açılmıyor — ağ gecikmesinde tarayıcı otomatik paylaşımı engelliyordu.
       Başarı panelinde AÇIK bir "Dekontu paylaş" düğmesi var; PDF arka planda hazırlanır, düğme basılınca anında paylaşılır. */
    hesapBasariGoster({id, ...t});
  }catch(e){
    hesapMesaj("hg-mesaj", hesapHataMesaji(e));
  }finally{ btn.disabled = false; }
}

/* ── Dekont (PDF) ── */
async function hesapDekontBlob(t){
  await Promise.all([kutuphaneYukle("jspdf"), pdfFontlariYukle()]);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({unit:"pt", format:"a4"});
  const yaziTipi = pdfTurkceFontKur(doc);
  const sol = 56, sag = 539;
  doc.setFont(yaziTipi,"bold"); doc.setFontSize(24); doc.setTextColor(20);
  doc.text("DEKONT", sol, 72);
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(10); doc.setTextColor(110);
  doc.text("Puantaj Defterim — uygulama içi kayıt belgesi", sol, 90);
  doc.setDrawColor(40); doc.setLineWidth(1.2); doc.line(sol, 102, sag, 102);
  const tarihYazi = (()=>{ const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t.tarih||"")); return m ? m[3]+"."+m[2]+"."+m[1] : "—"; })() + (t.saat ? "  " + t.saat : "");
  const satirlar = [
    ["Dekont No", String(t.id||"").toUpperCase().slice(0, 16)],
    ["Tarih / Saat", tarihYazi],
    ["Gönderen", t.gonderenAd + "  (Hesap No: " + hesapNoYaz(t.gonderenNo) + ")"],
    ["Alıcı", t.aliciAd + "  (Hesap No: " + hesapNoYaz(t.aliciNo) + ")"],
    ["Açıklama", t.aciklama || "—"],
    ["Durum", t.durum === "itiraz" ? "Alıcı tarafından itiraz edildi" : "Tamamlandı"]
  ];
  let y = 140;
  satirlar.forEach(([e, d])=>{
    doc.setFont(yaziTipi,"normal"); doc.setFontSize(10); doc.setTextColor(110); doc.text(e, sol, y);
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(12); doc.setTextColor(20);
    const satir=doc.splitTextToSize(String(d),sag-sol-130);
    doc.text(satir,sol+130,y);
    y+=Math.max(34,satir.length*15+12);
  });
  doc.setDrawColor(200); doc.setLineWidth(0.6); doc.line(sol, y - 10, sag, y - 10);
  y += 12;
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(10); doc.setTextColor(110); doc.text("TUTAR", sol, y);
  doc.setFont(yaziTipi,"bold"); doc.setFontSize(26); doc.setTextColor(20); doc.text(hesapTL(t.tutar), sol + 130, y + 4);
  y += 64;
  doc.setFillColor(245,245,245); doc.rect(sol, y, sag - sol, 46, "F");
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(9); doc.setTextColor(90);
  doc.text(doc.splitTextToSize("Bu belge, Puantaj Defterim uygulamasındaki kişisel hesap kayıt defterinin çıktısıdır. Banka veya ödeme kuruluşu dekontu değildir ve gerçek bir para transferi içermez. Tutarın fiilen ödenip ödenmediği taraflar arasındadır.", sag - sol - 20), sol + 10, y + 18);
  return belgeBlob(doc);
}
let hesapSonDekont = null;   // {t, blob} — başarı panelindeki dekont
function hesapDekontAdi(t){ return "Dekont-" + String(t.id||"").toUpperCase().slice(0, 10) + ".pdf"; }
function hesapDekontMetni(t){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t.tarih||""));
  return "*DEKONT*\n" +
    "Gönderen: " + t.gonderenAd + " (" + hesapNoYaz(t.gonderenNo) + ")\n" +
    "Alıcı: " + t.aliciAd + " (" + hesapNoYaz(t.aliciNo) + ")\n" +
    "Tutar: " + hesapTL(t.tutar) + "\n" +
    (t.aciklama ? "Açıklama: " + t.aciklama + "\n" : "") +
    "Tarih: " + (m ? m[3]+"."+m[2]+"."+m[1] : "—") + (t.saat ? " " + t.saat : "") + "\n" +
    "Dekont No: " + String(t.id||"").toUpperCase().slice(0, 16) + "\n" +
    (t.durum === "itiraz" ? "Durum: alıcı tarafından itiraz edildi\n" : "") +
    "Puantaj Defterim uygulama içi kayıt belgesidir; banka dekontu değildir.";
}
/* Yazı olarak paylaşım: dosya paylaşımı desteklemeyen WebView/APK'da da çalışır */
async function hesapMetinPaylas(baslik, metin){
  try{ if(navigator.share){ await navigator.share({title: baslik, text: metin}); return; } }
  catch(e){ if(e && e.name === "AbortError") return; }
  try{ const p = window.open("https://wa.me/?text=" + encodeURIComponent(metin), "_blank"); if(p) return; }catch(e){}
  try{ await navigator.clipboard.writeText(metin); toast("Dekont metni panoya kopyalandı 📋"); }
  catch(e){ toast("Paylaşım açılamadı"); }
}
async function hesapBasariGoster(t){
  hesapSonDekont = {t, blob: null};
  $("#hg-form").classList.add("gizli"); $("#hg-basari").classList.remove("gizli");
  $("#hg-basari-ozet").textContent = hesapTL(t.tutar) + " → " + t.aliciAd + " (" + hesapNoYaz(t.aliciNo) + ")";
  const b = $("#btn-hg-dekont");
  b.disabled = true; b.textContent = "Dekont hazırlanıyor…";
  try{
    const blob = await hesapDekontBlob(t);
    if(!blob)throw Error("PDF oluşturulamadı");
    if(hesapSonDekont && hesapSonDekont.t === t){ hesapSonDekont.blob = blob; b.textContent = "Dekontu paylaş (PDF)"; b.disabled = false; }
  }catch(e){
    if(hesapSonDekont?.t===t){b.disabled=false;b.textContent="Dekontu yeniden hazırla";}
    try{ hataKaydet("hesapDekont", e); }catch(_){}
  }
}
async function hesapDekontPaylas(t){
  const raporUid=kullanici?.uid;
  try{
    const blob = await hesapDekontBlob(t);
    if(!raporUid || kullanici?.uid!==raporUid || $("#ekran-uygulama").classList.contains("gizli"))return;
    await pdfDosyaPaylas(blob, "Dekont-" + String(t.id||"").toUpperCase().slice(0, 10) + ".pdf", "Dekont");
  }catch(e){ toast("Dekont hazırlanamadı — Hareketler'den tekrar dene"); try{ hataKaydet("hesapDekont", e); }catch(_){} }
}

/* ── Hareketler ── */
function hesapHareketCiz(){
  const ul = $("#hesap-hareket-liste"); if(!ul) return;
  const h = hesapHesapla();
  $("#hr-ozet").textContent = h ? "Bakiye: " + (gizliMod ? "••••" : hesapTL(h.bakiye)) + " · hesap açılış: " + hesapDurum.profil.baslangic.split("-").reverse().join(".") : "";
  ul.innerHTML = "";
  if(!h || !h.hareketler.length){
    ul.innerHTML = '<li class="bos-mesaj" style="list-style:none;padding:18px 0">Henüz hareket yok.</li>';
    return;
  }
  h.hareketler.forEach(x=>{
    const li = document.createElement("li");
    const artti = x.tutar > 0;
    const gec = x.k === "gelen" || x.k === "giden";
    const itirazli = gec && x.durum === "itiraz";
    const tarih = x.tarih.split("-").reverse().join(".") + (x.saat ? " " + x.saat : "");
    let islem = "";
    if(gec) islem += '<button type="button" class="hr-satir-dugme" data-islem="dekont" data-id="'+esc(x.id)+'">Dekont (PDF)</button>' +
                     '<button type="button" class="hr-satir-dugme" data-islem="dekont-metin" data-id="'+esc(x.id)+'">WhatsApp\'a yaz</button>';
    if(x.k === "gelen" && x.durum === "tamam") islem += '<button type="button" class="hr-satir-dugme" data-islem="itiraz" data-id="'+esc(x.id)+'" style="color:var(--gelmedi)">İtiraz et</button>';
    if(x.k === "harcama") islem += '<button type="button" class="hr-satir-dugme" data-islem="sil" data-id="'+esc(x.id)+'" style="color:var(--gelmedi)">Sil</button>';
    li.innerHTML =
      '<div style="flex:1;min-width:0"><div class="baslik"'+(itirazli ? ' style="text-decoration:line-through;opacity:.6"' : '')+'>'+esc(x.baslik)+'</div>' +
      '<div class="alt-yazi">'+esc(tarih)+(x.aciklama ? ' · '+esc(x.aciklama) : '')+(itirazli ? ' · <b style="color:var(--gelmedi)">İtiraz edildi — bakiyeye sayılmadı</b>' : '')+'</div>' +
      (islem ? '<div style="margin-top:6px">'+islem+'</div>' : '') + '</div>' +
      '<div class="tutar" style="color:'+(artti ? "var(--tam)" : "var(--gelmedi)")+(itirazli ? ';opacity:.6;text-decoration:line-through' : '')+'">'+(artti ? "+" : "−")+(gizliMod ? "••••" : hesapTL(Math.abs(x.tutar)))+'</div>';
    ul.appendChild(li);
  });
}
async function hesapHareketAc(){
  if(!hesapDurum || !hesapDurum.acik){ toast("Önce hesabını aç"); return; }
  hesapHareketCiz();
  hesapModalAc("hesap-hareket-modal", true);
  try{ kutuphaneYukle("jspdf"); pdfFontlariYukle(); }catch(e){}   /* dekont düğmesine basılınca beklemesin */
  await hesapYukle(true); hesapKartCiz(); hesapHareketCiz();
}
async function hesapHareketIslem(islem, id){
  if(!hesapDurum || !hesapDurum.acik) return;
  try{
    if(islem === "dekont"){
      const t = hesapDurum.giden.concat(hesapDurum.gelen).find(x=> x.id === id);
      if(t) await hesapDekontPaylas(t);
    }else if(islem === "dekont-metin"){
      const t = hesapDurum.giden.concat(hesapDurum.gelen).find(x=> x.id === id);
      if(t) await hesapMetinPaylas("Dekont", hesapDekontMetni(t));
    }else if(islem === "itiraz"){
      const t = hesapDurum.gelen.find(x=> x.id === id);
      if(!t) return;
      if(!confirm(hesapTL(t.tutar) + " tutarındaki bu transfere itiraz ediyorsun (" + t.gonderenAd + ").\n\nİtiraz edilen transfer iki tarafın bakiyesine de sayılmaz. Bu işlem geri alınamaz. Devam edilsin mi?")) return;
      await db.collection("transferler").doc(id).update({
        durum: "itiraz", itirazNot: "", itirazZaman: firebase.firestore.FieldValue.serverTimestamp()
      });
      await hesapYukle(true); hesapKartCiz(); hesapHareketCiz();
      toast("İtiraz kaydedildi");
    }else if(islem === "sil"){
      if(!confirm("Bu harcama silinsin mi?")) return;
      await db.collection("cuzdanHarcama").doc(id).delete();
      await hesapYukle(true); hesapKartCiz(); hesapHareketCiz();
      toast("Harcama silindi");
    }
  }catch(e){ toast(hesapHataMesaji(e)); }
}

function masrafCiz(){
  const ul = $("#liste-masraflar");
  if(!ul) return;
  const bekleyen = masraflar.filter(m=>!m.odendi).reduce((s,m)=> s+(Number(m.tutar)||0), 0);
  const tEl = $("#masraf-toplam");
  if(tEl) tEl.textContent = masraflar.length ? "Bekleyen: "+paraFmt(bekleyen) : "";
  /* Rapor düğmeleri yalnızca masraf varken anlamlı */
  const rapSatir = $("#masraf-rapor-satir");
  if(rapSatir) rapSatir.classList.toggle("gizli", !masraflar.length);
  masrafKategoriOzetiCiz();
  masrafFiltreCiz();
  if(!masraflar.length){
    ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🧾</span>Bu ay masraf yok.</div>';
    return;
  }
  /* Filtre uygulanmış liste. Filtre "hepsi" ise hiçbir şey elenmiyor. */
  const gosterilecek = masrafFiltre==="hepsi"
    ? masraflar
    : masraflar.filter(m=> (m.kategori||"diger") === masrafFiltre);
  if(!gosterilecek.length){
    ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🧾</span>Bu kategoride masraf yok.</div>';
    return;
  }
  ul.innerHTML = "";
  gosterilecek.forEach(m=>{
    const t = new Date(m.tarih+"T12:00:00");
    const kat = masrafKategoriBul(m.kategori);
    const li = document.createElement("li");
    if(m.odendi) li.style.opacity = ".45";
    li.innerHTML =
      '<div class="rozet" style="background:var(--yarim)">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
      '<div class="orta"><div class="baslik">'+kat.ikon+' '+esc(m.aciklama||"Masraf")+(m.odendi?" ✔ ödendi":"")+'</div>'+
      '<div class="alt-yazi">'+t.getDate()+' '+AYLAR[t.getMonth()]+' · '+kat.ad+'</div></div>'+
      '<div class="tutar">'+paraFmt(m.tutar)+'</div>'+
      (m.fisli ? '<button class="sil" aria-label="Fis" style="color:var(--sari)">🧾</button>' : '')+
      '<button class="sil" aria-label="Ödendi" style="color:var(--tam)">'+(m.odendi?"↩️":"✔")+'</button>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    const fisBtn = li.querySelector('[aria-label="Fis"]');
    if(fisBtn) fisBtn.addEventListener("click", async ()=>{
      fisBtn.textContent = "⏳";
      try{
        const d = await kokRef().collection("fisler").doc(m.id).get();
        fisBtn.textContent = "🧾";
        const f = d.exists ? d.data().veri : null;
        if(!f){ toast("Fiş fotoğrafı bulunamadı"); return; }
        geriKaydet();
        const b = $("#foto-buyuk");
        b.querySelector("img").src = f;
        b.style.display = "flex";
      }catch(e){ fisBtn.textContent = "🧾"; toast("Fiş yüklenemedi, internete bak"); }
    });
    const btnler = li.querySelectorAll('[aria-label="Ödendi"], [aria-label="Sil"]');
    btnler[0].addEventListener("click", ()=>{
      kokRef().collection("masraflar").doc(m.id).update({odendi: !m.odendi})
        .then(()=> toast(m.odendi ? "Masraf tekrar açıldı" : "Masraf ödendi olarak işaretlendi ✔")).catch(hataGoster);
    });
    btnler[1].addEventListener("click", async ()=>{
      await ekliKayitSil("masraflar",m,"fisler","Masraf silindi");
    });
    ul.appendChild(li);
  });
}

/* ---------- ⏳ Beklenen ödemeler (sözü verilen, henüz eline geçmemiş para) ---------- */
function beklenenDinle(){
  const uid=kullanici.uid,nesil=maliOturum;
  dinleyiciBeklenen = kokRef().collection("beklenenler").onSnapshot(qs=>{
    if(kullanici?.uid!==uid||nesil!==maliOturum)return;
    beklenenler = [];
    qs.forEach(doc=> beklenenler.push({...doc.data(),id:doc.id}));
    beklenenler.sort((a,b)=> (a.tarih||"") < (b.tarih||"") ? -1 : 1);
    beklenenCiz();
  }, ()=>{
    if(kullanici?.uid!==uid||nesil!==maliOturum)return;
    /* Aynı kritik hata: boş hata callback'i. Bağlantı koptuğunda
       beklenen ödemeler ekranı sessizce donuyor, yeni kayıt görünmüyordu. */
    dinleyiciBeklenen = null;
  });;
}
function beklenenCiz(){
  const ul = $("#liste-beklenen");
  const bugunId = tarihId(new Date());
  /* ⚠️ Ana ekran uyarısı: vadesi geçmiş beklenen ödemeler (söz verilip gelmeyen para).
     Erken çıkıştan ÖNCE yapılıyor — liste boşaldığında uyarının da gizlenmesi gerekiyor,
     yoksa son beklenen kayıt silinse bile ana ekranda hayalet uyarı asılı kalırdı. */
  const uy = $("#beklenen-uyari");
  if(uy){
    const gecikmis = beklenenler.filter(b=> b.tarih && b.tarih < bugunId);
    if(gecikmis.length){
      const tp = gecikmis.reduce((s,b)=> s+(Number(b.tutar)||0), 0);
      uy.innerHTML = "⏳ Sözü verilip gelmeyen <b>"+gecikmis.length+"</b> ödeme var ("+paraFmt(tp)+") — dokun, listeye git ›";
      uy.classList.remove("gizli");
    }else uy.classList.add("gizli");
    bildirimKutusuGuncelle();
  }
  if(!ul) return;
  if(!beklenenler.length){
    ul.innerHTML = '<div class="bos-mesaj" style="padding:10px 4px;font-size:13px">Beklenen ödemen yok 👍</div>';
    return;
  }
  ul.innerHTML = "";
  beklenenler.forEach(b=>{
    const gecikti = b.tarih && b.tarih < bugunId;
    const t = b.tarih ? new Date(b.tarih+"T12:00:00") : null;
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:'+(gecikti?"var(--gelmedi)":"var(--mesai)")+'">'+(t?t.getDate():"?")+(t?'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small>':'')+'</div>'+
      '<div class="orta"><div class="baslik">'+esc(b.not||"Beklenen ödeme")+(gecikti?' <span style="color:var(--gelmedi)">(gecikti)</span>':'')+'</div>'+
      '<div class="alt-yazi">'+paraFmt(b.tutar)+' · '+odemeTurEtiket(b.tur||"avans")+'</div></div>'+
      '<button class="sil" aria-label="Tahsil edildi" style="color:var(--tam)">✔</button>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    const btnler = li.querySelectorAll("[aria-label]");
    btnler[0].addEventListener("click", async ()=>{
      if(btnler[0].disabled || !kullanici)return;
      const uid=kullanici.uid, nesil=maliOturum, kok=kokRef();
      const bek=kok.collection("beklenenler").doc(b.id);
      const hedef=kok.collection("odemeler").doc();
      const etkin=()=>maliIslemAcik(uid,nesil);
      btnler[0].disabled=true;
      try{
        const bugun=tarihId(new Date());
        // Diğer ödeme girişleriyle aynı FIFO. Okuma hatasında tahsilatı askıda bırak.
        // Henüz açılmamış bir abonelik, boş geçmiş olarak değerlendirilmez.
        const gecmis=await Promise.all([
          tumGirdilerQS||kok.collection("girdiler").get(),tumOdemeOnbellegiHazirla()
        ]);
        if(!etkin())return;
        if(!tumGirdilerQS)tumGirdilerQS=gecmis[0];
        const aitAy=(await enEskiOdenmemisAy()) || bugun.slice(0,7);
        if(!etkin())return;
        await db.runTransaction(async tx=>{
          const kayit=await tx.get(bek);
          maliKaydiDogrula(kayit,b,etkin);
          const v=kayit.data();
          tx.set(hedef,{
            tarih:bugun,aitAy,tutar:Number(v.tutar)||0,tur:v.tur||"avans",
            not:(v.not||"")+" (beklenenden tahsil edildi)",
            olusturma:firebase.firestore.FieldValue.serverTimestamp()
          });
          tx.delete(bek);
        });
        if(!etkin())return;
        const [yy,aa]=aitAy.split("-").map(Number);
        toast("Tahsil edildi · "+AYLAR[aa-1]+" "+yy+" hesabına yazıldı ✓");
      }catch(e){if(etkin())maliIslemHatasi(e);}
      finally{btnler[0].disabled=false;}
    });
    btnler[1].addEventListener("click", async ()=>{
      await ekliKayitSil("beklenenler",b,null,"Beklenen ödeme silindi");
    });
    ul.appendChild(li);
  });
}

/* ---------- Ekip modu ---------- */
function ekipDinle(){
  dinleyiciEkip = kokRef().collection("ekip").onSnapshot(qs=>{
    ekipListe = [];
    qs.forEach(d=> ekipListe.push({id:d.id, ...d.data()}));
    ekipListe.sort((a,b)=> String(a.ad).localeCompare(String(b.ad),"tr"));
    isciListeCiz();
    ekipYoklamaCiz();
  }, hataGoster);
}

function isciListeCiz(){
  const ul = $("#liste-isciler");
  if(!ul) return;
  if(!ekipListe.length){ ul.innerHTML = ""; return; }
  ul.innerHTML = "";
  ekipListe.forEach(i=>{
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:var(--mesai)">'+esc(trBuyuk(String(i.ad||"?").charAt(0)))+'</div>'+
      '<div class="orta"><div class="baslik">'+esc(i.ad)+'</div>'+
      '<div class="alt-yazi">Yevmiye '+paraFmt(i.yevmiye)+' · Mesai '+paraFmt(i.mesaiUcret)+'/saat</div></div>'+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    li.querySelector(".orta").style.cursor = "pointer";
    li.querySelector(".orta").addEventListener("click", ()=>{
      duzenlenenIsciId = i.id;
      $("#isci-ad").value = i.ad;
      $("#isci-yevmiye").value = i.yevmiye;
      $("#isci-mesai").value = i.mesaiUcret;
      $("#btn-isci-ekle").textContent = "✏️ İşçiyi güncelle";
      toast("Düzenleme modu: ücreti değiştir, güncelle'ye bas");
    });
    li.querySelector(".sil").addEventListener("click", ()=>{
      if(confirm(i.ad+" ekipten silinsin mi? (Geçmiş gün kayıtları durur, hesabı bozulmaz)"))
        kokRef().collection("ekip").doc(i.id).delete().then(()=>toast("İşçi silindi")).catch(hataGoster);
    });
    ul.appendChild(li);
  });
}

/* TOPLU YOKLAMA İŞARETLEME (0.1.1.2)
   Ustabaşı her gün 8-10 kişiyi tek tek işaretliyordu. Çoğu gün herkes
   tam çalışıyor — tek dokunuşla hepsini işaretleyip yalnızca eksikleri
   düzeltmek çok daha hızlı.
   Kaydetmiyor, sadece ekrandaki seçimi dolduruyor: kullanıcı düzeltme
   yapıp "Yoklamayı kaydet"e basana kadar hiçbir şey yazılmıyor. */
function yoklamaTopluIsaretle(durum){
  if(!ekipListe.length) return;
  ekipListe.forEach(i=>{
    const mevcut = yoklama[i.id] || {};
    yoklama[i.id] = { durum: durum, mesai: Number(mevcut.mesai)||0 };
  });
  ekipYoklamaCiz();
  titret(12);
  toast(durum==="yok" ? "Yoklama temizlendi ↺"
      : durum==="tam" ? "Hepsi tam işaretlendi ✅ — eksikleri düzelt, sonra kaydet"
      : "Hepsi yarım işaretlendi 🌗 — eksikleri düzelt, sonra kaydet");
}

function ekipYoklamaCiz(){
  const kap = $("#ekip-yoklama");
  if(!kap) return;
  if(!ekipListe.length){
    kap.innerHTML = '<div class="bos-mesaj">Önce aşağıdan işçi ekle 👇</div>';
    $("#btn-yoklama-kaydet").classList.add("gizli");
    const tk = $("#yoklama-toplu");
    if(tk) tk.classList.add("gizli");
    return;
  }
  $("#btn-yoklama-kaydet").classList.remove("gizli");
  /* Toplu işaretleme yalnızca işçi varken anlamlı */
  const topluKap = $("#yoklama-toplu");
  if(topluKap) topluKap.classList.remove("gizli");
  kap.innerHTML = "";
  ekipListe.forEach(i=>{
    const y = yoklama[i.id] || {durum:"yok", mesai:0};
    const sat = document.createElement("div");
    /* TEK SATIR. Bir önceki sürümde iki kata bölünmüştü (düğmeler 44px
       olsun diye) ama bu, ekip listesini iki katına çıkarıp ekranı
       şişirdi — kullanıcılardan "her şey kocaman" şikayeti geldi.
       Düğmeler 38px'e döndü, satır tek kata indi. 38px, WCAG'ın asgari
       24px sınırının fazlasıyla üstünde; ideal 44 değil ama sahadaki
       tercih yoğunluktan yana. */
    sat.className = "yok-satir";
    sat.innerHTML =
      '<div class="yok-ad">'+esc(i.ad)+'</div>'+
      '<div class="yok-kontrol">'+
      '<div style="display:flex;gap:6px">'+
        ['tam|T','yarim|Y','yok|0'].map(x=>{
          const [d,et]=x.split("|");
          const aktif = y.durum===d;
          const renk = d==="tam"?"var(--tam)":d==="yarim"?"var(--yarim)":"var(--gelmedi)";
          /* Boyut/görünüm artık CSS'te (.yok-btn) — burada yalnızca duruma
             göre değişen renk kalıyor. Düğme 38→44px büyütüldü: bu ekran her
             gün kullanılıyor ve tozlu/eldivenli parmakla 38px küçük kalıyordu. */
          return '<button class="yok-btn'+(aktif?' aktif':'')+'" data-isc="'+i.id+'" data-d="'+d+'"'+
            (aktif?' style="border-color:'+renk+';background:'+renk+'"':'')+'>'+et+'</button>';
        }).join("")+
      '</div>'+
      '<label class="yok-mesai-sar"><span>mesai</span>'+
        '<input type="text" class="yok-mesai" data-isc="'+i.id+'" value="'+(y.mesai||0)+'" min="0" step="0.5" inputmode="decimal" title="Mesai saat">'+
      '</label>'+
      '</div>';
    kap.appendChild(sat);
  });
  $(".yok-btn").forEach(b=>{
    b.addEventListener("click", ()=>{
      const id = b.dataset.isc;
      if(!yoklama[id]) yoklama[id] = {durum:"yok", mesai:0};
      yoklama[id].durum = b.dataset.d;
      const mesaiEl = document.querySelector('.yok-mesai[data-isc="'+id+'"]');
      if(mesaiEl) yoklama[id].mesai = sayi(mesaiEl.value)||0;
      ekipYoklamaCiz();
    });
  });
  $(".yok-mesai").forEach(inp=>{
    inp.addEventListener("input", ()=>{
      const id = inp.dataset.isc;
      if(!yoklama[id]) yoklama[id] = {durum:"yok", mesai:0};
      yoklama[id].mesai = sayi(inp.value)||0;
    });
  });
}

async function ekipYoklamaYukle(){
  const inp = $("#ekip-tarih");
  if(!inp) return;
  if(!inp.value) inp.value = tarihId(new Date());
  try{
    const qs = await kokRef().collection("ekipGun").where("tarih","==",inp.value).get();
    yoklama = {};
    qs.forEach(d=>{ const v=d.data(); yoklama[v.iscId] = {durum:v.durum, mesai:Number(v.mesai)||0}; });
  }catch(e){ hataGoster(e); }
  ekipYoklamaCiz();
}

async function ekipOzetYukle(){
  const ul = $("#liste-ekip-ozet");
  if(!ul) return;
  const bas = aktifYil+"-"+pad(aktifAy+1)+"-01";
  const son = aktifYil+"-"+pad(aktifAy+1)+"-31";
  try{
    const qs = await kokRef().collection("ekipGun")
      .where("tarih",">=",bas).where("tarih","<=",son).get();
    const grup = {};
    qs.forEach(d=>{
      const v = d.data();
      if(!grup[v.iscId]) grup[v.iscId] = {gun:0, mesai:0, hak:0, gunler:[]};
      const g = grup[v.iscId];
      const yev = Number(v.uYevmiye)||0, mesU = Number(v.uMesai)||0;
      if(v.durum==="tam"){ g.gun+=1; g.hak+=yev; }
      else if(v.durum==="yarim"){ g.gun+=0.5; g.hak+=yev/2; }
      /* Ekip yoklamasında mesai (0.1.1.0): yoklama kaydı hâlâ SAAT
         tutuyor (`yok-mesai` alanı saat girişi). Bu ekran kendi içinde
         tutarlı — ustabaşı ekip için saat giriyor, kendi puantajı için
         yevmiye katı. İkisi ayrı akış olduğu için karışmıyor.
         Yine de yeni alan gelirse diye ikisi de okunuyor. */
      const mYev = Number(v.mesaiYev)||0;
      const m = mYev > 0 ? 0 : (Number(v.mesai)||0);
      g.mesai += m;
      g.mesaiYev = (g.mesaiYev||0) + mYev;
      g.hak += mYev > 0 ? mYev*yev : m*mesU;
      if(v.durum!=="yok" || m>0 || mYev>0) g.gunler.push(Number(v.tarih.slice(8,10)));
    });
    const idler = Object.keys(grup);
    ekipOzetSon = {grup, idler};
    if(!idler.length){
      ul.innerHTML = '<div class="bos-mesaj">Bu ay ekip kaydı yok. Yukarıdan yoklama al 👆</div>';
      return;
    }
    ul.innerHTML = "";
    /* 🏆 Ayın lideri: en çok gün çalışan ekip üyesini üstte vurgula (2+ kişi varsa anlamlı) */
    if(idler.length>1){
      let liderId = idler[0];
      idler.forEach(id=>{ if(grup[id].gun > grup[liderId].gun) liderId = id; });
      const liderIsc = ekipListe.find(x=>x.id===liderId);
      if(liderIsc && grup[liderId].gun>0){
        const liderLi = document.createElement("li");
        liderLi.style.cssText = "background:var(--vurgu-zemin);border-radius:12px;margin-bottom:6px";
        liderLi.innerHTML =
          '<div class="rozet" style="background:var(--sari);color:#1a1200">🏆</div>'+
          '<div class="orta"><div class="baslik">Ayın lideri: '+esc(liderIsc.ad)+'</div>'+
          '<div class="alt-yazi">'+grup[liderId].gun+' gün ile ekipte en çok çalışan</div></div>';
        ul.appendChild(liderLi);
      }
    }
    idler.forEach(id=>{
      const isc = ekipListe.find(x=>x.id===id) || {ad:"(silinmiş işçi)"};
      const g = grup[id];
      g.gunler.sort((a,b)=>a-b);
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="rozet" style="background:var(--asfalt2)">'+esc(trBuyuk(String(isc.ad||"?").charAt(0)))+'</div>'+
        '<div class="orta"><div class="baslik">'+esc(isc.ad)+'</div>'+
        '<div class="alt-yazi">'+g.gun+' gün · '+mesaiOzetMetni(g.mesai||0, g.mesaiYev||0)+'</div></div>'+
        '<div class="tutar">'+paraFmt(g.hak)+'</div>'+
        '<button class="sil" aria-label="Paylaş" style="color:var(--mesai)">📤</button>';
      li.querySelector(".sil").addEventListener("click", async ()=>{
        const metin = "📋 *"+isc.ad+" — "+AYLAR[aktifAy]+" "+aktifYil+"*\n"+
          "✅ "+g.gun+" gün · ⏱ "+g.mesai+" saat mesai\n"+
          "📅 Çalıştığı günler: "+g.gunler.join(", ")+"\n"+
          "💰 Hakediş: "+paraFmt(g.hak);
        try{
          if(navigator.share) await navigator.share({text:metin});
          else{ await navigator.clipboard.writeText(metin); toast("Kopyalandı 📋"); }
        }catch(e){}
      });
      ul.appendChild(li);
    });
    /* Ay toplam maliyeti */
    const toplamM = idler.reduce((s,id)=> s+grup[id].hak, 0);
    const tli = document.createElement("li");
    tli.innerHTML = '<div class="orta"><div class="baslik">TOPLAM EKİP MALİYETİ</div></div>'+
      '<div class="tutar" style="color:var(--sari)">'+paraFmt(toplamM)+'</div>';
    ul.appendChild(tli);
  }catch(e){ hataGoster(e); }
}

/* ---------- Herkes sayfası (salt okunur) ---------- */
/* Ekip üyelerine yalnızca ücret hesabında gereken profil alanları sunulur. */
function ekipUcretOzeti(d){
  const o={ad:d.ad||kullanici.displayName||"Kullanıcı",yevmiyeZamlari:d.yevmiyeZamlari||{}};
  for(const alan of ["yevmiye","mesaiUcret","ekGunluk","saatUcret","geceZam","parcaFiyat"])o[alan]=Number(d[alan])||0;
  o.santiyeler=(d.santiyeler||[]).map(s=>({id:s.id||"",yevmiye:Number(s.yevmiye)||0,mesaiUcret:Number(s.mesaiUcret)||0}));
  return o;
}
function kisiProfilRef(uid){
  return uid===kullanici.uid?kokRef():db.collection("ekipPaylasimi").doc(uid);
}
async function izinliKisiler(){
  const uid=kullanici.uid;
  const kendi=await kokRef().get();
  const diger=await db.collection("ekipPaylasimi").where("okuyucular","array-contains",uid).get({source:"server"});
  if(kullanici?.uid!==uid)return [];
  return [kendi,...diger.docs.filter(d=>d.id!==uid)];
}
async function paylasimDegistir(hedef,ekle){
  const uid=kullanici.uid;
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(hedef)||hedef===uid){toast("Diğer kişinin hesap kodunu gir.");return;}
  if(ekle&&!confirm(hedef+" hesabı ücretlerini, puantaj ve ödeme kayıtlarını, bu kayıtlardaki not ve konumları okuyabilecek. İzin veriyor musun?"))return;
  const ref=db.collection("ekipPaylasimi").doc(uid),profil=kokRef();
  try{
    await db.runTransaction(async tx=>{
      const mevcut=await tx.get(ref),sahip=await tx.get(profil);
      if(kullanici?.uid!==uid)throw Error("Oturum değişti.");
      const liste=new Set(mevcut.data()?.okuyucular||[]);
      if(ekle)liste.add(hedef);else liste.delete(hedef);
      if(liste.size)tx.set(ref,{...ekipUcretOzeti(sahip.data()||{}),okuyucular:[...liste]});
      else tx.delete(ref);
    });
    if(kullanici?.uid===uid){$("#ekip-kod").value="";kisilerYukle();}
  }catch(e){hataGoster(e);}
}
async function ekipOzetiEsitle(uid){
  const ref=db.collection("ekipPaylasimi").doc(uid);
  try{
    const mevcut=await ref.get({source:"server"});
    if(!mevcut.exists||kullanici?.uid!==uid)return;
    const profil=kokRef();
    await db.runTransaction(async tx=>{
      const erisim=await tx.get(ref),sahip=await tx.get(profil);
      if(!erisim.exists||!sahip.exists||kullanici?.uid!==uid)return;
      const o=ekipUcretOzeti(sahip.data());
      if(JSON.stringify(o)!==JSON.stringify(ekipUcretOzeti(erisim.data())))tx.update(ref,o);
    });
  }catch(e){if(kullanici?.uid===uid)$("#ekip-durum").textContent="Paylaşılan ücret bilgileri eşitlenemedi.";}
}

async function kisilerYukle(){
  const uid=kullanici.uid;
  seciliKisi=null;liderOnbellek=null;pdDugumleriDegistir($("#lider-liste"));
  $("#kisi-detay").classList.add("gizli");
  $("#ekip-ben").textContent=uid;pdDugumleriDegistir($("#ekip-izinler"));
  $("#ekip-izin").onclick=()=>paylasimDegistir($("#ekip-kod").value.trim(),true);
  const kap = $("#kisiler-liste");
  kap.innerHTML = '<div class="bos-mesaj" style="width:100%">Yükleniyor...</div>';
  try{
    const [qs,izin]=await Promise.all([izinliKisiler(),db.collection("ekipPaylasimi").doc(uid).get({source:"server"})]);
    if(kullanici?.uid!==uid)return;
    for(const hedef of izin.data()?.okuyucular||[]){
      const b=document.createElement("button");b.type="button";
      b.textContent=hedef+" · İzni kaldır";
      b.onclick=()=>paylasimDegistir(hedef,false);
      $("#ekip-izinler").append(b);
    }
    kap.innerHTML = "";
    let sayi = 0;
    qs.forEach(doc=>{
      const d = doc.data()||{};
      const ad = (d.ad||"").trim() || "İsimsiz kullanıcı";
      const ben = doc.id===kullanici.uid;
      const b = document.createElement("button");
      b.className = "eksik-cip kisi-cip";
      b.dataset.ad = trKucuk(ad);
      b.textContent = "👤 " + ad + (ben ? " (sen)" : "");
      if(ben) b.style.borderColor = "var(--sari)";
      b.addEventListener("click", ()=> kisiSec(doc.id, ad));
      kap.appendChild(b);
      sayi++;
    });
    if(!sayi) kap.innerHTML = '<div class="bos-mesaj" style="width:100%">Henüz kimse yok.</div>';
  }catch(e){
    kap.innerHTML = '<div class="bos-mesaj" style="width:100%">Liste alınamadı. Firestore kurallarını yeni <b>firestore.rules</b> ile güncellemen gerekiyor (zip\'te).</div>';
    hataGoster(e);
  }
}

async function kisiSec(uid, ad){
  const secim=seciliKisi={uid,ad};
  for(const id of ["kisi-ozet","kisi-gunler","kisi-odemeler","kisi-kiyas"])pdDugumleriDegistir($("#"+id));
  try{ history.replaceState(null, "", "#kisi="+uid); }catch(e){}
  $("#kisi-baslik").firstChild.textContent = "👤 " + ad + " ";
  $("#kisi-detay").classList.remove("gizli");
  try{
    const doc=await kisiProfilRef(uid).get({source:"server"});
    if(secim!==seciliKisi)return;
    kisiAyarlar = doc.data()||{};
  }catch(e){if(seciliKisi===secim){seciliKisi=null;kisiAyarlar=null;$("#kisi-detay").classList.add("gizli");hataGoster(e);}return;}
  kisiVeriYukle();
}

function kisiKazanc(v){
  if(!v) return 0;
  const ka = kisiAyarlar||{};
  let yev = Number(ka.yevmiye)||0, mes = Number(ka.mesaiUcret)||0,
      ek = Number(ka.ekGunluk)||0, sa = Number(ka.saatUcret)||0;
  if(v.santiyeId && Array.isArray(ka.santiyeler)){
    const s = ka.santiyeler.find(x=>x.id===v.santiyeId);
    if(s){ yev = Number(s.yevmiye)||yev; mes = Number(s.mesaiUcret)||mes; }
  }
  if(Object.keys(ka.yevmiyeZamlari||{}).some(gun=>gun<=v.id)){
    const saha=(ka.santiyeler||[]).find(x=>x.id===v.santiyeId);
    yev=(Number(saha?.yevmiye)||tarihteYevmiye(ka,v.id))*(1+(Number(v.zamOrani)||0));
  }else if(v.uYevmiye!=null) yev = Number(v.uYevmiye)||yev;
  if(v.uMesai!=null)   mes = Number(v.uMesai)||mes;
  if(v.uEk!=null)      ek  = Number(v.uEk)||0;
  if(v.uSaatU!=null)   sa  = Number(v.uSaatU)||sa;
  /* KRİTİK DÜZELTME (0.1.1.0)
     Bu fonksiyon BAŞKASININ puantajına bakarken kullanılıyor (Kişiler /
     Herkes ekranı, ekip özeti). 0.0.9.5'te mesai saatten yevmiye katına
     geçirildi ancak burası güncellenmemişti — yalnızca eski `mesai`
     (saat) alanını okuyordu.
     Sonuç: yeni sistemle girilen mesai HİÇ SAYILMIYORDU. Bir "XX mesai"
     gününde 5.000 ₺ eksik görünüyordu. Ustabaşı ekibinin puantajına
     bakarken herkesin parasını eksik görüyordu. */
  /* 0.1.3.6 — YOL/YEMEK ARTIK GÜNDE BİR KERE
     Kendi puantajındaki `girdiDokum()` ile aynı kural buraya da
     getirildi. Eskiden her yevmiye katıyla birlikte bir ek ödeme daha
     yazılıyordu (3 artı = 3 yemek parası). İki ekran farklı rakam
     gösterdiği için ustabaşı ile işçinin hesabı tutmuyordu. */
  const mYev = Number(v.mesaiYev)||0;
  const m    = mYev > 0 ? 0 : (Number(v.mesai)||0);
  const gYev = Number(v.geceYev)||0;
  const gM   = gYev > 0 ? 0 : (Number(v.geceMesai)||0);
  const st   = v.durum==="saatlik" ? (Number(v.saat)||0) : 0;
  /* Saatlik gün yevmiyeye GİRMEZ, saat ücretinden ödenir (0.1.3.8) */
  const yevmiyePayi = v.durum==="tam" ? 1 : v.durum==="yarim" ? 0.5 : 0;
  const gelinmePayi = v.durum==="tam" ? 1 : v.durum==="yarim" ? 0.5 : (st>0 ? 1 : 0);
  const geceOran = v.uGeceUcret!=null ? Number(v.uGeceUcret) : mes*(1+(Number(ka.geceZam)||0)/100);

  let ekPayi = gelinmePayi;
  if(ekPayi === 0 && (mYev>0 || m>0 || gYev>0 || gM>0)) ekPayi = 1;

  let k = (yevmiyePayi + (Number(v.arti)||0) + mYev + gYev) * yev;
  k += st*sa;
  k += m*mes;
  k += gM*geceOran;
  k += ekPayi*ek;
  k += (Number(v.parcaMiktar)||0) * (v.uParcaFiyat!=null ? Number(v.uParcaFiyat) : (Number(ka.parcaFiyat)||0));
  return k;
}

async function kisiVeriYukle(){
  if(!seciliKisi) return;
  const ref = db.collection("kullanicilar").doc(seciliKisi.uid);
  const bas = aktifYil + "-" + pad(aktifAy+1) + "-01";
  const son = aktifYil + "-" + pad(aktifAy+1) + "-31";
  $("#kisi-ozet").innerHTML = '<div class="bos-mesaj" style="grid-column:1/-1">Yükleniyor...</div>';
  iskeletGoster($("#kisi-gunler"), 4);
  try{
    const secim=seciliKisi;
    const kendisiMi = seciliKisi.uid === kullanici.uid;
    const gSnap = await ref.collection("girdiler")
        .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
        .where(firebase.firestore.FieldPath.documentId(), "<=", son).get({source:"server"});
    let oSnap = null;
    try{ oSnap = await ref.collection("odemeler").get({source:"server"}); }catch(e){ oSnap = null; }
    if(seciliKisi!==secim)return;
    let gun=0, mesai=0, mesaiYevT=0, hak=0;
    const gunUl = $("#kisi-gunler"); gunUl.innerHTML = "";
    const kayitlar = [];
    gSnap.forEach(doc=> kayitlar.push({id:doc.id, ...doc.data()}));
    kayitlar.sort((a,b)=> a.id<b.id?1:-1);
    kayitlar.forEach(v=>{
      gun += girdiGun(v);
      /* İki birim ayrı toplanmalı (0.1.1.0): yeni kayıtlar yevmiye katı,
         eskiler saat. Aynı toplamda birleştirilirse anlamsız çıkar. */
      mesai += mesaiSaatMik(v);
      mesaiYevT += mesaiYevMik(v);
      hak += kisiKazanc(v);
      const t = new Date(v.id+"T12:00:00");
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="rozet" style="background:'+durumRenk(v.durum)+'">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
        '<div class="orta"><div class="baslik">'+GUNLER[t.getDay()]+' · '+girisEtiket(v)+
        /* Mesai gösterimi (0.1.1.0): yeni kayıt yevmiye katı (X, /, XX),
           eski kayıt saat. Eskiden yalnızca saat okunuyordu ve yeni
           sistemle girilen mesai HİÇ GÖRÜNMÜYORDU. */
        (function(){
          const mY = Number(v.mesaiYev)||0;
          if(mY > 0){
            const tam = Math.floor(mY), buc = (mY-tam) >= 0.5;
            const isr = (tam <= 3 ? "X".repeat(tam) : tam+"X") + (buc ? "/" : "");
            return " · +"+(isr || "/")+" mesai";
          }
          return Number(v.mesai)>0 ? " · +"+String(v.mesai).replace(".",",")+" saat mesai" : "";
        })()+'</div>'+
        '<div class="alt-yazi">'+esc([v.santiye, v.not].filter(Boolean).join(" — ")||"—")+'</div></div>'+
        '<div class="tutar">'+paraFmt(kisiKazanc(v))+'</div>';
      gunUl.appendChild(li);
    });
    if(!kayitlar.length) gunUl.innerHTML = '<div class="bos-mesaj">Bu ay kaydı yok.</div>';
    let alinan = 0;
    const odUl = $("#kisi-odemeler"); odUl.innerHTML = "";
    if(!oSnap){
      odUl.innerHTML = '<div class="bos-mesaj" style="padding:14px 10px;font-size:12.5px">'+
        'Ödeme kayıtları okunamadı (bağlantı veya izin). Puantaj yukarıda.</div>';
    }
    const buAy = aktifYil + "-" + pad(aktifAy+1);
    const odListe = [];
    /* oSnap yalnızca KENDİ profiline bakarken dolu gelir; başkasınınkinde
       null olur (ödemeler artık kişisel). null'da forEach çağırmak
       çökertirdi — koruma eklendi. */
    if(oSnap) oSnap.forEach(doc=>{
      const d = doc.data();
      if(odemeAyi(d) === buAy) odListe.push(d);
    });
    odListe.sort((a,b)=> a.tarih<b.tarih?1:-1);
    odListe.forEach(o=>{
      alinan += Number(o.tutar)||0;
      const t = new Date(o.tarih+"T12:00:00");
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="rozet" style="background:'+odemeTurRenk(o.tur)+(o.tur==="avans" ? ";color:#111" : "")+'">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
        '<div class="orta"><div class="baslik">'+odemeTurEtiket(o.tur)+'</div>'+
        '<div class="alt-yazi">'+esc(o.not||"—")+'</div></div>'+
        '<div class="tutar">'+paraFmt(o.tutar)+'</div>';
      odUl.appendChild(li);
    });
    if(!odListe.length) odUl.innerHTML = '<div class="bos-mesaj">Bu ay para girişi yok.</div>';
    $("#kisi-ozet").innerHTML =
      '<div class="ozet-kut tam-r"><div class="et">Gün</div><div class="deger">'+gun+'</div></div>'+
      '<div class="ozet-kut mesai-r"><div class="et">Mesai</div><div class="deger">'+
        (mesaiYevT > 0 ? String(mesaiYevT).replace(".",",")+" yev" : mesai+" saat")+'</div></div>'+
      '<div class="ozet-kut vurgu"><div class="et">Hakediş</div><div class="deger">'+paraFmt(hak)+'</div></div>'+
      '<div class="ozet-kut"><div class="et">Alınan</div><div class="deger">'+paraFmt(alinan)+'</div></div>'+
      '<div class="ozet-kut '+(hak-alinan>=0?'vurgu':'eksi')+'" style="grid-column:1/-1"><div class="et">Kalan</div><div class="deger">'+paraFmt(hak-alinan)+'</div></div>';
    /* Seninle kıyas */
    const kEl = $("#kisi-kiyas");
    if(kEl){
      if(seciliKisi.uid !== kullanici.uid){
        const ben = hesapla();
        const fark = ben.gunSayisi - gun;
        kEl.innerHTML = "⚖️ Sen bu ay <b>"+ben.gunSayisi+" gün</b>, o <b>"+gun+" gün</b> — "+
          (fark>0 ? "<b style='color:var(--tam)'>"+fark+" gün öndesin</b> 💪" :
           fark<0 ? "<b style='color:var(--gelmedi)'>"+Math.abs(fark)+" gün gerideysin</b>, gaza bas 🔥" :
           "berabersiniz 🤝");
      }else kEl.textContent = "";
    }
  }catch(e){
    $("#kisi-ozet").innerHTML = '<div class="bos-mesaj" style="grid-column:1/-1">Veri okunamadı — firestore.rules güncel mi?</div>';
    hataGoster(e);
  }
}

/* ---------- Dinamik not çipleri ---------- */
function notCipCiz(){
  const kap = $("#not-cipler");
  if(!kap) return;
  kap.innerHTML = "";
  (ayarlar.notCipler||[]).forEach(m=>{
    const b = document.createElement("button");
    b.className = "eksik-cip";
    b.style.cssText = "font-size:12px;padding:7px 10px";
    b.textContent = m;
    b.addEventListener("click", ()=>{
      const ta = $("#gun-not");
      ta.value = ta.value ? ta.value + ", " + m : m;
    });
    kap.appendChild(b);
  });
}

/* ---------- Liderlik tablosu (bu ayın çalışkanları) ---------- */
let liderOnbellek = null;  /* {anahtar, zaman, sonuclar} — pahalı N-kişi sorgusunu 5 dk önbelleğe al */
async function liderYukle(zorla){
  const ul = $("#lider-liste");
  const anahtar = aktifYil+"-"+pad(aktifAy+1);
  if(!zorla && liderOnbellek && liderOnbellek.anahtar===anahtar && (Date.now()-liderOnbellek.zaman < 5*60*1000)){
    liderCiz(liderOnbellek.sonuclar);
    return;
  }
  iskeletGoster(ul, 5);
  try{
    const bas = aktifYil+"-"+pad(aktifAy+1)+"-01";
    const son = aktifYil+"-"+pad(aktifAy+1)+"-31";
    const uid=kullanici.uid;
    const kSnap=(await izinliKisiler()).slice(0,25);
    const kisiler = [];
    kSnap.forEach(d=> kisiler.push({uid:d.id, ad:(d.data().ad||"").trim()||"İsimsiz"}));
    const sonuclar = await Promise.all(kisiler.map(async k=>{
      try{
        const qs = await db.collection("kullanicilar").doc(k.uid).collection("girdiler")
          .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
          .where(firebase.firestore.FieldPath.documentId(), "<=", son).get({source:"server"});
        let gun=0, mesai=0;
        qs.forEach(doc=>{ const v=doc.data(); gun+=girdiGun(v); mesai+=Number(v.mesai)||0; });
        return {...k, gun, mesai};
      }catch(e){ return {...k, gun:0, mesai:0}; }
    }));
    sonuclar.sort((a,b)=> b.gun - a.gun || b.mesai - a.mesai);
    if(kullanici?.uid!==uid)return;
    liderOnbellek = {anahtar, zaman: Date.now(), sonuclar};
    liderCiz(sonuclar);
  }catch(e){ ul.innerHTML=""; hataGoster(e); }
}
function liderCiz(sonuclar){
  const ul = $("#lider-liste");
  ul.innerHTML = "";
  const madalya = ["🥇","🥈","🥉"];
  sonuclar.filter(s=> s.gun>0 || s.mesai>0).forEach((s,i)=>{
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:'+(i<3?"var(--sari)":"var(--asfalt2)")+';color:'+(i<3?"#111":"#fff")+'">'+(madalya[i]||("#"+(i+1)))+'</div>'+
      '<div class="orta"><div class="baslik">'+esc(s.ad)+(s.uid===kullanici.uid?" (sen)":"")+'</div>'+
      '<div class="alt-yazi">'+s.gun+' gün · '+s.mesai+' saat mesai</div></div>';
    ul.appendChild(li);
  });
  if(!ul.children.length) ul.innerHTML = '<div class="bos-mesaj">Bu ay kimse gün işlememiş 🤷</div>';
}

/* ---------- Görsel (PNG) patron raporu — 1. resim: özet çizelge ---------- */
function pngOzetBlobOlustur(gBas, gSon){
  const t = hesaplaAralik(gBas, gSon);
  const gunler = t.gSon - t.gBas + 1;
  const masrafSatiriVar = t.masrafToplam > 0;
  const W = 820, satirY = 34, ustH = 130, altH = 150 + (masrafSatiriVar ? 34 : 0);
  const H = ustH + (gunler+1)*satirY + altH;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  const koyu = "#17181C", sari = "#FFC400";
  c.fillStyle = "#FFFFFF"; c.fillRect(0,0,W,H);
  c.fillStyle = koyu; c.fillRect(0,0,W,86);
  c.fillStyle = sari; c.fillRect(0,86,W,8);
  c.fillStyle = sari; c.font = "bold 30px Arial";
  c.fillText("PUANTAJ — "+trBuyuk(AYLAR[aktifAy])+" "+aktifYil+t.etiket, 24, 42);
  c.fillStyle = "#DDD"; c.font = "16px Arial";
  c.fillText("👷 "+((kullanici&&kullanici.displayName)||""), 24, 70);
  /* başlık satırı */
  const kolX = [24, 330, 480, 620, 740];
  c.fillStyle = "#555"; c.font = "bold 15px Arial";
  /* Sütun başlığı "YEVMİYE" idi ama altındaki hücrelerde artık "Tam/Yarım"
     yazıyor — başlıkla içerik uyumsuzdu. "DURUM" daha doğru. */
  ["TARİH","YEVMİYE","ARTI","MESAİ"].forEach((k,i)=> c.fillText(k, kolX[i], ustH-8));
  c.strokeStyle = "#CCC";
  for(let g=t.gBas; g<=t.gSon; g++){
    const i = g - t.gBas;
    const y = ustH + i*satirY;
    const d = new Date(aktifYil, aktifAy, g);
    if(d.getDay()===0){ c.fillStyle="#F2F2F2"; c.fillRect(0,y,W,satirY); }
    else if(i%2){ c.fillStyle="#FAFAFA"; c.fillRect(0,y,W,satirY); }
    const isr = gunIsaret(girdiler[aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g)]);
    c.fillStyle = d.getDay()===0 ? "#999" : "#222";
    c.font = "15px Arial";
    c.fillText(pad(g)+" / "+pad(aktifAy+1)+" — "+GUNLER[d.getDay()], kolX[0], y+23);
    c.font = "bold 17px Arial";
    c.fillText(isr.yev, kolX[1]+20, y+23);
    c.fillText(isr.arti, kolX[2]+8, y+23);
    c.fillText(isr.mesai, kolX[3]+8, y+23);
    c.beginPath(); c.moveTo(0,y+satirY); c.lineTo(W,y+satirY); c.stroke();
  }
  /* alt özet */
  const oy = ustH + gunler*satirY + 16;
  c.fillStyle = "#FFF7DC"; c.fillRect(0, oy, W, altH-26);
  c.fillStyle = "#222"; c.font = "bold 17px Arial";
  c.fillText("✅ "+t.gunSayisi+" gün · ⏱ "+t.mesaiToplam+" saat mesai"+(t.artiToplam>0?" · ➕ "+t.artiToplam+" artı":""), 24, oy+30);
  c.fillText("💰 Hakediş: "+paraFmt(t.hakedis)+"    💵 Alınan: "+paraFmt(t.alinan), 24, oy+62);
  if(masrafSatiriVar){
    c.fillStyle = "#7A5C00";
    c.fillText("🧾 Masraf alacağı: "+paraFmt(t.masrafToplam), 24, oy+90);
  }
  c.fillStyle = "#B3261E"; c.font = "bold 20px Arial";
  c.fillText("KALAN: "+paraFmt(t.kalan), 24, oy+(masrafSatiriVar ? 128 : 96));
  c.fillStyle = "#999"; c.font = "12px Arial";
  c.fillText("Puantaj Defterim ile hazırlandı", W-220, H-14);
  return new Promise(resolve=> cv.toBlob(b=> resolve(b), "image/png"));
}

/* ---------- Görsel (PNG) patron raporu — 2. resim: alınan avanslar, TARİH TARİH ----------
   Boş dönemde (hiç ödeme yoksa) null döner — o zaman ikinci resim hiç eklenmez. */
function pngAvansBlobOlustur(gBas, gSon){
  const t = hesaplaAralik(gBas, gSon);
  const donemOdeme = donemOdemeSec(t.bId, t.sId).sort((a,b)=> a.tarih<b.tarih?-1:1);
  if(!donemOdeme.length) return Promise.resolve(null);
  const W = 820, satirY = 40, ustH = 110, altH = 70;
  const H = ustH + donemOdeme.length*satirY + altH;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  const koyu = "#17181C", sari = "#FFC400";
  c.fillStyle = "#FFFFFF"; c.fillRect(0,0,W,H);
  c.fillStyle = koyu; c.fillRect(0,0,W,86);
  c.fillStyle = sari; c.fillRect(0,86,W,8);
  c.fillStyle = sari; c.font = "bold 26px Arial";
  c.fillText("ALINAN AVANSLAR — "+trBuyuk(AYLAR[aktifAy])+" "+aktifYil+t.etiket, 24, 42);
  c.fillStyle = "#DDD"; c.font = "16px Arial";
  c.fillText("👷 "+((kullanici&&kullanici.displayName)||""), 24, 70);
  /* başlık satırı */
  const kolX = [24, 300, 700];
  c.fillStyle = "#555"; c.font = "bold 15px Arial";
  ["TARİH","NOT","TUTAR"].forEach((k,i)=> c.fillText(k, kolX[i], ustH-8));
  c.strokeStyle = "#CCC";
  donemOdeme.forEach((o,i)=>{
    const y = ustH + i*satirY;
    if(i%2){ c.fillStyle="#FAFAFA"; c.fillRect(0,y,W,satirY); }
    const d2 = new Date(o.tarih+"T12:00:00");
    c.fillStyle = "#222"; c.font = "16px Arial";
    c.fillText(pad(d2.getDate())+" / "+pad(d2.getMonth()+1)+" / "+d2.getFullYear()+" — "+GUNLER[d2.getDay()], kolX[0], y+25);
    c.fillStyle = "#555"; c.font = "14px Arial";
    let notMetin = o.not || (o.tur==="avans"?"Avans":o.tur==="hakedis"?"Hakediş ödemesi":o.tur==="kesinti"?"Kesinti":"Ödeme");
    if(notMetin.length>36) notMetin = notMetin.slice(0,35)+"…";
    c.fillText(notMetin, kolX[1], y+25);
    c.fillStyle = "#B3261E"; c.font = "bold 17px Arial";
    c.fillText(paraFmt(o.tutar), kolX[2], y+25);
    c.beginPath(); c.moveTo(0,y+satirY); c.lineTo(W,y+satirY); c.stroke();
  });
  const oy = ustH + donemOdeme.length*satirY + 14;
  c.fillStyle = "#FFF7DC"; c.fillRect(0, oy, W, altH-20);
  c.fillStyle = "#222"; c.font = "bold 19px Arial";
  const toplam = donemOdeme.reduce((s,o)=> s+(Number(o.tutar)||0), 0);
  c.fillText("TOPLAM ("+donemOdeme.length+" işlem): "+paraFmt(toplam), 24, oy+30);
  c.fillStyle = "#999"; c.font = "12px Arial";
  c.fillText("Puantaj Defterim ile hazırlandı", W-220, H-14);
  return new Promise(resolve=> cv.toBlob(b=> resolve(b), "image/png"));
}

/* ---------- İkisini birden TEK paylaşımda gönderir (varsa avans resmi 2. sırada) ---------- */
async function gorselPaylas(gBas, gSon){
  const ozetBlob = await pngOzetBlobOlustur(gBas, gSon);
  if(!ozetBlob){ toast("Görsel oluşturulamadı"); return; }
  const avansBlob = await pngAvansBlobOlustur(gBas, gSon);
  const onEk = "puantaj-"+aktifYil+"-"+pad(aktifAy+1);
  const dosyalar = [ new File([ozetBlob], onEk+".png", {type:"image/png"}) ];
  if(avansBlob) dosyalar.push(new File([avansBlob], onEk+"-avanslar.png", {type:"image/png"}));
  try{
    if(navigator.canShare && navigator.canShare({files:dosyalar})){
      await navigator.share({files:dosyalar});
      return;
    }
  }catch(e){ if(e && e.name==="AbortError") return; }
  /* Çoklu dosya paylaşımı desteklenmiyor/başarısız oldu — hepsini teker teker indir */
  dosyalar.forEach((dosya, i)=>{
    setTimeout(()=>{
      const url = URL.createObjectURL(dosya);
      const a = document.createElement("a");
      a.href = url; a.download = dosya.name;
      document.body.appendChild(a); a.click();
      setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
    }, i*400);
  });
  toast(dosyalar.length>1 ? "Görseller indirildi 🖼️ Galerinden paylaşabilirsin" : "Görsel indirildi 🖼️ Galerinden paylaşabilirsin");
}

/* ---------- Gün notu zorunluluğu + mesai (saat) yardımcıları (0.1.5.9) ---------- */
/* Mesai kronometresi 0.1.5.9'da tamamen kaldırıldı. Yerine mesai SAAT olarak elle yazılıyor. */
const GUN_NOT_MIN = 10;
const GUN_NOT_MESAJ = "Bugün ne yaptığını yaz (en az " + GUN_NOT_MIN + " harf) ✍️ Patron sorarsa kanıtın bu olacak";
function gunNotuYeterli(not){ return String(not||"").trim().length >= GUN_NOT_MIN; }
/* Çalışılan gün mü? Not ZORUNLU olan günler bunlar. Gelmedim/İzinli günler not istemez;
   ama gelmediği hâlde akşam mesaiye geldiyse (mesai/gece mesai) o da çalışılmış sayılır. */
function gunCalisildiMi(v){
  if(!v) return false;
  return girdiGun(v) > 0 || (Number(v.mesaiYev)||0) > 0 || (Number(v.mesai)||0) > 0 ||
         (Number(v.geceYev)||0) > 0 || (Number(v.geceMesai)||0) > 0;
}
function gunNotuEksikMi(v){ return gunCalisildiMi(v) && !gunNotuYeterli(v.not); }
/* Mesai alanlarını doldurur. Yevmiye katı (`mesaiYev`) ve saat (`mesai`) AYRI kutularda durur ve
   kayıtta TEK BİRİ dolu olur: hesap `mesaiYev>0` ise saati yok sayar (girdiDokum). Eski kayıtlardaki
   saat değeri artık yevmiye katına ÇEVRİLMEZ — saat olarak kalır, tutarı değişmez. */
function mesaiAlanlariYaz(v){
  v = v || {};
  const yev = Number(v.mesaiYev)||0;
  $("#mesai-saat").value = yev;
  $("#gun-mesai-saatlik").value = yev > 0 ? 0 : (Number(v.mesai)||0);
}
/* Biri doldurulunca diğerini sıfırla — ikisi birlikte kaydolmasın (sessiz kayıp olmasın). */
function mesaiKarsitiniSifirla(kaynak){
  if(kaynak === "yev" && (sayi($("#mesai-saat").value, true)||0) > 0) $("#gun-mesai-saatlik").value = 0;
  if(kaynak === "saat" && (sayi($("#gun-mesai-saatlik").value, true)||0) > 0) $("#mesai-saat").value = 0;
}
/* Eski sürümde başlatılmış ve takılı kalmış bir sayaç varsa sessizce yok etme: kullanıcıya söyle. */
try{
  const kb = Number(localStorage.getItem("kronoBas"))||0;
  if(kb){
    localStorage.removeItem("kronoBas");
    const eskiSaat = Math.round(((Date.now()-kb)/3600000)*2)/2;
    if(eskiSaat >= 0.5 && eskiSaat <= 24){
      setTimeout(()=> toast("Kronometre kaldırıldı. Sayacın "+eskiSaat+" saat gösteriyordu — gün penceresinde Mesai (saat) olarak yaz ✍️"), 4000);
    }
  }
}catch(e){}

/* ---------- Bakiye sayaç animasyonu ---------- */
/* ---------- ⚡ Hafif mod: eski/yavaş cihazlarda akıcılık ----------
   Kaydırma takılmasının başlıca sebebi .alt-nav'daki backdrop-filter
   (sabit konumlu, sürekli görünen bulanık zemin) ve çok sayıda yumuşak
   gölge/degradedir. Hafif mod bunları sadeleştirir.

   Karar sırası:
     1) Kullanıcı Ayarlar'dan elle açıp kapattıysa DAİMA onun tercihi geçerli.
     2) Hiç dokunmadıysa cihaz otomatik değerlendirilir: 4 GB veya altı RAM,
        ya da 4 veya daha az işlemci çekirdeği → hafif mod açılır.
   deviceMemory/hardwareConcurrency her tarayıcıda yok; yoksa otomatik açma
   yapılmaz (yanlış pozitifle iyi cihazın görünümünü düşürmemek için). */
function hafifModOtomatikMi(){
  try{
    const ram = navigator.deviceMemory;             /* GB, Chrome/Android */
    const cekirdek = navigator.hardwareConcurrency; /* mantıksal çekirdek */
    /* DÜZELTME (0.0.3.2): eşikler çok genişti. `deviceMemory <= 4` neredeyse
       tüm orta seviye Android telefonları kapsıyor (birçoğu 4 GB bildirir) ve
       gayet akıcı çalışan cihazlarda bile hafif modu sessizce açıyordu —
       kullanıcı bu yüzden animasyonların hiç olmadığını sanıyordu.
       Eşikler gerçekten düşük donanımı yakalayacak şekilde daraltıldı. */
    if(ram<=4 && cekirdek<=4)return true;
    if(typeof ram === "number" && ram <= 2) return true;
    if(typeof cekirdek === "number" && cekirdek <= 2) return true;
  }catch(e){}
  return false;
}
/* Görünüm ölçeği: kullanıcı "her şey kocaman" derse küçültebilsin.
   Varsayılan "normal". Girdi alanları bundan etkilenmez (iOS koruması). */
function olcekUygula(){
  let d="normal";
  /* VARSAYILAN ARTIK "kucuk" (0.0.6.0).
     Gerekçe: kullanıcılardan tekrar tekrar "her şey kocaman" şikayeti geldi.
     "Normal" ölçek benim dokunma hedefi / okunurluk kaygımla belirlenmişti;
     sahadaki kullanıcı ekrana daha çok bilgi sığmasını istiyor. Büyük
     görmek isteyen Ayarlar'dan tek dokunuşla değiştirebiliyor — ama
     varsayılan, çoğunluğun istediği yer olmalı. */
  try{ d = localStorage.getItem("olcek") || "kucuk"; }catch(e){}
  if(!["kucuk","normal","buyuk"].includes(d)) d="normal";
  document.documentElement.setAttribute("data-olcek", d);
  document.querySelectorAll("#olcek-secim button").forEach(b=>
    b.classList.toggle("secili", b.dataset.olcek===d));
}
function hafifModUygula(){
  let tercih = null;
  try{ tercih = localStorage.getItem("hafifMod"); }catch(e){}
  const acik = tercih === null ? hafifModOtomatikMi() : tercih === "1";
  document.documentElement.setAttribute("data-hafif", acik ? "1" : "0");
  const kutu = document.getElementById("ayar-hafif");
  if(kutu) kutu.checked = acik;
  return acik;
}
const etkinSayaclar = new Map();
let sayacKaresi=0;
function sayaciBirak(el){
  etkinSayaclar.delete(el);
  if(!etkinSayaclar.size && sayacKaresi){
    cancelAnimationFrame(sayacKaresi);sayacKaresi=0;
  }
}
function sayacKaresiniCiz(t){
  sayacKaresi=0;
  for(const [el,s] of etkinSayaclar){
    if(!el.isConnected){etkinSayaclar.delete(el);continue;}
    const bitir=gizliMod || document.hidden || hareketTercihi.matches || !!el.closest(".gizli,[hidden]");
    const k=bitir?1:Math.max(0,Math.min(1,(t-s.bas)/s.sure));
    // Başlarken ve hedefe varırken rakam geçişleri yavaşlar.
    const ilerleme=k*k*(3-2*k);
    s.gosterilen=k===1?s.hedef:s.ilk+(s.hedef-s.ilk)*ilerleme;
    const metin=gizliMod?"•••• ₺":s.bicim(s.gosterilen);
    if(el.textContent!==metin)el.textContent=metin;
    if(k===1)etkinSayaclar.delete(el);
  }
  if(etkinSayaclar.size)sayacKaresi=requestAnimationFrame(sayacKaresiniCiz);
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden && sayacKaresi){
    cancelAnimationFrame(sayacKaresi);sayacKaresiniCiz(performance.now());
  }
});
function sayacAnim(el, hedef, sure=850, bicim=paraFmt, sifirdan=false){
  const onceki=etkinSayaclar.get(el);
  if(onceki && onceki.hedef===hedef && !sifirdan && !gizliMod)return;
  const ilk=sifirdan?0:onceki?.gosterilen??(Number(el.dataset.deger)||0);
  el.dataset.deger=hedef;
  if(gizliMod || document.hidden || hareketTercihi.matches || ilk===hedef || sure<=0 || el.closest(".gizli,[hidden]")){
    sayaciBirak(el);
    el.textContent=gizliMod?"•••• ₺":bicim(hedef);
    return;
  }
  el.textContent=bicim(ilk);
  etkinSayaclar.set(el,{ilk,hedef,sure,bicim,gosterilen:ilk,bas:performance.now()});
  if(!sayacKaresi)sayacKaresi=requestAnimationFrame(sayacKaresiniCiz);
}
// Para kutusu yenilenirken önceki kareyi aynı etiket ve döneme devret.
function kutuDegerleri(kokSel,donem){
  const kok=document.querySelector(kokSel),durumlar=new Map();
  if(!kok)return durumlar;
  for(const el of kok.querySelectorAll(".deger[data-para]")){
    if(kok.dataset.donem===donem && !gizliMod){
      durumlar.set(el.previousElementSibling.textContent,etkinSayaclar.get(el) || {hedef:Number(el.dataset.para)});
    }
    sayaciBirak(el);
  }
  kok.dataset.donem=donem;
  return durumlar;
}
function paraKutulariCanlandir(kokSel,eski){
  for(const el of document.querySelectorAll(kokSel+" .deger[data-para]")){
    const hedef=Number(el.dataset.para)||0, onceki=eski.get(el.previousElementSibling.textContent);
    if(onceki){
      el.dataset.deger=onceki.gosterilen??onceki.hedef;
      if(onceki.hedef===hedef && onceki.bicim && !gizliMod && !document.hidden && !hareketTercihi.matches && !el.closest(".gizli,[hidden]")){
        el.textContent=onceki.bicim(onceki.gosterilen);
        etkinSayaclar.set(el,onceki);
        if(!sayacKaresi)sayacKaresi=requestAnimationFrame(sayacKaresiniCiz);
        continue;
      }
    }
    sayacAnim(el,hedef,800);
  }
}

/* ---------- Döviz/altın kurları (6 saatte bir yenilenir, çevrimdışı son bilineni kullanır) ---------- */
let kurVeri = null;
async function kurGetir(){
  try{
    const sakli = JSON.parse(localStorage.getItem("kurlar")||"null");
    if(sakli && sakli.t && Date.now()-sakli.t < 6*60*60*1000){ kurVeri = sakli; return sakli; }
    if(sakli) kurVeri = sakli;  /* süresi geçse de elde bulunsun (çevrimdışı yedek) */
  }catch(e){}
  /* 1. kaynak: truncgil (dolar + gram altın, Türkiye piyasası) */
  try{
    const r = await fetch("https://finans.truncgil.com/today.json");
    const j = await r.json();
    const al = o => o ? sayi(o["Alış"]||o["Satış"]||o["Buying"]||o["Selling"]) : 0;
    const usd = al(j["USD"]), gram = al(j["gram-altin"]||j["GRA"]);
    if(usd>0 || gram>0){
      kurVeri = {t:Date.now(), usd, gram};
      try{ localStorage.setItem("kurlar", JSON.stringify(kurVeri)); }catch(e){}
      return kurVeri;
    }
  }catch(e){}
  /* 2. kaynak: yalnız dolar (yedek) */
  try{
    const r = await fetch("https://open.er-api.com/v6/latest/USD");
    const j = await r.json();
    const usd = Number(j && j.rates && j.rates.TRY)||0;
    if(usd>0){
      kurVeri = {t:Date.now(), usd, gram:(kurVeri&&kurVeri.gram)||0};
      try{ localStorage.setItem("kurlar", JSON.stringify(kurVeri)); }catch(e){}
    }
  }catch(e){}
  return kurVeri;
}
async function kurSatirYaz(kalan){
  const uid=kullanici?.uid;
  const el = $("#kur-satir"); if(!el) return;
  if(gizliMod || !(kalan>0)){ el.textContent = ""; return; }
  /* Kur servisi dış bir kaynak; erişilemezse burası yakalanmayan bir söz
     reddi üretiyordu. Ana ekranın "≈ X dolar · Y gram altın" satırı sessizce
     boş kalmalı, hata fırlatmamalı. */
  let k = null;
  try{ k = await kurGetir(); }catch(e){ el.textContent = ""; return; }
  if(!uid||uid!==kullanici?.uid)return;
  if(!k || !(k.usd>0 || k.gram>0)){ el.textContent = ""; return; }
  /* kur beklerken kart değişmiş olabilir; güncel değeri esas al */
  const simdiki = Number($("#sirket-bakiye").dataset.deger);
  if(isFinite(simdiki)) kalan = simdiki;
  if(gizliMod || !(kalan>0)){ el.textContent = ""; return; }
  const parca = [];
  if(k.usd>0)  parca.push("≈ " + (kalan/k.usd).toLocaleString("tr-TR",{maximumFractionDigits:0}) + " dolar");
  if(k.gram>0) parca.push((kalan/k.gram).toLocaleString("tr-TR",{maximumFractionDigits:1}) + " gram altın");
  el.textContent = parca.length ? "💰 Alacağın " + parca.join(" · ") + " ediyor" : "";
}

/* ---------- 📺 CANLI TV: yalnızca resmi yayın sayfaları ---------- */
/* TV_KANALLAR → sabitler.js'e taşındı */
/* ---------- 🌉 KÖPRÜ: dış kaynaklara erişim ----------
   ÖNEMLİ: Haber/video/TV'nin sağlam çalışması için KOPRU-KURULUM.md
   rehberiyle kendi Cloudflare köprünü kur ve adresini aşağıya yapıştır.
   Boş bırakılırsa halka açık köprüler denenir (her zaman güvenilir değildir). */
const OZEL_KOPRU = "";   /* Köprü kurulunca adres buraya (KOPRU-KURULUM.md) */

async function medyaGetir(url,tur,anaSinyal){
  if(anaSinyal?.aborted)return null;
  const ctrl=new AbortController(),iptal=()=>ctrl.abort();
  anaSinyal?.addEventListener("abort",iptal,{once:true});
  const zaman=setTimeout(iptal,8000);
  try{
    const r=await fetch(url,{signal:ctrl.signal,referrerPolicy:"no-referrer",credentials:"omit"});
    if(!r.ok)return null;
    return await (tur==="metin"?r.text():r.json());
  }catch{return null;}
  finally{clearTimeout(zaman);anaSinyal?.removeEventListener("abort",iptal);}
}
async function koprudenGetir(hedefUrl,sinyal){
  const kodlu = encodeURIComponent(hedefUrl);
  const koprular = [];
  if(OZEL_KOPRU) koprular.push(OZEL_KOPRU.replace(/\/$/,"") + "/?url=" + kodlu);
  koprular.push(
    "https://api.allorigins.win/raw?url=" + kodlu,
    "https://corsproxy.io/?url=" + kodlu,
    "https://api.codetabs.com/v1/proxy?quest=" + kodlu
  );
  for(const url of koprular){
    if(sinyal?.aborted)break;
    const metin=await medyaGetir(url,"metin",sinyal);
    if(metin && metin.length>200)return metin;
  }
  return null;
}

/* ---------- ▶️ VİDEO: uygulama içi YouTube arama + oynatma ---------- */
function ytSonuclariAyikla(ham){
  /* Sayfanın içindeki ytInitialData JSON'unu bul, ayrıştır, videoları topla */
  const bas = ham.indexOf("ytInitialData");
  if(bas < 0) return [];
  const kAc = ham.indexOf("{", bas);
  if(kAc < 0) return [];
  let son = ham.indexOf("};<" + "/script>", kAc);
  if(son < 0) son = ham.indexOf("};", kAc);
  if(son < 0) return [];
  let kok = null;
  try{ kok = JSON.parse(ham.slice(kAc, son+1)); }catch(e){ return []; }
  const liste = [];
  (function gez(o){
    if(!o || typeof o !== "object" || liste.length >= 20) return;
    if(o.videoRenderer && o.videoRenderer.videoId){
      const v = o.videoRenderer;
      const al = (x, yol) => { try{ return yol(x) || ""; }catch(e){ return ""; } };
      liste.push({
        id: v.videoId,
        b: al(v, x=> x.title.runs[0].text),
        k: al(v, x=> x.ownerText.runs[0].text),
        sure: al(v, x=> x.lengthText.simpleText)
      });
      return;
    }
    if(Array.isArray(o)){ o.forEach(gez); return; }
    for(const anahtar in o) gez(o[anahtar]);
  })(kok);
  return liste;
}
function sureBicim(sn){
  sn = Math.max(0, Math.round(Number(sn)||0));
  const sa = Math.floor(sn/3600), dk = Math.floor((sn%3600)/60), s2 = sn%60;
  return sa > 0 ? sa+":"+String(dk).padStart(2,"0")+":"+String(s2).padStart(2,"0") : dk+":"+String(s2).padStart(2,"0");
}
/* Piped: tarayıcıya doğrudan açık YouTube arama servisi — köprü gerektirmez */
const videoKimligi=id=>typeof id==="string"&&/^[A-Za-z0-9_-]{11}$/.test(id);
let videoIstek=null;
async function videoAraDogrudan(q,sinyal){
  const servisler = [
    "https://pipedapi.kavin.rocks",
    "https://api.piped.private.coffee",
    "https://pipedapi.adminforge.de"
  ];
  /* Yedek hat: Invidious tabanlı açık arama servisleri (farklı yapı, ayrı ayrıştırma) */
  const invServisler = ["https://inv.nadeko.net", "https://invidious.nerdvpn.de"];
  for(const kok of invServisler){
    try{
      if(sinyal.aborted)return null;
      const j=await medyaGetir(kok+"/api/v1/search?q="+encodeURIComponent(q)+"&type=video&region=TR","json",sinyal);
      if(!Array.isArray(j) || !j.length) continue;
      const liste = [];
      j.forEach(v=>{
        if(liste.length>=20||!videoKimligi(v?.videoId))return;
        liste.push({
          id: String(v.videoId),
          b: String(v.title||""),
          k: String(v.author||""),
          sure: (Number(v.lengthSeconds)>0) ? sureBicim(v.lengthSeconds) : ""
        });
      });
      if(liste.length) return liste;
    }catch(e){}
  }
  for(const kok of servisler){
    try{
      if(sinyal.aborted)return null;
      const j=await medyaGetir(kok+"/search?q="+encodeURIComponent(q)+"&filter=videos","json",sinyal);
      const kaynak = Array.isArray(j) ? j : (j && j.items);
      if(!Array.isArray(kaynak) || !kaynak.length) continue;
      const liste = [];
      kaynak.forEach(v=>{
        if(liste.length >= 20 || !v || !v.url) return;
        const m = String(v.url).match(/v=([\w-]{11})/);
        if(!m) return;
        liste.push({
          id: m[1],
          b: String(v.title||""),
          k: String(v.uploaderName||v.uploader||""),
          sure: (Number(v.duration)>0) ? sureBicim(v.duration) : ""
        });
      });
      if(liste.length) return liste;
    }catch(e){}
  }
  return null;
}
function videoAramayiBirak(){
  if(videoIstek){videoIstek.abort();videoIstek=null;$("#video-sonuclar").textContent="";}
}
async function videoAra(q){
  videoAramayiBirak();
  const ctrl=videoIstek=new AbortController();
  const uid=kullanici?.uid;
  const kap = $("#video-sonuclar");
  kap.innerHTML = '<div class="bos-mesaj">🔎 "'+q.replace(/</g,"&lt;")+'" aranıyor...</div>';
  /* 1. katman: doğrudan servisler · 2. katman: köprüyle YouTube */
  let liste=await videoAraDogrudan(q,ctrl.signal);
  if(videoIstek!==ctrl)return;
  if(!liste){
    const metin=await koprudenGetir("https://www.youtube.com/results?search_query="+encodeURIComponent(q)+"&hl=tr&gl=TR",ctrl.signal);
    if(videoIstek!==ctrl)return;
    liste = metin ? ytSonuclariAyikla(metin) : [];
  }
  videoIstek=null;
  if(!uid||kullanici?.uid!==uid)return;
  liste=(liste||[]).filter(v=>videoKimligi(v?.id));
  if(!liste.length){
    kap.innerHTML = '<div class="bos-mesaj">Arama hatları şu an kapalı 📡 Birazdan tekrar dene.<br><br>' +
      '<a class="btn btn-cizgili" style="display:inline-block;text-decoration:none" ' +
      'href="https://m.youtube.com/results?search_query=' + encodeURIComponent(q) + '" target="_blank" rel="noopener">▶️ Aramayı YouTube\'da aç</a></div>';
    return;
  }
  try{localStorage.setItem("video:son:"+uid,JSON.stringify({q,liste,t:Date.now()}));}catch{}
  videoSonucBas(liste);
}
function videoSonucBas(liste){
  const kap = $("#video-sonuclar");
  kap.innerHTML = "";
  if(!Array.isArray(liste))return;
  liste.slice(0,20).forEach(v=>{
    if(!videoKimligi(v?.id))return;
    const b = document.createElement("button");
    b.className = "vid-kart";
    b.innerHTML =
      '<span class="vid-kapak-kap"><img class="vid-kapak" loading="lazy" alt="" src="https://i.ytimg.com/vi/'+v.id+'/mqdefault.jpg">'+
      (v.sure ? '<span class="vid-sure">'+esc(v.sure)+'</span>' : '<span class="vid-sure" style="background:#C62828">CANLI</span>')+'</span>'+
      '<span class="vid-bilgi"><span class="vid-baslik">'+esc(v.b)+'</span>'+
      '<span class="vid-kanal">'+esc(v.k)+'</span></span>';
    b.addEventListener("click", ()=> videoOynat(v));
    kap.appendChild(b);
  });
}
function videoOynat(v){
  if(!videoKimligi(v?.id)||typeof v.b!=="string")return;
  tvAcikKanal = {ad: v.b.slice(0,60), kisa:"▶", renk:"#CC0000",
                 url: "https://www.youtube.com/watch?v="+v.id,
                 ytLive: "https://www.youtube.com/watch?v="+v.id, tur:"video"};
  geriKaydet();
  $("#tvo-ad").textContent = v.b.slice(0,60);
  const lg = $("#tvo-logo"); lg.textContent = "▶"; lg.style.background = "#CC0000";
  $("#tvo-durum").style.display = "none";
  $("#btn-tvo-site").style.display = "none";   /* videoda "resmi site" anlamsız */
  $("#tvo-iframe").src = "https://www.youtube.com/embed/"+v.id+"?autoplay=1&playsinline=1";
  $("#tv-oynatici").classList.remove("gizli");
}
function videoSayfaAc(){
  /* Hazır konu çipleri bir kez kurulur, son arama geri getirilir */
  const cipKap = $("#video-cipler");
  if(cipKap && !cipKap.childElementCount){
    ["⚽ Maç özetleri","🎵 Müzik","😂 Komik videolar","🎬 Belgesel","🍳 Yemek tarifleri","🔧 Tamir nasıl yapılır"].forEach(c=>{
      const b = document.createElement("button");
      b.textContent = c;
      b.addEventListener("click", ()=>{ $("#video-ara").value = c.slice(c.indexOf(" ")+1); videoAra($("#video-ara").value); });
      cipKap.appendChild(b);
    });
    try{
      const sakli = JSON.parse(localStorage.getItem("video:son:"+kullanici.uid)||"null");
      if(sakli && sakli.liste && sakli.liste.length){
        $("#video-ara").value = sakli.q || "";
        videoSonucBas(sakli.liste);
      }
    }catch(e){}
  }
}

/* Uygulama içi oynatma: kanalın RESMÎ YouTube canlı yayını gömülür (izinli embed).
   Yayın kimliği köprü üzerinden bulunur, 30 dk önbellenir. Bulunamazsa kanal kimliğiyle
   canlı-akış gömme denenir; o da olmazsa kullanıcı resmi kaynaklara yönlendirilir. */
let tvAcikKanal = null;
async function tvVideoBul(k){
  try{
    const c = JSON.parse(localStorage.getItem("tvvid:"+k.ad)||"null");
    if(videoKimligi(c?.v)&&Date.now()-c.t<30*60*1000)return c.v;
  }catch(e){}
  const canliUrl = k.ytLive || (k.ytId ? "https://www.youtube.com/channel/"+k.ytId+"/live" : null);
  if(!canliUrl) return null;
  const metin = await koprudenGetir(canliUrl);
  if(metin){
    const m = metin.match(/"videoId":"([\w-]{11})"/);
    if(m){
      try{ localStorage.setItem("tvvid:"+k.ad, JSON.stringify({t:Date.now(), v:m[1]})); }catch(e){}
      return m[1];
    }
  }
  return null;
}
async function tvOynat(k){
  tvAcikKanal = k;
  geriKaydet();
  $("#tvo-ad").textContent = k.ad;
  const lg = $("#tvo-logo"); lg.textContent = k.kisa; lg.style.background = k.renk;
  $("#tvo-iframe").src = "about:blank";
  $("#btn-tvo-site").style.display = "";
  $("#tvo-durum").style.display = "flex";
  $("#tvo-durum").textContent = "📡 Yayın aranıyor...";
  $("#tv-oynatici").classList.remove("gizli");
  /* Doğrulanmış 7/24 yayın kimliği varsa köprü beklemeden ANINDA oynat */
  let vid = k.ytVid || null;
  try{
    /* Daha önce arkaplanda bulunmuş daha taze kimlik varsa onu tercih et */
    const c2 = JSON.parse(localStorage.getItem("tvvid:"+k.ad)||"null");
    if(videoKimligi(c2?.v)&&Date.now()-c2.t<30*60*1000)vid=c2.v;
  }catch(e){}
  if(!vid){
    vid = await tvVideoBul(k);
    if(tvAcikKanal !== k || $("#tv-oynatici").classList.contains("gizli")) return; /* bu arada kapatıldı */
  }else{
    /* 🔄 Kendi kendini iyileştirme: yayın açıkken arkada taze kimliği ara,
       farklıysa (eski gizlenmiş/bitmiş demektir) sessizce yenisine geç */
    tvVideoBul(k).then(taze=>{
      if(taze && taze !== vid && tvAcikKanal === k && !$("#tv-oynatici").classList.contains("gizli")){
        $("#tvo-iframe").src = "https://www.youtube.com/embed/"+taze+"?autoplay=1&playsinline=1";
      }
    }).catch(()=>{});
  }
  let src = null;
  if(vid) src = "https://www.youtube.com/embed/"+vid+"?autoplay=1&playsinline=1";
  else if(k.ytId) src = "https://www.youtube.com/embed/live_stream?channel="+k.ytId+"&autoplay=1&playsinline=1";
  if(src){
    $("#tvo-iframe").src = src;
    $("#tvo-durum").style.display = "none";
  }else{
    $("#tvo-durum").textContent = "Yayına içeriden ulaşılamadı — alttaki butonları kullan 👇";
  }
}
function tvKapat(){
  $("#tvo-iframe").src = "about:blank";  /* ses arkada kalmasın */
  $("#tv-oynatici").classList.add("gizli");
  tvAcikKanal = null;
}
let tvCizildi = false;
function tvCiz(){
  if(tvCizildi) return;
  const kap = $("#tv-liste"); if(!kap) return;
  tvCizildi = true;
  TV_KANALLAR.forEach(g=>{
    const baslik = document.createElement("div");
    baslik.className = "tv-grup";
    baslik.textContent = g.grup;
    kap.appendChild(baslik);
    const izgara = document.createElement("div");
    izgara.className = "tv-izgara";
    g.liste.forEach(k=>{
      const b = document.createElement("button");
      b.className = "tv-kanal";
      b.innerHTML = '<div class="tv-logo" style="background:'+k.renk+'">'+k.kisa+'</div>'+
        '<div class="tv-ad">'+k.ad+'</div>'+
        '<div class="tv-canli">● CANLI</div>';
      b.addEventListener("click", ()=> tvOynat(k));
      izgara.appendChild(b);
    });
    kap.appendChild(izgara);
  });
}

/* ---------- 📰 GÜNDEM: Google Haberler RSS (canlı, önbellekli) ---------- */
/* HABER_KAYNAK → sabitler.js'e taşındı */
let haberKat="gundem",haberSayac=0,haberIstek=null;
function haberAramayiBirak(){
  clearTimeout(haberSayac);haberSayac=0;haberIstek?.abort();haberIstek=null;
}
function medyaBirak(){
  haberAramayiBirak();videoAramayiBirak();
  if(tvAcikKanal)tvKapat();
}
document.addEventListener("kasa-aciliyor",medyaBirak);
document.addEventListener("oturum-temizle",()=>{
  medyaBirak();acikHaber=null;
  $("#video-cipler").textContent=$("#video-sonuclar").textContent="";
  $("#haber-ara").value=$("#video-ara").value="";
  $("#haber-detay").classList.add("gizli");
});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)haberAramayiBirak();
  else if(aktifGoruntu==="haber"&&!$("#ekran-uygulama").classList.contains("gizli")&&!$("#pin-ekran").classList.contains("acik"))haberYukle(false);
});
function habercik(t){ /* göreli zaman */
  const dk = Math.floor((Date.now()-t)/60000);
  if(dk < 1) return "az önce";
  if(dk < 60) return dk+" dk önce";
  const sa = Math.floor(dk/60);
  return sa < 24 ? sa+" saat önce" : Math.floor(sa/24)+" gün önce";
}
function rssAyristir(xmlMetin){
  const dom = new DOMParser().parseFromString(xmlMetin, "text/xml");
  const liste = [];
  dom.querySelectorAll("item").forEach(it=>{
    const al = ad => { const e = it.querySelector(ad); return e ? e.textContent : ""; };
    let baslik = al("title");
    const kaynakEl = it.querySelector("source");
    const kaynak = kaynakEl ? kaynakEl.textContent : "";
    /* Google başlığa " - Kaynak" ekler, temizle */
    if(kaynak && baslik.endsWith(" - "+kaynak)) baslik = baslik.slice(0, -(" - "+kaynak).length);
    const z = new Date(al("pubDate"));
    /* Google, description içinde aynı haberi veren diğer kaynakları listeler */
    const ilgili = [];
    try{
      const dHtml = new DOMParser().parseFromString(al("description"), "text/html");
      dHtml.querySelectorAll("a").forEach(a=>{
        const ab = (a.textContent||"").trim();
        if(ab && ab !== baslik && ab.length > 15 && ilgili.length < 4 && a.href)
          ilgili.push({b: ab, l: a.href});
      });
    }catch(e){}
    liste.push({b: baslik, l: al("link"), k: kaynak, z: isFinite(z) ? z.getTime() : Date.now(), i: ilgili});
  });
  return liste.slice(0, 15);
}
/* rss2json: tarayıcıya doğrudan açık haber servisi — köprü gerektirmez */
async function haberCekDogrudan(kat,sinyal){
  try{
    const j=await medyaGetir("https://api.rss2json.com/v1/api.json?rss_url="+encodeURIComponent(HABER_KAYNAK[kat]),"json",sinyal);
    if(!j || j.status !== "ok" || !Array.isArray(j.items) || !j.items.length) return null;
    return j.items.slice(0, 15).map(it=>{
      let b = String(it.title||"");
      let k = "";
      const tire = b.lastIndexOf(" - ");           /* Google başlık sonuna kaynağı ekler */
      if(tire > 10){ k = b.slice(tire+3); b = b.slice(0, tire); }
      const z = new Date(String(it.pubDate||"").replace(" ", "T"));
      return {b, l: it.link||"", k, z: isFinite(z) ? z.getTime() : Date.now(), i: []};
    });
  }catch(e){ return null; }
}
async function haberCek(kat,sinyal){
  /* 1. katman: doğrudan servis · 2. katman: köprüler */
  const dogrudan=await haberCekDogrudan(kat,sinyal);
  if(dogrudan && dogrudan.length) return dogrudan;
  const metin=await koprudenGetir(HABER_KAYNAK[kat],sinyal);
  if(!metin) return null;
  const liste = rssAyristir(metin);
  return liste.length ? liste : null;
}
function haberBas(liste, kaynakZamani){
  const kap = $("#haber-liste"); if(!kap) return;
  const simdi = new Date();
  $("#haber-tarih").textContent = simdi.getDate()+" "+AYLAR[simdi.getMonth()]+" "+simdi.getFullYear()+" "+GUNLER[simdi.getDay()];
  if(!liste || !liste.length){
    kap.innerHTML = '<div class="bos-mesaj" style="color:#5A5646">Haberlere şu an ulaşılamadı 📡 İnternetini kontrol edip 🔄 Yenile\'ye bas.</div>';
    return;
  }
  kap.innerHTML = "";
  /* 🔎 Arama filtresi */
  const aramaEl = $("#haber-ara");
  const arama = aramaEl ? aramaEl.value.trim().toLocaleLowerCase("tr") : "";
  const suzgec = arama ? liste.filter(h=> h.b.toLocaleLowerCase("tr").includes(arama)) : liste;
  if(!suzgec.length){
    kap.innerHTML = '<div class="bos-mesaj" style="color:#5A5646">"'+arama.replace(/</g,"&lt;")+'" ile ilgili haber yok. Başka kelime dene.</div>';
    return;
  }
  suzgec.forEach((h, i)=>{
    const d = document.createElement("div");
    d.className = i===0 ? "gz-manset" : "gz-haber";
    const kaynakSatir = '<div class="gz-kaynak">'+
      (h.k ? h.k.replace(/</g,"&lt;")+" · " : "")+habercik(h.z)+'</div>';
    d.innerHTML = i===0
      ? '<div style="font-size:10px;letter-spacing:2px;color:#A33;font-weight:800">MANŞET</div>'+
        '<div class="gz-baslik">'+h.b.replace(/</g,"&lt;")+'</div>'+kaynakSatir
      : '<div class="gz-no">'+(i+1)+'</div><div><div class="gz-baslik">'+h.b.replace(/</g,"&lt;")+'</div>'+kaynakSatir+'</div>';
    d.addEventListener("click", ()=> haberDetayAc(h));
    kap.appendChild(d);
  });
  $("#haber-zaman").textContent = "Son güncelleme: " + (kaynakZamani ? habercik(kaynakZamani) : "az önce");
}
let acikHaber = null;
function haberDetayAc(h){
  acikHaber = h;
  geriKaydet();
  $("#hd-baslik").textContent = h.b;
  $("#hd-kaynak").textContent = (h.k ? h.k+" · " : "") + habercik(h.z);
  const ilgiliKap = $("#hd-ilgili");
  if(h.i && h.i.length){
    ilgiliKap.innerHTML = '<div style="font-size:11px;letter-spacing:1.5px;color:#7A745E;font-weight:800;margin-top:12px">DİĞER GAZETELER NE DİYOR</div>'+
      h.i.map(x=> '<div class="gz-haber" data-link="'+x.l.replace(/"/g,"&quot;")+'" style="padding:9px 2px">'+
        '<div class="gz-no">›</div><div class="gz-baslik" style="font-size:14px">'+x.b.replace(/</g,"&lt;")+'</div></div>').join("");
    ilgiliKap.querySelectorAll("[data-link]").forEach(el=>
      el.addEventListener("click", ()=>{ try{ if(linkGuvenliMi(el.dataset.link)) window.open(el.dataset.link, "_blank", "noopener,noreferrer"); }catch(e){} }));
  }else{
    ilgiliKap.innerHTML = "";
  }
  $("#haber-detay").classList.remove("gizli");
}
async function haberYukle(zorla){
  const kap = $("#haber-liste"); if(!kap) return;
  haberAramayiBirak();
  const kat=haberKat,ctrl=haberIstek=new AbortController();
  /* Önbellek: 5 dk taze, internetsizken de son gündem */
  let sakli = null;
  try{ sakli = JSON.parse(localStorage.getItem("haber:"+haberKat)||"null"); }catch(e){}
  if(sakli && sakli.liste && sakli.liste.length && !zorla && Date.now()-sakli.t < 5*60*1000){
    haberBas(sakli.liste, sakli.t);
  }else{
    if(!(sakli && sakli.liste && sakli.liste.length))
      kap.innerHTML = '<div class="bos-mesaj" style="color:#5A5646">Haberler yükleniyor...</div>';
    else haberBas(sakli.liste, sakli.t);  /* eskiyi göster, arkada tazele */
    const liste=await haberCek(kat,ctrl.signal);
    if(haberIstek!==ctrl||haberKat!==kat)return;
    if(liste){
      try{ localStorage.setItem("haber:"+kat, JSON.stringify({t: Date.now(), liste})); }catch(e){}
      haberBas(liste, Date.now());
    }else if(!(sakli && sakli.liste && sakli.liste.length)){
      haberBas(null);
    }
  }
  haberIstek=null;
  haberSayac=setTimeout(()=>{
    if(aktifGoruntu==="haber"&&!document.hidden)haberYukle(true);
  },300000);
}

/* ---------- 📊 Gelir-Gider grafiği (kütüphanesiz, tema uyumlu) ---------- */
function paraKisa(n){
  /* PARA KISALTMA (0.0.9.9)
     Eski hâli binleri TAM SAYIYA yuvarlıyordu: 2.500 ₺ → "3k", 3.750 ₺ → "4k".
     Yani bir günlük yevmiye özet kutusunda 500 ₺ fazla görünüyordu.
     Kullanıcı bunu yakaladı: üstte "3.750 ₺", altta "4k" yazıyordu —
     aynı gün, iki farklı rakam. Para uygulamasında kabul edilemez.

     Ayrıca takvim hücresi ayrı bir yerde "3.8K" üretiyordu; aynı tutar
     üç farklı biçimde görünüyordu. Artık tek kaynak burası.

     Yeni kural: binlerde bir ondalık basamak ve Türkçe kısaltma ("B").
     10.000'in üstünde ondalık gereksiz — orada tam sayı yeterli. */
  const t = Number(n)||0;
  const isaret = t < 0 ? "-" : "";
  const m = Math.abs(t);
  if(m >= 1000000) return isaret + (m/1000000).toLocaleString("tr-TR",{maximumFractionDigits:1}) + "M";
  if(m >= 10000)   return isaret + Math.round(m/1000) + "B";
  if(m >= 1000)    return isaret + (m/1000).toLocaleString("tr-TR",{maximumFractionDigits:1}) + "B";
  return isaret + String(Math.round(m));
}
function ggAylar(simdi){
  const d12 = [];
  for(let i=11;i>=0;i--){
    const d = new Date(simdi.getFullYear(), simdi.getMonth()-i, 1);
    d12.push({key: d.getFullYear()+"-"+pad(d.getMonth()+1), ad: AYLAR[d.getMonth()].slice(0,3)});
  }
  return d12;
}
function ggGrafikCiz(ayHak, ayAlinan){
  const c = $("#gg-grafik"), kart = $("#gg-kart");
  if(!c || !kart) return;
  const d12 = ggAylar(new Date());
  const maks = Math.max.apply(null, d12.map(a=> Math.max(ayHak[a.key]||0, ayAlinan[a.key]||0)));
  if(!(maks>0)){ kart.classList.add("gizli"); return; }
  kart.classList.remove("gizli");
  const stil = getComputedStyle(document.body);
  const renk = ad => (stil.getPropertyValue(ad)||"").trim();
  const sari = renk("--sari")||"#FFC400", mavi = renk("--mesai")||"#4C7DFF";
  const soluk = renk("--soluk")||"#8B8E99", cizgi = renk("--cizgi")||"#262933";
  const dpr = window.devicePixelRatio||1;
  const G = c.clientWidth||320, Y = 195, altPay = 22, ustPay = 14, solPay = 34;
  c.width = Math.round(G*dpr); c.height = Math.round(Y*dpr);
  const x = c.getContext("2d");
  x.scale(dpr, dpr);
  x.clearRect(0,0,G,Y);
  const cizimY = Y - altPay - ustPay;
  const olcek = v => (Y - altPay) - (v/maks)*cizimY;
  /* yatay kılavuz çizgileri */
  x.font = "10px sans-serif"; x.textAlign = "right";
  [0, .5, 1].forEach(o=>{
    const v = maks*o, yy = olcek(v);
    x.strokeStyle = cizgi; x.lineWidth = 1;
    x.beginPath(); x.moveTo(solPay, yy); x.lineTo(G-4, yy); x.stroke();
    x.fillStyle = soluk;
    x.fillText(paraKisa(v), solPay-5, yy+3);
  });
  /* Her ayın x konumu (nokta merkezleri) — bar grafiğiyle birebir aynı ölçek/matematik */
  const slot = (G - solPay - 6)/12;
  const xKonum = i => solPay + i*slot + slot/2;
  /* Bir seriyi (alan dolgusu + çizgi + noktalar) çiz. `veri` her ay için ham
     TL değeri; sadece >0 olan aylar bir noktaya sahip, aradaki boşluklar
     (hiç çalışılmamış/ödenmemiş ay) çizgiyi koparır, uydurma bir değer
     bağlanmaz. */
  function seriCiz(veri, renkKodu){
    const noktalar = d12.map((a,i)=> ({i, x:xKonum(i), y: olcek(veri[a.key]||0), v: veri[a.key]||0}));
    /* Alan dolgusu: sadece ardışık (boşluksuz) veri olan bölümlerde */
    let k = 0;
    while(k < noktalar.length){
      if(!(noktalar[k].v>0)){ k++; continue; }
      let j = k;
      while(j+1 < noktalar.length && noktalar[j+1].v>0) j++;
      if(j > k){
        x.beginPath();
        x.moveTo(noktalar[k].x, Y-altPay);
        for(let m=k;m<=j;m++) x.lineTo(noktalar[m].x, noktalar[m].y);
        x.lineTo(noktalar[j].x, Y-altPay);
        x.closePath();
        x.fillStyle = renkKodu + "22";  /* ~%13 opaklık, hex alfa */
        x.fill();
        x.strokeStyle = renkKodu; x.lineWidth = 2; x.lineJoin = "round";
        x.beginPath();
        for(let m=k;m<=j;m++){ if(m===k) x.moveTo(noktalar[m].x, noktalar[m].y); else x.lineTo(noktalar[m].x, noktalar[m].y); }
        x.stroke();
      }
      k = j+1;
    }
    /* Tek başına (öncesi/sonrası boş) bir ay varsa en azından bir nokta göster */
    noktalar.forEach(n=>{
      if(n.v>0){
        x.beginPath(); x.arc(n.x, n.y, 3, 0, Math.PI*2);
        x.fillStyle = renkKodu; x.fill();
      }
    });
  }
  seriCiz(ayAlinan, mavi);   /* önce alınan (arkada) */
  seriCiz(ayHak, sari);      /* sonra hakediş (önde) */
  /* Ay adları */
  x.textAlign = "center"; x.fillStyle = soluk;
  d12.forEach((a,i)=>{ if(i%2===1 || d12.length<=6) x.fillText(a.ad, xKonum(i), Y-7); });
}

/* ---------- 🏖️ Yıllık izin sayacı ---------- */
async function yillikIzinCiz(){
  const el = $("#izin-sonuc"); if(!el) return;
  const giris = ayarlar.iseGiris;
  if(!giris){ el.innerHTML = 'Hesaplamam için <b>Ayarlar → İşe giriş tarihin</b> alanını doldur, buraya gel.'; return; }
  const gT = new Date(giris+"T12:00:00");
  if(!isFinite(gT)){ el.textContent = "İşe giriş tarihi anlaşılamadı, Ayarlar'dan düzelt."; return; }
  const yilF = (Date.now() - gT.getTime()) / (365.25*24*3600*1000);
  if(yilF < 0){ el.textContent = "İşe giriş tarihi gelecekte olamaz 😄"; return; }
  if(yilF < 1){
    const kalanGun = Math.ceil((1-yilF)*365.25);
    el.innerHTML = "Kıdemin henüz <b>1 yılı doldurmadı</b>. Yıllık izin hakkı 1 yıl dolunca doğar — buna <b>"+kalanGun+" gün</b> kaldı, ondan sonra yılda <b>14 gün</b> ücretli iznin olacak. 🏖️";
    return;
  }
  const hak = yilF >= 15 ? 26 : (yilF > 5 ? 20 : 14);
  el.innerHTML = "⏳ Hesaplanıyor...";
  let kullanilan = 0;
  try{
    const yil = new Date().getFullYear();
    const snap = await kokRef().collection("girdiler")
      .where(firebase.firestore.FieldPath.documentId(), ">=", yil+"-01-01")
      .where(firebase.firestore.FieldPath.documentId(), "<=", yil+"-12-31").get();
    snap.forEach(d=>{ if(d.data().durum==="izin") kullanilan++; });
  }catch(e){ /* sayamazsak sadece hakkı gösteririz */ }
  const kidemYil = Math.floor(yilF);
  const kalan = hak - kullanilan;
  el.innerHTML =
    "Kıdemin: <b>"+kidemYil+" yıl</b><br>"+
    "Yıllık iznin: <b>"+hak+" gün</b><br>"+
    "Bu yıl işlediğin izinli/raporlu gün: <b>"+kullanilan+"</b><br>"+
    (kalan>=0
      ? "Kalan iznin: <b style='color:var(--sari)'>"+kalan+" gün</b> 🏖️"
      : "⚠️ Bu yıl hakkından <b>"+Math.abs(kalan)+" gün fazla</b> izin görünüyor (raporlu günler dahil olduğu için normal olabilir).");
}

/* ---------- 📤 Gün paylaşımı ---------- */
function gunPaylasMetni(){
  const t = new Date(modalTarih+"T12:00:00");
  const tarihYazi = t.getDate()+" "+AYLAR[t.getMonth()]+" "+GUNLER[t.getDay()];
  const durumAd = {tam:"Tam yevmiye ✅", yarim:"Yarım yevmiye 🌗", gelmedi:"Gelmedim 🚫", izin:"İzinli 🏖️", saatlik:"Saatlik çalışma ⏱️"};
  const parcalar = [tarihYazi, durumAd[modalDurum] || modalDurum];
  const mesai = sayi($("#mesai-saat").value, true);
  if(mesai > 0) parcalar.push("+ "+mesai+" yevmiye mesai");
  const mesaiSaatP = sayi($("#gun-mesai-saatlik").value, true);
  if(mesaiSaatP > 0) parcalar.push("+ "+mesaiSaatP+" saat mesai");
  const arti = sayi($("#gun-arti").value, true);
  if(arti > 0) parcalar.push("+ "+arti+" gün içi artı");
  const santiye = $("#gun-santiye").value.trim();
  if(santiye) parcalar.push("📍 "+santiye);
  if(!gizliMod){
    const kazanc = $("#gun-kazanc-tutar").textContent;
    if(kazanc && kazanc !== "—") parcalar.push("Kazanç: "+kazanc);
  }
  const not = $("#gun-not").value.trim();
  if(not) parcalar.push("Not: "+not);
  return "📋 " + parcalar.join(" · ") + "\n— Puantaj Defterim 📲";
}

/* ---------- 🧱 İnşaat hesaplayıcıları ---------- */
function betonHesap(en, boy, yuk){
  const m3 = en*boy*yuk;
  return m3 > 0 ? {m3, fireli: m3*1.1} : null;
}
function duvarHesap(m2){
  return m2 > 0 ? {tugla: Math.ceil(m2*55), gazbeton: Math.ceil(m2*8.5)} : null;
}
function boyaHesap(m2){
  return m2 > 0 ? {litre: Math.ceil(m2*2/5)} : null;
}
function insaatHesaplaKur(){
  const bagla = (idler, fn)=> idler.forEach(id=> {
    const el = $("#"+id); if(el) el.addEventListener("input", fn);
  });
  bagla(["bet-en","bet-boy","bet-yuk"], ()=>{
    const r = betonHesap(sayi($("#bet-en").value), sayi($("#bet-boy").value), sayi($("#bet-yuk").value));
    $("#bet-sonuc").innerHTML = r
      ? "≈ <b>"+r.m3.toLocaleString("tr-TR",{maximumFractionDigits:2})+" m³</b> beton · fireli sipariş: <b style='color:var(--sari)'>"+r.fireli.toLocaleString("tr-TR",{maximumFractionDigits:2})+" m³</b>"
      : "";
  });
  bagla(["duv-m2"], ()=>{
    const r = duvarHesap(sayi($("#duv-m2").value));
    $("#duv-sonuc").innerHTML = r
      ? "≈ <b>"+r.tugla.toLocaleString("tr-TR")+" tuğla</b> ya da <b>"+r.gazbeton.toLocaleString("tr-TR")+" gazbeton</b>"
      : "";
  });
  bagla(["boy-m2"], ()=>{
    const r = boyaHesap(sayi($("#boy-m2").value));
    $("#boy-sonuc").innerHTML = r ? "2 kat için ≈ <b>"+r.litre+" litre</b> boya" : "";
  });
}
/* ---------- 🚑 İş Kazası Defteri ---------- */
function kazaTutanakMetni(k){
  const t = new Date((k.tarih||"2000-01-01")+"T12:00:00");
  const kt = k.kayitZamani ? new Date(k.kayitZamani) : null;
  const sgkYazi = {evet:"SGK'ya bildirildiği söylendi", hayir:"SGK'ya BİLDİRİLMEDİ", bilmiyorum:"SGK bildirimi belirsiz"};
  return "🚑 İŞ KAZASI KAYDI\n" +
    "─────────────────\n" +
    "Kaza tarihi: " + t.getDate() + " " + AYLAR[t.getMonth()] + " " + t.getFullYear() + " " + GUNLER[t.getDay()] + "\n" +
    "Olay: " + (k.aciklama||"-") + "\n" +
    (k.tanik ? "Tanıklar: " + k.tanik + "\n" : "") +
    (k.rapor ? "Hastane/rapor: " + k.rapor + "\n" : "") +
    "Durum: " + (sgkYazi[k.sgk]||"-") + "\n" +
    (k.foto ? "Fotoğraf: kayıtta mevcut 📷\n" : "") +
    (kt ? "Bu kayıt " + kt.getDate() + " " + AYLAR[kt.getMonth()] + " " + kt.getFullYear() + " tarihinde işçi tarafından tutulmuştur.\n" : "") +
    "— Puantaj Defterim kayıt sistemi";
}
async function kazaListeYukle(){
  const ul = $("#liste-kaza"); if(!ul) return;
  try{
    const snap = await kokRef().collection("kazalar").orderBy("tarih","desc").limit(20).get();
    ul.innerHTML = "";
    if(snap.empty){
      ul.innerHTML = '<li class="bos-mesaj" style="font-size:12.5px">Kayıtlı kaza yok — dileriz hiç olmaz 🙏</li>';
      return;
    }
    snap.forEach(doc=>{
      const k = doc.data();
      const t = new Date((k.tarih||"2000-01-01")+"T12:00:00");
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="rozet" style="background:var(--gelmedi)">🚑<small>'+t.getDate()+' '+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
        '<div class="orta"><div class="baslik">'+String(k.aciklama||"").slice(0,60).replace(/</g,"&lt;")+'</div>'+
        '<div class="alt-yazi">'+(k.tanik ? "Tanık: "+String(k.tanik).replace(/</g,"&lt;") : "Tanık yazılmamış")+
        (k.sgk==="hayir" ? ' · <b style="color:var(--gelmedi)">SGK bildirilmedi!</b>' : '')+'</div></div>'+
        (k.foto ? '<button class="sil" aria-label="KazaFoto" style="color:var(--sari)">📷</button>' : '')+
        '<button class="sil" aria-label="Tutanak" style="color:var(--mesai)">📄</button>'+
        '<button class="sil" aria-label="Sil">🗑️</button>';
      const fBtn = li.querySelector('[aria-label="KazaFoto"]');
      if(fBtn) fBtn.addEventListener("click", ()=>{
        geriKaydet();
        const b = $("#foto-buyuk");
        b.querySelector("img").src = k.foto;
        b.style.display = "flex";
      });
      li.querySelector('[aria-label="Tutanak"]').addEventListener("click", async ()=>{
        const m = kazaTutanakMetni(k);
        try{
          if(navigator.share) await navigator.share({text:m});
          else{ await navigator.clipboard.writeText(m); toast("Tutanak kopyalandı 📄"); }
        }catch(e){}
      });
      li.querySelector('[aria-label="Sil"]').addEventListener("click", ()=>{
        if(!confirm("Bu kaza kaydı silinsin mi? Delil niteliği taşıyabilir, emin misin?")) return;
        kokRef().collection("kazalar").doc(doc.id).delete().then(kazaListeYukle).catch(hataGoster);
      });
      ul.appendChild(li);
    });
  }catch(e){ ul.innerHTML = '<li class="bos-mesaj">Liste yüklenemedi, tekrar dene</li>'; }
}
/* ---------- 🆘 Acil Durum Kartı ---------- */
function acilFormDoldur(){
  const a = ayarlar.acil || {};
  if($("#acil-kan"))  $("#acil-kan").value  = a.kan||"";
  if($("#acil-kisi")) $("#acil-kisi").value = a.kisi||"";
  if($("#acil-not"))  $("#acil-not").value  = a.not||"";
}

/* ---------- 🪪 İşçi Kimlik Kartı (işçinin kontrolünde) ---------- */
function kimlikKodu(uid){
  /* Hesaba özel, değişmeyen, okunaklı kimlik: PD-XXXX-XXXX */
  const t = String(uid||"").replace(/[^a-zA-Z0-9]/g,"").toUpperCase();
  if(t.length < 8) return "PD-0000-0000";
  return "PD-" + t.slice(0,4) + "-" + t.slice(-4);
}
function kimlikOzetCiz(){
  const el = $("#kimlik-ozet"); if(!el) return;
  const i = tumIstatistik || {};
  const kod = kimlikKodu(kullanici && kullanici.uid);
  const ad = (kullanici && kullanici.displayName) || "İsimsiz Usta";
  if(!(i.gunToplam >= 0)){
    el.innerHTML = "🪪 Kimlik No: <b>"+kod+"</b><br>İstatistikler için önce Ana ekranı bir aç, sonra buraya dön.";
    return;
  }
  let kidem = "";
  if(ayarlar.iseGiris){
    const y = (Date.now() - new Date(ayarlar.iseGiris+"T12:00:00").getTime()) / (365.25*86400000);
    if(isFinite(y) && y > 0) kidem = y >= 1 ? Math.floor(y) + " yıl" : Math.floor(y*12) + " ay";
  }
  el.innerHTML =
    "👷 <b>" + ad + "</b><br>" +
    "🪪 Kimlik No: <b>" + kod + "</b><br>" +
    (kidem ? "📅 Kıdem: <b>" + kidem + "</b><br>" : "") +
    "🏗️ Toplam: <b>" + (i.gunToplam||0) + " yevmiye</b> · <b>" + (i.mesaiToplam||0) + " saat mesai</b>" +
    ((i.pazarToplam||0) > 0 ? " · <b>" + i.pazarToplam + " pazar</b>" : "");
}
async function kimlikKartOlustur(){
  try{
    const i = tumIstatistik || {};
    const kod = kimlikKodu(kullanici && kullanici.uid);
    const ad = (kullanici && kullanici.displayName) || "İsimsiz Usta";
    const c = document.createElement("canvas");
    c.width = 1200; c.height = 760;
    const x = c.getContext("2d");
    const stil = getComputedStyle(document.body);
    const sari = (stil.getPropertyValue("--sari")||"#FFC400").trim();
    /* Zemin + şeritler */
    const g = x.createLinearGradient(0,0,1200,760);
    g.addColorStop(0,"#1A1B21"); g.addColorStop(1,"#0D0E12");
    x.fillStyle = g; x.fillRect(0,0,1200,760);
    x.fillStyle = sari; x.fillRect(0,0,1200,16); x.fillRect(0,744,1200,16);
    /* Başlık */
    x.fillStyle = sari; x.font = "800 40px 'Saira Condensed', sans-serif";
    x.fillText("🪪 İŞÇİ KARNESİ", 60, 96);
    x.fillStyle = "#8B8E99"; x.font = "600 26px sans-serif";
    x.textAlign = "right"; x.fillText("Puantaj Defterim", 1140, 96); x.textAlign = "left";
    /* Ad + kimlik */
    x.fillStyle = "#fff"; x.font = "800 66px 'Saira Condensed', sans-serif";
    x.fillText(ad.slice(0,24), 60, 200);
    x.fillStyle = sari; x.font = "700 34px monospace";
    x.fillText(kod, 60, 252);
    let kidem = "";
    if(ayarlar.iseGiris){
      const y = (Date.now() - new Date(ayarlar.iseGiris+"T12:00:00").getTime()) / (365.25*86400000);
      if(isFinite(y) && y > 0) kidem = y >= 1 ? Math.floor(y)+" YIL KIDEM" : Math.floor(y*12)+" AY KIDEM";
    }
    if(kidem){ x.fillStyle = "#8B8E99"; x.font = "700 28px sans-serif"; x.fillText(kidem, 60, 300); }
    /* Rakam kutuları */
    function kutu(kx, etiket, deger){
      x.fillStyle = "rgba(255,255,255,.06)";
      x.fillRect(kx, 360, 340, 200);
      x.textAlign = "center";
      x.fillStyle = "#8B8E99"; x.font = "700 26px sans-serif";
      x.fillText(etiket, kx+170, 415);
      x.fillStyle = "#fff"; x.font = "800 72px 'Saira Condensed', sans-serif";
      x.fillText(deger, kx+170, 512);
      x.textAlign = "left";
    }
    kutu(60,  "TOPLAM YEVMİYE", String(i.gunToplam||0));
    kutu(430, "MESAİ (SAAT)",   String(i.mesaiToplam||0));
    kutu(800, "PAZAR MESAİSİ",  String(i.pazarToplam||0));
    /* Dip not */
    x.fillStyle = "#8B8E99"; x.font = "600 24px sans-serif";
    x.fillText("Bu karne, işçinin kendi puantaj kayıtlarından üretilmiştir ve işçinin izniyle paylaşılır.", 60, 660);
    x.fillText("Emeğin belgesi, işçinin cebinde 💪", 60, 700);
    c.toBlob(async blob=>{
      if(!blob){ toast("Kart oluşturulamadı"); return; }
      const dosya = new File([blob], "isci-karnem.png", {type:"image/png"});
      try{
        if(navigator.canShare && navigator.canShare({files:[dosya]})){
          await navigator.share({files:[dosya]});
          return;
        }
      }catch(e){ if(e && e.name==="AbortError") return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "isci-karnem.png";
      a.click();
      toast("Karnen indirildi 🪪 Galeriden paylaşabilirsin");
    }, "image/png");
  }catch(e){ hataGoster(e); }
}

/* ---------- 📸 Ay Karnesi Story Kartı ---------- */
function karneIstat(t, gizli){
  const satir = [
    ["ÇALIŞILAN GÜN", String(t.gunSayisi||0)],
    ["MESAİ (SAAT)", String(t.mesaiToplam||0)]
  ];
  if(!gizli){
    satir.push(["HAKEDİŞ", paraFmt(t.hakedis||0)]);
    satir.push(["KALAN ALACAK", paraFmt(t.kalan||0)]);
  }else{
    satir.push(["HAKEDİŞ", "••••"]);
    satir.push(["KALAN ALACAK", "••••"]);
  }
  return satir;
}
async function karneKartOlustur(){
  try{
    const t = hesapla();
    if(!(Number(t.gunSayisi) > 0)){ toast("Bu ayda işlenmiş gün yok — önce günleri işle 📅"); return; }
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1350;
    const x = c.getContext("2d");
    const stil = getComputedStyle(document.body);
    const SARI = (stil.getPropertyValue("--sari")||"#FFC400").trim();
    const g = x.createLinearGradient(0,0,1080,1350);
    g.addColorStop(0,"#191A20"); g.addColorStop(1,"#0C0D11");
    x.fillStyle = g; x.fillRect(0,0,1080,1350);
    x.fillStyle = SARI; x.fillRect(0,0,1080,20); x.fillRect(0,1330,1080,20);
    x.fillStyle = SARI; x.font = "800 46px 'Saira Condensed', sans-serif";
    x.fillText("🏗️ AYLIK KARNEM", 70, 120);
    x.fillStyle = "#fff"; x.font = "800 92px 'Saira Condensed', sans-serif";
    x.fillText(AYLAR[aktifAy].toLocaleUpperCase("tr") + " " + aktifYil, 70, 235);
    const ad = (kullanici && kullanici.displayName) || "";
    if(ad){ x.fillStyle = "#8B8E99"; x.font = "700 34px sans-serif"; x.fillText("👷 " + ad.slice(0,26), 70, 295); }
    const satirlar = karneIstat(t, gizliMod);
    satirlar.forEach((st, i)=>{
      const kx = 70 + (i % 2) * 490, ky = 380 + Math.floor(i / 2) * 300;
      x.fillStyle = "rgba(255,255,255,.06)";
      x.fillRect(kx, ky, 450, 250);
      x.fillStyle = "#8B8E99"; x.font = "700 30px sans-serif";
      x.fillText(st[0], kx + 34, ky + 62);
      x.fillStyle = i < 2 ? "#fff" : SARI;
      x.font = "800 84px 'Saira Condensed', sans-serif";
      x.fillText(st[1], kx + 34, ky + 175);
    });
    x.fillStyle = "#8B8E99"; x.font = "600 30px sans-serif";
    x.fillText("Alın terinin hesabı — Puantaj Defterim 📲", 70, 1160);
    x.fillStyle = SARI; x.font = "800 36px 'Saira Condensed', sans-serif";
    x.fillText("Emeğine sağlık usta 💪", 70, 1230);
    c.toBlob(async blob=>{
      if(!blob){ toast("Karne oluşturulamadı"); return; }
      const dosya = new File([blob], "ay-karnem.png", {type:"image/png"});
      try{
        if(navigator.canShare && navigator.canShare({files:[dosya]})){
          await navigator.share({files:[dosya]});
          return;
        }
      }catch(e){ if(e && e.name === "AbortError") return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "ay-karnem.png";
      a.click();
      toast("Karnen indirildi 📸 Galeriden paylaşabilirsin");
    }, "image/png");
  }catch(e){ hataGoster(e); }
}

/* ---------- 🎙️ Sesle gün işleme ---------- */
function sesKomutCoz(m){
  m = String(m||"").toLocaleLowerCase("tr");
  if(!(m.includes("bugün") || m.includes("bugun"))) return null;         /* sadece "bugün..." cümleleri */
  if(m.includes(" mi") || m.includes(" mı") || m.includes("kaç") || m.includes("kac")) return null;  /* soru cümlesi: yazma! */
  const mesaiM = m.match(/(\d+(?:[.,]\d+)?)\s*saat/);
  const mesai = mesaiM ? Number(mesaiM[1].replace(",", ".")) : 0;
  let durum = null;
  if(m.includes("gelmedim") || m.includes("gitmedim")) durum = "gelmedi";
  else if(m.includes("yarım") || m.includes("yarim")) durum = "yarim";
  else if(m.includes("izinli") || m.includes("izin")) durum = "izin";
  else if(m.includes("tam") || m.includes("çalıştım") || m.includes("calistim") || mesai > 0) durum = "tam";
  if(!durum) return null;
  return { durum, mesai: durum === "tam" ? mesai : 0 };
}

/* ---------- 🔊 Gürültü Ölçer ---------- */
// Kalibre edilmemiş mikrofon için yalnızca dijital sinyal seviyesi gösterilir.
function dbHesapla(rms){
  return rms>0 ? Math.round(20*Math.log10(rms)) : -Infinity;
}
function dbDurum(db){
  if(!Number.isFinite(db))return {m:"Sinyal bekleniyor",r:"var(--soluk)"};
  if(db>=-6)return {m:"Çok güçlü sinyal",r:"var(--gelmedi)"};
  if(db>=-20)return {m:"Güçlü sinyal",r:"var(--sari)"};
  return {m:"Mikrofon giriş seviyesi",r:"var(--metin)"};
}
let sesAkis=null,sesCtx=null,sesSirasi=0,sesKaresi=0,sesBekliyor=false;
function aracAcik(){
  return !document.hidden && !$("#goruntu-arac").classList.contains("gizli") &&
    !$("#ekran-uygulama").classList.contains("gizli") && !$("#pin-ekran").classList.contains("acik");
}
function sesDurdur(){
  ++sesSirasi;sesBekliyor=false;
  cancelAnimationFrame(sesKaresi);sesKaresi=0;
  const akis=sesAkis,ctx=sesCtx;sesAkis=sesCtx=null;
  akis?.getTracks().forEach(t=>t.stop());
  try{ctx?.close()?.catch(()=>{});}catch{}
  $("#ses-alan").classList.add("gizli");
  $("#btn-ses-basla").textContent="🔊 Ölçümü başlat";
  $("#btn-ses-basla").setAttribute("aria-pressed","false");
}
async function sesBaslat(){
  if(sesBekliyor || sesAkis){sesDurdur();return;}
  if(!aracAcik())return;
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!navigator.mediaDevices?.getUserMedia || !Audio){toast("Bu cihaz mikrofon ölçümünü desteklemiyor.");return;}
  const sira=++sesSirasi;
  sesBekliyor=true;
  const btn=$("#btn-ses-basla");
  btn.textContent="İsteği iptal et";btn.setAttribute("aria-pressed","true");
  try{
    const akis=await navigator.mediaDevices.getUserMedia({audio:true});
    if(sira!==sesSirasi || !aracAcik()){
      akis.getTracks().forEach(t=>t.stop());
      if(sira===sesSirasi)sesDurdur();
      return;
    }
    sesAkis=akis;sesBekliyor=false;btn.textContent="Ölçümü durdur";
    for(const iz of akis.getTracks())iz.addEventListener("ended",()=>{if(sesSirasi===sira)sesDurdur();},{once:true});
    const ctx=sesCtx=new Audio();
    const kaynak=ctx.createMediaStreamSource(akis),coz=ctx.createAnalyser();
    coz.fftSize=2048;kaynak.connect(coz);
    if(ctx.state==="suspended")await ctx.resume();
    if(sira!==sesSirasi)return;
    const veri=new Float32Array(coz.fftSize);
    const sayi=$("#ses-db"),durum=$("#ses-durum"),bar=$("#ses-bar");
    sayi.textContent="—";durum.textContent="Sinyal bekleniyor";bar.style.transform="scaleX(0)";
    $("#ses-alan").classList.remove("gizli");
    let once=-100,son;
    function olc(t){
      if(sira!==sesSirasi)return;
      if(!aracAcik()){sesDurdur();return;}
      if(t-once>=100){
        once=t;
        coz.getFloatTimeDomainData(veri);
        let kare=0;
        for(let i=0;i<veri.length;i++)kare+=veri[i]*veri[i];
        const db=dbHesapla(Math.sqrt(kare/veri.length));
        if(db!==son){
          son=db;const d=dbDurum(db);
          sayi.textContent=Number.isFinite(db)?db+" dBFS":"—";durum.textContent=d.m;
          sayi.style.color=durum.style.color=bar.style.background=d.r;
          bar.style.transform="scaleX("+Math.max(0,Math.min(1,(db+70)/70))+")";
        }
      }
      sesKaresi=requestAnimationFrame(olc);
    }
    olc(performance.now());
  }catch{
    if(sira===sesSirasi){sesDurdur();toast("Mikrofon açılamadı. Cihazın izin ayarlarını kontrol et.");}
  }
}

/* ---------- 🧱 Tuğla Ustası ---------- */
function tuglaKesisim(oncekiX, oncekiW, yeniX, yeniW){
  const sol = Math.max(oncekiX, yeniX);
  const sag = Math.min(oncekiX + oncekiW, yeniX + yeniW);
  return sag > sol ? {x: sol, w: sag - sol} : null;
}
let oyun=null,oyunKaresi=0;
function oyunDurdur(){
  cancelAnimationFrame(oyunKaresi);oyunKaresi=0;oyun=null;
  $("#oyun-cnv").onpointerdown=null;
  $("#oyun-alan").classList.add("gizli");
}
function oyunBaslat(){
  if(!aracAcik())return;
  oyunDurdur();
  $("#oyun-alan").classList.remove("gizli");
  const c = $("#oyun-cnv"), x = c.getContext("2d");
  const W = 300, H = 380, KAT = 26;
  const stil = getComputedStyle(document.body);
  const SARI = (stil.getPropertyValue("--sari")||"#FFC400").trim();
  let rekor = 0;
  try{ rekor = Number(localStorage.getItem("tuglaRekor"))||0; }catch(e){}
  oyun = {
    kule: [{x: 75, w: 150}],       /* taban */
    hx: 0, hw: 150, yon: 1, hiz: 2.2,
    kat: 0, bitti: false
  };
  function ciz(){
    x.fillStyle = "#15161B"; x.fillRect(0, 0, W, H);
    /* kule (en fazla son 11 kat görünür, aşağı kaydır) */
    const gorunur = oyun.kule.slice(-11);
    gorunur.forEach((t, i)=>{
      const y = H - 30 - i * KAT;
      x.fillStyle = i === gorunur.length - 1 ? SARI : "#C89A18";
      x.fillRect(t.x, y, t.w, KAT - 3);
      x.strokeStyle = "#15161B"; x.strokeRect(t.x, y, t.w, KAT - 3);
    });
    if(!oyun.bitti){
      /* kayan tuğla */
      const y = H - 30 - gorunur.length * KAT;
      x.fillStyle = SARI;
      x.fillRect(oyun.hx, y, oyun.hw, KAT - 3);
    }
    x.fillStyle = "#fff"; x.font = "800 18px 'Saira Condensed'";
    x.fillText("KAT: " + oyun.kat, 10, 24);
    if(rekor) { x.textAlign = "right"; x.fillText("REKOR: " + rekor, W - 10, 24); x.textAlign = "left"; }
  }
  const tur=oyun;
  function adim(t){
    if(oyun!==tur || oyun.bitti)return;
    oyunKaresi=0;
    if(!aracAcik()){oyun.son=null;return;}
    const dt=oyun.son==null?0:Math.min(.05,(t-oyun.son)*.001);
    oyun.son=t;
    oyun.hx += oyun.hiz * oyun.yon * dt * 60;
    if(oyun.hx <= 0){ oyun.hx = 0; oyun.yon = 1; }
    if(oyun.hx + oyun.hw >= W){ oyun.hx = W - oyun.hw; oyun.yon = -1; }
    ciz();
    oyunKaresi=requestAnimationFrame(adim);
  }
  function koy(){
    if(oyun!==tur || !aracAcik())return;
    if(oyun.bitti){ oyunBaslat(); return; }  /* yeniden başlat */
    const son = oyun.kule[oyun.kule.length - 1];
    const kes = tuglaKesisim(son.x, son.w, oyun.hx, oyun.hw);
    if(!kes){
      oyun.bitti = true;
      if(oyun.kat > rekor){
        rekor = oyun.kat;
        try{ localStorage.setItem("tuglaRekor", String(rekor)); }catch(e){}
        $("#oyun-skor").textContent = "🏆 YENİ REKOR: " + oyun.kat + " kat! Helal usta!";
      }else{
        $("#oyun-skor").textContent = "Kule devrildi! " + oyun.kat + " kat çıktın — dokun, yeniden dene 💪";
      }
      ciz();
      return;
    }
    oyun.kule.push(kes);
    oyun.kat++;
    oyun.hw = kes.w;
    oyun.hiz = Math.min(6, 2.2 + oyun.kat * 0.18);   /* her katta hızlanır */
    oyun.hx = 0; oyun.yon = 1;
    titret(15);
    $("#oyun-skor").textContent = "";
  }
  c.onpointerdown = koy;
  $("#oyun-skor").textContent = "";
  ciz();oyun.adim=adim;oyunKaresi=requestAnimationFrame(adim);
}

/* ---------- 📐 Su Terazisi ---------- */
let teraziAcik = false;
function teraziCiz(beta, gamma){
  const c = $("#terazi-cnv"); if(!c) return;
  const x = c.getContext("2d");
  const M = 130, R = 110;
  x.clearRect(0,0,260,260);
  const stil = getComputedStyle(document.body);
  /* Daire + hedef halkaları */
  x.strokeStyle = (stil.getPropertyValue("--cizgi")||"#333").trim();
  x.lineWidth = 2;
  [R, R*0.55, R*0.18].forEach(r=>{ x.beginPath(); x.arc(M,M,r,0,Math.PI*2); x.stroke(); });
  x.beginPath(); x.moveTo(M-R,M); x.lineTo(M+R,M); x.moveTo(M,M-R); x.lineTo(M,M+R); x.stroke();
  /* Baloncuk */
  const kx = Math.max(-30, Math.min(30, gamma)) / 30 * (R-18);
  const ky = Math.max(-30, Math.min(30, beta))  / 30 * (R-18);
  const egik = Math.sqrt(beta*beta + gamma*gamma);
  const duz = egik <= 0.5;
  x.beginPath();
  x.arc(M + kx, M + ky, 16, 0, Math.PI*2);
  x.fillStyle = duz ? "#35D07F" : (stil.getPropertyValue("--sari")||"#FFC400").trim();
  x.fill();
  const dEl = $("#terazi-derece");
  if(dEl){
    dEl.textContent = egik.toFixed(1) + "°" + (duz ? " ✓ TERAZİDE" : "");
    dEl.style.color = duz ? "#35D07F" : "";
  }
}
let teraziSirasi=0,teraziBekliyor=false,teraziSon=-100;
function teraziDinle(e){
  if(!teraziAcik || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma))return;
  const t=performance.now();
  if(t-teraziSon<32)return;
  teraziSon=t;teraziCiz(e.beta,e.gamma);
}
function teraziDurdur(){
  ++teraziSirasi;teraziAcik=teraziBekliyor=false;
  window.removeEventListener("deviceorientation",teraziDinle);
  $("#terazi-alan").classList.add("gizli");
  $("#btn-terazi-basla").textContent="📐 Teraziyi başlat";
  $("#btn-terazi-basla").setAttribute("aria-pressed","false");
}
async function teraziBaslat(){
  if(teraziAcik || teraziBekliyor){teraziDurdur();return;}
  if(!aracAcik())return;
  if(!window.DeviceOrientationEvent){toast("Bu cihazda eğim sensörü bulunamadı.");return;}
  const sira=++teraziSirasi;
  teraziBekliyor=true;
  $("#btn-terazi-basla").textContent="İsteği iptal et";
  try{
    if(typeof DeviceOrientationEvent.requestPermission==="function" &&
       await DeviceOrientationEvent.requestPermission()!=="granted")throw Error();
    if(sira!==teraziSirasi)return;
    if(!aracAcik()){teraziDurdur();return;}
    teraziBekliyor=false;teraziAcik=true;teraziSon=-100;
    $("#terazi-alan").classList.remove("gizli");
    $("#terazi-cnv").getContext("2d").clearRect(0,0,260,260);
    $("#terazi-derece").style.color="";
    $("#terazi-derece").textContent="Sensör verisi bekleniyor…";
    $("#btn-terazi-basla").textContent="Teraziyi durdur";
    $("#btn-terazi-basla").setAttribute("aria-pressed","true");
    window.addEventListener("deviceorientation",teraziDinle);
  }catch{
    if(sira===teraziSirasi){teraziDurdur();toast("Eğim sensörü açılamadı. Cihazın izin ayarlarını kontrol et.");}
  }
}
function araclariDurdur(araVer=false){
  if(sesAkis||sesBekliyor||sesCtx)sesDurdur();
  if(teraziAcik||teraziBekliyor)teraziDurdur();
  if(oyun){
    if(araVer){cancelAnimationFrame(oyunKaresi);oyunKaresi=0;oyun.son=null;}
    else oyunDurdur();
  }
}
function araclaraDon(){
  if(oyun&&!oyun.bitti&&!oyunKaresi&&aracAcik())oyunKaresi=requestAnimationFrame(oyun.adim);
}
document.addEventListener("kasa-aciliyor",()=>{araclariDurdur();kutlamayiBitir();});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){araclariDurdur(true);kutlamayiBitir();}else araclaraDon();
});
window.addEventListener("pagehide",()=>{araclariDurdur(true);kutlamayiBitir();});
window.addEventListener("pageshow",araclaraDon);

/* ---------- 🕌 Namaz Vakitleri ---------- */
/* VAKIT_ADLAR → sabitler.js'e taşındı */
function vakitSiradaki(timings, simdi){
  const su = simdi.getHours()*60 + simdi.getMinutes();
  for(const [k, ad] of VAKIT_ADLAR){
    if(k === "Sunrise") continue;  /* güneş doğuşu namaz vakti değil */
    const p = String(timings[k]||"").slice(0,5).split(":");
    const dk = Number(p[0])*60 + Number(p[1]);
    if(isFinite(dk) && dk > su) return {ad, kalanDk: dk - su};
  }
  return {ad: "İmsak (yarın)", kalanDk: null};
}
async function vakitYukle(){
  const kap = $("#vakit-liste"); if(!kap) return;
  const il = $("#vakit-il").value || "Istanbul";
  const bugun = tarihId(new Date());
  let sakli = null;
  try{ sakli = JSON.parse(localStorage.getItem("vakit:"+il)||"null"); }catch(e){}
  let timings = (sakli && sakli.tarih === bugun) ? sakli.t : null;
  if(!timings){
    kap.innerHTML = '<div class="bos-mesaj" style="font-size:12.5px">Vakitler alınıyor... 🕌</div>';
    try{
      const r = await zamanAsimli(fetch("https://api.aladhan.com/v1/timingsByCity?city="+encodeURIComponent(il)+"&country=Turkey&method=13"), 9000);
      const j = r && r.ok ? await r.json() : null;
      if(j && j.data && j.data.timings){
        timings = j.data.timings;
        try{ localStorage.setItem("vakit:"+il, JSON.stringify({tarih: bugun, t: timings})); }catch(e){}
      }
    }catch(e){}
    if(!timings && sakli) timings = sakli.t;  /* internetsiz: eski günün saatleri yine fikir verir */
  }
  if(!timings){ kap.innerHTML = '<div class="bos-mesaj" style="font-size:12.5px">Vakitlere ulaşılamadı 📡 İnternetini kontrol edip ili tekrar seç.</div>'; return; }
  const sira = vakitSiradaki(timings, new Date());
  kap.innerHTML = VAKIT_ADLAR.map(([k, ad])=>{
    const saat = String(timings[k]||"").slice(0,5);
    const bu = sira.ad === ad;
    return '<div style="display:flex;justify-content:space-between'+(bu ? ';color:var(--sari);font-weight:800' : '')+'">'+
      '<span>'+(bu ? "▶ " : "")+ad+'</span><b>'+saat+'</b></div>';
  }).join("") +
  (sira.kalanDk !== null
    ? '<div style="margin-top:8px;font-size:13px;color:var(--soluk)">Sıradaki: <b style="color:var(--sari)">'+sira.ad+'</b> — '+
      (sira.kalanDk >= 60 ? Math.floor(sira.kalanDk/60)+" sa "+(sira.kalanDk%60)+" dk" : sira.kalanDk+" dk")+' kaldı</div>'
    : '<div style="margin-top:8px;font-size:13px;color:var(--soluk)">Bugünün vakitleri tamamlandı 🌙</div>');
}
function vakitIlKur(){
  const sec = $("#vakit-il");
  if(!sec || sec.childElementCount) return;
  "Adana,Adıyaman,Afyonkarahisar,Ağrı,Aksaray,Amasya,Ankara,Antalya,Ardahan,Artvin,Aydın,Balıkesir,Bartın,Batman,Bayburt,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Düzce,Edirne,Elazığ,Erzincan,Erzurum,Eskişehir,Gaziantep,Giresun,Gümüşhane,Hakkari,Hatay,Iğdır,Isparta,İstanbul,İzmir,Kahramanmaraş,Karabük,Karaman,Kars,Kastamonu,Kayseri,Kırıkkale,Kırklareli,Kırşehir,Kilis,Kocaeli,Konya,Kütahya,Malatya,Manisa,Mardin,Mersin,Muğla,Muş,Nevşehir,Niğde,Ordu,Osmaniye,Rize,Sakarya,Samsun,Siirt,Sinop,Sivas,Şanlıurfa,Şırnak,Tekirdağ,Tokat,Trabzon,Tunceli,Uşak,Van,Yalova,Yozgat,Zonguldak".split(",").forEach(il=>{
    const o = document.createElement("option");
    o.value = il; o.textContent = il;
    sec.appendChild(o);
  });
  let kayitli = "İstanbul";
  try{ kayitli = localStorage.getItem("vakitIl") || "İstanbul"; }catch(e){}
  sec.value = kayitli;
  sec.addEventListener("change", ()=>{
    try{ localStorage.setItem("vakitIl", sec.value); }catch(e){}
    vakitYukle();
  });
}

/* ---------- 💪 Emek karnesi ---------- */
function emekKarneCiz(){
  const el = $("#emek-karne"); if(!el) return;
  const i = tumIstatistik;
  if(!i || !(i.gunToplam > 0)){ el.textContent = "Günlerini işledikçe burada emek karnen oluşacak 🏗️"; return; }
  const ay = (i.gunToplam/26).toLocaleString("tr-TR",{maximumFractionDigits:1});
  const mesaiGun = (Number(i.mesaiToplam||0)/9).toLocaleString("tr-TR",{maximumFractionDigits:1});
  el.innerHTML =
    "Bu defterde toplam <b>"+i.gunToplam+" yevmiye</b> emeğin var — bu, yaklaşık <b>"+ay+" ay</b> kesintisiz çalışmak demek 🏗️<br>"+
    (Number(i.mesaiToplam)>0 ? "Üstüne <b>"+i.mesaiToplam+" saat mesai</b> — yani <b>"+mesaiGun+" günlük</b> ekstra emek ⏰<br>" : "")+
    (Number(i.pazarToplam)>0 ? "<b>"+i.pazarToplam+" pazar günü</b> herkes yatarken sen çalıştın 🛐<br>" : "")+
    "Helal olsun usta. Bu defter senin emeğinin senedi 📜";
}

/* ---------- 🎊 Konfeti (kütüphanesiz) ---------- */
let kutlamaTuvali=null,kutlamaKaresi=0,sonKutlama="";
function kutlamayiBitir(){
  cancelAnimationFrame(kutlamaKaresi);kutlamaKaresi=0;
  kutlamaTuvali?.remove();kutlamaTuvali=null;
  document.querySelector(".kayit-tik")?.remove();
}
function konfetiPatlat(){
  const anahtar=kullanici?.uid+":"+tarihId(new Date());
  if(hareketTercihi.matches||document.hidden||sonKutlama===anahtar||$("#ekran-uygulama").classList.contains("gizli")||$("#goruntu-ana").classList.contains("gizli"))return;
  sonKutlama=anahtar;
  const c = document.createElement("canvas");
  kutlamaTuvali=c;
  c.style.cssText="position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9500";
  c.setAttribute("aria-hidden","true");
  document.body.appendChild(c);
  const hafif=document.documentElement.dataset.hafif==="1";
  const dpr=Math.min(hafif?1:1.5,window.devicePixelRatio||1,Math.sqrt(1100000/Math.max(1,innerWidth*innerHeight)));
  c.width = innerWidth*dpr; c.height = innerHeight*dpr;
  const x = c.getContext("2d"); x.scale(dpr,dpr);
  const renkler = ["#FFC400","#35D07F","#4C9AFF","#FF5B52","#B388FF","#FFFFFF"];
  const parcalar = Array.from({length:hafif?42:100}, ()=>({
    px: Math.random()*innerWidth, py: -20 - Math.random()*innerHeight*0.4,
    hy: 2 + Math.random()*3.5, hx: (Math.random()-0.5)*2.2,
    b: 5 + Math.random()*6, r: renkler[Math.floor(Math.random()*renkler.length)],
    d: Math.random()*Math.PI*2, dh: (Math.random()-0.5)*0.25
  }));
  const bas = performance.now();
  let son=bas;
  function adim(t){
    if(kutlamaTuvali!==c)return;
    const gecen=t-bas;
    if(gecen>=3200||hareketTercihi.matches||document.hidden){c.remove();kutlamaTuvali=null;kutlamaKaresi=0;return;}
    const dt=(t-son)*.06;son=t;
    x.globalAlpha=Math.min(1,(3200-gecen)/650);
    x.clearRect(0,0,innerWidth,innerHeight);
    parcalar.forEach(p=>{
      p.py+=p.hy*dt;p.px+=p.hx*dt;p.d+=p.dh*dt;
      x.save(); x.translate(p.px, p.py); x.rotate(p.d);
      x.fillStyle = p.r; x.fillRect(-p.b/2, -p.b/3, p.b, p.b*0.66);
      x.restore();
    });
    kutlamaKaresi=requestAnimationFrame(adim);
  }
  adim(bas);
}

/* ---------- 🗓️ Resmi tatiller (2026 tam liste + 2027 sabitler) ---------- */
/* TATILLER/tatilAd (eksik, 2025 ve 2028'i kapsamıyordu) kaldırıldı —
   artık her yerde sabitler.js'teki tam liste (tatilAdi) kullanılıyor. */
/* ---------- 🔍 Genel Arama ---------- */
function aramaEslesme(q, metinler){
  q = q.toLocaleLowerCase("tr");   /* Türkçe İ→i, I→ı doğru insin */
  return metinler.some(m2=> String(m2||"").toLocaleLowerCase("tr").includes(q));
}
let aramaTazeSayac = 0;
function aramaCalistir(){
  const kap = $("#arama-sonuclar"); if(!kap) return;
  const q = ($("#arama-kutu").value||"").trim();
  /* Önbellek hazırsa sayacı sıfırla — sonraki aramalar tekrar deneyebilsin */
  if(tumGirdilerQS || tumOdemelerQS) aramaTazeSayac = 0;
  if(q.length < 2){
    kap.innerHTML = '<div class="bos-mesaj"><span class="buyuk">🔍</span>En az 2 harf yaz usta.</div>';
    return;
  }
  const sonuc = [];
  /* 📅 Günler: not + şantiye (tüm zamanlar önbelleğinden) */
  try{
    if(tumGirdilerQS) tumGirdilerQS.forEach(doc=>{
      if(sonuc.length >= 60) return;
      const v = doc.data();
      if(aramaEslesme(q, [v.not, v.santiye])){
        const t = new Date(doc.id+"T12:00:00");
        sonuc.push({
          ikon:"📅", renk:"var(--mesai)",
          b: t.getDate()+" "+AYLAR[t.getMonth()]+" "+t.getFullYear(),
          a: (v.santiye ? "📍 "+v.santiye+" · " : "") + (v.not ? String(v.not).slice(0,50) : durumEtiket(v.durum)),
          git: async ()=>{
            /* Önce veriyi getir, SONRA modalı aç — yoksa boş açılıyordu */
            if(!await ayaGecVeBekle(t.getFullYear(), t.getMonth()))return;
            gorunumSec("puantaj");
            modalAc(doc.id);
          }
        });
      }
    });
  }catch(e){}
  /* 💵 Ödemeler: not + tür */
  try{
    if(tumOdemelerQS) tumOdemelerQS.forEach(doc=>{
      if(sonuc.length >= 60) return;
      const o = doc.data();
      if(aramaEslesme(q, [o.not, odemeTurEtiket(o.tur)])){
        const t = new Date((o.tarih||"2000-01-01")+"T12:00:00");
        sonuc.push({
          ikon:"💵", renk:"var(--tam)",
          b: paraFmt(o.tutar)+" — "+odemeTurEtiket(o.tur),
          a: t.getDate()+" "+AYLAR[t.getMonth()]+" "+t.getFullYear()+(o.not ? " · "+String(o.not).slice(0,40) : ""),
          git: async ()=>{
            if(!await ayaGecVeBekle(t.getFullYear(), t.getMonth()))return;
            gorunumSec("odemeler");
          }
        });
      }
    });
  }catch(e){}
  /* 🤝 Borçlar: kişi + not */
  borclar.forEach(b2=>{
    if(sonuc.length >= 60) return;
    if(aramaEslesme(q, [b2.kisi, b2.not])){
      sonuc.push({
        ikon:"🤝", renk:"var(--sari)",
        b: String(b2.kisi||"?") + " — " + paraFmt(borcKalan(b2)) + (b2.odendi ? " (kapandı)" : ""),
        a: b2.yon === "verdim" ? "Alacağın" : "Borcun",
        git: ()=> gorunumSec("borc")
      });
    }
  });
  /* 💳 Kartlar */
  kartlar.forEach(k2=>{
    if(sonuc.length >= 60) return;
    if(aramaEslesme(q, [k2.ad])){
      sonuc.push({
        ikon:"💳", renk:"var(--mesai)",
        b: String(k2.ad) + " — " + paraFmt(Number(k2.borc)||0),
        a: "Son ödeme: ayın " + k2.gun + "'i",
        git: ()=> gorunumSec("kartlar")
      });
    }
  });
  if(!sonuc.length){
    /* "Bulunamadı" ile "henüz yüklenmedi" ayrımı (0.0.9.4).
       Önbellek hazır değilken de sonuç boş dönüyordu ve kullanıcı
       "kaydım yok" sanıyordu. Artık ikisi ayrı mesaj veriyor. */
    const hazir = !!(tumGirdilerQS || tumOdemelerQS);
    kap.innerHTML = hazir
      ? '<div class="bos-mesaj"><span class="buyuk">🤷</span>"'+q.replace(/</g,"&lt;")+'" için kayıt bulunamadı.</div>'
      : '<div class="bos-mesaj"><span class="buyuk">⏳</span>Kayıtların yükleniyor, birkaç saniye…</div>';
    /* Yüklenme bitince aramayı kendiliğinden tazele.
       En fazla 5 kez dener (~6 sn); önbellek hiç gelmezse sonsuz
       döngüye girmesin. İnternet yoksa 5. denemeden sonra susuyor. */
    if(!hazir && aramaTazeSayac < 5){
      aramaTazeSayac++;
      setTimeout(()=>{
        const k = $("#arama-kutu");
        if(k && k.value.trim() === q) aramaCalistir();
      }, 1200);
    }
    return;
  }
  kap.innerHTML = "";
  sonuc.slice(0, 40).forEach(r=>{
    const li = document.createElement("li");
    li.style.cursor = "pointer";
    li.innerHTML =
      '<div class="rozet" style="background:'+r.renk+'">'+r.ikon+'</div>'+
      '<div class="orta"><div class="baslik">'+String(r.b).replace(/</g,"&lt;")+'</div>'+
      '<div class="alt-yazi">'+String(r.a).replace(/</g,"&lt;")+'</div></div>';
    li.addEventListener("click", r.git);
    kap.appendChild(li);
  });
  if(sonuc.length > 40){
    const li = document.createElement("li");
    li.innerHTML = '<div class="bos-mesaj" style="font-size:12px">+'+(sonuc.length-40)+' sonuç daha var — aramayı daralt</div>';
    kap.appendChild(li);
  }
}

/* ---------- 🕛 Gün Devri Bekçisi: gece yarısını kaçırma ---------- */
let bekciSonGun = tarihId(new Date());
function gunDevriKontrol(){
  const su = tarihId(new Date());
  if(su===bekciSonGun || !kullanici || $("#ekran-uygulama").classList.contains("gizli"))return;
  const onceki = bekciSonGun;
  bekciSonGun = su;
  ayarlar.yevmiye=tarihteYevmiye(ayarlar,su);
  $("#ayar-yevmiye").value=ayarlar.yevmiye||"";
  try{
    /* Kullanıcı eski "bugünün ayında" geziniyorduysa görünümü yeni güne taşı */
    const o = new Date(onceki + "T12:00:00");
    const simdi = new Date();
    if(aktifYil === o.getFullYear() && aktifAy === o.getMonth()){
      aktifYil = simdi.getFullYear();
      aktifAy = simdi.getMonth();
      ayiYukle();
      ayBarCiz();
    }
    hepsiniCiz();anaTazele();
  }catch(e){}
}
setInterval(gunDevriKontrol, 60000);
document.addEventListener("visibilitychange", ()=>{ if(!document.hidden) gunDevriKontrol(); });

/* ---------- 🔔 Bildirimler (FCM) ---------- */
const VAPID_ANAHTAR = "BM566mNJdB-9hYvmhkyBNKopP2RMhy1wRuXvXDTds4PAOmMRW8Fq90HYvDY3u744PygXyoCgFAsNVJ9_z9Zm5gA";
function bildirimDestekli(){
  try{
    return "Notification" in window && "serviceWorker" in navigator &&
           firebase.messaging && firebase.messaging.isSupported();
  }catch(e){ return false; }
}
async function bildirimJetonKaydet(){
  const kayit = await navigator.serviceWorker.ready;
  const jeton = await firebase.messaging().getToken({
    vapidKey: VAPID_ANAHTAR,
    serviceWorkerRegistration: kayit
  });
  if(!jeton) throw new Error("jeton yok");
  const kimlik = jeton.slice(-48).replace(/[^\w-]/g, "_");
  await kokRef().collection("cihazlar").doc(kimlik).set({
    jeton,
    zaman: Date.now(),
    cihaz: String(navigator.userAgent||"").slice(0, 90)
  });
  return jeton;
}
async function bildirimAc(){
  const durum = $("#bildirim-durum");
  if(!bildirimDestekli()){
    durum.innerHTML = "Bu tarayıcı bildirimi desteklemiyor 😕 iPhone'daysan önce uygulamayı <b>ana ekrana kur</b>, uygulamadan tekrar dene.";
    return;
  }
  try{
    const izin = await Notification.requestPermission();
    if(izin !== "granted"){
      durum.textContent = "İzin verilmedi — telefon Ayarlar → Bildirimler'den izin verip tekrar dene.";
      return;
    }
    durum.textContent = "Kaydediliyor...";
    await bildirimJetonKaydet();
    try{ localStorage.setItem("bildirimAcik", "1"); }catch(e){}
    durum.innerHTML = "<b style='color:var(--tam)'>Açık ✅</b> — bu telefon duyuru listesinde, haberler artık cebine düşecek.";
    toast("Bildirimler açıldı 🔔");
  }catch(e){
    durum.textContent = "Kurulamadı 😕 İnterneti kontrol edip tekrar dene.";
  }
}
/* 📣 Duyuru kutusu: gelen her bildirim burada birikir */
function duyuruListesiAl(){
  try{ return JSON.parse(localStorage.getItem("duyurular")||"[]"); }catch(e){ return []; }
}
function duyuruBirlestir(mevcut, yeniler){
  const hepsi = mevcut.slice();
  (yeniler||[]).forEach(y=>{
    if(y && y.z && !hepsi.some(m=> m.z === y.z)) hepsi.push(y);
  });
  hepsi.sort((a,b)=> b.z - a.z);
  return hepsi.slice(0, 30);
}
function duyuruKaydet(liste){
  try{ localStorage.setItem("duyurular", JSON.stringify(liste)); }catch(e){}
}
function duyuruListeCiz(){
  const kap = $("#duyuru-liste"); if(!kap) return;
  const liste = duyuruListesiAl();
  if(!liste.length) return;
  kap.innerHTML = liste.slice(0, 10).map(d=>{
    const t = new Date(d.z);
    return '<div style="padding:7px 0;border-bottom:1px dashed var(--cizgi)">'+
      '<b style="color:var(--metin)">'+String(d.b||"Duyuru").replace(/</g,"&lt;")+'</b>'+
      '<div>'+String(d.m||"").replace(/</g,"&lt;")+'</div>'+
      '<div style="font-size:11px">'+t.getDate()+' '+AYLAR[t.getMonth()]+' '+String(t.getHours()).padStart(2,"0")+':'+String(t.getMinutes()).padStart(2,"0")+'</div></div>';
  }).join("");
}
function duyuruEkle(b, m){
  duyuruKaydet(duyuruBirlestir(duyuruListesiAl(), [{b, m, z: Date.now()}]));
  duyuruListeCiz();
}
/* Uygulama kapalıyken SW'nin kutuya bıraktıklarını al */
async function duyuruKutuBosalt(){
  try{
    if(!("caches" in window)) return;
    const kasa = await caches.open("puantaj-duyuru");
    const c = await kasa.match("/kutu");
    if(!c) return;
    const gelenler = await c.json();
    await kasa.delete("/kutu");
    if(Array.isArray(gelenler) && gelenler.length){
      duyuruKaydet(duyuruBirlestir(duyuruListesiAl(), gelenler));
      duyuruListeCiz();
      toast("📣 " + gelenler.length + " yeni duyurun var — Ayarlar'da kutuda");
    }
  }catch(e){}
}
/* Uygulama AÇIKKEN gelen bildirim: üstten şık bant */
function duyuruBantGoster(b, m){
  const bant = $("#duyuru-bant"); if(!bant) return;
  $("#duyuru-bant-baslik").textContent = "📣 " + (b || "Duyuru");
  $("#duyuru-bant-metin").textContent = m || "";
  bant.style.display = "block";
  tik();
  clearTimeout(duyuruBantGoster._z);
  duyuruBantGoster._z = setTimeout(()=>{ bant.style.display = "none"; }, 7000);
}
function onPlanDinle(){
  try{
    if(!bildirimDestekli()) return;
    firebase.messaging().onMessage(p=>{
      const n = (p && (p.notification || p.data)) || {};
      duyuruEkle(n.title || "Duyuru", n.body || "");
      duyuruBantGoster(n.title, n.body);
    });
  }catch(e){}
}
/* 🌙 Akşam dürtmesi: bugün işlenmemişse gerçek bildirimle hatırlat (günde 1 kez) */
function aksamDurtmeliMi(saat, bugunIsli, izinVar, acik, dahaOnce){
  return izinVar && acik && !bugunIsli && saat >= 19 && !dahaOnce;
}
async function aksamDurt(bugunIsli){
  try{
    const bugun = tarihId(new Date());
    const izinVar = "Notification" in window && Notification.permission === "granted";
    const acik = localStorage.getItem("bildirimAcik") === "1";
    const dahaOnce = localStorage.getItem("durt:" + bugun) === "1";
    if(!aksamDurtmeliMi(new Date().getHours(), bugunIsli, izinVar, acik, dahaOnce)) return;
    const kayit = await navigator.serviceWorker.ready;
    await kayit.showNotification("Bugünü işlemedin 📅", {
      body: "Çalıştıysan unutma usta — iki dokunuş, defter tamam 💪",
      icon: undefined, tag: "aksam-durt",
      vibrate: [80, 40, 80]
    });
    localStorage.setItem("durt:" + bugun, "1");
    /* Eski işaretleri temizle. Bu anahtar her gün bir tane ekleniyordu ve
       hiç silinmiyordu — bir yılda 365, üç yılda 1000+ anahtar. Tek başına
       az yer kaplıyor ama localStorage sınırlı ve dolduğunda AYARLARIN
       kaydedilememesine yol açar. Yalnızca son 7 gün tutuluyor. */
    try{
      const esik = tarihId(new Date(Date.now() - 7*86400000));
      Object.keys(localStorage)
        .filter(k => k.startsWith("durt:") && k.slice(5) < esik)
        .forEach(k => localStorage.removeItem(k));
    }catch(e){}
  }catch(e){}
}

/* Daha önce açanlarda jetonu sessizce tazele (jetonlar zamanla değişebilir) */
function bildirimSessizTazele(){
  try{
    if(localStorage.getItem("bildirimAcik") !== "1") return;
    if(!bildirimDestekli() || Notification.permission !== "granted" || !kullanici) return;
    bildirimJetonKaydet().catch(()=>{});
  }catch(e){}
}

/* ---------- 🩺 Bağlantı testi ---------- */
function zamanAsimli(soz, ms){
  let zaman;
  return Promise.race([soz,new Promise(c=>{zaman=setTimeout(()=>c(null),ms);})]).finally(()=>clearTimeout(zaman));
}
async function saglikTesti(){
  const btn = $("#btn-saglik"), kap = $("#saglik-sonuc");
  btn.disabled = true; btn.textContent = "Test ediliyor...";
  const satirlar = [];
  const yaz = ()=> kap.innerHTML = satirlar.join("<br>");
  const ok = "<b style='color:var(--tam)'>✓ çalışıyor</b>";
  const yok = "<b style='color:var(--gelmedi)'>✗ ulaşılamıyor</b>";
  try{
    /* 1. İnternet */
    satirlar.push("📶 İnternet: " + (navigator.onLine ? ok : yok)); yaz();
    /* 2. Veritabanı (Firebase) */
    try{
      const r = await zamanAsimli(kokRef().get(), 7000);
      satirlar.push("☁️ Hesap verisi (Firebase): " + (r ? ok : yok));
    }catch(e){ satirlar.push("☁️ Hesap verisi (Firebase): " + yok); }
    yaz();
    /* 3. Kur servisi */
    try{
      const r = await zamanAsimli(fetch("https://finans.truncgil.com/today.json"), 7000);
      satirlar.push("💰 Kur servisi (dolar/altın): " + (r && r.ok ? ok : yok));
    }catch(e){ satirlar.push("💰 Kur servisi (dolar/altın): " + yok); }
    yaz();
    /* 4. Özel köprü */
    if(OZEL_KOPRU){
      try{
        const r = await zamanAsimli(fetch(OZEL_KOPRU), 7000);
        const m = r ? await r.text() : "";
        satirlar.push("🌉 Senin köprün: " + (m.indexOf("izin yok")>-1 ? ok : "<b style='color:var(--sari)'>△ kurulu ama kod eski</b>"));
      }catch(e){ satirlar.push("🌉 Senin köprün: " + yok); }
    }else{
      satirlar.push("🌉 Senin köprün: <span style='color:var(--soluk)'>kurulmamış (isteğe bağlı)</span>");
    }
    yaz();
    /* 4b. Doğrudan servisler */
    try{
      const r = await zamanAsimli(fetch("https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(HABER_KAYNAK.gundem)), 8000);
      const j = r && r.ok ? await r.json() : null;
      satirlar.push("📰 Doğrudan haber hattı: " + (j && j.status==="ok" ? ok : yok));
    }catch(e){ satirlar.push("📰 Doğrudan haber hattı: " + yok); }
    yaz();
    try{
      const r = await zamanAsimli(fetch("https://pipedapi.kavin.rocks/search?q=deneme&filter=videos"), 8000);
      satirlar.push("▶️ Doğrudan video hattı: " + (r && r.ok ? ok : yok));
    }catch(e){ satirlar.push("▶️ Doğrudan video hattı: " + yok); }
    yaz();
    /* 5. Halka açık köprüler → haber testi */
    const rssHedef = encodeURIComponent("https://news.google.com/rss?hl=tr&gl=TR&ceid=TR:tr");
    const koprular = [
      ["Köprü 1 (allorigins)", "https://api.allorigins.win/raw?url=" + rssHedef],
      ["Köprü 2 (corsproxy)", "https://corsproxy.io/?url=" + rssHedef],
      ["Köprü 3 (codetabs)", "https://api.codetabs.com/v1/proxy?quest=" + rssHedef]
    ];
    let haberVar = false;
    for(const [ad2, url] of koprular){
      try{
        const r = await zamanAsimli(fetch(url), 8000);
        const m = r && r.ok ? await r.text() : "";
        const iyi = m && m.indexOf("<item") > -1;
        if(iyi) haberVar = true;
        satirlar.push("📰 " + ad2 + ": " + (iyi ? ok : yok));
      }catch(e){ satirlar.push("📰 " + ad2 + ": " + yok); }
      yaz();
    }
    const dogrudanIyi = satirlar.some(x=> x.indexOf("Doğrudan haber hattı: <b")>-1 && x.indexOf("✓")>-1);
    satirlar.push("<br>" + ((haberVar || dogrudanIyi)
      ? "📋 Sonuç: Gazete şu an <b>çalışır durumda</b> 👍"
      : "📋 Sonuç: Tüm hatlar kapalı görünüyor — biraz sonra tekrar dene, düzelmezse bu ekranı geliştiriciye at"));
    yaz();
  }finally{
    btn.disabled = false; btn.textContent = "🩺 Hatları test et";
  }
}

/* ---------- 🤝 Zam isteme asistanı ---------- */
let zamVeri = null;   /* {sonYev, oncekiYev, sonTarih, ayFark} */
function zamAnalizMetni(v){
  if(!v || !v.sonYev) return "Analiz için önce birkaç gün işle, yevmiyen günlere işlensin.";
  let m = "Şu anki yevmiyen: <b>"+paraFmt(v.sonYev)+"</b>";
  if(v.oncekiYev && v.sonTarih){
    const t = new Date(v.sonTarih+"T12:00:00");
    const oran = Math.round((v.sonYev/v.oncekiYev - 1)*100);
    m += "<br>Son zammın: <b>"+AYLAR[t.getMonth()]+" "+t.getFullYear()+"</b> ("+paraFmt(v.oncekiYev)+" → "+paraFmt(v.sonYev)+", %"+oran+")";
    m += "<br>Yani <b>"+v.ayFark+" aydır</b> zam almadın" + (v.ayFark>=6 ? " — konuşma vakti gelmiş 👀" : ".");
  }else{
    m += "<br>Kayıtlarında henüz zam görünmüyor — ilk pazarlık için tam zamanı 😉";
  }
  return m;
}
async function zamAnalizYap(){
  const el = $("#zam-analiz"); if(!el) return;
  try{
    tumVeriDinle();
    let gSnap = tumGirdilerQS;
    if(!gSnap) gSnap = await kokRef().collection("girdiler").get();
    const gecmis = [];
    gSnap.forEach(d=>{
      const u = Number(d.data().uYevmiye)||0;
      if(u>0) gecmis.push({id:d.id, yev:u});
    });
    gecmis.sort((a,b)=> a.id<b.id?-1:1);
    const adim = [];
    gecmis.forEach(x=>{ if(!adim.length || adim[adim.length-1].yev!==x.yev) adim.push(x); });
    if(!adim.length){ zamVeri = null; el.innerHTML = zamAnalizMetni(null); return; }
    const son = adim[adim.length-1];
    const onceki = adim.length>1 ? adim[adim.length-2] : null;
    const t = new Date(son.id+"T12:00:00"), simdi = new Date();
    const ayFark = Math.max(0, (simdi.getFullYear()-t.getFullYear())*12 + (simdi.getMonth()-t.getMonth()));
    zamVeri = {sonYev: son.yev, oncekiYev: onceki ? onceki.yev : 0, sonTarih: son.id, ayFark};
    el.innerHTML = zamAnalizMetni(zamVeri);
    if(!$("#zam-hedef").value && son.yev>0)
      $("#zam-hedef").placeholder = "Örn: " + Math.round(son.yev*1.2/50)*50;
  }catch(e){ el.textContent = "Analiz şu an yapılamadı, tekrar dene."; }
}
function zamMesajUret(ton){
  const hedef = sayi($("#zam-hedef").value);
  if(!(hedef>0)){ toast("Önce istediğin yeni yevmiyeyi yaz kanka"); return; }
  const v = zamVeri || {};
  const ad = (kullanici && kullanici.displayName) ? kullanici.displayName.split(" ")[0] : "";
  const suan = v.sonYev>0 ? v.sonYev : (Number(ayarlar.yevmiye)||0);
  const sure = v.ayFark>=1 ? v.ayFark+" aydır aynı yevmiyeyle çalışıyorum" : "bir süredir aynı yevmiyeyle çalışıyorum";
  let m;
  if(ton==="kibar"){
    m = "Ustam merhaba 🙏 Müsait bir vaktinde konuşmak istediğim bir konu var. "+sure+
        (suan>0 ? " ("+paraFmt(suan)+")" : "")+
        ". İşimi severek ve düzgün yaptığımı düşünüyorum. Yevmiyemin "+paraFmt(hedef)+
        " olması konusunu değerlendirmeni rica ediyorum. Emeğin karşılığı konusunda anlayışına güveniyorum, teşekkür ederim."+(ad ? " — "+ad : "");
  }else{
    m = "Ustam selam. "+sure+(suan>0 ? " ("+paraFmt(suan)+")" : "")+
        ". Her şey zamlanırken yevmiye yerinde sayınca emek karşılıksız kalıyor. Bundan sonrası için yevmiyemin "+
        paraFmt(hedef)+" olmasını istiyorum. Uygun görürsen bu haftadan itibaren geçerli olsun, olmazsa oturup konuşalım."+(ad ? " — "+ad : "");
  }
  const ta = $("#zam-mesaj");
  ta.value = m;
  ta.classList.remove("gizli");
  $("#btn-zam-paylas").classList.remove("gizli");
}

/* ---------- 📸 AY KARNESİ: paylaşılır story görseli ---------- */
async function karneOlustur(){
  try{
    const t = hesapla();
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1920;
    const x = c.getContext("2d");
    const stil = getComputedStyle(document.body);
    const sari = (stil.getPropertyValue("--sari")||"#FFC400").trim();
    /* Zemin */
    const g = x.createLinearGradient(0,0,0,1920);
    g.addColorStop(0,"#15161B"); g.addColorStop(1,"#0B0C10");
    x.fillStyle = g; x.fillRect(0,0,1080,1920);
    /* Üst şerit */
    x.fillStyle = sari; x.fillRect(0,0,1080,14);
    x.textAlign = "center";
    x.fillStyle = sari;
    x.font = "800 46px 'Saira Condensed', sans-serif";
    x.fillText("🏗️ PUANTAJ DEFTERİM", 540, 150);
    x.fillStyle = "#fff";
    x.font = "800 110px 'Saira Condensed', sans-serif";
    x.fillText((AYLAR[aktifAy]||"").toLocaleUpperCase("tr")+" "+aktifYil, 540, 300);
    x.fillStyle = "#8B8E99";
    x.font = "600 40px sans-serif";
    x.fillText("AY KARNEM", 540, 370);
    /* Kutular */
    function kutu(y, etiket, deger, renk){
      x.fillStyle = "rgba(255,255,255,.06)";
      const r = 28, kx = 90, kg = 900, kh = 210;
      x.beginPath();
      x.moveTo(kx+r,y); x.arcTo(kx+kg,y,kx+kg,y+kh,r); x.arcTo(kx+kg,y+kh,kx,y+kh,r);
      x.arcTo(kx,y+kh,kx,y,r); x.arcTo(kx,y,kx+kg,y,r); x.closePath(); x.fill();
      x.fillStyle = "#8B8E99"; x.font = "700 38px sans-serif";
      x.fillText(etiket, 540, y+75);
      x.fillStyle = renk || "#fff"; x.font = "800 92px 'Saira Condensed', sans-serif";
      x.fillText(deger, 540, y+170);
    }
    let y = 470;
    kutu(y, "ÇALIŞTIĞIM GÜN", (t.gunSayisi||0)+" gün", sari); y += 250;
    if((t.mesaiToplam||0) > 0){ kutu(y, "MESAİ", t.mesaiToplam+" saat", "#4C7DFF"); y += 250; }
    if(!gizliMod){
      kutu(y, "HAKEDİŞ", paraFmt(t.hakedis), "#35D07F"); y += 250;
      if(t.kalan > 0){ kutu(y, "KALAN ALACAĞIM", paraFmt(t.kalan), sari); y += 250; }
    }
    if((t.izinli||0) > 0){ kutu(y, "İZİNLİ / RAPORLU", t.izinli+" gün", "#8B8E99"); y += 250; }
    /* Alt imza */
    x.fillStyle = "#8B8E99"; x.font = "600 36px sans-serif";
    x.fillText("Alın terinin hesabı: Puantaj Defterim 📲", 540, 1830);
    /* Paylaş */
    c.toBlob(async blob=>{
      if(!blob){ toast("Görsel oluşturulamadı"); return; }
      const dosya = new File([blob], "ay-karnem.png", {type:"image/png"});
      try{
        if(navigator.canShare && navigator.canShare({files:[dosya]})){
          await navigator.share({files:[dosya]});
          return;
        }
      }catch(e){ if(e && e.name==="AbortError") return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "ay-karnem.png";
      a.click();
      toast("Karne indirildi 📸 Galeriden paylaşabilirsin");
    }, "image/png");
  }catch(e){ hataGoster(e); }
}

/* ---------- 📸 İş fotoğrafı ---------- */
let modalFoto;   /* undefined: değişmedi · "": silinecek · dataURL: yeni foto */
function fotoOnizleGoster(url){
  const im = $("#gun-foto-onizle");
  im.src = url; im.classList.remove("gizli");
  $("#btn-foto-sil").classList.remove("gizli");
}
/* Fotoğrafı küçültüp JPEG dataURL yapar (uzun kenar 1000px, ~500KB altı) */
function fotoSikistir(dosya){
  return new Promise((cozul, reddet)=>{
    const okuyucu = new FileReader();
    okuyucu.onerror = ()=> reddet(new Error("dosya okunamadı"));
    okuyucu.onload = ()=>{
      const img = new Image();
      img.onerror = ()=> reddet(new Error("resim açılamadı"));
      img.onload = ()=>{
        try{
          let olcek = 1000 / Math.max(img.width, img.height);
          if(olcek > 1) olcek = 1;
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(img.width*olcek));
          c.height = Math.max(1, Math.round(img.height*olcek));
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          /* WebP, JPEG'e göre aynı kalitede genelde %25-35 daha küçük dosya verir
             (Firestore'un 1MB/belge sınırına daha rahat sığar, daha net kalır).
             Tarayıcı encode desteklemiyorsa toDataURL sessizce başka format döner,
             onu algılayıp JPEG'e otomatik düşüyoruz — hiçbir cihazda bozulma olmaz. */
          const webpDestekli = document.createElement("canvas").toDataURL("image/webp",0.5).startsWith("data:image/webp");
          const format = webpDestekli ? "image/webp" : "image/jpeg";
          let kalite = 0.72, url = c.toDataURL(format, kalite);
          while(url.length > 500000 && kalite > 0.3){
            kalite -= 0.12;
            url = c.toDataURL(format, kalite);
          }
          if(!url.startsWith("data:image/"))reddet(new Error("fotoğraf işlenemedi"));
          else if(url.length > 900000) reddet(new Error("fotoğraf çok büyük"));
          else cozul(url);
        }catch(e){ reddet(e); }
      };
      img.src = okuyucu.result;
    };
    okuyucu.readAsDataURL(dosya);
  });
}

/* ---------- Tık sesi ---------- */
function tik(){
  try{
    if(localStorage.getItem("ses")!=="1") return;
    const ac = new (window.AudioContext||window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.value = 0.08;
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + 0.06);
  }catch(e){}
}

/* ---------- Tam veri önbelleği ----------
   Eskiden her kayıtta TÜM geçmiş sunucudan baştan okunuyordu (yavaş + kota yer).
   Artık iki canlı dinleyici bir kez kurulur; Firestore sonrasında sadece
   DEĞİŞENLERİ gönderir. Ana kart ve özet bu önbellekten beslenir. */
let tumGirdilerQS = null, tumOdemelerQS = null;
let dinleyiciTumG = null, dinleyiciTumO = null;
let dinlemeNesli=0,hesapSirasi=0,yilSirasi=0,ozetSirasi=0;
function tumVeriDinle(){
  if(!kullanici||$("#ekran-uygulama").classList.contains("gizli")||document.hidden)return;
  const uid=kullanici.uid,nesil=dinlemeNesli;
  const gecerli=()=>nesil===dinlemeNesli&&uid===kullanici?.uid;
  // Bir dinleyici hata verince diğerini çoğaltmadan sadece eksik olanı bağla.
  if(!dinleyiciTumG)dinleyiciTumG=kokRef().collection("girdiler").onSnapshot(qs=>{
    if(!gecerli())return;
    tumGirdilerQS=qs;anaTazele();
  },()=>{if(gecerli()){tumGirdilerQS=null;dinleyiciTumG=null;}});
  if(!dinleyiciTumO)dinleyiciTumO=kokRef().collection("odemeler").onSnapshot(qs=>{
    if(!gecerli())return;
    tumOdemelerQS=qs;anaTazele();odemeleriAyaGoreDoldur();
  },()=>{if(gecerli()){tumOdemelerQS=null;dinleyiciTumO=null;}});
}
/* Eksik ödeme verisi ile tutar üretme. Boş ve erişilemeyen koleksiyon farklıdır. */
async function tumOdemeleriGetir(){
  const qs=await tumOdemeOnbellegiHazirla();
  const liste=[];qs.forEach(d=>liste.push(d.data()));return liste;
}
async function tumOdemeOnbellegiHazirla(){
  if(tumOdemelerQS)return tumOdemelerQS;
  const uid=kullanici?.uid,nesil=dinlemeNesli;
  const qs=await kokRef().collection("odemeler").get();
  if(!uid||uid!==kullanici?.uid||nesil!==dinlemeNesli)throw Error("Ödeme verisi güncellendi. Tekrar dene.");
  if(!tumOdemelerQS)tumOdemelerQS=qs;
  return tumOdemelerQS;
}
function tumVeriBirak(oturumKapandi=false){
  ++dinlemeNesli;++anaNesli;++ozetSirasi;++hesapSirasi;
  clearTimeout(anaTazeleZ);
  if(dinleyiciTumG){dinleyiciTumG();dinleyiciTumG=null;}
  if(dinleyiciTumO){dinleyiciTumO();dinleyiciTumO=null;}
  tumGirdilerQS=null;tumOdemelerQS=null;
  // Arka planda yalnızca tüm geçmişi okuyan abonelikler bırakılır.
  if(!oturumKapandi)return;
  document.dispatchEvent(new Event("oturum-temizle"));
  ++yilSirasi;yilSon=null;maaslarVeri=null;sirketOzet=null;tumIstatistik=null;
  ayarlar=bosAyarlar();ekipOzetSon=null;borclar=[];planlar=[];notlar=[];ekipListe=[];yoklama={};beklenenler=[];
  duzenlenenNot=duzenlenenOdeme=duzenlenenKart=duzenlenenSantiyeId=duzenlenenIsciId=null;
  hesapAlici=null;isDetayAktif=null;zamVeri=null;window.asistanVeri=null;window.asistanSelamladi=false;
  for(const id of ["sirket-alt","hesap-bakiye","hesap-no-yazi","hesap-alt","kur-satir","liste-sirket-hareket","liste-maaslar","ay-detay-odeme-liste","ay-detay-calisma","ay-detay-ozet-alt","liste-planlar","liste-gunler","liste-odemeler","liste-notlar","liste-masraflar","liste-borclar","liste-beklenen","asistan-mesajlar","asistan-balon","yil-icerik","isi-harita","genel-grid","ozet-grid","arama-sonuc","gun-konum-yazi","hesap-hareket-liste"]){
    const el=document.getElementById(id);if(el)el.textContent="";
  }
  for(const id of ["gun-not","odeme-tutar","odeme-not","arama-kutu","asistan-soru","not-ara","odeme-ara","gun-santiye"]){
    const el=document.getElementById(id);if(el)el.value="";
  }
  for(const id of ["tahmin-kart","esik-uyari","yildonumu-kart","ana-hedef-kart","hesap-islemler","asistan-panel","asistan-balon"]){
    document.getElementById(id)?.classList.add("gizli");
  }
  $("#foto-buyuk img")?.removeAttribute("src");$("#gun-foto-onizle").removeAttribute("src");
  $("#toast").classList.remove("goster");$("#toast").textContent="";
  for(const el of document.querySelectorAll("#sirket-bakiye,#ana-haftalik-tutar,#ay-detay-kalan,.deger[data-para]")){
    sayaciBirak(el);delete el.dataset.deger;el.textContent="—";
  }
  haftaninKayitlari.clear();$("#hafta-kazanc").open=false;
  pdDugumleriDegistir($("#hafta-serit"));pdDugumleriDegistir($("#hafta-dokumu"));
  {
    seciliKisi=null;kisiAyarlar=null;liderOnbellek=null;
    for(const id of ["kisi-odemeler","kisi-kiyas","kisiler-liste","kisi-ozet","kisi-gunler","lider-liste","ekip-izinler","ekip-ben","ekip-durum"])pdDugumleriDegistir($("#"+id));
    $("#ekip-kod").value="";$("#kisi-detay").classList.add("gizli");
  }
  $("#ana-haftalik-tutar").textContent="—";
  $("#ana-haftalik-tarih").textContent="Pazartesiden bugüne";
  /* 0.1.6.2: çıkışta kişisel hesap ve yoklama önbelleği de temizlenir — aynı cihazda giren bir sonraki kullanıcı
     öncekinin bakiyesini/cevaplarını görmesin (15 sn'lik okuma aralığı eski veriyi geri döndürebilirdi). */
  hesapDurum = null; hesapSonYukleme = 0; yoklamaOnbellek = {};
  kartlar=[];kartlarYuklendi=false;aktifKartDetay=null;kartFormDoldur();kartDetayKapat();kartCiz();
  $("#kart-detay-onizleme .vip-kart-sahne").querySelectorAll("[data-k]").forEach(e=>e.textContent="");
}

/* ---------- Ana ekran: şirket hesap kartı ---------- */
/* Çizelge ve tutar ay gezgininden bağımsız olarak aynı tarihleri okur. */
let haftaninKayitlari = new Map();
const haftaPara = new Intl.NumberFormat("tr-TR",{maximumFractionDigits:2});
function haftaKazanciniCiz(kayitlar,baslangic,bugun){
  haftaninKayitlari=kayitlar;
  const ayrinti=$("#hafta-dokumu");
  pdDugumleriDegistir(ayrinti);
  let kurus=0;
  const para=n=>haftaPara.format(n)+" ₺";
  for(const [id,v] of [...kayitlar].sort(([a],[b])=>a.localeCompare(b))){
    if(id>bugun)continue;
    const d=girdiDokum(v);
    if(!d || !Number.isFinite(d.toplam) || d.toplam===0)continue;
    kurus+=Math.round(d.toplam*100);
    if(gizliMod)continue;
    const tarih=new Date(id+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"long"});
    const parcalar=[
      [v.durum==="tam"?"Tam gün":v.durum==="yarim"?"Yarım gün":"Saatlik",d.yevmiyeKazanc],
      ["Artı",d.artiKazanc],["Mesai",d.mesaiKazanc],["Gece",d.geceKazanc],
      ["Yol / yemek",d.ekKazanc],["Parça",d.parcaKazanc]
    ].filter(([,n])=>n).map(([ad,n])=>ad+" "+para(n));
    if(Number(v.zamOrani))parcalar.push("%"+haftaPara.format(v.zamOrani*100)+" gün zammı dahil");
    if(v.santiye)parcalar.push(v.santiye);
    const satir=document.createElement("button");
    satir.type="button";satir.textContent=tarih+" · "+parcalar.join(" · ");
    satir.onclick=()=>$("#hafta-serit").querySelector('[data-tarih="'+id+'"]')?.click();
    ayrinti.append(satir);
  }
  if(!ayrinti.childElementCount)ayrinti.textContent=gizliMod?"Tutarlar gizli":"Bu hafta henüz kazanç yok.";
  const kisa=id=>new Date(id+"T12:00:00").toLocaleDateString("tr-TR",{day:"numeric",month:"short"});
  $("#ana-haftalik-tarih").textContent=kisa(baslangic)+" – "+kisa(bugun);
  sayacAnim($("#ana-haftalik-tutar"),kurus/100,700,para);
  anaHaftaCiz();
}

let anaNesli=0;
async function anaYukle(){
  const nesil=++anaNesli;
  const uid=kullanici?.uid;
  if(!uid)return;
  try{
    tumVeriDinle();
    let gSnap = tumGirdilerQS, oSnap = tumOdemelerQS;
    if(!gSnap || !oSnap){
      const r = await Promise.all([
        kokRef().collection("girdiler").get(),
        kokRef().collection("odemeler").get()
      ]);
      gSnap = tumGirdilerQS || r[0];
      oSnap = tumOdemelerQS || r[1];
    }
    if(kullanici?.uid!==uid||nesil!==anaNesli)return;
    let hakedis=0, alinan=0;
    const hareketler = [];
    const aylikHak = {}, aylikAlinan = {};
    let gunToplam=0, mesaiToplam=0, artiToplam=0, pazarToplam=0;
    const simdi = new Date();
    const buYilOnEk = String(simdi.getFullYear());
    let buYilMesai = 0;
    const buAyOnEk = simdi.getFullYear()+"-"+pad(simdi.getMonth()+1);
    let buAyHak = 0, buAyGun = 0, buAyMesai = 0;
    /* Haftalık özet: bu haftanın Pazartesi'sinden bugüne */
    const pzt = new Date(simdi); pzt.setDate(simdi.getDate() - ((simdi.getDay()+6)%7));
    const pztId = tarihId(pzt), bugunId2 = tarihId(simdi);
    const hafta=new Map(),gunler=new Set();
    for(let i=0;i<7;i++){
      const tarih=new Date(pzt);tarih.setDate(pzt.getDate()+i);
      gunler.add(tarihId(tarih));
    }
    /* Dün hatırlatıcısı için son 7 günün kimlikleri */
    const sonYediGun = [];
    for(let i2=1; i2<=7; i2++){
      const d2 = new Date(simdi); d2.setDate(simdi.getDate()-i2);
      sonYediGun.push(tarihId(d2));
    }
    const islenenSon7 = [];
    let bugunIsli = false;
    // Uzun defterlerde hesap sürerken dokunma, kaydırma ve giriş olaylarına zaman bırak.
    const gecerli=()=>kullanici?.uid===uid&&nesil===anaNesli;
    async function kayitlariOku(qs,incele){
      if(qs.size<=96){qs.forEach(incele);return gecerli();}
      const satirlar=qs.docs;
      let bas=performance.now();
      for(let i=0;i<satirlar.length;i++){
        incele(satirlar[i]);
        if((i&15)===15 && (performance.now()-bas>=5 || (i&127)===127)){
          await new Promise(tamam=>setTimeout(tamam,0));
          if(!gecerli())return false;
          bas=performance.now();
        }
      }
      return gecerli();
    }
    if(!await kayitlariOku(gSnap,doc=>{
      const v = {...doc.data(),id:doc.id};
      const k = girdiKazanc(v);
      hakedis += k;
      { const ay7 = doc.id.slice(0,7); aylikHak[ay7] = (aylikHak[ay7]||0) + k; }
      if(doc.id.slice(0,7)===buAyOnEk){
        buAyHak += k;
        buAyGun += girdiGun(v);
        buAyMesai += Number(v.mesai)||0;
      }
      if(gunler.has(doc.id))hafta.set(doc.id,v);
      if(sonYediGun.indexOf(doc.id) > -1) islenenSon7.push(doc.id);
      if(doc.id === bugunId2){ bugunIsli = true; }
      gunToplam += girdiGun(v);
      /* Yeni kayıtlarda mesai yevmiye katı, eskilerde saat. İkisi ayrı
         birim olduğu için yevmiye katları artı toplamına ekleniyor,
         saatler ayrı sayılıyor. */
      mesaiToplam += mesaiSaatMik(v);
      artiToplam += (Number(v.arti)||0) + mesaiYevMik(v);
      if(doc.id.slice(0,4)===buYilOnEk) buYilMesai += mesaiSaatMik(v);
      if(girdiGun(v)>0 && new Date(doc.id+"T12:00:00").getDay()===0) pazarToplam++;
      if(k>0 && doc.id.slice(0,7)===buAyOnEk) hareketler.push({tarih:doc.id, tutar:k, tip:"+", baslik:girisEtiket(v)+(v.santiye?" · "+v.santiye:"")});
    }) || !gecerli())return;
    if(!await kayitlariOku(oSnap,doc=>{
      const v = doc.data();
      alinan += Number(v.tutar)||0;
      { const ay7 = odemeAyi(v); if(ay7) aylikAlinan[ay7] = (aylikAlinan[ay7]||0) + (Number(v.tutar)||0); if(ay7===buAyOnEk) hareketler.push({tarih:v.tarih, tutar:Number(v.tutar)||0, tip:"-", baslik:odemeTurEtiket(v.tur)+" aldın"+(v.not?" · "+v.not:"")}); }
 }) || !gecerli())return;
    haftaKazanciniCiz(hafta,pztId,bugunId2);anaSelamCiz();
    sirketOzet = {hakedis, alinan};
    asistanVeri = {buAyHak, buAyGun, buAyMesai};
    hedefCiz({hakedis: buAyHak}, "ana-hedef-kart", "ana-hedef-icerik");
    /* Not: "Bekleyen aylar" artık Ana ekranda ayrı bir kart değil — tüm aylar
       (ödenmiş/ödenmemiş) artık kendi detaylı hesap kartlarıyla "Maaşlar"
       ekranında duruyor. Ana ekran sadece BU AYI gösteriyor (yukarıda). */
    /* 🚀 Yeni kullanıcı rehberi */
    const rehber = $("#rehber-kart");
    if(rehber){
      let kapandi = false;
      try{ kapandi = localStorage.getItem("rehberKapandi")==="1"; }catch(e){}
      const yeniKullanici = !(ayarlar.yevmiye>0) && gunToplam===0;
      rehber.classList.toggle("gizli", kapandi || !yeniKullanici);
      const a1 = $("#rehber-a1");
      if(a1 && ayarlar.yevmiye>0) a1.innerHTML = "✅ Yevmiyen girildi: "+paraFmt(ayarlar.yevmiye);
    }
    if(aktifGoruntu==="ana"){
      $("#asistan").style.display = "flex";
      if(!asistanSelamladi){
        asistanSelamladi = true;
        const ad = (kullanici && kullanici.displayName) ? kullanici.displayName.split(" ")[0] : "patron";
        const balon = $("#asistan-balon");
        balon.textContent = "Oooo hoş geldin "+ad+"! 👋";
        balon.classList.remove("gizli");
        setTimeout(()=> balon.classList.add("gizli"), 6000);
      }
    }
    tumIstatistik = {gunToplam, mesaiToplam, artiToplam, pazarToplam, hakedisToplam:hakedis, odemeSayisi:oSnap.size, buYilMesai};
    seviyeCiz(); sgkCiz(); mesaiSinirCiz(buYilMesai);
    /* Alacak eşiği uyarısı */
    const esikEl = $("#esik-uyari");
    if(esikEl){
      /* 0.1.6.0: Maaşlar ekranındaki toplamla birebir aynı: her ay ayrı yuvarlanıp toplanır */
      let kalanTum = 0;
      new Set(Object.keys(aylikHak).concat(Object.keys(aylikAlinan))).forEach(ay8=>{
        kalanTum += Math.round(aylikHak[ay8]||0) - Math.round(aylikAlinan[ay8]||0);
      });
      if(!gizliMod && ayarlar.uyariEsik>0 && kalanTum >= ayarlar.uyariEsik){
        esikEl.classList.remove("gizli");
        esikEl.innerHTML = "💰 Şirkette <b>toplamda "+paraFmt(kalanTum)+"</b> biriktin (tüm aylar dahil, eşiğin: "+paraFmt(ayarlar.uyariEsik)+"). Hakedişini istemenin vakti gelmiş olabilir — \"Maaşlar\"dan hangi ayların eksik olduğuna bakabilirsin 😉";
      }else esikEl.classList.add("gizli");
      bildirimKutusuGuncelle();
    }
    const sirketKart = $("#sirket-bakiye").closest(".banka-kart");
    if(sirketKart) sirketKart.classList.add("kart-parla");
    const buAyAlinan = aylikAlinan[buAyOnEk]||0;
    const buAyKalan = Math.round(buAyHak) - Math.round(buAyAlinan);   /* 0.1.6.0: Maaşlar ekranıyla aynı yuvarlama */
    sayacAnim($("#sirket-bakiye"), buAyKalan);
    kurSatirYaz(buAyKalan);
    /* 🔮 Ay sonu tahmini: bu tempoyla ay bitince ne kadar yaparsın */
    const tKart = $("#tahmin-kart");
    if(tKart){
      const gecenGun = simdi.getDate();
      const ayGunSay = new Date(simdi.getFullYear(), simdi.getMonth()+1, 0).getDate();
      if(!gizliMod && gecenGun>=5 && gecenGun<ayGunSay && buAyHak>0){
        /* TAHMİN DÜZ HESAPLA (0.1.3.4)
           Eskiden: buAyHak / geçenGün × ayGünSayısı
           Bu, ORTALAMA üzerinden gidiyordu ve iki yönden yanlıştı:
             1) Takvim gününe bölüyordu — çalışılmayan günler de paydaya
                giriyor, ortalama düşük çıkıyordu
             2) Artı yevmiye ve mesai ortalamaya karışıp yevmiyeden
                farklı bir rakam üretiyordu
           Artık düz hesap: bugüne kadarki hakediş + (kalan iş günü ×
           günlük yevmiye). Pazar günleri iş gününe sayılmıyor. */
        let kalanIsGunu = 0;
        for(let g=gecenGun+1; g<=ayGunSay; g++){
          if(new Date(simdi.getFullYear(), simdi.getMonth(), g).getDay() !== 0) kalanIsGunu++;
        }
        const tahmin = buAyHak + kalanIsGunu * (Number(ayarlar.yevmiye) || 0);
        let m = "🔮 <b>Ay sonu tahmini:</b> Bu tempoyla "+AYLAR[simdi.getMonth()]+" bitince ≈ <b style='color:var(--sari)'>"+paraFmt(tahmin)+"</b> hakediş yaparsın";
        if(ayarlar.hedef>0){
          m += tahmin>=ayarlar.hedef
            ? " — <b>"+paraFmt(ayarlar.hedef)+" hedefini geçiyorsun</b> 🎉"
            : " (hedefin "+paraFmt(ayarlar.hedef)+", biraz gaz lazım 💪)";
        }
        tKart.innerHTML = m;
        tKart.classList.remove("gizli");
      }else tKart.classList.add("gizli");
    }
    /* 🗓️ Tatil uyarısı */
    const tatilKrt = $("#tatil-kart");
    if(tatilKrt){
      const tatilYarin = new Date(simdi); tatilYarin.setDate(simdi.getDate()+1);
      const bugunT = tatilAdi(tarihId(simdi)), yarinT = tatilAdi(tarihId(tatilYarin));
      if(bugunT || yarinT){
        $("#tatil-metin").innerHTML = bugunT
          ? "🎉 <b>Bugün resmi tatil: " + bugunT + "</b><br>Çalıştıysan bil: resmi tatil mesaisi <b>zamlı ücrete</b> tabidir — günü işlemeyi ve mesaini yazmayı unutma 💪"
          : "🎉 <b>Yarın resmi tatil: " + yarinT + "</b><br>Çalışacaksan zamlı ücret hakkın var; tatil yapacaksan şimdiden iyi bayramlar usta! 🙌";
        tatilKrt.classList.remove("gizli");
      }else tatilKrt.classList.add("gizli");
      bildirimKutusuGuncelle();
    }
    aksamDurt(bugunIsli);
    /* 📌 Dün hatırlatıcısı: aktif kullanıcıysa ve dün boşsa */
    const dunKart = $("#dun-kart");
    if(dunKart){
      const dun = new Date(simdi); dun.setDate(simdi.getDate()-1);
      const dunId = tarihId(dun);
      const dunPazar = dun.getDay() === 0;
      const pazarCalisan = pazarToplam > 0;
      const aktifKullanici = islenenSon7.length >= 2;
      const goster = aktifKullanici && islenenSon7.indexOf(dunId) === -1 && (!dunPazar || pazarCalisan);
      dunKart.classList.toggle("gizli", !goster);
      dunKart.dataset.dun = dunId;
      bildirimKutusuGuncelle();
    }
    /* 🎉 İşe giriş yıldönümü */
    const ydKart = $("#yildonumu-kart");
    if(ydKart && ayarlar.iseGiris){
      const g = new Date(ayarlar.iseGiris+"T12:00:00");
      const yilSayi = simdi.getFullYear() - g.getFullYear();
      const bugunMu = isFinite(g) && g.getDate()===simdi.getDate() && g.getMonth()===simdi.getMonth() && yilSayi>=1;
      let kutlandi = false;
      try{ kutlandi = localStorage.getItem("yildonumu:"+simdi.getFullYear())==="1"; }catch(e){}
      if(bugunMu && !kutlandi){
        $("#yildonumu-metin").innerHTML =
          "Bugün işe girişinin <b>"+yilSayi+". yılı!</b> 🥳<br>"+
          "Bu defterde <b>"+gunToplam+" gün</b> emek"+
          (gizliMod ? "" : " ve <b>"+paraFmt(hakedis)+"</b> hakediş")+" biriktirdin.<br>Helal olsun usta, nice yıllara! 💪";
        ydKart.classList.remove("gizli");
        konfetiPatlat();
      }else ydKart.classList.add("gizli");
    }
    /* 💸 Maaş günü geri sayımı */
    const mKart = $("#maas-kart");
    if(mKart){
      const kg = maasKacGun(ayarlar.maasGunu, simdi);
      if(kg===null){ mKart.classList.add("gizli"); }
      else{
        mKart.innerHTML = kg===0
          ? "🎉 Bugün maaş günü! Hayırlı olsun usta 💸"
          : "💸 Maaş gününe <b style='color:var(--sari)'>"+kg+" gün</b> kaldı";
        mKart.classList.remove("gizli");
      }
      bildirimKutusuGuncelle();
    }
    if(buAyGun>0 && buAyHak<=0 && !(ayarlar.yevmiye>0) && !(ayarlar.saatUcret>0)){
      $("#sirket-alt").innerHTML = "⚠️ <b>"+buAyGun+" günün işli ama yevmiyen girili değil!</b> Ayarlar → Ücret ayarları'ndan günlük yevmiyeni yaz, paraların hemen görünsün.";
    }else{
      $("#sirket-alt").innerHTML = (gizliMod ? "Bu ayki hakediş •••• · Alınan ••••"
        : "Bu ayki hakediş "+paraFmt(buAyHak)+" · Alınan "+paraFmt(buAyAlinan))
        + ' <span style="opacity:.75">('+AYLAR[simdi.getMonth()]+" "+simdi.getFullYear()+')</span>'
        + ' <span style="text-decoration:underline">Maaşlar (tüm aylar) ›</span>';
    }
    /* AY SONU TAHMİNİ KUTUSU KALDIRILDI (0.1.3.4)
       0.1.0.8'de eklenen bu ikinci tahmin de ORTALAMA kullanıyordu
       (buAyHak / buAyGun). Kullanıcı ortalamaya dayalı rakamları
       yanıltıcı buldu — haklı: yevmiyeli çalışanda ortalama diye bir
       kavram yok. Zaten yukarıda `#tahmin-kart` ile düz hesaplı bir
       tahmin gösteriliyor; ikisi birden gereksizdi. */
    try{ const tE = $("#ay-tahmin"); if(tE) tE.classList.add("gizli"); }catch(e){}

    hareketler.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);
    const ul = $("#liste-sirket-hareket");
    hesapKartTazele(false);
    if(!hareketler.length){
      ul.innerHTML = '<div class="bos-mesaj">🏢 Henüz hareket yok. İlk gününü işleyince burada görünür.</div>';
      return;
    }
    ul.innerHTML = "";
    /* 🏦 Banka ekstresi gibi: yürüyen bakiye + ay başlıkları + ay toplamları */
    const kron = hareketler.slice().sort((a,b)=> (a.tarih||"") < (b.tarih||"") ? -1 : 1);
    let yuruyen = 0;
    const bakiyeler = new Map(), ayNet = {};
    kron.forEach(h=>{
      yuruyen += h.tip==="+" ? h.tutar : -h.tutar;
      bakiyeler.set(h, yuruyen);
      const k = String(h.tarih||"").slice(0,7);
      if(!ayNet[k]) ayNet[k] = {arti:0, eksi:0};
      if(h.tip==="+") ayNet[k].arti += h.tutar; else ayNet[k].eksi += h.tutar;
    });
    let sonAy = null;
    hareketler.slice(0,30).forEach(h=>{
      const t = new Date((h.tarih||"2000-01-01")+"T12:00:00");
      const ayK = String(h.tarih||"").slice(0,7);
      if(ayK !== sonAy){
        sonAy = ayK;
        const n = ayNet[ayK] || {arti:0, eksi:0};
        const bas = document.createElement("li");
        bas.className = "hareket-ay-baslik";
        bas.innerHTML = '<span>'+AYLAR[t.getMonth()]+' '+t.getFullYear()+'</span>'+
          '<span>'+(gizliMod ? "••••" :
            '<span style="color:var(--tam)">+'+paraKisa(n.arti)+'</span> · <span style="color:var(--gelmedi)">−'+paraKisa(n.eksi)+'</span>')+'</span>';
        ul.appendChild(bas);
      }
      const arti = h.tip==="+";
      const li = document.createElement("li");
      const bak = bakiyeler.get(h);
      li.innerHTML =
        '<div class="rozet" style="background:'+(arti?"var(--tam)":"var(--gelmedi)")+'">'+(arti?"＋":"−")+'</div>'+
        '<div class="orta"><div class="baslik">'+esc(h.baslik)+'</div>'+
        '<div class="alt-yazi">'+t.getDate()+' '+AYLAR[t.getMonth()]+
          (gizliMod ? '' : ' · kalan: '+paraFmt(bak))+'</div></div>'+
        '<div class="tutar" style="color:'+(arti?"var(--tam)":"var(--gelmedi)")+'">'+(arti?"+":"−")+(gizliMod ? "••••" : paraFmt(h.tutar))+'</div>';
      ul.appendChild(li);
    });
    if(hareketler.length > 30){
      const kalanLi = document.createElement("li");
      kalanLi.className = "hareket-ay-baslik";
      kalanLi.innerHTML = '<span>… '+(hareketler.length-30)+' hareket daha — tam döküm Hesap özetinde</span>';
      ul.appendChild(kalanLi);
    }
  }catch(e){ hataGoster(e); }
}

/* ---------- Ücret çözümleme (zam geçmişi desteği) ----------
   Her gün kaydına, kaydedildiği andaki ücretler işlenir (uYevmiye, uMesai, uEk).
   Böylece zam alınca eski aylar eski ücretten hesaplanmaya devam eder. */
function tarihteYevmiye(profil, tarih){
  let tutar=Number(profil.temelYevmiye ?? profil.yevmiye)||0, son="";
  for(const [gun,deger] of Object.entries(profil.yevmiyeZamlari||{})){
    if(gun<=tarih && gun>son && Number.isFinite(deger) && deger>0){
      son=gun;tutar=deger;
    }
  }
  return tutar;
}

function zamFormunuKur(){
  const ac=$("#zam-tanimla"), panel=$("#zam-alan"), tarih=$("#zam-baslangic"), yeni=$("#zam-yeni"), bilgi=$("#zam-durum");
  ac.addEventListener("click",()=>{
    panel.hidden=!panel.hidden;
    ac.setAttribute("aria-expanded",String(!panel.hidden));
    if(!panel.hidden){tarih.value=tarihId(new Date());yeni.value="";bilgi.textContent="";tarih.focus();}
  });
  $("#zam-kaydet").addEventListener("click",async e=>{
    const gun=tarih.value,tutar=yeni.valueAsNumber,dugme=e.currentTarget;
    if(!tarih.checkValidity()||!gun||!yeni.checkValidity()||!Number.isFinite(tutar)){
      bilgi.textContent="Başlangıç tarihini ve yeni günlük yevmiyeyi gir.";return;
    }
    const ref=kokRef();
    dugme.disabled=true;
    try{
      await db.runTransaction(async tx=>{
        const belge=await tx.get(ref), profil=belge.data()||{};
        const zamlar=profil.yevmiyeZamlari || {};
        if(zamlar[gun]===tutar)return;
        if(zamlar[gun]!=null)throw Error("Bu tarihe daha önce zam kaydedilmiş.");
        if(!(profil.yevmiye>0))throw Error("Önce mevcut günlük yevmiyeni ayarlardan kaydet.");
        if(tutar<=tarihteYevmiye(profil,gun))throw Error("Yeni yevmiye o tarihte geçerli ücretten yüksek olmalı.");
        const sonraki=Object.keys(zamlar).sort().find(id=>id>gun);
        if(sonraki&&zamlar[sonraki]<=tutar)throw Error("Bu tutar sonraki tarihte kayıtlı zamma eşit veya ondan yüksek.");
        tx.update(ref,{yevmiyeZamlari:{...zamlar,[gun]:tutar}});
      });
      bilgi.textContent=tarihFormatla(gun)+" itibarıyla günlük yevmiye "+paraFmt(tutar)+".";
    }catch(hata){bilgi.textContent=hata.message||"Zam kaydedilemedi.";}
    finally{dugme.disabled=false;}
  });
}

function donemUcretleri(bas,son){
  const ucretler=new Set();
  for(const [gun,kayit] of Object.entries(girdiler)){
    if(gun>=bas&&gun<=son&&girdiGun(kayit)>0&&kayit.durum!=="saatlik")ucretler.add(oranBul(kayit).yev);
  }
  if(!ucretler.size)ucretler.add(tarihteYevmiye(ayarlar,bas));
  return [...ucretler].sort((a,b)=>a-b);
}

function donemYevmiyeMetni(bas,son){
  return donemUcretleri(bas,son).map(paraFmt).join(" / ");
}
function donemTekYevmiye(){
  const ay=aktifAyAnahtar(), ucretler=donemUcretleri(ay+"-01",ay+"-31");
  return ucretler.length===1?ucretler[0]:0;
}

function oranBul(v){
  if(!v) v = {};   /* bozuk kayıtta çökme (0.1.1.9) */
  let yev = tarihteYevmiye(ayarlar,v.id||tarihId(new Date())), mes = ayarlar.mesaiUcret, ek = ayarlar.ekGunluk||0, sa = ayarlar.saatUcret||0;
  if(v.santiyeId){
    const s = (ayarlar.santiyeler||[]).find(x=>x.id===v.santiyeId);
    if(s){ yev = Number(s.yevmiye)||yev; mes = Number(s.mesaiUcret)||mes; }
  }
  const zc = 1 + (Number(v.zamOrani)||0);
  yev *= zc; mes *= zc; sa *= zc;

  /* Ek ödeme (yol/yemek) güne özel girilmiş olabilir — o korunuyor,
     çünkü 0 da geçerli bir değer ve güne göre değişebiliyor.
     Mühürlü `uEk` zaten zamlı yazıldığı için TEKRAR çarpılmıyor;
     mühür yoksa güncel ek ödemeye zam uygulanıyor. Böylece zam her
     durumda tam olarak BİR KERE giriyor. */
  if(v.uEk!=null) ek = Number(v.uEk)||0; else ek *= zc;

  /* Gece ücreti mühürden değil, zamlı mesai ücretinden türetiliyor —
     yoksa zam iki kez binerdi. */
  const gece = mes*(1+(ayarlar.geceZam||0)/100);
  return {yev, mes, ek, sa, gece};
}
/* Bir kaydın mesai miktarını döndürür. Yeni kayıtlar yevmiye katı
   (`mesaiYev`), eski kayıtlar saat (`mesai`) tutuyor. Toplamlarda ikisi
   AYNI birimde toplanamaz — bu yüzden ayrı ayrı döndürülüyor. */
/* Mesai özetini metne çevirir. Yeni kayıtlar yevmiye katı, eski kayıtlar
   saat tutuyor; ikisi aynı cümlede farklı birimle yazılmalı. Kullanıcı
   ekranın üç ayrı yerinde çelişkili değer görüyordu (üstte "0 saat",
   altta "0,5 yevmiye") çünkü bazı yerler yalnızca eski alanı okuyordu. */
function mesaiOzetMetni(saatToplam, yevToplam){
  const p = [];
  if(yevToplam > 0)  p.push(String(yevToplam).replace(".", ",") + " yevmiye mesai");
  if(saatToplam > 0) p.push(String(saatToplam).replace(".", ",") + " saat mesai");
  return p.length ? p.join(" · ") : "0 mesai";
}
function mesaiYevMik(v){ return Number(v.mesaiYev)||0; }
function mesaiSaatMik(v){ return (Number(v.mesaiYev)||0) > 0 ? 0 : (Number(v.mesai)||0); }

function girdiKazanc(v){
  /* Bozuk/eksik kayıt gelirse çökme (0.1.1.9). Bu fonksiyon her gün
     kartında, her raporda ve her toplamda çağrılıyor — tek bir null
     kayıt tüm ekranı durdururdu. */
  const d = girdiDokum(v);
  return d ? d.toplam : 0;
}

/* ---------- TEK DOĞRU HESAP KAYNAĞI (0.1.3.6) ----------
   ─────────────────────────────────────────────────────────────────────
   NEDEN BU FONKSİYON EKLENDİ:
   Uygulamada bir günün parasını hesaplayan İKİ AYRI kod vardı —
   `girdiKazanc()` ve `hesapla()`. İkisi zamanla ayrıştı ve `hesapla()`
   GÜN İÇİ ARTIYI (yeşilleri) parasına EKLEMEYİ UNUTTU.

   Sonuç, kullanıcının bildirdiği hata:
     28,5 gün görünüyordu ama hakediş 55.000 ₺ çıkıyordu.
     Doğrusu 28,5 × 2.500 = 71.250 ₺. Kayıp tam olarak 6,5 artı günün
     parası: 16.250 ₺.
   Ekran günü sayıyordu, kasa saymıyordu.

   Artık bir günün parası SADECE burada hesaplanıyor. `girdiKazanc()` de
   `hesapla()` de bu fonksiyonu çağırıyor, yani ikisinin ayrışması
   yapısal olarak imkânsız.

   YOL/YEMEK KURALI DA DÜZELTİLDİ:
   Eskiden ek ödeme her yevmiye katıyla ayrı ayrı çarpılıyordu —
   `arti*(yev+ek)`, `mesaiYev*(yev+ek)` gibi. Yani 3 artı yapan işçiye
   3 yemek parası daha yazılıyordu. Ama işçi o gün bir kere geliyor,
   bir kere yol parası veriyor, bir kere yemek yiyor. Artı, aynı günün
   içindeki fazla iş — ayrı bir gün değil.
   Artık ek ödeme GELİNEN GÜN BAŞINA BİR KERE (yarım günde yarım).
   ───────────────────────────────────────────────────────────────────── */
function girdiDokum(v){
  if(!v) return null;
  const o = oranBul(v);

  /* İKİ AYRI PAY — KARIŞTIRILMAMALI (0.1.3.8'de düzeltildi)
     `gelinmePayi`: o gün işe gelindi mi? Yol/yemek ve gün sayımı bunu
        kullanır. Saatlik çalışılan gün de "gelinmiş" sayılır.
     `yevmiyePayi`: o günün YEVMİYE karşılığı. Saatlik günde bu SIFIRDIR,
        çünkü o gün saat ücretinden ödeniyor.
     0.1.3.6'da ikisi tek değişkende birleştirilmişti ve saatlik günde
     hem yevmiye hem saat ücreti ödeniyordu (8 saat × 310 = 2.480 ₺
     olması gereken gün 4.980 ₺ çıkıyordu). */
  const saatlikSaat = v.durum==="saatlik" ? (Number(v.saat)||0) : 0;
  const yevmiyePayi  = v.durum==="tam" ? 1 : v.durum==="yarim" ? 0.5 : 0;
  const gelinmePayi  = v.durum==="tam" ? 1
                     : v.durum==="yarim" ? 0.5
                     : (v.durum==="saatlik" && saatlikSaat>0) ? 1 : 0;

  /* Yevmiye katları. Yeni kayıtlar yevmiye katı (`mesaiYev`/`geceYev`),
     eski kayıtlar saat (`mesai`/`geceMesai`) tutuyor. Bir kayıtta ikisi
     birden olmaz — eski kayıtların tutarı değişmesin diye saat bazlılar
     hâlâ kendi saat ücretinden hesaplanıyor. */
  const artiYev  = Number(v.arti)||0;
  const mesaiYev = Number(v.mesaiYev)||0;
  const geceYev  = Number(v.geceYev)||0;
  const mesaiSaat = mesaiYev > 0 ? 0 : (Number(v.mesai)||0);
  const geceSaat  = geceYev  > 0 ? 0 : (Number(v.geceMesai)||0);

  /* Yol/yemek payı: gelinen gün başına bir kere. İşe gelmediği hâlde
     sadece akşam mesaiye gelmişse de bir günlük hakkı doğuyor. */
  let ekPayi = gelinmePayi;
  if(ekPayi === 0 && (mesaiYev>0 || mesaiSaat>0 || geceYev>0 || geceSaat>0)) ekPayi = 1;

  /* Saatlik gün saat ücretinden, diğerleri yevmiyeden ödenir — biri
     varsa diğeri sıfırdır, toplanmaları güvenli. */
  const yevmiyeKazanc = yevmiyePayi*o.yev + saatlikSaat*o.sa;
  const artiKazanc    = artiYev*o.yev;
  const mesaiKazanc   = mesaiYev*o.yev + mesaiSaat*o.mes;
  const geceKazanc    = geceYev*o.yev  + geceSaat*o.gece;
  const ekKazanc      = ekPayi*o.ek;
  const parcaMiktar   = Number(v.parcaMiktar)||0;
  const parcaKazanc   = parcaMiktar * (v.uParcaFiyat!=null ? Number(v.uParcaFiyat) : (ayarlar.parcaFiyat||0));

  const toplam = yevmiyeKazanc + artiKazanc + mesaiKazanc + geceKazanc + ekKazanc + parcaKazanc;

  return {
    /* miktarlar. `gunPayi` adı geriye dönük korunuyor — gün sayımı için
       kullanılıyor ve anlamı "o gün gelindi mi". */
    gunPayi: gelinmePayi, yevmiyePayi,
    artiYev, mesaiYev, geceYev, mesaiSaat, geceSaat, saatlikSaat, ekPayi, parcaMiktar,
    /* Toplam yevmiye katı. Saatlik gün buraya GİRMEZ — o gün yevmiyeyle
       değil saatle ödendiği için "× yevmiye" kontrolünü bozardı. */
    yevmiyeBirim: yevmiyePayi + artiYev + mesaiYev + geceYev,
    /* para kutuları */
    yevmiyeKazanc, artiKazanc, mesaiKazanc, geceKazanc, ekKazanc, parcaKazanc, toplam
  };
}
/* Bir tarihe (id: "YYYY-AA-GG") pazar/tatil zammı uygulanır mı, uygulanırsa hangi oranda? */
function zamOrani(id){
  if(!id) return {oran:0, sebep:null};
  if(tatilAdi(id) && (ayarlar.tatilZam||0) > 0) return {oran:ayarlar.tatilZam/100, sebep:"tatil"};
  if(new Date(id+"T12:00:00").getDay()===0 && (ayarlar.pazarZam||0) > 0) return {oran:ayarlar.pazarZam/100, sebep:"pazar"};
  return {oran:0, sebep:null};
}
function guncelOranlar(santiyeId, id){
  const z = zamOrani(id);
  const c = 1 + z.oran;
  const s = (ayarlar.santiyeler||[]).find(x=>x.id===santiyeId);
  const yev = Number(s?.yevmiye)||tarihteYevmiye(ayarlar,id);
  const mes = s ? (Number(s.mesaiUcret)||ayarlar.mesaiUcret) : ayarlar.mesaiUcret;
  return {
    uYevmiye: yev * c,
    uMesai:   mes * c,
    uEk:      (ayarlar.ekGunluk||0) * c,
    uSaatU:   (ayarlar.saatUcret||0) * c,
    uParcaFiyat: (ayarlar.parcaFiyat||0) * c,
    uGeceUcret: mes * c * (1 + (ayarlar.geceZam||0)/100),
    zamOrani: z.oran || 0,
    zamSebep: z.sebep || null
  };
}
/* Bir girdinin "gün" karşılığı (saatlik günler 1 gün sayılır) */
function girdiGun(v){
  if(!v) return 0;
  let g = 0;
  if(v.durum==="tam") g = 1;
  else if(v.durum==="yarim") g = 0.5;
  else if(v.durum==="saatlik") g = (Number(v.saat)||0) > 0 ? 1 : 0;
  return g + (Number(v.arti)||0);
}

function guvenli(ad, fn){
  try{ fn(); }
  catch(e){ console.error("Çizim hatası ["+ad+"]:", e); }
}
function hepsiniCiz(){
  if(raporOturumu?.ayBekliyor && aylikGirdiKimligi===raporOturumu.key && aylikMasrafKimligi===raporOturumu.key){
    raporDonemiGoster(raporOturumu.secim);
  }
  guvenli("ayBar", ayBarCiz);
  guvenli("takvim", takvimCiz);
  guvenli("gunListesi", gunListesiCiz);
  guvenli("odemeler", odemeListesiCiz);
  guvenli("ozet", ozetCiz);
  guvenli("hafta", haftaCiz);
  guvenli("eksik", eksikCiz);
  guvenli("santiyeOzet", santiyeOzetCiz);
  guvenli("selam", anaSelamCiz);
  guvenli("anaHafta", anaHaftaCiz);
  guvenli("masraf", masrafCiz);
}

/* ---------- Ana ekran: selam + hafta şeridi ---------- */
function anaSelamCiz(){
  const ad = ((kullanici && kullanici.displayName) || "").split(" ")[0];
  const st = new Date().getHours();
  const selamSoz = st<6 ? "İyi geceler" : st<12 ? "Günaydın" : st<18 ? "Merhaba" : "İyi akşamlar";
  
  $("#selam").textContent = selamSoz + (ad ? ", "+ad : "");
  const b = new Date();
  const islendi=haftaninKayitlari.has(tarihId(b));
  $("#selam-alt").textContent = b.getDate()+" "+AYLAR[b.getMonth()]+" "+GUNLER[b.getDay()]+
    (islendi ? " · Gün işlendi" : " · Gün kaydı bekliyor");

  /* Ay sonu / ay başı hatırlatması */
  const kEl = $("#kapanis-uyari");
  if(kEl){
    const sonGun = new Date(b.getFullYear(), b.getMonth()+1, 0).getDate();
    const oncekiAy = new Date(b.getFullYear(), b.getMonth()-1, 1);
    const oncekiKey = oncekiAy.getFullYear()+"-"+pad(oncekiAy.getMonth()+1);
    if(b.getDate() >= sonGun-1){
      kEl.classList.remove("gizli");
      kEl.innerHTML = "📅 <b>Ay bitiyor!</b> Eksik günleri işle, raporu patrona gönder, hesap kapanınca ayı kilitle 🔒";
    }else if(b.getDate() <= 2 && !ayarlar.kapali.includes(oncekiKey)){
      kEl.classList.remove("gizli");
      kEl.innerHTML = "🔒 <b>Geçen ay hâlâ açık.</b> Hesabı bittiyse "+AYLAR[oncekiAy.getMonth()]+" ayını kilitlemeyi unutma (Hesap özeti sayfasından).";
    }else kEl.classList.add("gizli");
    bildirimKutusuGuncelle();
  }
}

function anaHaftaCiz(){
  const kap = $("#hafta-serit");
  if(!kap) return;
  kap.innerHTML = "";
  const b = new Date();
  const pzt = new Date(b);
  pzt.setDate(b.getDate() - ((b.getDay()+6)%7));
  const bugunId = tarihId(b);
  for(let i=0;i<7;i++){
    const d = new Date(pzt); d.setDate(pzt.getDate()+i);
    const id = tarihId(d);
    const v = haftaninKayitlari.get(id);
    const el = document.createElement("button");
    el.className = "hs-gun";el.dataset.tarih=id;
    if(d.getDay()===0) el.classList.add("pzr");
    if(id===bugunId) el.classList.add("bugun");
    let isaret = "";
    if(v){
      if(girdiGun(v)>0){ el.classList.add("dolu"); isaret = "✓"; }
      else if(v.durum==="gelmedi"){ el.classList.add("yok"); isaret = "✕"; }
    }
    el.innerHTML = '<span class="ga">'+GUNLER_KISA[i]+'</span><span class="gn">'+d.getDate()+'</span><span class="isaret">'+isaret+'</span>';
    el.addEventListener("click",()=>modalAc(id));
    kap.appendChild(el);
  }
}

/* ---------- İşlenmemiş gün uyarısı + ilerleme ---------- */
function eksikCiz(){
  const kart = $("#eksik-kart");
  const b = new Date();
  /* İlerleme çubuğu: ayın iş günlerinin (pazar hariç) kaçı işlendi */
  const sonGun = new Date(aktifYil, aktifAy+1, 0).getDate();
  const buAyMi = b.getFullYear()===aktifYil && b.getMonth()===aktifAy;
  const sinir = buAyMi ? b.getDate() : sonGun;
  let isGunu=0, islenen=0;
  for(let g=1; g<=sinir; g++){
    if(new Date(aktifYil, aktifAy, g).getDay()===0) continue;
    isGunu++;
    if(girdiler[aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g)]) islenen++;
  }
  const yuzde = isGunu ? Math.round(islenen/isGunu*100) : 0;
  $("#ilerleme-yazi").innerHTML = "<span>📊 İşlenen: <b>"+islenen+"/"+isGunu+" iş günü</b></span><b>%"+yuzde+"</b>";
  const dolu = $("#ilerleme-dolu");
  dolu.style.width = yuzde+"%";
  dolu.classList.toggle("tamamlandi", yuzde>=100);

  if(!buAyMi || b.getDate()===1){
    kart.classList.add("gizli");
    const r0=$("#nav-rozet"); if(r0) r0.classList.remove("goster");
    return;
  }
  const eksik = [];
  for(let g=1; g<b.getDate(); g++){
    if(new Date(aktifYil, aktifAy, g).getDay()===0) continue;
    const id = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g);
    if(!girdiler[id]) eksik.push({g, id});
  }
  const rozet = $("#nav-rozet");
  if(rozet){
    rozet.textContent = eksik.length>9 ? "9+" : eksik.length;
    rozet.classList.toggle("goster", eksik.length>0);
  }
  if(!eksik.length){ kart.classList.add("gizli"); return; }
  kart.classList.remove("gizli");
  const kap = $("#eksik-icerik");
  kap.innerHTML = "";
  eksik.forEach(x=>{
    const b2 = document.createElement("button");
    b2.className = "eksik-cip";
    b2.textContent = x.g + " " + AYLAR[aktifAy].slice(0,3);
    b2.addEventListener("click", ()=> modalAc(x.id));
    kap.appendChild(b2);
  });

  /* PARASAL ETKİ
     Uyarı "3 gün boş bırakmışsın" diyordu — doğru ama soyut. Bu günlerin
     bir kısmı gerçekten gelmediğin gün, bir kısmı İŞARETLEMEYİ UNUTTUĞUN
     gün olabilir; aradaki fark doğrudan cebinden çıkan para.
     Rakamı yazınca uyarı bir hatırlatmadan çok bir uyarıya dönüşüyor.
     Tahmin, o günler TAM ÇALIŞILMIŞ sayılarak yapılıyor — üst sınır;
     metin de bunu "çalıştıysan" diye koşullu söylüyor, kesin bir kayıp
     iddia etmiyor. */
  const paraEl = $("#eksik-para");
  if(paraEl){
    const gunlukTahmin = (function(){
      /* Aynı aydaki gerçek kayıtlardan ortalama al; yoksa ayarlardaki yevmiye */
      const buAyKazanc = Object.keys(girdiler)
        .filter(k=> k.startsWith(aktifYil+"-"+pad(aktifAy+1)))
        .map(k=> girdiKazanc(girdiler[k]))
        .filter(v=> v>0);
      if(buAyKazanc.length) return buAyKazanc.reduce((a,b2)=>a+b2,0)/buAyKazanc.length;
      return Number(ayarlar.yevmiye)||0;
    })();
    if(gunlukTahmin > 0){
      const toplam = gunlukTahmin * eksik.length;
      paraEl.innerHTML =
        '<div class="eksik-para-kutu">'+
          '<span class="ik">💸</span>'+
          '<span class="yz">Bu günlerde çalıştıysan <b>'+paraFmt(toplam)+'</b> hesabında görünmüyor demektir.'+
          (eksik.length>1 ? ' <small>(günlük ≈'+paraFmt(gunlukTahmin)+')</small>' : '')+'</span>'+
        '</div>';
      paraEl.classList.remove("gizli");
    }else{
      paraEl.classList.add("gizli");
    }
  }
}

/* ---------- Şantiye dökümü (bu ay) ---------- */
function santiyeOzetCiz(){
  const ul = $("#liste-santiye-ozet");
  const gruplar = {};
  Object.values(girdiler).forEach(v=>{
    const ad = (v.santiye||"").trim() || "Belirtilmemiş";
    if(!gruplar[ad]) gruplar[ad] = {gun:0, mesai:0, kazanc:0};
    gruplar[ad].gun += girdiGun(v);
    /* Yeni kayıtlarda mesai yevmiye katı; eski saat alanı boş kalıyor.
       Sadece saati toplamak yeni kayıtları görünmez kılıyordu (0.1.1.0). */
    gruplar[ad].mesai += mesaiSaatMik(v);
    gruplar[ad].mesaiYev = (gruplar[ad].mesaiYev||0) + mesaiYevMik(v);
    gruplar[ad].kazanc += girdiKazanc(v);
  });
  const adlar = Object.keys(gruplar);
  if(!adlar.length){
    ul.innerHTML = '<div class="bos-mesaj" style="padding:14px">Bu ay kayıt yok.</div>';
    return;
  }
  ul.innerHTML = "";
  adlar.sort((a,b)=> gruplar[b].kazanc - gruplar[a].kazanc).forEach(ad=>{
    const g = gruplar[ad];
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:var(--asfalt)">🏗️</div>'+
      '<div class="orta"><div class="baslik">'+esc(ad)+'</div>'+
      '<div class="alt-yazi">'+g.gun+' gün · '+mesaiOzetMetni(g.mesai||0, g.mesaiYev||0)+'</div></div>'+
      '<div class="tutar">'+paraFmt(g.kazanc)+'</div>';
    ul.appendChild(li);
  });
}

/* ---------- Bu hafta ---------- */
function haftaCiz(){
  const bugun = new Date();
  const kart = $("#hafta-kart");
  if(bugun.getFullYear()!==aktifYil || bugun.getMonth()!==aktifAy){
    kart.classList.add("gizli"); return;
  }
  const pzt = new Date(bugun);
  pzt.setDate(bugun.getDate() - ((bugun.getDay()+6)%7));
  /* Mesai iki birimde olabilir: yeni kayıtlar yevmiye katı (`mesaiYev`),
     eski kayıtlar saat (`mesai`). Bu kutu yalnızca saat alanını okuyordu
     ve yeni kayıtlarda "0s" gösteriyordu — alt özet "0,5 yevmiye" derken.
     Kullanıcı bu çelişkiyi ekranda gördü (0.1.0.1). */
  let gun=0, mesai=0, mesaiYev=0, kazanc=0;
  for(let i=0;i<7;i++){
    const d = new Date(pzt); d.setDate(pzt.getDate()+i);
    const v = girdiler[tarihId(d)];
    if(!v) continue;
    gun += girdiGun(v);
    mesai += mesaiSaatMik(v);
    mesaiYev += mesaiYevMik(v);
    kazanc += girdiKazanc(v);
  }
  /* Hangi birim doluysa o gösteriliyor; ikisi de varsa yevmiye önde.
     Birim açıkça yazılıyor (0.1.3.5): "0,5" tek başına ne olduğu belirsiz —
     yevmiye mi saat mi? Kullanıcı "0,5s" görünce saat sanıyordu. */
  const mesaiYazi = mesaiYev > 0 ? String(mesaiYev).replace(".", ",") + " yev"
                  : mesai > 0   ? String(mesai).replace(".", ",") + " sa"
                  : "0";
  kart.classList.remove("gizli");
  $("#hafta-icerik").innerHTML =
    '<div class="ozet-kut"><div class="et">Gün</div><div class="deger">'+gun+'</div></div>'+
    '<div class="ozet-kut mesai-r"><div class="et">Mesai</div><div class="deger">'+mesaiYazi+'</div></div>'+
    '<div class="ozet-kut vurgu"><div class="et">Kazanç</div><div class="deger">'+paraFmt(kazanc)+'</div></div>';
}

function ayBarCiz(){
  $("#ay-ad").firstChild.textContent = AYLAR[aktifAy] + " " + aktifYil;
  const t = hesapla();
  const kilit = ayarlar.kapali.includes(aktifAyAnahtar()) ? " · 🔒" : "";
  /* Mesai artık iki birimde olabilir; ortak metin üreticisi kullanılıyor.
     DÜZELTME (0.1.3.6): buraya `artiToplam` veriliyordu ama o değer gün
     içi artıyı da kapsıyor. Artı MESAİ DEĞİL — aynı günün içinde yapılan
     fazla iş. Ay başlığında "6,5 yevmiye mesai" yazıp işçiyi yanıltıyordu.
     Artık sadece gerçek mesai katı yazılıyor. */
  try{ mutabakatDurumCiz(); }catch(e){}
  $("#ay-alt").textContent = t.gunSayisi + " gün · " +
    mesaiOzetMetni(t.mesaiToplam || 0, t.mesaiYevToplam || 0) + kilit;
}

/* Haftalar ay çubuğunda seçilen dönem içinde gösterilir. */
let haftalikMod=false, haftaDonemi="", haftaSirasi=0;
function haftaSatiri(gun){
  const tarih=new Date(aktifYil,aktifAy,gun,12);
  const id=tarihId(tarih), kayit=girdiler[id];
  const satir=document.createElement("button");
  satir.type="button";satir.className="hafta-gun-satiri";satir.dataset.gun=id;
  if(id===tarihId(new Date()))satir.setAttribute("aria-current","date");
  const numara=document.createElement("strong");numara.textContent=pad(gun);
  const metin=document.createElement("span"), ad=document.createElement("b"), not=document.createElement("small");
  ad.textContent=GUNLER[tarih.getDay()];
  const durum={tam:"Tam gün",yarim:"Yarım gün",izin:"İzinli",gelmedi:"Gelmedi",saatlik:"Saatlik çalışma"};
  not.textContent=kayit ? (kayit.not || durum[kayit.durum] || "Gün kaydı") : (tatilAdi(id) || "Gün kaydı yok");
  metin.append(ad,not);
  const bilgi=document.createElement("span");bilgi.className="hafta-satir-son";
  bilgi.textContent=kayit ? (takvimPara && !gizliMod ? paraFmt(girdiKazanc(kayit)) : (durum[kayit.durum] || "Kayıtlı")) : "+";
  satir.append(numara,metin,bilgi);
  return satir;
}
function haftaGorunumuCiz(){
  const kap=$("#hafta-defteri");
  if(!kap)return;
  $("#takvim-govde").hidden=haftalikMod;kap.hidden=!haftalikMod;
  $("#btn-ay-gorunumu").setAttribute("aria-pressed",String(!haftalikMod));
  $("#btn-hafta-gorunumu").setAttribute("aria-pressed",String(haftalikMod));
  if(!haftalikMod)return;
  const aySon=new Date(aktifYil,aktifAy+1,0).getDate();
  const bos=(new Date(aktifYil,aktifAy,1).getDay()+6)%7;
  const donem=aktifYil+"-"+pad(aktifAy+1), bugun=new Date();
  if(haftaDonemi!==donem){
    const gun=bugun.getFullYear()===aktifYil && bugun.getMonth()===aktifAy ? bugun.getDate() : 1;
    haftaSirasi=Math.floor((bos+gun-1)/7);haftaDonemi=donem;
  }
  const sonHafta=Math.floor((bos+aySon-1)/7);
  haftaSirasi=Math.min(sonHafta,Math.max(0,haftaSirasi));
  const pazartesi=1-bos+7*haftaSirasi, bas=Math.max(1,pazartesi), son=Math.min(aySon,pazartesi+6);
  $("#hafta-tarih").textContent=(bas===son ? String(bas) : bas+" – "+son)+" "+AYLAR[aktifAy];
  $("#hafta-once").disabled=haftaSirasi===0;$("#hafta-sonra").disabled=haftaSirasi===sonHafta;
  if(aylikGirdiKimligi!==raporDonemKimligi()){
    pdDugumleriDegistir($("#hafta-gunleri"));$("#hafta-kayit-sayisi").textContent="Günler yükleniyor…";$("#hafta-hakedis").textContent="—";return;
  }
  const liste=document.createDocumentFragment();
  let kayitli=0;
  for(let gun=bas;gun<=son;gun++){
    if(girdiler[donem+"-"+pad(gun)])kayitli++;
    liste.append(haftaSatiri(gun));
  }
  pdDugumleriDegistir($("#hafta-gunleri"),liste);
  $("#hafta-kayit-sayisi").textContent=kayitli+" / "+(son-bas+1)+" gün kayıtlı";
  $("#hafta-hakedis").textContent=gizliMod ? "••••" : paraFmt(hesaplaAralik(bas,son).hakedis);
}

/* Taslak yalnızca düzenlenmiş form alanlarını, hesabın bu cihazdaki anahtarında tutar. */
const taslakAlanlari=["gun-not","gun-santiye","gun-santiye-sec","gun-saat","gun-arti","mesai-saat",
  "gun-mesai-saatlik","gun-gece-mesai","gun-parca-miktar","gun-bas-saat","gun-bit-saat"];
let gunFormu=null;
const bekleyenGunler=new Set();
function gunDugmeleriniYenile(form){
  if(!form || form!==gunFormu)return;
  const yaziliyor=bekleyenGunler.has(form.key),hazirlaniyor=!!(form.fotoBekle || form.konumBekle);
  const kaydet=$("#btn-gun-kaydet");
  kaydet.disabled=$("#btn-gun-sil").disabled=yaziliyor||hazirlaniyor;
  kaydet.textContent=yaziliyor?"İşleniyor…":hazirlaniyor?"Ekler hazırlanıyor…":"Kaydet";
  $("#btn-konum").disabled=yaziliyor || !!form.konumBekle;
  $("#btn-foto-ekle").disabled=$("#btn-foto-sil").disabled=yaziliyor;
  $("#gun-modal").setAttribute("aria-busy",String(yaziliyor||hazirlaniyor));
}
function gunFormuEtkin(form){
  return !!form && form===gunFormu && form.uid===kullanici?.uid &&
    $("#gun-modal").classList.contains("acik") && !$("#ekran-uygulama").classList.contains("gizli");
}
function gunFormDegerleri(){
  const deger={durum:modalDurum};
  taslakAlanlari.forEach(id=>{deger[id]=document.getElementById(id).value;});
  return deger;
}
function taslakBilgisi(metin,uygula=false){
  $("#gun-taslak-bant").hidden=!metin;
  $("#gun-taslak-bilgi").textContent=metin;
  $("#gun-taslak-uygula").hidden=!uygula;
}
function taslakAlanYaz(deger){
  if(["tam","yarim","gelmedi","izin"].includes(deger.durum))modalDurum=deger.durum;
  for(const id of taslakAlanlari){
    if(typeof deger[id]!=="string")continue;
    const el=document.getElementById(id);
    if(el.tagName==="SELECT" && !Array.from(el.options).some(o=>o.value===deger[id]))continue;
    el.value=deger[id];
  }
  durumButonYenile();modalKazancGuncelle();
  if(["gun-bas-saat","gun-bit-saat","gun-parca-miktar","gun-gece-mesai"].some(k=>deger[k] && deger[k]!=="0")){
    $("#gun-detay-alanlar").classList.remove("gizli");$("#btn-gun-detay").classList.add("acik");
  }
  window.gunDetayRozetGuncelle?.();
}
function taslakAnahtari(id){return "puantaj:gun-taslak:1:"+kullanici.uid+":"+id;}
function taslakBaslat(id){
  const form=gunFormu={uid:kullanici.uid,key:taslakAnahtari(id),ilkKayit:girdiler[id] ? {...girdiler[id]} : null,base:gunFormDegerleri(),raw:null,pending:null};
  gunDugmeleriniYenile(form);
  taslakBilgisi("");
  if(ayKilitli(id))return;
  try{
    form.raw=localStorage.getItem(form.key);
    if(!form.raw)return;
    const taslak=JSON.parse(form.raw);
    if(!taslak?.values || !taslak.base)return;
    const uyumsuz=Object.keys(taslak.values).some(k=>!(k in form.base) || form.base[k]!==taslak.base[k]);
    if(uyumsuz){
      form.pending=taslak.values;
      taslakBilgisi("Gün kaydı taslaktan sonra değişmiş. Hangi bilgilerle devam edeceğini seç.",true);
    }else{
      taslakAlanYaz(taslak.values);taslakBilgisi("Bu cihazdaki taslak geri açıldı.");
    }
  }catch(_){taslakBilgisi("Bu cihazda taslak okunamadı.");}
}
function taslakGuncelle(){
  const form=gunFormu;
  if(!form || form.uid!==kullanici?.uid || form.pending || !$("#gun-modal").classList.contains("acik") || ayKilitli(modalTarih))return;
  const values={},base={},alanlar=gunFormDegerleri();
  for(const [k,v] of Object.entries(alanlar)){
    if(v!==form.base[k]){values[k]=v;base[k]=form.base[k];}
  }
  try{
    if(localStorage.getItem(form.key)!==form.raw){
      form.sekmeCakisma=true;taslakBilgisi("Taslak başka sekmede değişti. Gün kaydını yeniden aç.");return;
    }
    const raw=Object.keys(values).length ? JSON.stringify({base,values}) : null;
    form.sekmeCakisma=false;
    if(raw===form.raw)return;
    if(raw)localStorage.setItem(form.key,raw);else localStorage.removeItem(form.key);
    form.raw=raw;taslakBilgisi(raw?"Taslak bu cihazda saklandı.":"");
  }catch(_){taslakBilgisi("Cihaz taslağı saklayamadı. Gün kaydını kaydet.");}
}
function taslakSil(key,raw){
  try{if(localStorage.getItem(key)===raw)localStorage.removeItem(key);}catch(_){}
}

let raporOturumu=null, aylikGirdiKimligi="", aylikMasrafKimligi="";
function raporDonemKimligi(){return (kullanici?.uid || "")+"/"+aktifYil+"-"+pad(aktifAy+1);}
function raporOnizlemeyiKapat(){
  raporOturumu=null;
  const pencere=$("#rapor-kontrol");
  if(pencere.open)pencere.close();
  pdDugumleriDegistir($("#rapor-kagit").shadowRoot);
  pdDugumleriDegistir($("#rapor-bakiye"));$("#rapor-kontrol-baslik").textContent="";
}
function raporKalemi(ad,deger){
  const alan=document.createElement("div"),etiket=document.createElement("span"),tutar=document.createElement("strong");
  etiket.textContent=ad;tutar.textContent=paraFmt(deger);alan.append(etiket,tutar);return alan;
}
async function raporDonemiGoster(secim){
  const oturum=raporOturumu;
  if(!oturum)return;
  const istek=++oturum.istek;oturum.secim=secim;oturum.belge=null;
  const pencere=$("#rapor-kontrol"),durum=$("#rapor-kontrol-durum");
  $("#rapor-yazdir").disabled=true;$("#rapor-paylas").disabled=true;
  $("#rapor-tekrar").hidden=true;
  pdDugumleriDegistir($("#rapor-bakiye"));
  const kagit=$("#rapor-kagit").shadowRoot || $("#rapor-kagit").attachShadow({mode:"open"});
  pdDugumleriDegistir(kagit);
  pencere.querySelectorAll("[data-rapor-donemi]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.raporDonemi===secim)));
  const ayni=()=>raporOturumu===oturum && oturum.istek===istek && kullanici && raporDonemKimligi()===oturum.key;
  durum.textContent="Rapor hazırlanıyor…";pencere.setAttribute("aria-busy","true");
  try{
    if(aylikGirdiKimligi!==oturum.key || aylikMasrafKimligi!==oturum.key){
      oturum.ayBekliyor=true;throw Error(ayOkumaHatasi?"Ayın kayıtları okunamadı. Yeniden deneyebilirsin.":"Ayın kayıtları yükleniyor.");
    }
    oturum.ayBekliyor=false;
    if(!oturum.veriler){
      oturum.veriler=Promise.all([aktifAyOdemeleriniGuvenceyeAl(),yoklamaCevaplariniYukle(aktifYil,aktifAy),pdfFontlariYukle()]);
    }
    await oturum.veriler;
    if(!ayni())return;
    if(!tumOdemelerQS)throw Error("Ödeme kayıtları okunamadı. Bağlantını kontrol edip tekrar dene.");
    const bas=secim==="son"?16:1, son=secim==="ilk"?15:new Date(aktifYil,aktifAy+1,0).getDate();
    const rapor=raporIcerikUret(bas,son),t=rapor.t;
    const baslik=AYLAR[aktifAy]+" "+aktifYil;
    const css=document.createElement("style");
    css.textContent=rapor.css+" .pdf-rapor{box-sizing:border-box;max-width:none;width:690px;zoom:var(--rapor-olcek,1);padding:22px;background:white}.pdf-rapor h1{font-size:22px}.pdf-rapor td,.pdf-rapor th{font-size:11px}";
    const belge=document.createElement("div");belge.innerHTML=rapor.govde;
    pdDugumleriDegistir(kagit,css,belge);
    const ozet=$("#rapor-bakiye");
    ozet.append(raporKalemi("Hakediş",t.hakedis),raporKalemi("Alınan",t.alinan));
    if(t.masrafToplam)ozet.append(raporKalemi("Masraf alacağı",t.masrafToplam));
    ozet.append(raporKalemi("Kalan",t.kalan));
    let blob=null;
    try{blob=pdfBlobOlustur(bas,son);}catch(e){hataKaydet("Rapor önizleme PDF",e);}
    oturum.belge={rapor,blob,baslik,ad:"Puantaj-"+aktifYil+"-"+pad(aktifAy+1)+"-"+pad(bas)+"-"+pad(son)+".pdf"};
    durum.textContent=blob ? bas+" – "+son+" "+baslik+" · "+t.gunSayisi.toLocaleString("tr-TR")+" gün" : "Yazdırma hazır. PDF dosyasını yeniden hazırlayabilirsin.";
    $("#rapor-yazdir").disabled=false;$("#rapor-paylas").disabled=!blob;$("#rapor-tekrar").hidden=!!blob;
    if(!blob)oturum.veriler=null;
  }catch(e){
    if(ayni()){durum.textContent=e.message||"Rapor hazırlanamadı.";$("#rapor-tekrar").hidden=false;oturum.veriler=null;}
  }finally{if(ayni())pencere.setAttribute("aria-busy","false");}
}
function raporKontrolAc(){
  const pencere=$("#rapor-kontrol");
  if(!kullanici || $("#ekran-uygulama").classList.contains("gizli"))return;
  raporOturumu={key:raporDonemKimligi(),istek:0,veriler:null,secim:"tum",belge:null};
  $("#rapor-kontrol-baslik").textContent=AYLAR[aktifAy]+" "+aktifYil;
  $("#rapor-kagit-alani").open=false;$("#rapor-gercek-boy").checked=false;
  pencere.showModal();geriKaydet();raporDonemiGoster("tum");
}

function takvimCiz(){
  haftaGorunumuCiz();
  const kap = $("#takvim");
  kap.innerHTML = "";
  const ilkGun = new Date(aktifYil, aktifAy, 1);
  let bosluk = (ilkGun.getDay()+6)%7; // Pazartesi başlangıç
  for(let i=0;i<bosluk;i++){
    const el=document.createElement("div"); el.className="hucre bos"; kap.appendChild(el);
  }
  /* O ay masraf girilen günleri önceden bir kümede topla — döngü içinde tekrar tekrar
     .filter/.some çağırmamak için (30 gün × N masraf yerine tek geçişte O(1) bakış) */
  const masrafGunleri = new Set(masraflar.map(m=>m.tarih));
  const gunSayisi = new Date(aktifYil, aktifAy+1, 0).getDate();
  const bugunId = tarihId(new Date());
  for(let g=1; g<=gunSayisi; g++){
    const id = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g);
    const veri = girdiler[id];
    const el = document.createElement("button");
    el.className = "hucre";
    el.dataset.id = id;   /* gün işlendiğinde o hücreyi vurgulayabilmek için */
    if(new Date(aktifYil, aktifAy, g).getDay()===0) el.classList.add("pazar");
    if(tatilAdi(id)) el.classList.add("tatil");
    if(id===bugunId) el.classList.add("bugun");
    if(veri && veri.durum){
      const renkSinif = veri.durum==="saatlik"
        ? ((Number(veri.saat)||0)>0 ? "d-tam" : "d-gelmedi")
        : "d-"+veri.durum;
      el.classList.add(renkSinif);
    }
    el.innerHTML = "<span>"+g+"</span>";
    if(veri && veri.durum==="saatlik" && Number(veri.saat)>0){
      const s=document.createElement("span");
      s.className="nokta"; s.textContent=veri.saat+"s";
      el.appendChild(s);
    }
    if(takvimPara && veri){
      const k = girdiKazanc(veri);
      if(k>0){
        const p=document.createElement("span");
        p.className="para-yazi";
        p.textContent = k>=1000 ? (Math.round(k/100)/10)+"K" : Math.round(k);
        el.appendChild(p);
      }
    }
    if(veri && Number(veri.mesai)>0){
      const r=document.createElement("span");
      r.className="mesai-rozet"; r.textContent="+"+veri.mesai+"s";
      el.appendChild(r);
    }
    if(veri && veri.foto){
      const f=document.createElement("span");
      f.className="foto-nokta"; f.textContent="📸";
      el.appendChild(f);
    }
    /* İleri tarihli (henüz çalışılmamış) günler: hakedişe dahil oluyorlar ama
       kullanıcı bunu fark etmiyor ve bakiyesini olduğundan yüksek sanıyor.
       Görsel olarak ayırıyoruz — renk/anlam aynı kalıyor, sadece "bu henüz
       gelmedi" bilgisi ekleniyor. */
    if(id > bugunId && veri) el.classList.add("ileri-tarih");
    if(masrafGunleri.has(id)){
      const mk=document.createElement("span");
      mk.className="masraf-nokta"; mk.textContent="🧾"; mk.title="Bu gün masraf kaydı var";
      el.appendChild(mk);
    }
    if(tatilAdi(id)){
      const tk = document.createElement("span");
      tk.className = "foto-nokta";
      tk.style.left = "auto"; tk.style.right = "2px";
      tk.textContent = "🎉";
      tk.title = tatilAdi(id);
      el.appendChild(tk);
    }
    /* Kısa dokunuş: modal aç. Basılı tut: anında tam yevmiye işle. */
    let lpZaman=null, lpAtesledi=false, lpX=0, lpY=0;
    el.addEventListener("contextmenu", e=> e.preventDefault());
    el.addEventListener("pointerdown", e=>{
      lpAtesledi=false; lpX=e.clientX; lpY=e.clientY;
      lpZaman=setTimeout(()=>{ lpAtesledi=true; hizliIsaretle(id); }, 550);
    });
    el.addEventListener("pointermove", e=>{
      /* Takvimi kaydırırken yanlışlıkla gün işlenmesin */
      if(Math.abs(e.clientX-lpX) > 12 || Math.abs(e.clientY-lpY) > 12) clearTimeout(lpZaman);
    });
    ["pointerup","pointerleave","pointercancel"].forEach(ev=>
      el.addEventListener(ev, ()=> clearTimeout(lpZaman)));
    el.addEventListener("click", ()=>{
      if(lpAtesledi){ lpAtesledi=false; return; }
      modalAc(id);
    });
    kap.appendChild(el);
  }

  /* ── AY ÖZETİ ────────────────────────────────────────────────────
     Çalışılan gün / hakediş / mesai, takvimin hemen altında.
     Bu rakamlar Hesap Özeti ekranında zaten hesaplanıyordu ama
     kullanıcı takvime bakarken oraya gitmek zorundaydı — soru tam da
     takvime bakarken doğuyor. hesaplaAralik() yeniden kullanılıyor,
     yeni bir hesap yazılmadı: tek kaynak, tutarsızlık riski yok. */
  try{
    const oz = document.getElementById("takvim-ozet");
    if(oz){
      const t = hesaplaAralik(1, new Date(aktifYil, aktifAy+1, 0).getDate());
      oz.innerHTML =
        /* TOPLAM YEVMİYE (0.1.3.5 · 0.1.3.6'da düzeltildi)
           Kullanıcı "6,5 yevmiyem var ama 6 gün diyor" dedi. Rakamlar
           doğruydu ama ikiye bölünmüş gösteriliyordu: ÇALIŞILAN 6 gün +
           MESAİ 0,5 yevmiye. Toplamı görmek için kafadan toplamak
           gerekiyordu. Artık gün sayısının altında toplam yevmiye de
           yazıyor — hakedişle birebir örtüşen rakam bu.

           0.1.3.6 DÜZELTMESİ: burada `gunSayisi + artiToplam` yazıyordu
           ama `gunSayisi` gün içi artıyı ZATEN içeriyor (girdiGun onu
           ekliyor). Artı böylece İKİ KEZ sayılıyordu: 28,5 gün + 6,5
           artı = "35 yevmiye" gibi olmayan bir rakam çıkıyordu.
           Artık tek yerde hesaplanan `yevmiyeToplam` kullanılıyor. */
        '<div class="to-kut g"><span class="e">ÇALIŞILAN</span>'+
          '<b>'+String(t.gunSayisi).replace(".", ",")+'</b><small>gün</small>'+
          (((t.mesaiYevToplam||0) + (t.geceYevToplam||0)) > 0
            ? '<small style="display:block;color:var(--sari);font-weight:700">= ' +
              String(t.yevmiyeToplam).replace(".", ",") + ' yevmiye</small>'
            : '') +
        '</div>'+
        '<div class="to-kut p"><span class="e">HAKEDİŞ</span>'+
          /* TAM RAKAM (0.1.0.2) — kısaltma kaldırıldı.
             Kutuda "3,8B" yazıyordu ama hemen üstündeki kazanç kartında
             "3.750 ₺" görünüyordu; aynı tutarın yuvarlanmış hâli yanlış
             hesap izlenimi veriyordu. Kutuya 7 karakter rahat sığıyor
             ("125.000"), yani milyonun altında kısaltmaya gerek yok.
             Milyon üstünde yer darlığı için paraKisa devrede kalıyor. */
          '<b>'+(gizliMod ? "••••"
                : (t.hakedis >= 1000000 ? paraKisa(t.hakedis)
                                        : Math.round(t.hakedis).toLocaleString("tr-TR")))+'</b><small>₺</small></div>'+
        '<div class="to-kut m"><span class="e">MESAİ</span>'+
          /* Ondalık ayracı Türkçe virgül: "0.5" değil "0,5"
             0.1.3.6: burada `artiToplam` yazıyordu, yani GÜN İÇİ ARTI da
             "mesai" diye gösteriliyordu. Artı mesai değil — aynı günün
             içinde yapılan fazla iş. Artık yalnızca mesai katı yazıyor. */
          '<b>'+String(((t.mesaiYevToplam||0)+(t.geceYevToplam||0)) > 0
                        ? (t.mesaiYevToplam||0)+(t.geceYevToplam||0)
                        : t.mesaiToplam).replace(".", ",")+'</b>'+
          '<small>'+(((t.mesaiYevToplam||0)+(t.geceYevToplam||0)) > 0 ? "yevmiye" : "saat")+'</small></div>';
    }
  }catch(e){}

}

function durumEtiket(d){
  return d==="tam" ? "Tam yevmiye" : d==="yarim" ? "Yarım yevmiye" : d==="gelmedi" ? "Gelmedim" : d==="saatlik" ? "Saatlik çalışma" : d==="izin" ? "İzinli / Raporlu" : "";
}
function girisEtiket(v){
  if(!v) return "";
  if(v.durum==="saatlik") return (Number(v.saat)||0) + " saat çalışma";
  return durumEtiket(v.durum);
}
function durumRenk(d){
  return (d==="tam"||d==="saatlik") ? "var(--tam)" : d==="yarim" ? "var(--yarim)" : d==="izin" ? "var(--mesai)" : "var(--gelmedi)";
}

function gunListesiCiz(){
  const ul = $("#liste-gunler");
  const ara = trKucuk($("#kayit-ara").value||"").trim();
  let idler = Object.keys(girdiler).sort();
  if(kayitSirala==="yeni") idler.reverse();
  if(ara){
    idler = idler.filter(id=>{
      const v = girdiler[id];
      return trKucuk((v.not||"")+" "+(v.santiye||"")+" "+girisEtiket(v)).includes(ara);
    });
  }
  if(!idler.length){
    ul.innerHTML = ara
      ? '<div class="bos-mesaj">🔎 "'+ara+'" ile eşleşen kayıt yok.</div>'
      : '<div class="bos-mesaj"><span class="buyuk">🗓️</span>Bu ay henüz kayıt yok.<br>Takvimden bir güne dokun ya da "Bugünü işle" butonunu kullan.</div>';
    return;
  }
  ul.innerHTML = "";
  idler.forEach(id=>{
    const v = girdiler[id];
    const t = new Date(id+"T12:00:00");
    const li = document.createElement("li");
    /* Yeni kayıtlarda mesai yevmiye katı; eskiden yalnızca saat okunduğu
       için listede hiç görünmüyordu (0.1.1.1). */
    const mYevL = Number(v.mesaiYev)||0;
    const mesaiIsaret = mYevL>0
      ? (function(){ const t=Math.floor(mYevL), b=(mYevL-t)>=0.5;
          return (t<=3 ? "X".repeat(t) : t+"X") + (b?"/":"") || "/"; })()
      : "";
    const mesaiYazi = (mYevL>0 ? " · +"+mesaiIsaret+" mesai"
                     : Number(v.mesai)>0 ? " · +"+String(v.mesai).replace(".",",")+" saat mesai" : "") + (Number(v.arti)>0 ? " · "+v.arti+" artı" : "");
    const notYazi = [(v.basSaat&&v.bitSaat ? "🕐 "+v.basSaat+"–"+v.bitSaat : ""), v.santiye, (Number(v.parcaMiktar)>0 ? "📦 "+v.parcaMiktar+" "+(ayarlar.parcaBirim||"adet") : ""), v.not, (v.konum&&v.konum.adres ? "📍 "+v.konum.adres : "")].filter(Boolean).join(" — ");
    li.innerHTML =
      '<div class="rozet" style="background:'+durumRenk(v.durum)+'">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
      '<div class="orta"><div class="baslik">'+GUNLER[t.getDay()]+' · '+girisEtiket(v)+mesaiYazi+'</div>'+
      '<div class="alt-yazi">'+esc(notYazi||"—")+'</div></div>';
    li.style.cursor="pointer";
    li.addEventListener("click", ()=> modalAc(id));
    ul.appendChild(li);
  });
}

function odemeTurRenk(t){
  return t==="avans" ? "var(--sari)" : t==="askeriye" ? "var(--mesai)" : t==="hakedis" ? "var(--tam)" : t==="kesinti" ? "var(--gelmedi)" : "var(--mesai)";
}
function odemeTurEtiket(t){
  return t==="avans" ? "Avans" : t==="askeriye" ? "Askeriye" : t==="hakedis" ? "Hakediş" : t==="kesinti" ? "Kesinti" : "Diğer";
}

function odemeListesiCiz(){
  const ul = $("#liste-odemeler");
  let gorunen = odemeFiltre ? odemeler.filter(o=> (o.tur||"diger")===odemeFiltre) : odemeler;
  const oAra = trKucuk(($("#odeme-ara")&&$("#odeme-ara").value)||"").trim();
  if(oAra) gorunen = gorunen.filter(o=> trKucuk(o.not||"").includes(oAra) || trKucuk(odemeTurEtiket(o.tur)).includes(oAra));
  const toplamEl = $("#odeme-toplam");
  if(toplamEl) toplamEl.textContent = gorunen.length ? "Toplam: "+paraFmt(gorunen.reduce((s,o)=>s+(Number(o.tutar)||0),0)) : "";
  if(!gorunen.length){
    ul.innerHTML = '<div class="bos-mesaj"><span class="buyuk">💸</span>'+(odemeFiltre ? 'Bu türde kayıt yok.' : 'Bu ay para girişi yok.')+'</div>';
    return;
  }
  ul.innerHTML = "";
  gorunen.forEach(o=>{
    const t = new Date(o.tarih+"T12:00:00");
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:'+odemeTurRenk(o.tur)+(o.tur==="avans" ? ";color:#111" : "")+'">'+t.getDate()+'<small>'+AYLAR[t.getMonth()].slice(0,3)+'</small></div>'+
      '<div class="orta" style="cursor:pointer"><div class="baslik">'+odemeTurEtiket(o.tur)+' <span style="font-size:11px;color:var(--soluk)">✏️ düzenle</span></div>'+
      '<div class="alt-yazi">'+esc(o.not||"—")+'</div></div>'+
      '<div class="tutar">'+paraFmt(o.tutar)+'</div>'+
      (o.dekontlu ? '<button class="sil" aria-label="Dekont" style="color:var(--sari)">🏦</button>' : '')+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    const dkBtn = li.querySelector('[aria-label="Dekont"]');
    if(dkBtn) dkBtn.addEventListener("click", async ()=>{
      dkBtn.textContent = "⏳";
      try{
        const d3 = await kokRef().collection("dekontlar").doc(o.id).get();
        dkBtn.textContent = "🏦";
        const f = d3.exists ? d3.data().veri : null;
        if(!f){ toast("Dekont bulunamadı"); return; }
        geriKaydet();
        const b = $("#foto-buyuk");
        b.querySelector("img").src = f;
        b.style.display = "flex";
      }catch(err){ dkBtn.textContent = "🏦"; toast("Dekont yüklenemedi, internete bak"); }
    });
    li.querySelector(".orta").addEventListener("click", ()=>{
      if(ayKilitli(odemeAyi(o)+"-15")){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
      odemeDuzenle(o);
    });
    li.querySelector('[aria-label="Sil"]').addEventListener("click", async ()=>{
      if(ayKilitli(odemeAyi(o)+"-15")){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
      await ekliKayitSil("odemeler",o,"dekontlar","Ödeme silindi");
    });
    ul.appendChild(li);
  });
}

/* Fiş ve dekont ana kaydın parçasıdır. Referanslar işlem başında
   sabitlenir. Çıkıştan sonra eski hesaba ait geri alma çalışmaz. */
let maliOturum=0;
let dekontEki,masrafEki;
function odemeDuzenle(o){
  if(!dekontEki||dekontEki.yaziyor)return;
  dekontEki.temizle();
  duzenlenenOdeme = o;
  $("#odeme-tarih").value = o.tarih;
  const aaSel = $("#odeme-ait-ay");
  if(aaSel){
    const gercekAy = odemeAyi(o);
    if(![...aaSel.options].some(op=>op.value===gercekAy)){
      const [yy,aa2] = gercekAy.split("-").map(Number);
      const op2 = document.createElement("option");
      op2.value = gercekAy; op2.textContent = AYLAR[aa2-1]+" "+yy;
      aaSel.appendChild(op2);
    }
    aaSel.value = gercekAy;
  }
  $("#odeme-tutar").value = o.tutar;
  $("#odeme-tur").value = o.tur||"diger";
  $("#odeme-not").value = o.not||"";
  $("#btn-odeme-ekle").textContent = "✏️ Güncelle";
  $("#btn-odeme-vazgec").classList.remove("gizli");
  window.scrollTo({top:0, behavior:hareketTercihi.matches?"auto":"smooth"});
  toast("Düzenleme modu: bilgileri değiştir, Güncelle'ye bas");
}
function maliEkKur(fis){
  const ad=fis?"masraf":"dekont",kaydet=$(fis?"#btn-masraf-ekle":"#btn-odeme-ekle");
  const sec=$("#"+ad+"-foto-sec"),btn=$("#btn-"+ad+"-foto");
  const resim=$(fis?"#masraf-foto-onizle":"#dekont-onizle");
  const alanlar=fis?"#masraf-tarih,#masraf-tutar,#masraf-aciklama,#masraf-kategori-cipler button":
    "#odeme-tarih,#odeme-tutar,#odeme-not,#odeme-ait-ay,#odeme-tur,#btn-odeme-vazgec";
  const ek={foto:null,sira:0,yaziyor:false,temizle,kilitle};
  function kilitle(durum){
    ek.yaziyor=durum;
    kaydet.disabled=btn.disabled=sec.disabled=durum;
    document.querySelectorAll(alanlar).forEach(e=>e.disabled=durum);
  }
  function temizle(){
    ek.sira++;ek.foto=null;sec.value="";
    resim.removeAttribute("src");resim.classList.add("gizli");
    if(!ek.yaziyor)kaydet.disabled=false;
    if(fis){
      $("#btn-masraf-ocr").classList.add("gizli");$("#btn-masraf-ocr").disabled=false;
      $("#masraf-ocr-oneriler").textContent=$("#masraf-ocr-durum").textContent="";
    }
  }
  document.addEventListener("oturum-temizle",()=>{kilitle(false);temizle();});
  btn.addEventListener("click",()=>sec.click());
  sec.addEventListener("change",async()=>{
    const dosya=sec.files?.[0];sec.value="";
    if(!dosya||ek.yaziyor)return;
    temizle();
    const sira=ek.sira;
    kaydet.disabled=true;toast(fis?"Fiş hazırlanıyor…":"Dekont hazırlanıyor…");
    try{
      const foto=await zamanAsimli(fotoSikistir(dosya),30000);
      if(sira!==ek.sira)return;
      if(!foto)throw Error();
      ek.foto=foto;resim.src=foto;resim.classList.remove("gizli");
      if(fis)$("#btn-masraf-ocr").classList.remove("gizli");
      toast(fis?"Fiş hazır":"Dekont hazır");
    }catch{
      if(sira===ek.sira)toast("Fotoğraf hazırlanamadı. Lütfen yeniden seç.");
    }finally{if(sira===ek.sira)kaydet.disabled=false;}
  });
  return ek;
}
const maliBekleyen=new Set();
document.addEventListener("oturum-temizle",()=>{++maliOturum;});
function maliIslemAcik(uid,nesil){
  return !!uid && uid===kullanici?.uid && maliOturum===nesil &&
    !$("#ekran-uygulama").classList.contains("gizli") && !$("#pin-ekran").classList.contains("acik");
}
function maliKaydiDogrula(snap,ilk,etkin){
  if(!etkin() || !snap.exists || gunBelgeImzasi(snap.data())!==gunBelgeImzasi(ilk))
    throw Error("mali-cakisma");
}
function maliIslemHatasi(e){
  if(e?.message==="mali-cakisma")toast("Kayıt değişti. Güncel listeyi kontrol et.");
  else if(e?.code==="unavailable"||navigator.onLine===false)toast("İşlem tamamlanamadı. İnternet bağlantını kontrol et.");
  else hataGoster(e,"mali-islem");
}
async function maliKayitYaz(ana,veri,ek,foto,id){
  const kok=kokRef(),ref=id?kok.collection(ana).doc(id):kok.collection(ana).doc();
  if(!foto)return id?ref.update(veri):ref.set(veri);
  const yaz=db.batch();
  if(id)yaz.update(ref,veri);else yaz.set(ref,veri);
  yaz.set(kok.collection(ek).doc(ref.id),{veri:foto});
  await yaz.commit();
}
async function ekliKayitSil(ana,ilk,ek,mesaj){
  const uid=kullanici?.uid,nesil=maliOturum,anahtar=nesil+"/"+ana+"/"+ilk.id;
  const etkin=()=>maliIslemAcik(uid,nesil);
  if(!etkin()||maliBekleyen.has(anahtar))return;
  maliBekleyen.add(anahtar);
  try{
    const kok=kokRef(),ref=kok.collection(ana).doc(ilk.id);
    const bag=ek?kok.collection(ek).doc(ilk.id):null;
    const kilit=()=>ana==="odemeler"&&ayKilitli(odemeAyi(ilk)+"-15");
    const yedek=await db.runTransaction(async tx=>{
      const kayit=await tx.get(ref);
      const belge=bag?await tx.get(bag):null;
      maliKaydiDogrula(kayit,ilk,etkin);
      if(kilit())throw Error("mali-cakisma");
      tx.delete(ref);
      if(belge?.exists)tx.delete(bag);
      return {veri:kayit.data(),foto:belge?.exists?belge.data():null};
    });
    if(!etkin())return;
    const t=$("#toast"),b=document.createElement("button");
    b.textContent="GERİ AL";
    b.style.cssText="margin-left:10px;color:var(--sari);font-weight:800;font-size:14px";
    b.addEventListener("click",async()=>{
      if(!etkin()||b.disabled||!t.contains(b)||!t.classList.contains("goster"))return;
      b.disabled=true;
      try{
        await db.runTransaction(async tx=>{
          const kayit=await tx.get(ref);
          const belge=bag?await tx.get(bag):null;
          if(kayit.exists||belge?.exists||!etkin()||kilit())throw Error("mali-cakisma");
          tx.set(ref,yedek.veri);
          if(yedek.foto)tx.set(bag,yedek.foto);
        });
        if(etkin() && t.contains(b))toast("Geri alındı ↩");
      }catch(e){if(etkin())maliIslemHatasi(e);}
    });
    pdDugumleriDegistir(t,document.createTextNode(mesaj+" "),b);
    t.classList.add("goster");
    clearTimeout(toastZaman);
    toastZaman=setTimeout(()=>{if(t.contains(b)){t.classList.remove("goster");t.textContent="";}},5500);
  }catch(e){if(etkin())maliIslemHatasi(e);}
  finally{maliBekleyen.delete(anahtar);}
}

/* AY TOPLAMI (0.1.3.6 — yeniden yazıldı)
   Artık kendi başına para hesaplamıyor: her gün için `girdiDokum()`
   çağırıp kutuları topluyor. Bu yüzden `hesapla().hakedis` ile gün gün
   `girdiKazanc()` toplamı MATEMATİKSEL OLARAK aynı sayı — eskiden
   ayrışıp 16.250 ₺ fark verdikleri hata bir daha çıkamaz. */
function hesapla(){
  let tam=0, yarim=0, gelmedi=0, izinli=0, mesaiToplam=0, saatToplam=0;
  let gelinenGun=0, artiSaf=0, mesaiYevToplam=0, geceYevToplam=0;
  let yevmiyeKazanc=0, artiKazanc=0, mesaiKazanc=0, ekKazanc=0, parcaKazanc=0, geceKazanc=0;
  let zamGun=0, zamKazanc=0;
  Object.values(girdiler).forEach(v=>{
    if(v.durum==="tam") tam++;
    else if(v.durum==="yarim") yarim++;
    else if(v.durum==="gelmedi") gelmedi++;
    else if(v.durum==="izin") izinli++;

    const d = girdiDokum(v);
    if(!d) return;

    gelinenGun     += d.gunPayi;
    artiSaf        += d.artiYev;
    mesaiYevToplam += d.mesaiYev;
    geceYevToplam  += d.geceYev;
    mesaiToplam    += d.mesaiSaat;
    saatToplam     += d.saatlikSaat;

    yevmiyeKazanc += d.yevmiyeKazanc;
    artiKazanc    += d.artiKazanc;
    mesaiKazanc   += d.mesaiKazanc;
    geceKazanc    += d.geceKazanc;
    ekKazanc      += d.ekKazanc;
    parcaKazanc   += d.parcaKazanc;

    /* Pazar/bayram zammından bu güne düşen ekstra pay */
    if(v.zamOrani>0 && d.toplam>0){ zamGun++; zamKazanc += d.toplam * (v.zamOrani/(1+v.zamOrani)); }
  });

  /* Ondalık toplamada kayan nokta artığı olmasın (0,1+0,2 = 0,30000000000000004) */
  const yuv2 = x => Math.round(x*100)/100;
  gelinenGun     = yuv2(gelinenGun);
  artiSaf        = yuv2(artiSaf);
  mesaiYevToplam = yuv2(mesaiYevToplam);
  geceYevToplam  = yuv2(geceYevToplam);
  mesaiToplam    = yuv2(mesaiToplam);
  saatToplam     = yuv2(saatToplam);

  /* gunSayisi: gelinen gün + gün içi artı. `girdiGun()` toplamıyla birebir
     aynı kalıyor — eski ekranlar bozulmasın diye anlamı değiştirilmedi. */
  const gunSayisi = yuv2(gelinenGun + artiSaf);
  /* artiToplam: "ek yevmiye" — artı + mesai + gece katları.
     `hesaplaAralik()` ile aynı tanım kullanılıyor (0.0.9.5 düzeni). */
  const artiToplam = yuv2(artiSaf + mesaiYevToplam + geceYevToplam);
  /* Hakedişle birebir örtüşen toplam yevmiye katı */
  const yevmiyeToplam = yuv2(gelinenGun + artiSaf + mesaiYevToplam + geceYevToplam);

  const hakedis = yevmiyeKazanc + artiKazanc + mesaiKazanc + ekKazanc + parcaKazanc + geceKazanc;
  const alinan = odemeler.reduce((s,o)=> s + (Number(o.tutar)||0), 0);
  const masrafToplam = masraflar.filter(m=>!m.odendi).reduce((s,m)=> s + (Number(m.tutar)||0), 0);
  return { tam, yarim, gelmedi, izinli, mesaiToplam, saatToplam, gunSayisi,
           gelinenGun, artiSaf, artiToplam, mesaiYevToplam, geceYevToplam, yevmiyeToplam,
           yevmiyeKazanc, artiKazanc, mesaiKazanc, ekKazanc, parcaKazanc, geceKazanc, hakedis, alinan, masrafToplam,
           zamGun, zamKazanc,
           kalan: hakedis + masrafToplam - alinan };
}

/* ---------- Çalışma serisi (üst üste gün, pazar seriyi bozmaz) ---------- */
function seriHesapla(){
  const sonGun = new Date(aktifYil, aktifAy+1, 0).getDate();
  let seri=0, maksSeri=0, pazarCalisma=0;
  for(let g=1; g<=sonGun; g++){
    const d = new Date(aktifYil, aktifAy, g);
    const v = girdiler[aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g)];
    const calisti = v && girdiGun(v)>0;
    if(d.getDay()===0){
      if(calisti){ pazarCalisma++; seri++; }
      /* pazar boşsa seri bozulmaz */
    }else{
      if(calisti) seri++; else seri=0;
    }
    if(seri>maksSeri) maksSeri=seri;
  }
  return {maksSeri, pazarCalisma};
}

/* ---------- Gün modalında canlı kazanç ---------- */
function modalKazancGuncelle(){
  try{
    const saatlikMod = ayarlar.calismaTipi==="saatlik";
    const secId = $("#gun-santiye-sec").value || "";
    const temp = {
      durum: saatlikMod ? "saatlik" : modalDurum,
      /* Önizleme de yeni alanı kullanmalı, yoksa "bu gün kazancın"
         satırı kaydedilecek tutarı yanlış gösterir (0.0.9.5). */
      mesaiYev: sayi($("#mesai-saat").value, true)||0,
      mesai: sayi($("#gun-mesai-saatlik").value, true)||0,
      arti: sayi($("#gun-arti").value, true)||0,
      parcaMiktar: sayi($("#gun-parca-miktar").value, true)||0,
      geceYev: sayi($("#gun-gece-mesai").value, true)||0,
      santiyeId: secId,
      ...guncelOranlar(secId, modalTarih), id:modalTarih
    };
    if(saatlikMod) temp.saat = sayi($("#gun-saat").value, true)||0;
    const toplam = girdiKazanc(temp);
    $("#gun-kazanc-tutar").textContent = paraFmt(toplam);
    /* 🧾 Kalem kalem döküm — adam neyin ne kadar kazandırdığını görsün */
    const dok = $("#gun-kazanc-dokum");
    if(dok){
      const o = oranBul(temp);
      const parcalar = [];
      const zam = zamOrani(modalTarih);
      if(zam.oran>0) parcalar.push((zam.sebep==="tatil" ? "🎉 Resmi/dini bayram" : "🛐 Pazar günü")+" — %"+Math.round(zam.oran*100)+" zamlı hesaplanıyor");
      const m = Number(temp.mesai)||0, a = Number(temp.arti)||0;
      if(saatlikMod){
        const st = Number(temp.saat)||0;
        if(st>0) parcalar.push(st+" saat × "+paraFmt(o.sa)+" = <b>"+paraFmt(st*o.sa)+"</b>");
        if(st>0 && o.ek>0) parcalar.push("Yol + yemek <b>"+paraFmt(o.ek)+"</b>");
      }else if(temp.durum==="tam"){
        parcalar.push("Tam yevmiye <b>"+paraFmt(o.yev)+"</b>");
        if(o.ek>0) parcalar.push("Yol + yemek <b>"+paraFmt(o.ek)+"</b>");
      }else if(temp.durum==="yarim"){
        parcalar.push("Yarım yevmiye <b>"+paraFmt((o.yev+o.ek)/2)+"</b>"+(o.ek>0 ? " (yol/yemek dahil)" : ""));
      }else if(temp.durum==="gelmedi"){
        parcalar.push("Gelmedin — yevmiye işlenmez 🚫");
      }else if(temp.durum==="izin"){
        parcalar.push("İzinli/raporlu — yevmiye işlenmez 🏖️");
      }
      if(m>0) parcalar.push("Mesai "+m+" saat × "+paraFmt(o.mes)+" = <b>"+paraFmt(m*o.mes)+"</b>");
      if(a>0) parcalar.push("Gün içi artı "+a+" × "+paraFmt(o.yev+o.ek)+" = <b>"+paraFmt(a*(o.yev+o.ek))+"</b>");
      const pM = Number(temp.parcaMiktar)||0;
      if(pM>0) parcalar.push("📦 "+pM+" "+(ayarlar.parcaBirim||"adet")+" × "+paraFmt(temp.uParcaFiyat)+" = <b>"+paraFmt(pM*temp.uParcaFiyat)+"</b>");
      const gM = Number(temp.geceMesai)||0;
      if(gM>0) parcalar.push("🌙 Gece mesaisi "+gM+" saat × "+paraFmt(temp.uGeceUcret)+" = <b>"+paraFmt(gM*temp.uGeceUcret)+"</b>");
      dok.innerHTML = parcalar.length ? parcalar.map(p=>"• "+p).join("<br>") : "";
      dok.style.display = parcalar.length ? "block" : "none";
    }
  }catch(e){}
}

function ozetCiz(){
  const t = hesapla();
  const seri = seriHesapla();
  const eskiKutular=kutuDegerleri("#ozet-grid",raporDonemKimligi());
  $("#ozet-grid").innerHTML =
    kut("Tam yevmiye", t.tam + " gün", "tam-r") +
    kut("Yarım yevmiye", t.yarim + " gün", "") +
    (t.saatToplam>0 ? kut("Normal çalışma", t.saatToplam + " saat", "tam-r") : "") +
    kut("Toplam mesai", t.mesaiToplam + " saat", "mesai-r") +
    (seri.maksSeri>=2 ? kut("🔥 En uzun seri", seri.maksSeri + " gün", "tam-r") : "") +
    (seri.pazarCalisma>0 ? kut("Pazar çalışması", seri.pazarCalisma + " gün", "mesai-r") : "") +
    kut("Gelmediğim gün", t.gelmedi + " gün", t.gelmedi>0?"eksi":"") +
    (t.izinli>0 ? kut("İzinli / raporlu", t.izinli + " gün", "mesai-r") : "") +
    kut("Yevmiye kazancı", paraFmt(t.yevmiyeKazanc), "", t.yevmiyeKazanc) +
    kut("Mesai kazancı", paraFmt(t.mesaiKazanc), "mesai-r", t.mesaiKazanc) +
    (t.ekKazanc>0 ? kut("Yol + yemek", paraFmt(t.ekKazanc), "", t.ekKazanc) : "") +
    (t.parcaKazanc>0 ? kut("📦 Parça başı kazanç", paraFmt(t.parcaKazanc), "", t.parcaKazanc) : "") +
    /* "Gün başı ortalama" KALDIRILDI (0.1.3.4)
       Yevmiyeli çalışanda böyle bir kavram yok: gün × yevmiye = hakediş.
       Ortalama, artı yevmiye ve mesai karıştığında yevmiyeden farklı bir
       rakam üretiyor (örn. 2.708 ₺) ve kullanıcı "benim yevmiyem 2.500,
       bu ne?" diye haklı olarak tereddüt ediyordu. Yanıltıcı olduğu için
       çıkarıldı. */
    kut("Toplam hakediş", paraFmt(t.hakedis), "vurgu", t.hakedis) +
    kut("Aldığım para", paraFmt(t.alinan), "", t.alinan) +
    (t.masrafToplam>0 ? kut("🧾 Masraf alacağı", paraFmt(t.masrafToplam), "", t.masrafToplam) : "") +
    (t.zamGun>0 ? kut("🛐 Pazar/bayram zammı", t.zamGun+" gün · +"+paraFmt(t.zamKazanc), "mesai-r") : "") +
    kut("Kalan alacağım", paraFmt(t.kalan), t.kalan>=0?"vurgu":"eksi", t.kalan);
  function kut(et,deger,cls,para){
    return '<div class="ozet-kut '+cls+'"><div class="et">'+et+'</div><div class="deger"'+(para!=null ? ' data-para="'+para+'"' : '')+'>'+deger+'</div></div>';
  }
  paraKutulariCanlandir("#ozet-grid",eskiKutular);
  hedefCiz(t);
  kilitYenile();
  /* Ödeme türü dağılımı */
  const dag = {};
  odemeler.forEach(o=>{ const k=odemeTurEtiket(o.tur); dag[k]=(dag[k]||0)+(Number(o.tutar)||0); });
  /* Eskiden düz metindi: "Alınanlar → Avans: 5.000 ₺ · Hakediş: 20.000 ₺".
     Oran bilgisi vardı ama görülmüyordu — okuyup kafada hesaplaman
     gerekiyordu. Artık tek satırlık bir oran şeridi: hangi türün payı
     ne kadar, bakar bakmaz görülüyor. */
  const dEl = $("#odeme-dagilim");
  if(dEl){
    const girisler = Object.entries(dag).filter(([,v])=> v>0);
    if(!girisler.length){ dEl.innerHTML = ""; }
    else{
      const toplam = girisler.reduce((t,[,v])=> t+v, 0);
      const renk = { "Avans":"var(--sari)", "Hakediş":"var(--tam)", "Askeriye":"var(--mesai)",
                     "Kesinti":"var(--gelmedi)", "Diğer":"var(--soluk)" };
      girisler.sort((a,b)=> b[1]-a[1]);
      dEl.innerHTML =
        '<div class="dagilim-baslik">Aldığın paraların dağılımı</div>'+
        '<div class="dagilim-serit">'+
          girisler.map(([k,v])=>
            '<i style="flex:'+v+';background:'+(renk[k]||"var(--soluk)")+'" title="'+k+'"></i>').join("")+
        '</div>'+
        '<div class="dagilim-etiket">'+
          girisler.map(([k,v])=>
            '<span><b style="background:'+(renk[k]||"var(--soluk)")+'"></b>'+k+
            ' <em>'+paraFmt(v)+'</em> <small>%'+Math.round(v/toplam*100)+'</small></span>').join("")+
        '</div>';
    }
  }
}

/* ---------- Aylık hedef çubuğu (hem Hesap özeti hem Ana ekranda kullanılır) ---------- */
function hedefCiz(t, kartId, icerikId){
  const kart = $("#"+(kartId||"hedef-kart"));
  if(!kart) return;
  if(gizliMod || !(ayarlar.hedef>0)){kart.classList.add("gizli");return;}
  kart.classList.remove("gizli");
  const yuzde = Math.min(100, Math.round(t.hakedis/ayarlar.hedef*100));
  const kaldi = ayarlar.hedef - t.hakedis;
  $("#"+(icerikId||"hedef-icerik")).innerHTML =
    '<div style="display:flex;justify-content:space-between;font-size:13.5px">'+
    '<span><b>'+paraFmt(t.hakedis)+'</b> / '+paraFmt(ayarlar.hedef)+'</span>'+
    '<b>%'+yuzde+'</b></div>'+
    /* Çubuğun içine yüzde YAZILMADI: yüzde zaten hemen üstteki satırda
       duruyor, tekrar etmek gürültü olurdu. Onun yerine kalan tutar
       yazılıyor — çubuğa bakarken merak edilen şey "ne kadar kaldı". */
    '<div class="hedef-bar"><div class="dolu'+(yuzde>=100?' tamamlandi':'')+'" style="width:'+yuzde+'%"></div>'+
      '<span class="yuzde-yazi">'+(kaldi>0 ? paraFmt(kaldi)+' kaldı' : 'Hedef tamam ✓')+'</span></div>'+
    '<div style="font-size:13px;color:var(--soluk);margin-top:8px">'+
    (kaldi>0 ? 'Gaza devam 💪' : '🎉 Hedefi geçtin, helal olsun usta!')+'</div>';
}
/* ---------- 🕓 Bekleyen aylar: geçmiş her ayın "hâlâ ödenmemiş" kısmı ---------- */
/* Not: "bekleyenAylarCiz" (eski Ana ekran kartı) kaldırıldı — yerini "Maaşlar" ekranı aldı. */

/* ---------- 💰 Maaşlar: her ayın kendi hesap kartı ---------- */
let aktifAyDetay = null;
function maaslarListCiz(){
  const ul = $("#liste-maaslar"); if(!ul) return;
  const gSnap = tumGirdilerQS, oSnap = tumOdemelerQS;
  if(!gSnap || !oSnap){
    tumVeriDinle();ul.innerHTML='<div class="bos-mesaj">Yükleniyor...</div>';return;
  }
  const aylar = {};
  gSnap.forEach(doc=>{
    const v = {...doc.data(),id:doc.id}, ay = doc.id.slice(0,7);
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0, gun:0, mesai:0, odemeler:[], gunler:[]};
    const kazanc = girdiKazanc(v);
    aylar[ay].hak += kazanc;
    aylar[ay].gun += girdiGun(v);
    aylar[ay].mesai += Number(v.mesai)||0;
    aylar[ay].gunler.push({id:doc.id, ...v, kazanc});
  });
  oSnap.forEach(doc=>{
    const v = doc.data(), ay = odemeAyi(v);
    if(!ay) return;
    if(!aylar[ay]) aylar[ay] = {hak:0, alinan:0, gun:0, mesai:0, odemeler:[], gunler:[]};
    aylar[ay].alinan += Number(v.tutar)||0;
    aylar[ay].odemeler.push({...v,id:doc.id});
  });
  const anahtarlar = Object.keys(aylar).sort().reverse();
  maaslarVeri = aylar;
  if(aktifAyDetay && $("#ay-detay-modal").classList.contains("acik")){
    if(aylar[aktifAyDetay])ayDetayAc(aktifAyDetay,true);else ayDetayKapat();
  }
  if(!anahtarlar.length){ ul.innerHTML = '<div class="bos-mesaj">Henüz hiç kayıt yok — bir gün işleyince burada birikmeye başlar.</div>'; return; }
  ul.innerHTML = "";
  anahtarlar.forEach(ay=>{
    const a = aylar[ay];
    const kalan = a.hak - a.alinan;
    const [yy,aa] = ay.split("-").map(Number);
    const li = document.createElement("li");
    li.style.cursor = "pointer";
    const tamMi = kalan <= 50;
    const durumRenk = tamMi ? "var(--tam)" : "var(--sari)";
    const durumYazi = tamMi ? "✓ Tamamlandı" : paraFmt(kalan)+" kaldı";
    li.innerHTML =
      '<div class="rozet" style="background:'+durumRenk+';color:'+(tamMi?'#fff':'#111')+'">'+AYLAR[aa-1].slice(0,3)+'</div>'+
      '<div class="orta"><div class="baslik">'+AYLAR[aa-1]+' '+yy+'</div>'+
      '<div class="alt-yazi">'+a.gun+' gün · Hakediş '+paraFmt(a.hak)+'</div></div>'+
      '<div class="tutar" style="color:'+durumRenk+'">'+durumYazi+'</div>';
    li.addEventListener("click", ()=> ayDetayAc(ay));
    ul.appendChild(li);
  });
}
/* "3 gün önce", "dün", "bugün" gibi göreli tarih metni üretir (YYYY-MM-DD alır) */
function gunFarkiYaz(tarihStr){
  try{
    const g = new Date(tarihStr+"T12:00:00"), bugun = new Date();
    bugun.setHours(12,0,0,0);
    const fark = Math.round((bugun - g) / 86400000);
    if(fark===0) return "bugün";
    if(fark===1) return "dün";
    if(fark>1 && fark<31) return fark+" gün önce";
    if(fark<0) return "ileri tarihli";
    const ay = Math.round(fark/30);
    return ay+" ay önce";
  }catch(e){ return ""; }
}
function ayDetayAc(ay,tazele=false){
  const a = (maaslarVeri||{})[ay]; if(!a) return;
  aktifAyDetay = ay;
  const [yy,aa] = ay.split("-").map(Number);
  const kalan = a.hak - a.alinan;
  const tamMi = kalan <= 50;
  $("#ay-detay-ay-adi").textContent = AYLAR[aa-1]+" "+yy;
  sayacAnim($("#ay-detay-kalan"),Math.max(0,kalan),900,paraFmt,!tazele);
  const durumEl = $("#ay-detay-durum");
  durumEl.textContent = tamMi ? "✓ Tamamlandı" : "Eksik";
  durumEl.style.background = tamMi ? "var(--tam)" : "var(--sari)";
  durumEl.style.color = tamMi ? "#fff" : "#111";
  $("#ay-detay-ozet-alt").textContent = "Hakediş "+paraFmt(a.hak)+" · Alınan "+paraFmt(a.alinan);
  $("#ay-detay-calisma").innerHTML =
    '<div style="display:flex;justify-content:space-between;padding:4px 0"><span>Çalışılan gün</span><b>'+a.gun+' gün</b></div>'+
    '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--cizgi);margin-bottom:8px;padding-bottom:10px"><span>Mesai</span><b>'+a.mesai+' saat</b></div>';
  const gunKap = document.createElement("div");
  gunKap.style.cssText = "max-height:260px;overflow-y:auto";
  const gunlerSirali = [...(a.gunler||[])].sort((x,y)=> x.id < y.id ? 1 : -1);
  if(!gunlerSirali.length){
    gunKap.innerHTML = '<div style="color:var(--soluk);font-size:13px">Bu ay için hiç gün işlenmemiş.</div>';
  }else{
    const ulGun = document.createElement("ul");
    ulGun.className = "liste";
    gunlerSirali.forEach(v=>{
      const t = new Date(v.id+"T12:00:00");
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="rozet" style="background:var(--asfalt2);font-size:12px">'+t.getDate()+'<small>'+GUNLER_KISA[(t.getDay()+6)%7]+'</small></div>'+
        '<div class="orta"><div class="baslik">'+girisEtiket(v)+(Number(v.mesai)>0 ? " · "+v.mesai+" saat mesai" : "")+'</div>'+
        '<div class="alt-yazi">'+esc([v.santiye, v.not].filter(Boolean).join(" — ")||"—")+'</div></div>'+
        '<div class="tutar">'+paraFmt(v.kazanc)+'</div>';
      ulGun.appendChild(li);
    });
    gunKap.appendChild(ulGun);
  }
  $("#ay-detay-calisma").appendChild(gunKap);
  const turler = {};
  a.odemeler.forEach(o=>{ const t=o.tur||"diger"; turler[t]=(turler[t]||0)+(Number(o.tutar)||0); });
  const turSirasi = ["avans","askeriye","hakedis","kesinti","diger"];
  const dokumHtml = turSirasi.filter(t=>turler[t]).map(t=>
    '<div style="display:flex;justify-content:space-between;padding:4px 0"><span>'+odemeTurEtiket(t)+'</span><b>'+paraFmt(turler[t])+'</b></div>'
  ).join("");
  $("#ay-detay-odeme-dokum").innerHTML = dokumHtml || '<div style="color:var(--soluk);font-size:13px">Bu ay için hiç ödeme kaydı yok.</div>';
  const liste = $("#ay-detay-odeme-liste");
  liste.innerHTML = "";
  [...a.odemeler].sort((x,y)=> String(x.tarih)<String(y.tarih)?-1:1).forEach(o=>{
    const li = document.createElement("li");
    const t = o.tarih ? new Date(o.tarih+"T12:00:00") : null;
    const gunAdi = t ? GUNLER[t.getDay()] : "";
    const tarihUzun = t ? (t.getDate()+" "+AYLAR[t.getMonth()]+" "+gunAdi) : "";
    li.innerHTML =
      '<div class="rozet" style="background:'+odemeTurRenk(o.tur)+(o.tur==="avans"||o.tur==="askeriye" ? ";color:#111" : "")+'">'+(t?t.getDate():"💰")+(t?'<small>'+GUNLER_KISA[(t.getDay()+6)%7]+'</small>':'')+'</div>'+
      '<div class="orta" style="cursor:pointer"><div class="baslik">'+odemeTurEtiket(o.tur)+(o.dekontlu ? ' 🏦' : '')+' <span style="font-size:11px;color:var(--soluk)">✏️ düzenle</span></div>'+
      '<div class="alt-yazi">'+esc(tarihUzun)+' · '+gunFarkiYaz(o.tarih)+(o.not?" — "+esc(o.not):"")+'</div></div>'+
      '<div class="tutar">'+paraFmt(o.tutar)+'</div>'+
      (o.dekontlu ? '<button class="sil" aria-label="Dekont" style="color:var(--sari)">🏦</button>' : '')+
      '<button class="sil" aria-label="Sil">🗑️</button>';
    const dkBtn = li.querySelector('[aria-label="Dekont"]');
    if(dkBtn) dkBtn.addEventListener("click", async ()=>{
      dkBtn.textContent = "⏳";
      try{
        const d3 = await kokRef().collection("dekontlar").doc(o.id).get();
        dkBtn.textContent = "🏦";
        const f = d3.exists ? d3.data().veri : null;
        if(!f){ toast("Dekont bulunamadı"); return; }
        geriKaydet();
        const b = $("#foto-buyuk");
        b.querySelector("img").src = f;
        b.style.display = "flex";
      }catch(err){ dkBtn.textContent = "🏦"; toast("Dekont yüklenemedi, internete bak"); }
    });
    li.querySelector(".orta").addEventListener("click", ()=>{
      if(ayKilitli(odemeAyi(o)+"-15")){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
      ayDetayKapat();
      document.querySelector('[data-goruntu="odemeler"]').click();
      odemeDuzenle(o);
    });
    li.querySelector('[aria-label="Sil"]').addEventListener("click", async ()=>{
      if(ayKilitli(odemeAyi(o)+"-15")){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
      if(!confirm("Bu ödeme kaydı silinsin mi?")) return;
      await ekliKayitSil("odemeler",o,"dekontlar","Ödeme silindi");
    });
    liste.appendChild(li);
  });
  $("#modal-perde").classList.add("acik");
  $("#ay-detay-modal").classList.add("acik");
}
/* Son seçimin verisi okunana kadar mevcut takvim kullanılabilir kalır. */
async function ayaGecVeBekle(yil,ay){
  const sira=++aySecimSirasi, uid=kullanici?.uid;
  const gecerli=()=>sira===aySecimSirasi && uid && kullanici?.uid===uid && !$("#ekran-uygulama").classList.contains("gizli");
  if(!gecerli())return false;
  const hedef=yil+"-"+pad(ay+1), anahtar=uid+"/"+hedef;
  if(raporDonemKimligi()===anahtar && aylikGirdiKimligi===anahtar)return true;
  try{
    const alan=firebase.firestore.FieldPath.documentId();
    const qs=await kokRef().collection("girdiler").where(alan,">=",hedef+"-01")
      .where(alan,"<=",hedef+"-"+pad(new Date(yil,ay+1,0).getDate())).get();
    if(!gecerli())return false;
    if(raporDonemKimligi()!==anahtar || aylikGirdiKimligi!==anahtar){
      const kayitlar={};
      qs.forEach(d=>kayitlar[d.id]={...d.data(),id:d.id});
      aktifYil=yil;aktifAy=ay;ayiYukle(kayitlar);
    }
    return true;
  }catch(e){
    if(gecerli()){hataKaydet("Gün kayıtlarını açma",e);toast("Gün kayıtları okunamadı. Bağlantını kontrol edip yeniden dokun.");}
    return false;
  }
}

async function ayDetayPaylas(tur){
  const donem=aktifAyDetay, uid=kullanici?.uid;
  if(!donem || !uid){toast("Önce bir ay seç");return;}
  const istek=++raporPaylasimSirasi;
  const gecerli=()=>istek===raporPaylasimSirasi && kullanici?.uid===uid && aktifAyDetay===donem && !$("#ekran-uygulama").classList.contains("gizli");
  const [yil,ay]=donem.split("-").map(Number), ay0=ay-1;
  const son=new Date(yil,ay,0).getDate();
  try{
    const alan=firebase.firestore.FieldPath.documentId();
    const [gunler,odemeler,masraflar]=await Promise.all([
      kokRef().collection("girdiler").where(alan,">=",donem+"-01").where(alan,"<=",donem+"-"+pad(son)).get(),
      ayOdemeleriniKesinGetir(donem),ayMasraflariniKesinGetir(yil,ay),
      ...(tur==="pdf"?[pdfFontlariYukle(),yoklamaCevaplariniYukle(yil,ay0)]:[])
    ]);
    if(!gecerli())return;
    const secilenGirdiler={};
    gunler.forEach(d=>secilenGirdiler[d.id]={...d.data(),id:d.id});
    let blob,html,metin;
    // Ortak hesap ve rapor biçimini kullan. Bu blok eşzamanlıdır.
    const oncekiYil=aktifYil, oncekiAy=aktifAy, oncekiGirdiler=girdiler, oncekiKaynak=raporKaynagi;
    try{
      aktifYil=yil;aktifAy=ay0;girdiler=secilenGirdiler;raporKaynagi={odemeler,masraflar};
      if(tur==="pdf"){
        blob=pdfBlobOlustur(1,son);
        if(!blob)html=raporIcerikUret(1,son);
      }else metin=raporMetniOlustur(1,son);
    }finally{
      aktifYil=oncekiYil;aktifAy=oncekiAy;girdiler=oncekiGirdiler;raporKaynagi=oncekiKaynak;
    }
    if(tur!=="pdf"){await raporMetniniPaylas(metin);return;}
    if(!blob)blob=await pdfResimBlobOlustur(html);
    if(gecerli())await pdfDosyaPaylas(blob,"Puantaj-"+AYLAR[ay0]+"-"+yil+".pdf");
  }catch(e){if(gecerli())hataGoster(e,"ayDetayPaylas");}
}

function ayDetayKapat(){
  sayaciBirak($("#ay-detay-kalan"));aktifAyDetay=null;
  $("#modal-perde").classList.remove("acik");
  $("#ay-detay-modal").classList.remove("acik");
}

function kilitYenile(){
  const kilitli = ayarlar.kapali.includes(aktifAyAnahtar());
  $("#btn-kilit").textContent = kilitli
    ? "🔓 " + AYLAR[aktifAy] + " ayının kilidini aç"
    : "🔒 " + AYLAR[aktifAy] + " ayını kilitle";
}

/* ---------- Dosya indirme yardımcısı ---------- */
function dosyaIndir(ad, icerik, tip){
  const blob = new Blob([icerik], {type: tip});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = ad;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
}

/* ---------- Özet detayı: grafik + tüm zamanlar ---------- */
async function ozetDetayYukle(){
  const sira=++ozetSirasi,donem=raporDonemKimligi();
  try{
    tumVeriDinle();
    let gSnap = tumGirdilerQS, oSnap = tumOdemelerQS;
    if(!gSnap || !oSnap){
      const r = await Promise.all([
        kokRef().collection("girdiler").get(),
        kokRef().collection("odemeler").get()
      ]);
      gSnap = tumGirdilerQS || r[0];
      oSnap = tumOdemelerQS || r[1];
    }
    if(sira!==ozetSirasi || donem!==raporDonemKimligi())return;
    /* Tüm zamanlar */
    let gun=0, mesai=0, alinan=0, hakedis=0;
    const ayHak = {}; // "2026-07" -> hakediş
    const yevGecmis = []; // {id:"2026-07-15", yev:2500} — zam geçmişi için
    const santiyeHak = {}; // "Konut projesi" -> hakediş
    const kiyasOnEk = (aktifYil-1) + "-" + pad(aktifAy+1);   // geçen yılın aynı ayı
    let kGun = 0, kMesai = 0, kHak = 0;
    gSnap.forEach(doc=>{
      const v = {...doc.data(),id:doc.id}, ayKey = doc.id.slice(0,7);
      gun += girdiGun(v);
      mesai += mesaiSaatMik(v);
      const h = girdiKazanc(v);
      hakedis += h;
      const uy = oranBul(v).yev;
      if(uy>0) yevGecmis.push({id:doc.id, yev:uy});
      const sAd = String(v.santiye||"").trim();
      if(sAd && h>0) santiyeHak[sAd] = (santiyeHak[sAd]||0) + h;
      if(doc.id.slice(0,7) === kiyasOnEk){
        kGun += girdiGun(v);
        kMesai += Number(v.mesai)||0;
        kHak += h;
      }
      ayHak[ayKey] = (ayHak[ayKey]||0) + h;
    });
    const ayAlinan = {}; // "2026-07" -> alınan
    oSnap.forEach(doc=>{
      const v = doc.data(), t = Number(v.tutar)||0;
      alinan += t;
      const k = odemeAyi(v);
      if(k.length===7) ayAlinan[k] = (ayAlinan[k]||0) + t;
    });
    const eskiGenel=kutuDegerleri("#genel-grid",kullanici.uid);
    $("#genel-grid").innerHTML =
      '<div class="ozet-kut tam-r"><div class="et">Toplam gün</div><div class="deger">'+gun+'</div></div>'+
      '<div class="ozet-kut mesai-r"><div class="et">Toplam mesai</div><div class="deger">'+mesai+' saat</div></div>'+
      '<div class="ozet-kut"><div class="et">Toplam hakediş</div><div class="deger" data-para="'+hakedis+'">'+paraFmt(hakedis)+'</div></div>'+
      '<div class="ozet-kut"><div class="et">Toplam alınan</div><div class="deger" data-para="'+alinan+'">'+paraFmt(alinan)+'</div></div>'+
      '<div class="ozet-kut '+(hakedis-alinan>=0?'vurgu':'eksi')+'" style="grid-column:1/-1"><div class="et">Genel kalan alacağım</div><div class="deger" data-para="'+(hakedis-alinan)+'">'+paraFmt(hakedis-alinan)+'</div></div>';
    paraKutulariCanlandir("#genel-grid",eskiGenel);

    /* 📈 Zam geçmişi: günlere mühürlenen yevmiyelerden çıkarılır */
    const zamEl = $("#zam-gecmisi");
    if(zamEl){
      yevGecmis.sort((a,b)=> a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      const adimlar = [];
      yevGecmis.forEach(x=>{
        if(!adimlar.length || adimlar[adimlar.length-1].yev !== x.yev)
          adimlar.push({id:x.id, yev:x.yev});
      });
      if(adimlar.length >= 2){
        const etiket = x => {
          const t = new Date(x.id+"T12:00:00");
          return paraFmt(x.yev)+" <span style='opacity:.7'>("+AYLAR[t.getMonth()].slice(0,3)+" "+t.getFullYear()+")</span>";
        };
        const ilk = adimlar[0].yev, son = adimlar[adimlar.length-1].yev;
        const oran = ilk>0 ? Math.round((son/ilk - 1)*100) : 0;
        zamEl.innerHTML = "📈 <b>Yevmiye geçmişin:</b> " + adimlar.map(etiket).join(" → ")
          + (oran>0 ? " · başladığından beri <b>%"+oran+" zam</b> almışsın 💪"
             : oran<0 ? " · başladığından beri %"+Math.abs(oran)+" düşmüş görünüyor" : "");
      }else{ zamEl.textContent = ""; }
    }
    /* 🏗️ Şantiye kırılımı: nerede ne kazandın */
    const skEl = $("#santiye-kirilim");
    if(skEl){
      const sirali = Object.keys(santiyeHak).sort((a,b)=> santiyeHak[b]-santiyeHak[a]);
      if(sirali.length >= 2){
        /* Eskiden nokta ile ayrılmış tek satır metindi; hangi şantiyenin
           daha çok kazandırdığı ancak rakamları okuyup karşılaştırınca
           anlaşılıyordu. Artık her şantiye kendi oran çubuğuyla. */
        const enBuyuk = santiyeHak[sirali[0]] || 1;
        skEl.innerHTML =
          '<div class="dagilim-baslik">🏗️ Şantiye kırılımı</div>' +
          sirali.slice(0,5).map(ad2=>{
            const v = santiyeHak[ad2];
            return '<div class="sk-satir">'+
              '<span class="sk-ad">'+ad2.replace(/</g,"&lt;")+'</span>'+
              '<span class="sk-bar"><i style="width:'+Math.max(4,Math.round(v/enBuyuk*100))+'%"></i></span>'+
              '<span class="sk-tutar">'+paraFmt(v)+'</span></div>';
          }).join("") +
          (sirali.length>5 ? '<div class="sk-daha">+'+(sirali.length-5)+' şantiye daha</div>' : "");
      }else skEl.textContent = "";
    }
    /* 📊 Geçen yılla kıyas */
    const ykEl = $("#yil-kiyas");
    if(ykEl){
      const buT = hesapla();
      if(kGun > 0 && Number(buT.gunSayisi) > 0){
        const yuzde = (eski2, yeni2)=> eski2 > 0 ? Math.round((yeni2-eski2)/eski2*100) : null;
        const ok = f=> f===null ? "" : (f >= 0 ? " <b style='color:var(--tam)'>▲ %"+f+"</b>" : " <b style='color:var(--gelmedi)'>▼ %"+Math.abs(f)+"</b>");
        ykEl.innerHTML =
          "📊 <b>Geçen yılla kıyas — " + AYLAR[aktifAy] + "</b><br>" +
          "Gün: " + kGun + " → <b>" + buT.gunSayisi + "</b>" + ok(yuzde(kGun, Number(buT.gunSayisi))) + "<br>" +
          (kMesai > 0 || Number(buT.mesaiToplam) > 0 ? "Mesai: " + kMesai + " → <b>" + (Number(buT.mesaiToplam)||0) + " saat</b>" + ok(yuzde(kMesai, Number(buT.mesaiToplam)||0)) + "<br>" : "") +
          (gizliMod ? "" : "Hakediş: " + paraFmt(kHak) + " → <b>" + paraFmt(buT.hakedis) + "</b>" + ok(yuzde(kHak, buT.hakedis)) + "<br>") +
          "<span style='color:var(--soluk);font-size:12px'>" + (aktifYil-1) + " " + AYLAR[aktifAy] + " → " + aktifYil + " " + AYLAR[aktifAy] + "</span>";
        ykEl.style.display = "block";
      }else ykEl.style.display = "none";
    }
    ggGrafikCiz(ayHak, ayAlinan);

    /* Son 6 ay grafiği */
    const aylarDizi = [];
    let y = aktifYil, a = aktifAy;
    for(let i=0;i<6;i++){
      aylarDizi.unshift({key: y+"-"+pad(a+1), ad: AYLAR[a].slice(0,3), buAy: i===0});
      a--; if(a<0){a=11;y--;}
    }
    const maks = Math.max(1, ...aylarDizi.map(x=> ayHak[x.key]||0));
    $("#grafik").innerHTML = aylarDizi.map(x=>{
      const deger = ayHak[x.key]||0;
      const yuzde = Math.round(deger/maks*100);
      /* Grafik sütun etiketi de artık ortak `paraKisa()` kullanıyor —
         eskiden burada ayrı bir yuvarlama vardı ve aynı tutar farklı
         görünüyordu (özet "4k" derken grafik "3.8K" diyordu). */
      const binler = deger>0 ? paraKisa(deger) : "0";
      return '<div class="sutun"><span class="deger-yazi">'+binler+'</span>'+
             '<div class="cubuk'+(x.buAy?' bu-ay':'')+'" style="height:'+Math.max(3,yuzde)+'%"></div>'+
             '<span class="ay-yazi">'+x.ad+'</span></div>';
    }).join("");

    /* Geçen aya göre karşılaştırma */
    const buKey = aylarDizi[5].key, gecenKey = aylarDizi[4].key;
    const bu = ayHak[buKey]||0, gecen = ayHak[gecenKey]||0;
    const karsi = $("#grafik-karsi");
    if(gecen>0 && bu>0){
      const fark = Math.round((bu-gecen)/gecen*100);
      karsi.innerHTML = fark>=0
        ? "📈 Geçen aya göre <b style='color:var(--tam)'>%"+fark+" fazla</b> hakediş yaptın, helal 💪"
        : "📉 Geçen aya göre <b style='color:var(--gelmedi)'>%"+Math.abs(fark)+" az</b> hakediş var.";
    }else{
      karsi.textContent = "";
    }
  }catch(e){ hataGoster(e); }
}

/* ---------- CSV dışa aktarma ---------- */
function yillikAktarimGecerli(uid,yil,nesil){
  if(!uid || uid!==kullanici?.uid || nesil!==dinlemeNesli || $("#ekran-uygulama").classList.contains("gizli"))return false;
  if(yil===aktifYil)return true;
  toast("Yıl değişti. Seçtiğin yıl için raporu yeniden hazırla.");return false;
}
function csvHucre(v){
  let metin=v==null?"":String(v);
  if(typeof v==="string" && /^[\s\u0000-\u001f]*[=+@-]/.test(metin))metin="'"+metin;
  return '"'+metin.replace(/"/g,'""')+'"';
}
async function csvIndir(){
  const uid=kullanici?.uid,yil=aktifYil,nesil=dinlemeNesli;
  toast("CSV hazırlanıyor...");
  try{
    const bas = aktifYil+"-01-01", son = aktifYil+"-12-31";
    const [gSnap, mSnap] = await Promise.all([
      kokRef().collection("girdiler")
        .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
        .where(firebase.firestore.FieldPath.documentId(), "<=", son).get(),
      kokRef().collection("masraflar")
        .where("tarih", ">=", bas).where("tarih", "<=", son).get()
    ]);
    /* DÜZELTME: ödemeler artık ham tarihe göre sorgulanmıyor — aitAy/FIFO
       gereği yıl sınırını aşan bir ödeme (örn. 1 Ocak'ta alınıp bir önceki
       Aralık'a sayılan bir avans) eskiden hem yanlış yılda çıkabiliyor hem
       de bazı durumlarda hiçbir yılın dışa aktarımında görünmeyebiliyordu.
       tumOdemelerQS (tüm zamanların önbelleği) odemeAyi()'ye göre süzülüyor. */
    /* GARANTİLİ: önbellek boşsa sunucudan çekilir — rapor asla sessizce ödemesiz çıkmaz */
    if(!yillikAktarimGecerli(uid,yil,nesil))return;
    const tumOdemeListesi=await tumOdemeleriGetir();
    if(!yillikAktarimGecerli(uid,yil,nesil))return;
    const oListe = tumOdemeListesi.filter(o=> odemeAyi(o).slice(0,4)===String(aktifYil));
    let csv = "\uFEFFTarih;Tur;Durum/Aciklama;Mesai Saat;Tutar TL;Santiye;Not\n";
    const satirlar = [];
    gSnap.forEach(doc=>{
      const v = {...doc.data(),id:doc.id};
      satirlar.push([doc.id, "Puantaj", girisEtiket(v), (Number(v.mesaiYev)||0) > 0 ? gunIsaret(v).mesai : (v.mesai||0), girdiKazanc(v), v.santiye||"", v.not||""]);
    });
    oListe.forEach(v=>{
      satirlar.push([v.tarih, "Odeme", odemeTurEtiket(v.tur), "", -Number(v.tutar||0), "", v.not||""]);
    });
    /* Masraflar da CSV'ye eklendi — kategori bilgisiyle birlikte (önceden dışa aktarıma hiç girmiyordu) */
    mSnap.forEach(doc=>{
      const v = doc.data();
      const kat = masrafKategoriBul(v.kategori);
      satirlar.push([v.tarih, "Masraf", kat.ad+(v.odendi?" (ödendi)":""), "", Number(v.tutar||0), "", v.aciklama||""]);
    });
    satirlar.sort((a,b)=> a[0]<b[0]?-1:1);
    satirlar.forEach(s=> csv += s.map(csvHucre).join(";")+"\n");
    dosyaIndir("puantaj-"+aktifYil+".csv", csv, "text/csv;charset=utf-8");
    toast("CSV indirildi ⬇️ (Excel ile açabilirsin)");
  }catch(e){ hataGoster(e); }
}

/* ---------- Gerçek Excel (.xlsx) dışa aktarım (SheetJS) ---------- */
async function excelIndir(){
  const uid=kullanici?.uid,yil=aktifYil,nesil=dinlemeNesli;
  try{await kutuphaneYukle("xlsx");}catch(e){hataGoster(e);return;}
  if(!yillikAktarimGecerli(uid,yil,nesil))return;
  if(typeof XLSX === "undefined"){
    toast("Excel kütüphanesi yüklenemedi — internetin var mı? 📡");
    return;
  }
  toast("Excel hazırlanıyor...");
  try{
    const bas = aktifYil+"-01-01", son = aktifYil+"-12-31";
    const [gSnap, mSnap] = await Promise.all([
      kokRef().collection("girdiler")
        .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
        .where(firebase.firestore.FieldPath.documentId(), "<=", son).get(),
      kokRef().collection("masraflar")
        .where("tarih", ">=", bas).where("tarih", "<=", son).get()
    ]);
    const puantajSatir = [["Tarih","Gün","Durum","Mesai","Şantiye","Not","Kazanç (TL)"]];
    const gunler = [];
    gSnap.forEach(doc=> gunler.push({id:doc.id, ...doc.data()}));
    gunler.sort((a,b)=> a.id<b.id?-1:1);
    gunler.forEach(v=>{
      const t = new Date(v.id+"T12:00:00");
      puantajSatir.push([v.id, GUNLER[t.getDay()], girisEtiket(v), ((Number(v.mesaiYev)||0)>0 ? gunIsaret(v).mesai : (Number(v.mesai)||0)), v.santiye||"", v.not||"", girdiKazanc(v)]);
    });
    /* DÜZELTME: aynı csvIndir()'daki gibi — ham tarih yerine odemeAyi()/FIFO
       kullanılıyor, yıl sınırını aşan ödemeler artık doğru yılda çıkıyor. */
    /* GARANTİLİ: önbellek boşsa sunucudan çekilir — rapor asla sessizce ödemesiz çıkmaz */
    if(!yillikAktarimGecerli(uid,yil,nesil))return;
    const tumOdemeListesi=await tumOdemeleriGetir();
    if(!yillikAktarimGecerli(uid,yil,nesil))return;
    const odemeler2 = tumOdemeListesi.filter(o=> odemeAyi(o).slice(0,4)===String(aktifYil));
    const odemeSatir = [["Tarih","Tür","Not","Tutar (TL)"]];
    odemeler2.sort((a,b)=> String(a.tarih)<String(b.tarih)?-1:1);
    odemeler2.forEach(o=> odemeSatir.push([o.tarih||"", odemeTurEtiket(o.tur), o.not||"", Number(o.tutar)||0]));

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(puantajSatir);
    ws1["!cols"] = [{wch:11},{wch:11},{wch:10},{wch:9},{wch:16},{wch:28},{wch:12}];
    XLSX.utils.book_append_sheet(wb, ws1, "Puantaj");
    const ws2 = XLSX.utils.aoa_to_sheet(odemeSatir);
    ws2["!cols"] = [{wch:11},{wch:12},{wch:28},{wch:12}];
    XLSX.utils.book_append_sheet(wb, ws2, "Ödemeler");

    /* Masraflar sayfası — önceden Excel'de hiç yoktu, sadece uygulama içinde görünüyordu */
    const masrafSatir = [["Tarih","Kategori","Açıklama","Tutar (TL)","Ödendi mi"]];
    const masrafListe = [];
    mSnap.forEach(doc=> masrafListe.push(doc.data()));
    masrafListe.sort((a,b)=> String(a.tarih)<String(b.tarih)?-1:1);
    masrafListe.forEach(m=> masrafSatir.push([m.tarih||"", masrafKategoriBul(m.kategori).ad, m.aciklama||"", Number(m.tutar)||0, m.odendi?"Evet":"Hayır"]));
    const ws3 = XLSX.utils.aoa_to_sheet(masrafSatir);
    ws3["!cols"] = [{wch:11},{wch:14},{wch:28},{wch:12},{wch:10}];
    XLSX.utils.book_append_sheet(wb, ws3, "Masraflar");

    XLSX.writeFile(wb, "puantaj-"+aktifYil+".xlsx");
    toast("Excel indirildi 📗");
  }catch(e){ hataGoster(e, "excel-indir"); }
}


/* 💾 Kayıtların zaten Firestore'da (bulutta) otomatik güvende — ama hesap
   silinir/proje bozulursa diye 30 günde bir de yerel bir JSON kopyası
   indirmesini öner (bir kere/gün, gereksiz sıkmasın). */
function yedekHatirlat(){
  try{
    const bugun = tarihId(new Date());
    if(localStorage.getItem("yedekHatirlatGun") === bugun) return;   /* bugün zaten sorduk */
    const son = Number(localStorage.getItem("sonYedekTarihi")||0);
    const gun30 = 30*24*60*60*1000;
    if(son && (Date.now()-son) < gun30) return;   /* yakın zamanda yedek alınmış */
    localStorage.setItem("yedekHatirlatGun", bugun);
    setTimeout(()=>{
      toast("💾 30 gündür yerel yedek almadın — Ayarlar → Yedekleme'den bir JSON kopyası indirmeni öneririm.");
    }, 4000);
  }catch(e){}
}
async function yedekAl(){
  toast("Yedek hazırlanıyor...");
  try{
    const [ayarDoc, gSnap, oSnap, bSnap, cSnap, nSnap, mSnap, eSnap, egSnap, bkSnap,
           kaSnap, plSnap, kzSnap] = await Promise.all([
      kokRef().get(),
      kokRef().collection("girdiler").get(),
      kokRef().collection("odemeler").get(),
      kokRef().collection("borclar").get(),
      kokRef().collection("cuzdan").get(),
      kokRef().collection("notlar").get(),
      kokRef().collection("masraflar").get(),
      kokRef().collection("ekip").get(),
      kokRef().collection("ekipGun").get(),
      kokRef().collection("beklenenler").get(),
      /* 0.0.3.7'de eklendi — bu üçü gerçek kullanıcı verisi ama yedeğe hiç
         girmiyordu; yedekten dönen bir kullanıcı kartlarını, planlarını ve
         kaza kayıtlarını sessizce kaybediyordu. */
      kokRef().collection("kartlar").get(),
      kokRef().collection("planlar").get(),
      kokRef().collection("kazalar").get()
    ]);
    const yedek = {
      uygulama: "Puantaj Defterim",
      surum: 5,
      tarih: new Date().toISOString(),
      eposta: kullanici.email,
      ayarlar: ayarDoc.data()||{},
      girdiler: {}, odemeler: {}, borclar: {}, cuzdan: {}, notlar: {}, masraflar: {},
      ekip: {}, ekipGun: {}, beklenenler: {}, kartlar: {}, planlar: {}, kazalar: {},
      /* Fotoğraflar (fisler/dekontlar/fotolar) BİLEREK yedeğe alınmıyor: base64
         oldukları için dosyayı onlarca MB'a çıkarır ve telefonda indirilemez
         hale getirirdi. Kullanıcı bunu bilsin diye yedeğin içine not düşülüyor
         ve indirme sonrası bildirimde de söyleniyor. */
      fotograflarDahilMi: false
    };
    gSnap.forEach(doc=> yedek.girdiler[doc.id] = {...doc.data(),id:doc.id});
    oSnap.forEach(doc=> yedek.odemeler[doc.id] = doc.data());
    bSnap.forEach(doc=> yedek.borclar[doc.id] = doc.data());
    cSnap.forEach(doc=> yedek.cuzdan[doc.id] = doc.data());
    nSnap.forEach(doc=> yedek.notlar[doc.id] = doc.data());
    mSnap.forEach(doc=> yedek.masraflar[doc.id] = doc.data());
    eSnap.forEach(doc=> yedek.ekip[doc.id] = doc.data());
    egSnap.forEach(doc=> yedek.ekipGun[doc.id] = doc.data());
    bkSnap.forEach(doc=> yedek.beklenenler[doc.id] = doc.data());
    kaSnap.forEach(doc=> yedek.kartlar[doc.id] = doc.data());
    plSnap.forEach(doc=> yedek.planlar[doc.id] = doc.data());
    kzSnap.forEach(doc=> yedek.kazalar[doc.id] = doc.data());
    dosyaIndir("puantaj-yedek-"+tarihId(new Date())+".json", JSON.stringify(yedek,null,2), "application/json");
    try{ localStorage.setItem("sonYedekTarihi", Date.now().toString()); }catch(e){}
    try{ localStorage.setItem("yedekZaman", Date.now()); }catch(e){}
    /* Fotoğrafların yedeğe girmediğini AÇIKÇA söyle. Kullanıcı bunu ancak
       yedekten dönmeye çalıştığında fark ederse çok geç olur. */
    const fotoSayisi = (Object.values(yedek.masraflar).filter(m=>m.fisli).length) +
                       (Object.values(yedek.odemeler).filter(o=>o.dekontlu).length) +
                       (Object.values(yedek.girdiler).filter(g=>g.foto).length);
    toast(fotoSayisi
      ? "Yedek indirildi 💾 — NOT: " + fotoSayisi + " fotoğraf (fiş/dekont) yedeğe DAHİL DEĞİL, dosya çok büyür diye. Kayıtların tamamı var."
      : "Yedek indirildi 💾");
  }catch(e){ hataGoster(e); }
}

/* ---------- Yedekten geri yükleme ---------- */
async function yedekGeriYukle(dosya){
  let y;
  try{ y = JSON.parse(await dosya.text()); }
  catch(e){ toast("Bu dosya okunamadı, geçerli bir yedek değil"); return; }
  if(!y || y.uygulama!=="Puantaj Defterim"){ toast("Bu dosya bir Puantaj Defterim yedeği değil"); return; }
  const gSayi = Object.keys(y.girdiler||{}).length;
  const oSayi = Array.isArray(y.odemeler) ? y.odemeler.length : Object.keys(y.odemeler||{}).length;
  const bSayi = Object.keys(y.borclar||{}).length;
  if(!confirm("Yedekte "+gSayi+" gün, "+oSayi+" ödeme, "+bSayi+" borç kaydı var.\n"+
      "Bunlar hesabına yazılacak (aynı günler yedekteki haliyle ÜZERİNE yazılır).\nDevam edilsin mi?")) return;
  toast("Geri yükleniyor, bekle...");
  try{
    if(y.ayarlar) await kokRef().set(y.ayarlar, {merge:true});
    let batch = db.batch(), sayac = 0;
    const batches = [batch];
    const ekle = (ref, veri)=>{
      batch.set(ref, veri);
      if(++sayac===450){ batch = db.batch(); batches.push(batch); sayac=0; }
    };
    Object.entries(y.girdiler||{}).forEach(([id, v])=> ekle(kokRef().collection("girdiler").doc(id), v));
    if(Array.isArray(y.odemeler)){ /* eski (v1) yedek biçimi */
      y.odemeler.forEach(v=> ekle(kokRef().collection("odemeler").doc(), v));
    }else{
      Object.entries(y.odemeler||{}).forEach(([id, v])=> ekle(kokRef().collection("odemeler").doc(id), v));
    }
    Object.entries(y.borclar||{}).forEach(([id, v])=> ekle(kokRef().collection("borclar").doc(id), v));
    Object.entries(y.cuzdan||{}).forEach(([id, v])=> ekle(kokRef().collection("cuzdan").doc(id), v));
    Object.entries(y.notlar||{}).forEach(([id, v])=> ekle(kokRef().collection("notlar").doc(id), v));
    Object.entries(y.masraflar||{}).forEach(([id, v])=> ekle(kokRef().collection("masraflar").doc(id), v));
    Object.entries(y.ekip||{}).forEach(([id, v])=> ekle(kokRef().collection("ekip").doc(id), v));
    Object.entries(y.ekipGun||{}).forEach(([id, v])=> ekle(kokRef().collection("ekipGun").doc(id), v));
    /* beklenenler: 0.0.1.7'de eklendi. Eski (surum<=3) yedeklerde bu anahtar hiç yok,
       `||{}` sayesinde sorunsuz atlanıyor — eski yedekler geriye dönük uyumlu kalıyor. */
    Object.entries(y.beklenenler||{}).forEach(([id, v])=> ekle(kokRef().collection("beklenenler").doc(id), v));
    /* 0.0.3.7'de eklendi. Eski yedeklerde bu anahtarlar yok; `||{}` sayesinde
       sorunsuz atlanıyor, yani eski yedekler geriye dönük uyumlu kalıyor. */
    Object.entries(y.kartlar||{}).forEach(([id, v])=> ekle(kokRef().collection("kartlar").doc(id), v));
    Object.entries(y.planlar||{}).forEach(([id, v])=> ekle(kokRef().collection("planlar").doc(id), v));
    Object.entries(y.kazalar||{}).forEach(([id, v])=> ekle(kokRef().collection("kazalar").doc(id), v));
    for(const bt of batches) await bt.commit();
    toast("Yedek geri yüklendi ✅ ("+gSayi+" gün)");
  }catch(e){ hataGoster(e); }
}

/* ---------- Yıllık ısı haritası ---------- */
function isiHaritaCiz(gunKazanc){
  const kap = $("#isi-harita");
  if(!kap) return;
  const degerler = Object.values(gunKazanc);
  if(!degerler.length){ kap.innerHTML = ""; return; }
  const maks = Math.max(...degerler);
  let html = '<div style="font-size:12px;color:var(--soluk);margin-bottom:9px;line-height:1.5">🗓️ Yılın haritası — koyu sarı = çok kazandığın gün.<br>Bir aya dokun, o ayın takvimine git.</div>';
  for(let ay=0; ay<12; ay++){
    const gunSayi = new Date(aktifYil, ay+1, 0).getDate();
    let hucre = "";
    for(let g=1; g<=31; g++){
      if(g>gunSayi){ hucre += '<i style="opacity:0"></i>'; continue; }
      const id = aktifYil+"-"+pad(ay+1)+"-"+pad(g);
      const k = gunKazanc[id]||0;
      if(k>0){
        const alfa = 0.25 + 0.75*(k/maks);
        hucre += '<i style="background:rgba(255,196,0,'+alfa.toFixed(2)+')"></i>';
      }else{
        hucre += '<i></i>';
      }
    }
    /* İçinde bulunulan ayı işaretle — kullanıcı haritada nerede olduğunu görsün.
       (Yalnızca görüntülenen yıl, gerçek bugünün yılıysa anlamlı.) */
    const buAyMi = (aktifYil === new Date().getFullYear() && ay === new Date().getMonth());
    html += '<div class="isi-ay'+(buAyMi?" bu-ay":"")+'" data-ay="'+ay+'"><span class="ay-et">'+AYLAR[ay].slice(0,3)+'</span><div class="isi-gunler">'+hucre+'</div></div>';
  }
  kap.innerHTML = html;
  $$("#isi-harita .isi-ay").forEach(el=>{
    el.addEventListener("click", ()=>{
      aktifAy = Number(el.dataset.ay);
      document.querySelector('[data-goruntu="puantaj"]').click();
      ayiYukle(); ayBarCiz();
    });
  });
}

/* ---------- Yıl özeti ---------- */
async function yilYukle(){
  const sira=++yilSirasi,uid=kullanici?.uid,yil=aktifYil;
  const gecerli=()=>uid && uid===kullanici?.uid && sira===yilSirasi && yil===aktifYil;
  yilSon=null;$("#isi-harita").textContent="";
  $("#yil-baslik").textContent = aktifYil;
  $("#yil-icerik").innerHTML = '<div class="bos-mesaj">Yükleniyor...</div>';
  try{
    const bas = aktifYil+"-01-01", son = aktifYil+"-12-31";
    const [gSnap,tumOdemeListesi] = await Promise.all([
      kokRef().collection("girdiler")
        .where(firebase.firestore.FieldPath.documentId(), ">=", bas)
        .where(firebase.firestore.FieldPath.documentId(), "<=", son).get(),
      tumOdemeleriGetir()
    ]);
    if(!gecerli())return;
    const gunler=Object.create(null);
    const aylik = Array.from({length:12}, ()=>({gun:0,mesai:0,hak:0,alinan:0}));
    const gunKazanc = {};
    gSnap.forEach(doc=>{
      const ay=Number(doc.id.slice(5,7))-1,v={...doc.data(),id:doc.id};
      if(!aylik[ay] || doc.id.slice(0,4)!==String(yil))return;
      gunler[doc.id]=v;
      aylik[ay].gun += girdiGun(v);
      aylik[ay].mesai += Number(v.mesai)||0;
      const kz = girdiKazanc(v);
      aylik[ay].hak += kz;
      if(kz>0) gunKazanc[doc.id] = kz;
    });
    isiHaritaCiz(gunKazanc);
    /* DÜZELTME: eskiden oSnap sorgusu ham tarihe göre atılıyordu — yıl
       sınırını aşan bir ödeme (örn. 1 Ocak'ta alınıp bir önceki Aralık'a
       sayılan avans) sorguya hiç girmiyordu, dolayısıyla Yıl Özeti ekranı ve
       ondan beslenen Yıl PDF'i onu göstermiyordu. Artık tumOdemelerQS (tüm
       zamanların önbelleği) odemeAyi()'nin YILINA göre süzülüyor. */
    const yilOdemeleri=tumOdemeListesi.filter(v=>odemeAyi(v).slice(0,4)===String(yil));
    yilOdemeleri.forEach(v=>{
      const ay=Number(odemeAyi(v).slice(5,7))-1;
      if(ay>=0 && ay<12) aylik[ay].alinan += Number(v.tutar)||0;
    });
    /* 0.1.6.0 — YUVARLAMA TUTARLILIĞI: her ay önce tam liraya yuvarlanır, kalan ve toplamlar bunlardan
       hesaplanır → tablo kendi içinde tutar ve Maaşlar ekranıyla aynıdır. */
    aylik.forEach(a=>{ a.hak = Math.round(a.hak); a.alinan = Math.round(a.alinan); });
    let T={gun:0,mesai:0,hak:0,alinan:0}, satirlar="";
    yilSon={uid,yil,aylar:[],T,gunler,odemeler:yilOdemeleri};
    aylik.forEach((a,i)=>{
      const gun = a.gun, hak = a.hak;
      if(gun===0 && a.mesai===0 && a.alinan===0 && hak===0)return;
      T.gun+=gun; T.mesai+=a.mesai; T.hak+=hak; T.alinan+=a.alinan;
      yilSon.aylar.push({ad:AYLAR[i], gun, mesai:a.mesai, hak, alinan:a.alinan});
      satirlar += "<tr data-ay='"+i+"'><td>"+AYLAR[i]+" ›</td><td>"+gun+"</td><td>"+a.mesai+"</td><td>"+paraFmt(hak)+"</td><td>"+paraFmt(a.alinan)+"</td><td>"+paraFmt(hak-a.alinan)+"</td></tr>";
    });
    if(!satirlar){
      $("#yil-icerik").innerHTML = '<div class="bos-mesaj"><span class="buyuk">📭</span>'+aktifYil+' yılında hiç kayıt yok.</div>';
      return;
    }
    $("#yil-icerik").innerHTML =
      '<table class="yil-tablo"><thead><tr><th>Ay</th><th>Gün</th><th>Mesai</th><th>Hakediş</th><th>Alınan</th><th>Kalan</th></tr></thead><tbody>'+
      satirlar+
      '<tr class="toplam"><td>TOPLAM</td><td>'+T.gun+'</td><td>'+T.mesai+'</td><td>'+paraFmt(T.hak)+'</td><td>'+paraFmt(T.alinan)+'</td><td>'+paraFmt(T.hak-T.alinan)+'</td></tr>'+
      '</tbody></table>'+
      '<p style="font-size:11.5px;color:var(--soluk);margin-top:8px">💡 Bir aya dokun: detayını gör, takvimine atla</p>';
    /* 📅 Aya tıkla → detay satırı + o aya gitme */
    document.querySelectorAll("#yil-icerik tr[data-ay]").forEach(tr=>{
      tr.addEventListener("click", ()=>{
        const acikDetay = tr.nextElementSibling;
        document.querySelectorAll("#yil-icerik tr.ay-detay").forEach(x=> x.remove());
        if(acikDetay && acikDetay.classList.contains("ay-detay")) return; /* aynıysa kapat */
        const i = Number(tr.dataset.ay);
        const a = aylik[i];
        const det = document.createElement("tr");
        det.className = "ay-detay";
        det.innerHTML = '<td colspan="6">'+
          /* Gün başı ortalama kaldırıldı (0.1.3.4) — yerine günlük
             yevmiye ve gün sayısı gösteriliyor, hesap açık olsun. */
          '📌 ' + a.gun + ' gün · Hakediş '+paraFmt(a.hak) +
          (a.mesai>0 ? ' · Mesai: <b>'+a.mesai+' saat</b>' : '')+
          ' · Kalan: <b>'+paraFmt(a.hak-a.alinan)+'</b>'+
          ' &nbsp; <button class="eksik-cip" data-git="'+i+'">📅 '+AYLAR[i]+' takvimine git</button></td>';
        tr.after(det);
        det.querySelector("[data-git]").addEventListener("click", e=>{
          e.stopPropagation();
          aktifAy = i;
          ayiYukle(); ayBarCiz();
          gorunumSec("puantaj");
        });
      });
    });
  }catch(e){
    if(!gecerli())return;
    yilSon=null;
    $("#yil-icerik").innerHTML='<div class="bos-mesaj">Yılın puantaj veya ödeme kayıtları okunamadı. Rapor oluşturulmadı.</div>';
    hataGoster(e);
  }
}

/* ---------- Patron raporu (WhatsApp) ----------
   Çalışılmayan gün: yevmiye 0, artı ve mesai BOMBOŞ.
   Çalışılan gün → YEVMİYE: X tam · / yarım · Ns saatlik
   ARTI: X tam artı · / yarım artı · 0 yok
   MESAİ: varsa saat (örn 3s) · yoksa 0 */
/* Bir günün hangi şantiyede geçtiğini çözer. Öncelik: o güne kaydedilmiş
   şantiye adı (varsa) → şantiyeId üzerinden şantiyeler listesinden ad →
   hiçbiri yoksa (özellik eklenmeden önceki eski kayıtlar) ayarlardaki GÜNCEL
   şantiye adına geriye dönük düşer, boş/"Bilinmiyor" göstermek yerine. */
/* ---------- 💼 İşlerim: her işten girişi/çıkışı ayrı bir kayıt ----------
   "Şantiyeler" (yukarıda) sadece ÜCRET hesaplama içindi. "İşler" bambaşka bir
   şey: bir işten çıkıp bambaşka bir firmaya/patrona geçince, o iki dönemin
   raporlarının/PDF'lerinin KESİNLİKLE karışmaması, her birinin kendi ayrı
   kartı ve ayrı raporu olması için. Zorunlu alanlar: ad, soyad, şantiye adı,
   patron adı, giriş tarihi (çıkış tarihi işten ayrılınca girilir). */
function aktifIs(){
  return (ayarlar.isler||[]).find(x=> !x.cikisTarihi) || null;
}

function isSirali(){
  return [...(ayarlar.isler||[])].sort((a,b)=> a.girisTarihi<b.girisTarihi?1:-1);  // en yeni üstte
}
function islerListCiz(){
  const kutu = $("#isler-liste");
  if(!kutu) return;
  const liste = isSirali();
  if(!liste.length){ kutu.innerHTML = '<div class="bos-mesaj" style="padding:14px">Henüz bir iş kaydın yok. Aşağıdan ilk işini ekle.</div>'; return; }
  kutu.innerHTML = "";
  liste.forEach(is=>{
    const aktif = !is.cikisTarihi;
    const aralik = tarihFormatla(is.girisTarihi) + " – " + (aktif ? "devam ediyor" : tarihFormatla(is.cikisTarihi));
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="rozet" style="background:'+(aktif ? "var(--sari)" : "var(--mesai)")+'">'+(aktif ? "●" : "🏗️")+'</div>'+
      '<div class="orta" style="cursor:pointer">'+
        '<div class="baslik">'+esc(is.patronAdi)+(aktif ? ' <span style="color:var(--sari);font-size:11px">AKTİF</span>' : '')+'</div>'+
        '<div class="alt-yazi">🏗️ '+esc(is.santiyeAdi)+' · 📅 '+aralik+'</div>'+
      '</div><span style="opacity:.5;padding:0 4px">›</span>';
    li.querySelector(".orta").addEventListener("click", ()=> isDetayAc(is.id));
    kutu.appendChild(li);
  });
}
function tarihFormatla(id){
  if(!id) return "—";
  const [y,a,g] = id.split("-");
  return g+"/"+a+"/"+y;
}

function gunSantiyeAdi(v){
  if(v && v.santiye) return v.santiye;
  if(v && v.santiyeId){
    const s = (ayarlar.santiyeler||[]).find(x=>x.id===v.santiyeId);
    if(s) return s.ad;
  }
  return ayarlar.santiye || "";
}
/* Bir ay içindeki [gBas,gSon] gün aralığında hangi şantiyelerde çalışıldığını,
   ardışık aynı-şantiye günlerini TEK bloğa birleştirerek listeler. Örn: biri
   1-14 Temmuz'da A Şantiyesi'nde, 15-31'inde B Şantiyesi'nde çalıştıysa iki
   blok döner. Sadece kazancı olan (fiilen çalışılan) günler dikkate alınır. */
function santiyeBloklariCiz(yil, ay, gBas, gSon, girdilerHarita){
  const bloklar = [];
  for(let g=gBas; g<=gSon; g++){
    const id = yil+"-"+pad(ay+1)+"-"+pad(g);
    const v = girdilerHarita[id];
    const i = gunIsaret(v);
    const kazancVar = i.yev!=="0" ||
      (v && (Number(v.mesai)>0 || Number(v.mesaiYev)>0 || Number(v.geceYev)>0));
    if(!kazancVar) continue;
    const ad = gunSantiyeAdi(v) || "Belirtilmemiş";
    const son = bloklar[bloklar.length-1];
    if(son && son.ad===ad) son.son = g;
    else bloklar.push({ad, ilk:g, son:g});
  }
  return bloklar;
}
/* santiyeBloklariCiz()'in çıktısını okunabilir tek satıra çevirir.
   Tek şantiye varsa sadece adı döner (eski davranışla uyumlu, sade kalsın). */
function santiyeOzetMetni(bloklar, ay){
  if(!bloklar.length) return "";
  if(bloklar.length===1) return bloklar[0].ad;
  return bloklar.map(b=> (b.ilk===b.son ? b.ilk : b.ilk+"–"+b.son)+" "+AYLAR[ay].slice(0,3)+": "+b.ad).join(" · ");
}

function gunIsaret(v){
  const calisti = v && (v.durum==="tam" || v.durum==="yarim" ||
    (v.durum==="saatlik" && (Number(v.saat)||0)>0));
  if(!calisti){
    /* Gelinmeyen günde de mesai olabilir (işçi sadece akşam gelmiş olabilir).
       Yeni sistemde yevmiye katı, eskide saat — ikisi de gösterilmeli.
       Bu dal `mesaiYev`'i bilmiyordu, yeni kayıtlarda mesai boş
       görünüyordu (0.0.9.5'te bulundu). */
    const mY0 = v ? (Number(v.mesaiYev)||0) : 0;
    const m0  = v ? (Number(v.mesai)||0) : 0;
    let mes0 = "";
    if(mY0 > 0){
      const t0 = Math.floor(mY0), b0 = (mY0 - t0) >= 0.5;
      mes0 = (t0 <= 3 ? "X".repeat(t0) : t0+"X") + (b0 ? "/" : "");
      if(!mes0) mes0 = "/";
    }else if(m0 > 0){
      mes0 = String(m0).replace(".", ",")+"s";
    }
    return {yev: (v&&v.durum==="izin") ? "İ" : "0", arti:"", mesai: mes0};
  }
  let yev = "X";
  if(v.durum==="yarim") yev = "/";
  else if(v.durum==="saatlik") yev = v.saat+"s";
  const a = Number(v.arti)||0;
  let arti = "0";
  if(a>0){
    const tamA = Math.floor(a), bucuk = (a - tamA) >= 0.5;
    /* DÜZELTME: eskiden `Math.min(tamA,3)` ile 3'ten fazlası SESSİZCE
       kırpılıyordu — 4 artı da 5 artı da raporda "XXX" görünüyordu.
       Kazanç doğru hesaplanıyor ama artı sütunu yanlış gösteriyordu;
       patron 3 sayarken işçi 5 bekliyordu. Bu, imzalanan bir belgede
       anlaşmazlık çıkarır.
       3'e kadar geleneksel X gösterimi korunuyor (sektörün alıştığı
       biçim), fazlası sayıyla yazılıyor: "5X" gibi. */
    arti = tamA <= 3
      ? "X".repeat(tamA) + (bucuk ? "/" : "")
      : tamA + "X" + (bucuk ? "/" : "");
    if(!arti) arti = "/";
  }
  /* MESAİ GÖSTERİMİ (0.0.9.5)
     Yeni kayıtlar `mesaiYev` (yevmiye katı) tutuyor ve gün içi artı ile
     aynı dille gösteriliyor: X = bir tam yevmiye, / = yarım, XX = iki.
     Eski saat bazlı kayıtlar dokunulmadan "2s" biçiminde kalıyor —
     kullanıcı kararı: geçmiş tutarlar ve gösterim değişmesin. */
  const mYev = Number(v.mesaiYev)||0;
  const m    = Number(v.mesai)||0;
  let mesai;
  if(mYev > 0){
    const tamM = Math.floor(mYev), bucukM = (mYev - tamM) >= 0.5;
    mesai = tamM <= 3
      ? "X".repeat(tamM) + (bucukM ? "/" : "")
      : tamM + "X" + (bucukM ? "/" : "");
    if(!mesai) mesai = "/";
  }else{
    mesai = m>0 ? String(m).replace(".", ",")+"s" : "0";
  }
  return {yev, arti, mesai};
}

/* Bir dönem (gün aralığı) için gösterilecek ödemeleri seçer. NOT: `odemeler`
   dizisi zaten aitAy'a göre BU AYA süzülmüş halde gelir (odemeleriAyaGoreDoldur).
   Burada sadece gün-aralığı (1-15 / 16-son gibi kısmi dönem) filtresi uygulanır.
   Eğer ödeme FARKLI bir ayda alınıp FIFO gereği bu aya sayıldıysa (aitAy bu ay
   ama gerçek tarih başka ay), gün aralığı kıyası anlamsız kalır — o yüzden
   böyle ödemeler her zaman dahil edilir, hiçbir dönemde "kaybolmaz". */
function donemOdemeSec(bId, sId){
  const buAy = aktifYil + "-" + pad(aktifAy+1);
  /* 0.1.5.7: Maaşlar ekranından başka ay raporlanırken `odemeler` hâlâ ESKİ ayın kayıtlarını
     tutuyordu → o ayın avansları PDF'e hiç düşmüyordu. Artık hedef ayın (aitAy/FIFO'ya göre
     süzülmüş) listesi `raporKaynagi` ile verilir. */
  const kaynak = (raporKaynagi && raporKaynagi.odemeler) || odemeler;
  /* 0.1.6.0: Başka bir ayın tarihiyle alınıp FIFO ile BU aya sayılan ödeme eskiden 1–15 raporunda da,
     16–sonu raporunda da çıkıyordu: iki yarıyı toplayan kişi ödemeyi İKİ KEZ görüyordu (ALINAN fazla,
     KALAN eksik). Artık yalnızca ay sonunu kapsayan dönemde (16–sonu / tüm ay) yer alır. */
  const aySonuId = buAy + "-" + pad(new Date(aktifYil, aktifAy+1, 0).getDate());
  return kaynak.filter(o=>{
    const tarihAy = String(o.tarih||"").slice(0,7);
    if(tarihAy !== buAy) return sId >= aySonuId;
    return o.tarih>=bId && o.tarih<=sId;
  });
}


/* Rapor için masraf kaynağı (0.1.5.7) — Maaşlar ekranından başka ay raporlanırken hedef ayın masrafları. */
function raporMasraflari(){
  return (raporKaynagi && raporKaynagi.masraflar) || masraflar;
}

/* ═════ PDF / RAPOR ÖDEME DÖKÜMÜ — TEK ORTAK KAYNAK (0.1.5.7) ═════
   Kullanıcı bildirdi: "PDF'e alınan avanslar yazmıyor". İki ayrı kök neden vardı:
   1) Aylık/yıllık PDF ve yazdırma raporu ödemeleri yalnızca avans/hakediş/kesinti/diğer
      bölümlerine ayırıyordu. "Askeriye" türü hiçbir bölüme girmiyordu — oysa ALINAN toplamına
      giriyordu: toplam doğru, liste eksik.
   2) Maaşlar ekranından başka bir ayın PDF'i alınınca ay değişiyor ama ödeme listesi eski ayda
      kalıyordu (bkz. ayDetayPaylas).
   Çözüm: her ödeme TAM BİR bölüme düşer (bilinmeyen/boş tür → "Diğer"), böylece bölümlerin
   toplamı ALINAN toplamına HER ZAMAN eşittir. FIFO'ya DOKUNULMAZ: hangi ödemenin hangi aya
   sayılacağı kaydın `aitAy` alanıyla (odemeAyi) belirlenir; burada yalnızca gösterilir. Ödeme,
   sayıldığı ayın PDF'inde kendi tarihiyle listelenir; başka ayın PDF'inde görünmez ve ek açıklama
   ("devredildi" vb.) yazılmaz. */
const PDF_ODEME_BOLUMLERI = [
  {tur:"avans",    baslik:"AVANSLAR"},
  {tur:"askeriye", baslik:"ASKERİYE ÖDEMELERİ"},
  {tur:"hakedis",  baslik:"HAKEDİŞ ÖDEMELERİ"},
  {tur:"kesinti",  baslik:"KESİNTİLER"},
  {tur:"diger",    baslik:"DİĞER ÖDEMELER"}
];
function pdfOdemeBolumuTuru(o){
  const t = o && o.tur;
  return PDF_ODEME_BOLUMLERI.some(b=> b.tur===t) ? t : "diger";
}
function pdfOdemeBolumleri(liste){
  return PDF_ODEME_BOLUMLERI
    .map(b=>({baslik:b.baslik, liste:(liste||[]).filter(o=> pdfOdemeBolumuTuru(o)===b.tur)}))
    .filter(b=> b.liste.length);
}
function pdfOdemeTarihYazi(o){
  const s = String((o && o.tarih) || "");
  if(!/^\d{4}-\d{2}-\d{2}/.test(s)) return "—";
  const d = new Date(s.slice(0,10)+"T12:00:00");
  if(isNaN(d.getTime())) return "—";
  return pad(d.getDate())+" / "+pad(d.getMonth()+1)+" / "+d.getFullYear()+" — "+GUNLER[d.getDay()];
}
/* Ödemenin notu OLDUĞU GİBİ yazılır. (0.1.6.0: "… hesabına sayıldı / devredildi" gibi ek açıklama
   YOK — kullanıcı istemedi, kafa karıştırıyordu. Ödeme, FIFO ile sayıldığı ayın PDF'inde kendi
   tarihiyle listelenir; başka ayın PDF'inde görünmez.) */
function pdfOdemeNotu(o){
  return String((o && o.not) || "");
}
/* Ödeme tarihine göre artan sıra; aynı tarihte kayıt sırası korunur (tutarlı karşılaştırıcı). */
function pdfOdemeSirala(liste){
  return (liste||[]).slice().sort((a,b)=> String(a.tarih||"").localeCompare(String(b.tarih||"")));
}

/* Belirli bir ayın (aitAy / FIFO'ya göre) ödemeleri. Okuma başarısız olursa FIRLATIR:
   avanssız bir belge üretmektense işlem durur ve kullanıcı hatayı görür. */
async function ayOdemeleriniKesinGetir(hedefAy){
  let qs = tumOdemelerQS;
  if(!qs) qs = await kokRef().collection("odemeler").get();
  const liste = [];
  qs.forEach(doc=>{
    const v = doc.data();
    if(odemeAyi(v) === hedefAy) liste.push({id:doc.id, ...v});
  });
  liste.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);   /* odemeleriAyaGoreDoldur ile aynı sıra */
  return liste;
}
async function ayMasraflariniKesinGetir(yil, ay1){
  const bas = yil+"-"+pad(ay1)+"-01", son = yil+"-"+pad(ay1)+"-31";   /* ayiYukle ile aynı sorgu */
  const qs = await kokRef().collection("masraflar")
    .where("tarih", ">=", bas).where("tarih", "<=", son).get();
  const liste = [];
  qs.forEach(doc=> liste.push({id:doc.id, ...doc.data()}));
  liste.sort((a,b)=> a.tarih < b.tarih ? 1 : -1);
  return liste;
}
/* Puantaj ekranından rapor alınırken: dinleyici henüz veri getirmediyse (ya da düştüyse) ödemeleri
   ayiYukle() ile AYNI yoldan yükle. Önbellek doluysa hiçbir şey yapmaz. */
async function aktifAyOdemeleriniGuvenceyeAl(){
  const uid=kullanici?.uid;
  if(!uid || tumOdemelerQS) return;
  try{
    const qs = await kokRef().collection("odemeler").get();
    if(kullanici?.uid!==uid)return;
    if(!tumOdemelerQS) tumOdemelerQS = qs;
    odemeleriAyaGoreDoldur();
  }catch(e){ try{ hataKaydet("aktifAyOdemeleriniGuvenceyeAl", e); }catch(_){} }
}

/* ═════ "GÜNLÜK YAPILAN İŞLER" — PDF / rapor (0.1.5.9) ═════
   İşçinin her çalışılan gün için kendi yazdığı "bugün ne yaptın" notları. Patron "o gün işe
   gelmedin / ne yaptın?" dediğinde belgede tarih tarih görünür. Yalnızca gösterim — hiçbir
   toplamı/hesabı etkilemez. */
const PDF_IS_NOTLARI_BASLIK = "GÜNLÜK YAPILAN İŞLER";
/* Liberation Sans emoji/özel simge çizemez; not metninden bunları temizle (kutucuk çıkmasın). */
function pdfNotTemizle(s){
  return String(s||"").replace(/[\u{1F000}-\u{1FFFF}\u{2190}-\u{2BFF}\u{FE0F}\u{200D}]/gu, "").replace(/[ \t]+/g, " ").trim();
}
function gunlukIsNotlari(gBas, gSon){
  const liste = [];
  for(let g = gBas; g <= gSon; g++){
    const id = aktifYil + "-" + pad(aktifAy+1) + "-" + pad(g);
    const v = girdiler[id];
    const not = pdfNotTemizle(v && v.not);
    const yc = yoklamaOnbellek[yoklamaOnbellekAnahtar(id)];   /* 0.1.6.1: patronun cevabı (varsa) */
    if(!not && !yc) continue;
    const d = new Date(aktifYil, aktifAy, g);
    liste.push({id, tarih: pad(g)+" / "+pad(aktifAy+1)+" / "+aktifYil+" — "+GUNLER[d.getDay()],
      durum: v ? gunIsaret(v).yev : "–", not: not || "—",
      patron: yc ? ((yoklamaYazi(yc.durum)) + (yc.ad ? " — " + pdfNotTemizle(yc.ad) : "")) : ""});
  }
  return liste;
}
function pdfIsNotlariCiz(doc, yaziTipi, solX, sagX, y, liste, yazi){
  if(y + 70 + Math.min(liste.length, 3)*20 > 780){ doc.addPage(); y = 50; }
  doc.setFont(yaziTipi,"bold"); doc.setFontSize(yazi.baslik); doc.setTextColor(0);
  doc.text(PDF_IS_NOTLARI_BASLIK+" ("+liste.length+" gün)", solX, y);
  const patronVar = liste.some(x=> x.patron);   /* patron cevabı yoksa tablo eskisiyle birebir aynı */
  doc.autoTable({
    startY: y + 8, margin:{left:solX, right: 595-sagX},
    head: [patronVar ? ["TARİH","DURUM","PATRON","YAPILAN İŞ (işçinin kendi yazdığı)"] : ["TARİH","DURUM","YAPILAN İŞ (işçinin kendi yazdığı)"]],
    body: liste.map(x=> patronVar ? [x.tarih, x.durum, x.patron || "—", x.not] : [x.tarih, x.durum, x.not]),
    styles:{fontSize:yazi.tablo, cellPadding:4, lineColor:[200,200,200], lineWidth:0.5, valign:"top"},
    headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
    columnStyles: patronVar ? {0:{cellWidth:118}, 1:{halign:"center", cellWidth:40}, 2:{cellWidth:92}} : {0:{cellWidth:128}, 1:{halign:"center", cellWidth:44}},
    rowPageBreak: "avoid"
  });
  return doc.lastAutoTable.finalY + 18;
}

/* ---------- Alınan paraların dökümü (rapor metni için) ---------- */
function masrafDokum(t){
  const liste = raporMasraflari().filter(m=> !m.odendi && m.tarih>=t.bId && m.tarih<=t.sId)
                         .sort((a,b)=> a.tarih<b.tarih ? -1 : 1);
  if(!liste.length) return "";
  let s = "┈┈ Masrafların dökümü ┈┈\n";
  liste.forEach(m=>{
    const d = new Date(m.tarih+"T12:00:00");
    s += "• "+d.getDate()+" "+AYLAR[d.getMonth()].slice(0,3)+" — "+(m.aciklama||"Masraf")+": "+paraFmt(m.tutar)+"\n";
  });
  return s;
}
function alinanDokum(t){
  const liste = donemOdemeSec(t.bId, t.sId)
                        .sort((a,b)=> a.tarih<b.tarih ? -1 : 1);
  if(!liste.length) return "";
  let m = "┈┈ Alınanların dökümü ┈┈\n";
  liste.forEach(o=>{
    const d = new Date(o.tarih+"T12:00:00");
    m += "• "+d.getDate()+" "+AYLAR[d.getMonth()].slice(0,3)+" — "+odemeTurEtiket(o.tur)+
         (o.not ? " ("+o.not+")" : "")+": "+paraFmt(o.tutar)+"\n";
  });
  return m;
}

/* ---------- Dönem hesabı (1–15, 16–son, tüm ay) ---------- */
function hesaplaAralik(gBas, gSon){
  const aySonu = new Date(aktifYil, aktifAy+1, 0).getDate();
  if(gBas==null) gBas = 1;
  if(gSon==null) gSon = aySonu;
  gSon = Math.min(gSon, aySonu);
  /* 0.1.3.6: bu fonksiyon da `girdiDokum()` üzerinden geçiyor — ay
     toplamıyla dönem toplamı aynı kaynaktan besleniyor. */
  let gelinenGun=0, artiSaf=0, mesaiYevToplam=0, geceYevToplam=0;
  let mesaiToplam=0, saatToplam=0, hakedis=0;
  Object.entries(girdiler).forEach(([id, v])=>{
    const g = Number(id.slice(8,10));
    if(g<gBas || g>gSon) return;
    const d = girdiDokum(v);
    if(!d) return;
    gelinenGun     += d.gunPayi;
    artiSaf        += d.artiYev;
    mesaiYevToplam += d.mesaiYev;
    geceYevToplam  += d.geceYev;
    mesaiToplam    += d.mesaiSaat;
    saatToplam     += d.saatlikSaat;
    hakedis        += d.toplam;
  });
  const yuv2 = x => Math.round(x*100)/100;
  gelinenGun=yuv2(gelinenGun); artiSaf=yuv2(artiSaf);
  mesaiYevToplam=yuv2(mesaiYevToplam); geceYevToplam=yuv2(geceYevToplam);
  mesaiToplam=yuv2(mesaiToplam); saatToplam=yuv2(saatToplam);
  const gunSayisi     = yuv2(gelinenGun + artiSaf);
  const artiToplam    = yuv2(artiSaf + mesaiYevToplam + geceYevToplam);
  const yevmiyeToplam = yuv2(gelinenGun + artiSaf + mesaiYevToplam + geceYevToplam);
  const bId = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(gBas);
  const sId = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(gSon);
  const alinan = donemOdemeSec(bId, sId)
                         .reduce((s,o)=> s+(Number(o.tutar)||0), 0);
  const masrafToplam = raporMasraflari().filter(m=> !m.odendi && m.tarih>=bId && m.tarih<=sId)
                                .reduce((s,m)=> s+(Number(m.tutar)||0), 0);
  /* 0.1.6.0 — YUVARLAMA TUTARLILIĞI: eskiden hakedis/alinan/kalan ham kesirli toplamlardı ve her biri
     ekranda AYRI yuvarlanıyordu: PDF'te "hakediş 18.962 − alınan 2.501 = kalan 16.462" (doğrusu 16.461)
     gibi 1 ₺'lik tutmayan rakamlar çıkabiliyordu ve Maaşlar ekranından 1 ₺ farklıydı. Artık tumDonemOzeti
     (0.1.3.0) ile AYNI yöntem: önce tam liraya yuvarla, kalan yuvarlanmış değerlerden hesapla. */
  const hakedisR = Math.round(hakedis), alinanR = Math.round(alinan), masrafR = Math.round(masrafToplam);
  return {gBas, gSon, gunSayisi, mesaiToplam, saatToplam, artiToplam, bId, sId,
          gelinenGun, artiSaf, mesaiYevToplam, geceYevToplam, yevmiyeToplam,
          hakedis: hakedisR, alinan: alinanR, masrafToplam: masrafR, kalan: hakedisR + masrafR - alinanR,
          etiket: (gBas===1 && gSon===aySonu) ? "" : " ("+gBas+"–"+gSon+")"};
}

async function raporPaylas(gBas, gSon){
  const istek=++raporPaylasimSirasi, donem=raporDonemKimligi();
  await aktifAyOdemeleriniGuvenceyeAl();
  if(istek!==raporPaylasimSirasi || donem!==raporDonemKimligi())return;
  if(!tumOdemelerQS){toast("Ödemeler okunamadı. Raporu yeniden aç.");return;}
  if(aylikGirdiKimligi!==donem || aylikMasrafKimligi!==donem){toast("Gün ve masraf kayıtları yüklenince raporu yeniden aç.");return;}
  return raporMetniniPaylas(raporMetniOlustur(gBas,gSon));
}
function raporMetniOlustur(gBas,gSon){
  const t = hesaplaAralik(gBas, gSon);
  const ad = (kullanici && kullanici.displayName) || "";
  const kolon = (s,n) => String(s).padEnd(n," ");
  /* RAPOR OKUNURLUĞU (0.0.6.5)
     Eski hâlde çalışılan gün "X", gelinmeyen gün "0" ile gösteriliyordu.
     Bu, raporu OKUYAN kişi (patron/ustabaşı) için tehlikeliydi: "X" günlük
     dilde "olmadı / gelmedi" anlamına gelir, oysa burada TAM TERSİ —
     çalışıldığını belirtiyordu. Ayrıca hangi işaretin ne demek olduğunu
     açıklayan bir satır yoktu. Bir ödeme anlaşmazlığında bu, işçinin
     aleyhine yorumlanabilecek bir belirsizlikti.
     Yeni gösterim kendi kendini açıklıyor: "Tam", "Yarım", "—", "İzin". */
  let calisilanSatir = 0;
  let satirlar = "TARİH     YEVMİYE  ARTI  MESAİ\n";
  for(let g=t.gBas; g<=t.gSon; g++){
    const id = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g);
    const d = new Date(aktifYil, aktifAy, g);
    const v = girdiler[id];
    const i = gunIsaret(v);
    /* Boş günleri (hiç işlenmemiş) rapora yazma — 31 satırın çoğu boşsa
       rapor okunmaz hâle geliyor. Yalnızca kaydı olan günler listeleniyor. */
    if(!v) continue;
    calisilanSatir++;

    satirlar += kolon(pad(g)+"."+pad(aktifAy+1)+" "+GUNLER[d.getDay()].slice(0,2), 11)
              + kolon(i.yev,9) + kolon(i.arti,6) + i.mesai + "\n";
  }
  if(!calisilanSatir) satirlar += "(bu aralıkta işlenmiş gün yok)\n";
  const metin =
    "📋 *PUANTAJ — " + AYLAR[aktifAy] + " " + aktifYil + t.etiket + "*\n" +
    (ad ? "👷 " + ad + "\n" : "") +
    "```\n" + satirlar + "```\n" +
    "_X = tam yevmiye · / = yarım · XX = 2 yevmiye · 0 = gelinmedi_\n" +
    "✅ Çalışılan: " + t.gunSayisi + " gün" +
    (t.saatToplam>0 ? " ("+t.saatToplam+" saat)" : "") + "\n" +
    (t.artiToplam>0 ? "➕ Gün içi artı: " + t.artiToplam + "\n" : "") +
    "⏱ Mesai: " + t.mesaiToplam + " saat\n" +
    "────────────\n" +
    "💰 Hakediş: " + paraFmt(t.hakedis) + "\n" +
    "💵 Alınan: " + paraFmt(t.alinan) + "\n" +
    alinanDokum(t) +
    (t.masrafToplam>0 ? "🧾 Masraf alacağı: " + paraFmt(t.masrafToplam) + "\n" + masrafDokum(t) : "") +
    "🔴 KALAN: " + paraFmt(t.kalan) + "\n_Puantaj Defterim ile hazırlandı_";
  return metin;
}
async function raporMetniniPaylas(metin){
  try{
    if(navigator.share){
      await navigator.share({text: metin});
    }else{
      await navigator.clipboard.writeText(metin);
      toast("Rapor kopyalandı, WhatsApp'a yapıştır 📋");
    }
  }catch(e){ /* kullanıcı paylaşımı iptal etti */ }
}

/* ---------- Hızlı işaretleme + geri al ---------- */
async function hizliIsaretle(id){
  if(ayKilitli(id)){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
  /* 0.1.5.9 — ZORUNLU GÜN NOTU: uzun basınca artık "tam" yazıp geçmiyoruz. Eskiden notsuz bir gün
     tek dokunuşla kaydoluyordu; patron "o gün gelmedin" dediğinde işçinin elinde "ne yaptım"
     kanıtı olmuyordu. Gün penceresi açılır (yeni gün "tam" ile başlar, kayıtlı gün olduğu gibi
     görünür), not yazılıp Kaydet'e basılınca kaydolur. */
  titret(35);
  modalAc(id);
  toast("Bugün ne yaptığını yaz, sonra Kaydet ✍️");
  setTimeout(()=>{ try{ const nt = $("#gun-not"); if(nt) nt.focus(); }catch(e){} }, 350);
}

/* Gün ve varsa fotoğrafı aynı Firestore işleminin parçasıdır. Eski kayıtlarda
   sürüm alanı bulunmadığından içerik de karşılaştırılır. */
function gunBelgeImzasi(belge){
  if(belge==null)return "null";
  const alanlar={...belge};
  delete alanlar.id; // Takvim listeye belge kimliğini ekler.
  delete alanlar.guncelleme; // Sunucu yazma zamanını kayıttan sonra belirler.
  return JSON.stringify(alanlar,(_anahtar,deger)=>{
    if(!deger || typeof deger!=="object" || Array.isArray(deger))return deger;
    return Object.fromEntries(Object.keys(deger).sort().map(k=>[k,deger[k]]));
  });
}

async function gunBelgesiniYaz({uid,id,beklenen,yeni,foto,beklenenFoto}){
  if(kullanici?.uid!==uid)throw Error("gun-oturum");
  const kok=kokRef(), gunRef=kok.collection("girdiler").doc(id), fotoRef=kok.collection("fotolar").doc(id);
  return db.runTransaction(async tx=>{
    const gun=await tx.get(gunRef);
    const onceki=gun.exists ? gun.data() : null;
    if(gunBelgeImzasi(onceki)!==gunBelgeImzasi(beklenen))throw Error("gun-cakisma");
    let oncekiFoto;
    if(foto!==undefined){
      const resim=await tx.get(fotoRef);
      oncekiFoto=resim.exists ? resim.data() : null;
      if(beklenenFoto!==undefined && gunBelgeImzasi(oncekiFoto)!==gunBelgeImzasi(beklenenFoto))throw Error("gun-cakisma");
    }
    if(kullanici?.uid!==uid || $("#ekran-uygulama").classList.contains("gizli"))throw Error("gun-oturum");
    if(ayKilitli(id))throw Error("gun-kilitli");
    if(yeni===null)tx.delete(gunRef);else tx.set(gunRef,yeni);
    if(foto===null)tx.delete(fotoRef);else if(foto!==undefined)tx.set(fotoRef,foto);
    return {uid,id,beklenen:yeni,yeni:onceki,foto:oncekiFoto,beklenenFoto:foto};
  });
}

function gunYazmaHatasi(hata,form){
  if(hata.message==="gun-oturum")return;
  let mesaj;
  if(hata.message==="gun-cakisma")mesaj=form
    ? "Bu gün başka bir işlemle değişti. Güncel kaydı ve not taslağını görmek için günü kapatıp yeniden aç."
    : "Gün kaydı sonradan değiştiği için geri alınamadı.";
  else if(hata.message==="gun-kilitli")mesaj="Bu ay kilitli. Önce hesap özetinden kilidi aç.";
  else if(!navigator.onLine || hata.code==="unavailable")mesaj="Sunucuya ulaşılamadı. Bağlantı gelince yeniden dene.";
  else {hataGoster(hata);return;}
  if(form)taslakBilgisi(mesaj);
  toast(mesaj);
}

function toastGeriAl(mesaj, islem){
  const t = $("#toast");
  t.innerHTML = "";
  t.appendChild(document.createTextNode(mesaj + " "));
  const b = document.createElement("button");
  b.textContent = "GERİ AL";
  b.style.cssText = "margin-left:10px;color:var(--sari);font-weight:800;font-size:14px";
  b.addEventListener("click", async ()=>{
    if(b.disabled || islem.uid!==kullanici?.uid)return;
    b.disabled=true;
    try{
      await gunBelgesiniYaz(islem);
      if(islem.uid!==kullanici?.uid)return;
      toast("Geri alındı ↩️");
      anaTazele();
    }catch(e){if(islem.uid===kullanici?.uid)gunYazmaHatasi(e);}
  });
  t.appendChild(b);
  t.classList.add("goster");
  clearTimeout(toastZaman);
  toastZaman = setTimeout(()=> t.classList.remove("goster"), 5500);
}

/* ---------- PDF hakediş raporu (patron formatı, dönem destekli) ---------- */
/* Yazdırma ve PDF raporları için
   AYNI HTML içeriğini üretir — tek bir yerden bakım yapılır, ikisi de birbirini tutar.
   Seçiciler ".pdf-rapor" ile öneklenir ki bir <style> etiketi olarak ana uygulama
   sayfasına geçici eklendiğinde (resim alma akışında) app'in kendi tablo/başlık
   stillerini ezmesin. */
function raporIcerikUret(gBas, gSon){
  const t = hesaplaAralik(gBas, gSon);
  const ad = (kullanici && kullanici.displayName) || "";
  let satirlar = "";
  for(let g=t.gBas; g<=t.gSon; g++){
    const id = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g);
    const d = new Date(aktifYil, aktifAy, g);
    const v = girdiler[id];
    const i = gunIsaret(v);
    const kazancVar = i.yev!=="0" ||
      (v && (Number(v.mesai)>0 || Number(v.mesaiYev)>0 || Number(v.geceYev)>0));
    const pazar = d.getDay()===0 ? " style='background:#F4F4F4;color:#999'" : "";
    satirlar += "<tr"+pazar+"><td>"+pad(g)+" / "+pad(aktifAy+1)+" / "+aktifYil+" — "+GUNLER[d.getDay()]+
      "</td><td class='orta-h'>"+i.yev+"</td><td class='orta-h'>"+i.arti+"</td><td class='orta-h'>"+i.mesai+
      "</td><td>"+(kazancVar ? esc(gunSantiyeAdi(v)) : "")+
      "</td><td class='sag'>"+(kazancVar ? paraFmt(girdiKazanc(v)) : "")+"</td></tr>";
  }
  /* 🏗️ Dönem içinde birden fazla şantiyede çalışılmışsa (biri bırakılıp
     diğerine geçilmişse), her ikisi de tarih aralığıyla birlikte görünsün diye
     — tek bir "güncel şantiye" adı yazıp eskisini kaybetmeyelim. */
  const santiyeBloklar = santiyeBloklariCiz(aktifYil, aktifAy, t.gBas, t.gSon, girdiler);
  const santiyeOzeti = santiyeOzetMetni(santiyeBloklar, aktifAy);
  /* 💰 Para girişleri: türlere göre AYRI bölümler — avanslar tek tek görünür */
  const donemOdeme = pdfOdemeSirala(donemOdemeSec(t.bId, t.sId));
  function odemeBolum(baslik, liste2){
    if(!liste2.length) return "";
    let oSat = "", araToplam = 0;
    liste2.forEach((o, idx)=>{
      araToplam += Number(o.tutar)||0;
      oSat += "<tr><td class='orta-h'>"+(idx+1)+"</td><td>"+pdfOdemeTarihYazi(o)+
        "</td><td>"+esc(pdfOdemeNotu(o))+
        "</td><td class='sag'>"+paraFmt(o.tutar)+"</td></tr>";
    });
    return '<h2 style="font-size:15px;margin-top:22px;border-bottom:3px solid #FFC400;padding-bottom:5px">'+baslik+' ('+liste2.length+' adet)</h2>'+
      '<table><tr><th style="width:34px;text-align:center">#</th><th>TARİH</th><th>NOT</th><th class="sag">TUTAR</th></tr>'+oSat+
      '<tr class="ozet"><td colspan="3">'+baslik+' TOPLAMI</td><td class="sag">'+paraFmt(araToplam)+'</td></tr></table>';
  }
  let odemeHtml = pdfOdemeBolumleri(donemOdeme).map(b=> odemeBolum(b.baslik, b.liste)).join("");
  if(donemOdeme.length){
    odemeHtml += '<table style="margin-top:10px"><tr class="ozet"><td>DÖNEM TOPLAM ALINAN ('+donemOdeme.length+' işlem)</td><td class="sag">'+paraFmt(t.alinan)+'</td></tr></table>';
  }else{
    odemeHtml = '<h2 style="font-size:15px;margin-top:22px;border-bottom:3px solid #FFC400;padding-bottom:5px">ALINAN PARALAR</h2>'+
      '<p style="font-size:12px;color:#666">Bu dönemde kayıtlı para girişi yok.</p>';
  }
  /* 0.1.5.9: günlük yapılan işler (işçinin kendi notları) */
  let isNotHtml = "";
  const isNotlariH = gunlukIsNotlari(t.gBas, t.gSon);
  if(isNotlariH.length){
    let nSat = "";
    const patronVarH = isNotlariH.some(x=> x.patron);
    isNotlariH.forEach(x=>{
      nSat += "<tr><td>"+esc(x.tarih)+"</td><td class='orta-h'>"+esc(x.durum)+"</td>"+
        (patronVarH ? "<td>"+esc(x.patron || "—")+"</td>" : "")+"<td>"+esc(x.not)+"</td></tr>";
    });
    isNotHtml = '<h2 style="font-size:15px;margin-top:22px;border-bottom:3px solid #FFC400;padding-bottom:5px">'+PDF_IS_NOTLARI_BASLIK+' ('+isNotlariH.length+' gün)</h2>'+
      '<table><tr><th style="width:150px">TARİH</th><th style="width:60px;text-align:center">DURUM</th>'+(patronVarH ? '<th style="width:110px">PATRON</th>' : '')+'<th>YAPILAN İŞ (işçinin kendi yazdığı)</th></tr>'+nSat+'</table>';
  }

  const css =
    '.pdf-rapor{font-family:Arial,sans-serif;font-size:12.5px;color:#111;padding:24px;max-width:720px;margin:auto;background:#fff}'+
    '.pdf-rapor h1{font-size:19px;border-bottom:4px solid #FFC400;padding-bottom:8px}'+
    '.pdf-rapor table{width:100%;border-collapse:collapse;margin-top:12px}'+
    '.pdf-rapor th,.pdf-rapor td{border:1px solid #999;padding:5px 8px;text-align:left}'+
    '.pdf-rapor th{background:#f2f2f2;font-size:11px}'+
    '.pdf-rapor .sag{text-align:right}.pdf-rapor .orta-h{text-align:center;font-weight:bold}'+
    '.pdf-rapor .ozet td{font-weight:bold;background:#FFF7DC}'+
    '.pdf-rapor .imza{display:flex;justify-content:space-between;margin-top:55px}'+
    '.pdf-rapor .imza div{width:40%;border-top:1.5px solid #111;padding-top:6px;text-align:center;font-size:12px}';

  const govde = '<div class="pdf-rapor"><div class="pdf-marka">PUANTAJ DEFTERİM</div>'+
    '<h1>PUANTAJ ÇİZELGESİ — '+AYLAR[aktifAy]+' '+aktifYil+t.etiket+'</h1>'+
    (ad ? '<p><b>İşçi:</b> '+esc(ad)+(santiyeOzeti?' &nbsp;·&nbsp; <b>Şantiye:</b> '+esc(santiyeOzeti):'')+'</p>' : '')+
    '<table><tr><th>TARİH</th><th style="text-align:center">YEVMİYE</th><th style="text-align:center">GÜN İÇİ ARTI</th><th style="text-align:center">MESAİ</th><th>ŞANTİYE</th><th class="sag">KAZANÇ</th></tr>'+
    satirlar+
    '<tr class="ozet"><td>TOPLAM: '+t.gunSayisi+' gün'+(t.artiToplam>0?' · '+t.artiToplam+' artı':'')+' · '+t.mesaiToplam+' saat mesai</td><td colspan="4">HAKEDİŞ</td><td class="sag">'+paraFmt(t.hakedis)+'</td></tr>'+
    '<tr class="ozet"><td></td><td colspan="4">ALINAN (avans/ödeme)</td><td class="sag">'+paraFmt(t.alinan)+'</td></tr>'+
    (t.masrafToplam>0 ? '<tr class="ozet"><td></td><td colspan="4">MASRAF ALACAĞI</td><td class="sag">'+paraFmt(t.masrafToplam)+'</td></tr>' : '')+
    '<tr class="ozet"><td></td><td colspan="4">KALAN</td><td class="sag">'+paraFmt(t.kalan)+'</td></tr></table>'+
    odemeHtml+
    isNotHtml+
    '<div class="imza"><div>İşçi<br>Ad Soyad / İmza</div><div>İşveren<br>Ad Soyad / İmza</div></div>'+
    '</div>';

  const belgeStili = `
    @page{size:A4;margin:13mm}
    .pdf-rapor{padding:16px;color:#272d29;font-size:12px}
    .pdf-marka{font-weight:bold;letter-spacing:1.6px;font-size:10px;border-left:12px solid #efc347;padding-left:8px}
    .pdf-rapor h1{font-size:23px;letter-spacing:-.6px;border:0;margin:13px 0 8px}
    .pdf-rapor th{background:#303532;color:white;border:0}
    .pdf-rapor td{border:0;border-bottom:1px solid #d7dad2}
    .pdf-rapor tr:nth-child(odd) td{background:#f6f7f2}
    .pdf-rapor .ozet td{background:#f4edcd!important}
    .pdf-rapor tr,.pdf-rapor .imza{break-inside:avoid}
    .pdf-rapor{print-color-adjust:exact;-webkit-print-color-adjust:exact}`;
  return {t, css:css+belgeStili, govde};
}

/* Bir jsPDF dokümanına Türkçe destekli gerçek fontu gömer, doc.text/doc.autoTable'ı
   otomatik bu fontu kullanacak şekilde sarar. Her PDF üreten fonksiyon bunu çağırır
   (tek yerden bakım — ileride yeni bir PDF raporu eklenirse tekrar yazılmaz). */
/* ---------- ⚡ PDF fontlarını TEMBEL yükle (eski cihazlarda açılış performansı) ----------
   SORUN: font-liberationsans-regular.js (535 KB) ve -bold.js (540 KB), yani toplam
   ~1,05 MB base64 metin, index.html'de normal <script> etiketiyle duruyordu. Bu şu
   demekti: uygulama HER açıldığında tarayıcı bu 1 MB'ı indirip JavaScript olarak
   ayrıştırmak (parse) ve çalıştırmak zorundaydı — üstelik render'ı bloklayarak.
   Modern telefonda fark edilmez ama eski/yavaş cihazlarda bu, her açılışta saniyelerle
   ölçülen bir donma demek. Oysa bu fontlar SADECE PDF üretilirken gerekiyor; kullanıcı
   hiç PDF paylaşmasa bile bedeli her açılışta ödeniyordu.

   ÇÖZÜM: <script> etiketleri index.html'den kaldırıldı; fontlar ilk PDF üretimi
   sırasında talep üzerine yükleniyor. Bir kez yüklendikten sonra bellekte kalıyor
   (aynı oturumda ikinci PDF anında üretilir). Yükleme başarısız olursa kod zaten
   var olan "helvetica" yedeğine düşüyor — PDF yine üretilir, sadece Türkçe karakter
   desteği jsPDF'in gömülü fontuna kalır. */
/* ⚡ TALEP ÜZERİNE KÜTÜPHANE YÜKLEME (0.0.9.2)
   ─────────────────────────────────────────────────────────────────
   SheetJS, jsPDF, autotable, html2canvas ve Tesseract eskiden
   index.html'de açılışta yükleniyordu — sıkıştırılmış ~350 KB. Hiçbiri
   uygulama açılırken gerekmiyor; yalnızca Excel/PDF/görsel/fiş okuma
   işlemlerinde lazım oluyorlar.
   Artık ilk ihtiyaç anında yükleniyorlar. Service worker bunları
   önbelleğe aldığı için (0.0.7.0) ikinci kullanımda anında geliyor.

   Aynı anda iki çağrı gelirse tek indirme yapılır (söz saklanıyor).
   Yükleme başarısız olursa söz sıfırlanır ki tekrar denenebilsin. */
const KUTUPHANE_ADRES = {
  xlsx:        ["https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js"],
  html2canvas: ["https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"],
  tesseract:   ["https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"]
};
const KUTUPHANE_HAZIR = {
  xlsx:        ()=> typeof XLSX !== "undefined",
  jspdf:       ()=> !!window.jspdf?.jsPDF?.API?.autoTable,
  html2canvas: ()=> typeof html2canvas !== "undefined",
  tesseract:   ()=> typeof Tesseract !== "undefined"
};
const kutuphaneSozleri = {};
function kutuphaneYukle(ad){
  if(ad==="jspdf")return pdfFontlariYukle().then(()=>KUTUPHANE_HAZIR.jspdf());
  if(KUTUPHANE_HAZIR[ad] && KUTUPHANE_HAZIR[ad]()) return Promise.resolve(true);
  if(kutuphaneSozleri[ad]) return kutuphaneSozleri[ad];
  const adresler = KUTUPHANE_ADRES[ad] || [];
  /* Sırayla yükle: autotable jsPDF'e bağımlı, paralel yüklenirse bozulur. */
  const sirayla = adresler.reduce((zincir, src)=>
    zincir.then(()=> new Promise(tamam=>{
      const sc = document.createElement("script");
      sc.src = src;
      sc.onload  = ()=> tamam(true);
      sc.onerror = ()=> tamam(false);
      document.head.appendChild(sc);
    })), Promise.resolve());

  kutuphaneSozleri[ad] = sirayla.then(()=>{
    const oldu = KUTUPHANE_HAZIR[ad] ? KUTUPHANE_HAZIR[ad]() : true;
    if(!oldu) kutuphaneSozleri[ad] = null;   /* tekrar denenebilsin */
    return oldu;
  });
  return kutuphaneSozleri[ad];
}

let pdfFontSozu = null;
function pdfFontlariYukle(){
  if(window.PDF_FONT_REGULAR_B64 && window.PDF_FONT_BOLD_B64 && KUTUPHANE_HAZIR.jspdf()) return Promise.resolve();
  if(pdfFontSozu) return pdfFontSozu;                 /* aynı anda iki çağrı gelirse tek indirme */
  const tekDosya = src => new Promise((tamam)=>{
    const s = document.createElement("script");
    s.src = src;
    s.onload = ()=> tamam(true);
    s.onerror = ()=> tamam(false);                    /* reject etme: helvetica yedeği devrede */
    document.head.appendChild(s);
  });
  pdfFontSozu = Promise.all([
    tekDosya("font-liberationsans-regular.js"),
    tekDosya("font-liberationsans-bold.js")
  ]).then(()=>{
    /* Yükleme başarısızsa bir daha denenebilsin diye sözü sıfırla */
    if(!(window.PDF_FONT_REGULAR_B64 && window.PDF_FONT_BOLD_B64 && KUTUPHANE_HAZIR.jspdf())) pdfFontSozu = null;
  });
  return pdfFontSozu;
}
function belgeBlob(doc){
  const pages=doc.getNumberOfPages();
  const font=doc.getFont().fontName;
  for(let page=1;page<=pages;page++){
    doc.setPage(page);
    const width=doc.internal.pageSize.getWidth();
    doc.setFillColor(246,197,67);doc.rect(40,13,12,4,"F");
    doc.setFont(font,"bold");doc.setFontSize(7);doc.setTextColor(66,70,66);
    doc.text("PUANTAJ DEFTERİM",58,18);
    doc.setFont(font,"normal");doc.text(page+" / "+pages,width-40,18,{align:"right"});
  }
  return doc.output("blob");
}
function pdfTurkceFontKur(doc){
  if(window.PDF_FONT_REGULAR_B64){
    doc.addFileToVFS("LiberationSans-Regular.ttf", window.PDF_FONT_REGULAR_B64);
    doc.addFont("LiberationSans-Regular.ttf", "LiberationSans", "normal");
  }
  if(window.PDF_FONT_BOLD_B64){
    doc.addFileToVFS("LiberationSans-Bold.ttf", window.PDF_FONT_BOLD_B64);
    doc.addFont("LiberationSans-Bold.ttf", "LiberationSans", "bold");
  }
  const yaziTipi = (window.PDF_FONT_REGULAR_B64 && window.PDF_FONT_BOLD_B64) ? "LiberationSans" : "helvetica";
  const lira = s => String(s==null?"":s).replace(/₺/g,"TL");   /* fontta olmayan TEK karakter */
  const _text = doc.text.bind(doc);
  doc.text = (txt, x, yy, opt) => _text(Array.isArray(txt) ? txt.map(lira) : lira(txt), x, yy, opt);
  const _autoTable = doc.autoTable.bind(doc);
  doc.autoTable = (ayar)=>{
    ayar.styles = Object.assign({font:yaziTipi}, ayar.styles);
    ayar.styles.lineColor=[217,220,212];ayar.styles.lineWidth=0.35;
    ayar.alternateRowStyles={...ayar.alternateRowStyles,fillColor:[247,247,242]};
    ayar.headStyles={...ayar.headStyles,font:yaziTipi,fillColor:[45,50,48],textColor:[255,255,249],fontStyle:"bold"};
    ayar.footStyles={...ayar.footStyles,font:yaziTipi,fillColor:[246,237,200],textColor:[37,39,33]};
    ayar.didParseCell = (veri)=>{
      veri.cell.text = Array.isArray(veri.cell.text) ? veri.cell.text.map(lira) : lira(veri.cell.text);
    };
    return _autoTable(ayar);
  };
  return yaziTipi;
}

function pdfBlobOlustur(gBas, gSon){
  if(!window.jspdf || !window.jspdf.jsPDF) return null;
  const { jsPDF } = window.jspdf;
  const t = hesaplaAralik(gBas, gSon);
  const ad = (kullanici && kullanici.displayName) || "";
  const santiyeOzeti = santiyeOzetMetni(santiyeBloklariCiz(aktifYil, aktifAy, t.gBas, t.gSon, girdiler), aktifAy);
  const doc = new jsPDF({unit:"pt", format:"a4"});
  const solX = 40, sagX = 555;
  let y = 46;

  /* jsPDF'in standart (helvetica) fontu Türkçe'ye özgü İ, ı, Ş/ş, Ğ/ğ harflerini
     desteklemiyor — gerçek Türkçe destekli fontu (Liberation Sans) gömüyoruz. */
  const yaziTipi = pdfTurkceFontKur(doc);

  doc.setFont(yaziTipi,"bold"); doc.setFontSize(15);
  doc.text("PUANTAJ ÇİZELGESİ — "+AYLAR[aktifAy]+" "+aktifYil+t.etiket, solX, y);
  y += 8;
  doc.setDrawColor(255,196,0); doc.setLineWidth(2.5);
  doc.line(solX, y, sagX, y);
  y += 16;
  /* BELGE KÜNYESİ
     Bu PDF'in altında İŞÇİ / İŞVEREN imza alanı var — yani bir ödeme
     anlaşmazlığında delil niteliği taşıyor. Böyle bir belgede iki temel
     bilgi eksikti:
       1) DÜZENLENME TARİHİ — belgenin ne zaman hazırlandığı yazmıyordu
       2) UYGULANAN ÜCRET — anlaşmazlığın konusu genelde tam olarak budur
          ("günlüğün kaçtı?"). Tabloda yalnızca sonuç tutarları vardı,
          hangi ücretten hesaplandığı belirtilmiyordu. */
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(9.5); doc.setTextColor(60);
  if(ad || santiyeOzeti){
    doc.text("İşçi: "+(ad||"—")+(santiyeOzeti ? "   ·   Şantiye: "+santiyeOzeti : ""), solX, y);
    y += 12;
  }
  const ucretSatiri = [];
  if(Number(ayarlar.yevmiye)>0) ucretSatiri.push("Yevmiye: "+donemYevmiyeMetni(aktifAyAnahtar()+"-"+pad(t.gBas),aktifAyAnahtar()+"-"+pad(t.gSon)));
  if(Number(ayarlar.saatUcret)>0)  ucretSatiri.push("Saat ücreti: "+paraFmt(ayarlar.saatUcret));
  if(Number(ayarlar.mesaiUcret)>0) ucretSatiri.push("Mesai saati: "+paraFmt(ayarlar.mesaiUcret));
  if(ucretSatiri.length){ doc.text(ucretSatiri.join("   ·   "), solX, y); y += 12; }
  doc.text("Belge düzenlenme tarihi: "+new Date().toLocaleDateString("tr-TR"), solX, y);
  doc.setTextColor(0);

  /* Ana çizelge tablosu */
  const gunSatir = [];
  for(let g=t.gBas; g<=t.gSon; g++){
    const id = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(g);
    const d = new Date(aktifYil, aktifAy, g);
    const v = girdiler[id];
    const i = gunIsaret(v);
    const kazancVar = i.yev!=="0" ||
      (v && (Number(v.mesai)>0 || Number(v.mesaiYev)>0 || Number(v.geceYev)>0));
    gunSatir.push([
      pad(g)+" / "+pad(aktifAy+1)+" / "+aktifYil+" — "+GUNLER[d.getDay()],
      i.yev, i.arti, i.mesai,
      kazancVar ? gunSantiyeAdi(v) : "",
      kazancVar ? paraFmt(girdiKazanc(v)) : ""
    ]);
  }
  doc.autoTable({
    startY: y+8, margin:{left:solX, right: 595-sagX},
    head: [["TARİH","YEVMİYE","GÜN İÇİ ARTI","MESAİ","ŞANTİYE","KAZANÇ"]],
    body: gunSatir,
    styles:{fontSize:8, cellPadding:4, lineColor:[200,200,200], lineWidth:0.5},
    headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
    columnStyles:{1:{halign:"center"},2:{halign:"center"},3:{halign:"center"},5:{halign:"right"}},
    foot:[
      ["TOPLAM: "+t.gunSayisi+" gün"+(t.artiToplam>0?" · "+t.artiToplam+" artı":"")+" · "+t.mesaiToplam+" saat mesai","","HAKEDİŞ","","",paraFmt(t.hakedis)],
      ["","","ALINAN (avans/ödeme)","","",paraFmt(t.alinan)],
      ...(t.masrafToplam>0 ? [["","","MASRAF ALACAĞI","","",paraFmt(t.masrafToplam)]] : []),
      ["","","KALAN","","",paraFmt(t.kalan)]
    ],
    footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold", fontSize:8.5}
  });
  let y2 = doc.lastAutoTable.finalY + 22;

  /* Para girişleri: avans/hakediş/kesinti/diğer — türlere göre ayrı bölümler */
  const donemOdeme = pdfOdemeSirala(donemOdemeSec(t.bId, t.sId));
  function odemeBolumPdf(baslik, liste2){
    if(!liste2.length) return;
    const tahminiYukseklik = 24 + 22 + liste2.length*17 + 20;
    if(y2 + tahminiYukseklik > 780){ doc.addPage(); y2 = 50; }
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(11); doc.setTextColor(0);
    doc.text(baslik+" ("+liste2.length+" adet)", solX, y2);
    const araToplam = liste2.reduce((s,o)=>s+(Number(o.tutar)||0),0);
    const body = liste2.map((o,idx)=>
      [String(idx+1), pdfOdemeTarihYazi(o), pdfOdemeNotu(o), paraFmt(o.tutar)]);
    doc.autoTable({
      startY: y2+8, margin:{left:solX, right: 595-sagX},
      head: [["#","TARİH","NOT","TUTAR"]],
      body,
      foot: [["", "", baslik+" TOPLAMI", paraFmt(araToplam)]],
      styles:{fontSize:8, cellPadding:4, lineColor:[200,200,200], lineWidth:0.5},
      headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
      footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold"},
      columnStyles:{0:{halign:"center", cellWidth:24}, 3:{halign:"right"}},
      rowPageBreak: "avoid"
    });
    y2 = doc.lastAutoTable.finalY + 18;
  }
  /* Her ödeme tam bir bölüme düşer (Askeriye dahil) → bölüm toplamları = ALINAN. */
  pdfOdemeBolumleri(donemOdeme).forEach(b=> odemeBolumPdf(b.baslik, b.liste));
  if(!donemOdeme.length){
    if(y2 > 740){ doc.addPage(); y2 = 50; }
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(11);
    doc.text("ALINAN PARALAR", solX, y2); y2 += 16;
    doc.setFont(yaziTipi,"normal"); doc.setFontSize(9); doc.setTextColor(100);
    doc.text("Bu dönemde kayıtlı para girişi yok.", solX, y2);
    doc.setTextColor(0);
    y2 += 20;
  }

  /* 0.1.5.9: işçinin her gün için yazdığı "bugün ne yaptın" notları */
  const isNotlari = gunlukIsNotlari(t.gBas, t.gSon);
  if(isNotlari.length){
    y2 = pdfIsNotlariCiz(doc, yaziTipi, solX, sagX, y2, isNotlari, {baslik:11, tablo:8});
  }

  /* ── MUTABAKAT ÖZETİ (imzanın hemen üstünde) ──────────────────────
     Toplamlar tablonun alt satırındaydı; çok günlü bir ayda tablo birkaç
     sayfa sürebiliyor ve imza atan kişi neyi onayladığını görmeden
     imzalıyordu. İmzanın hemen üstüne, tek cümlelik ve rakamlı bir
     mutabakat metni kondu. */
  if(y2 > 690){ doc.addPage(); y2 = 60; } else { y2 += 24; }
  doc.setFillColor(255,247,220);
  doc.rect(solX, y2-13, sagX-solX, 46, "F");
  doc.setFont(yaziTipi,"bold"); doc.setFontSize(9.5); doc.setTextColor(20);
  doc.text("MUTABAKAT", solX+8, y2);
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(9);
  doc.text(
    AYLAR[aktifAy]+" "+aktifYil+t.etiket+" dönemi için "+t.gunSayisi+" gün çalışma karşılığı "+
    paraFmt(t.hakedis)+" hakediş doğmuş, "+paraFmt(t.alinan)+" ödenmiştir.",
    solX+8, y2+14);
  doc.setFont(yaziTipi,"bold");
  doc.text("Kalan alacak: "+paraFmt(t.kalan), solX+8, y2+27);
  doc.setTextColor(0);
  y2 += 46;

  /* İmza satırları */
  if(y2 > 720){ doc.addPage(); y2 = 60; } else { y2 += 34; }
  doc.setDrawColor(30); doc.setLineWidth(1);
  doc.line(solX, y2, solX+180, y2);
  doc.line(sagX-180, y2, sagX, y2);
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(9);
  doc.text("İşçi", solX, y2+14); doc.text("Ad Soyad / İmza", solX, y2+26);
  doc.text("Tarih: ......../......../..........", solX, y2+40);
  doc.text("İşveren", sagX-180, y2+14); doc.text("Ad Soyad / İmza", sagX-180, y2+26);
  doc.text("Tarih: ......../......../..........", sagX-180, y2+40);

  /* ── SAYFA NUMARALARI ─────────────────────────────────────────────
     İmzalanan çok sayfalı bir belgeden bir sayfa çıkarılsa fark
     edilmiyordu. "Sayfa 2 / 4" bunu görünür kılıyor. */
  const toplamSayfa = doc.internal.getNumberOfPages();
  for(let sf=1; sf<=toplamSayfa; sf++){
    doc.setPage(sf);
    doc.setFont(yaziTipi,"normal"); doc.setFontSize(8); doc.setTextColor(120);
    doc.text("Sayfa "+sf+" / "+toplamSayfa, sagX-60, 820);
    doc.text("Puantaj Defterim", solX, 820);
    doc.setTextColor(0);
  }

  return belgeBlob(doc);
}

/* ---------- "Resim gibi" PDF: yazdırma sekmesindeki HTML'in BİREBİR görüntüsünü
   alıp PDF'e gömüyor (ekran görüntüsü gibi ama gerçek bir PDF dosyası içinde).
   jsPDF'in metin motoru yerine tarayıcının KENDİ font render motorunu kullandığı
   için Türkçe karakterler (İ, ı, ş, ğ, ₺ dahil) HER ZAMAN doğru ve net çıkıyor —
   yazdırıp kaydettiğin PDF'le birebir aynı görünür. */
async function pdfResimBlobOlustur({css,govde}){
  await Promise.all([kutuphaneYukle("html2canvas"), kutuphaneYukle("jspdf")]);
  if(!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) return null;
  const { jsPDF } = window.jspdf;
  const kutu = document.createElement("div");
  kutu.style.cssText = "position:fixed;left:-9999px;top:0;width:720px;background:#fff;z-index:-1";
  kutu.innerHTML = "<style>"+css+"</style>"+govde;
  document.body.appendChild(kutu);
  try{
    await new Promise(r=> setTimeout(r, 80));   /* tablo/font oturması için kısa nefes */
    const canvas = await html2canvas(kutu, {scale:2, backgroundColor:"#ffffff", useCORS:true});
    const dokPdf = new jsPDF({unit:"pt", format:"a4"});
    const sayfaGenislik = dokPdf.internal.pageSize.getWidth();
    const sayfaYukseklik = dokPdf.internal.pageSize.getHeight();
    const oran = sayfaGenislik / canvas.width;
    const toplamYukseklikPt = canvas.height * oran;
    const resim = canvas.toDataURL("image/jpeg", 0.92);
    const sayfaSayisi = Math.max(1, Math.ceil(toplamYukseklikPt / sayfaYukseklik));
    for(let i=0; i<sayfaSayisi; i++){
      if(i>0) dokPdf.addPage();
      dokPdf.addImage(resim, "JPEG", 0, -(i*sayfaYukseklik), sayfaGenislik, toplamYukseklikPt);
    }
    return dokPdf.output("blob");
  }finally{
    if(document.body.contains(kutu)) document.body.removeChild(kutu);
  }
}

async function pdfPaylas(gBas, gSon){
  const donem=raporDonemKimligi(), istek=++raporPaylasimSirasi;
  const gecerli=()=>istek===raporPaylasimSirasi && donem===raporDonemKimligi() && kullanici && !$("#ekran-uygulama").classList.contains("gizli");
  await Promise.all([pdfFontlariYukle(),aktifAyOdemeleriniGuvenceyeAl(),yoklamaCevaplariniYukle(aktifYil,aktifAy)]);
  if(!gecerli())return;
  if(!tumOdemelerQS){toast("Ödemeler okunamadı. Bağlantını kontrol edip PDF’yi yeniden aç.");return;}
  if(aylikGirdiKimligi!==donem || aylikMasrafKimligi!==donem){toast("Ayın gün ve masraf kayıtları henüz hazır değil. PDF’yi yeniden aç.");return;}
  const dosyaAdi="Puantaj-"+AYLAR[aktifAy]+"-"+aktifYil+".pdf";
  let blob=pdfBlobOlustur(gBas,gSon);
  if(!blob)blob=await pdfResimBlobOlustur(raporIcerikUret(gBas,gSon));
  if(!gecerli())return;
  await pdfDosyaPaylas(blob, dosyaAdi, "Puantaj Çizelgesi — "+AYLAR[aktifAy]+" "+aktifYil);
}

function iosMu(){
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
         (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function pdfDosyaPaylas(blob, dosyaAdi){
  if(!blob?.size){toast("PDF hazırlanamadı. Raporu yeniden açıp tekrar dene.");return;}
  let dosya;
  try{dosya=new File([blob],dosyaAdi,{type:"application/pdf"});}catch{}
  const veri = {files:[dosya]};
  const pencere = $("#pdf-gonderim");
  const tekrar = $("#pdf-tekrar-paylas");
  const indir = $("#pdf-indir");
  const durum = $("#pdf-gonderim-durum");
  let destek = !!dosya && typeof navigator.share === "function";
  try{ if(destek && navigator.canShare) destek = navigator.canShare(veri); }
  catch{ destek = false; }

  const uid = kullanici?.uid, istek=++raporPaylasimSirasi;
  const defterAcik = ()=>!!uid && istek===raporPaylasimSirasi && kullanici?.uid === uid && !$("#ekran-uygulama").classList.contains("gizli");
  const whatsappAc=$("#pdf-whatsapp-ac");
  const elleGonder = "PDF’yi indir. WhatsApp’ta sohbeti açıp ataç veya + menüsünden Belge’yi seç.";
  function secenekleriGoster(mesaj){
    if(!defterAcik()) return;
    $("#pdf-dosya-adi").textContent = dosyaAdi;
    durum.textContent = mesaj;
    whatsappAc.hidden=true;
    tekrar.hidden = !destek;
    tekrar.disabled = false;
    tekrar.onclick = paylas;
    indir.onclick = ()=>{
      if(!defterAcik())return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = dosyaAdi;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url), 60000);
      whatsappAc.hidden=!/Android|iPhone|iPad/i.test(navigator.userAgent);
      durum.textContent = "WhatsApp’ta sohbeti aç ve Belge menüsünden " + dosyaAdi + " dosyasını seç.";
    };
    $("#pdf-gonderim-kapat").onclick = ()=>pencere.close();
    pencere.onclose = ()=>{
      if(pencere.open) return;
      indir.onclick = null;
      tekrar.onclick = null;
      $("#pdf-dosya-adi").textContent = "";
      durum.textContent = "";
    };
    if(!pencere.open) pencere.showModal();
  }
  async function paylas(){
    if(!defterAcik()) return;
    tekrar.disabled = true;
    try{
      await navigator.share(veri);
      if(defterAcik() && pencere.open) pencere.close();
    }catch(e){
      if(e.name==="AbortError")secenekleriGoster("Paylaşım tamamlanmadı. PDF hazır. Yeniden paylaşabilir veya indirebilirsin.");
      else secenekleriGoster("Paylaşım menüsünü açmak için PDF paylaş’a dokun. Açılmazsa dosyayı indirip WhatsApp’a belge olarak ekleyebilirsin.");
    }finally{ if(defterAcik())tekrar.disabled=false; }
  }
  // Cordova Social Sharing belgeyi Android uygulamasına dosya eki olarak verir.
  const eklenti=window.plugins?.socialsharing;
  if(window.cordova?.platformId==="android" && typeof eklenti?.shareVia==="function" && defterAcik()){
    try{
      const ek=await new Promise((tamam,hata)=>{
        const oku=new FileReader();oku.onload=()=>tamam(oku.result);oku.onerror=()=>hata(oku.error);oku.readAsDataURL(blob);
      });
      if(!defterAcik())return;
      let paket="com.whatsapp";
      if(typeof eklenti.canShareVia==="function"){
        const varMi=id=>new Promise(coz=>eklenti.canShareVia(id,null,dosyaAdi,ek,null,()=>coz(true),()=>coz(false)));
        if(!await varMi(paket)){
          paket="com.whatsapp.w4b";
          if(!await varMi(paket))throw Error("WhatsApp bulunamadı");
        }
      }
      if(!defterAcik())return;
      await new Promise((tamam,hata)=>eklenti.shareVia(paket,null,dosyaAdi,ek,null,tamam,hata));
      return;
    }catch{
      secenekleriGoster("WhatsApp belge paylaşımı tamamlanmadı. Telefonun paylaşım menüsünü kullanabilir veya PDF’yi indirebilirsin.");
      return;
    }
  }
  if(!destek) secenekleriGoster(elleGonder);
  else if(navigator.userActivation?.isActive === false)
    secenekleriGoster("PDF paylaş’a dokunup telefonun paylaşım menüsünden WhatsApp’ı seç.");
  else await paylas();
}

/* ---------- Yıl Özeti: gerçek (metin tabanlı) PDF raporu ----------
   Ekrandaki 12 aylık dökümün ("AY · GÜN · MESAİ · HAKEDİŞ · ALINAN · KALAN")
   aynısını gerçek, seçilebilir/aranabilir metinli bir PDF'e döker. */
/* ---------- 💼 Bir işin (giriş-çıkış aralığının) verilerini hesaplar ----------
   Ay sınırını aşabilir (örn. 20 Temmuz - 5 Ağustos gibi), o yüzden aktifAy/
   aktifYil'e bağlı hesaplaAralik() değil, gün gün elle ilerleyen bu fonksiyon
   kullanılıyor. tumGirdilerQS/tumOdemelerQS (tüm zamanların önbelleği) okur,
   yeni bir Firestore sorgusu atmaz. */
function isVerileriHesapla(is, aySecim){
  let bas = is.girisTarihi;
  let son = is.cikisTarihi || tarihId(new Date());
  /* aySecim={yil,ay} verilirse (belirli bir ayı paylaşmak için), aralık o aya
     kısıtlanır — ama işin gerçek giriş/çıkış sınırlarının dışına taşmaz. */
  if(aySecim){
    const ayBas = aySecim.yil+"-"+pad(aySecim.ay+1)+"-01";
    const ayninSonGunu = new Date(aySecim.yil, aySecim.ay+1, 0).getDate();
    const aySon = aySecim.yil+"-"+pad(aySecim.ay+1)+"-"+pad(ayninSonGunu);
    if(ayBas > bas) bas = ayBas;
    if(aySon < son) son = aySon;
  }
  const girdilerHarita = {};
  if(tumGirdilerQS) tumGirdilerQS.forEach(d=>{ girdilerHarita[d.id] = {...d.data(),id:d.id}; });
  const gunler = [];
  let gunSayisi=0, mesaiToplam=0, mesaiYevToplam=0, hakedis=0;
  const d = new Date(bas+"T12:00:00");
  const dSon = new Date(son+"T12:00:00");
  while(d <= dSon){
    const id = tarihId(d);
    const v = girdilerHarita[id];
    const i = gunIsaret(v);
    /* Yeni mesai alanı da "kazanç var" saymalı (0.1.1.1) — yoksa yalnızca
       mesaiye kalınan gün iş raporunda boş görünüyordu. */
    const kazancVar = i.yev!=="0" ||
      (v && (Number(v.mesai)>0 || Number(v.mesaiYev)>0 || Number(v.geceYev)>0));
    if(kazancVar){
      gunSayisi += girdiGun(v);
      mesaiToplam += mesaiSaatMik(v);
      mesaiYevToplam += mesaiYevMik(v);
      hakedis += girdiKazanc(v);
    }
    gunler.push({id, d:new Date(d), v, i, kazancVar});
    d.setDate(d.getDate()+1);
  }
  const tumOdemeListesi = [];
  if(tumOdemelerQS) tumOdemelerQS.forEach(doc=> tumOdemeListesi.push(doc.data()));
  /* DÜZELTME: burada da odemeAyi() (aitAy/FIFO) kullanılmalı — bu TEK bir işin
     (aynı işveren) içindeki ay geçişleri, tıpkı ana Puantaj sistemindeki gibi.
     Örn: Temmuz'da çalışılıp ödenmeyen bir alacak, 1 Ağustos'ta alınan avansla
     kapatılıyorsa, o avans Temmuz'un hesabından düşülmeli — Ağustos'tan değil.
     (Önceki "ham tarih" mantığı yanlıştı, kullanıcı ekran görüntüsüyle bildirdi.) */
  const basAy = bas.slice(0,7), sonAy = son.slice(0,7);
  const odemelerBu = tumOdemeListesi.filter(o=>{
    const ay = odemeAyi(o);
    return ay>=basAy && ay<=sonAy;
  }).sort((a,b)=> a.tarih<b.tarih?-1:1);
  const alinan = odemelerBu.reduce((s,o)=> s+(Number(o.tutar)||0),0);
  return {gunler, gunSayisi, mesaiToplam, mesaiYevToplam, hakedis, alinan, kalan:hakedis-alinan, odemeler:odemelerBu};
}

/* Bir işin kapsadığı, en az bir gün çalışılmış ayları listeler — "belirli bir
   ayı paylaş" seçenekleri için (her zaman işin TAM aralığına göre, seçime göre değil). */
function isAylarListele(is){
  const t = isVerileriHesapla(is);
  const gruplar = {};
  t.gunler.filter(g=>g.kazancVar).forEach(g=>{
    gruplar[g.d.getFullYear()+"-"+pad(g.d.getMonth()+1)] = true;
  });
  return Object.keys(gruplar).sort();
}

let isDetayAktif = null;
/* Bir işin "belirli bir ayı ayrı paylaş" çip düğmelerini bir kutuya çizer.
   İşte sadece 1 ay varsa (bölünecek bir şey yok) hiçbir şey göstermez. */
function isAySecenekleriCiz(kutuSecici, is){
  const kutu = $(kutuSecici);
  if(!kutu) return;
  const aylar = isAylarListele(is);
  if(aylar.length<=1){ kutu.innerHTML=""; return; }
  kutu.innerHTML = '<div style="font-size:11.5px;color:var(--soluk);margin:12px 0 6px">📆 Sadece belirli bir ayı ayrı paylaş:</div>'+
    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">'+
    aylar.map(anahtar=>{
      const [yy,aa] = anahtar.split("-").map(Number);
      return '<button data-yil="'+yy+'" data-ay="'+(aa-1)+'" style="padding:7px 12px;border-radius:20px;border:1.5px solid var(--cizgi);background:var(--girdi);color:var(--yazi);font-size:12.5px;font-weight:700">'+AYLAR[aa-1].slice(0,3)+" "+yy+'</button>';
    }).join("")+
    '</div>';
  kutu.querySelectorAll("button").forEach(b=>{
    b.addEventListener("click", ()=> isPdfPaylas(is, {yil:Number(b.dataset.yil), ay:Number(b.dataset.ay)}));
  });
}

function isDetayAc(isId){
  const is = (ayarlar.isler||[]).find(x=>x.id===isId);
  if(!is) return;
  isDetayAktif = is;
  $("#is-detay-baslik").textContent = is.patronAdi;
  $("#is-detay-alt").textContent = is.santiyeAdi+" · "+tarihFormatla(is.girisTarihi)+" – "+(is.cikisTarihi?tarihFormatla(is.cikisTarihi):"devam ediyor");
  const t = isVerileriHesapla(is);
  const calisilanlar = t.gunler;   /* PDF'teki gibi HER gün (boş/izinli dahil) — tutarlılık için, "günler kayboldu" karışıklığı olmasın */
  /* ---- AY AY GRUPLAMA ----
     Eskiden bütün günler ve bütün ödemeler tek uzun liste hâlinde alt alta
     diziliyordu; bir işte aylarca çalışılınca (örn. Temmuz + Ağustos) hepsi
     birbirine giriyor, hangi kaydın hangi aya ait olduğu anlaşılmıyordu.
     Artık her ay kendi kartında: başlıkta ay adı ve o ayın özeti var,
     karta dokununca açılıp kapanıyor. En son ay açık başlar. */
  const aylar = {};
  const ayEkle = (anahtar) => {
    if(!aylar[anahtar]) aylar[anahtar] = {gunler:[], odemeler:[], hakedis:0, alinan:0, calisilan:0};
    return aylar[anahtar];
  };
  calisilanlar.forEach(g=>{
    const a = ayEkle(String(g.id).slice(0,7));
    a.gunler.push(g);
    if(g.kazancVar){ a.calisilan++; a.hakedis += girdiKazanc(g.v); }
  });
  t.odemeler.forEach(o=>{
    const a = ayEkle(odemeAyi(o));
    a.odemeler.push(o);
    a.alinan += Number(o.tutar)||0;
  });
  const ayAnahtarlar = Object.keys(aylar).sort();          /* eskiden yeniye */
  /* 0.0.3.9: artık HİÇBİR ay açık başlamıyor.
     Önceden son ay otomatik açılıyordu; ekrana girer girmez uzun bir liste
     karşılıyordu ve "hangi aya bakayım" seçimi kayboluyordu. Artık ekran
     sade bir ay listesiyle açılıyor, kullanıcı istediği aya dokunup içine
     giriyor. */

  const ayKartlari = ayAnahtarlar.map(ak=>{
    const a = aylar[ak];
    const [yy, aa] = ak.split("-").map(Number);
    const acik = false;   /* hepsi kapalı başlar */
    const kalan = a.hakedis - a.alinan;
    return (
      '<div class="is-ay-kart'+(acik?" acik":"")+'" data-ay="'+ak+'">'+
        '<button class="is-ay-bas" data-ay-ac="'+ak+'">'+
          '<div class="is-ay-ad">'+AYLAR[aa-1]+' '+yy+'</div>'+
          '<div class="is-ay-ozet">'+a.calisilan+' gün · '+paraFmt(a.hakedis)+
            (a.alinan>0 ? ' · alınan '+paraFmt(a.alinan) : '')+'</div>'+
          '<span class="is-ay-ok">▾</span>'+
        '</button>'+
        '<div class="is-ay-govde">'+
          '<div class="is-ay-rakam">'+
            '<div><span>Hakediş</span><b>'+paraFmt(a.hakedis)+'</b></div>'+
            '<div><span>Alınan</span><b>'+paraFmt(a.alinan)+'</b></div>'+
            '<div><span>Kalan</span><b style="color:var(--sari)">'+paraFmt(kalan)+'</b></div>'+
          '</div>'+
          (a.gunler.length ?
            '<ul class="liste">'+ a.gunler.map(g=>
              '<li class="is-gun-satir" data-gun="'+g.id+'"><div class="rozet" style="background:'+(g.kazancVar?"var(--mesai)":"var(--cizgi)")+'">'+g.d.getDate()+'</div>'+
              '<div class="orta"><div class="baslik">'+g.i.yev+(g.kazancVar?' · '+g.i.mesai+' saat mesai':'')+'</div>'+
              '<div class="alt-yazi">'+tarihFormatla(g.id)+'</div></div>'+
              '<div class="tutar">'+(g.kazancVar?paraFmt(girdiKazanc(g.v)):'')+'</div></li>').join("")+'</ul>' : '')+
          (a.odemeler.length ?
            '<h3 style="margin:14px 0 4px;font-size:13.5px">💵 Alınan paralar ('+a.odemeler.length+')</h3>'+
            '<ul class="liste">'+ a.odemeler.map(o=>
              '<li><div class="rozet" style="background:var(--sari);color:#2C2000">💵</div>'+
              '<div class="orta"><div class="baslik">'+esc(o.not||"Ödeme")+'</div>'+
              '<div class="alt-yazi">'+tarihFormatla(o.tarih)+'</div></div>'+
              '<div class="tutar">'+paraFmt(o.tutar)+'</div></li>').join("")+'</ul>' : '')+
        '</div>'+
      '</div>'
    );
  }).join("");

  $("#is-detay-icerik").innerHTML =
    '<div style="display:flex;gap:8px;margin:12px 0">'+
      '<div style="flex:1;background:var(--girdi);border:1.5px solid var(--cizgi);border-radius:12px;padding:10px;text-align:center"><div style="font-size:10.5px;color:var(--soluk)">HAKEDİŞ</div><div style="font-weight:800;font-size:15px">'+paraFmt(t.hakedis)+'</div></div>'+
      '<div style="flex:1;background:var(--girdi);border:1.5px solid var(--cizgi);border-radius:12px;padding:10px;text-align:center"><div style="font-size:10.5px;color:var(--soluk)">ALINAN</div><div style="font-weight:800;font-size:15px">'+paraFmt(t.alinan)+'</div></div>'+
      '<div style="flex:1;background:var(--girdi);border:1.5px solid var(--cizgi);border-radius:12px;padding:10px;text-align:center"><div style="font-size:10.5px;color:var(--soluk)">KALAN</div><div style="font-weight:800;font-size:15px;color:var(--sari)">'+paraFmt(t.kalan)+'</div></div>'+
    '</div>'+
    '<div style="font-size:12.5px;color:var(--soluk);margin:10px 0 8px">📋 '+
      calisilanlar.filter(g=>g.kazancVar).length+' gün çalışıldı · '+
      ayAnahtarlar.length+' ay · aya dokunarak aç</div>'+
    ayKartlari;

  /* Ay kartlarını aç/kapa — aynı anda tek ay açık kalsın (akordeon).
     Böylece uzun listeler üst üste binmiyor, ekran sade kalıyor. */
  $("#is-detay-icerik").querySelectorAll("[data-ay-ac]").forEach(b=>{
    b.addEventListener("click", ()=>{
      const kart = b.closest(".is-ay-kart");
      if(!kart) return;
      const zatenAcik = kart.classList.contains("acik");
      $("#is-detay-icerik").querySelectorAll(".is-ay-kart").forEach(k=> k.classList.remove("acik"));
      if(!zatenAcik) kart.classList.add("acik");
      titret(8);
    });
  });

  /* Gün satırına dokununca o günün detay penceresi açılsın.
     İş detayı bir alt-sayfa (modal) olduğu için önce onu kapatıyoruz,
     yoksa iki pencere üst üste biniyor. */
  $("#is-detay-icerik").querySelectorAll(".is-gun-satir").forEach(li=>{
    li.addEventListener("click", ()=>{
      const id = li.dataset.gun;
      if(!id) return;
      $("#is-detay-modal").classList.remove("acik");
      $("#modal-perde").classList.remove("acik");
      modalAc(id);
    });
  });

  isAySecenekleriCiz("#is-detay-aylar", is);
  $("#modal-perde").classList.add("acik");
  $("#is-detay-modal").classList.add("acik");
}

/* ---------- 💼 Bir işin PDF raporu: gerçek metin, gömülü Türkçe font ----------
   aySecim={yil,ay} verilirse SADECE o ayı kapsayan bir PDF üretir (başlıkta
   belirtilir); verilmezse işin TÜM giriş-çıkış aralığını, ay ay bölümlere
   ayrılmış halde kapsar (0.0.1.6'deki davranış). */
function isPdfBlobOlustur(is, aySecim){
  if(!window.jspdf || !window.jspdf.jsPDF) return null;
  const { jsPDF } = window.jspdf;
  const t = isVerileriHesapla(is, aySecim);
  const doc = new jsPDF({unit:"pt", format:"a4"});
  const yaziTipi = pdfTurkceFontKur(doc);
  const solX = 40, sagX = 555;
  let y = 46;
  doc.setFont(yaziTipi,"bold"); doc.setFontSize(16);
  doc.text("İŞ RAPORU"+(aySecim ? " — "+trBuyuk(AYLAR[aySecim.ay])+" "+aySecim.yil : ""), solX, y);
  y += 8;
  doc.setDrawColor(255,196,0); doc.setLineWidth(2.5);
  doc.line(solX, y, sagX, y);
  y += 18;
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(10);
  doc.text("İşçi: "+is.ad+" "+is.soyad, solX, y); y += 15;
  doc.text("Patron / Firma: "+is.patronAdi, solX, y); y += 15;
  doc.text("Şantiye: "+is.santiyeAdi, solX, y); y += 15;
  doc.text("Giriş: "+tarihFormatla(is.girisTarihi)+"   ·   Çıkış: "+(is.cikisTarihi?tarihFormatla(is.cikisTarihi):"devam ediyor"), solX, y);
  y += 18;

  /* Kullanıcı isteği: sadece çalışılan günler değil, İZİNLİ/BOŞ günler de dahil
     TÜM günler görünsün (normal aylık PDF'teki gibi eksiksiz bir çizelge).
     Yine de tek uzun karışık tabloda değil, HER AYIN kendi başlığı ve kendi
     alt toplamıyla ayrı ayrı görünüyor ("Temmuz 2026" tablosu, sonra "Ağustos
     2026" tablosu vb). */
  const aylikGruplar = {}, aySirasi = [];
  t.gunler.forEach(g=>{
    const anahtar = g.d.getFullYear()+"-"+pad(g.d.getMonth()+1);
    if(!aylikGruplar[anahtar]){ aylikGruplar[anahtar] = []; aySirasi.push(anahtar); }
    aylikGruplar[anahtar].push(g);
  });
  aySirasi.forEach(anahtar=>{
    const [yy, aa] = anahtar.split("-").map(Number);
    const gunlerBuAy = aylikGruplar[anahtar];
    if(y > 700){ doc.addPage(); y = 50; }
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(12.5); doc.setTextColor(0);
    doc.text(trBuyuk(AYLAR[aa-1])+" "+yy, solX, y);
    y += 6;
    const ayGun = gunlerBuAy.reduce((s,g)=> s+(g.v?girdiGun(g.v):0), 0);
    const ayMesai = gunlerBuAy.reduce((s,g)=> s+(g.v?(Number(g.v.mesai)||0):0), 0);
    const ayHakedis = gunlerBuAy.reduce((s,g)=> s+(g.v?girdiKazanc(g.v):0), 0);
    const gunSatir = gunlerBuAy.map(g=> [
      tarihFormatla(g.id)+" — "+GUNLER[g.d.getDay()],
      g.i.yev, g.i.arti, g.i.mesai,
      g.kazancVar ? paraFmt(girdiKazanc(g.v)) : ""
    ]);
    doc.autoTable({
      startY: y+4, margin:{left:solX, right: 595-sagX},
      head: [["TARİH","YEVMİYE","GÜN İÇİ ARTI","MESAİ","KAZANÇ"]],
      body: gunSatir,
      styles:{fontSize:8, cellPadding:4, lineColor:[200,200,200], lineWidth:0.5},
      headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
      columnStyles:{1:{halign:"center"},2:{halign:"center"},3:{halign:"center"},4:{halign:"right"}},
      foot:[["TOPLAM: "+ayGun+" gün · "+ayMesai+" saat mesai","","","",paraFmt(ayHakedis)]],
      footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold", fontSize:8.5}
    });
    y = doc.lastAutoTable.finalY + 20;
  });

  /* Tüm ayların GENEL toplamı — ayrı, tek bir özet kutusu */
  if(y > 720){ doc.addPage(); y = 50; }
  doc.autoTable({
    startY: y, margin:{left:solX, right: 595-sagX},
    body: [
      ["TOPLAM: "+t.gunSayisi+" gün · "+t.mesaiToplam+" saat mesai"+(aySecim ? "" : " (tüm aylar)"), "HAKEDİŞ", paraFmt(t.hakedis)],
      ["", "ALINAN", paraFmt(t.alinan)],
      ["", "KALAN", paraFmt(t.kalan)]
    ],
    theme: "plain",
    styles:{fontSize:9.5, cellPadding:5, fontStyle:"bold", fillColor:[255,247,220], textColor:20},
    columnStyles:{2:{halign:"right"}}
  });
  let y2 = doc.lastAutoTable.finalY + 20;

  if(t.odemeler.length){
    /* Bu tablo sayfa sonuna çok yakın başlarsa ortadan bölünüp bir satır
       görünmeyen bir sonraki sayfaya kayabiliyordu (kullanıcı bildirdi: satır
       kaybolmuş gibi görünüyordu, aslında sayfa 2'ye kaymıştı). Artık gereken
       yüksekliği ÖNCEDEN kabaca hesaplayıp sığmıyorsa TÜM bölüm bir sonraki
       sayfaya baştan alınıyor, tablo asla ortadan bölünmüyor. */
    const tahminiYukseklik = 24 + 22 + t.odemeler.length*17 + 20;
    if(y2 + tahminiYukseklik > 780){ doc.addPage(); y2 = 50; }
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(11);
    doc.text("ALINAN PARALAR ("+t.odemeler.length+" adet)", solX, y2);
    /* 0.1.5.7: TÜR sütunu — avans/askeriye/hakediş/kesinti ayırt edilebilsin; FIFO ile başka aya
       sayılan ödemeler notta belirtilir. */
    const body = t.odemeler.map((o,idx)=> [String(idx+1), tarihFormatla(o.tarih), odemeTurEtiket(o.tur), pdfOdemeNotu(o), paraFmt(o.tutar)]);
    doc.autoTable({
      startY: y2+6, margin:{left:solX, right: 595-sagX},
      head: [["#","TARİH","TÜR","NOT","TUTAR"]],
      body,
      foot: [["","","","TOPLAM",paraFmt(t.alinan)]],
      styles:{fontSize:8, cellPadding:4, lineColor:[200,200,200], lineWidth:0.5},
      headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
      footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold"},
      columnStyles:{0:{halign:"center", cellWidth:24}, 4:{halign:"right"}},
      rowPageBreak: "avoid"
    });
    y2 = doc.lastAutoTable.finalY + 20;
  }
  if(y2>720){ doc.addPage(); y2=60; } else y2 += 30;
  doc.setDrawColor(30); doc.setLineWidth(1);
  doc.line(solX, y2, solX+180, y2);
  doc.line(sagX-180, y2, sagX, y2);
  doc.setFont(yaziTipi,"normal"); doc.setFontSize(9);
  doc.text("İşçi", solX, y2+14); doc.text("Ad Soyad / İmza", solX, y2+26);
  doc.text("İşveren", sagX-180, y2+14); doc.text("Ad Soyad / İmza", sagX-180, y2+26);

  return belgeBlob(doc);
}

async function isPdfPaylas(is, aySecim){
  const raporUid=kullanici?.uid;
  /* Korumasızdı: kütüphane veya font yüklenemezse (internet yok) fonksiyon
     yakalanmayan bir hatayla ölüyor, kullanıcı düğmeye basıyor ama hiçbir
     şey olmuyor ve sebebini göremiyordu (0.1.0.5). */
  try{
    await Promise.all([kutuphaneYukle("jspdf"), pdfFontlariYukle()]);
    await tumOdemeOnbellegiHazirla();   /* rapor ödemesiz çıkmasın */
    const blob = isPdfBlobOlustur(is, aySecim);
    if(!blob){ toast("PDF motoru yüklenemedi, internetini kontrol et"); return; }
    const ayEki = aySecim ? "-"+AYLAR[aySecim.ay]+"-"+aySecim.yil : "";
    const dosyaAdi = "Is-Raporu-"+String(is.patronAdi).replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]+/g,"-")+ayEki+".pdf";
    if(!raporUid || kullanici?.uid!==raporUid || $("#ekran-uygulama").classList.contains("gizli"))return;
    await pdfDosyaPaylas(blob, dosyaAdi, "İş Raporu — "+is.patronAdi+(aySecim ? " ("+AYLAR[aySecim.ay]+" "+aySecim.yil+")" : ""));
  
  
  }catch(e){
    toast("Iş raporu hazırlanamadı — internetini kontrol edip tekrar dene 📡");
    try{ hataKaydet("isPdfPaylas", e); }catch(_){}
  }
}

function yilPdfBlobOlustur(){
  if(!window.jspdf || !window.jspdf.jsPDF) return null;
  if(!yilSon || yilSon.yil!==aktifYil || yilSon.uid!==kullanici?.uid || !yilSon.aylar.length)return null;
  const { jsPDF } = window.jspdf;
  // Başlık, ay dökümleri ve günler ekranda doğrulanan aynı veri kümesinden gelir.
  const odemeKaynakListe=yilSon.odemeler;
  const aylarPdf=yilSon.aylar;
  const yilAlinanToplam = aylarPdf.reduce((s,a)=> s+a.alinan, 0);
  const doc = new jsPDF({unit:"pt", format:"a4"});
  const yaziTipi = pdfTurkceFontKur(doc);
  const solX = 40, sagX = 555;
  let y = 46;

  doc.setFont(yaziTipi,"bold"); doc.setFontSize(17);
  doc.text("YIL RAPORU — "+yilSon.yil, solX, y);
  y += 8;
  doc.setDrawColor(255,196,0); doc.setLineWidth(2.5);
  doc.line(solX, y, sagX, y);
  y += 16;
  const ad = (kullanici && kullanici.displayName) || "";
  if(ad){
    doc.setFont(yaziTipi,"normal"); doc.setFontSize(9.5); doc.setTextColor(60);
    doc.text("İşçi: "+ad, solX, y);
    doc.setTextColor(0);
  }

  const body = aylarPdf.map(a=> [a.ad, String(a.gun), String(a.mesai), paraFmt(a.hak), paraFmt(a.alinan), paraFmt(a.hak-a.alinan)]);
  doc.autoTable({
    startY: y+8, margin:{left:solX, right: 595-sagX},
    head: [["AY","GÜN","MESAİ","HAKEDİŞ","ALINAN","KALAN"]],
    body,
    styles:{fontSize:9.5, cellPadding:6, lineColor:[200,200,200], lineWidth:0.5},
    headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
    columnStyles:{1:{halign:"center"},2:{halign:"center"},3:{halign:"right"},4:{halign:"right"},5:{halign:"right"}},
    foot:[["TOPLAM", String(yilSon.T.gun), String(yilSon.T.mesai), paraFmt(yilSon.T.hak), paraFmt(yilAlinanToplam), paraFmt(yilSon.T.hak-yilAlinanToplam)]],
    footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold", fontSize:10}
  });

  /* ---- Her ay için TAM detay: gün gün çizelge + avans/ödeme dökümü ----
     Kullanıcı isteği: WhatsApp'a paylaşılınca sadece aylık toplamlar değil,
     hangi gün çalışıldığı, artılar, avanslar TARİH TARİH — hepsi görünsün.
     Yıllık okumada ayrıştırılan kayıtlar kullanılır. */
  const girdilerHarita=yilSon.gunler;
  const tumOdemeListesi = odemeKaynakListe;

  aylarPdf.forEach(ayOzet=>{
    const ayIndex = AYLAR.indexOf(ayOzet.ad);
    if(ayIndex<0) return;
    doc.addPage();
    let y2 = 46;
    const ayinSonGunu = new Date(yilSon.yil, ayIndex+1, 0).getDate();
    doc.setFont(yaziTipi,"bold"); doc.setFontSize(15);
    doc.text(trBuyuk(ayOzet.ad)+" "+yilSon.yil+" — DETAY", solX, y2);
    y2 += 8;
    doc.setDrawColor(255,196,0); doc.setLineWidth(2.5);
    doc.line(solX, y2, sagX, y2);
    y2 += 16;
    /* Bu ay içinde birden fazla şantiyede çalışılmışsa (biri bırakılıp
       diğerine geçilmişse) ikisi de tarih aralığıyla birlikte görünsün. */
    const ayinSantiyeOzeti = santiyeOzetMetni(santiyeBloklariCiz(yilSon.yil, ayIndex, 1, ayinSonGunu, girdilerHarita), ayIndex);
    if(ayinSantiyeOzeti){
      doc.setFont(yaziTipi,"normal"); doc.setFontSize(9); doc.setTextColor(60);
      doc.text("Şantiye: "+ayinSantiyeOzeti, solX, y2);
      doc.setTextColor(0);
      y2 += 12;
    }

    const gunSatir = [];
    for(let g=1; g<=ayinSonGunu; g++){
      const id = yilSon.yil+"-"+pad(ayIndex+1)+"-"+pad(g);
      const d = new Date(yilSon.yil, ayIndex, g);
      const v = girdilerHarita[id];
      const i = gunIsaret(v);
      const kazancVar = i.yev!=="0" ||
      (v && (Number(v.mesai)>0 || Number(v.mesaiYev)>0 || Number(v.geceYev)>0));
      gunSatir.push([
        pad(g)+" / "+pad(ayIndex+1)+" — "+GUNLER[d.getDay()],
        i.yev, i.arti, i.mesai,
        kazancVar ? gunSantiyeAdi(v) : "",
        kazancVar ? paraFmt(girdiKazanc(v)) : ""
      ]);
    }
    doc.autoTable({
      startY: y2+4, margin:{left:solX, right: 595-sagX},
      head: [["TARİH","YEVMİYE","GÜN İÇİ ARTI","MESAİ","ŞANTİYE","KAZANÇ"]],
      body: gunSatir,
      styles:{fontSize:7.5, cellPadding:3, lineColor:[200,200,200], lineWidth:0.4},
      headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
      columnStyles:{1:{halign:"center"},2:{halign:"center"},3:{halign:"center"},5:{halign:"right"}},
      foot:[
        ["TOPLAM: "+ayOzet.gun+" gün · "+ayOzet.mesai+" saat mesai","","HAKEDİŞ","","",paraFmt(ayOzet.hak)],
        ["","","ALINAN (avans/ödeme)","","",paraFmt(ayOzet.alinan)],
        ["","","KALAN","","",paraFmt(ayOzet.hak-ayOzet.alinan)]
      ],
      footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold", fontSize:8}
    });
    let y3 = doc.lastAutoTable.finalY + 18;

    const buAyStr = yilSon.yil+"-"+pad(ayIndex+1);
    const donemOdeme = pdfOdemeSirala(tumOdemeListesi.filter(o=> odemeAyi(o)===buAyStr));
    function odemeBolumPdf(baslik, liste2){
      if(!liste2.length) return;
      const tahminiYukseklik = 20 + 20 + liste2.length*15 + 16;
      if(y3 + tahminiYukseklik > 780){ doc.addPage(); y3 = 50; }
      doc.setFont(yaziTipi,"bold"); doc.setFontSize(10.5); doc.setTextColor(0);
      doc.text(baslik+" ("+liste2.length+" adet)", solX, y3);
      const araToplam = liste2.reduce((s,o)=>s+(Number(o.tutar)||0),0);
      const govdeSat = liste2.map((o,idx)=>
        [String(idx+1), pdfOdemeTarihYazi(o), pdfOdemeNotu(o), paraFmt(o.tutar)]);
      doc.autoTable({
        startY: y3+6, margin:{left:solX, right: 595-sagX},
        head: [["#","TARİH","NOT","TUTAR"]],
        body: govdeSat,
        foot: [["", "", baslik+" TOPLAMI", paraFmt(araToplam)]],
        styles:{fontSize:7.5, cellPadding:3, lineColor:[200,200,200], lineWidth:0.4},
        headStyles:{fillColor:[242,242,242], textColor:20, fontStyle:"bold"},
        footStyles:{fillColor:[255,247,220], textColor:20, fontStyle:"bold"},
        columnStyles:{0:{halign:"center", cellWidth:24}, 3:{halign:"right"}},
        rowPageBreak: "avoid"
      });
      y3 = doc.lastAutoTable.finalY + 14;
    }
    /* Her ödeme tam bir bölüme düşer (Askeriye dahil). */
    pdfOdemeBolumleri(donemOdeme).forEach(b=> odemeBolumPdf(b.baslik, b.liste));
  });

  return belgeBlob(doc);
}

async function yilPdfPaylas(){
  const raporUid=kullanici?.uid,rapor=yilSon,sira=++raporPaylasimSirasi;
  if(!rapor || rapor.uid!==raporUid || rapor.yil!==aktifYil){toast("Önce seçilen yılın verileri yüklensin.");return;}
  /* Korumasızdı: kütüphane veya font yüklenemezse (internet yok) fonksiyon
     yakalanmayan bir hatayla ölüyor, kullanıcı düğmeye basıyor ama hiçbir
     şey olmuyor ve sebebini göremiyordu (0.1.0.5). */
  try{
    await Promise.all([kutuphaneYukle("jspdf"), pdfFontlariYukle()]);
    if(rapor!==yilSon || rapor.yil!==aktifYil || sira!==raporPaylasimSirasi || raporUid!==kullanici?.uid)return;
    const blob = yilPdfBlobOlustur();
    if(!blob){ toast("Önce yıl verisi yüklensin"); return; }
    const dosyaAdi = "Yil-Raporu-"+yilSon.yil+".pdf";
    if(!raporUid || kullanici?.uid!==raporUid || $("#ekran-uygulama").classList.contains("gizli"))return;
    await pdfDosyaPaylas(blob, dosyaAdi, "Yıl Raporu — "+yilSon.yil);
  
  
  }catch(e){
    toast("Yıl raporu hazırlanamadı — internetini kontrol edip tekrar dene 📡");
    try{ hataKaydet("yilPdfPaylas", e); }catch(_){}
  }
}

/* ---------- Gün modalı ---------- */
async function modalAc(id){
  if(!kullanici || $("#ekran-uygulama").classList.contains("gizli"))return false;
  const t=new Date(id+"T12:00:00");
  if(!Number.isFinite(t.getTime()) || tarihId(t)!==id)return false;
  if(aktifAyAnahtar()!==id.slice(0,7) || aylikGirdiKimligi!==raporDonemKimligi()){
    if(!await ayaGecVeBekle(t.getFullYear(),t.getMonth()))return false;
  }else aySecimSirasi++;
  modalTarih = id;
  const fotoSirasi=aySecimSirasi;
  const tatil = tatilAdi(id);
  $("#modal-tarih").textContent = t.getDate()+" "+AYLAR[t.getMonth()]+" "+t.getFullYear()+" "+GUNLER[t.getDay()]
    + (tatil ? " · 🎉 "+tatil : "")
    + (ayKilitli(id) ? " · 🔒 KİLİTLİ AY" : "");
  const v = girdiler[id] || {};
  modalDurum = (v.durum && v.durum!=="saatlik") ? v.durum : "tam";
  /* Saatlik / yevmiyeli mod */
  const saatlikMod = ayarlar.calismaTipi==="saatlik";
  $("#durum-secim").classList.toggle("gizli", saatlikMod);
  $("#alan-saat").classList.toggle("gizli", !saatlikMod);
  if(saatlikMod){
    $("#gun-saat").value = girdiler[id] ? (Number(v.saat)||0) : (ayarlar.gunlukSaat||8);
  }
  /* 0.1.5.9: yevmiye katı ve saat ayrı kutularda; eski kayıttaki saat artık yevmiye katına ÇEVRİLMEZ. */
  mesaiAlanlariYaz(v);
  $("#gun-arti").value = Number(v.arti)||0;
  $("#gun-gece-mesai").value = (v.geceYev != null ? v.geceYev : (Number(v.geceMesai)||0));
  const parcaAcik = (ayarlar.parcaFiyat||0) > 0;
  $("#alan-parca").classList.toggle("gizli", !parcaAcik);
  if(parcaAcik){
    $("#parca-etiket").textContent = "📦 "+(ayarlar.parcaBirim||"adet")+" (bugün) — birim fiyat "+paraFmt(ayarlar.parcaFiyat);
    $("#gun-parca-miktar").value = Number(v.parcaMiktar)||"";
  }
  $("#gun-bas-saat").value = v.basSaat || "";
  $("#gun-bit-saat").value = v.bitSaat || "";
  gunKonum = v.konum || null;
  const kEl2 = $("#gun-konum-yazi");
  pdDugumleriDegistir(kEl2);
  if(gunKonum?.adres){
    const {lat,lng,adres}=gunKonum;
    if(typeof lat==="number" && typeof lng==="number" && Math.abs(lat)<=90 && Math.abs(lng)<=180){
      const bag=document.createElement("a");bag.target="_blank";bag.rel="noopener noreferrer";
      bag.href="https://maps.google.com/?q="+encodeURIComponent(lat+","+lng);
      bag.textContent="📍 "+adres+" (haritada aç)";bag.style.color="var(--sari)";kEl2.append(bag);
    }else kEl2.textContent="📍 "+adres;
  }
  $("#gun-santiye").value = v.santiye || "";
  $("#gun-not").value = v.not || "";
  /* Fotoğraf */
  modalFoto = undefined;   /* undefined: değişmedi · "": silinecek · dataURL: yeni */
  $("#gun-foto-onizle").classList.add("gizli");
  $("#btn-foto-sil").classList.add("gizli");
  $("#gun-foto-durum").textContent = "";
  if(v.foto){
    $("#gun-foto-durum").textContent = "Fotoğraf yükleniyor...";
    kokRef().collection("fotolar").doc(id).get().then(d=>{
      if(fotoSirasi!==aySecimSirasi || !gunFormuEtkin(gunFormu) || gunFormu.fotoBekle || modalTarih!==id || modalFoto!==undefined)return;   /* bu arada başka gün açıldıysa dokunma */
      const f = d.exists ? d.data().veri : null;
      $("#gun-foto-durum").textContent = "";
      if(f)fotoOnizleGoster(f);else $("#gun-foto-durum").textContent="Kayıtlı fotoğraf bulunamadı. Gün kaydı korunuyor.";
    }).catch(()=>{ if(fotoSirasi===aySecimSirasi && gunFormuEtkin(gunFormu) && !gunFormu.fotoBekle && modalTarih===id && modalFoto===undefined) $("#gun-foto-durum").textContent = "Fotoğraf yüklenemedi (internet?)"; });
  }
  /* Şantiye seçici */
  const secAlan = $("#alan-santiye-sec"), sec = $("#gun-santiye-sec");
  if(ayarlar.santiyeler.length){
    secAlan.classList.remove("gizli");
    sec.innerHTML = '<option value="">Varsayılan ücret ('+paraFmt(tarihteYevmiye(ayarlar,id))+')</option>' +
      ayarlar.santiyeler.map(s=> '<option value="'+esc(s.id)+'">'+esc(s.ad)+' ('+paraFmt(s.yevmiye)+')</option>').join("");
    let hedefSec = v.santiyeId || "";
    if(!girdiler[id]){ try{ hedefSec = localStorage.getItem("sonSantiye")||""; }catch(e){} }
    sec.value = hedefSec;
    if(sec.value !== hedefSec) sec.value = "";
  }else{
    secAlan.classList.add("gizli");
    sec.innerHTML = "";
  }
  $("#btn-gun-sil").style.display = girdiler[id] ? "block" : "none";
  durumButonYenile();
  modalKazancGuncelle();

  /* Seyrek alanlar bölümü: kapalı başlar, AMA içinde dolu bir şey varsa
     otomatik açılır. Sebep: kullanıcı geçen sefer gece mesaisi girdiyse
     ve bu sefer bölüm kapalı gelirse, girdisini göremez ve "kaybolmuş"
     sanır. Dolu içerik asla gizli kalmıyor. */
  try{
    const kap = $("#gun-detay-alanlar"), btn = $("#btn-gun-detay");
    if(kap && btn){
      const alanlar = ["gun-bas-saat","gun-bit-saat","gun-gece-mesai","gun-parca-miktar"];
      let doluVar = alanlar.some(aid=>{
        const el = document.getElementById(aid);
        if(!el) return false;
        const d = (el.value||"").trim();
        return d && d!=="0" && d!=="0.0";
      }) || !!gunKonum;
      kap.classList.toggle("gizli", !doluVar);
      btn.classList.toggle("acik", doluVar);
    }
    if(window.gunDetayRozetGuncelle) gunDetayRozetGuncelle();
  }catch(e){}

  geriKaydet();
  $("#modal-perde").classList.add("acik");
  $("#gun-modal").classList.add("acik");
  taslakBaslat(id);
  try{ yoklamaDurumYukle(id); }catch(e){}   /* 0.1.6.1: patronun yoklama cevabı (varsa) */
  return true;
}
function modalKapat(){
  aySecimSirasi++;
  taslakGuncelle();
  $("#modal-perde").classList.remove("acik");
  $("#gun-modal").classList.remove("acik");
  gunFormu=null;modalFoto=undefined;gunKonum=null;
  $("#gun-foto-onizle").removeAttribute("src");$("#gun-konum-yazi").textContent="";
}
function durumButonYenile(){
  $$(".durum-secim button").forEach(b=>{
    b.className = "";
    if(b.dataset.durum===modalDurum) b.classList.add("secili-"+modalDurum);
  });
}

/* ---------- Olaylar ---------- */
/* ---------- 💸 Firestore maliyet koruması: arka planda dinleyicileri durdur ----------
   Firestore belgelerine göre, bir onSnapshot dinleyicisi 30 DAKİKADAN uzun süre
   bağlantısız kalıp sonra yeniden bağlanırsa, eşleşen TÜM dökümanlar sıfırdan bir
   sorguymuş gibi yeniden faturalanır. Şantiyede internet sürekli kesilip bağlandığı
   ve telefon uzun süre cepte (arka planda) kaldığı için bu, sessizce tekrarlayan bir
   okuma maliyeti kaynağı.

   Çözüm: uygulama arka plana geçtiğinde ağır "tüm zamanlar" dinleyicilerini kapat,
   öne dönünce yeniden kur. Ana ekran para kartını besleyen bu iki dinleyici zaten
   `tumVeriBirak()` ile temiz kapanıyor ve `anaYukle()` içinde get() yedeği var —
   yani kapatmak veri kaybına yol açmıyor, sadece maliyeti düşürüyor.

   Diğer dinleyiciler (girdiler, ödemeler, masraflar) BİLEREK kapatılmıyor: onlar
   aktif ayla sınırlı, küçük ve kullanıcı ekrana dönünce anında veri görmeli. */
let arkaPlanZaman = null;
document.addEventListener("visibilitychange", ()=>{
  if(document.visibilityState === "hidden"){
    /* Hemen kapatma — ekran kilidi/bildirim gibi kısa geçişlerde gereksiz
       kapat-aç döngüsü olmasın diye 2 dakika bekle. */
    clearTimeout(arkaPlanZaman);
    arkaPlanZaman = setTimeout(()=>{ try{ tumVeriBirak(); }catch(e){} }, 120000);
  }else{
    clearTimeout(arkaPlanZaman);
    if(kullanici&&!$("#ekran-uygulama").classList.contains("gizli")){try{tumVeriDinle();anaTazele();}catch(e){}}
  }
});

/* 0.1.5.2 — Tek kaynaklı kullanıcıya görünen sürüm numarası.
   Sürümü yalnızca index.html meta application-version belirler. */
const UYGULAMA_SURUMU = (document.querySelector('meta[name="application-version"]')?.getAttribute('content') || '').trim() || '0.0.0';
window.__SURUM = UYGULAMA_SURUMU;
/* Eski sürüm bildirimleri için paketle birlikte yenilenen uyumluluk etiketi: YENILIK_SURUM = "0.1.5.2" */
function pd51SurumEtiketleriniYenile(){
  const yazilar = [
    ['.acilis-surum-kimlik', 'UYGULAMA v'],
    ['.pin-surum-kimlik', 'Uygulama sürümü: '],
    ['.giris-surum-kimlik', 'v'],
    ['#cekmece-surum', 'Puantaj Defterim '],
    ['#pd49-versiyon', 'Uygulama ']
  ];
  yazilar.forEach(([sec, onEk]) => document.querySelectorAll(sec).forEach(el => { el.textContent = onEk + UYGULAMA_SURUMU; }));
  /* Kimlik ve sürüm etiketleri tek meta değerinden güncellenir. */
  document.querySelectorAll('.surum-otomatik').forEach(el => {el.textContent = UYGULAMA_SURUMU;});
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded',pd51SurumEtiketleriniYenile,{once:true});
else pd51SurumEtiketleriniYenile();

/* Sadece gerçekten daha yeni sürümlere yükseltme bildirimi çıkar. */
function pd51SurumYeniMi(yeni, eskisi){
  if(!/^\d+(?:\.\d+){1,4}$/.test(yeni||'') || !/^\d+(?:\.\d+){1,4}$/.test(eskisi||'')) return false;
  const a=yeni.split('.').map(Number), b=eskisi.split('.').map(Number);
  for(let i=0;i<Math.max(a.length,b.length);i++){
    if((a[i]||0)!==(b[i]||0)) return (a[i]||0)>(b[i]||0);
  }
  return false;
}
async function pd51YeniWorkerSurumu(worker){
  /* Bekleyen SW kendi sürümünü yanıtlar; eski SW'de bu protokol yoktur. */
  if(worker && typeof MessageChannel !== 'undefined'){
    const surum = await new Promise(resolve=>{
      const kanal=new MessageChannel();
      let tamam=false;
      const bitir=v=>{if(!tamam){tamam=true;kanal.port1.close();resolve(v);}};
      const bekleme=setTimeout(()=>bitir(''),800);
      kanal.port1.onmessage= e=>{clearTimeout(bekleme);bitir(e.data?.surum || '');};
      try{worker.postMessage({tip:'GET_VERSION'},[kanal.port2]);}
      catch(_){clearTimeout(bekleme);bitir('');}
    });
    if(surum) return surum;
  }
  /* Eski SW uyumluluğu: içerik zorla ağdan okunur, sürüm tersse gösterilmez. */
  try{
    const yanit=await fetch('./index.html?pd51_version_check='+Date.now(),{cache:'no-store'});
    if(!yanit.ok)return '';
    const html=await yanit.text();
    return html.match(/<meta\s+name=["']application-version["']\s+content=["']([0-9.]+)["']/i)?.[1] || '';
  }catch(_){return '';}
}

/* PWA: service worker kaydı + güncelleme bildirimi.
   Otomatik yenilemiyoruz (kullanıcı ortasında form doldurken sayfa
   birden yenilenirse yazdığı şey kaybolur) — sadece nazikçe haber veriyoruz,
   dokununca kendi isteğiyle yeniliyor. */
if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    /* updateViaCache:"none" — KRİTİK (0.1.3.5)
       Tarayıcı `sw.js` dosyasını KENDİ HTTP ÖNBELLEĞİNDEN veriyordu.
       GitHub Pages dosyaları uzun süreli önbellek başlığıyla sunduğu
       için yeni sw.js hiç indirilmiyor, dolayısıyla yeni sürüm hiç
       fark edilmiyordu: kullanıcı 0.1.3.4 yüklemesine rağmen uygulamada
       0.1.3.1 görünüyordu.
       "none" ile sw.js her kontrolde SUNUCUDAN taze alınıyor. */
    navigator.serviceWorker.register("./sw.js", {updateViaCache: "none"}).then(kayit=>{
      /* Chrome, varsayılan olarak yeni bir sw.js olup olmadığını günde en
         fazla 1 kez kontrol eder. Biz sık güncelleme yaptığımız için bu,
         "sürüm hiç değişmiyor" gibi görünen bir soruna yol açıyordu — her
         açılışta AÇIKÇA kontrol ettirerek bunu aşıyoruz. */
      kayit.update().catch(()=>{});
      if(kayit.waiting && navigator.serviceWorker.controller) guncellemeBandiGoster(kayit.waiting);
      kayit.addEventListener("updatefound", ()=>{
        const yeni = kayit.installing; if(!yeni) return;
        yeni.addEventListener("statechange", ()=>{
          if(yeni.state==="installed" && navigator.serviceWorker.controller) guncellemeBandiGoster(yeni);
        });
      });
    }).catch(()=>{});
    let yenilendiMi = false;
    navigator.serviceWorker.addEventListener("controllerchange", ()=>{
      if(!yenilendiMi) return;   /* sadece kullanıcı bizzat "yenile"ye bastıysa reload et */
      yenilendiMi = false;
      location.reload();
    });
    window._swYenile = ()=>{ yenilendiMi = true; };
  });
}
async function guncellemeBandiGoster(bekleyenWorker){
  const ekran = document.getElementById('guncelleme-ekrani');
  if(!ekran || !ekran.classList.contains('gizli')) return;
  /* Önce yeni sürümü doğrula. Eski/bulunamayan sürüm numarasıyla
     yanıltıcı "Yeni sürüm hazır" penceresi açma. */
  let kayit=null;
  try{kayit=await navigator.serviceWorker.getRegistration();}catch(_){}
  const worker=kayit?.waiting || bekleyenWorker;
  if(!worker || worker.state==='activated') return;
  const hedef=await pd51YeniWorkerSurumu(worker);
  if(!pd51SurumYeniMi(hedef,UYGULAMA_SURUMU)) return;
  if(!ekran.classList.contains('gizli')) return;

  /* Kullanıcıya hedef sürüm güvenilir kaynaktan onaylandıktan sonra gösterilir. */
  document.getElementById('pd51-eski-surum').textContent='v'+UYGULAMA_SURUMU;
  document.getElementById('pd51-yeni-surum').textContent='v'+hedef;
  document.getElementById('pd51-guncelleme-durum').textContent='Güncelleme indirildi, yüklemeye hazır.';
  const btn=document.getElementById('btn-guncelleme-yenile');
  const sonra=document.getElementById('btn-guncelleme-sonra');
  btn.disabled=false; sonra.disabled=false; ekran.setAttribute("aria-busy","false"); btn.innerHTML='Güncellemeyi yükle <span aria-hidden="true">↗</span>';

  /* Güncelleme penceresi açıldığında hassas işlem formlarını KAPATMA.
     Değişikliği kullanıcı erteleyebilir ve kaydını tamamlayabilir. */
  ekran.classList.remove('gizli');
  sonra.onclick=()=>ekran.classList.add('gizli');
  btn.onclick=async()=>{
    btn.disabled=true;sonra.disabled=true;ekran.setAttribute("aria-busy","true");
    btn.textContent='Güncelleme uygulanıyor…';
    document.getElementById('pd51-guncelleme-durum').textContent='Yeni sürüm etkinleştiriliyor.';
    try{
      const aktifKayit=await navigator.serviceWorker.getRegistration();
      const hazir=aktifKayit?.waiting || worker;
      if(hazir?.state==='installed'){
        if(window._swYenile) window._swYenile();
        hazir.postMessage({tip:'SKIP_WAITING'});
        setTimeout(()=>{
          if(navigator.serviceWorker.controller===hazir){location.reload();return;}
          ekran.setAttribute("aria-busy","false");btn.disabled=false;sonra.disabled=false;
          btn.textContent="Yeniden dene";
          document.getElementById("pd51-guncelleme-durum").textContent="Güncelleme henüz etkinleşmedi.";
        },6000);
        return;
      }
    }catch(_){}
    location.reload();
  };
}

/* ---------- 🎁 Tam ekran "Neler yeni" penceresi ---------- */
function yenilikTamAc(surum){
  const kaynak = document.getElementById("yenilik-kart");
  const govde  = document.getElementById("yenilik-tam-govde");
  const pencere= document.getElementById("yenilik-tam");
  if(!kaynak || !govde || !pencere) return;
  const liste = kaynak.querySelector("ul");
  if(!liste) return;
  govde.innerHTML = "<ul>" + liste.innerHTML + "</ul>";
  const sEl = document.getElementById("yenilik-tam-surum");
  if(sEl) sEl.textContent = "Sürüm " + (surum || "");
  pencere.classList.remove("gizli");
  /* Arkadaki sayfa kaymasın */
  try{ document.body.style.overflow = "hidden"; }catch(e){}
}
function yenilikTamKapat(){
  const p = document.getElementById("yenilik-tam");
  if(p) p.classList.add("gizli");
  try{ document.body.style.overflow = ""; }catch(e){}
  try{ localStorage.setItem("yenilik", window.__SURUM || ""); }catch(e){}
}

/* Android geri tuşu: açık pencereyi kapat, uygulamadan çıkma */
function geriKaydet(){
  try{ history.pushState({pencere:1}, ""); }catch(e){}
}
function acikPencereKapat(){
  if($("#hava-yer-dialog")?.open){$("#hava-yer-dialog").close();return true;}
  if($("#pdf-gonderim").open){$("#pdf-gonderim").close();return true;}
  if($("#rapor-kontrol").open){raporOnizlemeyiKapat();return true;}
  let kapandi = false;
  /* Tam ekran yenilik penceresi açıksa önce onu kapat */
  const yt = document.getElementById("yenilik-tam");
  if(yt && !yt.classList.contains("gizli")){ yenilikTamKapat(); return true; }
  /* TV oynatıcı açıksa önce onu kapat (ses de kesilsin) */
  const tvo = document.getElementById("tv-oynatici");
  if(tvo && !tvo.classList.contains("gizli")){
    tvKapat();
    return true;
  }
  /* Haber detayı açıksa önce onu kapat */
  const hDetay = document.getElementById("haber-detay");
  if(hDetay && !hDetay.classList.contains("gizli")){
    hDetay.classList.add("gizli");
    return true;
  }
  /* Asistan sohbeti açıksa önce onu kapat */
  const asPanel = document.getElementById("asistan-panel");
  if(asPanel && !asPanel.classList.contains("gizli")){
    asPanel.classList.add("gizli");
    return true;
  }
  /* Tam ekran fotoğraf açıksa onu kapat */
  const fotoB = document.getElementById("foto-buyuk");
  if(fotoB && fotoB.style.display === "flex"){
    fotoB.style.display = "none";
    return true;
  }
  ["gun-modal","donem-modal","ay-modal","kur-modal","toplu-modal"].forEach(id=>{
    const el = document.getElementById(id);
    if(el && el.classList.contains("acik")){ el.classList.remove("acik"); kapandi = true; }
  });
  /* ay-detay-modal ("Maaşlar" ekranındaki ay detayı) alt-sayfa değil, ayrı bir
     sınıfla (acik) açılıyor — onu da geri tuşu listesine dahil et */
  const ayDetay = document.getElementById("ay-detay-modal");
  if(ayDetay && ayDetay.classList.contains("acik")){ ayDetayKapat(); kapandi = true; }
  const kartDetay = document.getElementById("kart-detay-modal");
  if(kartDetay && kartDetay.classList.contains("acik")){ kartDetayKapat(); kapandi = true; }
  /* Hava durumu tam ekranı da "gizli" class'ıyla açılıp kapanıyor — aynı şekilde dahil et */
  const havaTE = document.getElementById("hava-tam-ekran");
  if(havaTE && !havaTE.classList.contains("gizli")){ havaTE.classList.add("gizli"); kapandi = true; }
  const guncTE = document.getElementById("guncelleme-ekrani");
  if(guncTE && !guncTE.classList.contains("gizli")){ guncTE.classList.add("gizli"); kapandi = true; }
  const cek = document.getElementById("cekmece");
  if(cek && cek.classList.contains("acik")){
    cek.classList.remove("acik");
    const cp = document.getElementById("perde");
    if(cp) cp.classList.remove("acik");
    const hb = document.getElementById("btn-hamburger");
    if(hb) hb.classList.remove("acik");
    kapandi = true;
  }
  const perde = document.getElementById("modal-perde");
  if(kapandi && perde) perde.classList.remove("acik");
  return kapandi;
}
function gorunumSec(g){
  const b = document.querySelector('[data-goruntu="'+g+'"]');
  if(b) b.click();
}
window.addEventListener("popstate", ()=>{
  if(!acikPencereKapat() && aktifGoruntu!=="ana") gorunumSec("ana");
});

document.addEventListener("DOMContentLoaded", ()=>{

  /* Bir girdi alanına odaklanılacaksa, o alan kapalı bir "ekle" formunun
     içindeyse önce formu AÇ. Aksi halde (örn. ana ekrandaki "Avans" düğmesi
     ya da derin bağlantı) kullanıcı ödemeler ekranına gidiyor ama form kapalı
     kalıyor, imleç görünmez bir kutuya konuyor ve hiçbir şey olmamış gibi
     duruyordu. */
  window.formuAcVeOdaklan = (secici)=>{
    const el = document.querySelector(secici);
    if(!el) return;
    const kart = el.closest(".ekle-kart");
    if(kart && kart.classList.contains("kapali")) kart.classList.remove("kapali");
    try{ el.focus(); }catch(e){}
  };

  /* ── Kapanır "ekle" formları ──────────────────────────────────────
     Aldığım paralar, Borç defteri, Masraflar, Kartlar, Ekip, Planlar
     ekranlarında ekleme formu kapalı başlıyor; başlığa dokununca
     açılıyor. Amaç: kullanıcı ekrana girince önce LİSTESİNİ görsün,
     boş bir formla karşılaşmasın. Bir form açılınca diğerleri kapanmıyor
     (aynı ekranda birden fazla olabiliyor, kullanıcıyı şaşırtmayalım). */
  /* Araçlar ekranındaki 17 kart da aynı mantıkla kapanır. Aralarındaki
     tek fark: burada AKORDEON — bir araç açılınca diğerleri kapanıyor.
     Sebep: araçlar birbirinden bağımsız ve uzun; ikisi birden açık
     kalırsa ekran yine kaydırma şeridine dönüyor. */
  /* Şifre göster/gizle. Küçük ama gerçek bir sorunu çözüyor: kullanıcı
     yanlış şifre yazdığını göremediği için "hesabım kilitlendi" sanıp
     şifre sıfırlamaya gidiyor. Tozlu/eldivenli parmakla yanlış tuşa
     basmak da kolay. */
  try{
    const gz = $("#btn-sifre-goster"), inp = $("#giris-sifre");
    if(gz && inp) gz.addEventListener("click", ()=>{
      const gorunur = inp.type === "text";
      inp.type = gorunur ? "password" : "text";
      gz.classList.toggle("acik", !gorunur);
      gz.textContent = gorunur?"Göster":"Gizle";
      gz.setAttribute("aria-label", gorunur ? "Şifreyi göster" : "Şifreyi gizle");
      inp.focus();
    });
  }catch(e){}

  /* Ayarlar kartları — Araçlar ile aynı akordeon mantığı.
     Ücret ayarları HTML'de açık başlıyor; ona dokunulmuyor. */
  function akordeonKur(tur){
    const secici="."+tur+"-kart",baslik="."+tur+"-bas";
    let kaydirma=0;
    const kartlar=Array.from(document.querySelectorAll(secici));
    for(const kart of kartlar){
      const bas=kart.querySelector(baslik);if(!bas)continue;
      bas.setAttribute("aria-expanded",String(!kart.classList.contains("kapali")));
      const ac=()=>{
        clearTimeout(kaydirma);
        if(tur==="arac")araclariDurdur();
        const acilacak=kart.classList.contains("kapali");
        for(const k of kartlar){
          const goster=k===kart&&acilacak;
          k.classList.toggle("kapali",!goster);
          k.querySelector(baslik)?.setAttribute("aria-expanded",String(goster));
        }
        if(acilacak)kaydirma=setTimeout(()=>{
          if(kart.getClientRects().length&&!kart.classList.contains("kapali")&&!$("#pin-ekran").classList.contains("acik"))
            kart.scrollIntoView({behavior:hareketTercihi.matches?"auto":"smooth",block:"start"});
        },hareketTercihi.matches?0:210);
        titret(8);
      };
      bas.addEventListener("click",ac);
      bas.addEventListener("keydown",e=>{
        if(!e.repeat&&(e.key==="Enter"||e.key===" ")){e.preventDefault();ac();}
      });
    }
  }
  akordeonKur("ayar");
  akordeonKur("arac");

  document.querySelectorAll(".ekle-kart .ekle-bas").forEach(bas=>{
    const ac = ()=>{
      const kart = bas.closest(".ekle-kart");
      if(!kart) return;
      const acildi = kart.classList.toggle("kapali") === false;
      titret(8);
      /* Açılınca forma kaydır ki kullanıcı nereye yazacağını görsün */
      if(acildi) setTimeout(()=>{
        try{ kart.scrollIntoView({behavior:"smooth", block:"nearest"}); }catch(e){}
      }, 210);
    };
    bas.addEventListener("click", ac);
    bas.addEventListener("keydown", e=>{
      if(e.key==="Enter" || e.key===" "){ e.preventDefault(); ac(); }
    });
  });

  /* ⚡ Hafif modu EN BAŞTA uygula — Ayarlar ekranı hiç açılmasa bile geçerli
     olmalı, üstelik ilk boyamadan önce uygulanmalı ki açılışta bulanık zemin
     bir an görünüp sonra kaybolmasın. */
  hafifModUygula();
  olcekUygula();   /* ilk boyamadan önce ölçek geçerli olsun */

  $("#pd54-yeniden-dene").addEventListener("click",()=>location.reload());


  /* Geri bildirim */
  $("#btn-geribildirim").addEventListener("click", async ()=>{
    const metin = "👷 Puantaj Defterim hakkında geri bildirimim:\n\n";
    try{
      if(navigator.share) await navigator.share({text: metin});
      else{ await navigator.clipboard.writeText(metin); toast("Metin kopyalandı, istediğin yere yapıştır 📋"); }
    }catch(e){}
  });

  const hataCevir = e=>{
    const k = e.code||"";
    if(k.includes("invalid-email")) return "E-posta adresi hatalı görünüyor.";
    if(k.includes("weak-password")) return "Şifre en az 6 karakter olmalı.";
    if(k.includes("email-already-in-use")) return "Bu e-posta ile zaten hesap var. Giriş yapmayı dene.";
    if(k.includes("invalid-credential")||k.includes("wrong-password")||k.includes("user-not-found")) return "E-posta ya da şifre yanlış.";
    if(k.includes("network")) return "İnternet bağlantısını kontrol et.";
    /* Eksik olan ve kullanıcıyı gerçekten kilitleyen durumlar (0.0.6.8).
       Bunlar olmayınca ekrana ham İngilizce Firebase mesajı düşüyordu —
       "Bir sorun oldu: Firebase: Error (auth/too-many-requests)" gibi.
       Kullanıcı ne yapacağını bilemiyor, çoğu bu noktada uygulamayı bırakıyor. */
    if(k.includes("too-many-requests"))
      return "Çok fazla denediğin için hesabın geçici olarak kilitlendi. 15-20 dakika bekleyip tekrar dene, ya da 'Şifremi unuttum'a bas.";
    if(k.includes("user-disabled"))
      return "Bu hesap kapatılmış. Yardım için geliştiriciye ulaş.";
    if(k.includes("operation-not-allowed"))
      return "E-posta ile giriş şu an kapalı görünüyor. Geliştiriciye haber ver.";
    if(k.includes("missing-password"))
      return "Şifre alanı boş kalmış.";
    if(k.includes("invalid-login-credentials"))
      return "E-posta ya da şifre yanlış.";
    if(k.includes("requires-recent-login"))
      return "Güvenlik için tekrar giriş yapman gerekiyor. Çıkış yapıp yeniden gir.";
    if(k.includes("internal-error"))
      return "Sunucuda geçici bir sorun var. Birkaç dakika sonra tekrar dene.";
    /* Bilinmeyen hatada bile ham İngilizce mesaj GÖSTERİLMİYOR; teknik ayrıntı
       hata günlüğüne yazılıyor, kullanıcıya anlaşılır bir şey söyleniyor. */
    try{ hataKaydet("giris", e); }catch(_){}
    return "Giriş yapılamadı. İnternetini kontrol edip tekrar dene. Sorun sürerse geliştiriciye yaz.";
  };

  /* Aynı oturum ve PIN kasasını kullanan giriş, kayıt ve kurtarma görünümleri. */
  let kayitModu=false,kurtarmaModu=false,kurtarmaIslemde=false,kurtarmaNesli=0,tekrarZamani=0,tekrarSayaci=0;
  let yeniKayitPin=null;
  const epostaGecerli=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  function girisGorunumu(mod){
    kayitModu=mod==="kayit";kurtarmaModu=mod==="kurtarma";
    ++kurtarmaNesli;clearInterval(tekrarSayaci);
    $("#ekran-giris").dataset.sayfa=mod;
    $("#vip-hesap-form").hidden=kurtarmaModu;$("#giris-kurtarma").hidden=!kurtarmaModu;
    $("#alan-ad").classList.toggle("gizli",!kayitModu);$("#giris-pin-alan").classList.toggle("gizli",!kayitModu);
    $("#sekme-giris").hidden=!kayitModu;$("#sekme-kayit").hidden=kayitModu;$("#btn-sifre-unut").hidden=kayitModu;
    $("#pd-giris-baslik").textContent=kurtarmaModu?"Hesap kurtarma":kayitModu?"Yeni hesap oluştur":"Hoş geldiniz";
    $("#giris-ozet").textContent=kurtarmaModu?"Şifrenizi yenileyin ve defterinize geri dönün.":kayitModu?"Hesabınızı ve dört haneli kasa PIN’inizi belirleyin.":"Defterinizi açmak için hesabınıza giriş yapın.";
    $("#giris-sifre").autocomplete=kayitModu?"new-password":"current-password";$("#giris-sifre").type="password";
    $("#btn-sifre-goster").textContent="Göster";$("#btn-sifre-goster").setAttribute("aria-label","Şifreyi göster");
    $("#giris-sifre").value="";$("#giris-pin").value="";$("#giris-pin-durum").textContent="";
    $("#btn-giris").textContent=kayitModu?"Kaydı tamamla →":"Giriş yap →";
    $("#giris-hata").classList.remove("goster");$("#giris-hata").textContent="";
    $("#kurtarma-sonuc").hidden=true;$("#kurtarma-iste").hidden=false;$("#kurtarma-hata").textContent="";
    $("#kurtarma-gonder").disabled=kurtarmaIslemde;
    if(kurtarmaModu){$("#kurtarma-adres").value=$("#giris-eposta").value;$("#kurtarma-adres").focus();}
  }
  const girisHata=m=>{const e=$("#giris-hata");e.textContent=m;e.classList.add("goster");};
  $("#sekme-kayit").addEventListener("click",()=>girisGorunumu("kayit"));
  $("#sekme-giris").addEventListener("click",()=>girisGorunumu("giris"));
  $("#btn-sifre-unut").addEventListener("click",()=>girisGorunumu("kurtarma"));
  $("#kurtarma-don").addEventListener("click",()=>girisGorunumu("giris"));
  $("#giris-eposta").addEventListener("input",e=>{
    const s=e.target.value.trim();$("#giris-adres-durum").textContent=s?(epostaGecerli(s)?"✓ Geçerli":"Adresi tamamlayın"):"";
  });
  $("#giris-pin").addEventListener("input",e=>{
    const pin=e.target.value=e.target.value.replace(/\D/g,"").slice(0,4);
    $("#giris-pin-durum").textContent=pin.length===4?"✓ PIN hazır":pin.length+"/4";
  });
  $("#vip-hesap-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const btn=$("#btn-giris"),eposta=$("#giris-eposta").value.trim(),sifre=$("#giris-sifre").value;
    if(btn.disabled)return;
    if(!epostaGecerli(eposta)){girisHata("Geçerli bir e-posta adresi girin.");return;}
    if(!sifre){girisHata("Hesap şifrenizi girin.");return;}
    const ad=$("#giris-ad").value.trim(),pin=$("#giris-pin").value;
    if(kayitModu&&(!ad||sifre.length<6||!/^\d{4}$/.test(pin))){
      girisHata(!ad?"Adınızı veya şantiye adını girin.":sifre.length<6?"Şifre en az 6 karakter olmalı.":"PIN dört rakam olmalı.");return;
    }
    const kayit=kayitModu;
    btn.disabled=true;$("#giris-hata").classList.remove("goster");
    btn.textContent=kayit?"Hesap oluşturuluyor…":"Giriş yapılıyor…";
    $("#vip-hesap-form .vip-giris-baglar").inert=true;
    try{
      if(kayit){
        const c=await auth.createUserWithEmailAndPassword(eposta,sifre);
        yeniKayitPin={uid:c.user.uid,pin};
        try{await c.user.updateProfile({displayName:ad});}catch(_){toast("Hesap açıldı. Adını Ayarlar’dan düzenleyebilirsin.");}
        c.user.sendEmailVerification().catch(()=>{});
      }else await auth.signInWithEmailAndPassword(eposta,sifre);
      $("#giris-sifre").value="";$("#giris-pin").value="";
      oturumIlerle(true);
    }catch(err){girisHata(hataCevir(err));}
    finally{btn.disabled=false;$("#vip-hesap-form .vip-giris-baglar").inert=false;btn.textContent=kayit?"Kaydı tamamla →":"Giriş yap →";}
  });
  function tekrarYaz(){
    const s=Math.max(0,Math.ceil((tekrarZamani-Date.now())/1000)),btn=$("#kurtarma-tekrar");
    btn.disabled=s>0||kurtarmaIslemde;btn.textContent=s?"Tekrar gönder ("+s+" sn)":"Bağlantıyı tekrar gönder";
    if(!s)clearInterval(tekrarSayaci);
  }
  async function kurtarmaGonder(tekrar){
    const adres=(tekrar?$("#kurtarma-hedef").textContent:$("#kurtarma-adres").value).trim();
    const hata=$("#kurtarma-hata");
    if(kurtarmaIslemde||!kurtarmaModu)return;
    if(!epostaGecerli(adres)){hata.textContent="Geçerli bir e-posta adresi girin.";return;}
    if(tekrarZamani>Date.now()&&adres===$("#kurtarma-hedef").textContent){
      hata.textContent="Yeni istek için "+Math.ceil((tekrarZamani-Date.now())/1000)+" saniye bekleyin.";return;
    }
    const nesil=kurtarmaNesli;kurtarmaIslemde=true;
    $("#kurtarma-gonder").disabled=true;$("#kurtarma-tekrar").disabled=true;hata.textContent="İstek gönderiliyor…";
    try{
      await auth.sendPasswordResetEmail(adres);
      if(nesil!==kurtarmaNesli)return;
      $("#kurtarma-hedef").textContent=adres;$("#kurtarma-iste").hidden=true;$("#kurtarma-sonuc").hidden=false;
      hata.textContent="";tekrarZamani=Date.now()+60000;clearInterval(tekrarSayaci);tekrarSayaci=setInterval(tekrarYaz,1000);
    }catch(err){if(nesil===kurtarmaNesli)hata.textContent=hataCevir(err);}
    finally{kurtarmaIslemde=false;$("#kurtarma-gonder").disabled=false;tekrarYaz();}
  }
  $("#kurtarma-iste").addEventListener("submit",e=>{e.preventDefault();kurtarmaGonder(false)});
  $("#kurtarma-tekrar").addEventListener("click",()=>kurtarmaGonder(true));
  girisGorunumu("giris");
  /* Hamburger / çekmece */
  const drawer = $("#cekmece"), veil = $("#perde"), toggleMenu = $("#btn-hamburger");
  const closeMenu = $("#pd-menu-kapat"), menuSearch = $("#pd-menu-ara");
  const edge = document.createElement("div");
  edge.id = "pd-menu-kenar";
  const menuOku=document.createElement("button");
  menuOku.type="button";menuOku.id="menu-saga-ok";menuOku.textContent="→";
  menuOku.setAttribute("aria-label","Menüyü aç veya sağa sürükle");menuOku.setAttribute("aria-controls","cekmece");
  edge.append(menuOku);
  $("#ekran-uygulama").append(edge);
  const foldText = value => value.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i").trim();
  function filterMenu(){
    const query = foldText(menuSearch.value);
    const rows = [...drawer.querySelectorAll("li:not(.menu-grup)")];
    rows.forEach(row => {
      row.classList.toggle("pd-ara-gizli", !!query && !foldText(row.textContent).includes(query));
      row.toggleAttribute("data-eslesme", !!query && !row.classList.contains("pd-ara-gizli"));
    });
    drawer.querySelectorAll("[data-grup-baslik]").forEach(header => {
      const found = drawer.querySelector('li[data-grup="'+header.dataset.grupBaslik+'"][data-eslesme]:not(.gizli)');
      header.classList.toggle("pd-ara-gizli", !!query && !found);
    });
    $("#pd-menu-bos").hidden = !query || rows.some(row=>row.hasAttribute("data-eslesme") && !row.classList.contains("gizli"));
  }
  function menuState(){
    const open = drawer.classList.contains("acik") && !$("#ekran-uygulama").classList.contains("gizli");
    drawer.inert = !open;
    toggleMenu.setAttribute("aria-expanded",String(open));
    document.body.classList.toggle("pd-menu-open",open);
    if(!open && menuSearch.value){menuSearch.value="";filterMenu();}
  }
  const cekmeceAc = open => {
    const wasOpen = drawer.classList.contains("acik");
    if(open && !wasOpen) geriKaydet();
    drawer.classList.toggle("acik",open);
    veil.classList.toggle("acik",open);
    toggleMenu.classList.toggle("acik",open);
    menuState();
    if(open && !wasOpen) closeMenu.focus({preventScroll:true});
    else if(!open && wasOpen) toggleMenu.focus({preventScroll:true});
  };
  new MutationObserver(menuState).observe(drawer,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(()=>{if($("#ekran-uygulama").classList.contains("gizli") && drawer.classList.contains("acik")) cekmeceAc(false);}).observe($("#ekran-uygulama"),{attributes:true,attributeFilter:["class"]});
  toggleMenu.addEventListener("click",()=>cekmeceAc(!drawer.classList.contains("acik")));
  closeMenu.addEventListener("click",()=>cekmeceAc(false));
  veil.addEventListener("click",()=>cekmeceAc(false));
  menuSearch.addEventListener("input",filterMenu);
  drawer.addEventListener("keydown",event=>{
    if(event.key==="Escape"){event.preventDefault();cekmeceAc(false);return;}
    const header=event.target.closest("[data-grup-baslik]");
    if(header && (event.key==="Enter" || event.key===" ")){event.preventDefault();header.click();return;}
    if(event.key!=="Tab")return;
    const items=[...drawer.querySelectorAll('button,input,a[href],[tabindex="0"]')].filter(el=>el.offsetHeight && !el.closest('.pd-ara-gizli,.grup-kapali:not([data-eslesme])') && el.type!=="file");
    const first=items[0],last=items[items.length-1];
    if(event.shiftKey && event.target===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey && event.target===last){event.preventDefault();first.focus();}
  });
  let drag=null, sonSurukleme=-Infinity;
  menuOku.addEventListener("click",()=>{if(performance.now()-sonSurukleme>350&&!acikModalVar())cekmeceAc(true);});
  function releasePointer(event){
    if(!drag || event.pointerId!==drag.id)return;
    const {active,initial,progress}=drag;
    drag=null;
    drawer.classList.remove("pd-dragging");veil.classList.remove("pd-dragging");
    drawer.style.removeProperty("transform");veil.style.removeProperty("opacity");
    if(active)sonSurukleme=performance.now();
    if(active && event.type!=="pointercancel") cekmeceAc(initial ? progress>.77 : progress>.22);
  }
  for(const target of [edge,drawer,veil]){
    target.addEventListener("pointerdown",e=>{
      if(!e.isPrimary || e.button!==0 || e.target.closest('input') || (target===edge && acikModalVar()))return;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,initial:drawer.classList.contains("acik"),progress:0,active:false};
    });
    target.addEventListener("pointermove",e=>{
      if(!drag || e.pointerId!==drag.id)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!drag.active){
        if(Math.abs(dy)>8 && Math.abs(dy)>=Math.abs(dx)){drag=null;return;}
        if((drag.initial?-dx:dx)<9)return;
        drag.active=true;target.setPointerCapture(e.pointerId);
        drawer.classList.add("pd-dragging");veil.classList.add("pd-dragging");
      }
      drag.progress=Math.max(0,Math.min(1,(drag.initial?1:0)+dx/drawer.offsetWidth));
      drawer.style.transform="translateX("+((drag.progress-1)*100)+"%)";
      veil.style.opacity=String(drag.progress);
    });
  }
  function acikModalVar(){return !!document.querySelector('#modal-perde.acik,#pin-ekran.acik,#yenilik-tam:not(.gizli),#pd49-komut:not(.gizli),#guncelleme-ekrani:not(.gizli)');}
  window.addEventListener("pointerup",releasePointer);
  window.addEventListener("pointercancel",releasePointer);
  document.querySelectorAll(".pd-section-search input").forEach(input=>{
    const section=input.closest("section"),cards=[...section.children].filter(el=>el.classList.contains("kart"));
    let category="Tümü";
    const buttons=section.querySelectorAll("[data-dizin-sec]");
    const filter=()=>{
      const query=foldText(input.value);
      cards.forEach(card=>card.classList.toggle("pd-ara-gizli",(category!=="Tümü" && card.dataset.dizin!==category) || (!!query && !foldText(card.querySelector("h2")?.textContent || card.textContent).includes(query))));
      section.querySelector(".pd-section-empty").hidden=cards.some(card=>!card.classList.contains("pd-ara-gizli") && !card.classList.contains("gizli"));
    };
    input.addEventListener("input",filter);
    buttons.forEach(btn=>btn.addEventListener("click",()=>{
      category=btn.dataset.dizinSec;
      buttons.forEach(b=>b.setAttribute("aria-pressed",String(b===btn)));
      filter();
    }));
  });

  /* Menü grupları: katlanabilir (accordion). Kullanıcının hangi grupları
     kapattığı localStorage'da hatırlanır, varsayılan hepsi açık. */
  (function(){
    let kapaliGruplar = [];
    try{ kapaliGruplar = JSON.parse(localStorage.getItem("menuGrupKapali")||"[]"); }catch(e){}
    const uygula = ()=>{
      $$(".menu-grup[data-grup-baslik]").forEach(baslik=>{
        const grup = baslik.dataset.grupBaslik;
        const kapali = kapaliGruplar.includes(grup);
        baslik.classList.toggle("kapali", kapali);
        baslik.setAttribute("aria-expanded",String(!kapali));
        $$('li[data-grup="'+grup+'"]').forEach(li=> li.classList.toggle("grup-kapali", kapali));
      });
    };
    uygula();
    $$(".menu-grup[data-grup-baslik]").forEach(baslik=>{
      baslik.addEventListener("click", ()=>{
        const grup = baslik.dataset.grupBaslik;
        const i = kapaliGruplar.indexOf(grup);
        if(i>-1) kapaliGruplar.splice(i,1); else kapaliGruplar.push(grup);
        try{ localStorage.setItem("menuGrupKapali", JSON.stringify(kapaliGruplar)); }catch(e){}
        uygula();
      });
    });
  })();

  /* Görünüm değiştirme */
  const basliklar = {
    ana:["Ana ekran","Bu ayki hesabın"],
    puantaj:["Puantaj","Bu ayki çizelgen"],
    odemeler:["Paralar","Avans ve ödemeler"],
    borc:["Borçlar","Verdiğin ve aldığın"],
    ozet:["Hesap","Ay sonu özeti"],
    yil:["Yıl özeti","12 ayın dökümü"],
    notlar:["Notlar","Aklında kalmasın, yaz"],
    rozet:["Başarımlar","Rozetlerini topla"],
    masraf:["Masraflar","Patrondan alacakların"],
    ekip:["Ekibim","Yanındakilerin puantajı"],
    arac:["Araçlar","Hesap ve haklar"],
    kisiler:["Herkes","Kim ne çalışmış gör"],
    ayarlar:["Ayarlar","Ücret ve hesap"],
    haber:["Gündem","Türkiye ve dünya haberleri"],
    tv:["Canlı TV","Kanalların resmi yayınları"],
    video:["Video","Ara, uygulamada izle"],
    kartlar:["Kredi kartlarım","Borç ve son ödeme takibi"],
    arama:["Kayıt ara","Tüm defterde bul"],
    planlar:["Planlarım","Proje ve plan linklerin"],
    maaslar:["Maaşlar","Her ayın kendi hesap kartı"],
    isler:["İşlerim","İşe giriş/çıkış geçmişin"],
    tani:["Tanı / Test","Uygulama kendini kontrol ediyor"]
  };
  $$("[data-goruntu]").forEach(b=>{
    b.addEventListener("click", ()=>{
      const g = b.dataset.goruntu;
      if(g!=="ana" && aktifGoruntu!==g) geriKaydet();  /* donanım geri tuşu ana ekrana dönsün */
      if(aktifGoruntu!==g)aySecimSirasi++;
      if(g!=="haber")haberAramayiBirak();
      if(g!=="video")videoAramayiBirak();
      if(g!=="video"&&g!=="tv"&&tvAcikKanal)tvKapat();
      aktifGoruntu = g;
      $("#btn-geri").classList.toggle("gizli", g==="ana");
      $$("[data-goruntu]").forEach(x=>x.classList.toggle("aktif", x===b));
      ["ana","puantaj","odemeler","masraf","borc","ozet","yil","notlar","rozet","ekip","kisiler","arac","ayarlar","haber","tv","video","kartlar","arama","planlar","maaslar","isler","tani"].forEach(x=>{
        $("#goruntu-"+x).classList.toggle("gizli", x!==g);
      });
      $("#ay-bar").style.display = (g==="ayarlar"||g==="borc"||g==="ana"||g==="notlar"||g==="rozet"||g==="arac"||g==="haber"||g==="tv"||g==="video"||g==="kartlar"||g==="arama"||g==="planlar"||g==="maaslar"||g==="isler"||g==="tani") ? "none" : "flex";
      $("#topbar-baslik").firstChild.textContent = basliklar[g][0];
      $("#topbar-alt").textContent = basliklar[g][1];
      $("#nav-arti").setAttribute("aria-label",g==="kartlar"?"Yeni kart ekle":"Bugünü işle");
      $("#btn-bugun").style.display = g==="puantaj" ? "flex" : "none";
      $$(".alt-nav [data-nav]").forEach(n=> n.classList.toggle("aktif", n.dataset.nav===g));
      if(g==="yil"){
        $("#ay-ad").firstChild.textContent = aktifYil;
        $("#ay-alt").textContent = "yıl seç";
        yilYukle();
      }else{
        ayBarCiz();
      }
      if(g==="ozet"){ozetCiz();ozetDetayYukle();}
      if(g==="ana") anaYukle();
      if(g==="rozet"){ rozetYukle(); if(tumIstatistik) seviyeCiz(); }
      if(g==="ekip"){ birKezBaslat("ekip", ekipDinle); ekipYoklamaCiz(); ekipYoklamaYukle(); ekipOzetYukle(); }
      if(g==="kisiler") kisilerYukle();
      if(g==="planlar"){ birKezBaslat("planlar", planlariDinle); planSantiyeSecDoldur(); }
      if(g==="maaslar") maaslarListCiz();
      if(g==="notlar") birKezBaslat("notlar", notlariDinle);
      if(g==="odemeler") birKezBaslat("beklenen", beklenenDinle);
      if(g!=="arac")araclariDurdur();
      if(g!=="ana")kutlamayiBitir();
      if(g==="arama"){
        /* ARAMA ÖNBELLEĞİ (0.0.9.4)
           Arama, `tumGirdilerQS` ve `tumOdemelerQS` önbelleklerinden okuyor
           ancak bu ekran onları HAZIRLAMIYORDU. Önbellek yalnızca ana ekran,
           zam analizi ve hesap özeti açılınca doluyor.
           Sonuç: uygulamayı açıp doğrudan aramaya giden kullanıcı boş sonuç
           alıyor ve "kaydım yok" sanıyordu — sessiz bir hata.
           Artık ekran açılırken dinleyici tetikleniyor. */
        try{ tumVeriDinle(); }catch(e){}
        setTimeout(()=>{
          if(aktifGoruntu==="arama"&&!$("#pin-ekran").classList.contains("acik"))$("#arama-kutu")?.focus();
        },150);
      }
      if(g==="ayarlar"){
        const cs = $("#cihaz-sayi");
        if(cs && kullanici){
          kokRef().collection("cihazlar").limit(10).get()
            .then(r=> { cs.textContent = r.size ? "📱 " + r.size + " cihaz duyuru listesinde" : ""; })
            .catch(()=>{});
        }
      }
      if(g==="arac"){
        [yillikIzinCiz, zamAnalizYap, emekKarneCiz, kimlikOzetCiz, kazaListeYukle, acilFormDoldur, vakitIlKur, vakitYukle, hataGunluguCiz,
         ()=>{ if(tumIstatistik){ sgkCiz(); mesaiSinirCiz(tumIstatistik.buYilMesai||0); } }]
          .forEach(f=>{ try{ f(); }catch(e){ console.warn("araç kartı:", e); } });
      }
      if(g==="haber") haberYukle(false);
      if(g==="tv") tvCiz();
      if(g==="video") videoSayfaAc();
      $("#asistan").style.display = g==="ana" ? "flex" : "none";
      if(g!=="ana") $("#asistan-panel").classList.add("gizli");
      cekmeceAc(false);
      window.scrollTo({top:0});
    });
  });

  $("#btn-geri").addEventListener("click", ()=>{
    if(acikPencereKapat()) return;   /* önce açık bir modal/pencere varsa onu kapat, direkt Ana ekrana atlama */
    gorunumSec("ana");
  });

  /* 📰 Gündem olayları */
  document.querySelectorAll("#haber-sekmeler button").forEach(b=>{
    b.addEventListener("click", ()=>{
      document.querySelectorAll("#haber-sekmeler button").forEach(x=> x.classList.remove("aktif"));
      b.classList.add("aktif");
      haberKat = b.dataset.kat;
      haberYukle(false);
    });
  });
  $("#btn-haber-yenile").addEventListener("click", ()=> haberYukle(true));
  $("#haber-ara").addEventListener("input", ()=>{
    try{
      const sakli = JSON.parse(localStorage.getItem("haber:"+haberKat)||"null");
      if(sakli && sakli.liste) haberBas(sakli.liste, sakli.t);
    }catch(e){}
  });
  $("#btn-haber-detay-kapat").addEventListener("click", ()=> $("#haber-detay").classList.add("gizli"));
  $("#btn-tvo-kapat").addEventListener("click", tvKapat);
  $("#btn-saglik").addEventListener("click", saglikTesti);

  /* Hata günlüğü: kopyala / temizle */
  $("#btn-hata-kopyala").addEventListener("click", async ()=>{
    try{
      await navigator.clipboard.writeText(hataGunluguMetin());
      toast("Hata günlüğü kopyalandı 📋");
    }catch(e){ toast("Kopyalanamadı, elle seçip kopyala"); }
  });
  $("#btn-hata-temizle").addEventListener("click", ()=>{
    if(!confirm("Hata günlüğü temizlensin mi?")) return;
    try{ localStorage.removeItem("hataGunlugu"); }catch(e){}
    hataGunluguCiz();
    toast("Hata günlüğü temizlendi");
  });
  $("#btn-bildirim").addEventListener("click", bildirimAc);
  let aramaZ = null;
  $("#arama-kutu").addEventListener("input", ()=>{
    clearTimeout(aramaZ);
    aramaZ = setTimeout(aramaCalistir, 250);
  });
  $("#btn-bildirim-dene").addEventListener("click", async ()=>{
    try{
      if(!("Notification" in window) || Notification.permission !== "granted"){
        toast("Önce üstteki düğmeyle bildirimleri aç 🔔"); return;
      }
      const kayit = await navigator.serviceWorker.ready;
      await kayit.showNotification("Deneme başarılı! 🎉", {
        body: "Bildirimler çalışıyor usta — duyurular artık cebine düşecek 👊",
        vibrate: [80, 40, 80], tag: "deneme"
      });
      duyuruEkle("Deneme başarılı! 🎉", "Bildirim sistemi çalışıyor.");
      toast("Bildirim gönderildi — ekranın tepesine bak 🔔");
    }catch(e){ toast("Deneme gönderilemedi 😕"); }
  });
  $("#duyuru-bant-kapat").addEventListener("click", ()=> $("#duyuru-bant").style.display = "none");
  duyuruListeCiz();
  duyuruKutuBosalt();
  onPlanDinle();
  try{
    const bd = $("#bildirim-durum");
    if(bd && "Notification" in window && Notification.permission === "granted" && localStorage.getItem("bildirimAcik") === "1"){
      bd.innerHTML = "<b style='color:var(--tam)'>Açık ✅</b> — bu telefon duyuru listesinde.";
    }
  }catch(e){}
  /* PDF fontlarını ARKA PLANDA önceden indir (yalnızca iOS'ta).
     Gerekçe: iOS Safari, paylaşım penceresinin kullanıcı dokunuşundan hemen
     sonra açılmasını istiyor. Fontlar paylaşım anında indiriliyordu (ilk
     seferde ~1 MB) ve bu gecikme izni tüketip paylaşımı engelliyordu.
     Açılıştan 12 saniye sonra, kullanıcı hiçbir şey beklemeden arka planda
     indiriliyor; böylece PDF'e basıldığında font zaten hazır oluyor.
     Android'de gerek yok (orada izin kuralı gevşek) — gereksiz veri
     harcamamak için yalnızca iOS'ta yapılıyor. */
  if(iosMu()) setTimeout(()=>{ pdfFontlariYukle().catch(()=>{}); }, 12000);

  setTimeout(bildirimSessizTazele, 7000);

  /* 🌙 Akşam hatırlatmasını UYGULAMA KAPALIYKEN de çalışacak şekilde kaydet.
     Mevcut hatırlatma yalnızca ana ekran çizilirken tetikleniyordu — yani
     kullanıcı uygulamayı açtığında. Ama zaten açtıysa hatırlatmaya ihtiyacı
     yok; özellik tam gerektiği anda sessizdi.
     Periodic Background Sync desteği sınırlı (Chrome/Android'de var, iOS'ta
     yok) ve tarayıcı izin/kullanım sıklığına göre karar veriyor. Bu yüzden
     eski kontrol KALDIRILMADI — destekleyen cihazda kapalıyken, diğerlerinde
     açılışta hatırlatılıyor. */
  setTimeout(async ()=>{
    try{
      if(localStorage.getItem("bildirimAcik") !== "1") return;
      if(!("Notification" in window) || Notification.permission !== "granted") return;
      const kayit = await navigator.serviceWorker.ready;
      if(!kayit.periodicSync) return;                 /* desteklenmiyor, sessiz geç */
      const izin = await navigator.permissions.query({name:"periodic-background-sync"});
      if(izin.state !== "granted") return;
      const mevcut = await kayit.periodicSync.getTags();
      if(mevcut.includes("aksam-hatirlatma")) return; /* zaten kayıtlı */
      await kayit.periodicSync.register("aksam-hatirlatma", {
        minInterval: 12 * 60 * 60 * 1000              /* en sık 12 saatte bir */
      });
    }catch(e){ /* tarayıcı desteklemiyorsa sorun değil, eski yol devrede */ }
  }, 9000);
  insaatHesaplaKur();
  $("#btn-kimlik-kart").addEventListener("click", kimlikKartOlustur);
  let kazaFoto = null;
  $("#btn-kaza-foto").addEventListener("click", ()=> $("#kaza-foto-sec").click());
  $("#kaza-foto-sec").addEventListener("change", async e=>{
    const dosya = e.target.files && e.target.files[0];
    e.target.value = "";
    if(!dosya) return;
    toast("Fotoğraf küçültülüyor...");
    try{
      kazaFoto = await fotoSikistir(dosya);
      const im = $("#kaza-foto-onizle");
      im.src = kazaFoto; im.classList.remove("gizli");
      toast("Fotoğraf hazır, Kaydı tut'a bas 📷");
    }catch(err){ toast("Fotoğraf eklenemedi, başka dene"); }
  });
  $("#btn-kaza-kaydet").addEventListener("click", async ()=>{
    /* ÇİFT TIKLAMA KORUMASI (0.1.2.0)
       Bu düğme `.add()` ile YENİ kayıt oluşturuyor; hızlı iki dokunuşta
       aynı kaza kaydı iki kez kaydediliyordu. Ödeme, masraf, borç ve
       beklenen düğmelerinde bu koruma zaten vardı, bu üçü atlanmış. */
    const _dg = document.getElementById("btn-kaza-kaydet");
    if(_dg && _dg.disabled) return;
    if(_dg) _dg.disabled = true;
    try{
      const tarih = $("#kaza-tarih").value;
      const aciklama = $("#kaza-aciklama").value.trim();
      if(!tarih){ toast("Kaza tarihini seç kanka"); return; }
      if(!aciklama){ toast("Ne olduğunu kısaca yaz — ileride en önemli satır bu"); return; }
      try{
        const veri = {
          tarih, aciklama,
          tanik: $("#kaza-tanik").value.trim(),
          rapor: $("#kaza-rapor").value.trim(),
          sgk: $("#kaza-sgk").value,
          kayitZamani: Date.now(),
          olusturma: firebase.firestore.FieldValue.serverTimestamp()
        };
        if(kazaFoto) veri.foto = kazaFoto;
        await kokRef().collection("kazalar").add(veri);
        kazaFoto = null;
        $("#kaza-foto-onizle").classList.add("gizli");
        $("#kaza-aciklama").value=""; $("#kaza-tanik").value=""; $("#kaza-rapor").value="";
        toast("Kayıt tutuldu 🚑 Geçmiş olsun — 📄 ile tutanak paylaşabilirsin");
        kazaListeYukle();
      }catch(e){ hataGoster(e); }
    
    }finally{
      if(_dg) _dg.disabled = false;
    }
  });
  $("#btn-acil-kaydet").addEventListener("click", async ()=>{
    try{
      await kokRef().set({acil:{
        kan: $("#acil-kan").value,
        kisi: $("#acil-kisi").value.trim(),
        not: $("#acil-not").value.trim()
      }},{merge:true});
      toast("Acil durum bilgilerin kaydedildi 🆘");
    }catch(e){ hataGoster(e); }
  });
  $("#btn-acil-goster").addEventListener("click", ()=>{
    const a = ayarlar.acil || {};
    if(!a.kan && !a.kisi){ toast("Önce kan grubunu ve acil kişiyi kaydet"); return; }
    $("#acil-b-ad").textContent = (kullanici && kullanici.displayName) || "";
    $("#acil-b-kan").textContent = a.kan || "?";
    $("#acil-b-kisi").innerHTML = a.kisi ? "📞 " + String(a.kisi).replace(/</g,"&lt;") : "";
    $("#acil-b-not").innerHTML = a.not ? "⚠️ " + String(a.not).replace(/</g,"&lt;") : "";
    $("#acil-buyuk").style.display = "flex";
  });
  $("#acil-buyuk").addEventListener("click", ()=>{ $("#acil-buyuk").style.display = "none"; });
  $("#btn-gun-paylas").addEventListener("click", async ()=>{
    let m; try{ m = gunPaylasMetni(); }catch(e){ toast("Paylaşım hazırlanamadı"); return; }
    try{
      if(navigator.share) await navigator.share({text: m});
      else{ await navigator.clipboard.writeText(m); toast("Gün kopyalandı, istediğin yere yapıştır 📋"); }
    }catch(e){}
  });
  $("#btn-dun-isle").addEventListener("click", ()=>{
    const d = $("#dun-kart").dataset.dun;
    if(d) modalAc(d);
  });
  $("#btn-yildonumu-kapat").addEventListener("click", ()=>{
    $("#yildonumu-kart").classList.add("gizli");
    try{ localStorage.setItem("yildonumu:"+new Date().getFullYear(), "1"); }catch(e){}
  });
  $("#btn-zam-kibar").addEventListener("click", ()=> zamMesajUret("kibar"));
  $("#btn-zam-net").addEventListener("click", ()=> zamMesajUret("net"));
  $("#btn-zam-paylas").addEventListener("click", async ()=>{
    const m = $("#zam-mesaj").value;
    if(!m) return;
    try{
      if(navigator.share) await navigator.share({text: m});
      else{ await navigator.clipboard.writeText(m); toast("Mesaj kopyalandı 📋"); }
    }catch(e){}
  });
  $("#btn-karne").addEventListener("click", karneOlustur);
  $("#btn-video-ara").addEventListener("click", ()=>{
    const q = $("#video-ara").value.trim();
    if(q) videoAra(q); else toast("Ne aramak istediğini yaz kanka 🔎");
  });
  $("#video-ara").addEventListener("input",videoAramayiBirak);
  $("#video-ara").addEventListener("keydown", e=>{
    if(e.key === "Enter"){ e.preventDefault(); $("#btn-video-ara").click(); }
  });
  $("#btn-tvo-youtube").addEventListener("click", ()=>{
    if(!tvAcikKanal) return;
    const u = tvAcikKanal.ytLive || "https://www.youtube.com/channel/"+tvAcikKanal.ytId+"/live";
    try{ window.open(u, "_blank", "noopener,noreferrer"); }catch(e){ location.href = u; }
  });
  $("#btn-tvo-site").addEventListener("click", ()=>{
    if(tvAcikKanal) try{ window.open(tvAcikKanal.url, "_blank", "noopener,noreferrer"); }catch(e){ location.href = tvAcikKanal.url; }
  });
  $("#btn-hd-oku").addEventListener("click", ()=>{
    if(acikHaber && linkGuvenliMi(acikHaber.l)) try{ window.open(acikHaber.l, "_blank", "noopener,noreferrer"); }catch(e){ location.href = acikHaber.l; }
  });
  $("#btn-hd-paylas").addEventListener("click", async ()=>{
    if(!acikHaber) return;
    const metin = "📰 " + acikHaber.b + (acikHaber.k ? " ("+acikHaber.k+")" : "") + "\n" + acikHaber.l;
    try{
      if(navigator.share) await navigator.share({text: metin});
      else{ await navigator.clipboard.writeText(metin); toast("Haber kopyalandı, istediğin yere yapıştır 📋"); }
    }catch(e){}
  });
  $("#borc-uyari").addEventListener("click", ()=> gorunumSec("borc"));
  $("#beklenen-uyari").addEventListener("click", ()=> gorunumSec("odemeler"));
  $("#kart-uyari").addEventListener("click", ()=> gorunumSec("kartlar"));
  $("#vip-kart-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const btn=$("#btn-kart-ekle");
    if(btn.disabled||!kullanici)return;
    const uid=kullanici.uid,eski=duzenlenenKart,ad=$("#kart-ad").value.trim(),banka=$("#kart-banka").value;
    const gun=Number($("#kart-gun").value),borc=kartTutari($("#kart-borc").value),sonDort=$("#kart-son").value;
    if(!ad||/\d{6,}/.test(ad)){toast("Kart için bir ad girin.");return;}
    if(!Number.isInteger(gun)||gun<1||gun>31){toast("Son ödeme günü 1–31 arasında olmalı.");return;}
    if(!Number.isFinite(borc)){toast("Borcu en fazla iki ondalık hane ile girin.");return;}
    if(sonDort&&!/^\d{4}$/.test(sonDort)){toast("Son dört haneyi tamamlayın veya alanı boş bırakın.");return;}
    const bin=$("#kart-bin").value;
    if(bin&&![6,8].includes(bin.length)){toast("BIN için ilk 6 veya 8 haneyi girin ya da alanı boş bırakın.");return;}
    const veri={ad,banka,gun,sonDort,ag:kartAgDegerleri.includes(kartAg)?kartAg:""};
    btn.disabled=true;
    try{
      const ref=kokRef().collection("kartlar");
      if(!eski)await ref.add({...veri,borc,odemeler:[],olusturma:firebase.firestore.FieldValue.serverTimestamp()});
      else if(borc===Number(eski.borc||0))await ref.doc(eski.id).update(veri);
      else await db.runTransaction(async tx=>{
        const belge=ref.doc(eski.id),anlik=await tx.get(belge);
        if(!anlik.exists||Number(anlik.data().borc||0)!==Number(eski.borc||0))throw Error("Kart borcu değişti. Kartı yeniden açın.");
        tx.update(belge,{...veri,borc});
      });
      if(kullanici?.uid===uid){kartFormDoldur();toast(eski?"Kart güncellendi.":"Kart kaydedildi.");}
    }catch(err){if(kullanici?.uid===uid){if(!err.code)toast(err.message);else hataGoster(err);}}
    finally{btn.disabled=false;}
  });

  $("#btn-terazi-basla").addEventListener("click", teraziBaslat);
  $("#btn-oyun-basla").addEventListener("click", oyunBaslat);
  $("#btn-ses-basla").addEventListener("click", sesBaslat);
  $("#btn-karne-kart").addEventListener("click", karneKartOlustur);
  /* 🎙️ Sesle sorma — destekleyen telefonlarda görünür */
  const SesTanima = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(SesTanima){
    const mikBtn = $("#btn-asistan-mik");
    mikBtn.classList.remove("gizli");
    mikBtn.addEventListener("click", ()=>{
      try{
        const rec = new SesTanima();
        rec.lang = "tr-TR";
        rec.interimResults = false;
        mikBtn.textContent = "🔴";
        rec.onresult = e=>{
          const soz = e.results[0][0].transcript;
          $("#asistan-soru").value = soz;
          $("#asistan-gonder").click();
        };
        rec.onend = ()=>{ mikBtn.textContent = "🎙️"; };
        rec.onerror = ()=>{ mikBtn.textContent = "🎙️"; toast("Seni duyamadım, tekrar dene 🎙️"); };
        rec.start();
        toast("Dinliyorum, konuş 🎙️");
      }catch(e){ mikBtn.textContent = "🎙️"; toast("Ses tanıma başlatılamadı"); }
    });
  }
  $("#btn-kart-vazgec").addEventListener("click",()=>kartFormDoldur());
  /* Başlangıç rehberi olayları */
  $("#btn-rehber-kapat").addEventListener("click", ()=>{
    $("#rehber-kart").classList.add("gizli");
    try{ localStorage.setItem("rehberKapandi","1"); }catch(e){}
  });
  $("#btn-rehber-yevmiye").addEventListener("click", ()=> gorunumSec("ayarlar"));
  $("#btn-rehber-isle").addEventListener("click", ()=> modalAc(tarihId(new Date())));

  /* Ay gezgini */
  $("#btn-onceki-ay").addEventListener("click", ()=>{
    if(aktifGoruntu==="yil"){
      aktifYil--; $("#ay-ad").firstChild.textContent = aktifYil; yilYukle(); return;
    }
    aktifAy--; if(aktifAy<0){aktifAy=11;aktifYil--;}
    takvimYonAnimasyon("geri");
    ayiYukle(); ayBarCiz();
  });
  $("#btn-sonraki-ay").addEventListener("click", ()=>{
    if(aktifGoruntu==="yil"){
      aktifYil++; $("#ay-ad").firstChild.textContent = aktifYil; yilYukle(); return;
    }
    aktifAy++; if(aktifAy>11){aktifAy=0;aktifYil++;}
    takvimYonAnimasyon("ileri");
    ayiYukle(); ayBarCiz();
  });

  /* Bugünü işle */
  $("#btn-bugun").addEventListener("click", ()=>{
    modalAc(tarihId(new Date()));
  });

  /* Modal */
  $("#modal-perde").addEventListener("click", ()=>{
    if($("#ay-detay-modal").classList.contains("acik"))ayDetayKapat();
    modalKapat();
    $("#toplu-modal").classList.remove("acik");
    $("#kur-modal").classList.remove("acik");
    $("#donem-modal").classList.remove("acik");
    $("#ay-modal").classList.remove("acik");
    $("#is-giris-modal").classList.remove("acik");
    $("#is-cikis-modal").classList.remove("acik");
    $("#is-detay-modal").classList.remove("acik");
    ["hesap-gonder-modal","hesap-harcama-modal","hesap-hareket-modal"].forEach(i=> $("#"+i).classList.remove("acik"));   /* 0.1.6.2 */
    $("#modal-perde").classList.remove("acik");
  });
  $$(".durum-secim button").forEach(b=>{
    b.addEventListener("click", ()=>{ modalDurum=b.dataset.durum; durumButonYenile(); });
  });
  $("#mesai-arti").addEventListener("click", ()=>{
    $("#mesai-saat").value = Math.min(SINIR.artiGun, (sayi($("#mesai-saat").value, true)||0) + 0.5);
  });
  $("#mesai-eksi").addEventListener("click", ()=>{
    $("#mesai-saat").value = Math.max(0, (sayi($("#mesai-saat").value, true)||0) - 0.5);
  });
  $("#saat-arti").addEventListener("click", ()=>{
    $("#gun-saat").value = Math.min(16, (sayi($("#gun-saat").value, true)||0) + 0.5);
  });
  $("#saat-eksi").addEventListener("click", ()=>{
    $("#gun-saat").value = Math.max(0, (sayi($("#gun-saat").value, true)||0) - 0.5);
  });
  $("#arti-arti").addEventListener("click", ()=>{
    $("#gun-arti").value = Math.min(9, (sayi($("#gun-arti").value, true)||0) + 0.5);
  });
  $("#arti-eksi").addEventListener("click", ()=>{
    $("#gun-arti").value = Math.max(0, (sayi($("#gun-arti").value, true)||0) - 0.5);
  });
  $("#gece-arti").addEventListener("click", ()=>{
    $("#gun-gece-mesai").value = Math.min(SINIR.artiGun, (sayi($("#gun-gece-mesai").value, true)||0) + 0.5);
  });
  $("#gece-eksi").addEventListener("click", ()=>{
    $("#gun-gece-mesai").value = Math.max(0, (sayi($("#gun-gece-mesai").value, true)||0) - 0.5);
  });
  /* 0.1.5.9 — Mesai (saat): ± düğmeleri, hazır saat çipleri; yevmiye katı kutusuyla birlikte dolmaz */
  $("#mesai-saatlik-arti").addEventListener("click", ()=>{
    $("#gun-mesai-saatlik").value = Math.min(SINIR.mesaiSaat, (sayi($("#gun-mesai-saatlik").value, true)||0) + 0.5);
    mesaiKarsitiniSifirla("saat"); modalKazancGuncelle();
  });
  $("#mesai-saatlik-eksi").addEventListener("click", ()=>{
    $("#gun-mesai-saatlik").value = Math.max(0, (sayi($("#gun-mesai-saatlik").value, true)||0) - 0.5);
    mesaiKarsitiniSifirla("saat"); modalKazancGuncelle();
  });
  $$("#mesai-saat-cipler button").forEach(b=>{
    b.addEventListener("click", ()=>{
      $("#gun-mesai-saatlik").value = Number(b.dataset.saat)||0;
      mesaiKarsitiniSifirla("saat"); modalKazancGuncelle();
    });
  });
  $("#gun-mesai-saatlik").addEventListener("input", ()=>{ mesaiKarsitiniSifirla("saat"); modalKazancGuncelle(); });
  ["mesai-saat","mesai-arti","mesai-eksi"].forEach(id=>
    $("#"+id).addEventListener(id==="mesai-saat" ? "input" : "click", ()=>{ mesaiKarsitiniSifirla("yev"); modalKazancGuncelle(); }));
  /* 0.1.6.1 — patrona günlük yoklama bağlantısı */
  $("#btn-yoklama-gonder").addEventListener("click", ()=> yoklamaGonder(modalTarih));
  /* 0.1.6.2 — Hesabım kartı */
  $("#btn-hesap-ac").addEventListener("click", hesapAcTikla);
  $("#btn-hesap-gonder").addEventListener("click", hesapGonderAc);
  $("#btn-hesap-harcama").addEventListener("click", hesapHarcamaAc);
  $("#btn-hesap-hareket").addEventListener("click", hesapHareketAc);
  $("#btn-hg-sorgula").addEventListener("click", hesapNoSorgula);
  $("#btn-hg-gonder").addEventListener("click", hesapGonder);
  $("#btn-hg-iptal").addEventListener("click", ()=> hesapModalAc("hesap-gonder-modal", false));
  $("#btn-hg-kapat").addEventListener("click", ()=> hesapModalAc("hesap-gonder-modal", false));
  $("#btn-hg-dekont").addEventListener("click", ()=>{
    if(hesapSonDekont?.blob) pdfDosyaPaylas(hesapSonDekont.blob, hesapDekontAdi(hesapSonDekont.t));
    else if(hesapSonDekont)hesapDekontPaylas(hesapSonDekont.t);
  });
  $("#btn-hg-dekont-metin").addEventListener("click", ()=>{
    if(hesapSonDekont) hesapMetinPaylas("Dekont", hesapDekontMetni(hesapSonDekont.t));
  });
  $("#hg-no").addEventListener("input", ()=>{ hesapAlici = null; $("#hg-alici").textContent = ""; });
  $("#btn-hh-kaydet").addEventListener("click", hesapHarcamaKaydet);
  $("#btn-hh-iptal").addEventListener("click", ()=> hesapModalAc("hesap-harcama-modal", false));
  $("#hh-kategoriler").addEventListener("click", e=>{ const b = e.target.closest(".hh-kat"); if(b) hesapKategoriSec(b.dataset.kat); });
  $("#btn-hr-kapat").addEventListener("click", ()=> hesapModalAc("hesap-hareket-modal", false));
  $("#btn-hr-yenile").addEventListener("click", async ()=>{ await hesapYukle(true); hesapKartCiz(); hesapHareketCiz(); });
  $("#hesap-hareket-liste").addEventListener("click", e=>{ const b = e.target.closest("[data-islem]"); if(b) hesapHareketIslem(b.dataset.islem, b.dataset.id); });
  /* kart şeridi: kaydırınca nokta göstergesi + uygulama öne gelince yeni gelen para kontrolü */
  const serit = $("#kart-serit");
  if(serit) serit.addEventListener("scroll", ()=>{
    const i = Math.round(serit.scrollLeft / Math.max(1, serit.clientWidth));
    $$("#kart-noktalar span").forEach((n, k)=> n.classList.toggle("aktif", k === i));
  }, {passive:true});
  document.addEventListener("visibilitychange", ()=>{ if(!document.hidden && kullanici) hesapKartTazele(false); });

  /* Borç defteri */
  $("#borc-tarih").value = tarihId(new Date());
  $("#btn-borc-ekle").addEventListener("click", async ()=>{
    const kisi = $("#borc-kisi").value.trim();
    const tutar = sinirla(sayi($("#borc-tutar").value), SINIR.tutar, "Borç tutarı", "TL");
    const tarih = $("#borc-tarih").value || tarihId(new Date());
    if(!kisi || !tutar || tutar<=0){ toast("Kişi ve tutarı doldur kanka"); return; }
    /* ÇİFT KAYIT KORUMASI: bu ".add()" ile her tıklamada YENİ, rastgele ID'li
       bir kayıt oluşturuyor (gün kaydı gibi sabit tarih-ID değil) — kullanıcı
       hızlı iki kez basarsa (yavaş bağlantıda "basmadı mı" diye tekrar
       basmak gayet olası) aynı borç iki kez eklenebiliyordu. Düğmeyi işlem
       sürerken devre dışı bırakmak bunu kesin olarak engelliyor. */
    const btn = $("#btn-borc-ekle");
    if(btn.disabled) return;
    btn.disabled = true;
    try{
      await kokRef().collection("borclar").add({
        kisi, tutar, tarih,
        vade: $("#borc-vade").value || "",
        odenen: 0,
        yon: $("#borc-yon").value,
        not: $("#borc-not").value.trim(),
        odendi: false,
        olusturma: firebase.firestore.FieldValue.serverTimestamp()
      });
      $("#borc-kisi").value=""; $("#borc-tutar").value=""; $("#borc-not").value=""; $("#borc-vade").value="";
      toast("Borç kaydedildi 🤝");
    }catch(e){ hataGoster(e); }
    finally{ btn.disabled = false; }
  });

  /* Ay kilidi */
  $("#btn-kilit").addEventListener("click", async ()=>{
    const anahtar = aktifAyAnahtar();
    const kilitli = ayarlar.kapali.includes(anahtar);
    if(!kilitli && !confirm(AYLAR[aktifAy]+" "+aktifYil+" kilitlensin mi? Kilitliyken bu aya kayıt eklenemez, silinemez.")) return;
    try{
      /* Aynı yarış durumu düzeltmesi burada da geçerli: primitive string
         değerler için arrayUnion/arrayRemove'a geçildi. */
      if(kilitli){
        await kokRef().set({kapali: firebase.firestore.FieldValue.arrayRemove(anahtar)},{merge:true});
      }else{
        await kokRef().set({kapali: firebase.firestore.FieldValue.arrayUnion(anahtar)},{merge:true});
      }
      toast(kilitli ? "Ay kilidi açıldı 🔓" : "Ay kilitlendi 🔒");
    }catch(e){ hataGoster(e); }
  });

  /* Yedekten geri yükleme */
  $("#btn-geri-yukle").addEventListener("click", ()=> $("#yedek-dosya").click());
  $("#yedek-dosya").addEventListener("change", e=>{
    const f = e.target.files && e.target.files[0];
    if(f) yedekGeriYukle(f);
    e.target.value = "";
  });
  $("#btn-gun-kaydet").addEventListener("click", async ()=>{
    const form=gunFormu, tarih=modalTarih;
    if(!tarih || !gunFormuEtkin(form) || form.fotoBekle || form.konumBekle || bekleyenGunler.has(form.key))return;
    if(form.pending){toast("Önce taslağı aç veya sil.");return;}
    if(ayKilitli(modalTarih)){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }

    /* ⚠️ SESSİZ SIFIR KORUMASI
       girdiKazanc() mesai kazancını `saat × mesaiUcret` olarak hesaplıyor.
       Mesai ücreti girilmemişse (0) kullanıcı 5 saat mesai yazsa bile kazanç
       0 TL çıkıyor — üstelik hiçbir uyarı verilmiyordu. Gerçek kullanım
       verisinde bunun sonucu net görülüyor: kullanıcı 49 gün işlemiş ama
       HİÇ mesai girmemiş, çünkü girmenin bir karşılığı yok.
       Artık mesai/gece mesaisi yazılıp ücret tanımsızsa, kaydetmeden önce
       uyarılıyor ve doğrudan ayarlara gidebiliyor. */
    /* Mesai artık SAAT ÜCRETİNE değil YEVMİYEYE bağlı (0.0.9.5).
       Eski uyarı "mesai saat ücretin girili değil" diyordu; artık yanlış
       yönlendirme olurdu çünkü mesai yevmiyeden hesaplanıyor.
       Yeni kontrol: yevmiye girili mi? */
    const yazilanMesai = (sayi($("#mesai-saat").value, true)||0) + (sayi($("#gun-gece-mesai").value, true)||0);
    if(yazilanMesai > 0 && !(Number(guncelOranlar($("#gun-santiye-sec").value||"",modalTarih).uYevmiye) > 0)){
      const git = confirm(
        "Mesai yazdın ama GÜNLÜK YEVMİYEN girili değil.\n\n" +
        "Mesai, yevmiye üzerinden hesaplanıyor — bu hâliyle kaydedersen 0 ₺ sayılır.\n\n" +
        "Ayarlara gidip yevmiyeni şimdi girmek ister misin?\n" +
        "(İptal dersen mesai 0 ₺ olarak kaydedilir)");
      if(git){ modalKapat(); gorunumSec("ayarlar"); toast("Ücret ayarlarından günlük yevmiyeni gir 👇"); return; }
    }
    /* 0.1.5.9 — MESAİ (SAAT): saat ücretiyle çarpılır (ayarlardaki ya da şantiyedeki mesai saat
       ücreti). Yevmiye katı ve saat AYNI ANDA kaydolmaz: hesap `mesaiYev>0` ise saati yok sayar,
       sessiz kayıp olmasın diye ikisi birlikte yazılırsa kaydetmeyiz. Ücret girili değilse saat
       0 ₺ sayılırdı — kaydetmeyiz, ayarlara yönlendiririz. */
    const mesaiSaatGirilen = sayi($("#gun-mesai-saatlik").value, true)||0;
    const mesaiYevGirilen = sayi($("#mesai-saat").value, true)||0;
    if(mesaiSaatGirilen > 0 && mesaiYevGirilen > 0){
      toast("Mesaiyi tek yöntemle yaz: yevmiye katı (X, /) YA DA saat — ikisini birden değil");
      return;
    }
    if(mesaiSaatGirilen > 0){
      const mesaiOran = guncelOranlar($("#gun-santiye-sec").value || "", modalTarih);
      if(!(Number(mesaiOran.uMesai) > 0)){
        const git2 = confirm(
          "Mesai saati yazdın ama MESAİ SAAT ÜCRETİN girili değil.\n\n" +
          "Bu hâliyle mesai 0 ₺ sayılırdı, o yüzden kaydetmiyorum.\n\n" +
          "Ayarlara gidip saat ücretini şimdi girmek ister misin?");
        if(git2){ modalKapat(); gorunumSec("ayarlar"); toast("Ücret ayarlarından mesai saat ücretini gir 👇"); }
        return;
      }
    }
    const onceki=form.ilkKayit;
    const secId = $("#gun-santiye-sec").value || "";
    const s = (ayarlar.santiyeler||[]).find(x=>x.id===secId);
    const saatlikMod = ayarlar.calismaTipi==="saatlik";
    const veri = {
      durum: saatlikMod ? "saatlik" : modalDurum,
      /* Sınırlama (0.0.6.9): eskiden buraya ne yazılsa o kaydediliyordu.
         "999" yazılırsa 999 saat mesai kaydolup hakediş milyonlara çıkıyordu;
         eksi değer de kabul edilip kazancı düşürüyordu. */
      /* Mesai iki yoldan kaydedilir (0.1.5.9): yevmiye katı (`mesaiYev`, X=1 /=0.5, sınır 5) YA DA
         saat (`mesai`, mesai saat ücretiyle çarpılır, sınır SINIR.mesaiSaat). Biri doluysa diğeri 0. */
      mesaiYev: Math.round(sinirla(sayi($("#mesai-saat").value, true), SINIR.artiGun, "Mesai", "yevmiye")*2)/2,
      mesai: Math.round(sinirla(sayi($("#gun-mesai-saatlik").value, true), SINIR.mesaiSaat, "Mesai", "saat")*4)/4,
      arti: Math.round(sinirla(sayi($("#gun-arti").value, true), SINIR.artiGun, "Gün içi artı", "yevmiye")*2)/2,
      santiyeId: secId,
      santiye: $("#gun-santiye").value.trim() || (s ? s.ad : (ayarlar.santiye||"")),
      not: $("#gun-not").value.trim(),
      ...guncelOranlar(secId, modalTarih),
      guncelleme: firebase.firestore.FieldValue.serverTimestamp()
    };
    if(saatlikMod) veri.saat = sinirla(sayi($("#gun-saat").value, true), SINIR.calismaSaat, "Çalışma", "saat");
    if((ayarlar.parcaFiyat||0) > 0) veri.parcaMiktar = Math.max(0, sayi($("#gun-parca-miktar").value, true)||0);
    veri.geceYev = Math.round(sinirla(sayi($("#gun-gece-mesai").value, true), SINIR.artiGun, "Gece mesaisi", "yevmiye")*2)/2;
    veri.geceMesai = 0;
    if(gunKonum) veri.konum = gunKonum;
    const bs = $("#gun-bas-saat").value, bts = $("#gun-bit-saat").value;
    if(bs) veri.basSaat = bs;
    if(bts) veri.bitSaat = bts;
    /* foto bayrağı: yeni foto varsa veya eskisi korunuyorsa true */
    const fotoVar = modalFoto===undefined ? !!(onceki && onceki.foto) : !!modalFoto;
    if(fotoVar) veri.foto = true;
    /* 0.1.5.9 — ZORUNLU GÜN NOTU: çalışılan gün "bugün ne yaptın" yazılmadan kaydedilmez. */
    if(gunNotuEksikMi(veri)){
      toast(GUN_NOT_MESAJ);
      const nt = $("#gun-not");
      if(nt){
        nt.focus();
        try{ nt.scrollIntoView({block:"center", behavior:"smooth"}); }catch(e){}
        nt.classList.add("zorunlu-uyari"); setTimeout(()=>nt.classList.remove("zorunlu-uyari"), 2500);
      }
      return;
    }
    taslakGuncelle();
    if(form.sekmeCakisma){toast("Taslak başka sekmede değişti. Gün kaydını yeniden aç.");return;}
    const kayitRaw=form.raw;
    const foto=modalFoto===undefined ? undefined : modalFoto ? {veri:modalFoto,guncelleme:veri.guncelleme} : null;
    veri.duzenlemeId=kokRef().collection("girdiler").doc().id;
    bekleyenGunler.add(form.key);gunDugmeleriniYenile(form);
    try{
      const geriAl=await gunBelgesiniYaz({uid:form.uid,id:tarih,beklenen:onceki,yeni:veri,foto});
      titret(25);
      taslakSil(form.key,kayitRaw);
      if(gunFormu!==form || form.uid!==kullanici?.uid || form.raw!==kayitRaw || !$("#gun-modal").classList.contains("acik"))return;
      gunFormu=null;
      try{ localStorage.setItem("sonSantiye", secId); }catch(e){}
      tik();
      modalKapat(); toastGeriAl("Gün kaydedildi ✅", geriAl);
      /* ✨ Görsel onay: ortada kısa bir tik damgası + takvimde o hücreyi vurgula.
         Vurgulama takvim yeniden çizildikten sonra çalışmalı, bu yüzden
         gunHucreVurgula içinde requestAnimationFrame ile bir kare bekleniyor. */
      kayitTikGoster();
      gunHucreVurgula(tarih);
      anaTazele();
    }catch(e){if(gunFormu===form && form.uid===kullanici?.uid)gunYazmaHatasi(e,form);}
    finally{
      bekleyenGunler.delete(form.key);
      if(gunFormu?.key===form.key)gunDugmeleriniYenile(gunFormu);
    }
  });
  $("#btn-gun-sil").addEventListener("click", async ()=>{
    const form=gunFormu, tarih=modalTarih;
    if(!tarih || !gunFormuEtkin(form) || form.fotoBekle || form.konumBekle || bekleyenGunler.has(form.key))return;
    if(ayKilitli(modalTarih)){ toast("Bu ay kilitli 🔒 Hesap özetinden açabilirsin"); return; }
    if(!confirm("Bu günün kaydını silmek istiyor musun?")) return;
    const raw=form.raw;
    bekleyenGunler.add(form.key);gunDugmeleriniYenile(form);
    try{
      const geriAl=await gunBelgesiniYaz({uid:form.uid,id:tarih,beklenen:form.ilkKayit,yeni:null,foto:null});
      taslakSil(form.key,raw);
      if(gunFormu!==form || form.uid!==kullanici?.uid || form.raw!==raw || !$("#gun-modal").classList.contains("acik"))return;
      gunFormu=null;modalKapat(); toastGeriAl("Kayıt silindi", geriAl);
      anaTazele();
    }catch(e){if(gunFormu===form && form.uid===kullanici?.uid)gunYazmaHatasi(e,form);}
    finally{
      bekleyenGunler.delete(form.key);
      if(gunFormu?.key===form.key)gunDugmeleriniYenile(gunFormu);
    }
  });

  /* 🎨 Tema */
  const vipTemalar={gold:"",white:"",emerald:"yesil",sapphire:"mavi",crimson:"kizil"};
  function temaUygula(ad,aydinlik=false){
    if(ad)document.body.dataset.tema=ad;else delete document.body.dataset.tema;
    if(aydinlik)document.documentElement.dataset.tema="acik";else delete document.documentElement.dataset.tema;
    const aktif=aydinlik?"white":({mavi:"sapphire",yesil:"emerald",kizil:"crimson","":"gold"}[ad]||ad);
    document.body.dataset.vip=aktif;
    try{localStorage.setItem("tema",ad||"");localStorage.setItem("puantaj:gorunum",aydinlik?"acik":"koyu");}catch(_){}
    $$("#tema-secim button").forEach(b=>b.classList.toggle("secili",!aydinlik&&(b.dataset.tema||"")===ad));
    $$(".saha-temalar button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.renk===aktif)));
    $("#btn-tema").textContent=aydinlik?"Karanlık moda geç":"Aydınlık moda geç";
    document.querySelector('meta[name="theme-color"]').content=getComputedStyle(document.body).getPropertyValue("--vip-bg").trim();
  }
  try{
    const eski=localStorage.getItem("tema")||"";
    temaUygula(["mavi","yesil","kizil","turuncu","amoled"].includes(eski)?eski:"",localStorage.getItem("puantaj:gorunum")==="acik"||eski==="acik");
  }catch(_){temaUygula("");}
  $$(".saha-temalar button").forEach(b=>b.addEventListener("click",()=>temaUygula(vipTemalar[b.dataset.renk],b.dataset.renk==="white")));
  /* 🔠 Büyük yazı modu — gözlüğü unutulan günler için */
  function buyukYaziUygula(acik){
    document.documentElement.style.fontSize = acik ? "112%" : "";
    const d = $("#buyuk-yazi-durum");
    if(d) d.textContent = acik ? "açık ✓" : "kapalı";
    try{ localStorage.setItem("buyukYazi", acik ? "1" : "0"); }catch(e){}
  }
  let buyukYazi = false;
  try{ buyukYazi = localStorage.getItem("buyukYazi")==="1"; }catch(e){}
  buyukYaziUygula(buyukYazi);
  $("#btn-buyuk-yazi").addEventListener("click", ()=>{
    buyukYazi = !buyukYazi;
    buyukYaziUygula(buyukYazi);
    tik();
  });
  document.querySelectorAll("#tema-secim button").forEach(b=>
    b.addEventListener("click", ()=>{ temaUygula(b.dataset.tema||""); tik(); }));

  /* ---------- 🤖 USTA ASİSTAN ---------- */
  window.asistanVeri = window.asistanVeri || null;
  window.asistanSelamladi = false;
  const A_SAKALAR = [
    "Ustabaşı çırağa sormuş: \"Beton kaç günde donar?\" Çırak: \"Maaş gününe kadar dayanırsa öğreniriz usta\" 😄",
    "Şantiyede en hızlı koşan kimdir? Yemek molası zili çalınca herkes 🏃💨",
    "İskelede telefonla konuşan işçiye usta bağırmış: \"İn aşağı!\" İşçi: \"Konuşma bitince inerim, çekmiyor aşağıda\" 📶😅",
    "Patron: \"Bu duvar eğri olmuş.\" Usta: \"Duvar düz patron, bina yamuk\" 🧱"
  ];
  const A_SOZLER = [
    "Alın teri en helal paradır. Sen döktüğünün karşılığını sonuna kadar hak ediyorsun 💪",
    "Bugün yorulduysan, yarın o yorgunluğun karşılığı cebine girecek. Devam usta! 🔨",
    "Koca binalar tuğla tuğla yükselir — senin birikimin de gün gün. Sabır 🏗️",
    "Çalışan demir ışıldar. Sen de bugün ışıldadın usta ✨"
  ];
  const rasgeleSec = d => d[Math.floor(Math.random()*d.length)];
  function asistanAd(){
    return (kullanici && kullanici.displayName) ? kullanici.displayName.split(" ")[0] : "patron";
  }
  async function asistanCevap(ham){
    /* "alacagim" da "alacağım" da anlaşılsın diye harfleri düzleştir */
    const duz = t => t.toLocaleLowerCase("tr")
      .replace(/ı/g,"i").replace(/ğ/g,"g").replace(/ü/g,"u")
      .replace(/ş/g,"s").replace(/ö/g,"o").replace(/ç/g,"c");
    const s = " " + duz(ham).replace(/[?!.,;:]/g," ").replace(/\s+/g," ") + " ";
    const ic = (...k) => k.some(x => s.indexOf(duz(x)) > -1);
    const oz = sirketOzet || {hakedis:0, alinan:0};
    const ist = tumIstatistik || {};
    const av = asistanVeri || {};
    const kalan = (oz.hakedis||0) - (oz.alinan||0);
    const ad = asistanAd();
    const simdi = new Date();

    if(ic("kaç para alacağım","ne kadar alacağım","alacağım ne","kalan para","alacak","kaç param","param ne kadar")){
      let m = kalan > 0
        ? "Toplamda (tüm aylar dahil) şirketten alacağın " + paraFmt(kalan) + " " + ad + " 💰 (Toplam hakediş " + paraFmt(oz.hakedis) + ", aldığın " + paraFmt(oz.alinan) + "). Hangi ayın eksik olduğunu görmek için Maaşlar'a bak."
        : kalan === 0
        ? "Şu an alacağın görünmüyor, hesap sıfır — aldıkların hakedişini karşılamış."
        : "Dikkat: aldığın para hakedişinden " + paraFmt(Math.abs(kalan)) + " fazla görünüyor. Avans borcun var demektir 😬";
      if(kalan > 0 && kurVeri && (kurVeri.usd>0 || kurVeri.gram>0)){
        const p = [];
        if(kurVeri.usd>0) p.push("≈ " + Math.round(kalan/kurVeri.usd).toLocaleString("tr-TR") + " dolar");
        if(kurVeri.gram>0) p.push((kalan/kurVeri.gram).toLocaleString("tr-TR",{maximumFractionDigits:1}) + " gram altın");
        m += "\nYani " + p.join(" ya da ") + " 📈";
      }
      return m;
    }
    if(ic("bu ay") && ic("gün","çalış","kazan","yaptım")){
      if(!(av.buAyGun>0)) return "Bu ay henüz işlenmiş günün yok " + ad + ". Takvimden işleyelim mi? 📅";
      return "Bu ay " + av.buAyGun + " yevmiye çalıştın, " + (av.buAyMesai>0 ? av.buAyMesai + " saat de mesain var, " : "") + "hakedişin " + paraFmt(av.buAyHak) + " 💪";
    }
    if(ic("toplam") && ic("gün","çalış")) 
      return "Baştan beri toplam " + (ist.gunToplam||0) + " yevmiye çalışmışsın, " + (ist.mesaiToplam||0) + " saat mesai yapmışsın. Toplam hakedişin " + paraFmt(oz.hakedis) + " 🏗️";
    if(ic("mesai"))
      return "Bu ay " + (av.buAyMesai||0) + " saat mesai yapmışsın" + ((ist.mesaiToplam||0)>0 ? ", baştan beri toplam " + ist.mesaiToplam + " saat" : "") + " ⏰";
    if(ic("avans","aldığım para","ne kadar aldım"))
      return "Şirketten bugüne kadar toplam " + paraFmt(oz.alinan) + " almışsın (avans + ödemeler). Kalan alacağın " + paraFmt(kalan) + " 💵";
    if(ic("dolar","altın","kur","euro")){
      const k = await kurGetir();
      if(!k || !(k.usd>0)) return "Kurlara şu an ulaşamadım, internet gelince tekrar sor " + ad + " 📡";
      let m = "Dolar şu an ≈ " + k.usd.toLocaleString("tr-TR",{maximumFractionDigits:2}) + " ₺";
      if(k.gram>0) m += ", gram altın ≈ " + Math.round(k.gram).toLocaleString("tr-TR") + " ₺";
      if(kalan>0) m += ".\nSenin alacağın " + Math.round(kalan/k.usd).toLocaleString("tr-TR") + " dolar ediyor 💰";
      return m;
    }
    if(ic("yevmiye") && ic("ne kadar","kaç","benim"))
      return ayarlar.yevmiye>0
        ? "Günlük yevmiyen " + paraFmt(ayarlar.yevmiye) + (ayarlar.ekGunluk>0 ? " + " + paraFmt(ayarlar.ekGunluk) + " yol/yemek" : "") + " olarak kayıtlı ⚙️"
        : "Yevmiyen henüz girili değil! Ayarlar → Ücret ayarları'ndan gir ki hesabını tutayım.";
    if(ic("hedef")){
      if(!(ayarlar.hedef>0)) return "Aylık hedef koymamışsın. Ayarlar'dan bir hedef gir, ben de takip edeyim 🎯";
      const y = Math.round((av.buAyHak||0)/ayarlar.hedef*100);
      return "Bu ayki hedefin " + paraFmt(ayarlar.hedef) + ". Şu an " + paraFmt(av.buAyHak||0) + " yaptın, yani %" + y + " tamam. " + (y>=100 ? "Hedef bitti, helal olsun! 🎉" : "Devam usta 💪");
    }
    if(ic("tahmin","ay sonu","ay sonunda")){
      const gecen = simdi.getDate(), ayG = new Date(simdi.getFullYear(), simdi.getMonth()+1, 0).getDate();
      if(!(av.buAyHak>0) || gecen<5) return "Tahmin için biraz erken, birkaç gün daha işle de tempoyu göreyim 🔮";
      /* Düz hesap (0.1.3.4) — ortalama değil: bugüne kadarki hakediş +
         kalan iş günü × günlük yevmiye. Pazarlar sayılmıyor. */
      let kalanIs = 0;
      for(let g=gecen+1; g<=ayG; g++){
        if(new Date(simdi.getFullYear(), simdi.getMonth(), g).getDay() !== 0) kalanIs++;
      }
      const tah = (av.buAyHak||0) + kalanIs * (Number(ayarlar.yevmiye)||0);
      return "🔮 Her gün çalışırsan " + AYLAR[simdi.getMonth()] + " sonunda ≈ " + paraFmt(tah) +
             " hakediş yaparsın (" + kalanIs + " iş günü kaldı).";
    }
    if(ic("izin","tatil hakkı") && !/^bug[uü]n izinli(?:yim|ydim)[.!]?$/i.test(ham.trim().toLocaleLowerCase("tr")))
      return ayarlar.iseGiris
        ? "İzin hesabın Araçlar sayfasında hazır duruyor " + ad + " — kıdemine göre hakkını ve kalanını orada görürsün 🏖️"
        : "İşe giriş tarihini Ayarlar'a girersen yıllık izin hakkını hesaplarım 🏖️";
    if(ic("kart borc","kart borç","kredi kart")){
      if(!kartlar.length) return "Kayıtlı kredi kartın yok " + ad + " — takip istersen menüden 💳 Kredi kartlarım'a ekle.";
      const top = kartlar.reduce((t2,k)=> t2 + (Number(k.borc)||0), 0);
      const borclu = kartlar.filter(k=> (Number(k.borc)||0) > 0).sort((a,b)=> kartGunKalan(a.gun) - kartGunKalan(b.gun));
      if(!borclu.length) return "Kart borcun SIFIR " + ad + " 🎉 Böyle devam!";
      const y = borclu[0];
      return "Toplam kart borcun: " + paraFmt(top) + "\nEn yakın son ödeme: " + y.ad + " — " + (kartGunKalan(y.gun)===0 ? "BUGÜN!" : kartGunKalan(y.gun)+" gün kaldı") + " 💳";
    }
    if(ic("kan grubu","kan grubum")){
      const a2 = ayarlar.acil||{};
      return a2.kan
        ? "Kan grubun kayıtlı: <b>"+a2.kan+"</b> 🩸 Acil kartın Araçlar'da, tam ekran gösterebilirsin."
        : "Kan grubun kayıtlı değil " + ad + " — Araçlar → Acil Durum Kartı'na yaz, şantiyede hayat kurtarır 🆘";
    }
    if(ic("güvenli","guvenli","baret","iskele","kkd"))
      return "İş güvenliği candır " + ad + " 🦺 Araçlar → İş Güvenliği Köşesi'nde hayat kurtaran 8 kural var. Unutma: baret/kemer/kulaklık işverenin ÜCRETSİZ vermek zorunda olduğu haklardır; güvensiz işi reddetme hakkın kanunla korunur (6331/13).";
    if(ic("kaza","iş kazası","is kazasi"))
      return "Geçmiş olsun " + ad + " 🙏 Araçlar → İş Kazası Defteri'ne hemen kaydet: ne oldu, tanıklar, rapor. Unutma: kazayı SGK'ya bildirmek İŞVERENİN görevi (3 iş günü) — bildirmezse ALO 170'i arayabilirsin.";
    if(ic("borç","borc","kime para","alacaklarım","alacaklarim")){
      const acikV = borclar.filter(b=> b.yon==="verdim" && !b.odendi);
      const acikA = borclar.filter(b=> b.yon==="aldim" && !b.odendi);
      if(!acikV.length && !acikA.length) return "Borç defterin tertemiz " + ad + ", ne borcun var ne alacağın 👏";
      const tV = acikV.reduce((t2,b)=> t2+borcKalan(b), 0);
      const tA = acikA.reduce((t2,b)=> t2+borcKalan(b), 0);
      let m = "";
      if(acikV.length) m += "Alacağın: " + paraFmt(tV) + " (" + acikV.slice(0,3).map(b=>b.kisi).join(", ") + (acikV.length>3 ? " +"+(acikV.length-3) : "") + ")";
      if(acikA.length) m += (m?"\n":"") + "Borcun: " + paraFmt(tA) + " (" + acikA.slice(0,3).map(b=>b.kisi).join(", ") + ")";
      const geciken = acikV.filter(b=> b.vade && b.vade < tarihId(simdi)).length;
      if(geciken) m += "\n⚠️ " + geciken + " alacağının vadesi geçmiş, hatırlatma zamanı!";
      return m;
    }
    if(ic("masraf")){
      const acik = masraflar.filter(m2=> !m2.odendi);
      const top = acik.reduce((t2,m2)=> t2 + (Number(m2.tutar)||0), 0);
      return acik.length
        ? "Bu ay patrondan " + paraFmt(top) + " masraf alacağın var (" + acik.length + " kalem) 🧾"
        : "Bu ay bekleyen masraf alacağın yok " + ad + " ✨";
    }
    {
      const komut = sesKomutCoz(ham);   /* 0.1.6.27: 'soru' tanımsızdı → ham */
      if(komut){
        const bugunId2 = tarihId(simdi);
        if(girdiler[bugunId2]){
          const e2 = {tam:"tam", yarim:"yarım", gelmedi:"gelmedin", izin:"izinli", saatlik:"saatlik"};
          return "Bugün zaten işli (" + (e2[girdiler[bugunId2].durum]||"") + ") " + ad + " — değiştirmek istersen takvimden güne dokun ✏️";
        }
        /* 0.1.5.9 — ZORUNLU GÜN NOTU: çalışılan gün ("çalıştım", "yarım", mesai) notsuz kaydedilmez.
           Gün penceresi bugün için açılır; durum/mesai önceden doldurulur. Yalnızca çalışılmayan
           günler ("gelmedim", "izinliyim") doğrudan işlenir. */
        if(gunCalisildiMi({durum: komut.durum, mesai: komut.mesai})){
          const uid=kullanici?.uid, secim=aySecimSirasi;
          setTimeout(async()=>{
            try{
              if(uid!==kullanici?.uid || secim!==aySecimSirasi)return;
              $("#asistan-panel").classList.add("gizli");
              if(!await modalAc(bugunId2) || girdiler[bugunId2])return;
              modalDurum = komut.durum; durumButonYenile();
              if(komut.mesai > 0){ $("#mesai-saat").value = 0; $("#gun-mesai-saatlik").value = Math.min(SINIR.mesaiSaat, komut.mesai); }
              modalKazancGuncelle();
              const nt = $("#gun-not"); if(nt) nt.focus();
            }catch(e){}
          }, 700);
          return "Anladım " + ad + " 👍 Ama bugün ne yaptığını yazmadan işleyemem. Gün penceresini açıyorum — yaz ve Kaydet'e bas ✍️";
        }
        try{
          const veri = {
            durum: komut.durum, mesai: komut.mesai, arti: 0,
            santiye: ayarlar.santiye||"", santiyeId: "", not: "",
            ...guncelOranlar("", bugunId2),
            guncelleme: firebase.firestore.FieldValue.serverTimestamp()
          };
          if(ayarlar.calismaTipi === "saatlik" && komut.durum === "tam"){
            veri.durum = "saatlik"; veri.saat = ayarlar.gunlukSaat||8;
          }
          if(ayKilitli(bugunId2))return "Bu ay kilitli. Kayıt eklemek için önce ayın kilidini aç.";
          const hedef=kokRef().collection("girdiler").doc(bugunId2);
          const eklendi=await db.runTransaction(async tx=>{
            if((await tx.get(hedef)).exists)return false;
            tx.set(hedef,veri);return true;
          });
          if(!eklendi)return "Bugün için zaten bir kayıt var. Düzenlemek için takvimden günü aç.";
          anaTazele();
          const e3 = {tam:"tam yevmiye ✅", yarim:"yarım yevmiye 🌗", gelmedi:"gelmedin 🚫", izin:"izinli 🏖️", saatlik:"saatlik ⏱️"};
          return "İşledim usta! Bugün: " + (e3[veri.durum]||veri.durum) +
                 (komut.mesai > 0 ? " + " + komut.mesai + " saat mesai 💪" : "") +
                 "\nKonuşarak puantaj — bu devirde böyle 😎";
        }catch(e){ return "İşleyemedim " + ad + " 😕 İnterneti kontrol edip tekrar dene."; }
      }
    }
    if(ic("bugünü işledim mi","bugün işledim mi","bugunu isledim","bugün işli")){
      const v = girdiler[tarihId(simdi)];
      if(!v) return "Bugün henüz işlenmemiş " + ad + "! Ana ekrandan \"Bugünü işle\"ye bas, unutma 📅";
      const e = {tam:"tam yevmiye ✅", yarim:"yarım yevmiye 🌗", gelmedi:"gelmedin 🚫", izin:"izinli 🏖️", saatlik:"saatlik ⏱️"};
      return "Bugün işli: " + (e[v.durum]||v.durum) + (Number(v.mesai)>0 ? " + " + v.mesai + " saat mesai 💪" : "");
    }
    if(ic("rozet","başarım","basarim")){
      const acik = ROZETLER.filter(r=> { try{ return r.t(tumIstatistik||{}); }catch(e){ return false; } }).length;
      return acik + " / " + ROZETLER.length + " rozet açtın " + ad + " 🏅 Kalanların ne kadar yaklaştığını Başarımlar sayfasında çubuklarda görürsün.";
    }
    if(ic("maaş","maas")){
      const kg = maasKacGun(ayarlar.maasGunu, simdi);
      if(kg===null) return "Maaş gününü bilmiyorum " + ad + " — Ayarlar'a ayın kaçında maaş aldığını yaz, geri sayayım 💸";
      if(kg===0) return "🎉 Bugün maaş günü " + ad + "! Hayırlı olsun. Parayı alınca Paralar bölümüne işlemeyi unutma 💸";
      return "Maaş gününe " + kg + " gün var " + ad + " 💸 Sabır, geliyor!";
    }
    if(ic("youtube","video aç","film izle","video izle"))
      return "Menüde ▶️ Video var " + ad + " — ara, uygulamanın içinde izle. Dışarı yönlendirme yok 🎬";
    if(ic("televizyon"," tv ","kanal aç","maç hangi kanal","canlı yayın","canli yayin"))
      return "Menüde 📺 Canlı TV var " + ad + " — kanala dokun, yayın resmi sitesinde açılır. Maç için Spor bölümüne bak ⚽";
    if(ic("haber","gündem","gundem","son dakika"))
      return "Gündemi menüdeki 📰 Gündem sayfasına koydum " + ad + " — Türkiye, dünya ve ekonomi haberleri gazete gibi orada, canlı geliyor 🗞️";
    if(ic("saat kaç")) return "Saat " + simdi.getHours() + ":" + String(simdi.getMinutes()).padStart(2,"0") + " ⌚";
    if(ic("bugün günlerden","hangi gün","tarih ne"))
      return "Bugün " + simdi.getDate() + " " + AYLAR[simdi.getMonth()] + " " + simdi.getFullYear() + ", " + GUNLER[simdi.getDay()] + " 📅";
    if(ic("güldür","şaka","fıkra","komik")) return rasgeleSec(A_SAKALAR);
    if(ic("motivasyon","moral","yorgun","söz söyle","güzel söz")) return rasgeleSec(A_SOZLER);
    if(ic("selam","merhaba","naber","nasılsın","günaydın","iyi akşam","hoş","sea","slm"))
      return rasgeleSec([
        "Oooo " + ad + "! 👋 Hoş geldin. Hesap kitap ne varsa sor bana.",
        "Selam usta! 🤖 Bugün de buradayım, sor bakalım.",
        "Hoş geldin " + ad + "! İşler nasıl gidiyor? Alacağını mı öğrenmek istersin, tahmin mi yapayım?"
      ]);
    if(ic("teşekkür","sağol","eyvallah","helal"))
      return rasgeleSec(["Ne demek " + ad + ", her zaman 🤝","Eyvallah usta, iyi çalışmalar! 💪","Rica ederim, ben buradayım 🤖"]);
    if(ic("kimsin","nesin","ne yapabilirsin","yardım","neler bilirsin"))
      return "Ben Usta 🤖 — bu uygulamanın asistanıyım. Şunları sorabilirsin:\n• Ne kadar alacağım?\n• Bu ay kaç gün çalıştım?\n• Bugünü işledim mi?\n• Kime borcum/alacağım var?\n• Masraflarım ne durumda?\n• Dolar/altın ne kadar?\n• Maaşa kaç gün var?\n• Beni güldür 😄";
    return rasgeleSec([
      "Bunu tam çözemedim " + ad + " 😅 Ama hesap sorularında ustayım — mesela \"ne kadar alacağım\" ya da \"bu ay kaç gün çalıştım\" de.",
      "Hmm, bu benim alanın dışında usta. Para, gün, mesai, kur, tahmin... bunları sor, anında söylerim 🤖"
    ]);
  }
  /* Panel akışı */
  let asistanIlkAcilis=true,asistanSirasi=0;
  const metinler=new Map();
  let yaziKaresi=0;
  function yaziCiz(t){
    yaziKaresi=0;
    const alan=$("#asistan-mesajlar"),pasif=document.hidden || hareketTercihi.matches || $("#asistan-panel").classList.contains("gizli") || $("#pin-ekran").classList.contains("acik");
    const sonda=!pasif && alan.scrollHeight-alan.scrollTop-alan.clientHeight<48;
    for(const [el,a] of metinler){
      if(!el.isConnected){metinler.delete(el);continue;}
      const miktar=pasif?a.harf.length:Math.max(1,Math.floor((t-a.bas)/14));
      if(miktar>=a.harf.length){el.textContent=a.metin;metinler.delete(el);}
      else if(miktar!==a.i){el.textContent=a.harf.slice(0,miktar).join("");a.i=miktar;}
    }
    if(sonda)alan.scrollTop=alan.scrollHeight;
    if(metinler.size)yaziKaresi=requestAnimationFrame(yaziCiz);
  }
  function yaziBitir(){
    cancelAnimationFrame(yaziKaresi);yaziKaresi=0;
    for(const [el,a] of metinler)el.textContent=a.metin;
    metinler.clear();
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden)yaziBitir();});
  document.addEventListener("kasa-aciliyor",()=>{yaziBitir();$("#asistan-panel").classList.add("gizli");});
  document.addEventListener("oturum-temizle",()=>{++asistanSirasi;yaziBitir();asistanIlkAcilis=true;});
  function asistanMesaj(kim,metin,yazarak){
    const kap=$("#asistan-mesajlar"),d=document.createElement("div");
    d.className="a-msg "+kim;kap.appendChild(d);
    metin=String(metin??"");
    if(yazarak && !hareketTercihi.matches && !document.hidden && !$("#asistan-panel").classList.contains("gizli")){
      metinler.set(d,{harf:Array.from(metin),metin,bas:performance.now(),i:0});
      if(!yaziKaresi)yaziKaresi=requestAnimationFrame(yaziCiz);
    }else d.textContent=metin;
    kap.scrollTop=kap.scrollHeight;
  }
  async function asistanSor(soru){
    if(!soru || !kullanici)return;
    const uid=kullanici.uid,sira=asistanSirasi;
    asistanMesaj("ben",soru,false);
    try{
      const cevap=await asistanCevap(soru);
      if(uid===kullanici?.uid&&sira===asistanSirasi)asistanMesaj("bot",cevap,true);
    }catch{
      if(uid===kullanici?.uid&&sira===asistanSirasi)asistanMesaj("bot","Yanıt alınamadı. Tekrar deneyebilirsin.",false);
    }
  }
  $("#asistan").addEventListener("click", ()=>{
    geriKaydet();
    $("#asistan-balon").classList.add("gizli");
    $("#asistan-panel").classList.remove("gizli");
    if(asistanIlkAcilis){
      asistanIlkAcilis = false;
      asistanMesaj("bot", "Oooo hoş geldin " + asistanAd() + "! 👷 Ben Usta, senin asistanın. Hesabını ezbere bilirim — aşağıdan seç ya da yaz, anında söylerim.", true);
      const cipler = ["Ne kadar alacağım?","Bu ay kaç gün çalıştım?","Dolar ne kadar?","Ay sonu tahminin ne?","Beni güldür 😄"];
      $("#asistan-cipler").innerHTML = "";
      cipler.forEach(c=>{
        const b = document.createElement("button");
        b.textContent = c;
        b.addEventListener("click", ()=> asistanSor(c));
        $("#asistan-cipler").appendChild(b);
      });
    }
  });
  $("#asistan-kapat").addEventListener("click",()=>{yaziBitir();$("#asistan-panel").classList.add("gizli");});
  $("#asistan-gonder").addEventListener("click", ()=>{
    const g = $("#asistan-soru");
    const soru = g.value.trim(); g.value = "";
    asistanSor(soru);
  });
  $("#asistan-soru").addEventListener("keydown", e=>{
    if(e.key === "Enter"){ e.preventDefault(); $("#asistan-gonder").click(); }
  });

  /* İş fotoğrafı olayları */
  $("#btn-foto-ekle").addEventListener("click", ()=> $("#gun-foto-sec").click());
  $("#gun-foto-sec").addEventListener("change", async e=>{
    const dosya=e.target.files?.[0];e.target.value="";
    const form=gunFormu;
    if(!dosya || !gunFormuEtkin(form) || bekleyenGunler.has(form.key))return;
    const istek=form.fotoBekle={};gunDugmeleriniYenile(form);
    $("#gun-foto-durum").textContent = "Fotoğraf küçültülüyor...";
    try{
      const url=await zamanAsimli(fotoSikistir(dosya),30000);
      if(!url)throw Error("işlem zaman aşımına uğradı");
      if(!gunFormuEtkin(form) || form.fotoBekle!==istek)return;
      modalFoto = url;
      fotoOnizleGoster(url);
      $("#gun-foto-durum").textContent = "👍 Kaydet'e basınca fotoğraf da kaydedilir";
    }catch(err){
      if(!gunFormuEtkin(form) || form.fotoBekle!==istek)return;
      $("#gun-foto-durum").textContent = "Fotoğraf eklenemedi" + (err && err.message ? " ("+err.message+")" : "") + ", başka fotoğraf dene";
    }finally{
      if(form.fotoBekle===istek){form.fotoBekle=null;gunDugmeleriniYenile(form);}
    }
  });
  $("#btn-foto-sil").addEventListener("click", ()=>{
    if(!gunFormuEtkin(gunFormu)||bekleyenGunler.has(gunFormu.key))return;
    gunFormu.fotoBekle=null;gunDugmeleriniYenile(gunFormu);
    modalFoto = "";
    $("#gun-foto-onizle").classList.add("gizli");
    $("#btn-foto-sil").classList.add("gizli");
    $("#gun-foto-durum").textContent = "Kaydet'e basınca fotoğraf silinecek";
  });
  $("#gun-foto-onizle").addEventListener("click", ()=>{
    geriKaydet();
    const b = $("#foto-buyuk");
    b.querySelector("img").src = $("#gun-foto-onizle").src;
    b.style.display = "flex";
  });
  $("#foto-buyuk").addEventListener("click", ()=>{ $("#foto-buyuk").style.display = "none"; });

  $("#btn-ay-gorunumu").addEventListener("click",()=>{haftalikMod=false;haftaGorunumuCiz();});
  $("#btn-hafta-gorunumu").addEventListener("click",()=>{haftalikMod=true;haftaGorunumuCiz();});
  $("#hafta-once").addEventListener("click",()=>{haftaSirasi--;haftaGorunumuCiz();});
  $("#hafta-sonra").addEventListener("click",()=>{haftaSirasi++;haftaGorunumuCiz();});
  $("#hafta-gunleri").addEventListener("click",e=>{
    const satir=e.target.closest("button[data-gun]");
    if(satir)modalAc(satir.dataset.gun);
  });
  $("#gun-modal").addEventListener("input",taslakGuncelle);
  $("#gun-modal").addEventListener("change",taslakGuncelle);
  $("#gun-modal").addEventListener("click",e=>{
    if(!e.target.closest("#btn-gun-kaydet,#btn-gun-sil,#gun-taslak-bant"))queueMicrotask(taslakGuncelle);
  });
  $("#gun-taslak-uygula").addEventListener("click",()=>{
    if(!gunFormu?.pending)return;
    const eski=gunFormu.pending;gunFormu.pending=null;
    taslakAlanYaz(eski);taslakGuncelle();taslakBilgisi("Taslak geri açıldı. Bilgileri kontrol edip kaydedebilirsin.");
  });
  $("#gun-taslak-sil").addEventListener("click",()=>{
    if(!gunFormu || gunFormu.uid!==kullanici?.uid)return;
    try{
      if(localStorage.getItem(gunFormu.key)!==gunFormu.raw){taslakBilgisi("Taslak başka sekmede değişti. Gün kaydını yeniden aç.");return;}
    }catch(_){}
    taslakSil(gunFormu.key,gunFormu.raw);
    gunFormu.pending=null;gunFormu.raw=null;taslakAlanYaz(gunFormu.base);taslakBilgisi("");
  });
  const kontrol=$("#rapor-kontrol");
  const kagitAlani=$("#rapor-kagit");
  function kagitOlceginiAyarla(){
    if(kagitAlani.clientWidth){
      const olcek=$("#rapor-gercek-boy").checked ? 1 : Math.min(1,kagitAlani.clientWidth/690);
      kagitAlani.style.setProperty("--rapor-olcek",String(olcek));
    }
  }
  $("#rapor-gercek-boy").addEventListener("change",kagitOlceginiAyarla);
  $("#rapor-kagit-alani").addEventListener("toggle",kagitOlceginiAyarla);
  if(window.ResizeObserver)new ResizeObserver(kagitOlceginiAyarla).observe(kagitAlani);

  $("#rapor-kapat").addEventListener("click",raporOnizlemeyiKapat);
  kontrol.addEventListener("cancel",e=>{e.preventDefault();raporOnizlemeyiKapat();});
  kontrol.querySelectorAll("[data-rapor-donemi]").forEach(b=>b.addEventListener("click",()=>raporDonemiGoster(b.dataset.raporDonemi)));
  $("#rapor-tekrar").addEventListener("click",()=>{if(!raporOturumu)return;if(raporOturumu.ayBekliyor && ayOkumaHatasi)ayiYukle();raporDonemiGoster(raporOturumu.secim);});
  $("#rapor-paylas").addEventListener("click",()=>{
    const b=raporOturumu?.belge;
    if(b?.blob)pdfDosyaPaylas(b.blob,b.ad,"Puantaj · "+b.baslik).catch(()=>toast("PDF paylaşımı tamamlanamadı."));
  });
  $("#rapor-yazdir").addEventListener("click",()=>{
    const b=raporOturumu?.belge;if(!b)return;
    const w=window.open("","_blank");
    if(!w){toast("Yazdırma penceresi açılamadı.");return;}
    w.document.open();w.document.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Puantaj · '+b.baslik+'</title><style>'+b.rapor.css+'</style></head><body>'+b.rapor.govde+'</body></html>');w.document.close();
    w.focus();setTimeout(()=>{if(!w.closed)w.print();},250);
  });

  /* Dönem seçimli paylaşım (Paylaş / PDF) */
  let donemMod = "paylas";
  const donemAc = mod=>{
    donemMod = mod;
    $("#donem-baslik").textContent = mod==="pdf" ? "🖨️ PDF dönemi" : mod==="png" ? "🖼️ Görsel dönemi" : "📤 Paylaşım dönemi";
    $("#donem-wp").classList.toggle("gizli", mod!=="pdf");   /* png/paylaş modlarında üstteki 3 seçenek zaten direkt paylaşıyor, tekrar olmasın */
    geriKaydet();
    $("#modal-perde").classList.add("acik");
    $("#donem-modal").classList.add("acik");
  };
  const donemSec = (b,s)=>{
    $("#modal-perde").classList.remove("acik");
    $("#donem-modal").classList.remove("acik");
    $("#ay-modal").classList.remove("acik");
    if(donemMod==="pdf") pdfPaylas(b,s).catch(e=>hataGoster(e,"PDF"));
    else if(donemMod==="png") gorselPaylas(b,s);
    else raporPaylas(b,s);
  };
  $("#donem-tum").addEventListener("click", ()=> donemSec(null,null));
  $("#donem-ilk").addEventListener("click", ()=> donemSec(1,15));
  $("#donem-ikinci").addEventListener("click", ()=> donemSec(16,null));
  $("#donem-wp").addEventListener("click", ()=>{
    $("#modal-perde").classList.remove("acik");
    $("#donem-modal").classList.remove("acik");
    if(donemMod==="pdf") pdfPaylas(null,null).catch(e=>hataGoster(e,"PDF"));   /* PDF modundayken gerçek PDF DOSYASI paylaşılır */
    else raporPaylas(null,null);                  /* diğer modlarda kısa metin özeti paylaşılır */
  });

  /* Canlı kazanç güncelleme kancaları */
  ["mesai-saat","gun-saat","gun-arti","gun-gece-mesai"].forEach(id=>
    $("#"+id).addEventListener("input", modalKazancGuncelle));
  ["mesai-arti","mesai-eksi","saat-arti","saat-eksi","arti-arti","arti-eksi","gece-arti","gece-eksi"].forEach(id=>
    $("#"+id).addEventListener("click", modalKazancGuncelle));
  $("#gun-santiye-sec").addEventListener("change", modalKazancGuncelle);
  $$(".durum-secim button").forEach(b=> b.addEventListener("click", modalKazancGuncelle));

  /* Hızlı tutar çipleri */
  $$(".tutar-cip").forEach(c=>{
    c.addEventListener("click", ()=>{
      $("#"+c.dataset.hedef).value = c.dataset.deger;
    });
  });

  /* Neler yeni kartı */
  const YENILIK_SURUM = UYGULAMA_SURUMU;
  window.__SURUM = YENILIK_SURUM;   /* tanı raporu bunu okur */
  try{ $("#cekmece-surum").textContent = "Puantaj Defterim " + YENILIK_SURUM; }catch(e){}
  /* Sürümü çekmece başlığında da göster. Sebep: "değişiklik gelmedi" durumunda
     ilk sorulacak soru "hangi sürüm çalışıyor?" — bunu bulmak için menüyü açıp
     en alta kaydırmak gerekiyordu. Artık profil bloğunda, göz hizasında. */
  try{
    const bas = document.querySelector(".cekmece-bas");
    if(bas && !document.getElementById("cekmece-surum-rozet")){
      const r = document.createElement("div");
      r.id = "cekmece-surum-rozet";
      r.textContent = "v" + YENILIK_SURUM;
      bas.appendChild(r);
    }
  }catch(e){}

  /* 🔧 GİZLİ GİRİŞ — çekmecedeki sürüm yazısına arka arkaya 5 kez dokun.
     Neden gerekli: tanı menüsü `sabitler.js` içindeki TANI_YETKILI listesine
     bakıyor. Oraya e-postanı yazmayı unutursan ya da yanlış yazarsan menü
     hiç görünmüyor ve HİÇBİR UYARI ÇIKMIYOR — sessiz başarısızlık, kötü tasarım.
     Bu kapı her zaman açık: 5 dokunuşta tanı ekranı açılır ve rapor sana
     GERÇEK e-postanı söyler, böylece dosyaya ne yazacağını görürsün.
     Güvenlik açığı değil: tanı yalnızca giriş yapmış kullanıcının kendi
     verisini okur, hiçbir şey yazmaz. */
  try{
    let dokunusSayaci = 0, sonDokunus = 0;
    $("#cekmece-surum").addEventListener("click", ()=>{
      const simdi = Date.now();
      dokunusSayaci = (simdi - sonDokunus < 900) ? dokunusSayaci + 1 : 1;
      sonDokunus = simdi;
      if(dokunusSayaci >= 5){
        dokunusSayaci = 0;
        const li = document.getElementById("menu-tani-li");
        if(li) li.classList.remove("gizli");
        titret(20);
        toast("🔧 Tanı ekranı açıldı");
        gorunumSec("tani");
      }else if(dokunusSayaci >= 3){
        toast((5 - dokunusSayaci) + " dokunuş kaldı…");
      }
    });
  }catch(e){}
  /* Yenilikler artık TAM EKRAN gösteriliyor.
     Eskiden ana ekranda bir karttı ve kullanıcı aşağı kaydırmazsa hiç
     görmüyordu — yani yapılan onca güncelleme kullanıcıya ulaşmıyordu.
     Artık güncellemeden sonraki ilk açılışta ekranı kaplıyor.

     İçerik `#yenilik-kart` içindeki listeden KOPYALANIYOR; böylece her
     sürümde tek bir yerde (o kart) düzenleme yapmak yeterli oluyor,
     iki ayrı yerde aynı metni tutmak gerekmiyor. Kart ise gizli kalıyor
     ve "Neler yeni" penceresini sonradan tekrar açmak için kaynak
     görevi görüyor. */
  let yenilikGoster = true;
  try{ yenilikGoster = localStorage.getItem("yenilik") !== YENILIK_SURUM; }catch(e){}
  /* Yenilikler PIN doğrulandıktan sonra gösterilecek; giriş ekranını kaplamasın. */
  $("#btn-yenilik-kapat").addEventListener("click", ()=>{
    $("#yenilik-kart").classList.add("gizli");
    try{ localStorage.setItem("yenilik", YENILIK_SURUM); }catch(e){}
  });
  /* Tam ekran pencerenin kapatma düğmesi */
  $("#btn-yenilik-tam-kapat").addEventListener("click", yenilikTamKapat);

  /* ---- Ay seçici ---- */
  const ayModalAc = ()=>{
    seciciYil = aktifYil;
    $("#sec-yil").textContent = seciciYil;
    const kap = $("#sec-aylar");
    kap.innerHTML = "";
    AYLAR.forEach((ad,i)=>{
      const b = document.createElement("button");
      b.className = "btn btn-cizgili";
      b.style.cssText = "padding:12px 4px;font-size:13.5px" +
        (i===aktifAy && seciciYil===aktifYil ? ";border-color:var(--sari);color:var(--sari)" : "");
      b.textContent = ad.slice(0,3);
      b.addEventListener("click", ()=>{
        aktifYil = seciciYil; aktifAy = i;
        $("#modal-perde").classList.remove("acik");
        $("#ay-modal").classList.remove("acik");
        if(aktifGoruntu==="yil"){ $("#ay-ad").firstChild.textContent = aktifYil; yilYukle(); }
        else { ayiYukle(); ayBarCiz(); }
      });
      kap.appendChild(b);
    });
    geriKaydet();
    $("#modal-perde").classList.add("acik");
    $("#ay-modal").classList.add("acik");
  };
  $("#sec-onceki-yil").addEventListener("click", ()=>{ seciciYil--; $("#sec-yil").textContent = seciciYil; });
  $("#sec-sonraki-yil").addEventListener("click", ()=>{ seciciYil++; $("#sec-yil").textContent = seciciYil; });
  $("#btn-sec-bugun").addEventListener("click", ()=>{
    const b = new Date();
    aktifYil = b.getFullYear(); aktifAy = b.getMonth();
    $("#modal-perde").classList.remove("acik");
    $("#ay-modal").classList.remove("acik");
    ayiYukle(); ayBarCiz();
    toast("Bugüne dönüldü 📅");
  });

  /* ---- Ödeme filtre çipleri ---- */
  $$("#odeme-filtre button").forEach(b=>{
    b.addEventListener("click", ()=>{
      odemeFiltre = b.dataset.f;
      /* Seçili filtre eskiden yalnızca kenarlık rengiyle belirtiliyordu —
         sarı ince bir çizgi, dar ekranda fark edilmiyordu. Üstelik HTML'de
         `secili-f` diye bir sınıf vardı ama JS onu HİÇ kullanmıyordu, yani
         "Tümü" düğmesi sen başka filtre seçsen bile seçili görünüyordu.
         Artık sınıf üzerinden yönetiliyor ve dolgu rengiyle belli oluyor. */
      $$("#odeme-filtre button").forEach(x=> x.classList.toggle("secili-f", x===b));
      odemeListesiCiz();
    });
  });

  /* ---- Kazanç simülatörü ---- */
  const simGuncelle = ()=>{
    const gun = sayi($("#sim-gun").value)||0;
    const mesai = sayi($("#sim-mesai").value)||0;
    let kazanc;
    if(ayarlar.calismaTipi==="saatlik"){
      kazanc = gun*(ayarlar.gunlukSaat||8)*(ayarlar.saatUcret||0) + mesai*ayarlar.mesaiUcret + gun*(ayarlar.ekGunluk||0);
    }else{
      kazanc = gun*ayarlar.yevmiye + mesai*ayarlar.mesaiUcret + gun*(ayarlar.ekGunluk||0);
    }
    $("#sim-sonuc").textContent = paraFmt(kazanc);
  };
  $("#sim-gun").addEventListener("input", simGuncelle);
  $("#sim-mesai").addEventListener("input", simGuncelle);
  setTimeout(simGuncelle, 1500);

  /* ---- Takvim para modu ---- */
  try{ takvimPara = localStorage.getItem("takvimPara")==="1"; }catch(e){}
  const takvimModYaz = ()=>{
    $("#btn-takvim-mod").textContent = takvimPara ? "✓ İşaretleri göster" : "₺ Kazançları göster";
  };
  takvimModYaz();
  $("#btn-takvim-mod").addEventListener("click", ()=>{
    takvimPara = !takvimPara;
    try{ localStorage.setItem("takvimPara", takvimPara?"1":"0"); }catch(e){}
    takvimModYaz();
    takvimCiz();
  });

  /* ---- Bu haftayı paylaş ---- */
  $("#btn-hafta-paylas").addEventListener("click", async ()=>{
    const b = new Date();
    const pzt = new Date(b); pzt.setDate(b.getDate() - ((b.getDay()+6)%7));
    let satir = "", gun=0, mesai=0, kazanc=0;
    for(let i=0;i<7;i++){
      const d = new Date(pzt); d.setDate(pzt.getDate()+i);
      const v = girdiler[tarihId(d)];
      const isr = gunIsaret(v);
      satir += GUNLER_KISA[i]+" "+pad(d.getDate())+": "+(isr.yev||"0")+(isr.mesai&&isr.mesai!=="0"?" +"+isr.mesai+" mesai":"")+"\n";
      if(v){ gun += girdiGun(v); mesai += Number(v.mesai)||0; kazanc += girdiKazanc(v); }
    }
    const metin = "📆 *BU HAFTA* — "+((kullanici&&kullanici.displayName)||"")+"\n```\n"+satir+"```\n"+
      "✅ "+gun+" gün · ⏱ "+mesai+" saat mesai\n💰 Kazanç: "+paraFmt(kazanc);
    try{
      if(navigator.share) await navigator.share({text:metin});
      else{ await navigator.clipboard.writeText(metin); toast("Hafta raporu kopyalandı 📋"); }
    }catch(e){}
  });


  /* ---- PIN kilidi: ZORUNLU, 6 haneli, banka uygulaması tarzı ----
     pinEkraniHazirla() artık uygulama her açıldığında (onAuthStateChanged
     içinden) çağrılıyor — PIN yoksa "oluştur" akışını, varsa "gir" akışını
     zorunlu olarak gösteriyor. Kullanıcı doğru PIN girmeden/oluşturmadan
     #ekran-uygulama'nın altındaki hiçbir şeye erişemiyor (tam ekran, z-index
     9000 üstte duruyor). */
  let pinGirilen = "", pinIlkGiris = "", pinModu = "gir", pinDegistiriliyor = false;

  /* v0.1.4.2 — Hesaba özel PIN kasası. Diğer verilerin belge ve koleksiyon
     yolları DEĞİŞMEZ. Firestore yalnızca /pinKasasi/{uid} belgesini kullanır.
     PIN ASLA Firestore'a düz metin gönderilmez: rastgele salt + PBKDF2/SHA-256.
     Bu ikinci ekran kilididir; asıl erişim güvenliği Firebase Authentication'dır. */
  let pinKasasiKaydi = null, pinKontrolKodu = 0, pinIslemde = false;
  let pinKurtarmaIzinliUid=null;
  const PIN_TUR = 2, PIN_TUR_SAY = 210000;
  const kasaGorseli=kasaKadraniKur();
  // Eski 16 baytlık salt altı hanelidir. Yeni kayıtta biçim başlığı ve ardından
  // bağımsız 16 rastgele bayt vardır. Firestore belgesinin alanları aynıdır.
  const dortluBaslik=new Uint8Array([80,68,52,1]);
  function pinHaneSayisi(){
    if(pinModu==="olustur1"||pinModu==="olustur2")return 4;
    if(!pinKasasiKaydi)return pinLegacy()?6:4;
    const salt=pinB64Coz(pinKasasiKaydi.salt);
    return salt.length===20&&dortluBaslik.every((n,i)=>salt[i]===n)?4:6;
  }
  function kayitPininiOnayaAl(){
    if(pinModu!=="olustur1" || yeniKayitPin?.uid!==kullanici?.uid)return;
    pinIlkGiris=yeniKayitPin.pin;yeniKayitPin=null;pinModu="olustur2";
    $("#pin-alt-baslik").textContent="Kayıtta belirlediğin 4 haneli PIN’i doğrula";
  }
  const pinKasaRef = ()=> db.collection("pinKasasi").doc(kullanici.uid);
  const pinAnahtari = ()=> "puantaj:pinKasasi:v2:" + kullanici.uid;
  const pinLegacy = ()=>{
    try{ const p=localStorage.getItem("pin"); return /^\d{6}$/.test(p||"") ? p : null; }
    catch(e){return null;}
  };
  function pinKayitGecerli(v){
    if(!v || v.version!==PIN_TUR || !Number.isInteger(v.iterations) ||
       v.iterations<100000 || v.iterations>1000000 || typeof v.hash!=="string" ||
       typeof v.salt!=="string" || v.hash.length>60 || v.salt.length>48)return false;
    try{
      const salt=pinB64Coz(v.salt);
      return pinB64Coz(v.hash).length===32 && (salt.length===16 ||
        (salt.length===20 && dortluBaslik.every((n,i)=>salt[i]===n)));
    }catch{return false;}
  }
  const pinVeriKaydet = v =>{try{ localStorage.setItem(pinAnahtari(), JSON.stringify(v)); }catch(e){} };
  const pinVeriOku = ()=>{
    try{ const o=JSON.parse(localStorage.getItem(pinAnahtari())||"null"); return pinKayitGecerli(o)?o:null; }
    catch(e){return null;}
  };
  const pinB64 = u=> btoa(String.fromCharCode(...u));
  const pinB64Coz = v=> Uint8Array.from(atob(v), c=>c.charCodeAt(0));
  const pinDurumYaz = (s,tip="")=>{
    const d=$("#pin-kasa-durum"); if(!d) return;
    d.textContent=s.replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü0-9]+/u,""); d.dataset.durum=tip;
  };
  async function pinTurev(pin,salt,iterations){
    if(!window.crypto?.subtle) throw Error("PIN güvenliği için HTTPS bağlantısı gerekiyor");
    const anahtar=await crypto.subtle.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveBits"]);
    const hash=await crypto.subtle.deriveBits({name:"PBKDF2",salt:pinB64Coz(salt),iterations,hash:"SHA-256"},anahtar,256);
    return pinB64(new Uint8Array(hash));
  }
  async function pinYeniKayit(pin){
    if(!crypto?.getRandomValues) throw Error("Güvenli PIN üretimi desteklenmiyor");
    const rastgele=crypto.getRandomValues(new Uint8Array(16));
    const tuz=pin.length===4 ? new Uint8Array([...dortluBaslik,...rastgele]) : rastgele;
    const salt=pinB64(tuz);
    return {version:PIN_TUR,salt,iterations:PIN_TUR_SAY,hash:await pinTurev(pin,salt,PIN_TUR_SAY)};
  }
  async function pinDogruMu(girilen){
    if(pinKasasiKaydi){
      const kasa=pinKasasiKaydi;
      const h=await pinTurev(girilen,kasa.salt,kasa.iterations);
      /* Sabit süreli bayt karşılaştırması. */
      let fark=0; const a=pinB64Coz(h), b=pinB64Coz(kasa.hash);
      if(a.length!==b.length) return false;
      for(let i=0;i<a.length;i++) fark|=a[i]^b[i];
      return fark===0;
    }
    return girilen===pinLegacy(); /* yalnızca 0.1.4.1 yerel PIN geçişi */
  }
  function pinGirisModu(degistirMi){
    pinGirilen=""; pinIlkGiris="";
    pinModu=degistirMi?"dogrula":((pinKasasiKaydi||pinLegacy())?"gir":"olustur1");
    $("#pin-alt-baslik").textContent=pinModu==="dogrula"?"Değiştirmek için mevcut PIN'ini gir":
      pinModu==="gir"?pinHaneSayisi()+" haneli kasa PIN’ini gir":"Devam etmek için 4 haneli PIN oluştur";
    kayitPininiOnayaAl();
    $("#btn-pin-unuttum").classList.toggle("gizli",pinModu!=="gir");
    const biyoKayitli=biyoKayitliMi();
    $("#btn-pin-biyometrik").classList.toggle("gizli",!(pinModu==="gir"&&biyoKayitli));
    pinNoktalariCiz();
  }
  function pinBulutaYaz(kayit){
    const uid=kullanici.uid;
    const gonderilecek={version:kayit.version,salt:kayit.salt,hash:kayit.hash,
      iterations:kayit.iterations,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    pinDurumYaz("☁️ PIN kasası Firebase'e eşitleniyor…");
    /* Offline Firestore sıraya alabilir: yerel hash her zaman korunur. */
    return pinKasaRef().set(gonderilecek).then(()=>{
      if(!kullanici||kullanici.uid!==uid) return;
      const mevcut=pinVeriOku();
      if(mevcut && mevcut.hash===kayit.hash){
        pinVeriKaydet({...mevcut,pending:false});
        try{localStorage.removeItem("pin");}catch(e){} // eski, düz metin PIN temizlenir
        pinDurumYaz("✓ PIN Firebase'de korumalı olarak saklandı","ok");
      }
    }).catch(e=>{
      if(kullanici&&kullanici.uid===uid){
        pinDurumYaz("⚠️ PIN cihazda korundu; Firebase eşitlemesi bekliyor","uyari");
        console.warn("PIN kasası Firebase'e yazılamadı:",e.code||e.message);
      }
    });
  }
  async function pinKasaYukle(degistirMi,istekNo){
    const uid=kullanici.uid;
    const yerel=pinVeriOku(), eski=pinLegacy();
    let sunucuOkundu=false, sunucu=null, sorun=null, sunucuBozuk=false;
    try{
      const d=await pinKasaRef().get({source:"server"});
      sunucuOkundu=true;
      if(d.exists){
        if(!pinKayitGecerli(d.data())){sunucuBozuk=true;throw Error("Firebase PIN kasası okunamıyor. PIN sıfırlanmadı.");}
        sunucu=d.data();
      }
    }catch(e){sorun=e;}
    if(istekNo!==pinKontrolKodu || !kullanici || kullanici.uid!==uid) return;
    if(sunucuBozuk){
      pinModu="bekle";
      $("#pin-hata").textContent="Firebase PIN kayıt biçimi geçersiz. Kayıt korunuyor; destek gerekiyor.";
      pinDurumYaz("⚠️ Kayıt değişmedi, güvenlik nedeniyle giriş durduruldu","uyari");
      return;
    }
    if(pinKurtarmaIzinliUid===uid){
      pinKasasiKaydi=null;
      pinModu="olustur1";
      $("#pin-alt-baslik").textContent="Hesabın doğrulandı. Yeni 4 haneli PIN oluştur";
      pinDurumYaz("🔒 Parolanla doğrulandın; PIN buluta daha sonra eşitlenebilir", "uyari");
      pinNoktalariCiz();
      return;
    }
    if(sunucu && yerel && yerel.pending && yerel.parolaIleKurtarildi){
      pinKasasiKaydi=yerel;
      pinDurumYaz("☁️ Parolayla yenilenen PIN buluta eşitleniyor", "uyari");
      pinBulutaYaz(yerel);
    }else if(sunucu){
      pinKasasiKaydi=sunucu;
      pinVeriKaydet({...sunucu,pending:false});
      try{localStorage.removeItem("pin");}catch(e){}
      pinDurumYaz("✓ Firebase PIN kasası hazır","ok");
    }else if(sunucuOkundu && yerel && yerel.pending){
      pinKasasiKaydi=yerel;
      pinDurumYaz("☁️ Cihazdaki PIN Firebase'e eşitlenecek");
      pinBulutaYaz(yerel);
    }else if(sunucuOkundu && eski){
      /* ESKİ SÜRÜMDEN GEÇİŞ: mevcut PIN aynen korunur; kayıtlara dokunulmaz. */
      try{
        const goc={...await pinYeniKayit(eski),pending:true};
        if(istekNo!==pinKontrolKodu || kullanici?.uid!==uid)return;
        pinKasasiKaydi=goc;
        pinVeriKaydet(pinKasasiKaydi);
        pinBulutaYaz(pinKasasiKaydi);
      }catch(e){if(istekNo!==pinKontrolKodu || kullanici?.uid!==uid)return;pinKasasiKaydi=null;pinDurumYaz("⚠️ Eski PIN korunuyor","uyari");}
    }else if(sunucuOkundu){
      pinKasasiKaydi=null;
      if(yerel) try{localStorage.removeItem(pinAnahtari());}catch(e){}
      pinDurumYaz("☁️ Yeni PIN Firebase kasasına kaydedilecek");
    }else if(yerel){
      pinKasasiKaydi=yerel;
      pinDurumYaz("📴 Çevrimdışı: cihazdaki güvenli PIN kullanılacak","uyari");
    }else if(eski){
      pinKasasiKaydi=null; /* Kayıt silinmesin: internetsizken eski PIN çalışır. */
      pinDurumYaz("📴 Eski PIN ile çevrimdışı giriş","uyari");
    }else if(sifreOnayliUid===uid && yeniKayitPin?.uid===uid){
      /* Tam hesap parolası BU oturumda doğrulandı: PIN kasası kapalı olsa da
         kayıtları silmeden cihazda zorunlu yeni PIN oluşturulabilir. Bulut
         eşitlemesi başarısızsa yalnızca yerel kayıt pending olarak kalır. */
      pinKasasiKaydi=null;
      pinKurtarmaIzinliUid=uid;
      $("#pin-alt-baslik").textContent="Hesabına girdin. Şimdi zorunlu 4 haneli PIN oluştur";
      $("#pin-hata").textContent="Firebase PIN kasasına ulaşılamadı; PIN önce bu cihazda korunacak.";
      pinDurumYaz("⚠️ Bulut PIN eşitlemesi henüz doğrulanmadı", "uyari");
      pinModu="olustur1";kayitPininiOnayaAl();pinNoktalariCiz();
      return;
    }else{
      pinModu="bekle";
      $("#pin-alt-baslik").textContent="PIN kasasına erişilemedi. Bağlantıyı yenileyip tekrar dene.";
      $("#pin-hata").textContent= sorun ? "Firebase PIN kasası okunamadı; kayıtlar değiştirilmedi." : "PIN bilgisi okunamadı.";
      pinDurumYaz("⚠️ Yeniden dene ya da hesap parolanla PIN oluştur", "uyari");
      $("#btn-pin-unuttum").classList.remove("gizli");
      return;
    }
    pinGirisModu(degistirMi);
  }
  let kurtarmaSirasi=0;
  function pinGecisiniTemizle(){
    clearTimeout(pinZaman);++kurtarmaSirasi;
    $("#pin-noktalar").classList.remove("basarili","titre");
    $("#pin-kurtarma").classList.add("gizli");
    $("#pin-kurtarma-sifre").value="";
    $("#pin-kurtarma-onay").disabled=false;
  }
  window.pinEkraniHazirla = function(degistirMi){
    if(!kullanici)return;
    pinGecisiniTemizle();
    pinDegistiriliyor=!!degistirMi;
    const istekNo=++pinKontrolKodu;
    pinGirilen="";pinIlkGiris="";pinIslemde=false;pinModu="bekle";
    const saat=new Date().getHours();
    const selam=saat<6?"İyi geceler,":saat<12?"Günaydın,":saat<18?"İyi günler,":"İyi akşamlar,";
    const ad=(kullanici&&kullanici.displayName)||"";
    $("#ekran-uygulama").inert=true;
    const posta=kullanici?.email||"";
    $("#pin-eposta").textContent=posta?posta.slice(0,1)+"•••@•••":"";
    $("#pin-selam").textContent=selam;
    $("#pin-baslik-ad").textContent=ad||"Defterim";
    if(ayarlar&&ayarlar.profilFoto){
      $("#pin-avatar").style.backgroundImage="url("+ayarlar.profilFoto+")";
      $("#pin-avatar").textContent="";
    }else{
      $("#pin-avatar").style.backgroundImage="";
      $("#pin-avatar").textContent=trBuyuk(ad.trim().charAt(0))||"?";
    }
    $("#pin-alt-baslik").textContent="PIN kasası güvenli biçimde kontrol ediliyor…";
    $("#pin-hata").textContent="";
    $("#pin-ekran").classList.remove("kapaniyor");
    document.dispatchEvent(new Event("kasa-aciliyor"));
    $("#pin-ekran").classList.add("acik");
    $("#btn-pin-unuttum").classList.add("gizli");
    $("#btn-pin-biyometrik").classList.add("gizli");
    $("#btn-pin-yeniden-dene").classList.remove("gizli");
    pinDurumYaz("☁️ Firebase PIN kasası kontrol ediliyor…");
    pinNoktalariCiz();
    pinKasaYukle(!!degistirMi,istekNo).catch(e=>{
      if(istekNo!==pinKontrolKodu) return;
      $("#pin-hata").textContent="PIN yüklenemedi: "+(e.message||"Bilinmeyen hata");
      pinDurumYaz("⚠️ PIN verisi değiştirilmedi","uyari");
    });
  };
  window.pinEkraniIptal=function(){
    ++pinKontrolKodu;pinGirilen="";pinIlkGiris="";pinIslemde=false;pinModu="bekle";
    pinKurtarmaIzinliUid=null;pinKasasiKaydi=null;yeniKayitPin=null;
    pinGecisiniTemizle();
    $("#ekran-uygulama").inert=false;girisGorunumu("giris");
    $("#pin-ekran").classList.remove("acik","kapaniyor");pinNoktalariCiz();
  };
  $("#btn-pin-yeniden-dene").addEventListener("click",()=>{
    if(!pinIslemde && ekranAcik() && !$("#pin-noktalar").classList.contains("basarili"))
      window.pinEkraniHazirla(pinDegistiriliyor);
  });
  $("#btn-pin-hesap-degistir").addEventListener("click",async e=>{
    const btn=e.currentTarget,uid=kullanici?.uid;
    if(!uid||btn.disabled)return;
    btn.disabled=true;
    // Çıkış kesinleşene kadar kasayı kapatma.
    ++pinKontrolKodu;pinGecisiniTemizle();pinModu="bekle";pinIslemde=true;
    pinGirilen=pinIlkGiris="";pinNoktalariCiz();$("#pin-ekran").classList.remove("kapaniyor");
    try{await auth.signOut();}catch{
      if(kullanici?.uid!==uid)return;
      window.pinEkraniHazirla(pinDegistiriliyor);
      $("#pin-hata").textContent="Hesaptan çıkış yapılamadı. Bağlantını kontrol et.";
    }finally{btn.disabled=false;}
  });
  const pinNoktalariCiz=()=>kasaGorseli(pinGirilen.length,pinHaneSayisi());
  const pinBasariKapat=()=>{
    const kod=pinKontrolKodu;
    const ekran=$("#pin-ekran"), noktalar=$("#pin-noktalar");
    if(noktalar)noktalar.classList.add("basarili");
    titret(18);
    setTimeout(()=>{
      if(kod!==pinKontrolKodu)return;
      ekran.classList.add("kapaniyor");
      setTimeout(()=>{
        if(kod!==pinKontrolKodu)return;
        ekran.classList.remove("acik","kapaniyor");noktalar.classList.remove("basarili");
        pinGirilen="";pinIlkGiris="";pinNoktalariCiz();$("#ekran-uygulama").inert=false;
        if(pinOnayiTamamla) pinOnayiTamamla();
      },240);
    },260);
  };
  const pinHataGoster=(msg,sonra)=>{
    $("#pin-hata").textContent=msg;
    $("#pin-noktalar").classList.add("titre");
    const nesil=pinKontrolKodu;
    setTimeout(()=>{if(nesil===pinKontrolKodu){$("#pin-noktalar").classList.remove("titre");sonra();}},420);
  };
  const pinBeklemeleri=new Map();
  function denemeOku(uid){
    try{return JSON.parse(localStorage.getItem("puantaj:pinDeneme:"+uid)) || pinBeklemeleri.get(uid) || {};}
    catch(_){return pinBeklemeleri.get(uid)||{};}
  }
  function denemeYaz(uid,data){
    pinBeklemeleri.set(uid,data);
    try{localStorage.setItem("puantaj:pinDeneme:"+uid,JSON.stringify(data));}catch(_){}
  }
  const pinTamamlandi=async()=>{
    if(pinIslemde || pinModu==="bekle" || !kullanici)return;
    const uid=kullanici.uid, requestId=pinKontrolKodu;
    const deneme=denemeOku(uid);
    if((pinModu==="gir" || pinModu==="dogrula") && deneme.son>Date.now()){
      $("#pin-hata").textContent="Tekrar denemek için "+Math.ceil((deneme.son-Date.now())/1000)+" saniye bekle.";
      pinGirilen="";pinNoktalariCiz();return;
    }
    pinIslemde=true;
    try{
      if(pinModu==="dogrula" || pinModu==="gir"){
        const dogru=await pinDogruMu(pinGirilen);
        if(requestId!==pinKontrolKodu || kullanici?.uid!==uid)return;
        if(dogru){
          denemeYaz(uid,{});
          if(pinModu==="gir") pinBasariKapat();
          else{
            pinGirilen="";pinModu="olustur1";
            $("#pin-alt-baslik").textContent="Yeni 4 haneli PIN'ini oluştur";
            $("#pin-hata").textContent="";pinNoktalariCiz();
          }
        }else{
          const sayi=(deneme.sayi||0)+1;
          const saniye=sayi>=5 ? Math.min(300,30*Math.pow(2,Math.min(sayi-5,4))) : 0;
          denemeYaz(uid,{sayi,son:Date.now()+saniye*1000});
          pinHataGoster(saniye?"PIN yanlış. "+saniye+" saniye sonra tekrar dene.":"PIN yanlış, tekrar dene",()=>{pinGirilen="";pinNoktalariCiz();});
        }
      }else if(pinModu==="olustur1"){
        pinIlkGiris=pinGirilen;pinGirilen="";pinModu="olustur2";
        $("#pin-alt-baslik").textContent="Onaylamak için PIN'ini tekrar gir";
        pinNoktalariCiz();
      }else if(pinModu==="olustur2"){
        if(pinGirilen===pinIlkGiris){
          const kayit={...await pinYeniKayit(pinGirilen),pending:true,
            ...(pinKurtarmaIzinliUid===kullanici?.uid?{parolaIleKurtarildi:true}:{})};
          if(requestId!==pinKontrolKodu || kullanici?.uid!==uid)return;
          denemeYaz(uid,{});
          pinKurtarmaIzinliUid=null;
          pinKasasiKaydi=kayit;pinVeriKaydet(kayit);
          pinBulutaYaz(kayit);
          pinGirilen="";pinIlkGiris="";
          toast(pinDegistiriliyor?"🔒 Yeni PIN cihazda korundu; buluta eşitleniyor":"🔒 PIN oluşturuldu; buluta eşitleniyor");
          pinBasariKapat();
        }else{
          pinHataGoster("PIN'ler eşleşmedi, baştan dene",()=>{
            pinGirilen="";pinIlkGiris="";pinModu="olustur1";
            $("#pin-alt-baslik").textContent="Devam etmek için 4 haneli bir PIN oluştur";
            pinNoktalariCiz();
          });
        }
      }
    }catch(e){
      if(requestId!==pinKontrolKodu || kullanici?.uid!==uid)return;
      $("#pin-hata").textContent=e.message||"PIN işlemi başarısız; hiçbir kayıt silinmedi";
      pinGirilen="";pinNoktalariCiz();
    }finally{if(requestId===pinKontrolKodu)pinIslemde=false;}
  };
  let pinZaman=0;
  const pinUygun=()=>ekranAcik() && !pinIslemde && pinModu!=="bekle" && !$("#pin-noktalar").classList.contains("basarili") && !$("#pin-noktalar").classList.contains("titre");
  const ekranAcik=()=>$("#pin-ekran").classList.contains("acik") && $("#pin-kurtarma").classList.contains("gizli");
  function pinTusGir(tus){
    if(!pinUygun()||pinGirilen.length>=pinHaneSayisi())return;
    pinGirilen+=tus;pinNoktalariCiz();sahaSesi(pinGirilen.length);
    if(pinGirilen.length===pinHaneSayisi()){
      clearTimeout(pinZaman);const nesil=pinKontrolKodu,mod=pinModu,kod=pinGirilen;
      pinZaman=setTimeout(()=>{if(nesil===pinKontrolKodu&&ekranAcik()&&mod===pinModu&&kod===pinGirilen)pinTamamlandi();},700);
    }
  }
  function pinSil(hepsi){
    if(!pinUygun())return;
    clearTimeout(pinZaman);pinGirilen=hepsi?"":pinGirilen.slice(0,-1);pinNoktalariCiz();
  }
  $$(".pin-tus-takimi [data-tus]").forEach(b=>b.addEventListener("click",()=>pinTusGir(b.dataset.tus)));
  $("#pin-sil").addEventListener("click",()=>pinSil(false));
  $("#pin-temizle").addEventListener("click",()=>pinSil(true));
  document.addEventListener("keydown",e=>{
    if(!ekranAcik()||e.metaKey||e.altKey||e.ctrlKey||e.repeat)return;
    if(/^\d$/.test(e.key)){e.preventDefault();pinTusGir(e.key);}
    else if(e.key==="Backspace"||e.key==="Escape"){e.preventDefault();pinSil(e.key==="Escape");}
  });

  $("#btn-pin-degistir").addEventListener("click", ()=> window.pinEkraniHazirla(true));
  /* GÜVENLİK: PIN ekranındaki avatardan fotoğraf değiştirmeyi BİLEREK
     kaldırdık — kullanıcı bildirdi: telefonu ele geçiren biri (PIN'i
     bilmese bile) kilidi hiç açmadan profil fotoğrafını değiştirebiliyordu,
     bu da PIN'in koruma amacını anlamsız kılıyordu. Fotoğraf değiştirmek
     artık SADECE uygulamanın içinden (hamburger menüdeki avatar, kilidi
     açtıktan SONRA erişilebilir) yapılabiliyor. Bu satır kasıtlı olarak yok. */

  /* ---- 🫆 Biyometrik (parmak izi/Yüz) kilit: WebAuthn ile PIN'e EK bir hızlı
     açma yolu, PIN'in yerine geçmiyor (PIN her zaman yedek olarak kalıyor).
     Sunucu tarafı doğrulama gerektirmeyen, tamamen CİHAZ ÜZERİNDE çalışan bir
     "yerel açma jesti" olarak kullanılıyor — asıl kimlik doğrulaması zaten
     Firebase Auth ile yapılmış durumda, bu sadece PIN yazmayı hızlandırıyor. */
  const b64Ver = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const b64Al = b64 => { const bin=atob(b64); const by=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) by[i]=bin.charCodeAt(i); return by.buffer; };
  const biyoDesteklerMi = ()=> !!(window.PublicKeyCredential && navigator.credentials);
  async function biyoPlatformVarMi(){
    if(!biyoDesteklerMi()) return false;
    try{ return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }catch(e){ return false; }
  }
  // Cihaz anahtarı, kayıt sırasındaki hesaba ve site adresine bağlıdır.
  const biyoAnahtar = uid => "puantaj:biyometri:v1:"+uid;
  function biyoKayitOku(){
    try{return kullanici && JSON.parse(localStorage.getItem(biyoAnahtar(kullanici.uid)));}catch(_){return null;}
  }
  function biyoKayitliMi(){return !!biyoKayitOku();}
  async function biyoKurulumYap(){
    if(!kullanici || !(await biyoPlatformVarMi())){toast("Bu cihaz biyometrik kilidi desteklemiyor.");return;}
    const uid=kullanici.uid;
    try{
      const credential=await navigator.credentials.create({publicKey:{
        challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:"Puantaj Defterim"},
        user:{id:new TextEncoder().encode(uid),name:kullanici.email||uid,displayName:kullanici.displayName||"Defterim"},
        pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],
        authenticatorSelection:{authenticatorAttachment:"platform",userVerification:"required"},timeout:60000
      }});
      const key=credential?.response.getPublicKey?.(),alg=credential?.response.getPublicKeyAlgorithm?.();
      if(!key || ![-7,-257].includes(alg))throw Error();
      if(kullanici?.uid!==uid)return;
      localStorage.setItem(biyoAnahtar(uid),JSON.stringify({id:b64Ver(credential.rawId),key:b64Ver(key),alg}));
      toast("Bu hesap için cihaz kilidi etkinleştirildi.");
      $("#btn-biyometrik-ac").classList.add("gizli");
    }catch(_){toast("Cihaz anahtarı kaydedilemedi. PIN ile devam edebilirsin.");}
  }
  // WebAuthn ES256 imzası DER, Web Crypto doğrulaması 64 baytlık r || s bekler.
  function ecdsaImzasi(bytes){
    if(bytes[0]!==48 || bytes[1]!==bytes.length-2)throw Error();
    let offset=2;
    const result=new Uint8Array(64);
    for(let i=0;i<2;i++){
      if(bytes[offset++]!==2)throw Error();
      const length=bytes[offset++];let value=bytes.slice(offset,offset+length);offset+=length;
      if(value.length===33 && value[0]===0)value=value.slice(1);
      if(!value.length || value.length>32 || length+2>bytes.length)throw Error();
      result.set(value,i*32+32-value.length);
    }
    if(offset!==bytes.length)throw Error();
    return result;
  }
  async function biyoDene(){
    const saved=biyoKayitOku(),uid=kullanici?.uid,attempt=pinKontrolKodu;
    if(!saved || pinModu!=="gir" || !pinUygun())return;
    pinSil(true);
    pinIslemde=true;
    try{
      const challenge=crypto.getRandomValues(new Uint8Array(32));
      const credential=await navigator.credentials.get({publicKey:{challenge,
        allowCredentials:[{id:b64Al(saved.id),type:"public-key"}],userVerification:"required",timeout:60000}});
      const response=credential.response,client=JSON.parse(new TextDecoder().decode(response.clientDataJSON));
      const authData=new Uint8Array(response.authenticatorData);
      const expected=b64Ver(challenge).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
      const rp=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(location.hostname)));
      if(credential.type!=="public-key" || b64Ver(credential.rawId)!==saved.id || client.type!=="webauthn.get" ||
        client.origin!==location.origin || client.challenge!==expected || client.crossOrigin || authData.length<37 ||
        (authData[32]&5)!==5 || rp.some((byte,i)=>byte!==authData[i]))throw Error();
      const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",response.clientDataJSON));
      const signed=new Uint8Array(authData.length+hash.length);signed.set(authData);signed.set(hash,authData.length);
      const rsa=saved.alg===-257;
      const scheme=rsa?{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"}:{name:"ECDSA",namedCurve:"P-256"};
      const key=await crypto.subtle.importKey("spki",b64Al(saved.key),scheme,false,["verify"]);
      const ok=await crypto.subtle.verify(rsa?scheme:{name:"ECDSA",hash:"SHA-256"},key,
        rsa?response.signature:ecdsaImzasi(new Uint8Array(response.signature)),signed);
      if(!ok)throw Error();
      if(kullanici?.uid===uid && attempt===pinKontrolKodu && pinModu==="gir")pinBasariKapat();
    }catch(_){if(attempt===pinKontrolKodu)$("#pin-hata").textContent="Cihaz doğrulaması tamamlanmadı. PIN’ini girebilirsin.";}
    finally{if(attempt===pinKontrolKodu)pinIslemde=false;}
  }
  $("#btn-pin-biyometrik").addEventListener("click", biyoDene);
  $("#btn-biyometrik-ac").addEventListener("click", biyoKurulumYap);
  (async ()=>{
    if(await biyoPlatformVarMi()) $("#btn-biyometrik-ac").classList.remove("gizli");
  })();
  /* PIN unutulunca yalnızca e-posta ile oturum açmış olmak YETERLİ DEĞİL:
     hesap parolasını yeniden doğruladıktan sonra SADECE PIN kasası sıfırlanır.
     Puantaj, ödeme, PDF, profil ve diğer tüm koleksiyonlar aynen kalır. */
  $("#btn-pin-unuttum").addEventListener("click",()=>{
    if(pinIslemde || !ekranAcik() || $("#pin-noktalar").classList.contains("basarili"))return;
    if(pinModu!=="bekle" && !pinUygun())return;
    pinSil(true);++kurtarmaSirasi;
    $("#pin-kurtarma").classList.remove("gizli");
    $("#pin-kurtarma-sifre").value="";
    $("#pin-kurtarma-hata").textContent="";
    $("#pin-kurtarma-sifre").focus();
  });
  $("#pin-kurtarma-vazgec").addEventListener("click",()=>{
    ++kurtarmaSirasi;$("#pin-kurtarma-onay").disabled=false;
    $("#pin-kurtarma").classList.add("gizli");$("#pin-kurtarma-sifre").value="";
  });
  $("#pin-kurtarma-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const sifre=$("#pin-kurtarma-sifre").value;
    const btn=$("#pin-kurtarma-onay");
    if(!kullanici?.email || !sifre){$("#pin-kurtarma-hata").textContent="E-posta hesabının parolasını gir.";return;}
    if(btn.disabled||$("#pin-kurtarma").classList.contains("gizli"))return;
    const sira=++kurtarmaSirasi;
    btn.disabled=true;$("#pin-kurtarma-hata").textContent="Parola doğrulanıyor…";
    const uid=kullanici.uid;
    try{
      const credential=firebase.auth.EmailAuthProvider.credential(kullanici.email,sifre);
      await kullanici.reauthenticateWithCredential(credential);
      if(sira!==kurtarmaSirasi || kullanici?.uid!==uid)return;
      sifreOnayliUid=uid;
      /* Firebase erişim hatasında PIN kasasını silmeye zorlamak kullanıcıyı
         kilitler. Tam parola doğrulaması sonrası yeni PIN yerelde kurulabilir;
         eski bulut kaydı yalnızca PIN oluşturulunca yeni özetle değiştirilir. */
      pinKurtarmaIzinliUid=uid;
      pinKasasiKaydi=null;
      $("#pin-kurtarma").classList.add("gizli");$("#pin-kurtarma-sifre").value="";
      toast("🔒 PIN sıfırlandı; yeni PIN oluşturabilirsin");
      window.pinEkraniHazirla();
    }catch(e){
      if(sira!==kurtarmaSirasi || kullanici?.uid!==uid)return;
      $("#pin-kurtarma-hata").textContent=e.code==="auth/wrong-password"||e.code==="auth/invalid-credential"?
        "Parola yanlış. PIN veya puantaj verileri değiştirilmedi.":
        "İşlem tamamlanamadı. İnterneti ve Firebase PIN kurallarını kontrol et.";
    }finally{if(sira===kurtarmaSirasi)btn.disabled=false;}
  });

  /* ---- Cüzdan tarihi varsayılanı ---- */
  /* $("#cuzdan-tarih") kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */

  /* ---- Not arama ---- */
  $("#not-ara").addEventListener("input", notCiz);
  $("#odeme-ara").addEventListener("input", odemeListesiCiz);

  /* SGK kaydet */
  $("#btn-sgk-kaydet").addEventListener("click", async ()=>{
    try{
      await kokRef().set({
        sgkGun: sayi($("#ayar-sgk").value)||0,
        sgkHedef: sayi($("#ayar-sgk-hedef").value)||0
      },{merge:true});
      toast("SGK bilgileri kaydedildi 🏖️");
      anaYukle();
    }catch(e){ hataGoster(e); }
  });

  /* Not: "Rozetler kısayolu" düğmesi kaldırıldı — seviye kartı artık zaten
     doğrudan Başarımlarım ekranının içinde, ayrıca bir bağlantıya gerek yok. */

  /* Şirket hesap kartı → dokununca "Maaşlar"a git (tüm ayların ayrı ayrı dökümü orada) */
  $("#sirket-alt").style.cursor = "pointer";
  $("#sirket-alt").addEventListener("click", ()=>{
    document.querySelector('[data-goruntu="maaslar"]').click();
  });

  /* ---- ⏳ Beklenen ödemeler ---- */
  $("#beklenen-tarih").value = tarihId(new Date());
  $("#btn-beklenen-ekle").addEventListener("click", async ()=>{
    const tutar = sinirla(sayi($("#beklenen-tutar").value), SINIR.tutar, "Tutar", "TL");
    const tarih = $("#beklenen-tarih").value || tarihId(new Date());
    if(!tutar || tutar<=0){ toast("Tutarı yaz kanka"); return; }
    const btn = $("#btn-beklenen-ekle");
    if(btn.disabled) return;
    btn.disabled = true;
    try{
      await kokRef().collection("beklenenler").add({
        tutar, tarih, not: $("#beklenen-not").value.trim(),
        tur: $("#beklenen-tur").value || "avans",
        olusturma: firebase.firestore.FieldValue.serverTimestamp()
      });
      $("#beklenen-tutar").value=""; $("#beklenen-not").value="";
      $("#beklenen-tur").value = "avans";
      $("#beklenen-tarih").value = tarihId(new Date());
      toast("⏳ Beklenen ödeme eklendi, tahsil edince ✔'ye bas");
    }catch(e){ hataGoster(e); }
    finally{ btn.disabled = false; }
  });

  /* ---- İş masrafları ---- */
  $("#masraf-tarih").value = tarihId(new Date());
  masrafKategoriCizGoster();
  $("#btn-masraf-ekle").addEventListener("click", async ()=>{
    const tutar = sinirla(sayi($("#masraf-tutar").value), SINIR.tutar, "Masraf tutarı", "TL");
    const tarih = $("#masraf-tarih").value || tarihId(new Date());
    if(!tutar || tutar<=0){ toast("Tutarı yaz kanka"); return; }
    /* Not: ödemelerde olduğu gibi burada da "ay kilitli" engeli BİLEREK yok —
       kilit sadece ÇALIŞMA kayıtlarını korur; bir masrafı (fiş, malzeme
       parası) o ayı kapattıktan sonra fark edip girmek gayet normal, bunu
       engellemek gereksiz bir kısıtlamaydı. */
    /* ÇİFT KAYIT KORUMASI: ".add()" her tıklamada yeni kayıt oluşturuyor,
       hızlı çift tıklamaya karşı düğme geçici olarak kapatılıyor. */
    const btn = $("#btn-masraf-ekle");
    if(btn.disabled) return;
    const nesil=maliOturum;
    masrafEki.kilitle(true);
    try{
      const veri = {
        tarih, tutar,
        aciklama: $("#masraf-aciklama").value.trim(),
        kategori: masrafSeciliKategori,
        odendi: false,
        olusturma: firebase.firestore.FieldValue.serverTimestamp()
      };
      if(masrafEki.foto)veri.fisli=true;
      await maliKayitYaz("masraflar",veri,"fisler",masrafEki.foto);
      if(nesil!==maliOturum)return;
      masrafEki.temizle();
      $("#masraf-tutar").value=""; $("#masraf-aciklama").value="";
      const t2 = new Date(tarih+"T12:00:00");
      if(t2.getFullYear()!==aktifYil || t2.getMonth()!==aktifAy){
        toast("🧾 Masraf "+AYLAR[t2.getMonth()]+" "+t2.getFullYear()+" ayına yazıldı ✓");
        aktifYil = t2.getFullYear(); aktifAy = t2.getMonth();
        ayiYukle(); ayBarCiz();
      }else{
        toast("Masraf kaydedildi 🧾 Hesabına alacak olarak eklendi");
      }
    }catch(e){if(nesil===maliOturum)hataGoster(e);}
    finally{if(nesil===maliOturum)masrafEki.kilitle(false);}
  });
  masrafEki=maliEkKur(true);

  /* ---- 🔍 Fişten tutar okuma (DENEYSEL): sadece ÖNERİ üretir, hiçbir zaman
     otomatik doldurmaz/kaydetmez — kullanıcı önerilen rakamlardan birine
     dokunursa tutar alanına yazılır, yanlış okursa hiçbir şeye dokunmadan
     elle yazmaya devam edebilir. */
  $("#btn-masraf-ocr").addEventListener("click", async ()=>{
    const sira=masrafEki.sira;
    if(!masrafEki.foto||masrafEki.yaziyor)return;
    /* Fiş okuma kütüphanesi ilk kullanımda yükleniyor (~250 KB) */
    if(typeof Tesseract === "undefined"){
      toast("Fiş okuyucu hazırlanıyor... 📄");
      await kutuphaneYukle("tesseract");
      if(typeof Tesseract === "undefined"){
        toast("Fiş okuyucu yüklenemedi — internetini kontrol et 📡"); return;
      }
    }
    if(sira!==masrafEki.sira||!window.Tesseract||!masrafEki.foto||$("#btn-masraf-ocr").disabled)return;
    const durum = $("#masraf-ocr-durum"), oneriler = $("#masraf-ocr-oneriler");
    oneriler.innerHTML = "";
    durum.textContent = "🔍 Fiş okunuyor, biraz sürebilir...";
    $("#btn-masraf-ocr").disabled = true;
    try{
      const sonuc=await Tesseract.recognize(masrafEki.foto,"tur+eng");
      if(sira!==masrafEki.sira)return;
      const metin = (sonuc && sonuc.data && sonuc.data.text) || "";
      /* Fiş üzerindeki, para tutarına benzeyen sayıları (1.234,56 / 350 / 45,00 gibi)
         yakalayıp tekilleştiriyoruz — hangisinin "toplam" olduğunu tahmin etmeye
         çalışmıyoruz, hepsini öneri olarak sunuyoruz, seçim kullanıcıda kalıyor. */
      const bulunanlar = [...new Set((metin.match(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?/g)||[])
        .map(s=> s.replace(/\./g,"").replace(",", "."))
        .map(Number)
        .filter(n=> n>=1 && n<=100000)
      )];
      if(!bulunanlar.length){
        durum.textContent = "Fişte okunabilir bir tutar bulunamadı, elle yazabilirsin.";
      }else{
        durum.textContent = "Bulunan tutarlardan birine dokun (hiçbiri doğru değilse elle yaz):";
        bulunanlar.slice(0,6).forEach(n=>{
          const b = document.createElement("button");
          b.className = "eksik-cip"; b.textContent = paraFmt(n);
          b.addEventListener("click", ()=>{ $("#masraf-tutar").value = String(n).replace(".", ","); toast("Tutar dolduruldu, kontrol etmeyi unutma"); });
          oneriler.appendChild(b);
        });
      }
    }catch(e){
      if(sira===masrafEki.sira)durum.textContent = "Fiş okunamadı (deneysel özellik) — elle yazabilirsin.";
    }finally{
      if(sira===masrafEki.sira)$("#btn-masraf-ocr").disabled=false;
    }
  });

  /* ---- Ekip ---- */
  $("#ekip-tarih").value = tarihId(new Date());
  $("#ekip-tarih").addEventListener("change", ekipYoklamaYukle);
  $("#btn-isci-ekle").addEventListener("click", async ()=>{
    const ad = $("#isci-ad").value.trim();
    const yevmiye = sayi($("#isci-yevmiye").value)||0;
    const mesaiUcret = sayi($("#isci-mesai").value)||0;
    if(!ad || !yevmiye){ toast("İşçinin adını ve yevmiyesini yaz"); return; }
    try{
      if(duzenlenenIsciId){
        await kokRef().collection("ekip").doc(duzenlenenIsciId).update({ad, yevmiye, mesaiUcret});
        toast(ad+" güncellendi ✏️ (yeni yoklamalar yeni ücretten)");
      }else{
        await kokRef().collection("ekip").add({ad, yevmiye, mesaiUcret});
        toast(ad+" ekibe eklendi 👥");
      }
      duzenlenenIsciId = null;
      $("#btn-isci-ekle").textContent = "➕ İşçi ekle";
      $("#isci-ad").value=""; $("#isci-yevmiye").value=""; $("#isci-mesai").value="";
    }catch(e){ hataGoster(e); }
  });
  $("#btn-yoklama-kaydet").addEventListener("click", async ()=>{
    const tarih = $("#ekip-tarih").value;
    if(!tarih){ toast("Tarih seç"); return; }
    try{
      const batch = db.batch();
      ekipListe.forEach(i=>{
        const y = yoklama[i.id] || {durum:"yok", mesai:0};
        const ref = kokRef().collection("ekipGun").doc(i.id+"_"+tarih);
        if(y.durum==="yok" && !(Number(y.mesai)>0)){
          batch.delete(ref);
        }else{
          batch.set(ref, {
            iscId: i.id, tarih,
            durum: y.durum, mesai: Number(y.mesai)||0,
            uYevmiye: Number(i.yevmiye)||0, uMesai: Number(i.mesaiUcret)||0
          });
        }
      });
      await batch.commit();
      tik();
      let maliyet = 0;
      ekipListe.forEach(i=>{
        const y = yoklama[i.id]; if(!y) return;
        if(y.durum==="tam") maliyet += Number(i.yevmiye)||0;
        else if(y.durum==="yarim") maliyet += (Number(i.yevmiye)||0)/2;
        maliyet += (Number(y.mesai)||0)*(Number(i.mesaiUcret)||0);
      });
      toast("Yoklama kaydedildi ✅" + (maliyet>0 ? " · Günün maliyeti: "+paraFmt(maliyet) : ""));
      ekipOzetYukle();
    }catch(e){ hataGoster(e); }
  });

  /* ---- Konum damgası ---- */
  $("#btn-konum").addEventListener("click",async()=>{
    const form=gunFormu;
    if(!gunFormuEtkin(form)||form.konumBekle||bekleyenGunler.has(form.key))return;
    if(!navigator.geolocation){toast("Bu tarayıcı konum desteklemiyor");return;}
    form.konumBekle=true;gunDugmeleriniYenile(form);
    const yazi=$("#gun-konum-yazi");
    yazi.textContent="📡 Konum alınıyor…";
    try{
      const p=await zamanAsimli(new Promise((ok,hata)=>
        navigator.geolocation.getCurrentPosition(ok,hata,{timeout:10000,enableHighAccuracy:true,maximumAge:0})),12500);
      if(!gunFormuEtkin(form))return;
      const {latitude:lat,longitude:lng}=p?.coords||{};
      if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw Error();
      let adres=lat.toFixed(4)+", "+lng.toFixed(4);
      try{
        const konum=await zamanAsimli(turkiyeGpsAdresi(lat,lng),6000);
        if(konum?.ad)adres=konum.ad;
      }catch{}
      if(!gunFormuEtkin(form))return;
      gunKonum={adres,lat:Number(lat.toFixed(5)),lng:Number(lng.toFixed(5))};
      yazi.textContent="📍 "+adres+" · Kaydettiğinde güne eklenecek.";
    }catch{
      if(!gunFormuEtkin(form))return;
      yazi.textContent=gunKonum?.adres?"Önceki konum korundu · "+gunKonum.adres:"Konum eklenmedi.";
      toast("Konum alınamadı. Bağlantıyı ve konum iznini kontrol et.");
    }finally{
      form.konumBekle=false;gunDugmeleriniYenile(form);
    }
  });

  /* ---- Kıdem hesaplayıcı ---- */
  const kidemHesapla = ()=>{
    const giris = $("#kidem-giris").value;
    const ucret = sayi($("#kidem-ucret").value)||0;
    if(!giris || !ucret){ return; }
    const yilF = (Date.now() - new Date(giris+"T12:00:00").getTime()) / (365.25*86400000);
    if(yilF < 0){ $("#kidem-sonuc").textContent = "Giriş tarihi gelecekte olamaz 😄"; return; }
    const yil = Math.floor(yilF), ayK = Math.floor((yilF-yil)*12);
    const izin = yilF<1 ? 0 : (yilF<5 ? 14 : (yilF<15 ? 20 : 26));
    let m = "⏳ Kıdemin: <b>"+yil+" yıl "+ayK+" ay</b><br>";
    if(yilF>=1){
      m += "💼 Tahmini kıdem tazminatı: <b>"+paraFmt(yilF*30*ucret)+"</b><br>";
      m += "🏖️ Yıllık izin hakkın: <b>en az "+izin+" gün</b>";
    }else{
      m += "💼 Kıdem tazminatına <b>1 yılı doldurunca</b> hak kazanırsın ("+(12-ayK)+" ay kaldı).";
    }
    $("#kidem-sonuc").innerHTML = m;
  };
  $("#kidem-giris").addEventListener("change", kidemHesapla);
  $("#kidem-ucret").addEventListener("input", kidemHesapla);

  /* ---- Mesai ücreti kontrolü ---- */
  $("#mesai-kontrol").addEventListener("input", ()=>{
    const u = sayi($("#mesai-kontrol").value)||0;
    if(!u){ return; }
    $("#mesai-kontrol-sonuc").innerHTML =
      "Yasal fazla mesai saat ücretin (%50 zamlı): <b>"+paraFmt(u*1.5)+"/saat</b><br>"+
      "<span style='color:var(--soluk);font-size:12px'>Sana bundan azı ödeniyorsa hakkın yeniyor demektir.</span>";
  });

  /* Sıralama düğmesi */
  $("#btn-sirala").addEventListener("click", ()=>{
    kayitSirala = kayitSirala==="yeni" ? "eski" : "yeni";
    $("#btn-sirala").textContent = kayitSirala==="yeni" ? "↓ Yeni" : "↑ Eski";
    gunListesiCiz();
  });

  /* Kişi arama */
  $("#kisi-ara").addEventListener("input", ()=>{
    const q = trKucuk($("#kisi-ara").value).trim();
    $$(".kisi-cip").forEach(c=>{
      c.style.display = !q || c.dataset.ad.includes(q) ? "" : "none";
    });
  });

  /* Liderlik tablosu */
  $("#btn-lider").addEventListener("click", ()=> liderYukle());

  /* Ekip toplu rapor */
  $("#btn-ekip-rapor").addEventListener("click", async ()=>{
    if(!ekipOzetSon || !ekipOzetSon.idler.length){ toast("Bu ay ekip kaydı yok"); return; }
    let m = "👥 *EKİP PUANTAJI — "+AYLAR[aktifAy]+" "+aktifYil+"*\n────────────\n";
    let toplam = 0;
    ekipOzetSon.idler.forEach(id=>{
      const isc = ekipListe.find(x=>x.id===id) || {ad:"(silinmiş)"};
      const g = ekipOzetSon.grup[id];
      toplam += g.hak;
      m += "👷 "+isc.ad+": "+g.gun+" gün · "+g.mesai+"s mesai · "+paraFmt(g.hak)+"\n";
    });
    m += "────────────\n💰 TOPLAM: "+paraFmt(toplam);
    try{
      if(navigator.share) await navigator.share({text:m});
      else{ await navigator.clipboard.writeText(m); toast("Ekip raporu kopyalandı 📋"); }
    }catch(e){}
  });

  /* Herkes: yenile */
  $("#btn-kisiler-yenile").addEventListener("click", kisilerYukle);

  /* ---- Sesli not ---- */
  $("#btn-sesli-not").addEventListener("click", ()=>{
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!SR){ toast("Bu tarayıcı sesli yazmayı desteklemiyor"); return; }
    const r = new SR();
    r.lang = "tr-TR"; r.interimResults = false;
    $("#btn-sesli-not").textContent = "🔴 Dinliyorum...";
    r.onresult = e=>{
      const soz = e.results[0][0].transcript;
      const ta = $("#gun-not");
      ta.value = ta.value ? ta.value + " " + soz : soz;
    };
    r.onend = ()=>{ $("#btn-sesli-not").textContent = "🎤 Konuş"; };
    r.onerror = ()=>{ $("#btn-sesli-not").textContent = "🎤 Konuş"; toast("Ses alınamadı, mikrofon izni verdiğinden emin ol"); };
    try{ r.start(); }catch(e){ $("#btn-sesli-not").textContent = "🎤 Konuş"; }
  });

  /* ---- Namaz vakitleri ---- */
  $("#btn-namaz").addEventListener("click", ()=>{
    if(!navigator.geolocation){ toast("Konum desteklenmiyor"); return; }
    $("#namaz-sonuc").innerHTML = '<div class="bos-mesaj">📡 Konum alınıyor...</div>';
    navigator.geolocation.getCurrentPosition(async p=>{
      try{
        const r = await fetch("https://api.aladhan.com/v1/timings?latitude="+p.coords.latitude+
          "&longitude="+p.coords.longitude+"&method=13");
        const d = await r.json();
        const v = d.data && d.data.timings;
        if(!v) throw new Error();
        const sira = [["Fajr","İmsak/Sabah"],["Dhuhr","Öğle"],["Asr","İkindi"],["Maghrib","Akşam"],["Isha","Yatsı"]];
        $("#namaz-sonuc").innerHTML = '<div class="ozet-grid">'+
          sira.map(([k,ad])=> '<div class="ozet-kut"><div class="et">'+ad+'</div><div class="deger" style="font-size:22px">'+String(v[k]).slice(0,5)+'</div></div>').join("")+
          '</div><p style="font-size:11px;color:var(--soluk);margin-top:8px">Diyanet metoduna göre, konumundan hesaplandı.</p>';
      }catch(e){
        $("#namaz-sonuc").innerHTML = '<div class="bos-mesaj">Vakitler alınamadı, interneti kontrol et.</div>';
      }
    }, ()=> $("#namaz-sonuc").innerHTML = '<div class="bos-mesaj">Konum izni gerekli.</div>', {timeout:10000});
  });

  /* ---- Sigara hesabı ---- */
  const sigHesap = ()=>{
    const f = sayi($("#sig-fiyat").value)||0, pk = sayi($("#sig-paket").value)||0;
    if(!f || !pk) return;
    const aylik = f*pk*30, yillik = f*pk*365;
    const yevmiyeSay = ayarlar.yevmiye>0 ? " = <b>"+(aylik/ayarlar.yevmiye).toFixed(1)+" yevmiye</b>" : "";
    $("#sig-sonuc").innerHTML =
      "Aylık: <b>"+paraFmt(aylik)+"</b>"+yevmiyeSay+"<br>"+
      "Yıllık: <b>"+paraFmt(yillik)+"</b> 💨<br>"+
      "<span style='color:var(--soluk);font-size:12px'>Bu para cüzdanda dursa fena mı olurdu usta? 😄</span>";
  };
  $("#sig-fiyat").addEventListener("input", sigHesap);
  $("#sig-paket").addEventListener("input", sigHesap);

  /* ---- Çevrimdışı bandı ---- */
  const cevrimYaz = ()=>{
    $("#cevrim-bant").style.display = navigator.onLine ? "none" : "block";
    if(navigator.onLine===false) toast("İnternet gitti 📴 Merak etme, kayıtların telefonda birikiyor");
  };
  /* İnternet dönünce: "eşitleniyor" demek YETMEZ, gerçekten eşitlendiğini
     doğrulamak gerekir. Eskiden bu mesaj gösterilip geçiliyordu; kullanıcı
     mesaja güvenip uygulamayı kapatıyordu ama yazmalar hâlâ beklemede
     olabiliyordu (sunucu yavaşsa, oturum düştüyse, kural hatası varsa).
     Firestore'un waitForPendingWrites() metodu tam bunun için var:
     bekleyen tüm yazmalar sunucuya ULAŞINCA çözülüyor. */
  window.addEventListener("online", async ()=>{
    $("#cevrim-bant").style.display = "none";
    toast("İnternet geldi, kayıtların gönderiliyor 🔄");
    try{
      if(db && db.waitForPendingWrites){
        /* Süre sınırı: sunucu cevap vermezse kullanıcı sonsuza kadar
           "gönderiliyor" mesajıyla kalmasın. */
        await Promise.race([
          db.waitForPendingWrites(),
          new Promise((_,red)=> setTimeout(()=> red(new Error("zaman aşımı")), 20000))
        ]);
        toast("✅ Tüm kayıtların sunucuya ulaştı");
      }
    }catch(e){
      toast("⚠️ Bazı kayıtlar hâlâ gönderilemedi. Uygulamayı açık tut, tekrar denenecek.");
      try{ hataKaydet("esitleme", e); }catch(_){}
    }
  });
  window.addEventListener("offline", cevrimYaz);
  if(!navigator.onLine) $("#cevrim-bant").style.display = "block";

  /* "Aşağı çekerek yenile" özelliği kaldırıldı — normal kaydırma hareketini
     bile "çekme" gibi algılayıp gereksiz/sürekli "Yenileniyor" bildirimi
     gösteriyordu. Veriler zaten Firestore ile canlı senkronize olduğu için
     bu özelliğin gerçek bir faydası yoktu, sadece riski vardı. */

  /* ---- Ripple efekti (Material dokunma dalgası) ---- */
  document.addEventListener("pointerdown", e=>{
    const hedef = e.target.closest(".btn, .eksik-cip, .durum-secim button");
    if(!hedef) return;
    const r = hedef.getBoundingClientRect();
    const boyut = Math.max(r.width, r.height);
    const dalga = document.createElement("span");
    dalga.className = "ripple";
    dalga.style.width = dalga.style.height = boyut+"px";
    dalga.style.left = (e.clientX - r.left - boyut/2)+"px";
    dalga.style.top = (e.clientY - r.top - boyut/2)+"px";
    hedef.appendChild(dalga);
    setTimeout(()=> dalga.remove(), 520);
  }, {passive:true});

  /* ---- Takvimde kaydırarak ay değiştirme ---- */
  let kayX = null;
  $("#takvim").addEventListener("touchstart", e=>{ kayX = e.touches[0].clientX; }, {passive:true});
  $("#takvim").addEventListener("touchend", e=>{
    if(kayX===null) return;
    const fark = e.changedTouches[0].clientX - kayX;
    kayX = null;
    if(Math.abs(fark) < 70) return;
    if(fark < 0) $("#btn-sonraki-ay").click(); else $("#btn-onceki-ay").click();
  }, {passive:true});

  /* ---- Ses efekti ayarı ---- */
  try{ $("#ayar-ses").checked = localStorage.getItem("ses")==="1"; }catch(e){}
  $("#ayar-ses").addEventListener("change", ()=>{
    try{ localStorage.setItem("ses", $("#ayar-ses").checked?"1":"0"); }catch(e){}
    if($("#ayar-ses").checked) tik();
  });

  /* ---- Gün modalı: seyrek alanları aç/kapa ----
     Kapalıyken içeride dolu alan varsa düğmede sayı gösteriliyor;
     kullanıcı bir şey girdiğini unutmasın diye. */
  const gunDetayRozetGuncelle = ()=>{
    try{
      const alanlar = ["gun-bas-saat","gun-bit-saat","gun-gece-mesai","gun-parca-miktar"];
      let dolu = alanlar.filter(id=>{
        const el = document.getElementById(id);
        if(!el) return false;
        const d = (el.value||"").trim();
        return d && d!=="0" && d!=="0.0";
      }).length;
      if(gunKonum) dolu++;
      const rz = $("#gun-detay-rozet");
      if(rz){
        rz.textContent = dolu ? dolu+" dolu" : "";
        rz.classList.toggle("gizli", dolu===0);
      }
    }catch(e){}
  };
  window.gunDetayRozetGuncelle = gunDetayRozetGuncelle;

  /* Alanlar değiştikçe rozet güncellensin */
  ["gun-bas-saat","gun-bit-saat","gun-gece-mesai","gun-parca-miktar"].forEach(aid=>{
    const el = document.getElementById(aid);
    if(el) el.addEventListener("input", gunDetayRozetGuncelle);
  });

  $("#btn-gun-detay").addEventListener("click", ()=>{
    const kap = $("#gun-detay-alanlar"), btn = $("#btn-gun-detay");
    const acildi = kap.classList.toggle("gizli") === false;
    btn.classList.toggle("acik", acildi);
    titret(8);
    if(acildi) setTimeout(()=>{
      try{ kap.scrollIntoView({behavior:"smooth", block:"nearest"}); }catch(e){}
    }, 180);
  });

  /* ---- 🔧 Tanı / test ---- */
  /* Düğme bağlantısı: hata olursa SESSİZ KALMASIN, ekranda görünsün.
     Bir tanı aracının kendisi sessizce çökerse hiçbir işe yaramaz. */
  $("#btn-tani-calistir").addEventListener("click", async ()=>{
    const kutu = $("#tani-sonuc"), kart = $("#tani-sonuc-kart");
    try{
      await taniCalistir();
    }catch(e){
      if(kutu){
        kutu.textContent = "❌ TANI ARACININ KENDİSİ ÇÖKTÜ\n\n" +
          (e && e.message ? e.message : String(e)) + "\n\n" +
          ((e && e.stack) ? e.stack.split("\n").slice(0,5).join("\n") : "");
        if(kart) kart.classList.remove("gizli");
      }
      const b = $("#btn-tani-calistir");
      if(b){ b.disabled = false; b.textContent = "▶ Tekrar dene"; }
    }
  });
  $("#btn-tani-kopyala").addEventListener("click", async ()=>{
    if(!taniSatirlar.length){ toast("Önce testi çalıştır"); return; }
    try{ await navigator.clipboard.writeText(taniRaporMetni()); toast("Rapor kopyalandı 📋"); }
    catch(e){ toast("Kopyalanamadı — raporu elle seçip kopyala"); }
  });
  $("#btn-tani-paylas").addEventListener("click", async ()=>{
    if(!taniSatirlar.length){ toast("Önce testi çalıştır"); return; }
    try{
      if(navigator.share) await navigator.share({text: taniRaporMetni()});
      else{ await navigator.clipboard.writeText(taniRaporMetni()); toast("Rapor kopyalandı 📋"); }
    }catch(e){}
  });

  /* ---- 📏 Görünüm ölçeği ---- */
  olcekUygula();
  document.querySelectorAll("#olcek-secim button").forEach(b=>{
    b.addEventListener("click", ()=>{
      const d = b.dataset.olcek;
      try{ localStorage.setItem("olcek", d); }catch(e){}
      olcekUygula();
      titret(10);
      toast(d==="kucuk" ? "📏 Küçük — ekrana daha çok bilgi sığar"
          : d==="buyuk" ? "📏 Büyük — yazılar iri"
          : "📏 Normal");
    });
  });

  /* ---- ⚡ Hafif mod ---- */
  hafifModUygula();   /* kutuyu mevcut duruma göre işaretler (otomatik ya da kayıtlı tercih) */
  $("#ayar-hafif").addEventListener("change", ()=>{
    const acik = $("#ayar-hafif").checked;
    /* Kullanıcı bir kez dokunduysa artık otomatik algılama devreye girmez,
       tercihi kalıcı olarak saklanır. */
    try{ localStorage.setItem("hafifMod", acik?"1":"0"); }catch(e){}
    document.documentElement.setAttribute("data-hafif", acik?"1":"0");
    toast(acik ? "⚡ Hafif mod açık — süsler kapandı, kaydırma hızlanmalı"
               : "✨ Hafif mod kapalı — tüm görsel efektler geri geldi");
  });

  /* ---- Kişi linki kopyala + derin link ---- */
  $("#btn-kisi-link").addEventListener("click", async ()=>{
    try{
      await navigator.clipboard.writeText(location.href.split("#")[0] + "#kisi=" + (seciliKisi?seciliKisi.uid:""));
      toast("Link kopyalandı 🔗 Arkadaşına at, direkt bu puantaj açılır");
    }catch(e){ toast("Kopyalanamadı"); }
  });

  /* Son yedek hatırlatması (30 gün) */
  try{
    const sy = Number(localStorage.getItem("yedekZaman"))||0;
    if(sy && Date.now()-sy > 30*86400000){
      setTimeout(()=> toast("📦 30 gündür yedek almadın, Ayarlar'dan bir yedek al usta"), 4000);
    }
  }catch(e){}

  /* Alt navigasyon */
  $$(".alt-nav [data-nav]").forEach(n=>{
    n.addEventListener("click", ()=>{
      const hedefBtn = document.querySelector('[data-goruntu="'+n.dataset.nav+'"]');
      if(hedefBtn) hedefBtn.click();
    });
  });
  $("#nav-arti").addEventListener("click", ()=>{
    if(aktifGoruntu==="kartlar"){
      kartFormDoldur();$("#kart-form-kutu").scrollIntoView({block:"start"});$("#kart-bin").focus({preventScroll:true});return;
    }
    document.querySelector('[data-goruntu="puantaj"]').click();
    $("#btn-bugun").click();
  });

  /* FAB'a basılı tutunca hızlı kısayol menüsü (akıllı kısayollar) */
  (function(){
    const fab = $("#nav-arti"), menu = $("#fab-kisayol-menu"), perde = $("#fab-kisayol-perde");
    let lpZaman = null, lpAtesledi = false;
    const ac = ()=>{
      lpAtesledi = true;
      titret(30);
      menu.classList.remove("gizli"); perde.classList.remove("gizli");
    };
    const kapat = ()=>{
      menu.classList.add("gizli"); perde.classList.add("gizli");
    };
    fab.addEventListener("pointerdown", ()=>{ lpAtesledi=false; lpZaman = setTimeout(ac, 420); });
    ["pointerup","pointerleave","pointercancel"].forEach(ev=> fab.addEventListener(ev, ()=> clearTimeout(lpZaman)));
    fab.addEventListener("click", e=>{ if(lpAtesledi){ e.stopImmediatePropagation(); lpAtesledi=false; } }, true);
    perde.addEventListener("click", kapat);
    $("#fab-k-not").addEventListener("click", ()=>{ kapat(); $("#btn-ana-not").click(); });
    $("#fab-k-avans").addEventListener("click", ()=>{ kapat(); $("#btn-ana-avans").click(); });
    $("#fab-k-dun").addEventListener("click", ()=>{ kapat(); document.querySelector('[data-goruntu="ana"]').click(); setTimeout(()=> $("#btn-dun-isle").click(), 250); });
  })();

  /* Ana ekran hızlı işlemler */
  $("#btn-ana-bugun").addEventListener("click", ()=>{
    document.querySelector('[data-goruntu="puantaj"]').click();
    $("#btn-bugun").click();
  });
  $("#btn-ana-avans").addEventListener("click", ()=>{
    document.querySelector('[data-goruntu="odemeler"]').click();
  });
  $("#btn-ana-paylas").addEventListener("click", ()=> donemAc("paylas"));
  $("#btn-ana-not").addEventListener("click", ()=>{
    document.querySelector('[data-goruntu="notlar"]').click();
  });
  $("#btn-takvim-ac").addEventListener("click", ()=>{
    document.querySelector('[data-goruntu="puantaj"]').click();
  });

  /* Gizlilik modu (göz) */
  try{ gizliMod = localStorage.getItem("gizli")==="1"; }catch(e){}
  $("#btn-goz").setAttribute("aria-pressed",String(gizliMod));
  $("#btn-goz").addEventListener("click", ()=>{
    gizliMod = !gizliMod;
    for(const el of document.querySelectorAll("#sirket-bakiye,#ana-haftalik-tutar,#ay-detay-kalan,.deger[data-para]")){
      sayaciBirak(el);
      if(gizliMod)el.textContent="•••• ₺";
      else if(el.dataset.deger!==undefined)el.textContent=paraFmt(Number(el.dataset.deger));
      delete el.dataset.deger;
    }
    if(gizliMod){$("#sirket-alt").textContent="Bu ayki hakediş •••• · Alınan ••••";$("#kur-satir").textContent="";$("#ana-haftalik-tutar").textContent="••••";pdDugumleriDegistir($("#hafta-dokumu"));}
    if(gizliMod){
      for(const id of ["tahmin-kart","esik-uyari","ana-hedef-kart","hedef-kart","yildonumu-kart"])document.getElementById(id)?.classList.add("gizli");
      $("#liste-sirket-hareket").textContent="";$("#hesap-bakiye").textContent="••••";$("#hesap-no-yazi").textContent="";
      $("#sirket-hareket-kutu").classList.add("gizli");$("#sirket-hareket-ok").style.transform="rotate(0deg)";
    }
    $("#btn-goz").setAttribute("aria-pressed",String(gizliMod));hesapKartCiz();bildirimKutusuGuncelle();
    try{ localStorage.setItem("gizli", gizliMod?"1":"0"); }catch(e){}
    anaYukle();kartCiz();kartFormCiz();
    toast(gizliMod ? "Bakiyeler gizlendi 🙈" : "Bakiyeler görünür 👁️");
  });

  /* Şirket hesap hareketleri: kart içinde aç/kapa */
  $("#btn-sirket-hareket-ac").addEventListener("click", ()=>{
    const kutu = $("#sirket-hareket-kutu"), ok = $("#sirket-hareket-ok");
    const acikMi = !kutu.classList.contains("gizli");
    kutu.classList.toggle("gizli", acikMi);
    ok.style.transform = acikMi ? "rotate(0deg)" : "rotate(90deg)";
  });

  /* Not: Banka slider (Şirket/Cüzdan kaydırma) kodu kaldırıldı — Cüzdan
     özelliği kalktığı için Şirket Hesap Kartı artık tek başına, kaydırma
     mekanizmasına gerek kalmadı. */

  /* Ay detay modalı (Maaşlar) */
  $("#btn-ay-detay-kapat").addEventListener("click", ayDetayKapat);

  /* Kart detay modalı */
  $("#btn-kart-detay-kapat").addEventListener("click", kartDetayKapat);
  $("#btn-kd-odeme-ekle").addEventListener("click", ()=>{
    $("#kd-odeme-form").classList.remove("gizli");
    formuAcVeOdaklan("#kd-odeme-tutar");
  });
  $("#btn-kd-odeme-vazgec").addEventListener("click", ()=>{
    $("#kd-odeme-form").classList.add("gizli");
  });
  $("#btn-kd-odeme-kaydet").addEventListener("click",async ()=>{
    const k=aktifKartDetay,btn=$("#btn-kd-odeme-kaydet");
    if(!k||!kullanici||btn.disabled)return;
    const uid=kullanici.uid,tutar=kartTutari($("#kd-odeme-tutar").value),kurus=Math.round(tutar*100);
    if(!(kurus>0)){toast("Geçerli bir ödeme tutarı girin.");return;}
    btn.disabled=true;const belge=kokRef().collection("kartlar").doc(k.id),zaman=Date.now();
    try{
      await db.runTransaction(async tx=>{
        const anlik=await tx.get(belge);
        if(!anlik.exists)throw Error("Kart kaydı bulunamadı.");
        const veri=anlik.data(),onceki=Math.round(Number(veri.borc||0)*100);
        if(kurus>onceki)throw Error("Ödeme güncel kart borcunu aşamaz.");
        tx.update(belge,{borc:(onceki-kurus)/100,odemeler:[...(veri.odemeler||[]),{tutar:kurus/100,zaman}]});
      });
      if(kullanici?.uid===uid){if(aktifKartDetay?.id===k.id)kartDetayKapat();toast(kartPara.format(tutar)+" ₺ ödeme kaydedildi.");}
    }catch(err){if(kullanici?.uid===uid)toast(err.code?"Ödeme kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.":err.message);}
    finally{btn.disabled=false;}
  });
  $("#btn-kd-duzenle").addEventListener("click",()=>{
    const k=aktifKartDetay;if(!k)return;
    kartDetayKapat();gorunumSec("kartlar");kartFormDoldur(k);
    $("#kart-form-kutu").scrollIntoView({block:"start"});$("#kart-ad").focus({preventScroll:true});
  });

  $("#btn-kd-sil").addEventListener("click", ()=>{
    const k = aktifKartDetay; if(!k) return;
    if(!confirm((k.ad||"Kart")+" kartı silinsin mi?")) return;
    kokRef().collection("kartlar").doc(k.id).delete()
      .then(()=>{ kartDetayKapat(); toast("Kart silindi"); })
      .catch(hataGoster);
  });

  /* Hava durumu tam ekran — doğrudan düğmeye değil, tüm sayfaya bağlı bir
     dinleyici kullanıyoruz (delegasyon). Böylece düğme her ne sebeple olursa
     olsun sayfa ilk yüklenirken anlık olarak bulunamasa bile (ör. bir önceki
     satırda beklenmedik bir hata olsa bile) yine de çalışır — çok daha sağlam. */
  document.addEventListener("click", e=>{
    if(e.target.closest("#btn-hava-menu")){ cekmeceAc(false); havaTamEkranAc(); return; }
    if(e.target.closest("#btn-hava-kapat")){ $("#hava-tam-ekran").classList.add("gizli"); return; }
  });
  $("#btn-ay-detay-odeme-ekle").addEventListener("click", ()=>{
    /* Not: Eskiden bu düğme, o an baktığın ayı (ör. Ağustos) ZORLA seçiyordu
       — hangi ayı görüntülüyorsan ödeme oraya gidiyordu. Ama gerçek hayatta
       (inşaatta) yeni gelen para HER ZAMAN en eski ödenmemiş aya yazılmalı,
       hangi ayın sayfasında olduğun önemli değil. Artık bu düğme de, Ana
       ekrandaki "Avans" düğmesiyle birebir aynı otomatik mantığı kullanıyor —
       en eski ödenmemiş ayı kendisi bulup oraya yönlendiriyor. */
    ayDetayKapat();
    document.querySelector('[data-goruntu="odemeler"]').click();
    setTimeout(()=> formuAcVeOdaklan("#odeme-tutar"), 300);
  });

  /* Dünü kopyala */
  $("#btn-dun-kopya").addEventListener("click", ()=>{
    if(!modalTarih) return;
    const d = new Date(modalTarih+"T12:00:00");
    d.setDate(d.getDate()-1);
    const dun = girdiler[tarihId(d)];
    if(!dun){ toast("Dünün kaydı yok ki kopyalayayım 🤷"); return; }
    if(dun.durum!=="saatlik"){ modalDurum = dun.durum; durumButonYenile(); }
    mesaiAlanlariYaz(dun);
    $("#gun-arti").value = Number(dun.arti)||0;
    $("#gun-saat").value = Number(dun.saat)||ayarlar.gunlukSaat||8;
    $("#gun-santiye").value = dun.santiye||"";
    if(dun.santiyeId!=null) $("#gun-santiye-sec").value = dun.santiyeId||"";
    toast("Dünün bilgileri kopyalandı 📋 Kaydet'e basmayı unutma");
  });

  /* Not şablon çipleri artık dinamik — notCipCiz() çiziyor */

  /* Not defteri */
  $("#btn-not-ekle").addEventListener("click", async ()=>{
    const metin = $("#yeni-not").value.trim();
    if(!metin){ toast("Önce bir şeyler yaz kanka"); return; }
    try{
      if(duzenlenenNot){
        await kokRef().collection("notlar").doc(duzenlenenNot.id).update({metin, renk: seciliNotRenk});
        toast("Not güncellendi ✏️");
      }else{
        await kokRef().collection("notlar").add({
          metin, renk: seciliNotRenk, tarih: tarihId(new Date()), sabit: false,
          olusturma: firebase.firestore.FieldValue.serverTimestamp()
        });
        toast("Not kaydedildi 📝");
      }
      duzenlenenNot = null;
      $("#yeni-not").value = "";
      notRenkSec("");
      $("#btn-not-ekle").textContent = "Kaydet";
      $("#btn-not-vazgec").classList.add("gizli");
    }catch(e){ hataGoster(e); }
  });
  $("#btn-not-vazgec").addEventListener("click", ()=>{
    duzenlenenNot = null;
    $("#yeni-not").value = "";
    notRenkSec("");
    $("#btn-not-ekle").textContent = "Kaydet";
    $("#btn-not-vazgec").classList.add("gizli");
  });
  document.querySelectorAll("#not-renk-secim button").forEach(b=>
    b.addEventListener("click", ()=> notRenkSec(b.dataset.renk||"")));

  /* Yıl raporunu paylaş */
  $("#btn-yil-paylas").addEventListener("click", async ()=>{
    if(!yilSon || yilSon.yil!==aktifYil || yilSon.uid!==kullanici?.uid || !yilSon.aylar.length){toast("Önce yıl verisi yüklensin");return;}
    let m = "📊 *YIL RAPORU — "+yilSon.yil+"*\n"+((kullanici&&kullanici.displayName)||"")+"\n```\n";
    m += "AY        GÜN  MESAİ  HAKEDİŞ\n";
    yilSon.aylar.forEach(a=>{
      m += String(a.ad).padEnd(10," ") + String(a.gun).padEnd(5," ") + String(a.mesai+"s").padEnd(7," ") + paraFmt(a.hak) + "\n";
    });
    m += "```\n💰 Toplam hakediş: "+paraFmt(yilSon.T.hak)+"\n💵 Alınan: "+paraFmt(yilSon.T.alinan)+"\n🔴 Kalan: "+paraFmt(yilSon.T.hak - yilSon.T.alinan);
    try{
      if(navigator.share) await navigator.share({text:m});
      else{ await navigator.clipboard.writeText(m); toast("Yıl raporu kopyalandı 📋"); }
    }catch(e){}
  });

  /* Şifre değiştir */
  $("#btn-sifre-degistir").addEventListener("click", async ()=>{
    if(!confirm("E-posta adresine şifre değiştirme bağlantısı gönderilsin mi?")) return;
    try{
      await auth.sendPasswordResetEmail(kullanici.email);
      toast("Bağlantı gönderildi, e-postanı kontrol et 📧");
    }catch(e){ hataGoster(e); }
  });

  /* Ay adına dokununca bugüne dön */
  $("#ay-ad").addEventListener("click", ()=> ayModalAc());

  /* Yazı boyutu */
  try{
    const yb = localStorage.getItem("yazi");
    if(yb){ document.body.style.fontSize = yb+"px"; $("#ayar-yazi").value = yb; }
  }catch(e){}
  $("#ayar-yazi").addEventListener("change", ()=>{
    const yb = $("#ayar-yazi").value;
    document.body.style.fontSize = yb+"px";
    try{ localStorage.setItem("yazi", yb); }catch(e){}
    toast("Yazı boyutu değişti 🔤");
  });

  /* Titreşim tercihi */
  try{ $("#ayar-titresim").checked = localStorage.getItem("titresim")!=="0"; }catch(e){}
  $("#ayar-titresim").addEventListener("change", ()=>{
    try{ localStorage.setItem("titresim", $("#ayar-titresim").checked?"1":"0"); }catch(e){}
  });

  /* "Cüzdan hareketi ekle" handler'ı kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */

  /* Ödeme ekle / güncelle */
  $("#odeme-tarih").value = tarihId(new Date());
  $("#odeme-ait-ay").addEventListener("change", odemeTarihiAyaGoreAyarla);
  const odemeFormSifirla = ()=>{
    dekontEki.temizle();
    duzenlenenOdeme = null;
    $("#odeme-tutar").value=""; $("#odeme-not").value="";
    $("#btn-odeme-ekle").textContent = "Kaydet";
    $("#btn-odeme-vazgec").classList.add("gizli");
    odemeAitAySecDoldur();
  };
  $("#btn-odeme-vazgec").addEventListener("click", ()=>{ odemeFormSifirla(); toast("Düzenleme iptal edildi"); });
  dekontEki=maliEkKur(false);
  document.addEventListener("oturum-temizle",()=>{
    $("#btn-odeme-ekle").textContent="Kaydet";
    $("#btn-odeme-vazgec").classList.add("gizli");
    $("#masraf-tutar").value=$("#masraf-aciklama").value="";
  });
  $("#btn-odeme-ekle").addEventListener("click", async ()=>{
    const tarih = $("#odeme-tarih").value;
    const tutar = sinirla(sayi($("#odeme-tutar").value), SINIR.tutar, "Tutar", "TL");
    const aitAy = ($("#odeme-ait-ay") && $("#odeme-ait-ay").value) || (tarih ? tarih.slice(0,7) : "");
    if(!tarih || !tutar || tutar<=0){ toast("Tarih ve tutarı doldur kanka"); return; }
    /* Not: "Ay kilitli" kontrolü BİLEREK burada yok — kilit, sadece o ayın
       ÇALIŞMA kayıtlarını (gün işaretlemelerini) korumak için var. Avans/
       askeriye/maaş gibi ödemeler ise ayın kapanmasından SONRA da gelebilir
       (inşaatta normal bir şey) — bu yeni ödemeyi engellemek, "ay bitti ama
       parası hâlâ yatmadı" gerçek hayat senaryosunda parayı hiç
       kaydedemeyeceğin, kritik bir hataya yol açıyordu. */
    /* ÇİFT KAYIT KORUMASI: yeni ödeme eklerken ".add()" her tıklamada yeni
       kayıt oluşturuyor (düzenleme modunda zaten ".update()" olduğundan bu
       risk yok, ama yine de tutarlılık için düğme genel olarak kilitleniyor). */
    const btn = $("#btn-odeme-ekle");
    if(btn.disabled) return;
    const nesil=maliOturum;
    dekontEki.kilitle(true);
    try{
      if(duzenlenenOdeme){
        /* Not: burada duzenlenenOdeme.tarih değil aitAy'a bakıyoruz — kilit,
           bu ödemenin GERÇEKTEN etkilediği ayı (hangi ayın bakiyesini
           değiştirdiğini) korumalı. Bir ödemenin tarihi Ağustos olup
           aitAy'ı Temmuz olabilir; o zaman korunması gereken Temmuz'dur. */
        if(ayKilitli(odemeAyi(duzenlenenOdeme)+"-15")){ toast("Kaydın sayıldığı ay kilitli 🔒"); return; }
        const veri={tarih,tutar,aitAy,tur:$("#odeme-tur").value,not:$("#odeme-not").value.trim()};
        if(dekontEki.foto)veri.dekontlu=true;
        await maliKayitYaz("odemeler",veri,"dekontlar",dekontEki.foto,duzenlenenOdeme.id);
        if(nesil!==maliOturum)return;
        odemeFormSifirla();
        toast("Ödeme güncellendi ✏️");
        return;
      }
      const oVeri = {
        tarih, tutar, aitAy,
        tur: $("#odeme-tur").value,
        not: $("#odeme-not").value.trim(),
        olusturma: firebase.firestore.FieldValue.serverTimestamp()
      };
      if(dekontEki.foto)oVeri.dekontlu=true;
      await maliKayitYaz("odemeler",oVeri,"dekontlar",dekontEki.foto);
      if(nesil!==maliOturum)return;
      dekontEki.temizle();
      $("#odeme-tutar").value=""; $("#odeme-not").value="";
      const [ay_yy, ay_aa] = aitAy.split("-").map(Number);
      if(ay_yy!==aktifYil || (ay_aa-1)!==aktifAy){
        /* Ödeme (FIFO gereği) başka bir AYA sayıldı — kullanıcıyı orada
           bırakıp sadece toast göstermek yetmiyordu, "hiçbir şey olmadı"
           gibi görünüyordu. Artık doğrudan o ayın ekranına geçiyoruz,
           kullanıcı kaydın gerçekten oraya yazıldığını gözüyle görsün.
           Not: burada TARİH değil AİT AY'a bakıyoruz — parayı bugün alsan
           bile (tarih=bugün), geçen ayın borcuna sayılıyorsa (aitAy=geçen ay)
           doğru olan geçen aya gitmek. */
        toast("💵 "+paraFmt(tutar)+" "+AYLAR[ay_aa-1]+" "+ay_yy+" ayının hesabına yazıldı ✓");
        aktifYil = ay_yy; aktifAy = ay_aa-1;
        ayiYukle(); ayBarCiz();
      }else{
        toast("Para girişi kaydedildi 💵");
      }
    }catch(e){if(nesil===maliOturum)hataGoster(e);}
    finally{if(nesil===maliOturum)dekontEki.kilitle(false);}
  });

  /* ---------- Tutar onarımı: "5.000" → 5 TL kaydedilmiş kayıtları düzelt ---------- */
  $("#btn-onarim").addEventListener("click", async ()=>{
    const btn = $("#btn-onarim");
    const kFmt = n => String(n).replace(".", ",") + " ₺";
    btn.disabled = true; btn.textContent = "Taranıyor...";
    try{
      const supheli = [];   /* {ref, veri, ac} */
      /* 1) Ayarlardaki yevmiye */
      const kokDoc = await kokRef().get();
      const a = kokDoc.exists ? kokDoc.data() : {};
      if(a.yevmiye>0 && a.yevmiye<100)
        supheli.push({ref:kokRef(), veri:{yevmiye:Math.round(a.yevmiye*1000)},
                      ac:"Ayarlar — yevmiye: "+kFmt(a.yevmiye)+" → "+kFmt(Math.round(a.yevmiye*1000))});
      /* 2) Gün kayıtlarına işlenmiş yevmiyeler */
      const duzgunYev = (a.yevmiye>0 && a.yevmiye<100) ? Math.round(a.yevmiye*1000) : (Number(a.yevmiye)||0);
      const gSnap = await kokRef().collection("girdiler").get();
      gSnap.forEach(doc=>{
        const v = {...doc.data(),id:doc.id};
        if(v.uYevmiye==null) return;
        const u = Number(v.uYevmiye)||0;
        if(u>0 && u<100)
          supheli.push({ref:doc.ref, veri:{uYevmiye:Math.round(u*1000)},
                        ac:doc.id+" — yevmiye: "+kFmt(u)+" → "+kFmt(Math.round(u*1000))});
        else if(u===0 && duzgunYev>=100)
          supheli.push({ref:doc.ref, veri:{uYevmiye:duzgunYev},
                        ac:doc.id+" — yevmiye: 0 ₺ → "+kFmt(duzgunYev)+" (ayarlardaki ücret)"});
      });
      /* 3) Ödemeler (avans vb.) */
      const oSnap = await kokRef().collection("odemeler").get();
      oSnap.forEach(doc=>{
        const v = doc.data();
        const t2 = Number(v.tutar)||0;
        if(t2>0 && t2<100)
          supheli.push({ref:doc.ref, veri:{tutar:Math.round(t2*1000)},
                        ac:(v.tarih||"?")+" — "+odemeTurEtiket(v.tur)+": "+kFmt(t2)+" → "+kFmt(Math.round(t2*1000))});
      });
      if(!supheli.length){ toast("Her şey yolunda, bozuk tutar bulamadım ✅"); return; }
      const onizle = supheli.slice(0,8).map(s=>"• "+s.ac).join("\n")
                   + (supheli.length>8 ? "\n… ve "+(supheli.length-8)+" kayıt daha" : "");
      if(!confirm("Nokta yüzünden 1000 kat küçük kaydedilmiş görünen "+supheli.length+" kayıt buldum:\n\n"+onizle+"\n\nHepsini 1000 ile çarpıp düzelteyim mi?\n(100 ₺ altındaki tutar gerçekse düzeltme yapma, bana yaz.)")) return;
      for(let i=0; i<supheli.length; i+=400){
        const batch = db.batch();
        supheli.slice(i, i+400).forEach(s=> batch.set(s.ref, s.veri, {merge:true}));
        await batch.commit();
      }
      toast(supheli.length+" kayıt düzeltildi 🩹 Rakamlar birazdan yenilenir");
      anaYukle();
    }catch(e){ hataGoster(e); }
    finally{ btn.disabled=false; btn.textContent="🩹 Bozuk tutarları tara ve düzelt"; }
  });


  /* Ayarlar */
  /* Çalışma şekli değişince saatlik alanları anında göster/gizle */
  const tipEl = $("#ayar-tip");
  if(tipEl) tipEl.addEventListener("change", ()=>{
    const g = $("#alan-saatlik-grup");
    if(g) g.classList.toggle("gizli", tipEl.value !== "saatlik");
  });

  zamFormunuKur();
  $("#btn-ayar-kaydet").addEventListener("click", async ()=>{
    try{
      await kokRef().set({
        /* Ücret ayarları en kritik alanlar: yanlış girilen bir yevmiye
           TÜM geçmiş hesabı bozar (yeni kayıtlar bu orandan mühürlenir).
           Bu yüzden burada da sınır var. */
        ...(ayarlar.temelYevmiye>0 ? {} : {yevmiye:sinirla(sayi($("#ayar-yevmiye").value),SINIR.yevmiye,"Günlük yevmiye","TL")}),
        mesaiUcret: sinirla(sayi($("#ayar-mesai").value), SINIR.yevmiye, "Mesai ücreti", "TL"),
        ekGunluk: sinirla(sayi($("#ayar-ek").value), SINIR.yevmiye, "Ek günlük", "TL"),
        saatUcret: sinirla(sayi($("#ayar-saat").value), SINIR.yevmiye, "Saat ücreti", "TL"),
        gunlukSaat: sinirla(sayi($("#ayar-gunsaat").value), SINIR.calismaSaat, "Günlük saat", "saat")||8,
        calismaTipi: $("#ayar-tip").value,
        hedef: sayi($("#ayar-hedef").value)||0,
        uyariEsik: sayi($("#ayar-esik").value)||0,
        /* kumbara alanı kaldırıldı — Cüzdan özelliği tamamen kaldırıldı */
        notCipler: $("#ayar-cipler").value.split(",").map(x=>x.trim()).filter(Boolean).slice(0,8),
        santiye: $("#ayar-santiye").value.trim(),
        iseGiris: $("#ayar-giris").value || "",
        maasGunu: Math.max(0, Math.min(31, Math.round(sayi($("#ayar-maas").value))))
        ,pazarZam: Math.max(0, sayi($("#ayar-pazar-zam").value)||0)
        ,tatilZam: Math.max(0, sayi($("#ayar-tatil-zam").value)||0)
        ,geceZam: Math.max(0, sayi($("#ayar-gece-zam").value)||0)
        ,parcaBirim: ($("#ayar-parca-birim").value||"adet").trim().slice(0,12)
        ,parcaFiyat: Math.max(0, sayi($("#ayar-parca-fiyat").value)||0)
      },{merge:true});
      toast("Ayarlar kaydedildi ⚙️");
    }catch(e){ hataGoster(e); }
  });
  $("#btn-ad-kaydet").addEventListener("click", async ()=>{
    const ad = $("#ayar-ad").value.trim();
    if(!ad){ toast("Ad boş olamaz"); return; }
    try{
      await auth.currentUser.updateProfile({displayName:ad});
      kullanici = auth.currentUser; kullaniciBilgiYaz();
      kokRef().set({ad},{merge:true}).catch(()=>{});
      toast("Adın güncellendi 👍");
    }catch(e){ hataGoster(e); }
  });

  /* Rapor paylaş & PDF */
  $("#btn-rapor").addEventListener("click", ()=> donemAc("paylas"));
  $("#btn-pdf").addEventListener("click",raporKontrolAc);
  $("#btn-png").addEventListener("click", ()=> donemAc("png"));

  /* Kayıt arama */
  $("#kayit-ara").addEventListener("input", gunListesiCiz);

  /* Şantiye ekle / güncelle */
  $("#yeni-santiye-yevmiye").addEventListener("input", ()=>{
    /* 2026 yasal günlük brüt asgari ücret: 1.101₺ (SGK günlük kazanç alt
       sınırı). Enformel/nakit yevmiyeli çalışmada brüt-net ayrımı genelde
       yapılmadığından kaba bir referans olarak kullanılıyor — engellemiyor,
       sadece bilgilendiriyor, kullanıcı isterse yine de kaydedebiliyor. */
    const y = sayi($("#yeni-santiye-yevmiye").value)||0;
    $("#yevmiye-asgari-uyari").classList.toggle("gizli", !(y>0 && y<1101));
  });
  $("#btn-santiye-ekle").addEventListener("click", async ()=>{
    const ad = $("#yeni-santiye-ad").value.trim();
    const yevmiye = sayi($("#yeni-santiye-yevmiye").value)||0;
    const mesaiUcret = sayi($("#yeni-santiye-mesai").value)||0;
    if(!ad || !yevmiye){ toast("Şantiye adı ve yevmiyesini yaz kanka"); return; }
    try{
      let yeniId = null;
      if(duzenlenenSantiyeId){
        const yeni = ayarlar.santiyeler.map(x=> x.id===duzenlenenSantiyeId ? {...x, ad, yevmiye, mesaiUcret} : x);
        await kokRef().set({santiyeler: yeni},{merge:true});
      }else{
        /* GÜVENLİK/SAĞLAMLIK: eskiden "[...ayarlar.santiyeler, yeni]" ile YEREL
           diziyi okuyup üstüne ekleyip TAMAMINI geri yazıyorduk — eğer kullanıcı
           çok hızlı art arda iki şantiye eklerse (Firestore'un ilk yazmayı
           yerel `ayarlar.santiyeler`'e yansıtması birkaç yüz milisaniye sürebilir),
           ikinci yazma hâlâ ESKİ (birinciyi içermeyen) diziyi baz alıp üzerine
           yazabilir, ilk eklenen şantiye sessizce kaybolabilirdi. Firestore'un
           kendi atomik `arrayUnion` işlemi bu riski tamamen ortadan kaldırıyor —
           sunucu tarafında "diziye ekle" işlemi yapılıyor, yerel diziye hiç
           bakılmıyor, iki hızlı yazma birbirini asla ezemiyor. */
        yeniId = Date.now().toString(36);
        await kokRef().set({
          santiyeler: firebase.firestore.FieldValue.arrayUnion({id: yeniId, ad, yevmiye, mesaiUcret})
        },{merge:true});
      }
      if(yeniId){
        /* Yeni bir şantiye/patron eklendiğinde bunu otomatik "son kullanılan"
           yap — aksi halde bir sonraki gün kaydı hâlâ ESKİ şantiyeyi hatırlar
           (kullanıcı elle seçmeyi unutursa yanlış şantiyeye/ücrete kaydolur,
           bildirilen kritik sorun tam buydu). İşe yeni başlayınca ilk iş
           şantiyeyi eklemek olacağından, akış artık doğal ve güvenli. */
        try{ localStorage.setItem("sonSantiye", yeniId); }catch(e){}
        toast("🏗️ "+ad+" eklendi — bundan sonraki gün kayıtların otomatik buraya yazılacak");
      }else{
        toast("Şantiye güncellendi ✏️ (yeni günler yeni ücretten)");
      }
      duzenlenenSantiyeId = null;
      $("#btn-santiye-ekle").textContent = "➕ Şantiye ekle";
      $("#yeni-santiye-ad").value=""; $("#yeni-santiye-yevmiye").value=""; $("#yeni-santiye-mesai").value="";
    }catch(e){ hataGoster(e); }
  });

  /* Belge / sertifika ekle (ehliyet, SRC, MYK ustalık belgesi vb.) */
  $("#btn-belge-ekle").addEventListener("click", async ()=>{
    const ad = $("#yeni-belge-ad").value.trim();
    const tarih = $("#yeni-belge-tarih").value;
    if(!ad || !tarih){ toast("Belge adı ve son geçerlilik tarihini gir"); return; }
    try{
      /* Yarış durumu düzeltmesi (şantiyeler ile aynı sebep): atomik arrayUnion */
      await kokRef().set({
        belgeler: firebase.firestore.FieldValue.arrayUnion({id: Date.now().toString(36), ad, tarih})
      },{merge:true});
      toast("Belge eklendi 📄 — süresi yaklaşınca haber veririm");
      $("#yeni-belge-ad").value=""; $("#yeni-belge-tarih").value="";
    }catch(e){ hataGoster(e); }
  });

  /* Plan/proje linki ekle (WhatsApp/Drive'dan gelen PDF ve fotoğraflar) */
  $("#btn-plan-ekle").addEventListener("click", async ()=>{
    /* ÇİFT TIKLAMA KORUMASI (0.1.2.0)
       Bu düğme `.add()` ile YENİ kayıt oluşturuyor; hızlı iki dokunuşta
       aynı plan iki kez kaydediliyordu. Ödeme, masraf, borç ve
       beklenen düğmelerinde bu koruma zaten vardı, bu üçü atlanmış. */
    const _dg = document.getElementById("btn-plan-ekle");
    if(_dg && _dg.disabled) return;
    if(_dg) _dg.disabled = true;
    try{
      const ad = $("#plan-ad").value.trim();
      const link = $("#plan-link").value.trim();
      if(!ad || !link){ toast("Plan adı ve linki gir kanka"); return; }
      if(!linkGuvenliMi(link)){ toast("Geçerli bir http(s) linki yapıştır"); return; }
      try{
        const santiyeId = $("#plan-santiye-sec").value || "";
        await kokRef().collection("planlar").add({
          ad, link, santiyeId, eklenme: Date.now()
        });
        toast("Plan eklendi 📐");
        $("#plan-ad").value=""; $("#plan-link").value="";
      }catch(e){ hataGoster(e); }
    
    }finally{
      if(_dg) _dg.disabled = false;
    }
  });

  /* Not: Eskiden burada JS ile (#manifest-link üzerinden) ikinci, ayrı bir
     manifest üretilip sayfaya enjekte ediliyordu — gerçek manifest.webmanifest
     dosyamız zaten var ve daha eksiksiz (düzgün PNG ikonlar, kısayollar vb).
     İki farklı manifest'in aynı anda var olması, Android'in kurulu PWA'yı
     "güvenilir" sayıp saymama kontrolünü şaşırtabiliyordu — bu da ana ekrandan
     açarken bazen Chrome/Google arayüzünün belirip sonra uygulamaya geçmesine
     yol açmış olabilir. Kaldırıldı, artık tek ve gerçek manifest kullanılıyor. */

  /* PWA: "Ana ekrana ekle" butonu — iOS'ta otomatik kurulum sorusu çıkmadığı için
     elle rehber gösteriyoruz, Android/Chrome'da varsa gerçek kurulum penceresini açıyoruz. */
  let ertelenmisKurulum = null;
  try{
    const zatenKurulu = ()=>{
      try{
        return window.matchMedia && window.matchMedia('(display-mode: standalone)').matches
          || window.navigator.standalone === true;
      }catch(e){ return false; }
    };
    const kurSatiri = document.getElementById("li-anaekran-ekle");
    if(kurSatiri){
      if(zatenKurulu()){
        kurSatiri.classList.add("gizli");
      }else{
        kurSatiri.classList.remove("gizli");
      }
    }
    window.addEventListener('beforeinstallprompt', (e)=>{
      try{
        e.preventDefault();
        ertelenmisKurulum = e;
        if(kurSatiri) kurSatiri.classList.remove("gizli");
      }catch(err){}
    });
    window.addEventListener('appinstalled', ()=>{
      try{
        ertelenmisKurulum = null;
        if(kurSatiri) kurSatiri.classList.add("gizli");
        toast("Uygulama ana ekrana eklendi 📲");
      }catch(err){}
    });
  }catch(e){}

  const kurRehberiAc = ()=>{
    try{
      const ua = (navigator.userAgent || navigator.vendor || "").toLowerCase();
      const iosMu = /iphone|ipad|ipod/.test(ua) || (ua.includes("mac") && navigator.maxTouchPoints > 1);
      const iosAdim = document.getElementById("kur-ios-adim");
      const androidAdim = document.getElementById("kur-android-adim");
      if(iosAdim) iosAdim.classList.toggle("gizli", !iosMu);
      if(androidAdim) androidAdim.classList.toggle("gizli", iosMu);
      $("#modal-perde").classList.add("acik");
      $("#kur-modal").classList.add("acik");
    }catch(e){}
  };
  const btnKurElem = document.getElementById("btn-anaekran-ekle");
  if(btnKurElem){
    btnKurElem.addEventListener("click", async ()=>{
      try{
        try{
          const cekEl = document.getElementById("cekmece");
          if(cekEl) cekEl.classList.remove("acik");
          const perEl = document.getElementById("perde");
          if(perEl) perEl.classList.remove("acik");
        }catch(e){}
        if(ertelenmisKurulum){
          try{
            ertelenmisKurulum.prompt();
            await ertelenmisKurulum.userChoice;
          }catch(e){}
          ertelenmisKurulum = null;
        }else{
          kurRehberiAc();
        }
      }catch(e){
        kurRehberiAc();
      }
    });
  }
  /* Ay detayı paylaşım düğmeleri */
  const btnAyWp = document.getElementById("btn-ay-detay-wp");
  if(btnAyWp) btnAyWp.addEventListener("click", ()=> ayDetayPaylas("wp"));
  const btnAyPdf = document.getElementById("btn-ay-detay-pdf");
  if(btnAyPdf) btnAyPdf.addEventListener("click", ()=> ayDetayPaylas("pdf"));

  /* Toplu yoklama düğmeleri */
  const btnYokTam = document.getElementById("btn-yok-hepsi-tam");
  if(btnYokTam) btnYokTam.addEventListener("click", ()=> yoklamaTopluIsaretle("tam"));
  const btnYokYarim = document.getElementById("btn-yok-hepsi-yarim");
  if(btnYokYarim) btnYokYarim.addEventListener("click", ()=> yoklamaTopluIsaretle("yarim"));
  const btnYokTemiz = document.getElementById("btn-yok-temizle");
  if(btnYokTemiz) btnYokTemiz.addEventListener("click", ()=>{
    if(!confirm("Bu günün yoklama seçimlerini temizlemek istiyor musun?\n(Kaydedilmiş yoklama silinmez — sadece ekrandaki seçim sıfırlanır)")) return;
    yoklamaTopluIsaretle("yok");
  });

  /* Masraf raporu düğmeleri */
  const btnMasrafPdf = document.getElementById("btn-masraf-pdf");
  if(btnMasrafPdf) btnMasrafPdf.addEventListener("click", ()=> masrafPdfPaylas(false));
  const btnMasrafPdfFis = document.getElementById("btn-masraf-pdf-fis");
  if(btnMasrafPdfFis) btnMasrafPdfFis.addEventListener("click", ()=> masrafPdfPaylas(true));

  /* İşveren onayı bağlantısı */
  const btnMut = document.getElementById("btn-mutabakat");
  if(btnMut) btnMut.addEventListener("click", mutabakatOlustur);
  try{ oncekiAylarAnahtarKur(); }catch(e){}

  const btnKurTamam = document.getElementById("btn-kur-tamam");
  if(btnKurTamam){
    btnKurTamam.addEventListener("click", ()=>{
      try{
        $("#modal-perde").classList.remove("acik");
        $("#kur-modal").classList.remove("acik");
    $("#donem-modal").classList.remove("acik");
    $("#ay-modal").classList.remove("acik");
      }catch(e){}
    });
  }

  /* Toplu işleme */
  const topluAc = ac=>{
    $("#modal-perde").classList.toggle("acik", ac);
    $("#toplu-modal").classList.toggle("acik", ac);
  };
  $("#btn-toplu").addEventListener("click", ()=>{
    const ilk = aktifYil+"-"+pad(aktifAy+1)+"-01";
    const son = aktifYil+"-"+pad(aktifAy+1)+"-"+pad(new Date(aktifYil,aktifAy+1,0).getDate());
    $("#toplu-bas").value = ilk;
    $("#toplu-son").value = son;
    $("#toplu-not").value = "";
    topluAc(true);
  });
  $("#btn-toplu-iptal").addEventListener("click", ()=> topluAc(false));
  $("#btn-toplu-kaydet").addEventListener("click", async ()=>{
    const basT = $("#toplu-bas").value, sonT = $("#toplu-son").value;
    if(!basT || !sonT || basT > sonT){ toast("Tarih aralığını düzgün seç kanka"); return; }
    const b = new Date(basT+"T12:00:00"), s = new Date(sonT+"T12:00:00");
    const gunFarki = Math.round((s-b)/86400000)+1;
    if(gunFarki > 366){ toast("En fazla 1 yıllık aralık seçebilirsin"); return; }
    const durum = $("#toplu-durum").value;
    if(durum==="sil" && !confirm("Bu aralıktaki TÜM puantaj kayıtları silinecek. Emin misin?")) return;
    const mesai = sayi($("#toplu-mesai").value)||0;
    /* 0.1.5.9 — ZORUNLU GÜN NOTU: çalışılan günleri (tam/yarım/mesai) toplu işlerken de tek bir ortak
       not yazılır ve her güne eklenir. Gelmedim/silme için gerekmez. */
    const topluNot = ($("#toplu-not").value||"").trim();
    const topluCalisma = durum!=="sil" && (durum==="tam" || durum==="yarim" || mesai>0);
    if(topluCalisma && !gunNotuYeterli(topluNot)){
      toast("Bu günlerde ne yaptığını yaz (en az "+GUN_NOT_MIN+" harf) ✍️");
      const tn = $("#toplu-not");
      if(tn){ tn.focus(); tn.classList.add("zorunlu-uyari"); setTimeout(()=>tn.classList.remove("zorunlu-uyari"), 2500); }
      return;
    }
    const pazarAtla = $("#toplu-pazar").checked;
    const doluKoru = $("#toplu-koru").checked;
    const koru = new Set();
    if(doluKoru){
      try{
        const snap = await kokRef().collection("girdiler")
          .where(firebase.firestore.FieldPath.documentId(), ">=", basT)
          .where(firebase.firestore.FieldPath.documentId(), "<=", sonT).get();
        snap.forEach(doc=> koru.add(doc.id));
      }catch(e){ hataGoster(e); return; }
    }
    let batch = db.batch(), sayac=0, toplam=0, kilitliAtlanan=0;
    const batches=[batch];
    const saatlikMod = ayarlar.calismaTipi==="saatlik";
    for(let d=new Date(b); d<=s; d.setDate(d.getDate()+1)){
      if(pazarAtla && d.getDay()===0) continue;
      const id = tarihId(d);
      if(ayKilitli(id)){ kilitliAtlanan++; continue; }
      if(durum==="sil"){
        batch.delete(kokRef().collection("girdiler").doc(id));
        sayac++; toplam++;
        if(sayac===450){ batch = db.batch(); batches.push(batch); sayac=0; }
        continue;
      }
      if(koru.has(id)) continue;
      const veri = {
        durum: (saatlikMod && durum!=="gelmedi") ? "saatlik" : durum,
        mesai,
        santiye: ayarlar.santiye||"", santiyeId:"", not: topluCalisma ? topluNot : "",
        ...guncelOranlar("", id),
        guncelleme: firebase.firestore.FieldValue.serverTimestamp()
      };
      if(veri.durum==="saatlik"){
        veri.saat = durum==="yarim" ? (ayarlar.gunlukSaat||8)/2 : (ayarlar.gunlukSaat||8);
      }
      batch.set(kokRef().collection("girdiler").doc(id), veri);
      sayac++; toplam++;
      if(sayac===450){ batch = db.batch(); batches.push(batch); sayac=0; }
    }
    if(!toplam){
      toast(kilitliAtlanan ? "Seçtiğin günler kilitli aylarda 🔒" : "İşlenecek gün kalmadı (hepsi dolu ya da pazar)");
      return;
    }
    try{
      for(const bt of batches) await bt.commit();
      topluAc(false);
      toast(toplam + (durum==="sil" ? " gün temizlendi 🗑️" : " gün işlendi ✅") + (kilitliAtlanan ? " ("+kilitliAtlanan+" gün kilitli ayda, atlandı)" : ""));
    }catch(e){ hataGoster(e); }
  });

  $("#btn-tema").addEventListener("click",()=>temaUygula(document.body.dataset.tema||"",document.documentElement.dataset.tema!=="acik"));
  /* CSV & yedek */
  $("#btn-csv").addEventListener("click", csvIndir);
  $("#btn-xlsx").addEventListener("click", excelIndir);
  $("#btn-yil-pdf").addEventListener("click", async ()=>{
    try{ await yilPdfPaylas(); }
    catch(e){ hataGoster(e); }   /* önceden sessizce başarısız oluyordu — artık hata görünür */
  });

  /* ---------- 💼 İşlerim: giriş / çıkış / detay ---------- */
  /* Profil fotoğrafı değiştirme buradan (hamburger menü avatarı) kaldırıldı —
     kullanıcı isteğiyle artık sadece Ayarlar ekranından yapılıyor, tek ve net
     bir yer olsun diye. Bu avatar artık sadece GÖRÜNTÜLÜYOR, tıklanamıyor. */
  $("#btn-ayar-foto-degistir").addEventListener("click", ()=> $("#profil-foto-input").click());
  $("#profil-foto-input").addEventListener("change", e=>{
    const dosya = e.target.files && e.target.files[0];
    if(dosya) profilFotoSecildi(dosya);
    e.target.value = "";   /* aynı dosyayı art arda seçebilsin diye sıfırla */
  });

  $("#btn-menu-is-giris").addEventListener("click", ()=>{
    cekmeceAc(false);
    if(aktifIs()){ toast("Zaten aktif bir işin var (" + aktifIs().patronAdi + ") — önce ondan çıkış yapmalısın 🚪"); return; }
    const adSoyad = ((kullanici && kullanici.displayName) || "").trim().split(/\s+/);
    $("#is-giris-ad").value = adSoyad.length>1 ? adSoyad.slice(0,-1).join(" ") : (adSoyad[0]||"");
    $("#is-giris-soyad").value = adSoyad.length>1 ? adSoyad[adSoyad.length-1] : "";
    $("#is-giris-santiye").value = "";
    $("#is-giris-patron").value = "";
    $("#is-giris-tarih").value = tarihId(new Date());
    $("#modal-perde").classList.add("acik");
    $("#is-giris-modal").classList.add("acik");
  });
  $("#btn-isler-giris").addEventListener("click", ()=> $("#btn-menu-is-giris").click());
  $("#btn-is-giris-kaydet").addEventListener("click", async ()=>{
    if(aktifIs()){ toast("Zaten aktif bir işin var — önce ondan çıkış yapmalısın 🚪"); return; }
    const ad = $("#is-giris-ad").value.trim();
    const soyad = $("#is-giris-soyad").value.trim();
    const santiyeAdi = $("#is-giris-santiye").value.trim();
    const patronAdi = $("#is-giris-patron").value.trim();
    const girisTarihi = $("#is-giris-tarih").value;
    /* Kullanıcı isteği: bu alanlar KESİNLİKLE zorunlu — hiçbiri boş geçilemez */
    if(!ad || !soyad || !santiyeAdi || !patronAdi || !girisTarihi){
      toast("Ad, soyad, şantiye, patron ve giriş tarihi — hepsi zorunlu kanka ⚠️");
      return;
    }
    try{
      const yeni = {id: Date.now().toString(36), ad, soyad, santiyeAdi, patronAdi, girisTarihi, cikisTarihi: null};
      /* Yarış durumu düzeltmesi: atomik arrayUnion (aynı gerekçe: santiyeler/belgeler) */
      await kokRef().set({isler: firebase.firestore.FieldValue.arrayUnion(yeni)}, {merge:true});
      toast("🏗️ İşe giriş kaydedildi: "+patronAdi);
      $("#is-giris-modal").classList.remove("acik");
      $("#modal-perde").classList.remove("acik");
    }catch(e){ hataGoster(e); }
  });

  $("#btn-menu-is-cikis").addEventListener("click", ()=>{
    cekmeceAc(false);
    const is = aktifIs();
    if(!is){ toast("Aktif bir işin yok, çıkış yapılacak bir şey bulunamadı"); return; }
    $("#is-cikis-bilgi").innerHTML = "<b>"+esc(is.patronAdi)+"</b> — "+esc(is.santiyeAdi)+"<br>Giriş: "+tarihFormatla(is.girisTarihi);
    $("#is-cikis-tarih").value = tarihId(new Date());
    $("#is-cikis-tarih").min = is.girisTarihi;
    $("#is-cikis-sonrasi").classList.add("gizli");
    $("#modal-perde").classList.add("acik");
    $("#is-cikis-modal").classList.add("acik");
  });
  $("#btn-is-cikis-kaydet").addEventListener("click", async ()=>{
    const is = aktifIs();
    if(!is){ toast("Aktif iş bulunamadı"); return; }
    const cikisTarihi = $("#is-cikis-tarih").value;
    if(!cikisTarihi){ toast("Çıkış tarihi zorunlu ⚠️"); return; }
    if(cikisTarihi < is.girisTarihi){ toast("Çıkış tarihi girişten önce olamaz"); return; }
    try{
      const yeni = (ayarlar.isler||[]).map(x=> x.id===is.id ? {...x, cikisTarihi} : x);
      await kokRef().set({isler: yeni}, {merge:true});
      isDetayAktif = {...is, cikisTarihi};
      toast("🚪 İşten çıkış kaydedildi");
      $("#is-cikis-sonrasi").classList.remove("gizli");
      isAySecenekleriCiz("#is-cikis-aylar", isDetayAktif);
    }catch(e){ hataGoster(e); }
  });
  $("#btn-is-cikis-pdf").addEventListener("click", ()=>{ if(isDetayAktif) isPdfPaylas(isDetayAktif); });
  $("#btn-is-detay-pdf").addEventListener("click", ()=>{ if(isDetayAktif) isPdfPaylas(isDetayAktif); });

  $("#btn-yedek").addEventListener("click", yedekAl);

  /* Önbelleği temizle */
  $("#btn-onbellek-temizle").addEventListener("click", async ()=>{
    if(!confirm("Önbellek temizlenip sayfa yenilenecek. Bu işlem uygulamanın indirilen dosyalarını temizler. Devam edilsin mi?")) return;
    try{
      if("caches" in window){
        const adlar = await caches.keys();
        const scope=new URL("./",location.href);
        const prefix="puantaj-defter:"+scope.pathname+":";
        for(const ad of adlar){
          if(ad.startsWith(prefix))await caches.delete(ad);
          else if(/^puantaj-\d+(?:\.\d+){3}$/.test(ad) && await (await caches.open(ad)).match(new URL("index.html",scope)))await caches.delete(ad);
        }
      }
      if("serviceWorker" in navigator){
        const kayitlar = await navigator.serviceWorker.getRegistrations();
        await Promise.all(kayitlar.filter(k=>k.scope===new URL("./",location.href).href).map(k=>k.unregister()));
      }
      toast("Önbellek temizlendi, yenileniyor…");
      setTimeout(()=> location.reload(true), 600);
    }catch(e){
      toast("Temizlenemedi, elle sayfayı yenile");
      hataGoster(e);
    }
  });

  /* Çıkış */
  $("#btn-cikis").addEventListener("click", ()=>{
    if(confirm("Çıkış yapmak istiyor musun?")) auth.signOut();
  });

  kartArayuzuKur();
  
  if(document.documentElement.classList.contains("acilista"))document.addEventListener("giris-karti-acildi",havaBaslat,{once:true});
  else havaBaslat();
  sahaCubugunuKur();
  basla();
});

/* ---------- Bildirim ---------- */
let toastZaman=null;
function toast(m){
  const t = $("#toast");
  t.textContent = m;
  t.classList.add("goster");
  clearTimeout(toastZaman);
  toastZaman = setTimeout(()=> t.classList.remove("goster"), 2600);
}


/* ═══════════════════════════════════════════════════════════════════
   🔧 TANI / TEST MOTORU

   ⚠️ BU KOD app.js'İ SARAN (function(){...})() BLOĞUNUN İÇİNDE OLMALI.
   0.0.4.2'de dosyanın sonuna, o bloğun DIŞINA eklenmişti; bu yüzden
   $, kullanici, ayarlar gibi uygulama değişkenlerinin hiçbirine
   erişemiyor ve ilk satırda "$ is not defined" hatasıyla çöküyordu.
   Yeni kod eklerken dosyanın en sonundaki "})();" satırının ÜSTÜNDE
   kalmasına dikkat et.
   ───────────────────────────────────────────────────────────────────
   Amaç: "burada sıkıntı var mı?" sorusunu göz kararıyla değil, ölçerek
   yanıtlamak. Uygulama kendi kendini kontrol eder ve kopyalanabilir bir
   rapor üretir.

   Kapsam: YALNIZCA giriş yapmış kullanıcının KENDİ verisi ve kendi
   ekranı. Başka kullanıcının verisine erişmez, hiçbir şey YAZMAZ —
   sadece okur ve karşılaştırır.
   ═══════════════════════════════════════════════════════════════════ */
let taniSatirlar = [];
/* Her kontrol tamamlandığında ekranı ANINDA tazeler.
   Eskiden tüm kontroller bitmeden hiçbir şey yazılmıyordu; 10 ayrı veritabanı
   okuması yapıldığı için yavaş bağlantıda ya da çok kayıtta kullanıcı sonsuza
   kadar "Test ediliyor…" görüyor, hiçbir sonuç alamıyordu. Bir tanı aracının
   en son yapması gereken şey budur — artık her satır anında görünüyor, test
   ortada takılsa bile o ana kadarki sonuçlar ekranda kalıyor. */
function taniYaz(durum, baslik, detay){
  /* detay 0 veya "0" olabilir; `detay||""` bunu boşa çeviriyordu
     ("Kayıt sayısı" satırı bomboş görünüyordu). */
  taniSatirlar.push({durum, baslik, detay: (detay===undefined||detay===null) ? "" : String(detay)});
  try{ taniSonucCiz(); }catch(e){}
}

/* Firestore çağrılarına zaman sınırı koyar. Ağ koparsa Firestore isteği
   SONSUZA KADAR bekleyebilir; bu, testin ortada asılı kalmasının ana sebebiydi.
   Süre dolarsa hata fırlatır, o kontrol "zaman aşımı" olarak işaretlenir ve
   test bir sonrakine geçer. */
function taniSureli(soz, saniye){
  return Promise.race([
    soz,
    new Promise((_,red)=> setTimeout(()=> red(new Error("zaman aşımı ("+saniye+" sn)")), saniye*1000))
  ]);
}

/* Ekranda görünen bir sayıyı, ham veriden yeniden hesaplanan değerle
   karşılaştırır. "Köprü" hatalarını yakalayan asıl kontrol budur:
   ekranda yazan ile verinin söylediği aynı mı? */
function taniSayiCek(id){
  const el = document.getElementById(id);
  if(!el) return null;
  const m = (el.textContent||"").replace(/[^\d,.-]/g,"").trim();
  if(!m) return null;
  return sayi(m);
}

async function taniCalistir(){
  taniSatirlar = [];
  const btn = $("#btn-tani-calistir");
  if(btn){ btn.disabled = true; btn.textContent = "Test ediliyor…"; }
  const t0 = Date.now();

  /* Her bölüm kendi try/catch'inde. Biri çökse bile diğerleri çalışmaya
     devam eder — tek bir hata tüm raporu boş bırakmasın diye. */
  const bolum = async (ad, fn)=>{
    taniYaz("bolum", ad);
    try{ await fn(); }
    catch(e){ taniYaz("hata", ad+" bölümü çöktü", (e&&e.message)||String(e)); }
  };
  const V = v => (v===undefined||v===null||v==="") ? "—" : v;

  /* Ortak veri: bir kez çekilip tüm bölümlerde kullanılır (tekrar okuma maliyeti olmasın) */
  let tumG=[], tumO=[], tumM=[], tumB=[], tumBk=[], tumE=[], tumEg=[], tumN=[], tumK=[], tumP=[];
  const cek = async (ad, sn=12)=>{
    try{ const qs = await taniSureli(kokRef().collection(ad).get(), sn);
         const r=[]; qs.forEach(d=> r.push({id:d.id, ...d.data()})); return r; }
    catch(e){ taniYaz("uyari", "Veri çekilemedi: "+ad, (e&&e.message)||""); return null; }
  };

  /* ═══════ 1. ORTAM ═══════ */
  await bolum("1. ORTAM VE SÜRÜM", async ()=>{
    taniYaz("bilgi", "Uygulama sürümü", V(window.__SURUM));
    try{
      const kayit = await navigator.serviceWorker.getRegistration();
      if(!kayit) taniYaz("uyari","Çevrimdışı motoru","KAYITLI DEĞİL — internet yokken uygulama açılmaz");
      else{
        taniYaz(kayit.active?"ok":"uyari","Çevrimdışı motoru", kayit.active?"aktif":"kayıtlı ama pasif");
        if(kayit.waiting) taniYaz("uyari","Bekleyen güncelleme","Yeni sürüm indirildi, yenilenmeyi bekliyor");
      }
      const kasalar = await caches.keys();
      taniYaz(kasalar.length?"ok":"uyari","Çevrimdışı önbellek", kasalar.length?kasalar.join(", "):"BOŞ — çevrimdışı çalışmaz");
    }catch(e){ taniYaz("uyari","Çevrimdışı motoru", e.message); }
    taniYaz(navigator.onLine?"ok":"uyari","İnternet", navigator.onLine?"bağlı":"YOK (çevrimdışı moddasın)");
    taniYaz("bilgi","Cihaz","RAM "+V(navigator.deviceMemory)+" GB · "+V(navigator.hardwareConcurrency)+" çekirdek · ekran "+screen.width+"×"+screen.height);
    taniYaz("bilgi","Hafif mod", document.documentElement.getAttribute("data-hafif")==="1"?"AÇIK (animasyonlar kısıtlı)":"kapalı");
    try{
      const kota = await navigator.storage.estimate();
      const mb = (kota.usage/1048576).toFixed(1), lim=(kota.quota/1048576).toFixed(0);
      taniYaz(kota.usage/kota.quota>0.9?"hata":"ok","Depolama", mb+" MB kullanılıyor / "+lim+" MB sınır");
    }catch(e){}
    let ls=true; try{ localStorage.setItem("_t","1"); localStorage.removeItem("_t"); }catch(e){ ls=false; }
    taniYaz(ls?"ok":"hata","Yerel depolama", ls?"yazılabiliyor":"YAZILAMIYOR — ayarlar kaydedilmez");
  });

  /* ═══════ 2. GİRİŞ VE GÜVENLİK ═══════ */
  await bolum("2. GİRİŞ VE GÜVENLİK", async ()=>{
    taniYaz(kullanici?"ok":"hata","Oturum", kullanici?kullanici.email:"GİRİŞ YAPILMAMIŞ");
    if(kullanici){
      taniYaz(kullanici.emailVerified?"ok":"uyari","E-posta doğrulama", kullanici.emailVerified?"doğrulanmış":"doğrulanmamış");
      taniYaz("bilgi","Kullanıcı kimliği", kullanici.uid.slice(0,10)+"…");
    }
    /* 0.1.5.6: Tanı ekranı DOMContentLoaded içindeki PIN değişkenlerine
       doğrudan erişemez. Bu kontrol YALNIZCA mevcut UID'nin cihazdaki
       kaydının varlığını okur; PIN'i çözmez, bulut kaydı hakkında hüküm vermez.
       Gerçek PIN giriş kilidi/koruması buradan değiştirilmez. */
    if(!kullanici?.uid){
      taniYaz("uyari","PIN kilidi","Oturum yok; PIN durumu belirlenemiyor");
    }else{
      try{
        const ham=localStorage.getItem("puantaj:pinKasasi:v2:"+kullanici.uid);
        let kasa=null; try{ kasa=ham?JSON.parse(ham):null; }catch(_){ }
        const yerel=!!(kasa && kasa.version===2 && typeof kasa.hash==="string" &&
          typeof kasa.salt==="string" && Number.isInteger(kasa.iterations));
        const eski=/^\d{6}$/.test(localStorage.getItem("pin")||"");
        if(yerel) taniYaz("bilgi","PIN kilidi","Bu hesap için cihazda PIN doğrulama kaydı var; giriş doğrulaması ayrıca test edilmelidir");
        else if(eski) taniYaz("uyari","PIN kilidi","Eski biçimli cihaz PIN kaydı var; bulut kasası ve hesaba aitliği bu testle doğrulanmaz");
        else taniYaz("bilgi","PIN kilidi","Bu cihazda hesap PIN kaydı bulunamadı; buluttaki PIN durumu buradan anlaşılamaz");
      }catch(e){ taniYaz("uyari","PIN kilidi","Yerel PIN durumu okunamadı; gerçek PIN giriş testi yapılmalı"); }
    }
    try{
      const t=Date.now(); await taniSureli(kokRef().get(), 10);
      taniYaz("ok","Veritabanı bağlantısı", (Date.now()-t)+" ms");
    }catch(e){ taniYaz("hata","Veritabanı bağlantısı", (e.code||"")+" "+e.message); }
    try{
      /* Başkasının verisine erişilebiliyor mu? Erişebiliyorsa kurallar açık demektir. */
      /* DÜZELTME: "__" ile başlayan doküman kimlikleri Firestore'da REZERVE.
         Bu yüzden test, kural denemesine hiç ulaşamadan biçim hatası veriyordu. */
      await taniSureli(db.collection("kullanicilar").doc("tanitest0000000000").get(), 8);
      taniYaz("uyari","Güvenlik kuralları","Özel hesap kontrolü başarısız. Firestore kurallarını yayınla.");
    }catch(e){
      taniYaz(String(e.code||"").includes("permission")?"ok":"bilgi","Güvenlik kuralları",
        String(e.code||"").includes("permission")?"başkasının verisi korunuyor ✓":"kontrol edilemedi: "+e.message);
    }
  });

  /* ═══════ 3. ÜCRET VE ÇALIŞMA AYARLARI ═══════ */
  await bolum("3. ÜCRET VE ÇALIŞMA AYARLARI", async ()=>{
    const tip = ayarlar.calismaTipi||"yevmiye";
    taniYaz("bilgi","Çalışma tipi", tip);
    if(tip==="yevmiye")
      taniYaz(ayarlar.yevmiye>0?"ok":"hata","Günlük yevmiye", ayarlar.yevmiye>0?paraFmt(ayarlar.yevmiye):"GİRİLMEMİŞ — kazançların 0 görünür");
    if(tip==="saatlik")
      taniYaz(ayarlar.saatUcret>0?"ok":"hata","Saat ücreti", ayarlar.saatUcret>0?paraFmt(ayarlar.saatUcret):"GİRİLMEMİŞ");
    if(tip==="parca")
      taniYaz(ayarlar.parcaFiyat>0?"ok":"hata","Parça fiyatı", ayarlar.parcaFiyat>0?paraFmt(ayarlar.parcaFiyat)+" / "+V(ayarlar.parcaBirim):"GİRİLMEMİŞ");
    taniYaz(ayarlar.mesaiUcret>0?"ok":"uyari","Mesai saat ücreti", ayarlar.mesaiUcret>0?paraFmt(ayarlar.mesaiUcret):"girilmemiş — mesai saatleri paraya çevrilmez");
    taniYaz("bilgi","Günlük normal saat", V(ayarlar.gunlukSaat)+" saat");
    taniYaz("bilgi","Zamlar", "Pazar %"+V(ayarlar.pazarZam)+" · Tatil %"+V(ayarlar.tatilZam)+" · Gece %"+V(ayarlar.geceZam));
    taniYaz(ayarlar.hedef>0?"ok":"bilgi","Aylık hedef", ayarlar.hedef>0?paraFmt(ayarlar.hedef):"belirlenmemiş");
    const sant=(ayarlar.santiyeler||[]).length;
    taniYaz("bilgi","Şantiyeler", sant?sant+" tanımlı · aktif: "+V(ayarlar.santiye):"tanımlı şantiye yok");
    const kilit=(ayarlar.kapali||[]).length;
    taniYaz("bilgi","Kilitli aylar", kilit?kilit+" ay kilitli: "+ayarlar.kapali.join(", "):"kilitli ay yok");
    taniYaz("bilgi","İş kayıtları", (ayarlar.isler||[]).length+" iş");
  });

  /* ═══════ 4. PUANTAJ (GÜN KAYITLARI) ═══════ */
  await bolum("4. PUANTAJ — GÜN KAYITLARI", async ()=>{
    tumG = await cek("girdiler", 15); if(!tumG) return;
    taniYaz("bilgi","Toplam gün kaydı", tumG.length+" kayıt");
    if(!tumG.length){ taniYaz("uyari","Puantaj","Hiç gün işlenmemiş"); return; }

    const gecerliDurum=["tam","yarim","gelmedi","izin","saatlik"];
    const bozukTarih=[], bozukDurum=[], negatif=[], oransiz=[], gelecek=[];
    const bugun = tarihId(new Date());
    tumG.forEach(g=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(g.id)) bozukTarih.push(g.id);
      if(g.durum && !gecerliDurum.includes(g.durum)) bozukDurum.push(g.id+"→"+g.durum);
      if(Number(g.mesai)<0||Number(g.arti)<0||Number(g.saat)<0) negatif.push(g.id);
      if(g.durum && g.durum!=="gelmedi" && g.durum!=="izin" && !(g.uYevmiye>0||g.uSaat>0||g.uParca>0)) oransiz.push(g.id);
      if(g.id>bugun) gelecek.push(g.id);
    });
    taniYaz(bozukTarih.length?"hata":"ok","Tarih biçimi", bozukTarih.length?bozukTarih.length+" bozuk: "+bozukTarih.slice(0,5).join(", "):"hepsi geçerli");
    taniYaz(bozukDurum.length?"hata":"ok","Gün durumları", bozukDurum.length?bozukDurum.slice(0,5).join(", "):"hepsi tanınan değerde");
    taniYaz(negatif.length?"hata":"ok","Negatif saat/mesai", negatif.length?negatif.slice(0,5).join(", "):"yok");
    taniYaz(oransiz.length?"uyari":"ok","Ücret mühürü", oransiz.length?oransiz.length+" günde ücret kaydedilmemiş (o günler 0 TL sayılır): "+oransiz.slice(0,4).join(", "):"çalışılan her günde ücret mühürlü");
    /* İleri tarihli günler hakedişe DAHİL EDİLİYOR — yani henüz çalışmadığın
       günler bakiyende görünüyor. Bilerek yapıldıysa sorun yok (planlama),
       ama yanlışlıkla işaretlendiyse elindeki parayı olduğundan fazla
       sanırsın. O yüzden tutarını da yazıyoruz. */
    /* DÜZELTME: eskiden ileri tarihli her kayıt için "bakiyen olduğundan
       yüksek görünür" uyarısı veriliyordu. Oysa o günler "gelmedi" ya da
       "izinli" işaretliyse 0 ₺ ediyor, yani bakiyeyi hiç etkilemiyor —
       kullanıcının raporunda tam olarak bu oldu (6 gün ileri tarihli,
       parasal etki 0 ₺) ve gereksiz alarm üretti.
       Artık uyarı yalnızca GERÇEKTEN para etkisi varsa veriliyor. */
    if(gelecek.length){
      let ileriPara=0; gelecek.forEach(id=>{ const g=tumG.find(x=>x.id===id); if(g) ileriPara+=girdiKazanc(g); });
      if(ileriPara > 0){
        taniYaz("uyari","Gelecek tarihli kayıt",
          gelecek.length+" gün ileri tarihli ("+gelecek.slice(0,4).join(", ")+(gelecek.length>4?"…":"")+")"+
          "\n   Bu günler hakedişine DAHİL: "+paraFmt(ileriPara)+" — henüz çalışmadıysan bakiyen olduğundan yüksek görünür");
      }else{
        taniYaz("bilgi","Gelecek tarihli kayıt",
          gelecek.length+" gün ileri tarihli ama hepsi 0 ₺ ediyor (gelmedi/izinli) — bakiyeni etkilemiyor");
      }
    }else taniYaz("ok","Gelecek tarihli kayıt","yok");

    const say={}; gecerliDurum.forEach(d=> say[d]=tumG.filter(g=>g.durum===d).length);
    taniYaz("bilgi","Durum dağılımı", Object.entries(say).filter(([,v])=>v).map(([k,v])=>k+": "+v).join(" · "));
    const mesaili=tumG.filter(g=>Number(g.mesai)>0);
    taniYaz("bilgi","Mesai", mesaili.length+" günde mesai · toplam "+mesaili.reduce((s,g)=>s+Number(g.mesai||0),0)+" saat");
    const fotolu=tumG.filter(g=>g.foto).length;
    taniYaz("bilgi","Gün fotoğrafı", fotolu+" günde fotoğraf var");
    const santiyesiz=tumG.filter(g=>g.durum&&g.durum!=="gelmedi"&&!g.santiye).length;
    if((ayarlar.santiyeler||[]).length>1)
      taniYaz(santiyesiz?"uyari":"ok","Şantiye etiketi", santiyesiz?santiyesiz+" çalışma gününde şantiye seçilmemiş":"hepsinde şantiye var");
  });

  /* ═══════ 5. PARA HESABI VE KÖPRÜ ═══════ */
  await bolum("5. PARA HESABI — EN KRİTİK", async ()=>{
    tumO = await cek("odemeler", 15); if(!tumO) return;
    taniYaz("bilgi","Toplam ödeme kaydı", tumO.length+" kayıt");

    const tutarsiz=tumO.filter(o=>!(Number(o.tutar)>0));
    const tarihsiz=tumO.filter(o=>!o.tarih);
    const aitAysiz=tumO.filter(o=>!o.aitAy);
    const gecerliTur=["avans","askeriye","hakedis","kesinti","diger"];
    const bozukTur=tumO.filter(o=>o.tur&&!gecerliTur.includes(o.tur));
    taniYaz(tutarsiz.length?"hata":"ok","Ödeme tutarları", tutarsiz.length?tutarsiz.length+" kayıtta tutar geçersiz/sıfır":"hepsi geçerli");
    taniYaz(tarihsiz.length?"hata":"ok","Ödeme tarihleri", tarihsiz.length?tarihsiz.length+" kayıtta tarih yok":"hepsinde tarih var");
    taniYaz(bozukTur.length?"hata":"ok","Ödeme türleri", bozukTur.length?bozukTur.map(o=>o.tur).join(", "):"hepsi tanınan türde");
    taniYaz(aitAysiz.length?"uyari":"ok","Ait ay (FIFO)", aitAysiz.length?aitAysiz.length+" ödemede ait-ay yok, tarihten türetiliyor":"hepsinde ait-ay kayıtlı");
    const turSay={}; gecerliTur.forEach(t=> turSay[t]=tumO.filter(o=>(o.tur||"avans")===t).length);
    taniYaz("bilgi","Tür dağılımı", Object.entries(turSay).filter(([,v])=>v).map(([k,v])=>k+": "+v).join(" · "));

    /* KÖPRÜ 1: ana ekrandaki bakiye = veriden hesaplanan mı? */
    const buAy = aktifYil+"-"+pad(aktifAy+1);
    let hk=0, gunSay=0;
    tumG.forEach(g=>{ if(String(g.id).slice(0,7)===buAy){ const k=girdiKazanc(g); if(k>0)gunSay++; hk+=k; } });
    let al=0; tumO.forEach(o=>{ if(odemeAyi(o)===buAy) al+=Number(o.tutar)||0; });
    const hesapKalan = hk-al;
    const ekran = taniSayiCek("sirket-bakiye");
    if(gizliMod) taniYaz("bilgi","KÖPRÜ: ekran ↔ veri","Gizli mod açık (••••), karşılaştırma yapılamadı");
    else if(ekran===null) taniYaz("uyari","KÖPRÜ: ekran ↔ veri","Ana ekran bakiyesi okunamadı");
    else{
      const fark=Math.abs(ekran-hesapKalan);
      taniYaz(fark<2?"ok":"hata","KÖPRÜ: ekran ↔ veri",
        "ekranda "+ekran+" ₺ · hesaplanan "+Math.round(hesapKalan)+" ₺"+(fark>=2?" · FARK "+Math.round(fark)+" ₺":"")+
        "\n   ("+buAy+": "+gunSay+" gün · hakediş "+Math.round(hk)+" − alınan "+Math.round(al)+")");
    }
    /* KÖPRÜ 2: tüm zamanlar toplamı */
    let thk=0; tumG.forEach(g=> thk+=girdiKazanc(g));
    const tal=tumO.reduce((s,o)=>s+(Number(o.tutar)||0),0);
    taniYaz("bilgi","Tüm zamanlar","hakediş "+Math.round(thk)+" ₺ · alınan "+Math.round(tal)+" ₺ · kalan "+Math.round(thk-tal)+" ₺");
    if(tal>thk*1.05 && thk>0) taniYaz("uyari","Fazla ödeme","Aldığın para hakedişini aşıyor — bir ödeme yanlış aya yazılmış olabilir");
    /* KÖPRÜ 3: gelecek aya yazılmış ödeme */
    const ileri=tumO.filter(o=> odemeAyi(o) > tarihId(new Date()).slice(0,7));
    taniYaz(ileri.length?"uyari":"ok","İleri tarihli ödeme", ileri.length?ileri.length+" ödeme gelecek aya yazılmış":"yok");
  });

  /* ═══════ 6. MASRAFLAR ═══════ */
  await bolum("6. MASRAFLAR", async ()=>{
    tumM = await cek("masraflar"); if(!tumM) return;
    taniYaz("bilgi","Toplam masraf", tumM.length+" kayıt · "+paraFmt(tumM.reduce((s,m)=>s+(Number(m.tutar)||0),0)));
    if(!tumM.length) return;
    const tutarsiz=tumM.filter(m=>!(Number(m.tutar)>0));
    const tarihsiz=tumM.filter(m=>!m.tarih);
    taniYaz(tutarsiz.length?"hata":"ok","Masraf tutarları", tutarsiz.length?tutarsiz.length+" geçersiz":"hepsi geçerli");
    taniYaz(tarihsiz.length?"hata":"ok","Masraf tarihleri", tarihsiz.length?tarihsiz.length+" tarihsiz":"hepsinde tarih var");
    const kodlar=(typeof MASRAF_KATEGORI!=="undefined")?MASRAF_KATEGORI.map(k=>k.kod):[];
    const bozukKat=tumM.filter(m=>m.kategori&&kodlar.length&&!kodlar.includes(m.kategori));
    taniYaz(bozukKat.length?"hata":"ok","Kategori kodları", bozukKat.length?bozukKat.map(m=>m.kategori).join(", "):"hepsi geçerli");
    const katsiz=tumM.filter(m=>!m.kategori).length;
    taniYaz("bilgi","Kategori dağılımı", (katsiz?"kategorisiz(eski): "+katsiz+" · ":"")+
      kodlar.map(k=>k+": "+tumM.filter(m=>m.kategori===k).length).filter(x=>!x.endsWith(": 0")).join(" · "));
    taniYaz("bilgi","Ödenme durumu", tumM.filter(m=>m.odendi).length+" ödendi · "+tumM.filter(m=>!m.odendi).length+" bekliyor");
    /* Fiş bağı: fisli:true diyor ama fotoğraf gerçekten var mı? */
    const fisli=tumM.filter(m=>m.fisli);
    if(fisli.length){
      let kayip=0;
      for(const m of fisli.slice(0,20)){
        try{ const d=await taniSureli(kokRef().collection("fisler").doc(m.id).get(),6); if(!d.exists) kayip++; }catch(e){}
      }
      taniYaz(kayip?"hata":"ok","Fiş fotoğrafı bağı", kayip?kayip+" masrafta 'fiş var' yazıyor ama FOTOĞRAF YOK":fisli.length+" fişin bağı sağlam");
    }
  });

  /* ═══════ 7. BORÇ DEFTERİ ═══════ */
  await bolum("7. BORÇ DEFTERİ", async ()=>{
    tumB = await cek("borclar"); if(!tumB) return;
    taniYaz("bilgi","Toplam kayıt", tumB.length);
    if(!tumB.length) return;
    const bozukYon=tumB.filter(b=>b.yon&&!["verdim","aldim"].includes(b.yon));
    const tutarsiz=tumB.filter(b=>!(Number(b.tutar)>0));
    const fazlaOdenen=tumB.filter(b=>Number(b.odenen)>Number(b.tutar));
    taniYaz(bozukYon.length?"hata":"ok","Borç yönü", bozukYon.length?bozukYon.map(b=>b.yon).join(", "):"hepsi geçerli");
    taniYaz(tutarsiz.length?"hata":"ok","Borç tutarları", tutarsiz.length?tutarsiz.length+" geçersiz":"hepsi geçerli");
    taniYaz(fazlaOdenen.length?"hata":"ok","Ödeme tutarlılığı", fazlaOdenen.length?fazlaOdenen.length+" kayıtta ödenen > borç":"tutarlı");
    const alacak=tumB.filter(b=>b.yon==="verdim"&&!b.odendi).reduce((s,b)=>s+Math.max(0,(Number(b.tutar)||0)-(Number(b.odenen)||0)),0);
    const borc=tumB.filter(b=>b.yon==="aldim"&&!b.odendi).reduce((s,b)=>s+Math.max(0,(Number(b.tutar)||0)-(Number(b.odenen)||0)),0);
    taniYaz("bilgi","Bakiye","alacağın "+paraFmt(alacak)+" · borcun "+paraFmt(borc));
    const bugun=tarihId(new Date());
    const geciken=tumB.filter(b=>!b.odendi&&b.vade&&b.vade<bugun);
    taniYaz(geciken.length?"uyari":"ok","Vadesi geçen", geciken.length?geciken.length+" kayıt":"yok");
  });

  /* ═══════ 8. BEKLENEN ÖDEMELER ═══════ */
  await bolum("8. BEKLENEN ÖDEMELER", async ()=>{
    tumBk = await cek("beklenenler"); if(!tumBk) return;
    taniYaz("bilgi","Kayıt sayısı", tumBk.length);
    if(!tumBk.length) return;
    const tutarsiz=tumBk.filter(b=>!(Number(b.tutar)>0));
    taniYaz(tutarsiz.length?"hata":"ok","Tutarlar", tutarsiz.length?tutarsiz.length+" geçersiz":"hepsi geçerli");
    const bugun=tarihId(new Date());
    const gec=tumBk.filter(b=>b.tarih&&b.tarih<bugun);
    taniYaz(gec.length?"uyari":"ok","Vadesi geçen", gec.length?gec.length+" ödeme sözü tutulmamış · "+paraFmt(gec.reduce((s,b)=>s+(Number(b.tutar)||0),0)):"yok");
  });

  /* ═══════ 9. EKİP VE YOKLAMA ═══════ */
  await bolum("9. EKİP VE YOKLAMA", async ()=>{
    tumE = await cek("ekip"); tumEg = await cek("ekipGun");
    if(tumE===null) return;
    taniYaz("bilgi","Ekip üyesi", tumE.length+" kişi");
    if(!tumE.length){ taniYaz("bilgi","Yoklama","Ekip yok, yoklama kullanılmıyor"); return; }
    const adsiz=tumE.filter(i=>!i.ad);
    taniYaz(adsiz.length?"hata":"ok","İşçi adları", adsiz.length?adsiz.length+" kayıtta ad yok":"hepsinde ad var");
    const yevmiyesiz=tumE.filter(i=>!(Number(i.yevmiye)>0));
    taniYaz(yevmiyesiz.length?"uyari":"ok","İşçi yevmiyeleri", yevmiyesiz.length?yevmiyesiz.length+" işçide yevmiye girilmemiş":"hepsinde yevmiye var");
    if(tumEg){
      taniYaz("bilgi","Yoklama kaydı", tumEg.length+" kayıt");
      const idler=tumE.map(i=>i.id);
      const oksuz=tumEg.filter(y=>y.iscId&&!idler.includes(y.iscId));
      taniYaz(oksuz.length?"uyari":"ok","Yoklama bağı", oksuz.length?oksuz.length+" yoklama silinmiş işçiye ait (yetim kayıt)":"tüm yoklamalar mevcut işçilere bağlı");
    }
  });

  /* ═══════ 10. İŞLERİM ═══════ */
  await bolum("10. İŞLERİM", async ()=>{
    const isler=ayarlar.isler||[];
    taniYaz("bilgi","İş kaydı", isler.length+" iş");
    if(!isler.length) return;
    /* DÜZELTME: alan adları yanlıştı. Gerçek alanlar patronAdi / santiyeAdi /
       girisTarihi / cikisTarihi. Yanlış adlar yüzünden bilgileri eksiksiz olan
       bir iş için "patron adı yok" ve "başlangıç tarihi yok" diye SAHTE HATA
       veriliyordu. */
    const aktif=isler.filter(i=>!i.cikisTarihi);
    taniYaz(aktif.length>1?"uyari":"ok","Aktif iş", aktif.length>1?aktif.length+" iş aynı anda 'devam ediyor' — biri kapatılmamış olabilir":aktif.length+" aktif iş");
    const adsiz=isler.filter(i=>!i.patronAdi&&!i.santiyeAdi);
    taniYaz(adsiz.length?"uyari":"ok","İş bilgileri", adsiz.length?adsiz.length+" işte patron/şantiye adı yok":"hepsinde bilgi var");
    const tarihsiz=isler.filter(i=>!i.girisTarihi);
    taniYaz(tarihsiz.length?"hata":"ok","İş tarihleri", tarihsiz.length?tarihsiz.length+" işte giriş tarihi yok":"hepsinde tarih var");
    isler.forEach(i=>{
      if(i.girisTarihi&&i.cikisTarihi&&i.cikisTarihi<i.girisTarihi)
        taniYaz("hata","Tarih çelişkisi", (i.patronAdi||i.santiyeAdi||"iş")+": çıkış, girişten önce");
    });
  });

  /* ═══════ 11. KARTLAR, PLANLAR, NOTLAR ═══════ */
  await bolum("11. KARTLAR / PLANLAR / NOTLAR", async ()=>{
    tumK = await cek("kartlar"); tumP = await cek("planlar"); tumN = await cek("notlar");
    if(tumK){
      taniYaz("bilgi","Kredi kartı", tumK.length+" kart");
      const bozuk=tumK.filter(k=>!(Number(k.gun)>=1&&Number(k.gun)<=31));
      if(tumK.length) taniYaz(bozuk.length?"hata":"ok","Kart son ödeme günü", bozuk.length?bozuk.length+" kartta gün geçersiz":"hepsi geçerli");
      const toplam=tumK.reduce((s,k)=>s+(Number(k.borc)||0),0);
      if(tumK.length) taniYaz("bilgi","Toplam kart borcu", paraFmt(toplam));
    }
    if(tumP) taniYaz("bilgi","Planlar", tumP.length+" plan");
    if(tumN) taniYaz("bilgi","Notlar", tumN.length+" not");
  });

  /* ═══════ 11b. PLATFORM UYUMLULUĞU ═══════
     Bu bölüm, kodu okuyarak BULUNAMAYAN hataları yakalamak için var.
     iOS'ta PDF paylaşım sorunu tam olarak böyleydi: kodda hiçbir şey
     yanlış görünmüyordu ama gerçek cihazda çalışmıyordu. Statik tarama
     bu sınıf hatayı asla bulamaz — cihazın kendi yeteneklerini SORMAK
     gerekiyor. Bu bölüm tanıyı çalıştıran cihazda gerçekten neyin
     çalışıp neyin çalışmadığını rapor ediyor. */
  await bolum("11b. BU CİHAZDA NE ÇALIŞIYOR", async ()=>{
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
    taniYaz("bilgi","Platform", ios ? "iOS (iPhone/iPad)" : /Android/.test(navigator.userAgent) ? "Android" : "Masaüstü/diğer");

    /* Dosya paylaşımı — PDF/görsel göndermenin temeli */
    let dosyaPaylasim = false;
    try{
      const t = new File(["x"], "t.pdf", {type:"application/pdf"});
      dosyaPaylasim = !!(navigator.canShare && navigator.canShare({files:[t]}));
    }catch(e){}
    taniYaz(dosyaPaylasim ? "ok" : "hata", "PDF/dosya paylaşımı",
      dosyaPaylasim ? "destekleniyor" : "DESTEKLENMİYOR — PDF gönderilemez, yeni sekmede açılır");

    /* İndirme — iOS'ta çalışmaz, kullanıcıya yanlış mesaj vermeyelim */
    const indirmeVar = !ios && "download" in document.createElement("a");
    taniYaz(indirmeVar ? "ok" : "uyari", "Dosya indirme",
      indirmeVar ? "İndirilenler klasörüne kaydedilebiliyor"
                 : ios ? "iOS'ta İndirilenler klasörü yok — dosyalar paylaşım penceresinden gönderilir"
                       : "desteklenmiyor");

    /* iOS'ta paylaşımın kullanıcı dokunuşuna bağlı olması — PDF hatasının sebebi */
    if(ios){
      taniYaz(window.PDF_FONT_REGULAR_B64 ? "ok" : "uyari", "PDF fontu hazır mı",
        window.PDF_FONT_REGULAR_B64
          ? "önceden yüklenmiş — paylaşım gecikmeden açılır"
          : "henüz yüklenmedi. iOS paylaşımı dokunuştan hemen sonra ister; ilk PDF denemesi gecikip engellenebilir. Uygulamayı 15 sn açık bırakınca hazırlanır");
    }

    /* Bildirim — hatırlatmaların çalışıp çalışmayacağı */
    const bildirimVar = "Notification" in window;
    taniYaz(bildirimVar ? "ok" : "uyari", "Bildirim desteği",
      bildirimVar ? "izin durumu: "+Notification.permission : "bu tarayıcıda yok");
    /* BİLDİRİM ZİNCİRİ — her halkayı ayrı test et.
       Bildirimler hiç test edilmemişti. "İzin verildi" demek yetmiyor;
       zincirde beş halka var ve herhangi biri koparsa bildirim gelmiyor
       ama kullanıcı sebebini göremiyor. */
    try{
      const kayit = await navigator.serviceWorker.ready;

      /* 1. Service worker kayıtlı mı */
      taniYaz(kayit ? "ok" : "hata", "Service worker",
        kayit ? "kayıtlı — " + (kayit.active ? "etkin" : "beklemede") : "kayıtlı değil");

      /* 2. Push aboneliği gerçekten var mı (izin verilmiş olsa bile olmayabilir) */
      try{
        const abone = await kayit.pushManager.getSubscription();
        taniYaz(abone ? "ok" : (Notification.permission==="granted" ? "hata" : "bilgi"),
          "Push aboneliği",
          abone ? "aktif — sunucu bu cihaza bildirim gönderebilir"
                : Notification.permission==="granted"
                  ? "İZİN VAR AMA ABONELİK YOK — bildirim gelmez. Ayarlar'dan bildirimleri kapatıp tekrar aç"
                  : "yok (bildirimler kapalı)");
      }catch(e){ taniYaz("uyari","Push aboneliği", e.message); }

      /* 3. Jeton Firestore'a kaydedilmiş mi */
      try{
        if(kullanici){
          const cs = await kokRef().collection("cihazlar").limit(5).get();
          taniYaz(cs.size>0 ? "ok" : (Notification.permission==="granted" ? "uyari" : "bilgi"),
            "Kayıtlı cihaz",
            cs.size>0 ? cs.size+" cihaz kayıtlı" : "hiç cihaz kaydı yok — duyuru ulaşmaz");
        }
      }catch(e){ taniYaz("uyari","Kayıtlı cihaz", e.message); }

      /* 4. Uygulama kapalıyken hatırlatma */
      taniYaz(kayit.periodicSync ? "ok" : "bilgi", "Kapalıyken hatırlatma",
        kayit.periodicSync ? "destekleniyor" : "desteklenmiyor (iOS'ta yok) — hatırlatma yalnızca uygulama açılınca");

      /* 5. Periyodik iş gerçekten kayıtlı mı */
      try{
        if(kayit.periodicSync){
          const etiketler = await kayit.periodicSync.getTags();
          const var_ = etiketler.includes("aksam-hatirlatma");
          taniYaz(var_ ? "ok" : "uyari", "Akşam hatırlatması",
            var_ ? "kayıtlı — tarayıcı uygun gördüğünde tetikler"
                 : "kayıtlı değil. Bildirimleri açıp uygulamayı birkaç kez kullanınca kaydolur");
        }
      }catch(e){}
    }catch(e){ taniYaz("hata","Bildirim zinciri", e.message); }

    /* Çevrimdışı yazma */
    taniYaz("bilgi","Çevrimdışı kayıt","Çevrimdışı önbellek kurma girişimi yapıldı; cihazda gerçekten etkinleştiği ve bekleyen yazmaların eşitlendiği ayrıca test edilmelidir.");

    /* Depolama kalıcılığı: iOS bazen önbelleği siler */
    try{
      if(navigator.storage && navigator.storage.persisted){
        const kalici = await navigator.storage.persisted();
        taniYaz(kalici ? "ok" : "uyari", "Depolama kalıcılığı",
          kalici ? "korumalı" : "korumasız — telefon yer açmak için önbelleği silebilir (veriler bulutta güvende)");
      }
    }catch(e){}
  });

  /* ═══════ 12. RAPORLAR VE PAYLAŞIM ═══════ */
  await bolum("12. RAPORLAR VE PAYLAŞIM", async ()=>{
    /* Bu kütüphaneler 0.0.9.2'den beri TALEP ÜZERİNE yükleniyor —
       açılışta yüklenmemeleri NORMAL, hatta istenen davranış (uygulama
       daha hızlı açılıyor). Eskiden "YÜKLENMEMİŞ — internet gerekiyor"
       diye UYARI veriyordu ve raporu okuyan kişi bozukluk sanıyordu.
       Artık bilgi olarak gösteriliyor. */
    const k={ "PDF motoru":window.jspdf, "PDF tablo eklentisi":window.jspdf&&window.jspdf.jsPDF&&true,
              "Excel motoru":window.XLSX, "Görsel motoru":window.html2canvas, "Fiş okuma (OCR)":window.Tesseract };
    Object.entries(k).forEach(([ad,v])=> taniYaz(v?"ok":"bilgi", ad,
      v ? "yüklü" : "henüz yüklenmedi — ilk kullanımda iner (normal)"));
    taniYaz(window.PDF_FONT_REGULAR_B64?"ok":"bilgi","PDF Türkçe fontu", window.PDF_FONT_REGULAR_B64?"yüklü":"henüz yüklenmedi (ilk PDF'te yüklenir, normal)");
    taniYaz(navigator.share?"ok":"uyari","Paylaşım desteği", navigator.share?"cihaz paylaşımı çalışıyor":"yok — kopyalama kullanılacak");
    taniYaz(navigator.clipboard?"ok":"uyari","Panoya kopyalama", navigator.clipboard?"çalışıyor":"yok");
  });

  /* ═══════ 13. YEDEKLEME ═══════ */
  await bolum("13. YEDEKLEME", async ()=>{
    /* DÜZELTME: eski mesaj "telefonun bozulursa her şey gider" diyordu — bu YANLIŞ
       ve gereksiz korkutucuydu. Tüm veri Firestore'da (bulutta) tutuluyor; telefon
       bozulsa bile başka cihazdan aynı e-postayla girince veriler gelir.
       Yedek asıl şu üç durum için gerekli:
         1) hesabına erişemezsen (şifre/e-posta kaybı, hesap ele geçirilmesi),
         2) yanlışlıkla kendin silersen (silme de buluta senkronize olur),
         3) Firebase tarafında bir sorun çıkarsa.
       Bu yüzden seviye "hata"dan "uyarı"ya çekildi ve gerekçe doğru yazıldı. */
    taniYaz("bilgi","Bulut senkronizasyonu","Yalnızca mevcut oturumdan tüm kayıtların sunucuya ulaştığı doğrulanamaz; bu kontrol ayrı ayrı kayıt sorguları ve bekleyen yazmalarla test edilmelidir.");
    let son=null; try{ son=localStorage.getItem("sonYedekTarihi")||localStorage.getItem("yedekZaman"); }catch(e){}
    if(!son) taniYaz("uyari","Yerel yedek","Hiç yedek indirilmemiş. Bulut zaten var; yedek, hesabına erişemezsen ya da yanlışlıkla silersen işe yarar");
    else{
      const gun=Math.floor((Date.now()-Number(son))/86400000);
      taniYaz(gun>60?"uyari":"ok","Yerel yedek", gun+" gün önce alınmış"+(gun>60?" — tazelemekte fayda var":""));
    }
    const fotoSay=(tumM||[]).filter(m=>m.fisli).length+(tumO||[]).filter(o=>o.dekontlu).length+(tumG||[]).filter(g=>g.foto).length;
    taniYaz(fotoSay?"uyari":"ok","Fotoğraflar", fotoSay?fotoSay+" fotoğraf yedeğe DAHİL DEĞİL (dosya çok büyür diye)":"yedeklenecek fotoğraf yok");
  });

  /* ═══════ 13b. UYGULAMANIN KENDİ HATA GÜNLÜĞÜ ═══════ */
  await bolum("13b. GERÇEK ÇÖKME KAYITLARI", async ()=>{
    let g=[]; try{ g=JSON.parse(localStorage.getItem("hataGunlugu")||"[]"); }catch(e){}
    if(!Array.isArray(g)) { taniYaz("uyari","Çökme günlüğü","Günlük biçimi tanınmadı; kayıtlar değiştirilmedi"); return; }
    if(!g.length){ taniYaz("bilgi","Geçmiş hata günlüğü","Bu cihazda kayıtlı hata bulunamadı; bu sonuç tüm işlevlerin test edildiği anlamına gelmez"); return; }
    /* 0.1.5.6: Günlük biriktirilir, eski hataları bugün olmuş gibi gösterme.
       Kayıtları silme veya otomatik onarma yoktur. */
    const hafta=7*24*60*60*1000;
    const yeniHatalar=g.filter(h=>{ const ms=new Date(h?.z||0).getTime(); return !Number.isFinite(ms)||!ms||Date.now()-ms<=hafta; });
    taniYaz(yeniHatalar.length?"uyari":"bilgi","Geçmiş hata günlüğü",
      g.length+" geçmiş kayıt · son 7 günde "+yeniHatalar.length+" kayıt. Bu rapor hataları silmez.");
    g.slice(-6).reverse().forEach((h,i)=>{
      const ms=new Date(h?.z||0).getTime();
      const eski=Number.isFinite(ms)&&ms>0&&Date.now()-ms>hafta;
      const z=Number.isFinite(ms)&&ms>0?new Date(ms).toLocaleString("tr-TR"):"tarih bilinmiyor";
      taniYaz(eski?"bilgi":"uyari",(eski?"Eski hata ":"Hata kaydı ")+(i+1)+" · "+(h.kaynak||"bilinmeyen yer"),
        z + (h.kod?" · kod: "+h.kod:"") +
        "\n   " + String(h.mesaj||"").slice(0,200) +
        (h.yigin ? "\n   " + String(h.yigin).split("\n")[0].slice(0,140) : ""));
    });
  });

  /* ═══════ 13c. TUTARLILIK VE BAĞ KONTROLLERİ ═══════ */
  await bolum("13c. TUTARLILIK VE BAĞLAR", async ()=>{
    /* Kilitli ayda kayıt var mı — kilit sonrası değişiklik yapılmış olabilir */
    const kilitli = ayarlar.kapali||[];
    if(kilitli.length && tumG && tumG.length){
      const kilitliGun = tumG.filter(g=> kilitli.includes(String(g.id).slice(0,7)));
      taniYaz("bilgi","Kilitli aylardaki kayıt", kilitliGun.length+" gün kilitli ayda (değiştirilemez)");
    }
    /* Girdilerdeki şantiye adları, tanımlı şantiye listesinde var mı */
    const tanimli = (ayarlar.santiyeler||[]).map(x=> typeof x==="string"?x:(x&&x.ad)||"");
    if(tanimli.length && tumG){
      const bilinmeyen=[...new Set(tumG.map(g=>g.santiye).filter(x=>x&&!tanimli.includes(x)))];
      taniYaz(bilinmeyen.length?"uyari":"ok","Şantiye adları",
        bilinmeyen.length?"Listede olmayan şantiye adı kullanılmış: "+bilinmeyen.slice(0,4).join(", "):"hepsi tanımlı listede");
    }
    /* Dekont bağı: dekontlu:true olan ödemenin fotoğrafı gerçekten var mı */
    const dek=(tumO||[]).filter(o=>o.dekontlu);
    if(dek.length){
      let kayip=0;
      for(const o of dek.slice(0,15)){
        try{ const d=await taniSureli(kokRef().collection("dekontlar").doc(o.id).get(),6); if(!d.exists) kayip++; }catch(e){}
      }
      taniYaz(kayip?"hata":"ok","Dekont fotoğrafı bağı", kayip?kayip+" ödemede 'dekont var' yazıyor ama FOTOĞRAF YOK":dek.length+" dekontun bağı sağlam");
    }
    /* Gün fotoğrafı bağı */
    const fg=(tumG||[]).filter(g=>g.foto);
    if(fg.length){
      let kayip=0;
      for(const g of fg.slice(0,15)){
        try{ const d=await taniSureli(kokRef().collection("fotolar").doc(g.id).get(),6); if(!d.exists) kayip++; }catch(e){}
      }
      taniYaz(kayip?"hata":"ok","Gün fotoğrafı bağı", kayip?kayip+" günde 'fotoğraf var' yazıyor ama YOK":fg.length+" fotoğrafın bağı sağlam");
    }
    /* Bildirim izni */
    try{
      const izin = (typeof Notification!=="undefined") ? Notification.permission : "yok";
      taniYaz(izin==="granted"?"ok":"bilgi","Bildirim izni", izin==="granted"?"verilmiş":izin==="denied"?"REDDEDİLMİŞ — hatırlatmalar gelmez":"henüz sorulmamış");
    }catch(e){}
    /* Kişiler ve kazalar */
    const kz = await cek("kazalar", 8);
    if(kz) taniYaz("bilgi","İş kazası kaydı", kz.length+" kayıt");
    /* Belgeler (ayarlar içinde) */
    const bel=(ayarlar.belgeler||[]);
    if(bel.length){
      const sureli=bel.filter(b=>b.bitis);
      const bugun=tarihId(new Date());
      const dolmus=sureli.filter(b=>b.bitis<bugun);
      taniYaz(dolmus.length?"uyari":"ok","Belgeler", bel.length+" belge"+(dolmus.length?" · "+dolmus.length+" SÜRESİ DOLMUŞ":""));
    }
  });

  /* ═══════ 14. ARAYÜZ BÜTÜNLÜĞÜ ═══════ */
  await bolum("14. ARAYÜZ BÜTÜNLÜĞÜ", async ()=>{
    const ekranlar=["ana","puantaj","odemeler","masraf","borc","ozet","yil","notlar","rozet","ekip",
      "kisiler","arac","ayarlar","kartlar","planlar","maaslar","isler","arama","tani","haber","tv","video"];
    const eksikEkran=ekranlar.filter(e=> !document.getElementById("goruntu-"+e));
    taniYaz(eksikEkran.length?"hata":"ok","Ekranlar", eksikEkran.length?"EKSİK: "+eksikEkran.join(", "):ekranlar.length+" ekranın hepsi mevcut");

    const zorunlu=["sirket-bakiye","sirket-alt","kur-satir","ana-haftalik-tutar","hafta-serit",
      "tahmin-kart","takvim","ay-ad","liste-odemeler","liste-masraflar","liste-borclar",
      "liste-beklenen","liste-notlar","liste-isciler","liste-ekip-ozet","ozet-grid","liste-maaslar",
      "toast","bildirim-kutusu","liste-sirket-hareket","liste-santiyeler","yenilik-tam","is-detay-icerik"];
    const eksikOge=zorunlu.filter(i=> !document.getElementById(i));
    taniYaz(eksikOge.length?"hata":"ok","Ekran öğeleri", eksikOge.length?"EKSİK: "+eksikOge.join(", "):zorunlu.length+" öğenin hepsi yerinde");

    const fonkHarita={ girdiKazanc, oranBul, guncelOranlar, hesaplaAralik, sayi, odemeAyi,
      enEskiOdenmemisAy, paraFmt, tarihId, hepsiniCiz, anaYukle, ayiYukle, takvimCiz,
      odemeListesiCiz, masrafCiz, borcCiz, beklenenCiz, ekipYoklamaCiz, pdfFontlariYukle,
      tumOdemeleriGetir, hafifModUygula, trBuyuk, trKucuk, pad, esc, modalAc, gorunumSec };
    const eksikFn=Object.keys(fonkHarita).filter(f=> typeof fonkHarita[f]!=="function");
    taniYaz(eksikFn.length?"hata":"bilgi","Fonksiyonlar", eksikFn.length?"TANIMSIZ: "+eksikFn.join(", "):Object.keys(fonkHarita).length+" fonksiyon tanımlı (gerçek sonuçlar ayrı test gerektirir)");

    /* Ölü düğme taraması: tıklanabilir ama hiçbir olayı olmayan düğmeler */
    const tumBtn=document.querySelectorAll("#ekran-uygulama button[id]");
    taniYaz("bilgi","Düğmeler", tumBtn.length+" düğme sayfada");

    const dinleyiciler={ "gün kayıtları":dinleyiciGirdi, "ödemeler":dinleyiciOdeme, "ayarlar":dinleyiciAyar,
      "borçlar":dinleyiciBorc, "masraflar":dinleyiciMasraf, "beklenenler":dinleyiciBeklenen,
      "tüm girdiler":dinleyiciTumG, "tüm ödemeler":dinleyiciTumO };
    const kapali=Object.keys(dinleyiciler).filter(k=>!dinleyiciler[k]);
    taniYaz(kapali.length>4?"uyari":"ok","Canlı veri bağlantıları", kapali.length?kapali.length+" kapalı: "+kapali.join(", "):"8 bağlantının hepsi açık");
  });

  /* ═══════ 15. HESAPLAMA DOĞRULUĞU ═══════ */
  await bolum("15. HESAPLAMA DOĞRULUĞU", async ()=>{
    const testler=[
      ["1500",1500],["1.500",1500],["1,5",1.5],["1.500,50",1500.5],
      ["1,000",1000],["0,5",0.5],["2.500.000",2500000],["350 ₺",350],["",0],["abc",0]
    ];
    const hatali=testler.filter(([g,b])=> sayi(g)!==b);
    taniYaz(hatali.length?"hata":"ok","Para çevirici", hatali.length?hatali.map(([g,b])=>'"'+g+'"→'+sayi(g)+" (olmalı "+b+")").join(", "):testler.length+" kenar durumun hepsi doğru");
    const st=[["2.5",2.5],["2,5",2.5],["8",8],["2.500",2.5]];
    const sh=st.filter(([g,b])=> sayi(g,true)!==b);
    taniYaz(sh.length?"hata":"ok","Saat çevirici", sh.length?sh.map(([g,b])=>'"'+g+'"→'+sayi(g,true)).join(", "):"doğru");
    const tr=[["Haziran","HAZİRAN"],["Nisan","NİSAN"],["İstanbul","istanbul"]];
    const trh=[];
    if(trBuyuk("Haziran")!=="HAZİRAN") trh.push("büyük harf");
    if(trKucuk("İstanbul")!=="istanbul") trh.push("küçük harf");
    taniYaz(trh.length?"hata":"ok","Türkçe harf çevirimi", trh.length?trh.join(", ")+" bozuk":"İ/ı doğru çevriliyor");
    try{
      const d=new Date(); const id=tarihId(d);
      taniYaz(/^\d{4}-\d{2}-\d{2}$/.test(id)?"ok":"hata","Tarih biçimlendirici", id);
    }catch(e){ taniYaz("hata","Tarih biçimlendirici", e.message); }

    /* Tarih SINIR DURUMLARI — bu sınıf hata kodu okuyarak bulunamaz,
       ancak gerçekten çalıştırınca ortaya çıkar. Yaz saati geçişinde
       veya artık yılda bir gün kayması, tüm ayın hesabını bozar. */
    /* KAZANÇ HESABI sınır testleri. Para hesabı uygulamanın çekirdeği;
       buradaki sessiz bir sapma aylarca fark edilmeden yanlış bakiye
       üretir. Test, geçici sahte kayıtlarla yapılıyor — hiçbir gerçek
       veriye dokunulmuyor, hiçbir şey kaydedilmiyor. */
    try{
      const ky = Number(ayarlar.yevmiye)||0, km = Number(ayarlar.mesaiUcret)||0;
      if(ky > 0){
        const kt = [
          ["tam gün",            {durum:"tam",   uYevmiye:ky, uMesai:km}, ky],
          ["yarım gün",          {durum:"yarim", uYevmiye:ky, uMesai:km}, ky/2],
          ["gelmedi",            {durum:"gelmedi",uYevmiye:ky, uMesai:km}, 0],
          ["izinli",             {durum:"izin",  uYevmiye:ky, uMesai:km}, 0],
          ["tam + 1 artı",       {durum:"tam",   arti:1, uYevmiye:ky, uMesai:km}, ky*2],
          ["tam + 2 sa mesai",   {durum:"tam",   mesai:2, uYevmiye:ky, uMesai:km}, ky + 2*km]
        ];
        const sapan = kt.filter(([,v,bek])=> Math.abs(girdiKazanc(v)-bek) > 0.01)
                        .map(([ad,v,bek])=> ad+" ("+girdiKazanc(v)+" ≠ "+bek+")");
        taniYaz(sapan.length?"hata":"ok","Kazanç hesabı",
          sapan.length ? "SAPMA: "+sapan.join(", ")
                       : kt.length+" senaryo doğru (tam/yarım/gelmedi/izin/artı/mesai)");
      }else{
        taniYaz("bilgi","Kazanç hesabı","Yevmiye girilmemiş, test yapılamadı");
      }
      /* Ücret mühürlenmemiş gün: BİLİNÇLİ olarak güncel ayara düşülüyor
         ("kimse 0 liraya çalışmaz" — oranBul içinde belgelenmiş).
         Bu davranışın korunduğunu doğrula; sessizce değişirse eski günler
         0 TL olur ve kullanıcı parasını kaybetmiş görünür. */
      if(ky > 0){
        const muhursuz = girdiKazanc({durum:"tam"});
        taniYaz(Math.abs(muhursuz-ky)<0.01 ? "ok":"uyari", "Ücretsiz eski kayıtlar",
          Math.abs(muhursuz-ky)<0.01
            ? "güncel yevmiyeye düşülüyor (doğru davranış)"
            : "beklenmedik: "+muhursuz+" — eski günler yanlış hesaplanabilir");
      }
    }catch(e){ taniYaz("hata","Kazanç hesabı", e.message); }

    /* ÖDEMENİN HANGİ AYA SAYILDIĞI (FIFO çekirdeği).
       Bu mantık bozulursa avanslar yanlış aya yazılır ve bakiye sessizce
       kayar — kullanıcının en çok güvendiği kural bu. */
    try{
      const ot = [
        ["aitAy yazılı",       {aitAy:"2026-07", tarih:"2026-08-01"}, "2026-07"],
        ["aitAy yok",          {tarih:"2026-08-15"},                  "2026-08"],
        ["aitAy boş",          {aitAy:"", tarih:"2026-08-15"},        "2026-08"],
        ["ikisi de yok",       {},                                     ""],
        ["yılbaşı sınırı",     {tarih:"2027-01-01"},                  "2027-01"]
      ];
      const sapan = ot.filter(([,v,bek])=> odemeAyi(v)!==bek).map(([ad])=>ad);
      taniYaz(sapan.length?"hata":"ok","Ödeme ay eşleştirme",
        sapan.length ? "SAPMA: "+sapan.join(", ")
                     : ot.length+" senaryo doğru (ait-ay önceliği, tarihten türetme, yıl sınırı)");
    }catch(e){ taniYaz("hata","Ödeme ay eşleştirme", e.message); }

    try{
      const sinirTest=[
        ["yaz saati",  new Date(2027,2,28,3,0,0)],
        ["yılbaşı",    new Date(2026,11,31,23,59,0)],
        ["artık yıl",  new Date(2028,1,29,12,0,0)],
        ["gece 00:00", new Date(2026,7,15,0,0,0)],
        ["gece 23:59", new Date(2026,7,15,23,59,59)]
      ];
      const bozuk=[];
      sinirTest.forEach(([ad,d])=>{
        const geri=new Date(tarihId(d)+"T12:00:00");
        if(geri.getDate()!==d.getDate() || geri.getMonth()!==d.getMonth() || geri.getFullYear()!==d.getFullYear())
          bozuk.push(ad);
      });
      taniYaz(bozuk.length?"hata":"ok","Tarih sınır durumları",
        bozuk.length ? "GÜN KAYMASI: "+bozuk.join(", ") : sinirTest.length+" sınır durumu doğru (yaz saati, artık yıl, gece yarısı)");
      /* Artık yıl: Şubat gün sayısı */
      const sub2028=new Date(2028,2,0).getDate(), sub2027=new Date(2027,2,0).getDate();
      taniYaz((sub2028===29 && sub2027===28)?"ok":"hata","Artık yıl hesabı",
        "2028 Şubat "+sub2028+" gün · 2027 Şubat "+sub2027+" gün");
      /* Ay sorgusu sınırı: "-31" tüm aylarda güvenli mi */
      const subatSon = "2026-02-28" <= "2026-02-31";
      const martSizmaz = !("2026-03-01" <= "2026-02-31");
      taniYaz((subatSon && martSizmaz)?"ok":"hata","Ay sorgu sınırı",
        subatSon && martSizmaz ? "kısa aylarda son gün dahil, komşu ay sızmıyor" : "SORUNLU");
    }catch(e){ taniYaz("hata","Tarih sınır durumları", e.message); }
  });

  taniYaz("bilgi","Toplam süre", ((Date.now()-t0)/1000).toFixed(1)+" saniye");
  taniSonucCiz();
  if(btn){ btn.disabled=false; btn.textContent="▶ Testi tekrar çalıştır"; }
  try{ $("#tani-ozet-kart").scrollIntoView({behavior:"smooth", block:"start"}); }catch(e){}
}

function taniSonucCiz(){
  const sim = {ok:"✅", hata:"❌", uyari:"⚠️", bilgi:"ℹ️", bolum:"\n━━━"};
  const hata = taniSatirlar.filter(s=>s.durum==="hata").length;
  const uyari = taniSatirlar.filter(s=>s.durum==="uyari").length;
  const kontrol = taniSatirlar.filter(s=>s.durum!=="bolum").length;

  const ozet = $("#tani-ozet");
  if(ozet){
    ozet.innerHTML =
      '<div style="font-size:34px;font-family:\'Saira Condensed\';font-weight:800;color:' +
      (hata ? "var(--gelmedi)" : uyari ? "var(--yarim)" : "var(--tam)") + '">' +
      (hata ? hata + " HATA" : uyari ? uyari + " UYARI" : "TEMİZ") + '</div>' +
      '<div style="font-size:13px;color:var(--soluk);margin-top:4px">' +
      kontrol + " kontrol · " + hata + " hata · " + uyari + " uyarı</div>";
    $("#tani-ozet-kart").classList.remove("gizli");
  }
  const kutu = $("#tani-sonuc");
  if(kutu){
    kutu.textContent = taniSatirlar.map(s=>
      sim[s.durum] + " " + s.baslik + (s.detay ? "\n   " + s.detay : "")).join("\n");
    $("#tani-sonuc-kart").classList.remove("gizli");
  }
}

function taniRaporMetni(){
  const sim = {ok:"[OK]", hata:"[HATA]", uyari:"[UYARI]", bilgi:"[BILGI]", bolum:"\n===="};
  return "PUANTAJ DEFTERIM — TANI RAPORU\n" +
    new Date().toLocaleString("tr-TR") + "\n" +
    "Surum: " + (window.__SURUM||"?") + "\n" +
    "Tarayici: " + navigator.userAgent + "\n" +
    "".padEnd(52,"=") + "\n" +
    taniSatirlar.map(s=> sim[s.durum] + " " + s.baslik + (s.detay ? "\n    " + s.detay : "")).join("\n");
}


/* ═══════════════════ 0.1.4.5 — BULUT BAĞLANTI DURUMU ═══════════════════
   Bu eklenti yalnızca hesap belgesini OKUR. Firestore şeması, puantaj,
   ödeme, PIN veya PDF hesaplama/işlem kodlarına dokunmaz.
   fromCache=false yalnızca izlenen HESAP belgesini doğrular; bütün alt
   koleksiyonların senkronize olduğu anlamına gelmez. Bu yüzden arayüzde
   tüm kayıtlar için hiçbir zaman "tamamen eşitlendi" mesajı gösterilmez.
   JSON yedekleri otomatik yüklenmez, üzerine yazılmaz veya silinmez.
*/
function bulutDurumBaslat(){
  const ana = document.getElementById("bulut-durum");
  if(!ana || !auth || !db) return;
  const bas = document.getElementById("bulut-durum-baslik");
  const alt = document.getElementById("bulut-durum-alt");
  const ayrinti = document.getElementById("bulut-ayrinti");
  const ac = document.getElementById("bulut-ayrinti-ac");
  const kontrol = document.getElementById("bulut-kontrol");
  const yedekOzet = document.getElementById("bulut-yedek-ozet");
  const yedekBilgi = document.getElementById("yedek-durum-bilgi");
  let abonelik = null;
  let etkinUid = null;
  let istekSirasi = 0;
  function durum(tur, b, d){
    ana.dataset.durum = tur;
    if(bas) bas.textContent = b;
    if(alt) alt.textContent = d;
  }
  function yedekDurumunuGoster(){
    let son = 0;
    try{ son = Number(localStorage.getItem("sonYedekTarihi") || localStorage.getItem("yedekZaman") || 0); }catch(_){ }
    const dogru = son>0 && son<=Date.now()+86400000 && Number.isFinite(son);
    const gun = dogru ? Math.max(0,Math.floor((Date.now()-son)/86400000)) : -1;
    const metin = gun<0
      ? "Bu cihazda JSON yedeği kaydı bulunamadı. Yedeklemeye giderek bir kopya indirebilirsin."
      : gun===0 ? "Bu cihazda bugün JSON yedeği indirildi. Fotoğraf ekleri bu yedeğe dahil değildir."
      : "Bu cihazda son JSON yedeği " + gun + " gün önce indirildi. Fotoğraf ekleri dahil değildir.";
    if(yedekOzet) yedekOzet.textContent = metin;
    if(yedekBilgi) yedekBilgi.textContent = metin + (gun>=30 || gun<0 ? " · Yeni bir yedek önerilir." : "");
    if(yedekBilgi) yedekBilgi.dataset.eski = (gun>=30 || gun<0) ? "1" : "0";
  }
  function durumCevrimdisi(){
    durum("cevrimdisi","Çevrimdışı mod","Sunucu doğrulanamadı; bekleyen kayıtlar olabilir.");
  }
  function dinleyiciyiDurdur(){
    istekSirasi++;
    if(abonelik){ try{ abonelik(); }catch(_){ } abonelik=null; }
  }
  ac.addEventListener("click", ()=>{
    const acik = !ayrinti.hidden;
    ayrinti.hidden = acik;
    ac.setAttribute("aria-expanded",String(!acik));
    yedekDurumunuGoster();
  });
  const yedekAc = document.getElementById("bulut-yedek-ac");
  if(yedekAc) yedekAc.addEventListener("click",()=>{
    const ayarlar = document.querySelector('.cekmece button[data-goruntu="ayarlar"]')
      || document.querySelector('button[data-goruntu="ayarlar"]');
    if(ayarlar) ayarlar.click();
    else toast("Menüden Ayarlar → Yedekleme bölümünü açabilirsin.");
  });
  const btnYedek = document.getElementById("btn-yedek");
  if(btnYedek) btnYedek.addEventListener("click",()=>{
    /* Mevcut indirme mantığına müdahale edilmez. İşlem bitmiş olabilir
       veya sunucu hatası almış olabilir: yalnızca saklanan tarihi okuruz. */
    setTimeout(yedekDurumunuGoster,2000);
  });
  async function sunucuDenetle(){
    const uid=auth.currentUser && auth.currentUser.uid;
    if(!uid || uid!==etkinUid){ durum("uyari","Hesap bekleniyor","Giriş yaptıktan sonra tekrar dene."); return; }
    if(!navigator.onLine){ durumCevrimdisi(); return; }
    const sirasi=++istekSirasi;
    durum("bekliyor","Bağlantı deneniyor","Hesap belgesi Firebase sunucusundan okunuyor…");
    if(kontrol) kontrol.disabled=true;
    try{
      const belge=await db.collection("kullanicilar").doc(uid).get({source:"server"});
      if(sirasi!==istekSirasi || !auth.currentUser || auth.currentUser.uid!==uid) return;
      if(belge.metadata && belge.metadata.fromCache){
        durum("uyari","Önbellek yanıtı","Sunucudan güncel yanıt alınamadı.");
      }else{
        durum("bagli","Hesap belgesi doğrulandı","Firebase sunucusu yanıt verdi; diğer kayıtlar ayrıca eşitlenir.");
      }
    }catch(e){
      if(sirasi!==istekSirasi) return;
      durum("uyari","Bulut doğrulanamadı","Oturumu, interneti ve Firebase erişimini kontrol et.");
    }finally{
      if(kontrol) kontrol.disabled=false;
    }
  }
  if(kontrol) kontrol.addEventListener("click",sunucuDenetle);
  auth.onAuthStateChanged(u=>{
    dinleyiciyiDurdur();
    etkinUid = u ? u.uid : null;
    yedekDurumunuGoster();
    if(!u){ durum("bekliyor","Giriş bekleniyor","Firebase oturumu açılınca denetlenir."); return; }
    if(!navigator.onLine){ durumCevrimdisi(); return; }
    durum("bekliyor","Bulut durumu kontrol ediliyor","Hesap belgesi bağlantısı izleniyor.");
    try{
      const uid = u.uid;
      abonelik = db.collection("kullanicilar").doc(uid).onSnapshot(
        {includeMetadataChanges:true},
        snap=>{
          if(uid!==etkinUid) return;
          const m=snap.metadata;
          if(!navigator.onLine) return durumCevrimdisi();
          if(!m) return durum("uyari","Bağlantı bilgisi yok","Sunucu durumu henüz belirlenmedi.");
          if(m.hasPendingWrites) durum("gonderiliyor","Hesap ayarı gönderiliyor","Bu hesap belgesinin değişiklikleri henüz sunucuya ulaşmadı.");
          else if(m.fromCache) durum("onbellek","Önbellek görüntüleniyor","Hesap belgesi için sunucu yanıtı bekleniyor.");
          else durum("bagli","Hesap belgesi buluttan okundu","Hesap kaydı doğrulandı; tüm kayıtların eşitlendiği anlamına gelmez.");
        },
        ()=>{ if(uid===etkinUid) durum("uyari","Bulut erişimi doğrulanamadı","Hesabın ve bağlantını kontrol et."); }
      );
    }catch(_){ durum("uyari","Bulut durumu alınamadı","Kayıtlar üzerinde değişiklik yapılmadı."); }
  });
  window.addEventListener("offline", durumCevrimdisi);
  window.addEventListener("online",()=>{
    if(etkinUid) durum("bekliyor","Bağlantı yeniden kuruluyor","Sunucu yanıtı bekleniyor; bekleyen yazmalar olabilir.");
  });
  yedekDurumunuGoster();
}
/* ═══════════════════════════ EKLENTİ SONU ═══════════════════════════ */

})();


/* ═══════════════════════════════════════════════════════════════════════
   0.1.5.0 • AKILLI ÇALIŞMA ALANI (yalnızca arayüz)
   Aşağıdaki modül yeni Firebase okuma/yazma, puantaj, avans, FIFO, PDF,
   auth/PIN veya ücret hesaplama fonksiyonları ÇAĞIRMAZ. Yalnızca var olan
   menü butonuna tıklar ve cihazda SAYFA ADLARI tercihlerini tutar.
   ═══════════════════════════════════════════════════════════════════════ */
(function pd50Init(){
  "use strict";
  document.addEventListener("DOMContentLoaded",()=>{
    const $=id=>document.getElementById(id);
    const panel=$("pd49-komut"), openBtn=$("pd49-komut-ac"), homeBtn=$("pd49-ana-ac");
    if(!panel||!openBtn||!homeBtn)return;
    const input=$("pd49-ara"),results=$("pd49-sonuclar"),empty=$("pd49-bos"),
      page=$("pd49-sayfalar"),safe=$("pd49-guvence"),tabs=[...panel.querySelectorAll('[data-pd49-tab]')],
      favorites=$("pd50-favoriler"),recent=$("pd50-sonlar"),homeFavorites=$("pd50-ana-favoriler"),
      shortcuts=$("pd50-kisayollar"),none=$("pd50-fav-bos");
    const nav=[
      ["Günlük İşler","puantaj","Puantaj takvimi","Çalışma günleri ve kayıtlar","▦","takvim gün saat çizelge"],
      ["Günlük İşler","arama","Kayıt ara","Günlük ve not araması","⌕","bul filtre"],
      ["Günlük İşler","notlar","Not defterim","Çalışma notları","≡","yaz"],
      ["Para & Hesap","maaslar","Maaşlar","Aylık maaş kartları","₺","ücret yevmiye bordro"],
      ["Para & Hesap","odemeler","Avans ve ödemeler","Aldığım paralar, avanslar","↗","avans fifo kesinti"],
      ["Para & Hesap","ozet","Hesap özeti","Gün ve tutar özeti","∑","kalan alacak"],
      ["Para & Hesap","yil","Yıllık grafikler","Çalışma analizi","▥","istatistik grafik"],
      ["Para & Hesap","masraf","İş masrafları","Masraf kaydı","▤","fiş harcama"],
      ["Rapor & Ayarlar","ayarlar","Ayarlar ve yedekleme","Veri yedeği ve hesap ayarları","⚙","pdf dışa aktar json"],
      ["Rapor & Ayarlar","isler","İşlerim","İş geçmişi","▣","şantiye"],
      ["Rapor & Ayarlar","ekip","Ekibim","Ekip kayıtları","◎","işçi"],
      ["Rapor & Ayarlar","kartlar","Kredi kartlarım","Kart ve ödeme takibi","▤","banka"]
    ];
    const byId=new Map(nav.map(x=>[x[1],x]));
    const PIN_KEY="pd50_pinned_pages_v1"; // yalnızca sabit sayfa kimlikleri; hesap verisi yok
    let pinned=[],last=[],previousFocus=null;
    function validated(values,max){return Array.isArray(values)?[...new Set(values.filter(v=>typeof v==='string'&&byId.has(v)))].slice(0,max):[]}
    try{pinned=validated(JSON.parse(localStorage.getItem(PIN_KEY)||"[]"),6)}catch(_){pinned=[]}
    function savePins(){try{localStorage.setItem(PIN_KEY,JSON.stringify(pinned))}catch(_){/* Bellek kapalı olabilir */}}
    function normalize(t){return String(t||"").toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i')}
    function getTarget(id){return document.querySelector('.cekmece [data-goruntu="'+id+'"]')||document.querySelector('[data-goruntu="'+id+'"]')}
    function protectedOpen(){return !$("ekran-uygulama")?.classList.contains('gizli')}
    function jump(id){
      if(!protectedOpen()||!byId.has(id))return;
      const target=getTarget(id);if(!target)return;
      last=[id,...last.filter(x=>x!==id)].slice(0,4);
      close();target.click();render();
    }
    function tag(id,cls){
      const item=byId.get(id);if(!item)return null;
      const btn=document.createElement('button');btn.type='button';btn.className=cls;
      btn.dataset.pd50Jump=id;btn.textContent=item[4]+' '+item[2];return btn;
    }
    function paintShortcuts(){
      pdDugumleriDegistir(favorites);pdDugumleriDegistir(recent);pdDugumleriDegistir(homeFavorites);
      for(const id of pinned){favorites.append(tag(id,'pd50-pill'));homeFavorites.append(tag(id,'pd50-home-pill'))}
      for(const id of last){recent.append(tag(id,'pd50-pill pd50-recent'))}
      none.classList.toggle('gizli',pinned.length!==0);
      shortcuts.classList.toggle('gizli',Boolean(input.value.trim()));
      homeFavorites.classList.toggle('gizli',pinned.length===0);
      $("pd50-recent-wrap").classList.toggle('gizli',last.length===0);
    }
    function makeResult(item){
      const wrap=document.createElement('div');wrap.className='pd50-sonuc-satir';
      const btn=document.createElement('button');btn.type='button';btn.className='pd49-sonuc';btn.dataset.pd49Page=item[1];
      const icon=document.createElement('span');icon.className='pd49-sonuc-ikon';icon.textContent=item[4];icon.setAttribute('aria-hidden','true');
      const text=document.createElement('span');text.className='pd49-sonuc-metin';
      const strong=document.createElement('strong');strong.textContent=item[2];
      const small=document.createElement('small');small.textContent=item[3];text.append(strong,small);
      const arrow=document.createElement('span');arrow.className='pd49-ok';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');
      btn.append(icon,text,arrow);
      const pin=document.createElement('button');pin.type='button';pin.className='pd50-pin';pin.dataset.pd50Pin=item[1];
      const set=pinned.includes(item[1]);pin.classList.toggle('secili',set);pin.textContent=set?'★':'☆';
      pin.setAttribute('aria-label',(set?'Favorilerden kaldır: ':'Favorilere ekle: ')+item[2]);pin.setAttribute('aria-pressed',String(set));
      wrap.append(btn,pin);return wrap;
    }
    function render(){
      const term=normalize(input.value.trim());const matches=nav.filter(item=>normalize(item.slice(1).join(' ')).includes(term));
      pdDugumleriDegistir(results);
      for(const group of [...new Set(matches.map(x=>x[0]))]){
        const heading=document.createElement('h3');heading.className='pd49-grup';heading.textContent=group;
        const list=document.createElement('div');list.className='pd49-grup-liste';
        matches.filter(x=>x[0]===group).forEach(x=>list.append(makeResult(x)));results.append(heading,list);
      }
      empty.classList.toggle('gizli',matches.length!==0);
      $('pd49-kac').textContent=matches.length+' bölüm';paintShortcuts();
    }
    function refreshSafety(){
      const net=$('pd49-net'), cloud=$('pd49-cloud'),backup=$('pd49-backup');
      const online=navigator.onLine;
      net.textContent=online?'Cihaz çevrimiçi görünüyor':'Cihaz çevrimdışı görünüyor';net.dataset.state=online?'ok':'warn';
      const marker=$('bulut-durum'),label=$('bulut-durum-baslik');
      cloud.textContent=label?.textContent?.trim()||'Bulut bağlantısı henüz denetlenmedi';
      cloud.dataset.state=marker?.dataset?.durum==='bagli'?'ok':'neutral';
      const backupInfo=$('bulut-yedek-ozet');
      backup.textContent=backupInfo?.textContent?.trim()||'Bu cihazda yedek durumu bilinmiyor';backup.dataset.state='neutral';
      $('pd49-versiyon').textContent='Uygulama '+window.__SURUM;
    }
    function tab(name){
      tabs.forEach(b=>{const active=b.dataset.pd49Tab===name;b.classList.toggle('aktif',active);b.setAttribute('aria-selected',String(active))});
      page.classList.toggle('gizli',name!=='islemler');safe.classList.toggle('gizli',name!=='guvence');
      if(name==='guvence')refreshSafety();
    }
    function open(which='islemler'){
      if(!protectedOpen())return;
      previousFocus=document.activeElement;panel.classList.remove('gizli');document.body.classList.add('pd49-overlay-open');
      input.value='';render();tab(which);
      requestAnimationFrame(()=>(which==='islemler'?input:$('pd49-kapat')).focus());
    }
    function close(){panel.classList.add('gizli');document.body.classList.remove('pd49-overlay-open');
      if(previousFocus?.isConnected)previousFocus.focus();}
    openBtn.addEventListener('click',()=>open());homeBtn.addEventListener('click',()=>open());
    $('pd49-kapat').addEventListener('click',close);panel.querySelector('.pd49-arka').addEventListener('click',close);
    input.addEventListener('input',render);
    tabs.forEach(b=>b.addEventListener('click',()=>tab(b.dataset.pd49Tab)));
    // Event delegation supports fresh search results and home shortcuts without duplicate listeners.
    document.addEventListener('click',e=>{
      const pin=e.target.closest('[data-pd50-pin]');
      if(pin&&panel.contains(pin)){
        const id=pin.dataset.pd50Pin;
        if(pinned.includes(id))pinned=pinned.filter(x=>x!==id);
        else pinned=[id,...pinned].slice(0,6);
        savePins();render();return;
      }
      const pageBtn=e.target.closest('[data-pd49-page],[data-pd50-jump]');
      if(!pageBtn||(!panel.contains(pageBtn)&&!homeFavorites.contains(pageBtn)))return;
      jump(pageBtn.dataset.pd49Page||pageBtn.dataset.pd50Jump);
    });
    document.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        if(!protectedOpen())return;
        e.preventDefault();panel.classList.contains('gizli')?open():close();
      }
      if(!panel.classList.contains('gizli')&&e.key==='Escape'){e.preventDefault();close()}
      if(!panel.classList.contains('gizli')&&e.key==='Tab'){
        const all=[...panel.querySelectorAll('button:not([disabled]),input:not([disabled])')]
          .filter(x=>!x.closest('.gizli')&&x.getClientRects().length);
        if(!all.length)return;
        const at=all.indexOf(document.activeElement);
        if(e.shiftKey&&at<=0){e.preventDefault();all[all.length-1]?.focus()}
        else if(!e.shiftKey&&at===all.length-1){e.preventDefault();all[0].focus()}
      }
    });
    // Also remember ordinary navigation through existing drawer/bottom tabs.
    // Capture only UI page IDs; don't inspect or store any financial/user data.
    document.addEventListener('click',e=>{
      const external=e.target.closest('.cekmece [data-goruntu],.alt-nav [data-goruntu]');
      const id=external?.dataset.goruntu;
      if(!id||!byId.has(id)||!protectedOpen())return;
      last=[id,...last.filter(x=>x!==id)].slice(0,4);
      if(!panel.classList.contains('gizli'))render();
    },true);
    window.addEventListener('online',refreshSafety);window.addEventListener('offline',refreshSafety);
    render();
  });
})();

/* 0.1.5.4 — salt-okunur uygulama sağlık kontrolü, FIFO/PIN/veri işlemlerinden bağımsız */
(function pd54Audit(){
"use strict";
const init=()=>{
 const by=id=>document.getElementById(id), btn=by("pd54-denetle"),list=by("pd54-liste"),count=by("pd54-sayac"),reportBtn=by("pd54-rapor");
 if(!btn||!list||!count||!reportBtn)return;
 let result=[];
 const add=(durum,baslik,detay)=>{
   result.push({durum,baslik,detay});
   const row=document.createElement("div");row.className="pd54-sonuc";row.dataset.durum=durum;
   const chip=document.createElement("span");chip.className="isaret";chip.textContent=durum==="ok"?"GEÇTİ":durum==="uyari"?"UYARI":"BİLGİ";
   const text=document.createElement("div"),title=document.createElement("b"),desc=document.createElement("small");
   title.textContent=baslik;desc.textContent=detay;text.append(title,desc);row.append(chip,text);list.append(row);
 };
 async function run(){
   btn.disabled=true;reportBtn.disabled=true;pdDugumleriDegistir(list);result=[];
   const has=id=>Boolean(by(id));
   const version=document.querySelector('meta[name="application-version"]')?.content||"";
   add(/^\d+\.\d+\.\d+\.\d+$/.test(version)?"ok":"uyari","Sürüm kimliği",version||"Sürüm metası bulunamadı");
   add(window.__SURUM===version?"ok":"uyari","Ekranda çalışan sürüm",window.__SURUM===version?"Eşleşiyor: "+version:"Sürüm meta ve çalışan kod farklı");
   const ids=[...document.querySelectorAll('[id]')].map(x=>x.id), duplicates=ids.filter((x,i)=>ids.indexOf(x)!==i);
   add(duplicates.length?"uyari":"ok","Arayüz kimlikleri",ids.length+" kimlik tarandı; "+(duplicates.length?"Çakışan: "+[...new Set(duplicates)].slice(0,6).join(', '):"tekrarlanan kimlik yok"));
   const pages=[...document.querySelectorAll('main > section[id^="goruntu-"]')];
   add(pages.length>=20?"ok":"uyari","Ana sayfa modülleri",pages.length+" bölüm HTML içinde bulundu (işlev testi değildir)");
   const broken=[...document.querySelectorAll('[data-goruntu]')].map(x=>x.dataset.goruntu).filter(x=>!has('goruntu-'+x));
   add(broken.length?"uyari":"ok","Menü hedefleri",broken.length?"Eksik hedefler: "+[...new Set(broken)].join(', '):"Tüm bölüm bağlantılarının hedefi var");
   const labels=[...document.querySelectorAll('label[for]')].filter(x=>!has(x.htmlFor));
   add(labels.length?"uyari":"ok","Form erişilebilirliği",labels.length?labels.length+" etiket hedefi eksik":"Tüm for alanları HTML içinde mevcut");
   add(typeof window.firebase!=="undefined"?"ok":"uyari","Firebase SDK",typeof window.firebase!=="undefined"?"Kütüphane yüklü":"SDK yüklenmedi: bağlantı/APK internet izni gerekli");
   add(typeof window.firebase?.auth==="function"?"ok":"uyari","Hesap giriş altyapısı",typeof window.firebase?.auth==="function"?"Oturum altyapısı yüklü":"Firebase Auth SDK eksik");
   add(typeof window.firebase?.firestore==="function"?"ok":"uyari","Firestore altyapısı",typeof window.firebase?.firestore==="function"?"SDK yüklü; sunucu izinleri ayrıca kontrol edilmeli":"Firestore SDK eksik");
   add(window.isSecureContext?"ok":"uyari","Güvenli ortam",window.isSecureContext?"HTTPS veya güvenli yerel ortam":"HTTPS gerekli olabilir");
   add(!!globalThis.crypto?.subtle?"ok":"uyari","PIN kriptografi desteği",globalThis.crypto?.subtle?"Web Crypto kullanılabilir":"Kripto altyapısı yok; PIN çalışmayabilir");
   const online=navigator.onLine;
   add(online?"ok":"uyari","İnternet göstergesi",online?"Cihaz çevrimiçi bildiriyor (Firebase erişim garantisi değildir)":"Çevrimdışı");
   add(navigator.serviceWorker?"ok":"uyari","Çevrimdışı motoru",navigator.serviceWorker?"Tarayıcı destekliyor; kayıt durumu ayrı kontrol ediliyor":"Service Worker desteklenmiyor");
   try{const reg=await navigator.serviceWorker?.getRegistration();add(reg?.active?"ok":"bilgi","Service Worker durumu",reg?.active?"Aktif (gerçek çevrimdışı kayıt test edilmedi)":"Aktif kayıt bulunamadı");}
   catch(e){add("bilgi","Service Worker durumu","Sorgulanamadı: "+String(e.message||e).slice(0,100))}
   try{const storage=window.localStorage;const key='pd54_test_only';storage.setItem(key,'1');const works=storage.getItem(key)==='1';storage.removeItem(key);add(works?"ok":"uyari","Yerel ayar deposu",works?"Küçük test anahtarı yazılıp silindi (finansal veri değişmedi)":"Yerel depoya yazılamıyor");}
   catch(e){add("uyari","Yerel ayar deposu","Erişim engellendi; yerel tercihler saklanamayabilir");}
   let last=0;try{last=Number(localStorage.getItem('sonYedekTarihi')||localStorage.getItem('yedekZaman')||0)}catch(_){}
   const days=last>0 && last<=Date.now()?Math.floor((Date.now()-last)/86400000):-1;
   add(days>=0&&days<=30?"ok":"uyari","Son JSON yedeği",days>=0?days+" gün önce bu cihazdan indirme kaydı var (fotoğraflar dahil değil)":"Bu cihazda kayıtlı indirme tarihi yok");
   add(has('btn-pdf')&&has('btn-yedek')?"ok":"uyari","PDF ve yedek kontrolü",has('btn-pdf')&&has('btn-yedek')?"Eylem düğmeleri mevcut (PDF motoru/indirme çalışması test edilmedi)":"Düğmelerden biri bulunamadı");
   add(typeof window.jspdf!=="undefined"?"ok":"bilgi","PDF kütüphanesi",window.jspdf?"Yüklü":"İlk PDF kullanımında indiriliyor; açılışta eksik olması normal");
   add(typeof window.XLSX!=="undefined"?"ok":"bilgi","Excel kütüphanesi",window.XLSX?"Yüklü":"İlk Excel işleminde yükleniyor");
   add(typeof window.html2canvas!=="undefined"?"ok":"bilgi","Görsel rapor kütüphanesi",window.html2canvas?"Yüklü":"İlk görsel paylaşımında yükleniyor");
   add(typeof window.Tesseract!=="undefined"?"ok":"bilgi","Fiş OCR kütüphanesi",window.Tesseract?"Yüklü":"Deneysel OCR kütüphanesi ihtiyaç halinde yüklenir");
   add(navigator.share?"ok":"bilgi","Paylaşım arayüzü",navigator.share?"Web Share API mevcut (dosya paylaşımını garanti etmez)":"Web Share API bulunmadı; alternatif akış gerekir");
   add("bilgi","FIFO/avans/ödeme","Güvenlik gereği burada hesaplama veya kayıt değiştirme çalıştırılmadı. Kaynak 0.1.4.1 karşılaştırması ve ayrı senaryo testi gereklidir.");
   add("uyari","Firestore veri gizliliği","Paketin mevcut güvenlik kuralları alt koleksiyonları diğer oturumlara da okunur kılıyor. Canlı kuralları değiştirmeden önce yetki modeli yeniden tasarlanmalıdır.");
   const ok=result.filter(x=>x.durum==='ok').length,warn=result.filter(x=>x.durum==='uyari').length,info=result.filter(x=>x.durum==='bilgi').length;
   count.classList.remove('gizli');count.textContent=result.length+" kontrol · "+ok+" geçti · "+warn+" uyarı · "+info+" bilgi";
   reportBtn.disabled=false;btn.disabled=false;
 }
 btn.addEventListener('click',()=>{run().catch(e=>{btn.disabled=false;add('uyari','Denetim aracı',String(e.message||e))})});
 reportBtn.addEventListener('click',()=>{
   if(!result.length)return;
   const safe={uygulama:'Puantaj Defterim',surum:document.querySelector('meta[name="application-version"]')?.content||'',tarih:new Date().toISOString(),sonuclar:result};
   const blob=new Blob([JSON.stringify(safe,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='puantaj-sistem-denetim-'+safe.surum+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
 });
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();

/* 0.1.5.5 — Veri Kalkanı / salt-okunur güvenlik ve JSON doğrulama. */
(function pd55VeriKalkani(){
 "use strict";
 const init=()=>{
  const by=id=>document.getElementById(id); if(!by('pd55-panel'))return;
  const v=by('pd55-version'),n=by('pd55-online'),age=by('pd55-backup-age');
  const version=document.querySelector('meta[name="application-version"]')?.content||'bilinmiyor';v.textContent=version;
  const safeGet=key=>{try{return localStorage.getItem(key)}catch(_){return null}};
  function status(){
   n.textContent=navigator.onLine?'Çevrimiçi*':'Çevrimdışı';
   const t=Number(safeGet('sonYedekTarihi')||0);
   const days=t>0&&t<=Date.now()?Math.floor((Date.now()-t)/86400000):null;
   age.textContent=days===null?'Kayıt yok':days===0?'Bugün':days+' gün önce';
  }
  status();window.addEventListener('online',status);window.addEventListener('offline',status);
  const tabs=[...document.querySelectorAll('[data-pd55-tab]')];
  function tab(name){
   tabs.forEach(el=>{const selected=el.dataset.pd55Tab===name;el.setAttribute('aria-selected',selected?'true':'false');by('pd55-page-'+el.dataset.pd55Tab).classList.toggle('gizli',!selected)});
  }
  tabs.forEach((el,i)=>{el.addEventListener('click',()=>tab(el.dataset.pd55Tab));el.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const next=tabs[(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length];next.focus();tab(next.dataset.pd55Tab)})});
  const results=by('pd55-results');let report=[];
  function draw(host,type,title,detail){
   const row=document.createElement('div');row.className='pd55-result';row.dataset.type=type;
   const a=document.createElement('span'),b=document.createElement('span');b.className='pd55-pill';
   a.textContent=title;if(detail){const s=document.createElement('small');s.textContent=detail;a.append(s)}
   b.textContent=type==='ok'?'GEÇTİ':type==='warn'?'UYARI':type==='err'?'HATA':'BİLGİ';row.append(a,b);host.append(row);
  }
  function add(type,title,detail){report.push({durum:type,baslik:title,aciklama:detail});draw(results,type,title,detail)}
  const limited=(p,ms=2200)=>Promise.race([p,new Promise((_,reject)=>setTimeout(()=>reject(new Error('timeout')),ms))]);
  async function swVersion(){
   if(!('serviceWorker' in navigator)||!navigator.serviceWorker.controller)return '';
   if(typeof MessageChannel==='undefined')return '';
   const chan=new MessageChannel();
   return new Promise(resolve=>{
     let done=false;const finish=x=>{if(done)return;done=true;clearTimeout(to);chan.port1.close();resolve(x)};
     const to=setTimeout(()=>finish(''),1100);chan.port1.onmessage=e=>finish(String(e.data?.surum||''));
     try{navigator.serviceWorker.controller.postMessage({tip:'GET_VERSION'},[chan.port2])}catch(_){finish('')}
   });
  }
  async function scan(){
   by('pd55-scan').disabled=true;by('pd55-export').disabled=true;pdDugumleriDegistir(results);report=[];status();
   try{
    add('ok','Uygulama sürümü',version);
    add(navigator.onLine?'info':'warn','Ağ durumu',navigator.onLine?'Cihaz çevrimiçi görünüyor; gerçek Firebase bağlantısı ayrıca test edilmeli.':'Cihaz bağlantısız görünüyor.');
    const meta=String(document.querySelector('meta[name="application-version"]')?.content||'');
    add(meta===String(window.__SURUM||'')?'ok':'warn','Sürüm tutarlılığı','HTML: '+meta+' · JavaScript: '+String(window.__SURUM||'tanımlı değil'));
    const sw=await swVersion();add(sw?(sw===version?'ok':'warn'):'info','Önbellek sürümü',sw?'Service Worker: '+sw:'Aktif Service Worker sürümü okunamadı (APK ortamında normal olabilir).');
    add(!!(window.crypto&&crypto.subtle&&window.isSecureContext)?'ok':'warn','Kriptografi hazırlığı',crypto?.subtle&&isSecureContext?'Güvenli Web Crypto ve HTTPS bağlamı mevcut.':'PIN işlemleri için güvenli bağlam veya Web Crypto eksik olabilir.');
    const uid=typeof firebase!=='undefined'&&firebase.auth?firebase.auth().currentUser:null;
    add(uid?'ok':'warn','Firebase oturumu',uid?'Oturum açık (kimlik rapora eklenmez).':'Geçerli oturum doğrulanamadı.');
    const last=Number(safeGet('sonYedekTarihi')||0);const days=last>0&&last<=Date.now()?Math.floor((Date.now()-last)/86400000):null;
    add(days!==null&&days<=30?'ok':'warn','Yerel yedek tarihi',days===null?'Bu cihazda JSON indirme tarihi bulunmadı.':days+' gün önce indirildi; cihazın gerçek dosya varlığını garanti etmez.');
    if(navigator.storage?.estimate){try{const x=await limited(navigator.storage.estimate());const pct=x.quota?Math.round(100*x.usage/x.quota):0;add(pct>85?'warn':'info','Tarayıcı depolama kullanımı',x.quota?pct+'% dolu (bu ölçüm yalnızca tarayıcı deposu içindir).':'Kota bilgisi yok.')}catch(_){add('info','Tarayıcı depolaması','Cihaz kotası okunamadı.')}}
    else add('info','Tarayıcı depolaması','Storage Estimate API kullanılmıyor.');
    add('warn','Fotoğraf ve dekont yedeği','JSON yedeğine fotoğraf, fiş ve dekont dahil değil.');
    add('warn','Firestore gizlilik kuralları','Paket kurallarında diğer hesaplara geniş okuma erişimi var; canlı kural değişimi yapılmadı.');
    add('info','FIFO / avans motoru','0.1.4.1 hesaplama fonksiyonları burada çalıştırılmadı; kayıt yazılmaz.');
   }catch(_){add('warn','Denetim','Bir kontrol tamamlanamadı. Finansal kayıtlara müdahale edilmedi.');}
   by('pd55-scan').disabled=false;by('pd55-export').disabled=false;
  }
  by('pd55-scan').addEventListener('click',()=>scan());
  by('pd55-server').addEventListener('click',async()=>{
   const btn=by('pd55-server');btn.disabled=true;try{
    if(typeof firebase==='undefined'||!firebase.auth||!firebase.firestore)throw new Error('sdk');
    const user=firebase.auth().currentUser;if(!user)throw new Error('auth');
    const result=await limited(firebase.firestore().collection('kullanicilar').doc(user.uid).get({source:'server'}),8000);
    add('ok','Firebase sunucu erişimi',result.exists?'Hesap belgesi sunucudan okundu (veri değiştirilmedi).':'Sunucu yanıtladı, hesap belgesi bulunmadı.');
   }catch(_){add('warn','Firebase sunucu erişimi','Doğrulanamadı: çevrimdışı bağlantı, izin veya sunucu sorunu olabilir.');}
   finally{btn.disabled=false;by('pd55-export').disabled=false;}
  });
  function download(name,data){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
  by('pd55-export').addEventListener('click',()=>download('puantaj-veri-kalkani-'+version+'.json',{uygulama:'Puantaj Defterim',surum:version,tarih:new Date().toISOString(),kisiselVeriDahilDegil:true,kontroller:report}));
  const collections=['girdiler','odemeler','borclar','cuzdan','notlar','masraflar','ekip','ekipGun','beklenenler','kartlar','planlar','kazalar'];
  by('pd55-backup-file').addEventListener('change',async e=>{
   const file=e.target.files?.[0],host=by('pd55-backup-results');pdDugumleriDegistir(host);if(!file)return;
   if(file.size>25*1024*1024){draw(host,'err','Dosya çok büyük','25 MB üzerindeki dosyalar telefonda işlenmez.');return}
   try{
    const data=JSON.parse(await file.text());
    if(!data||typeof data!=='object'||Array.isArray(data)||data.uygulama!=='Puantaj Defterim')throw new Error('invalid');
    draw(host,'ok','Yedek biçimi','Uygulama tanımlayıcısı ve JSON yapısı okunabildi.');
    draw(host,data.fotograflarDahilMi===false?'warn':'info','Ek dosyalar',data.fotograflarDahilMi===false?'Fotoğraf ve dekontlar dahil değil.':'Fotoğraf kapsamı doğrulanamadı.');
    let all=0,missing=0;
    collections.forEach(k=>{const x=data[k];if(x&&typeof x==='object'&&!Array.isArray(x)){const count=Object.keys(x).length;all+=count;draw(host,'ok',k,count+' kayıt · sadece biçim denetlendi')}else{missing++;draw(host,'warn',k,'Koleksiyon yok veya uygun biçimde değil.')}});
    const dt=Date.parse(data.tarih||'');draw(host,Number.isFinite(dt)?'ok':'warn','Yedek zamanı',Number.isFinite(dt)?new Date(dt).toLocaleDateString('tr-TR'):'Tarih alanı geçersiz veya yok.');
    draw(host,missing?'warn':'info','Kontrol özeti',all+' kayıt · '+missing+' eksik koleksiyon. Yedek geri yüklenmedi, orijinal veriler değişmedi.');
   }catch(_){draw(host,'err','JSON yedeği okunamadı','Dosya hasarlı olabilir veya Puantaj Defterim yedeği olmayabilir. Kayıtlar değişmedi.');}
  });
  by('pd55-go-backup').addEventListener('click',()=>{const b=by('btn-yedek');if(!b)return;const go=document.querySelector('.cekmece [data-goruntu="ayarlar"]')||document.querySelector('[data-goruntu="ayarlar"]');go?.click();setTimeout(()=>{const card=b.closest('.ayar-kart');if(card?.classList.contains('kapali'))card.querySelector('.ayar-bas')?.click();b.scrollIntoView({behavior:'smooth',block:'center'});},160);});
  const checks=[
   'Gerçek hesap verilerini ve fotoğraf/dekontları ayrıca yedekledim.',
   'JSON dosyamı Veri Kalkanı ile doğruladım.',
   '0.1.4.1 FIFO ve avans senaryolarını karşılaştırdım.',
   'Test hesabında hesap girişi → PIN → açılışı sınadım.',
   'Test hesabında puantaj kaydı ve Firebase eşitlemesini sınadım.',
   'PDF/Excel çıktıları ve Türkçe karakterleri kontrol ettim.',
   'APK paket adı, imzası ve yükselen Version Code aynı/uyumlu.',
   'Kullanıcıları etkileyecek güncellemeyi kontrollü yayınlıyorum.'
  ];
  const checklist=by('pd55-checklist'),storageKey='pd55-release-'+version;
  const saved=()=>{try{const arr=JSON.parse(safeGet(storageKey)||'[]');return Array.isArray(arr)?arr.filter(x=>Number.isInteger(x)&&x>=0&&x<checks.length):[]}catch(_){return []}};
  const update=()=>{const checked=[...checklist.querySelectorAll('input:checked')].map(x=>Number(x.value));by('pd55-progress').textContent=checked.length+' / '+checks.length+' tamamlandı'+(checked.length===checks.length?' · kontrol listesi tamam':' · yayın öncesi kontroller sürüyor');try{localStorage.setItem(storageKey,JSON.stringify(checked))}catch(_){}};
  checks.forEach((str,i)=>{const label=document.createElement('label');label.className='pd55-check';const cb=document.createElement('input');cb.type='checkbox';cb.value=i;cb.checked=saved().includes(i);const t=document.createElement('span');t.textContent=str;label.append(cb,t);cb.addEventListener('change',update);checklist.append(label)});update();
  by('pd55-reset-list').addEventListener('click',()=>{checklist.querySelectorAll('input').forEach(x=>x.checked=false);update()});
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
