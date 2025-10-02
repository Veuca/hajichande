/********************* CONFIG *********************/
const SARFE_API = "https://sarfe.erfjab.com/api/prices";         // ارزهای فلت + طلا/سکه (ایرانی)
const CG_MARKETS = "https://api.coingecko.com/api/v3/coins/markets";
const CG_SEARCH  = "https://api.coingecko.com/api/v3/search";
const TOP_N = 15;  // ۱۵ ارز برتر بازار کریپتو

// ساعت/تاریخ ایران
const IR_TIME_API = "https://worldtimeapi.org/api/timezone/Asia/Tehran";

let unitUSD = true;      // نمایش کریپتو به USD یا تومان
let usdToman = null;     // نرخ دلار به تومان (از Sarfe: usd1)
let prices = null;       // Sarfe JSON
let cryptos = [];        // لیست ارزهای کریپتو

let iranEpochMs = null;  // از Time API
let fetchEpochMs = null; // زمان دریافت

const qs  = (s,root=document)=>root.querySelector(s);
const qsa = (s,root=document)=>[...root.querySelectorAll(s)];
const fmt = n => (n??0).toLocaleString("fa-IR");

/********************* THEME *********************/
function applySavedTheme(){
  const saved = localStorage.getItem("theme");
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const mode = saved || (prefersDark ? "dark" : "light");
  document.documentElement.classList.toggle("dark", mode==="dark");
}
function toggleTheme(){
  const isDark = document.documentElement.classList.toggle("dark");
  localStorage.setItem("theme", isDark ? "dark" : "light");
}

/********************* TIME (IRAN) *********************/
async function loadIranTime(){
  try{
    const r = await fetch(IR_TIME_API, {cache:"no-store"});
    if(!r.ok) throw new Error("Time API error");
    const data = await r.json();
    iranEpochMs = Date.parse(data.datetime);
    fetchEpochMs = Date.now();
    tickIranClock();
  }catch(e){ console.error("Iran time error", e); }
}
function tickIranClock(){
  if(iranEpochMs==null || fetchEpochMs==null) return;
  const delta = Date.now() - fetchEpochMs;
  const nowIran = new Date(iranEpochMs + delta);
  qs("#irTime").textContent = nowIran.toLocaleTimeString("fa-IR", {hour12:false});
  qs("#irDate").textContent = nowIran.toLocaleDateString("fa-IR", {weekday:"long", year:"numeric", month:"long", day:"numeric"});
}

/********************* HELPERS *********************/
function setUpdated(ts=new Date()){
  qs("#lastUpdated").textContent = new Intl.DateTimeFormat("fa-IR",{dateStyle:"short", timeStyle:"short"}).format(ts);
}
function clamp(v,min,max){return Math.max(min, Math.min(max, v));}
function sparklineSVG(values){
  if(!values || !values.length) values = [1,1,1,1,1];
  const w=220,h=44,p=3;
  const mi=Math.min(...values), ma=Math.max(...values) || 1;
  const sx=i => p + (i*(w-2*p))/(values.length-1 || 1);
  const sy=v => p + (h-2*p) * (1 - ((v-mi)/(ma-mi || 1)));
  const d = values.map((v,i)=>`${i?'L':'M'}${sx(i)},${clamp(sy(v),0,h)}`).join(" ");
  const up = values[values.length-1] >= values[0];
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path d="${d}" fill="none" stroke="${up?'#0a7f2e':'#c62828'}" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

/********************* FETCHERS *********************/
async function getSarfe(){
  const r = await fetch(SARFE_API, {cache:"no-store"});
  if(!r.ok) throw new Error("Sarfe error");
  return r.json();
}
async function getTopCryptos(){
  const url = `${CG_MARKETS}?vs_currency=usd&order=market_cap_desc&per_page=${TOP_N}&page=1&sparkline=true&price_change_percentage=24h`;
  const r = await fetch(url, {cache:"no-store"});
  if(!r.ok) throw new Error("Coingecko error");
  return r.json();
}
async function searchCoinAndFetchMarket(q){
  const r = await fetch(`${CG_SEARCH}?query=${encodeURIComponent(q)}`, {cache:"no-store"});
  if(!r.ok) throw new Error("Coingecko search error");
  const s = await r.json();
  const id = s?.coins?.[0]?.id; // بهترین match
  if(!id) throw new Error("ارزی با این نام/نماد پیدا نشد");
  const m = await fetch(`${CG_MARKETS}?vs_currency=usd&ids=${id}&sparkline=true&price_change_percentage=24h`, {cache:"no-store"});
  if(!m.ok) throw new Error("Coingecko market error");
  const arr = await m.json();
  return arr[0];
}

/********************* PARSERS (FX/GOLD) *********************/
function parseCurrencies(obj){
  const map = {};
  Object.keys(obj).forEach(k=>{
    const m = k.match(/^([a-z]{3})([12])$/i);
    if(!m) return;
    const code = m[1].toUpperCase();
    const side = m[2] === "1" ? "buy" : "sell";
    if(!map[code]) map[code] = { code, buy:null, sell:null };
    map[code][side] = obj[k];
  });
  return Object.values(map).filter(x => typeof x.buy === "number" || typeof x.sell === "number");
}
function parseGold(obj){
  const keys = [
    "azadi1","azadi12","azadi1_2","azadi1_22","azadi1_4","azadi1_42",
    "azadi1g","azadi1g2","emami1","emami12","gol18","ounce","mithqal","bourse"
  ];
  const title = {
    azadi1:"سکه طرح قدیم (خرید)",
    azadi12:"سکه طرح قدیم (فروش)",
    emami1:"سکه امامی (خرید)",
    emami12:"سکه امامی (فروش)",
    azadi1_2:"نیم سکه (خرید)",
    azadi1_22:"نیم سکه (فروش)",
    azadi1_4:"ربع سکه (خرید)",
    azadi1_42:"ربع سکه (فروش)",
    azadi1g:"سکه گرمی (خرید)",
    azadi1g2:"سکه گرمی (فروش)",
    gol18:"طلای ۱۸ عیار (گرم)",
    ounce:"انس طلا (دلار)",
    mithqal:"مثقال طلا",
    bourse:"شاخص بورس"
  };
  return keys.filter(k=>obj[k]!=null).map(k=>({key:k,name:title[k]||k,price:obj[k]}));
}

/********************* RENDERERS *********************/
function renderFX(list){
  const grid = qs("#fxGrid"); grid.innerHTML = "";
  const favorite = ["USD","EUR","AED","GBP","TRY","SAR","CNY"];
  list.sort((a,b)=>{
    const ia = favorite.indexOf(a.code), ib = favorite.indexOf(b.code);
    if(ia!==-1 || ib!==-1){
      if(ia===-1) return 1;
      if(ib===-1) return -1;
      return ia-ib;
    }
    return a.code.localeCompare(b.code);
  });

  list.forEach(item=>{
    const buy = item.buy ?? null, sell = item.sell ?? null;
    const sp = (buy && sell) ? (sell - buy) : 0;
    const base = buy || sell || 1;
    const series = sp >= 0
      ? [base*0.995, base*0.998, base, base*1.001, base*1.002]
      : [base*1.002, base*1.001, base, base*0.998, base*0.996];

    grid.insertAdjacentHTML("beforeend", `
      <div class="card">
        <div class="title"><div class="badge">FX</div><div><div>${item.code}</div></div></div>
        <div class="sparkline">${sparklineSVG(series)}</div>
        <div class="price">${buy!=null ? fmt(buy) : "—"} <span class="code">تومان</span></div>
        <div class="sub">فروش: ${sell!=null ? fmt(sell) : "—"}</div>
      </div>
    `);
  });
}
function renderGold(list){
  const grid = qs("#goldGrid"); grid.innerHTML = "";
  list.forEach(g=>{
    const unit = g.key==="ounce" ? "USD" : "تومان";
    grid.insertAdjacentHTML("beforeend", `
      <div class="card">
        <div class="title"><div class="badge">${g.key==="ounce"?"Au$":"Au"}</div><div><div>${g.name}</div></div></div>
        <div class="sparkline">${sparklineSVG()}</div>
        <div class="price">${fmt(Math.round(g.price))} <span class="code">${unit}</span></div>
      </div>
    `);
  });
}
function renderCrypto(list){
  const grid = qs("#cryptoGrid");
  grid.innerHTML = "";
  list.forEach(c=>{
    const priceUSD = c.current_price;
    const series   = c?.sparkline_in_7d?.price?.slice(-40);
    const delta    = c.price_change_percentage_24h ?? null;

    // تومان فقط وقتی محاسبه می‌شود که usdToman داشته باشیم
    let priceShown, unitLabel;
    if(unitUSD){
      priceShown = priceUSD;
      unitLabel = "USD";
    }else{
      if(usdToman == null){
        priceShown = null; // عدد نشان نده
      }else{
        priceShown = priceUSD * usdToman;
      }
      unitLabel = "تومان";
    }

    grid.insertAdjacentHTML("beforeend", `
      <div class="card">
        <div class="title">
          <img class="badge" style="object-fit:cover" src="${c.image}" alt="">
          <div>
            <div>${c.name}</div>
            <div class="code">${(c.symbol||"").toUpperCase()}</div>
          </div>
        </div>
        <div class="sparkline">${sparklineSVG(series)}</div>
        <div class="price">
          ${priceShown==null ? "—" : (unitUSD ? priceShown.toLocaleString() : fmt(Math.round(priceShown)))}
          <span class="code">${unitLabel}</span>
        </div>
        <div class="delta ${delta>=0?'up':'down'}">
          ${delta!=null ? (delta>0?'+':'')+delta.toFixed(2)+'%' : '—'}
        </div>
      </div>
    `);
  });
}

/********************* FLOW *********************/
async function loadAll(){
  try{
    qs("#refreshBtn").disabled = true;

    // 1) دریافت Sarfe (ارز/طلا) — همین‌جا usd1 را برای تبدیل برمی‌داریم
    const sar = await getSarfe();
    prices = sar;

    // استخراج نرخ‌ها برای «ارز» و «طلا»
    const fx   = parseCurrencies(prices);
    const gold = parseGold(prices);

    // ✅ نرخ دلارِ تومانی برای تبدیل کریپتو
    // از «ارز 1» استفاده می‌کنیم (قیمت خرید دلار)
    const usd = fx.find(x => x.code === "USD");
    usdToman = usd?.buy ?? null;

    if (usdToman == null) {
      // اگر usd1 نبود، نمایش تومان را غیر فعال نگه می‌داریم و سوییچ را روی USD برمی‌گردانیم
      unitUSD = true;
      const toggle = qs("#unitToggle");
      if(toggle){ toggle.checked = false; qs("#unitLabel").textContent = "USD"; }
      console.warn("usd1 not found in Sarfe API; Toman conversion disabled.");
    }

    // 2) ۱۵ ارز برتر بازار
    cryptos = await getTopCryptos();

    renderFX(fx);
    renderGold(gold);
    renderCrypto(cryptos);

    setUpdated(new Date());
  }catch(e){
    console.error(e);
    alert("مشکل در دریافت داده‌ها. لطفاً با سرور محلی اجرا کنید.");
  }finally{
    qs("#refreshBtn").disabled = false;
  }
}

/********************* SEARCH *********************/
async function onSearch(){
  const q = qs("#searchInput")?.value?.trim();
  if(!q) return;
  try{
    const coin = await searchCoinAndFetchMarket(q);
    const idx = cryptos.findIndex(x => x.id === coin.id);
    if(idx >= 0) cryptos[idx] = coin; else cryptos.unshift(coin);
    renderCrypto(cryptos);
  }catch(e){
    alert(e.message || "نتیجه‌ای یافت نشد");
  }
}

/********************* UI *********************/
qsa(".seg-btn").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    qsa(".seg-btn").forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    qsa(".section").forEach(s=>s.classList.remove("active"));
    qs(btn.dataset.target).classList.add("active");
  });
});

qs("#unitToggle").addEventListener("change",(e)=>{
  unitUSD = !e.target.checked; // چک = تومان
  qs("#unitLabel").textContent = unitUSD ? "USD" : "تومان";
  renderCrypto(cryptos || []);
});
qs("#refreshBtn").addEventListener("click", loadAll);
qs("#themeToggle").addEventListener("click", toggleTheme);
qs("#searchBtn")?.addEventListener("click", onSearch);
qs("#searchInput")?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") onSearch(); });

/********************* START *********************/
applySavedTheme();
loadAll();
loadIranTime();
setInterval(tickIranClock, 1000);   // آپدیت ثانیه‌ای ساعت
setInterval(loadIranTime, 60_000);  // همگام‌سازی دوره‌ای
