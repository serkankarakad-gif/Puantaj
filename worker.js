// Puantaj haber ve video köprüsü. Yayındaki uygulama kökeni girilebilir.
const IZINLI_KAYNAK = "";
const izinliKokenler = new Set(["https://news.google.com","https://www.youtube.com","https://m.youtube.com"]);
const boyutSiniri = 6 * 1024 * 1024;

function hedefDogrula(ad, taban){
  try{
    const url = new URL(ad,taban);
    if(!url.username && !url.password && izinliKokenler.has(url.origin)) return url;
  }catch{}
  return null;
}
export default {
  async fetch(istek){
    const basliklar = {
      "access-control-allow-origin":IZINLI_KAYNAK || "*",
      "content-type":"text/plain; charset=utf-8",
      "x-content-type-options":"nosniff",
      "content-security-policy":"default-src 'none'; sandbox",
      "vary":"Origin"
    };
    const cevap = (govde,status) => new Response(govde,{status,headers:basliklar});
    if(istek.method!=="GET")return cevap("Yalnızca GET desteklenir",405);
    if(IZINLI_KAYNAK && istek.headers.get("Origin")!==IZINLI_KAYNAK)return cevap("İzin yok",403);
    let hedef = hedefDogrula(new URL(istek.url).searchParams.get("url"));
    if(!hedef)return cevap("Geçersiz adres",400);
    const kontrol = new AbortController();
    const zaman = setTimeout(()=>kontrol.abort(),12000);
    try{
      for(let adim=0;adim<4;adim++){
        const sonuc = await fetch(hedef.href,{redirect:"manual",signal:kontrol.signal,headers:{"accept-language":"tr-TR,tr;q=0.9","accept":"text/html,application/xml,text/xml,*/*;q=0.4"}});
        if([301,302,303,307,308].includes(sonuc.status)){
          const adres=sonuc.headers.get("location");
          await sonuc.body?.cancel();
          hedef=adres && hedefDogrula(adres,hedef);
          if(!hedef)return cevap("Yönlendirme desteklenmiyor",502);
          continue;
        }
        if(!sonuc.ok){await sonuc.body?.cancel();return cevap("Kaynak yanıt vermedi",502);}
        if(Number(sonuc.headers.get("content-length"))>boyutSiniri){await sonuc.body?.cancel();return cevap("İçerik çok büyük",413);}
        const okur=sonuc.body?.getReader(), parcalar=[];
        let toplam=0;
        if(okur)while(true){
          const {done,value}=await okur.read();
          if(done)break;
          toplam+=value.byteLength;
          if(toplam>boyutSiniri){await okur.cancel();return cevap("İçerik çok büyük",413);}
          parcalar.push(value);
        }
        return cevap(new Blob(parcalar),200);
      }
      return cevap("Çok fazla yönlendirme",502);
    }catch{return cevap("Kaynak alınamadı",502);}
    finally{clearTimeout(zaman);}
  }
};
