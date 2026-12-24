// Seyrüsefer: Adalar (Kınalıada, Burgazada, Heybeliada, Büyükada) sefer listesi. Çerçeve yok; saat hesabı cihazda, İstanbul saatine göre.
"use strict";

// Adalar batıdan doğuya (hedef ada şeridi bu sırada).
const ADALAR = ["Kınalıada", "Burgazada", "Heybeliada", "Büyükada"];
const VARSAYILAN_ADA = "Büyükada";
const ANA_ISKELELER = ["Maltepe", "Bostancı", "Kartal"];
const KARA_DIGER = ["Kadıköy", "Kabataş", "Beşiktaş"];
const FIRMA_SINIF = { "Şehir Hatları": "f-sh", "Mavi Marmara": "f-mm", "Prenstur": "f-pt" };
const KAYNAK_AD = { sehirhatlari: "Şehir Hatları", mavimarmara: "Mavi Marmara", prenstur: "Prenstur", tatiller: "Tatil listesi" };
const RESMI_LINKLER = [
  ["Şehir Hatları Adalar tarifeleri", "https://sehirhatlari.istanbul/tr/seferler/ic-hatlar/adalar-hatlari/"],
  ["Mavi Marmara tarifeleri", "https://mavimarmara.net/tarifeler/"],
  ["Prenstur tarifesi (Kartal)", "https://www.prenstur.net/index3e95.html?option=com_content&view=article&id=75&Itemid=477"],
  ["Şehir Hatları iptal seferler", "https://sehirhatlari.istanbul/tr/iptal-seferler"],
];

// ---------- Saat / gün hesabı (saf fonksiyonlar, node'da test edilebilir) ----------

// "2026-11-08T21:30" gibi bir metni İstanbul yerel saati olarak yorumlar.
function saatiCoz(metin) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(metin || "");
  return m ? { tarih: m[1], dk: Number(m[2]) * 60 + Number(m[3]) } : null;
}

// Gerçek an: Europe/Istanbul tarih ve dakika (cihaz saat dilimi kullanılmaz).
function istanbulSimdi() {
  const parcalar = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date());
  const p = {};
  for (const x of parcalar) p[x.type] = x.value;
  return { tarih: `${p.year}-${p.month}-${p.day}`, dk: Number(p.hour) * 60 + Number(p.minute) };
}

// "24:35" -> "00:35" (gece seferi)
function saatGoster(saat) {
  const [h, m] = saat.split(":").map(Number);
  return h >= 24 ? `${String(h - 24).padStart(2, "0")}:${String(m).padStart(2, "0")}` : saat;
}
function geceMi(saat) { return Number(saat.split(":")[0]) >= 24; }
function saatHtml(saat, gece) {
  return esc(saatGoster(saat)) + (gece || geceMi(saat) ? ' <small class="gece">gece</small>' : "");
}

function oncekiGun(tarih) {
  const [y, m, d] = tarih.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

function sonrakiGun(tarih) {
  const [y, m, d] = tarih.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return t.toISOString().slice(0, 10);
}

// Gün tipi: tatil ve Pazar -> "pazar", Cumartesi -> "cumartesi", diğerleri "hafta_ici".
function gunTipi(tarih, tatiller) {
  if ((tatiller || []).includes(tarih)) return "pazar";
  const [y, m, d] = tarih.split("-").map(Number);
  const gun = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return gun === 0 ? "pazar" : gun === 6 ? "cumartesi" : "hafta_ici";
}

// "HH:MM" (input type=time) -> {tarih, dk}; seçilen an şimdiden önceyse ertesi gün. Geçersizse null.
function hedefZamani(saatStr, simdi) {
  const m = /^(\d{2}):(\d{2})$/.exec(saatStr || "");
  if (!m || !simdi || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const d = Number(m[1]) * 60 + Number(m[2]);
  return { tarih: d < simdi.dk ? sonrakiGun(simdi.tarih) : simdi.tarih, dk: d };
}

function dk(saat) {
  const [h, m] = saat.split(":").map(Number);
  return h * 60 + m;
}

// Yolculuk süresi: "1 saat 10 dakika" / "35 dakika" / "1 saat"; varış yoksa veya süre bozuksa "".
function sureMetni(kalkis, varis) {
  if (!kalkis || !varis) return "";
  let fark = dk(varis) - dk(kalkis);
  if (fark < 0) fark += 1440;
  if (!(fark > 0 && fark <= 300)) return "";
  const sa = Math.floor(fark / 60), d = fark % 60;
  return [sa ? `${sa} saat` : "", d ? `${d} dakika` : ""].filter(Boolean).join(" ");
}

function bilgiMetni(s) {
  const sure = sureMetni(s.kalkis, s.varis);
  return [s.varis ? `varış ${saatGoster(s.varis)}${sure ? ` (${sure})` : ""}` : "", s.not].filter(Boolean).join(" · ");
}

// Yön seçili adaya göre hesaplanır (veri "yon" alanı kullanılmaz): adaya gidiş = varış seçili ada.
function seferYonu(s, ada) {
  return s.varis_iskele === ada ? "adaya" : s.kalkis_iskele === ada ? "adadan" : null;
}

// Seferin "öteki" iskelesi (seçili ada dışındaki uç); sefer seçili adaya değmiyorsa null.
function digerIskele(s, ada) {
  const y = seferYonu(s, ada);
  return y === "adadan" ? s.varis_iskele : y === "adaya" ? s.kalkis_iskele : null;
}

// Seçili adaya göre filtre iskeleleri: ana (kara) iskeleler + diğerleri (Kadıköy, Kabataş, öteki adalar); kendisi yok.
function anaIskeleler(ada) { return ANA_ISKELELER.filter((p) => p !== ada); }
function digerIskeleler(ada) { return KARA_DIGER.concat(ADALAR.filter((p) => p !== ada)); }
function tumIskeleler(ada) { return anaIskeleler(ada).concat(digerIskeleler(ada)); }

// Kayıtlı iskele listesini seçili ada için temizler: bilinmeyen/kendisi/tekrar atılır; boş kalırsa varsayılan.
function seciliTemizle(liste, ada) {
  const gecerli = tumIskeleler(ada);
  const t = (Array.isArray(liste) ? liste : []).filter((p, i, a) => gecerli.includes(p) && a.indexOf(p) === i);
  return t.length ? t : anaIskeleler(ada);
}

function adaGecerli(ada) { return ADALAR.includes(ada) ? ada : VARSAYILAN_ADA; }

function gunSeferleri(veri, yon, secili, tarih, ada) {
  ada = adaGecerli(ada);
  const tip = gunTipi(tarih, veri.tatiller);
  return veri.seferler
    .filter((s) => seferYonu(s, ada) === yon && s.gunler.includes(tip) && secili.includes(digerIskele(s, ada)))
    .sort((a, b) => dk(a.kalkis) - dk(b.kalkis) || a.firma.localeCompare(b.firma, "tr"));
}

function dkYaz(toplamDk) {
  return `${String(Math.floor(toplamDk / 60)).padStart(2, "0")}:${String(toplamDk % 60).padStart(2, "0")}`;
}

// Dünün gün tipine göre kalkışı >= 24:00 olan seferler, bugünün ilk saatlerine (00:xx, "gece") çekilir.
function dunGeceSeferleri(veri, yon, secili, tarih, ada) {
  const dun = oncekiGun(tarih);
  return gunSeferleri(veri, yon, secili, dun, ada)
    .filter((s) => dk(s.kalkis) >= 1440)
    .map((s) => Object.assign({}, s, {
      kalkis: dkYaz(dk(s.kalkis) - 1440),
      varis: s.varis ? dkYaz(dk(s.varis) - 1440) : s.varis,
      gece: true,
    }));
}

// Bugünün listesi: dünün gece seferleri + bugünün tüm seferleri (24+ olanlar sonda, "gece").
// "Şimdi" = İstanbul takvim günü + dakikası; sabit gün sınırı yok.
function listeHesapla(veri, yon, secili, simdi, ada) {
  ada = adaGecerli(ada);
  const bugun = dunGeceSeferleri(veri, yon, secili, simdi.tarih, ada)
    .concat(gunSeferleri(veri, yon, secili, simdi.tarih, ada))
    .sort((a, b) => dk(a.kalkis) - dk(b.kalkis) || a.firma.localeCompare(b.firma, "tr"));
  const siradaki = bugun.findIndex((s) => dk(s.kalkis) >= simdi.dk);
  const yarinGun = sonrakiGun(simdi.tarih);
  const yarinSeferleri = gunSeferleri(veri, yon, secili, yarinGun, ada).filter((s) => dk(s.kalkis) < 1440);
  const sonuc = { bugun, siradaki, yarin: [], yarinIlk: yarinSeferleri.slice(0, 3), bugunBitti: siradaki === -1 };
  if (sonuc.bugunBitti) {
    // yarının yalnız <24:00 seferleri (24+ olanlar yarının listesine ait gece seferleri değil, zaten bugünün listesinde)
    sonuc.yarin = yarinSeferleri.slice(0, 8);
  }
  return sonuc;
}

// Bugün yaklaşan sefer varsa son seferin bilgisi, yoksa null.
function seferKimlik(s) { return `${s.kalkis}|${s.firma}|${s.kalkis_iskele}`; }
function sonSeferBilgisi(r) {
  if (!r || !r.bugun || !r.bugun.length || r.siradaki === -1) return null;
  const kalanSayi = r.bugun.length - r.siradaki;
  return { sefer: r.bugun[r.bugun.length - 1], kalanSayi, siradakiSonMu: r.siradaki === r.bugun.length - 1 };
}
function sonSeferTusu(b) {
  if (!b) return "";
  const s = b.sefer;
  const etiket = b.siradakiSonMu ? "🌙 Son vapur bu" : `🌙 Son vapur ${saatHtml(s.kalkis, s.gece)}`;
  const aria = `Bugünün son vapuru: ${saatGoster(s.kalkis)}${geceMi(s.kalkis) || s.gece ? " gece" : ""} ${s.kalkis_iskele} → ${s.varis_iskele} ${s.firma}`;
  return `<button type="button" class="son-tus baslik-hap" id="son-tus" data-hedef="${esc(seferKimlik(s))}" aria-label="${esc(aria)}">${etiket}</button>`;
}

function kalanMetni(kalkis, simdiDk) {
  const fark = dk(kalkis) - simdiDk;
  if (fark < 0) return "kalktı";
  if (fark === 0) return "şimdi kalkıyor";
  if (fark < 60) return `${fark} dk sonra`;
  return `${Math.floor(fark / 60)} sa ${fark % 60} dk sonra`;
}

// Kalan dakikaya göre aciliyet: 0-15 kırmızı, 16-20 turuncu.
function aciliyet(kalanDk) {
  if (kalanDk >= 0 && kalanDk <= 15) return "kirmizi";
  if (kalanDk > 15 && kalanDk <= 20) return "turuncu";
  return "";
}

// ---------- Veri güncelliği ----------
const ESKI_GUN = 14;

function istanbulGunu(iso) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

function gunFarki(tarih1, tarih2) {
  const t = (x) => { const [y, m, d] = x.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(tarih1) - t(tarih2)) / 86400000);
}

// Tarife kaynaklarının (tatiller hariç) son başarılı çekim zamanlarına göre güncellik.
function guncellikDurumu(veri, bugunTarih) {
  const yedek = veri.son_degisiklik || veri.son_kontrol;
  const firmaEn = {}; // firma -> en eski son_basari
  let enEski = null;
  for (const [ad, k] of Object.entries(veri.kaynaklar || {})) {
    if (ad === "tatiller") continue;
    const t = k.son_basari || yedek;
    if (!t) continue;
    const firma = KAYNAK_AD[ad.replace(/-.*/, "")] || ad;
    if (!firmaEn[firma] || t < firmaEn[firma]) firmaEn[firma] = t;
    if (!enEski || t < enEski) enEski = t;
  }
  if (!enEski) return null;
  const fark = gunFarki(bugunTarih, istanbulGunu(enEski));
  const eskiFirmalar = Object.entries(firmaEn)
    .filter(([, t]) => gunFarki(bugunTarih, istanbulGunu(t)) > ESKI_GUN).map(([f]) => f);
  return { enEski, fark, eski: fark > ESKI_GUN, eskiFirmalar };
}

// ---------- Harita bağlantıları ----------

// Firmanın o iskeledeki noktası (yoksa iskelenin ilk noktası).
function noktaBul(iskeleler, iskele, firma) {
  const i = iskeleler && iskeleler.iskeleler && iskeleler.iskeleler[iskele];
  if (!i) return null;
  return i.noktalar[firma] || Object.values(i.noktalar)[0] || null;
}

function haritaLink(lat, lng, mod) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=${mod}`;
}

// Adalar -> yürüyerek, karadaki iskeleler -> toplu taşıma.
function iskeleModu(iskeleler, iskele) {
  const i = iskeleler && iskeleler.iskeleler && iskeleler.iskeleler[iskele];
  return i && i.kara ? "transit" : "walking";
}

// ---------- Görünüm ----------

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function yolLinki(s, iskeleler) {
  const nokta = noktaBul(iskeleler, s.kalkis_iskele, s.firma);
  if (!nokta) return "";
  return haritaLink(nokta.lat, nokta.lng, iskeleModu(iskeleler, s.kalkis_iskele));
}

function yolDugmesi(s, iskeleler, sinif) {
  const l = yolLinki(s, iskeleler);
  return l ? `<a class="${sinif}" href="${l}" target="_blank" rel="noopener">📍 Yol tarifi</a>` : "";
}

// Seferin KARA tarafındaki iskelenin otoparkı (adalar kara değil -> null).
// Kalkış karada (adaya gidiş): arabayla otoparka (driving); varış karada (adadan çıkış): yürüyerek (walking).
function otoparkBilgisi(s, iskeleler) {
  if (!s || !iskeleler || !iskeleler.iskeleler) return null;
  const karaKalkis = !ADALAR.includes(s.kalkis_iskele);
  const kara = karaKalkis ? s.kalkis_iskele : s.varis_iskele;
  const yon = karaKalkis ? "adaya" : "adadan";
  const i = iskeleler.iskeleler[kara];
  if (!i || !i.kara) return null;
  const nokta = noktaBul(iskeleler, kara, s.firma);
  const o = nokta && nokta.otopark && nokta.otopark[0];
  if (!o) return null;
  const link = haritaLink(o.lat, o.lng, yon === "adaya" ? "driving" : "walking");
  return { ad: o.ad, mesafe: o.mesafe_m, link, iskele: kara };
}

// Yuvarlak "P" düğmesi + Yol tarifi hapı, sağda tek grup.
function yolGrubu(s, iskeleler, sinif) {
  const o = otoparkBilgisi(s, iskeleler);
  const etiket = o ? esc(`Otopark: ${o.ad} · ${o.mesafe} m`) : "";
  const p = o ? `<a class="park-dugme" href="${o.link}" target="_blank" rel="noopener" aria-label="${etiket}" title="${etiket}"><svg viewBox="0 0 100 100" width="44" height="44" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="50" fill="#0073e6"/><circle cx="50" cy="50" r="44" fill="none" stroke="#fff" stroke-width="3"/><path fill="#fff" fill-rule="evenodd" d="M34 24H56A19 19 0 0 1 56 62H46V76H34ZM46 35V51H55A8 8 0 0 0 55 35Z"/></svg></a>` : "";
  const y = yolDugmesi(s, iskeleler, sinif);
  return p || y ? `<span class="yol-grup">${p}${y}</span>` : "";
}

// Hedef ada şeridi: 4 parçalı seçici (batıdan doğuya), seçili ada dolu.
function adaSeridiHtml(ada) {
  return ADALAR.map((a) => `<button type="button" role="tab" data-ada="${esc(a)}" aria-selected="${a === ada}" aria-label="${esc(a)}">${esc(a)}</button>`).join("");
}

function rozet(firma, ek) {
  return `<span class="rozet ${FIRMA_SINIF[firma] || ""}">${esc(firma)}${ek ? " · " + esc(ek) : ""}</span>`;
}

// Kompakt tek satır (yarın önizlemesi): "06:20 Büyükada → Bostancı · Mavi Marmara"
function kompaktSatir(s) {
  return `<li class="kompakt-satir"><span class="nokta ${FIRMA_SINIF[s.firma] || ""}"></span><span class="saat">${esc(s.kalkis)}</span> ${esc(s.kalkis_iskele)} → ${esc(s.varis_iskele)} <span class="firma">· ${esc(s.firma)}</span></li>`;
}

const ARA_DURAK_METNI = "Ara duraklar var, varış saatini kontrol ediniz";
function araDurakMetni(s) {
  return Array.isArray(s.ara_durak) && s.ara_durak.length > 0 ? ARA_DURAK_METNI : "";
}

function gecmisGorunen(gecmis, durum) {
  if (gecmis.length === 1) return durum.gecmisGizli ? [] : gecmis;
  return (durum.eskiAcik ? gecmis.slice(0, -1) : []).concat(gecmis.slice(-1));
}
function gecmisBaslik(gecmis, durum) {
  if (!gecmis.length) return '<span class="baslik-bos"></span>';
  const tek = gecmis.length === 1;
  const acik = tek ? !durum.gecmisGizli : !!durum.eskiAcik;
  const n = gecmis.length - (tek ? 0 : 1);
  return `<h2><button class="baslik-dugme baslik-hap" id="eski-dugme"${tek ? ' data-tek="1"' : ""} aria-expanded="${acik}">Geçmiş Seferler (${n}) ${acik ? "▴" : "▾"}</button></h2>`;
}
// "Saat seç" hapı (şeffaf time input hapın üstünde); seçiliyse saat + ✕ (şimdiye dön).
function saatTusu(hedef, bugunTarih) {
  if (!hedef) return '<label class="baslik-hap saat-tus">🕐 Saat seç<input type="time" id="saat-sec" aria-label="Saat seç"></label>';
  const t = dkYaz(hedef.dk);
  return `<span class="saat-grup"><label class="baslik-hap saat-tus">🕐 ${t}<input type="time" id="saat-sec" aria-label="Saat seç" value="${t}"></label><button type="button" id="saat-sifirla" class="saat-x" aria-label="Şimdiye dön">✕</button></span>`;
}
function siradakiKart(s, simdi, iskeleler, planli) {
  const bilgi = bilgiMetni(s);
  const kalanDk = dk(s.kalkis) - simdi.dk;
  const acil = planli ? "" : aciliyet(kalanDk);
  return `<div class="kart siradaki${acil ? " acil-" + acil : ""}" id="siradaki" data-sefer="${esc(seferKimlik(s))}">
    <div class="buyuk"><span class="saat">${saatHtml(s.kalkis, s.gece)}</span>${planli ? "" : `<span class="kalan">${kalanMetni(s.kalkis, simdi.dk)}</span>`}</div>
    ${acil ? `<div class="acil-uyari" role="alert">⚠️ ${kalanDk === 0 ? "Şimdi kalkıyor" : `Son ${kalanDk} dakika`} ⚠️</div>` : ""}
    <div class="rota">${esc(s.kalkis_iskele)} → ${esc(s.varis_iskele)}</div>
    ${bilgi ? `<div class="not">${esc(bilgi)}</div>` : ""}
    ${araDurakMetni(s) ? `<div class="ara-durak">ⓘ ${esc(araDurakMetni(s))}</div>` : ""}
    <div class="alt-satir">${rozet(s.firma)}${yolGrubu(s, iskeleler, "hap")}</div>
  </div>`;
}

function gelecekSatir(s, simdi, iskeleler, kalanGoster) {
  const bilgi = bilgiMetni(s);
  return `<li class="satir gelecek" data-sefer="${esc(seferKimlik(s))}"><div class="sol"><span class="saat">${saatHtml(s.kalkis, s.gece)}</span></div>
    <div class="orta"><div class="rota">${esc(s.kalkis_iskele)} → ${esc(s.varis_iskele)}</div>
    <div class="alt-satir">${rozet(s.firma, kalanGoster ? kalanMetni(s.kalkis, simdi.dk) : "")}${bilgi ? `<span class="not">${esc(bilgi)}</span>` : ""}${araDurakMetni(s) ? `<span class="not ara-durak">ⓘ ${esc(araDurakMetni(s))}</span>` : ""}${yolGrubu(s, iskeleler, "hap kucuk")}</div></div></li>`;
}

if (typeof document !== "undefined") {
  // localStorage erişimi (gizli sekme vb. durumlarda hata verebilir)
  const lsOku = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsYaz = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  let kayitliSecili = null;
  try { kayitliSecili = JSON.parse(lsOku("secili") || "null"); } catch (e) {}
  const baslangicAda = adaGecerli(lsOku("ada"));
  const durum = {
    ada: baslangicAda,
    yon: lsOku("yon") === "adaya" ? "adaya" : "adadan",
    secili: seciliTemizle(kayitliSecili, baslangicAda),
    digerAcik: lsOku("digerAcik") === "1",
    eskiAcik: false,
    hedef: null,
    gecmisGizli: false,
    veri: null, iskeleler: null,
  };
  const testSaat = saatiCoz(new URLSearchParams(location.search).get("t"));
  const simdiAl = () => testSaat || istanbulSimdi();
  const $ = (id) => document.getElementById(id);

  function kaydet() {
    lsYaz("yon", durum.yon);
    lsYaz("ada", durum.ada);
    lsYaz("secili", JSON.stringify(durum.secili));
    lsYaz("digerAcik", durum.digerAcik ? "1" : "0");
  }

  function adaSeridiCiz() { $("ada-serit").innerHTML = adaSeridiHtml(durum.ada); }

  function filtreCiz() {
    const cip = (p) => `<button class="chip" data-iskele="${p}" aria-pressed="${durum.secili.includes(p)}">${p}</button>`;
    $("filtre").innerHTML =
      `<div class="chip-satir">${anaIskeleler(durum.ada).map(cip).join("")}<button class="chip diger" data-diger="1" aria-expanded="${durum.digerAcik}">Diğer ${durum.digerAcik ? "▲" : "▼"}</button></div>` +
      (durum.digerAcik ? `<div class="chip-satir diger-satir">${digerIskeleler(durum.ada).map(cip).join("")}</div>` : "");
  }

  // Sayfa altı: "İskelelere yol tarifi" (seçili adanın iskeleleri + seçili öteki iskeleler)
  function iskeleBaslikCiz() {
    const kutu = $("iskele-yol");
    if (!durum.iskeleler) { kutu.hidden = true; return; }
    const parcalar = [];
    const adaIskele = durum.iskeleler.iskeleler[durum.ada];
    for (const [firma, n] of Object.entries(adaIskele ? adaIskele.noktalar : {})) {
      parcalar.push(`<a class="hap kucuk" href="${haritaLink(n.lat, n.lng, "walking")}" target="_blank" rel="noopener">📍 ${esc(durum.ada)} · ${esc(firma)}</a>`);
    }
    for (const p of durum.secili) {
      const i = durum.iskeleler.iskeleler[p];
      if (!i || p === durum.ada) continue;
      const n = Object.values(i.noktalar)[0];
      parcalar.push(`<a class="hap kucuk" href="${haritaLink(n.lat, n.lng, iskeleModu(durum.iskeleler, p))}" target="_blank" rel="noopener">📍 ${esc(p)}</a>`);
    }
    kutu.innerHTML = `<h2>İskelelere yol tarifi</h2><div class="hap-sarmal">${parcalar.join("")}</div>`;
    kutu.hidden = false;
  }

function ciz(kaydir) {
    if (!durum.veri) return;
    const gercek = simdiAl();
    if (durum.hedef && (durum.hedef.tarih < gercek.tarih || (durum.hedef.tarih === gercek.tarih && durum.hedef.dk < gercek.dk))) durum.hedef = null;
    const simdi = durum.hedef || gercek;
    const planli = !!durum.hedef;
    const yarinMi = planli && durum.hedef.tarih !== gercek.tarih;
    const baslikMetni = planli ? `${yarinMi ? "Yarın " : ""}${dkYaz(durum.hedef.dk)} SONRASI İLK Sefer` : "SIRADAKİ Sefer";
    const sBaslik = `<div class="gecmis-baslik"><h2>${baslikMetni}</h2>${saatTusu(durum.hedef, gercek.tarih)}</div>`;
    const r = listeHesapla(durum.veri, durum.yon, durum.secili, simdi, durum.ada);
    if (!durum.secili.length) { r.bugun = []; r.siradaki = -1; r.yarin = []; r.bugunBitti = true; r.hepsiFiltreli = true; }
    for (const y of ["adadan", "adaya"]) $("sekme-" + y).setAttribute("aria-selected", String(y === durum.yon));
    $("yukleniyor").hidden = true;

    const bolge = [];
    const kesim = r.siradaki === -1 ? r.bugun.length : r.siradaki;
    const gecmis = r.bugun.slice(0, kesim);
    let sonraki = null;

    const tus = sonSeferTusu(sonSeferBilgisi(r));
    if (gecmis.length || tus) {
      const baslik = gecmisBaslik(gecmis, durum);
      bolge.push(`<section class="bolum gecmis-bolum"><div class="gecmis-baslik">${baslik}${tus}</div>
        ${gecmis.length ? `<ul class="kompakt-liste">${gecmisGorunen(gecmis, durum).map(kompaktSatir).join("")}</ul>` : ""}</section>`);
    }
    if (r.siradaki !== -1) {
      sonraki = r.bugun[r.siradaki];
      bolge.push(`<section class="bolum">${sBaslik}${siradakiKart(sonraki, simdi, durum.iskeleler, planli)}</section>`);
      const gelecek = r.bugun.slice(r.siradaki + 1);
      if (gelecek.length) {
        bolge.push(`<section class="bolum"><h2>Gelecek Seferler</h2><ul class="kart cam-liste">${gelecek.map((s) => gelecekSatir(s, simdi, durum.iskeleler, !planli)).join("")}</ul></section>`);
      }
      if (r.yarinIlk.length) {
        bolge.push(`<section class="bolum yarin-onizleme"><h2>Yarın ilk seferler</h2><ul class="kompakt-liste">${r.yarinIlk.map(kompaktSatir).join("")}</ul></section>`);
      }
    } else {
      bolge.push(`<section class="bolum">${sBaslik}<div class="kart bos" id="siradaki">${r.hepsiFiltreli ? "Tüm iskeleler filtrelendi" : planli ? `${dkYaz(durum.hedef.dk)} sonrası ${yarinMi ? "yarın" : "bugün"} sefer yok` : r.bugun.length ? "Bugün başka sefer yok" : "Seçili iskeleler için bugün sefer yok"}</div></section>`);
      if (r.yarin.length) {
        sonraki = r.yarin[0];
        bolge.push(`<section class="bolum"><h2>Yarın ilk seferler</h2><ul class="kart cam-liste">${r.yarin.map((s) => gelecekSatir(s, simdi, durum.iskeleler, false)).join("")}</ul></section>`);
      }
    }
    $("liste").innerHTML = bolge.join("");
    const ed = $("eski-dugme");
    if (ed) ed.addEventListener("click", () => { if (ed.dataset.tek) durum.gecmisGizli = !durum.gecmisGizli; else durum.eskiAcik = !durum.eskiAcik; ciz(false); });
    const ss = $("saat-sec");
    if (ss) {
      const uygula = () => { if (!ss.value) return; const h = hedefZamani(ss.value, simdiAl()); if (!h || (durum.hedef && durum.hedef.dk === h.dk && durum.hedef.tarih === h.tarih)) return; durum.hedef = h; ciz(true); };
      ss.addEventListener("blur", uygula);
      ss.addEventListener("change", () => { if (document.activeElement !== ss) uygula(); });
    }
    const sx = $("saat-sifirla");
    if (sx) sx.addEventListener("click", () => { durum.hedef = null; ciz(true); });
    const st = $("son-tus");
    if (st) st.addEventListener("click", (e) => {
      e.stopPropagation();
      const hedef = st.dataset.hedef;
      const el = Array.from(document.querySelectorAll("[data-sefer]")).find((x) => x.dataset.sefer === hedef);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("vurgu"); void el.offsetWidth; el.classList.add("vurgu");
      setTimeout(() => el.classList.remove("vurgu"), 1500);
    });

    if (kaydir) {
      const el = $("siradaki");
      if (el) {
        const r2 = el.getBoundingClientRect();
        const gorunur = window.innerHeight;
        window.scrollTo(0, Math.max(0, r2.top + window.scrollY - (gorunur - r2.height) / 2));
      }
    }
    const t = $("test");
    t.hidden = !testSaat;
    t.textContent = testSaat ? `Test saati: ${testSaat.tarih} ${String(Math.floor(testSaat.dk / 60)).padStart(2, "0")}:${String(testSaat.dk % 60).padStart(2, "0")}` : "";
  }

  // Başlık altındaki güncellik satırı
  function guncellikCiz() {
    const el = $("guncellik");
    const v = durum.veri;
    if (!v || !v.kaynaklar) { el.hidden = true; return; }
    const g = guncellikDurumu(v, simdiAl().tarih);
    if (!g) { el.hidden = true; return; }
    const tarihTr = (iso) => new Date(iso).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "short", year: "numeric" });
    const gorece = g.fark <= 0 ? "bugün" : `${g.fark} gün önce`;
    const parcalar = [`Tarifeler: ${tarihTr(g.enEski)} (${gorece})`];
    if (v.son_degisiklik) parcalar.push(`Tarife değişikliği: ${tarihTr(v.son_degisiklik)}`);
    for (const f of g.eskiFirmalar) parcalar.push(`${f}: eski veri`);
    if (g.eski) parcalar.push("Tarifeler güncel olmayabilir");
    el.textContent = parcalar.join(" · ");
    el.className = "guncellik" + (g.eski ? " uyari" : "");
    el.hidden = false;
  }

  function altCiz() {
    const v = durum.veri;
    const parcalar = [];
    if (v) {
      const gd = guncellikDurumu(v, simdiAl().tarih);
      if (gd && gd.eskiFirmalar.length) {
        parcalar.push(`<p class="uyari">Uyarı: şu kaynaklar uzun süredir güncellenemedi, eski veri kullanılıyor: ${gd.eskiFirmalar.map(esc).join(", ")}.</p>`);
      }
      if (v.kaynaklar.prenstur && v.kaynaklar.prenstur.degisti) {
        parcalar.push('<p class="uyari">Prenstur tarifesi değişmiş olabilir; gösterilen saatler eski olabilir.</p>');
      }
      if (v.notlar && v.notlar.Prenstur) parcalar.push(`<p>${esc(v.notlar.Prenstur)}</p>`);
      const g = new Date(v.son_kontrol || v.guncelleme);
      const metin = isNaN(g) ? "" : g.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "medium", timeStyle: "short" });
      parcalar.push(`<p>Veri: ${esc(metin)}</p>`);
    }
    parcalar.push('<div class="linkler">' + RESMI_LINKLER.map(([ad, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(ad)}</a>`).join("") + "</div>");
    parcalar.push("<p>Resmi değildir, sefer öncesi firmayı kontrol edin.</p>");
    $("alt").innerHTML = parcalar.join("");
  }

  document.querySelector(".sekmeler").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-yon]");
    if (!b) return;
    durum.yon = b.dataset.yon; kaydet(); iskeleBaslikCiz(); ciz(true);
  });
  $("ada-serit").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-ada]");
    if (!b || b.dataset.ada === durum.ada) return;
    durum.ada = adaGecerli(b.dataset.ada);
    durum.secili = seciliTemizle(durum.secili, durum.ada);
    durum.eskiAcik = false; durum.gecmisGizli = false;
    kaydet(); adaSeridiCiz(); filtreCiz(); iskeleBaslikCiz(); ciz(true);
  });
  $("filtre").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.diger) {
      durum.digerAcik = !durum.digerAcik;
    } else {
      const p = b.dataset.iskele;
      durum.secili = durum.secili.includes(p) ? durum.secili.filter((x) => x !== p) : durum.secili.concat(p);
    }
    kaydet(); filtreCiz(); iskeleBaslikCiz(); ciz(true);
  });

  async function yukle() {
    const [v, i] = await Promise.all([
      fetch("data/seferler.json").then((r) => r.json()),
      fetch("data/iskeleler.json").then((r) => r.json()).catch(() => null),
    ]);
    durum.veri = v; durum.iskeleler = i;
    adaSeridiCiz(); filtreCiz(); iskeleBaslikCiz(); altCiz(); guncellikCiz(); ciz(true);
  }

  adaSeridiCiz();
  filtreCiz();
  altCiz();
  yukle().catch(() => { $("yukleniyor").textContent = "Veri yüklenemedi. İnternet bağlantısını kontrol edin."; });
  setInterval(() => { ciz(false); guncellikCiz(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ciz(false); });
  // Service worker: güncellemeyi hemen al, yeni sürüm devralınca BİR kez yeniden yükle
  let swKayit = null;
  if ("serviceWorker" in navigator) {
    let yenilendi = false;
    const eskiDenetleyici = !!navigator.serviceWorker.controller; // ilk kurulumda yeniden yükleme gerekmez
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (yenilendi || !eskiDenetleyici) return;
      yenilendi = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      swKayit = reg;
      reg.update().catch(() => {});
    }).catch(() => {});
    document.addEventListener("visibilitychange", () => { if (!document.hidden && swKayit) swKayit.update().catch(() => {}); });
  }

  // Yenile düğmesi: önbelleği sil, sayfayı (varsa ?t= korunarak) yeniden yükle
  $("yenile").addEventListener("click", async () => {
    const toast = $("toast");
    if (!navigator.onLine) {
      toast.textContent = "Bağlantı yok";
      toast.hidden = false;
      setTimeout(() => { toast.hidden = true; }, 2500);
      return;
    }
    $("yenile").classList.add("doner");
    try { if (swKayit) await swKayit.update(); } catch (e) {}
    try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {}
    const p = new URLSearchParams();
    const t = new URLSearchParams(location.search).get("t");
    if (t) p.set("t", t);
    p.set("r", Date.now());
    location.replace(location.pathname + "?" + p.toString());
  });
}

if (typeof module !== "undefined") {
  module.exports = { ADALAR, seferYonu, digerIskele, anaIskeleler, digerIskeleler, tumIskeleler, seciliTemizle, adaGecerli, adaSeridiHtml, hedefZamani, saatTusu, guncellikDurumu, saatGoster, saatiCoz, gunTipi, sonrakiGun, listeHesapla, sonSeferBilgisi, sonSeferTusu, seferKimlik, gunSeferleri, kalanMetni, aciliyet, haritaLink, noktaBul, otoparkBilgisi, sureMetni, araDurakMetni, siradakiKart, gelecekSatir, gecmisBaslik, gecmisGorunen };
}
