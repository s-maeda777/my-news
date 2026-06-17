const tabsEl = document.getElementById("tabs");
const feedEl = document.getElementById("feed");
const refreshBtn = document.getElementById("refresh");
const searchForm = document.getElementById("search");
const searchInput = document.getElementById("search-input");

const FAV_KEY = "mynews_favorites";
const PROFILE_KEY = "mynews_profile";
const FAV_TAB = "__fav__";
const REC_TAB = "__rec__";

let categories = [];
let activeId = null; // REC_TAB / カテゴリID / FAV_TAB / "search:キーワード"

/* ---------- お気に入り (localStorage) ---------- */
function loadFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY)) || [];
  } catch {
    return [];
  }
}
function saveFavorites(list) {
  localStorage.setItem(FAV_KEY, JSON.stringify(list));
}
function isFav(link) {
  return loadFavorites().some((f) => f.link === link);
}
function toggleFav(item) {
  const list = loadFavorites();
  const i = list.findIndex((f) => f.link === item.link);
  if (i >= 0) list.splice(i, 1);
  else list.unshift(item);
  saveFavorites(list);
  return i < 0; // true = 追加された
}

/* ---------- 興味プロフィール（学習） ---------- *
 * タップ/お気に入りした記事から日本語キーワード・媒体名を学習し、
 * おすすめタブの並べ替えに使う。すべて localStorage（端末内・ログイン不要）。
 */
function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY));
    if (p && p.terms) return p;
  } catch {}
  return { terms: {}, sources: {}, cats: {}, events: 0, lastDecay: Date.now() };
}
function saveProfile(p) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

// タイトルから特徴語を抽出（カタカナ語・英数語・漢字熟語）
function extractTerms(title) {
  if (!title) return [];
  const terms = [];
  const kata = title.match(/[ァ-ヴー]{2,}/g) || []; // スニーカー, ナイキ
  const latin = (title.match(/[A-Za-z][A-Za-z0-9.+#&-]{1,}/g) || []).map((s) => s.toLowerCase()); // Nike, AI, NISA
  const kanji = title.match(/[一-龥々]{2,}/g) || []; // 抽選, 新作, 株式, 遊戯王
  for (const t of [...kata, ...latin, ...kanji]) {
    if (t.length >= 2 && t.length <= 12) terms.push(t);
  }
  return [...new Set(terms)];
}

// 時間減衰：最後の更新からの日数に応じて全スコアを薄める（古い興味を弱める）
function decayProfile(p) {
  const days = (Date.now() - (p.lastDecay || Date.now())) / 86400000;
  if (days < 1) return p;
  const factor = Math.pow(0.97, days);
  for (const map of [p.terms, p.sources, p.cats]) {
    for (const k of Object.keys(map)) {
      map[k] *= factor;
      if (map[k] < 0.15) delete map[k]; // 小さくなった興味は削除
    }
  }
  p.lastDecay = Date.now();
  return p;
}

// 記事への接触を記録（weight: タップ=1, お気に入り=3）
function recordEngagement(item, weight) {
  const p = decayProfile(loadProfile());
  for (const t of extractTerms(item.title)) {
    p.terms[t] = (p.terms[t] || 0) + weight;
  }
  if (item.source) p.sources[item.source] = (p.sources[item.source] || 0) + weight;
  if (item.category) p.cats[item.category] = (p.cats[item.category] || 0) + weight * 0.5;
  p.events += 1;
  saveProfile(p);
}

// 記事の興味スコア
function scoreItem(item, p) {
  const terms = extractTerms(item.title);
  let s = 0;
  for (const t of terms) s += p.terms[t] || 0;
  if (item.source) s += (p.sources[item.source] || 0) * 1.2;
  if (item.category) s += (p.cats[item.category] || 0) * 0.4;
  return s;
}

/* ---------- ユーティリティ ---------- */
function timeAgo(iso) {
  if (!iso) return "";
  const diff = Date.now() - Date.parse(iso);
  const min = Math.floor(diff / 60000);
  if (min < 1) return "たった今";
  if (min < 60) return `${min}分前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}時間前`;
  const day = Math.floor(hr / 24);
  return `${day}日前`;
}
function faviconUrl(link) {
  try {
    return `https://www.google.com/s2/favicons?domain=${new URL(link).hostname}&sz=64`;
  } catch {
    return "";
  }
}
function initials(source) {
  return (source || "?").trim().charAt(0).toUpperCase();
}
function escapeHtml(s) {
  return (s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function showSkeletons() {
  feedEl.innerHTML = Array.from({ length: 6 })
    .map(() => '<div class="skeleton"></div>')
    .join("");
}

/* ---------- カード描画 ---------- */
function cardHtml(it, favored) {
  // お気に入りで保存済みの画像があれば即表示
  const savedImg = it.image
    ? `style="background-image:url('${escapeHtml(it.image)}')" class="card-thumb has-image"`
    : `class="card-thumb loading"`;
  return `
    <a class="card" href="${escapeHtml(it.link)}" target="_blank" rel="noopener"
       data-thumb="${escapeHtml(it.link)}">
      <div class="card-body">
        <div class="card-meta card-meta-top">
          ${it.__rec ? '<span class="rec-tag">✨ あなた向け</span>' : ""}
          <img class="card-favicon" src="${faviconUrl(it.link)}" alt="" loading="lazy"
               onerror="this.style.display='none'" />
          ${it.source ? `<span class="card-source">${escapeHtml(it.source)}</span>` : ""}
          ${it.pubDate ? `<span>${timeAgo(it.pubDate)}</span>` : ""}
        </div>
        <p class="card-title">${escapeHtml(it.title)}</p>
      </div>
      <div ${savedImg} data-fallback="${escapeHtml(initials(it.source))}"></div>
      <button class="fav-btn ${favored ? "on" : ""}" title="お気に入り"
              data-fav='${escapeHtml(JSON.stringify({ link: it.link, title: it.title, source: it.source, pubDate: it.pubDate, image: it.image || null, category: it.category || null }))}'>
        ${favored ? "★" : "☆"}
      </button>
    </a>`;
}

function currentCategoryId() {
  return categories.some((c) => c.id === activeId) ? activeId : null;
}

function renderItems(items, emptyMsg) {
  if (!items.length) {
    feedEl.innerHTML = `<div class="state">${emptyMsg || "記事が見つかりませんでした。"}</div>`;
    return;
  }
  feedEl.innerHTML = items.map((it) => cardHtml(it, isFav(it.link))).join("");
  bindFavButtons();
  bindClickLearning();
  observeThumbs();
}

function bindFavButtons() {
  feedEl.querySelectorAll(".fav-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const item = JSON.parse(btn.dataset.fav);
      // クリック時点で見えているサムネも保存する
      const thumb = btn.parentElement.querySelector(".card-thumb.has-image");
      if (thumb && !item.image) {
        const m = thumb.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);
        if (m) item.image = m[1];
      }
      const added = toggleFav(item);
      btn.classList.toggle("on", added);
      btn.textContent = added ? "★" : "☆";
      if (added) {
        item.category = item.category || currentCategoryId();
        recordEngagement(item, 3); // お気に入りは強い興味シグナル
      }
      if (activeId === FAV_TAB && !added) btn.closest(".card").remove();
    });
  });
}

// 記事を開いた（タップした）ら興味として学習
function bindClickLearning() {
  feedEl.querySelectorAll(".card[data-thumb]").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".fav-btn")) return; // ☆はスキップ
      const btn = card.querySelector(".fav-btn");
      if (!btn) return;
      try {
        const item = JSON.parse(btn.dataset.fav);
        item.category = item.category || currentCategoryId();
        recordEngagement(item, 1);
      } catch {}
    });
  });
}

/* ---------- サムネ遅延読み込み ---------- */
let thumbObserver = null;
function observeThumbs() {
  if (thumbObserver) thumbObserver.disconnect();
  thumbObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        thumbObserver.unobserve(entry.target);
        loadThumb(entry.target);
      }
    },
    { rootMargin: "300px 0px" }
  );
  feedEl.querySelectorAll(".card[data-thumb]").forEach((c) => thumbObserver.observe(c));
}
async function loadThumb(card) {
  const box = card.querySelector(".card-thumb");
  if (!box || box.classList.contains("has-image")) return;
  try {
    const res = await fetch(`/api/thumb?u=${encodeURIComponent(card.dataset.thumb)}`);
    const { image } = await res.json();
    if (image) {
      const img = new Image();
      img.onload = () => {
        box.style.backgroundImage = `url("${image}")`;
        box.classList.remove("loading");
        box.classList.add("has-image");
      };
      img.onerror = () => showThumbFallback(box);
      img.src = image;
    } else showThumbFallback(box);
  } catch {
    showThumbFallback(box);
  }
}
function showThumbFallback(box) {
  box.classList.remove("loading");
  box.classList.add("fallback");
  box.textContent = box.dataset.fallback || "";
}

/* ---------- ロード処理 ---------- */
function setActiveTab(id) {
  activeId = id;
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.id === id);
  });
}

async function loadCategory(id, { force = false } = {}) {
  if (id === REC_TAB) return loadRecommended();
  setActiveTab(id);
  searchInput.value = "";

  if (id === FAV_TAB) {
    const favs = loadFavorites();
    renderItems(favs, "まだお気に入りはありません。記事の ☆ を押すと保存できます。");
    return;
  }

  showSkeletons();
  try {
    const res = await fetch(`/api/news?category=${encodeURIComponent(id)}${force ? "&fresh=1" : ""}`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (activeId !== id) return;
    renderItems(data.items || []);
  } catch {
    feedEl.innerHTML = '<div class="state">読み込みに失敗しました。サーバーが起動しているか確認してください。</div>';
  }
}

async function loadRecommended() {
  setActiveTab(REC_TAB);
  searchInput.value = "";
  showSkeletons();
  try {
    const res = await fetch("/api/all");
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (activeId !== REC_TAB) return;

    const p = decayProfile(loadProfile());
    saveProfile(p);
    const now = Date.now();
    const items = (data.items || []).map((it) => {
      const interest = scoreItem(it, p);
      // 新しさボーナス（7日以内で最大+2）。興味が育つほど興味側が優勢になる。
      const ageHr = it.pubDate ? (now - Date.parse(it.pubDate)) / 3600000 : 168;
      const recency = Math.max(0, 1 - ageHr / 168) * 2;
      return { ...it, __score: interest + recency, __rec: interest > 0.5 };
    });
    items.sort((a, b) => b.__score - a.__score);

    const hint =
      p.events < 5
        ? '<div class="rec-hint">記事をタップしたり ☆ を押すほど、ここがあなた好みに育ちます（今は新着順）。</div>'
        : "";
    feedEl.innerHTML = hint;
    const holder = document.createElement("div");
    holder.innerHTML = items.slice(0, 30).map((it) => cardHtml(it, isFav(it.link))).join("");
    while (holder.firstChild) feedEl.appendChild(holder.firstChild);
    bindFavButtons();
    bindClickLearning();
    observeThumbs();
  } catch {
    feedEl.innerHTML = '<div class="state">おすすめの読み込みに失敗しました。</div>';
  }
}

async function runSearch(q) {
  const id = "search:" + q;
  setActiveTab(id); // どのカテゴリタブも非アクティブに
  showSkeletons();
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (activeId !== id) return;
    renderItems(data.items || [], `「${escapeHtml(q)}」に一致する記事は見つかりませんでした。`);
  } catch {
    feedEl.innerHTML = '<div class="state">検索に失敗しました。</div>';
  }
}

/* ---------- タブ描画 ---------- */
function renderTabs() {
  const all = [
    { id: REC_TAB, label: "✨ おすすめ" },
    ...categories.map((c) => ({ id: c.id, label: `${c.emoji} ${c.label}` })),
    { id: FAV_TAB, label: "★ お気に入り" },
  ];
  tabsEl.innerHTML = all
    .map((c) => `<button class="tab" data-id="${c.id}">${escapeHtml(c.label)}</button>`)
    .join("");
  tabsEl.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => loadCategory(tab.dataset.id));
  });
}

/* ---------- イベント ---------- */
refreshBtn.addEventListener("click", () => {
  if (activeId === REC_TAB) loadRecommended();
  else if (activeId === FAV_TAB) loadCategory(FAV_TAB);
  else if (activeId && activeId.startsWith("search:")) runSearch(activeId.slice(7));
  else if (activeId) loadCategory(activeId, { force: true });
});
searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (q) runSearch(q);
});

async function init() {
  try {
    const res = await fetch("/api/categories");
    categories = await res.json();
    renderTabs();
    loadRecommended(); // 起動時は「✨おすすめ」を表示
  } catch {
    feedEl.innerHTML = '<div class="state">起動に失敗しました。</div>';
  }
}
init();
