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
  customFields: {
    item: [
      ["media:content", "mediaContent", { keepArray: true }],
      ["media:thumbnail", "mediaThumbnail"],
      ["content:encoded", "contentEncoded"],
    ],
  },
});

/**
 * ジャンル設定。
 * queries にキーワードを足すだけで取得対象を増やせます。
 * 日本語のGoogleニュース検索RSSを使うのでAPIキーは不要です。
 */
/*
 * 各ジャンルは3種類の情報源を組み合わせられます（すべて任意）。
 *   queries … Googleニュース検索のキーワード（横断的に各媒体を拾う）
 *   feeds   … 専門メディアのRSS直リンク [{ url, name }]
 *   hatena  … はてなブックマークのキーワード検索（IT/ビジネス向き）
 * 追加したい媒体があれば feeds に1行足すだけでOKです。
 */
const CATEGORIES = [
  {
    id: "sneaker",
    label: "スニーカー",
    emoji: "👟",
    queries: ["スニーカー 新作", "スニーカー 抽選", "スニーカー 発売 予定", "Nike 抽選", "ナイキ 新作"],
    feeds: [
      { url: "https://www.fullress.com/feed", name: "Fullress" },
      { url: "https://hypebeast.com/jp/feed", name: "Hypebeast" },
    ],
  },
  {
    id: "it",
    label: "IT・AI",
    emoji: "💻",
    queries: ["生成AI 最新", "AI ツール 新機能", "テクノロジー ニュース", "ChatGPT", "IT ニュース"],
    feeds: [
      { url: "https://rss.itmedia.co.jp/rss/2.0/news_bursts.xml", name: "ITmedia" },
      { url: "https://gigazine.net/news/rss_2.0/", name: "GIGAZINE" },
      { url: "https://www.publickey1.jp/atom.xml", name: "Publickey" },
    ],
    hatena: ["生成AI", "AI ツール"],
  },
  {
    id: "stock",
    label: "株式投資",
    emoji: "📈",
    queries: ["注目株", "株式 投資 コラム", "日本株 見通し", "決算 注目", "新NISA"],
    hatena: ["株式投資", "新NISA"],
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
    feeds: [
      { url: "https://rss.itmedia.co.jp/rss/2.0/business.xml", name: "ITmedia ビジネス" },
      { url: "https://toyokeizai.net/list/feed/rss", name: "東洋経済" },
      { url: "https://diamond.jp/list/feed/rss/dol", name: "ダイヤモンド" },
    ],
    hatena: ["仕事術", "マーケティング"],
  },
  {
    id: "sidejob",
    label: "副業",
    emoji: "💰",
    queries: [
      "副業 おすすめ",
      "副業 始め方",
      "在宅 副業",
      "スキマ時間 副業",
      "副業 確定申告",
      "副業 収入",
      "ビジネスアイデア",
      "スモールビジネス 始め方",
      "個人で稼ぐ 方法",
      "ひとり起業",
    ],
    feeds: [
      { url: "https://zuuonline.com/feed", name: "ZUU online" },
      { url: "https://www.lifehacker.jp/feed/index.xml", name: "ライフハッカー" },
    ],
    hatena: ["副業", "在宅ワーク", "ビジネスアイデア"],
    // 専門RSS・全文マッチで紛れる無関係記事を除外する絞り込み。
    // 副業ネタ＋ビジネスアイデア/起業系コラムを残す語を並べる。
    filter: [
      "副業", "在宅", "フリーランス", "稼", "収入", "せどり", "ポイ活",
      "フリマ", "メルカリ", "クラウドソーシング", "内職", "お小遣い",
      "スキル", "ハンドメイド", "ブログ", "アフィリエイト", "ふるさと納税",
      "確定申告", "節税", "働き方", "リモートワーク",
      // ↓ ビジネスアイデア / 起業コラム系
      "アイデア", "起業", "スモールビジネス", "マネタイズ", "独立",
      "個人事業", "ひとり", "副収入", "ビジネスモデル", "商売",
    ],
  },
];

// 簡易メモリキャッシュ（10分）
const CACHE_TTL = 10 * 60 * 1000;
const cache = new Map(); // categoryId -> { time, items }

function googleNewsRssUrl(query) {
  const q = encodeURIComponent(query);
  return `https://news.google.com/rss/search?q=${q}+when:7d&hl=ja&gl=JP&ceid=JP:ja`;
}

// Googleニュースのタイトルは「見出し - 媒体名」形式。末尾の媒体名を必ず分離する。
// （媒体名が残ると配信元違いの同一記事で重複判定をすり抜けるため）
function splitTitleSource(rawTitle, creator) {
  const t = (rawTitle || "").trim();
  const idx = t.lastIndexOf(" - ");
  if (idx > 0) {
    return { title: t.slice(0, idx).trim(), source: creator || t.slice(idx + 3).trim() };
  }
  return { title: t, source: creator || "" };
}

async function fetchQuery(query) {
  try {
    const feed = await parser.parseURL(googleNewsRssUrl(query));
    return (feed.items || []).map((item) => {
      const creator = item.creator || (item.source && item.source._) || "";
      const { title, source } = splitTitleSource(item.title, creator);
      return {
        title,
        link: item.link,
        source,
        pubDate: item.pubDate ? new Date(item.pubDate).toISOString() : null,
        query,
      };
    });
  } catch (err) {
    console.warn(`[warn] query失敗: "${query}" -> ${err.message}`);
    return [];
  }
}

// RSSのitemから画像URLを取り出す（無ければ後で og:image で補完）
function extractImage(item) {
  const cand =
    item.mediaThumbnail?.$?.url ||
    item.mediaContent?.find((m) => m?.$?.url)?.$?.url ||
    item.enclosure?.url ||
    (item.contentEncoded || item.content || "").match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] ||
    null;
  if (cand && /^https?:\/\//.test(cand) && !/\.(svg)$/i.test(cand)) return cand;
  return null;
}

function hatenaUrl(keyword) {
  return `https://b.hatena.ne.jp/q/${encodeURIComponent(keyword)}?mode=rss&sort=recent`;
}

// 専門メディア・はてブなどの直RSS（item.link が実URL）
async function fetchFeed(url, sourceName) {
  try {
    const feed = await parser.parseURL(url);
    const fallback = sourceName || feed.title || "";
    return (feed.items || []).map((item) => ({
      title: (item.title || "").trim(),
      link: item.link,
      source: fallback,
      pubDate: item.isoDate || (item.pubDate ? new Date(item.pubDate).toISOString() : null),
      image: extractImage(item),
    }));
  } catch (err) {
    console.warn(`[warn] feed失敗: ${url} -> ${err.message}`);
    return [];
  }
}

// タイトルの正規化キー（媒体違いの同一記事をまとめる）
function titleKey(t) {
  return (t || "")
    .toLowerCase()
    .replace(/[【】\[\]（）()｜|・,.、。\s\-–—:：!！?？"'"'`]/g, "")
    .slice(0, 40);
}

function mergeProcess(lists) {
  const merged = lists.flat().filter((it) => it.title && it.link);

  // 重複除去：リンク優先、次にタイトル。画像付きを優先的に残す。
  const byLink = new Map();
  for (const it of merged) {
    const prev = byLink.get(it.link);
    if (!prev || (!prev.image && it.image)) byLink.set(it.link, it);
  }
  const byTitle = new Map();
  for (const it of byLink.values()) {
    const k = titleKey(it.title);
    if (!k) {
      byTitle.set(it.link, it);
      continue;
    }
    const prev = byTitle.get(k);
    if (!prev || (!prev.image && it.image)) byTitle.set(k, it);
  }

  const unique = [...byTitle.values()];
  unique.sort((a, b) => (Date.parse(b.pubDate) || 0) - (Date.parse(a.pubDate) || 0));
  return unique.slice(0, 30);
}

// 任意キーワード検索（Googleニュースのみ）で使う
async function fetchAndProcess(queries) {
  const lists = await Promise.all(queries.map(fetchQuery));
  return mergeProcess(lists);
}

async function fetchCategory(category) {
  const tasks = [];
  for (const q of category.queries || []) tasks.push(fetchQuery(q));
  for (const f of category.feeds || []) tasks.push(fetchFeed(f.url, f.name));
  for (const kw of category.hatena || []) tasks.push(fetchFeed(hatenaUrl(kw), "はてブ"));
  let lists = await Promise.all(tasks);

  // filter 指定があるジャンルは、タイトルに該当語を含む記事だけに絞る。
  // （Googleニュースの全文マッチで紛れ込む無関係な記事を除外するため）
  const filter = category.filter;
  if (filter) {
    lists = lists.map((l) =>
      l.filter((it) => filter.some((k) => (it.title || "").includes(k)))
    );
  }
  return mergeProcess(lists);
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

async function resolveThumb(link) {
  const cached = thumbCache.get(link);
  if (cached && Date.now() - cached.time < THUMB_TTL) return cached.image;
  if (thumbInflight.has(link)) return thumbInflight.get(link);

  const isGoogle = link.includes("news.google.com/rss/articles/");
  const job = (async () => {
    let image = null;
    try {
      // Googleニュースは実URLへデコードしてから、それ以外は直接 og:image を取得
      const target = isGoogle ? await decodeGoogleLink(link) : link;
      if (target) image = await fetchOgImage(target);
    } catch {
      image = null;
    }
    thumbCache.set(link, { time: Date.now(), image });
    thumbInflight.delete(link);
    return image;
  })();
  thumbInflight.set(link, job);
  return job;
}

app.get("/api/thumb", async (req, res) => {
  const u = req.query.u;
  if (!u || !/^https?:\/\//.test(u)) {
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
