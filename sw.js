/* Puantaj Defterim — sürümün sayfası, stili ve kodu birlikte devralınır. */
const SW_SURUM = "0.1.6.32";
const KAPSAM = self.registration.scope;
const KASA_ON_EK = "puantaj-defter:"+new URL(KAPSAM).pathname+":";
const KASA = KASA_ON_EK+SW_SURUM;
const DOSYALAR = ["index.html","style.css","app.js","firebase-config.js","sabitler.js",
  "manifest.webmanifest","pin-arka-fotograf.webp","font-liberationsans-regular.js","font-liberationsans-bold.js"];
const varliklar = new Set(DOSYALAR.map(ad=>new URL(ad,KAPSAM).href));
const indeks = new URL("index.html",KAPSAM).href;
self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(KASA);
    await cache.addAll([...varliklar].map(url=>new Request(url,{cache:"reload"})));
  })());
});
self.addEventListener("message",event=>{
  if(event.data?.tip==="SKIP_WAITING")event.waitUntil(self.skipWaiting());
  if(event.data?.tip==="GET_VERSION")event.ports[0]?.postMessage({surum:SW_SURUM});
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()){
      if(name===KASA)continue;
      if(name.startsWith(KASA_ON_EK)){await caches.delete(name);continue;}
      if(/^puantaj-\d+(?:\.\d+){3}$/.test(name)){
        const old=await caches.open(name);
        if(await old.match(indeks))await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin){
    const kutuphane=/^https:\/\/(www\.gstatic\.com\/firebasejs\/|cdn\.sheetjs\.com\/|cdnjs\.cloudflare\.com\/|cdn\.jsdelivr\.net\/npm\/tesseract)/;
    if(!kutuphane.test(url.href))return;
    event.respondWith((async()=>{
      const cache=await caches.open(KASA);
      const hit=await cache.match(request);
      if(hit)return hit;
      const result=await fetch(request);
      if(result.ok || result.type==="opaque"){try{await cache.put(request,result.clone());}catch(_){}}
      return result;
    })());
    return;
  }
  if(url.searchParams.has("pd51_version_check"))return;
  const canonical=url.origin+url.pathname;
  const isEntry=request.mode==="navigate" && (canonical===KAPSAM || canonical===indeks);
  if(!isEntry && !varliklar.has(canonical))return;
  event.respondWith((async()=>{
    const cache=await caches.open(KASA);
    return (await cache.match(isEntry?indeks:canonical)) || fetch(request);
  })());
});

/* ---------- 🔔 Bildirim: arka planda göster ---------- */
const IKON = "data:image/png;base64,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";
self.addEventListener("push", e => {
  let v = {};
  try{ v = e.data ? e.data.json() : {}; }catch(err){}
  const n = v.notification || (v.data && v.data.notification) || v.data || {};
  const baslik = n.title || "Puantaj Defterim 👷";
  const secenek = {
    body: n.body || "Yeni bir duyurun var, aç bak!",
    icon: n.icon || IKON,
    badge: IKON,
    data: { url: (n.click_action || (v.fcmOptions && v.fcmOptions.link) || "./") }
  };
  secenek.vibrate = [80, 40, 80];
  secenek.tag = n.tag || ("duyuru-" + Date.now());
  if(n.image) secenek.image = n.image;
  e.waitUntil((async ()=>{
    /* Kutuya yaz: uygulama kapalıyken gelen duyuru kaybolmasın */
    try{
      const kasa = await caches.open("puantaj-duyuru");
      const c = await kasa.match("/kutu");
      let liste = [];
      try{ if(c) liste = await c.json(); }catch(err){}
      liste.push({ b: baslik, m: secenek.body, z: Date.now() });
      if(liste.length > 30) liste = liste.slice(-30);
      await kasa.put("/kutu", new Response(JSON.stringify(liste), {headers:{"content-type":"application/json"}}));
    }catch(err){}
    await self.registration.showNotification(baslik, secenek);
  })());
});

/* ═══════════════════════════════════════════════════════════════════
   🌙 AKŞAM HATIRLATMASI — uygulama KAPALIYKEN de çalışır
   ───────────────────────────────────────────────────────────────────
   Sorun: "Bugünü işlemedin" hatırlatması app.js içinde, ana ekran
   çizilirken tetikleniyordu. Yani yalnızca kullanıcı uygulamayı
   AÇTIĞINDA çalışıyordu — ama zaten açtıysa hatırlatmaya ihtiyacı yok.
   Özellik tam ihtiyaç duyulan anda (uygulama kapalıyken) sessizdi.

   Çözüm: Periodic Background Sync. Tarayıcı, uygulama kapalıyken bile
   belirli aralıklarla bu olayı tetikleyebiliyor. Destek her cihazda yok
   (Chrome/Android'de var, iOS'ta yok) — bu yüzden app.js içindeki
   mevcut kontrol de KALDIRILMADI, ikisi birlikte çalışıyor:
   destekleyen cihazda kapalıyken, desteklemeyende açılışta hatırlatır.

   Aynı gün iki kez bildirim gitmemesi için işaret paylaşılıyor
   (durt:YYYY-AA-GG anahtarı), ancak service worker localStorage'a
   erişemediği için burada Cache API üzerinden basit bir işaret tutuluyor. */
async function durtIsaretiVarMi(gun){
  try{
    const k = await caches.open("puantaj-durt");
    const y = await k.match("/durt/"+gun);
    return !!y;
  }catch(e){ return false; }
}
async function durtIsaretiKoy(gun){
  try{
    const k = await caches.open("puantaj-durt");
    await k.put("/durt/"+gun, new Response("1"));
    /* Eski işaretleri temizle: yalnızca son 3 günü tut, sonsuz birikmesin */
    const anahtarlar = await k.keys();
    if(anahtarlar.length > 3){
      anahtarlar.slice(0, anahtarlar.length-3).forEach(a=> k.delete(a));
    }
  }catch(e){}
}

self.addEventListener("periodicsync", e => {
  if (e.tag !== "aksam-hatirlatma") return;
  e.waitUntil((async ()=>{
    const simdi = new Date();
    /* Yalnızca akşam 19:00–23:00 arası. Gündüz tetiklenirse sessiz kal. */
    if (simdi.getHours() < 19 || simdi.getHours() > 22) return;
    const gun = simdi.getFullYear()+"-"+String(simdi.getMonth()+1).padStart(2,"0")+"-"+String(simdi.getDate()).padStart(2,"0");
    if (await durtIsaretiVarMi(gun)) return;
    /* Service worker kullanıcının o günü işleyip işlemediğini BİLEMEZ
       (Firestore'a erişimi yok). Bu yüzden mesaj emin bir dille değil,
       hatırlatma dilinde yazıldı — yanlışlıkla "işlemedin" demiyoruz. */
    await self.registration.showNotification("Puantaj hatırlatması 📅", {
      body: "Bugünü işledin mi usta? İki dokunuş, defter tamam 💪",
      tag: "aksam-durt",
      vibrate: [80, 40, 80],
      data: { yol: "./" }
    });
    await durtIsaretiKoy(gun);
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  let hedef = new URL("./",KAPSAM);
  try{
    const istenen = new URL(e.notification.data?.url || "./",KAPSAM);
    if(istenen.origin===self.location.origin && (istenen.pathname===hedef.pathname || istenen.pathname===new URL(indeks).pathname))hedef=istenen;
  }catch{}
  e.waitUntil((async()=>{
    const liste=await clients.matchAll({type:"window",includeUncontrolled:true});
    for(const c of liste){
      const acik=new URL(c.url);
      if([KAPSAM,indeks].includes(acik.origin+acik.pathname) && acik.search===hedef.search && acik.hash===hedef.hash)return c.focus();
    }
    return clients.openWindow(hedef.href);
  })());
});
