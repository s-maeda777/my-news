const tabsEl = document.getElementById("tabs");
const feedEl = document.getElementById("feed");
const refreshBtn = document.getElementById("refresh");
const searchForm = document.getElementById("search");
const searchInput = document.getElementById("search-input");

const FAV_KEY = "mynews_favorites";
const FAV_TAB = "__fav__";

let categories = [];
let activeId = null; // カテゴリID / FAV_TAB / "search:キーワード"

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
          <img class="card-favicon" src="${faviconUrl(it.link)}" alt="" loading="lazy"
               onerror="this.style.display='none'" />
          ${it.source ? `<span class="card-source">${escapeHtml(it.source)}</span>` : ""}
          ${it.pubDate ? `<span>${timeAgo(it.pubDate)}</span>` : ""}
        </div>
        <p class="card-title">${escapeHtml(it.title)}</p>
      </div>
      <div ${savedImg} data-fallback="${escapeHtml(initials(it.source))}"></div>
      <button class="fav-btn ${favored ? "on" : ""}" title="お気に入り"
              data-fav='${escapeHtml(JSON.stringify({ link: it.link, title: it.title, source: it.source, pubDate: it.pubDate, image: it.image || null }))}'>
        ${favored ? "★" : "☆"}
      </button>
    </a>`;
}

function renderItems(items, emptyMsg) {
  if (!items.length) {
    feedEl.innerHTML = `<div class="state">${emptyMsg || "記事が見つかりませんでした。"}</div>`;
    return;
  }
  feedEl.innerHTML = items.map((it) => cardHtml(it, isFav(it.link))).join("");
  bindFavButtons();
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
      if (activeId === FAV_TAB && !added) btn.closest(".card").remove();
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
  if (activeId === FAV_TAB) loadCategory(FAV_TAB);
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
    if (categories.length) loadCategory(categories[0].id);
  } catch {
    feedEl.innerHTML = '<div class="state">起動に失敗しました。</div>';
  }
}
init();
