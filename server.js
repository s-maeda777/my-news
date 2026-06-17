import express from "express";
import Parser from "rss-parser";
import { fileURLToPath } from "url";
import path from "path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

const parser = new Parser({
  timeout: 10000,
  headers: { "User-Agent": UA },
});

/**
 * ジャンル設定。
 * queries にキーワードを足すだけで取得対象を増やせます。
 * 日本語のGoogleニュース検索RSSを使うのでAPIキーは不要です。
 */
const CATEGORIES = [
  {
    id: "sneaker",
    label: "スニーカー",
    emoji: "👟",
    queries: ["スニーカー 新作", "スニーカー 抽選", "スニーカー 発売 予定", "Nike 抽選", "ナイキ 新作"],
  },
  {
    id: "it",
    label: "IT・AI",
    emoji: "💻",
    queries: ["生成AI 最新", "AI ツール 新機能", "テクノロジー ニュース", "ChatGPT", "IT ニュース"],
  },
  {
    id: "stock",
    label: "株式投資",
    emoji: "📈",
    queries: ["注目株", "株式 投資 コラム", "日本株 見通し", "決算 注目", "新NISA"],
  },
  {
    id: "tcg",
    label: "トレカ",
    emoji: "🃏",
    queries: ["ポケモンカード 新弾", "ワンピースカード 抽選", "遊戯王 新弾", "トレカ 抽選 予約", "ポケカ 再販"],
  },
  {
    id: "business",
    label: "ビジネス",
    emoji: "💼",
    queries: ["ビジネス アイデア", "仕事術 コラム", "ビジネス 役立つ 知識", "起業 アイデア", "マーケティング 事例"],
  },
];

// 簡易メモリキャッシュ（10分）
const CACHE_TTL = 10 * 60 * 1000;
const cache = new Map(); // categoryId -> { time, items }

function googleNewsRssUrl(query) {
  const q = encodeURIComponent(query);
  return `https://news.google.com/rss/search?q=${q}+when:7d&hl=ja&gl=JP&ceid=JP:ja`;
}

// "ソース名 - 媒体" のように末尾に媒体名が付くことがあるので取り除く
function cleanTitle(title, source) {
  if (!title) return "";
  if (source && title.endsWith(` - ${source}`)) {
    return title.slice(0, -(` - ${source}`).length).trim();
  }
  return title.trim();
}

async function fetchQuery(query) {
  try {
    const feed = await parser.parseURL(googleNewsRssUrl(query));
    return (feed.items || []).map((item) => {
      const source = item.creator || (item.source && item.source._) || "";
      return {
        title: cleanTitle(item.title, source),
        link: item.link,
        source: source || (item.title?.split(" - ").pop() ?? ""),
        pubDate: item.pubDate ? new Date(item.pubDate).toISOString() : null,
        query,
      };
    });
  } catch (err) {
    console.warn(`[warn] query失敗: "${query}" -> ${err.message}`);
    return [];
  }
}

async function fetchAndProcess(queries) {
  const results = await Promise.all(queries.map(fetchQuery));
  const merged = results.flat();

  // 重複除去（リンク基準）
  const seen = new Set();
  const unique = [];
  for (const item of merged) {
    if (!item.title || !item.link) continue;
    const key = item.link;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  // 新しい順
  unique.sort((a, b) => {
    const ta = a.pubDate ? Date.parse(a.pubDate) : 0;
    const tb = b.pubDate ? Date.parse(b.pubDate) : 0;
    return tb - ta;
  });

  return unique.slice(0, 30);
}

async function fetchCategory(category) {
  return fetchAndProcess(category.queries);
}

/* ------------------------------------------------------------------ *
 * サムネイル取得
 * GoogleニュースのリンクをデコードしてリアルURLを求め、og:imageを取る。
 * 画像URLはリンク単位でキャッシュ（画像は基本変わらないので長め）。
 * ------------------------------------------------------------------ */
const THUMB_TTL = 6 * 60 * 60 * 1000; // 6時間
const thumbCache = new Map(); // googleLink -> { time, image }
const thumbInflight = new Map(); // googleLink -> Promise（同時重複防止）

async function decodeGoogleLink(googleLink) {
  const id = googleLink.split("/articles/")[1]?.split("?")[0];
  if (!id) return null;
  const page = await (
    await fetch(googleLink, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) })
  ).text();
  const sg = page.match(/data-n-a-sg="([^"]+)"/);
  const ts = page.match(/data-n-a-ts="([^"]+)"/);
  const idA = page.match(/data-n-a-id="([^"]+)"/);
  if (!sg || !ts || !idA) return null;
  const payload = `["garturlreq",[["ja-JP","JP",["FINANCE_TOP_INDICES","WEB_TEST_1_0_0"],null,null,1,1,"JP:ja",null,180,null,null,null,null,null,0,null,null,[1608992183,723341000]],"ja-JP","JP",1,[2,3,4,8],1,0,"655000234",0,0,null,0],"${idA[1]}",${ts[1]},"${sg[1]}"]`;
  const body = new URLSearchParams();
  body.append("f.req", JSON.stringify([[["Fbv4je", payload, null, "generic"]]]));
  const t = await (
    await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "User-Agent": UA },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    })
  ).text();
  const m = t.match(/https?:\/\/[^\\"]+/);
  return m ? m[0] : null;
}

async function fetchOgImage(url) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    const html = await r.text();
    const m =
      html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
    if (!m) return null;
    return new URL(m[1], r.url).href; // 相対URLを絶対化
  } catch {
    return null;
  }
}

async function resolveThumb(googleLink) {
  const cached = thumbCache.get(googleLink);
  if (cached && Date.now() - cached.time < THUMB_TTL) return cached.image;
  if (thumbInflight.has(googleLink)) return thumbInflight.get(googleLink);

  const job = (async () => {
    let image = null;
    try {
      const real = await decodeGoogleLink(googleLink);
      if (real) image = await fetchOgImage(real);
    } catch {
      image = null;
    }
    thumbCache.set(googleLink, { time: Date.now(), image });
    thumbInflight.delete(googleLink);
    return image;
  })();
  thumbInflight.set(googleLink, job);
  return job;
}

app.get("/api/thumb", async (req, res) => {
  const u = req.query.u;
  if (!u || !u.includes("news.google.com")) {
    return res.status(400).json({ error: "bad url" });
  }
  const image = await resolveThumb(u);
  // 1日キャッシュさせてフロント側の再取得も減らす
  res.set("Cache-Control", "public, max-age=86400");
  res.json({ image });
});

app.get("/api/categories", (req, res) => {
  res.json(
    CATEGORIES.map((c) => ({ id: c.id, label: c.label, emoji: c.emoji }))
  );
});

// 任意キーワード検索
const searchCache = new Map(); // q(lower) -> { time, items }
app.get("/api/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "empty query" });

  const key = q.toLowerCase();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return res.json({ query: q, cached: true, items: cached.items });
  }
  try {
    const items = await fetchAndProcess([q]);
    searchCache.set(key, { time: Date.now(), items });
    res.json({ query: q, cached: false, items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "search failed" });
  }
});

// カテゴリ取得（キャッシュ込み）の共通ヘルパー
async function getCategoryItems(category, force = false) {
  const id = category.id;
  const cached = cache.get(id);
  if (!force && cached && Date.now() - cached.time < CACHE_TTL) {
    return { items: cached.items, cached: true };
  }
  try {
    const items = await fetchCategory(category);
    cache.set(id, { time: Date.now(), items });
    return { items, cached: false };
  } catch (err) {
    if (cached) return { items: cached.items, cached: true };
    throw err;
  }
}

app.get("/api/news", async (req, res) => {
  const id = req.query.category;
  const category = CATEGORIES.find((c) => c.id === id);
  if (!category) {
    return res.status(404).json({ error: "unknown category" });
  }
  try {
    const { items, cached } = await getCategoryItems(category, req.query.fresh === "1");
    res.json({ category: id, cached, items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "fetch failed" });
  }
});

// 全ジャンル横断（おすすめ用のプール）。各記事に category を付与して返す。
app.get("/api/all", async (req, res) => {
  try {
    const lists = await Promise.all(
      CATEGORIES.map(async (c) => {
        try {
          const { items } = await getCategoryItems(c);
          return items.map((it) => ({ ...it, category: c.id }));
        } catch {
          return [];
        }
      })
    );
    const seen = new Set();
    const unique = [];
    for (const it of lists.flat()) {
      if (seen.has(it.link)) continue;
      seen.add(it.link);
      unique.push(it);
    }
    unique.sort((a, b) => (Date.parse(b.pubDate) || 0) - (Date.parse(a.pubDate) || 0));
    res.json({ items: unique });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "fetch failed" });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(`\n📰 My News 起動しました → http://localhost:${PORT}\n`);
});
