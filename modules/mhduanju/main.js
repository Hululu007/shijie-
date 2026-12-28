// 麻花AI短剧 站源模块
// 形态：WordPress 主题（duanju-wp），国内直连可用
//   分类  /genre/{题材}/page/{n}/（题材 slug 取自站点导航）
//   最新  /latest/page/{n}/
//   榜单  /rank/weekly/page/{n}/
//   搜索  /?s={关键词}
//   详情  /d/{slug}/（单条竖屏短剧，无分集）
//   取流  详情页 <video src="...m3u8">，或 JSON-LD 里的 video 地址
// 说明：站点在每个列表页都输出 ItemList 的 JSON-LD，优先用它取标题与条数。
"use strict";

const siteName = "麻花AI短剧";
const site = "https://www.mhduanju.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 100;
const searchPageLimit = 50;

// 题材分类（站点导航里的 genre slug）
const categoryTable = [
  { id: "chongsheng", name: "重生" },
  { id: "zhanshen", name: "战神" },
  { id: "dushi", name: "都市" },
  { id: "nuelian", name: "虐恋" },
  { id: "xiuxian", name: "修仙" },
  { id: "xuanhuan", name: "玄幻" },
  { id: "guzhuang", name: "古装" },
  { id: "bazong", name: "霸总" },
  { id: "fuchou", name: "复仇" },
  { id: "xiaoyuan", name: "校园" },
  { id: "xuanyi", name: "悬疑" },
];

// 固定入口（不在题材里的浏览维度）
const fixedTable = [
  { id: "latest", name: "最新更新", path: "/latest/" },
  { id: "weekly", name: "周榜", path: "/rank/weekly/" },
];

function clean(text) {
  return String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
}

function unescapeHtml(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\\\//g, "/");
}

function message(error) {
  const text = error && error.message ? String(error.message) : String(error);
  return text.length > 160 ? text.slice(0, 160) : text;
}

function fetchPage(url, referer) {
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: {
      "User-Agent": desktopUA,
      Referer: referer || site + "/",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    timeoutMs: 25000,
    limit: 8 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(siteName + "页面返回 HTTP " + response.status);
  }
  const body = String(response.body || "");
  if (body.length < 500) throw new Error(siteName + "页面内容异常，源可能已失效");
  return { body: body, url: response.url || url };
}

// JSON-LD 里的 ItemList
function itemListOf(html) {
  const blocks = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi) || [];
  for (const block of blocks) {
    const inner = block.replace(/<script[^>]*>/i, "").replace(/<\/script>/i, "");
    let parsed;
    try {
      parsed = JSON.parse(inner);
    } catch (error) {
      continue;
    }
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    for (const row of rows) {
      if (row && row["@type"] === "ItemList" && Array.isArray(row.itemListElement)) return row;
    }
  }
  return null;
}

// 列表条目：优先 JSON-LD 的 ItemList，退回页面里的 /d/{slug}/ 链接
function parseList(html) {
  const items = [];
  const seen = {};
  const itemBySlug = {};
  const list = itemListOf(html);
  if (list) {
    for (const entry of list.itemListElement) {
      if (!entry) continue;
      const url = clean(entry.url);
      const name = clean(unescapeHtml(entry.name));
      const matched = /\/d\/([a-z0-9\-]+)\//.exec(url);
      if (!matched || name === "") continue;
      const slug = matched[1];
      if (seen[slug]) continue;
      seen[slug] = true;
      const item = {
        id: host.dramaId(slug),
        source: host.source,
        sourceId: slug,
        title: name,
      };
      itemBySlug[slug] = item;
      items.push(item);
    }
  }
  if (items.length === 0) {
    const linkRe = /href="[^"]*\/d\/([a-z0-9\-]+)\/"[^>]*>([^<]{1,80})</g;
    let matched = linkRe.exec(html);
    while (matched !== null) {
      const slug = matched[1];
      const title = clean(unescapeHtml(matched[2]));
      if (!seen[slug] && title !== "") {
        seen[slug] = true;
        const item = {
          id: host.dramaId(slug),
          source: host.source,
          sourceId: slug,
          title: title,
        };
        itemBySlug[slug] = item;
        items.push(item);
      }
      matched = linkRe.exec(html);
    }
  }
  // 封面与角标：卡片的 class、缩略图和文字分散在相邻文本段里，
  // 这里按 slug 在全文定位，向后取一段窗口解析。
  //   <div class="t19-card t19-card--hlist">
  //     <a class="t19-card__thumb" href="/d/{slug}/" title="片名">
  //       <img src="封面">
  //     <div class="t19-card__info">
  //       <span class="t19-card__ep-num">全12集</span>
  //       <span class="t19-card__cat-tag">修仙</span>
  for (const item of items) {
    const slug = item.sourceId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // 卡片的 href 在 class 之前：<a href=".../d/{slug}/" class="t19-card__thumb" title="…">
    const anchor = new RegExp('href="[^"]*?/d/' + slug + '/"[^>]*class="t19-card__thumb"', "i").exec(html);
    if (!anchor) continue;
    const block = html.slice(anchor.index, anchor.index + 1800);
    const coverMatched = /<img[^>]*src="(https:\/\/[^"]+\.(?:jpg|jpeg|webp|png)[^"]*)"/i.exec(block);
    if (coverMatched) {
      const cover = unescapeHtml(coverMatched[1]);
      if (/^https:\/\//i.test(cover)) item.cover = cover;
    }
    const epMatched = /class="t19-card__ep-num"[^>]*>([^<]{1,24})</i.exec(block);
    if (epMatched) item.badge = clean(epMatched[1]);
    const tagMatched = /class="t19-card__cat-tag"[^>]*>([^<]{1,24})</i.exec(block);
    if (tagMatched) item.categoryName = clean(tagMatched[1]);
  }
  return items;
}

function categories(force) {
  const items = [];
  for (const entry of categoryTable) items.push({ id: entry.id, name: entry.name });
  for (const entry of fixedTable) items.push({ id: entry.id, name: entry.name });
  if (force !== true) {
    const cached = host.cacheGet("categories");
    if (cached !== null) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (error) { /* 缓存损坏时重建 */ }
    }
  }
  try { host.cacheSet("categories", JSON.stringify(items), 24 * 3600 * 1000); }
  catch (error) { host.log(siteName + "分类缓存写入失败：" + message(error)); }
  return items;
}

function validCategory(category) {
  const key = clean(category);
  if (key === "") return true;
  for (const entry of categories(false)) if (entry.id === key) return true;
  return false;
}

// 分类路径
function categoryPath(id, page) {
  const key = clean(id) || categoryTable[0].id;
  const current = Math.max(1, Math.floor(Number(page) || 1));
  let base = "";
  for (const entry of categoryTable) {
    if (entry.id === key) base = "/genre/" + entry.id + "/";
  }
  for (const entry of fixedTable) {
    if (entry.id === key) base = entry.path;
  }
  if (base === "") return "";
  if (current > 1) base += "page/" + current + "/";
  return base;
}

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const path = categoryPath(category, current);
  if (path === "") return { items: [], hasMore: false };
  const loaded = fetchPage(site + path, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/?s=" + encodeURIComponent(keyword) + (current > 1 ? "&paged=" + current : "");
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

function detail(sourceId) {
  const slug = clean(sourceId);
  if (slug === "") throw new Error(siteName + "影片 ID 为空");
  const loaded = fetchPage(site + "/d/" + slug + "/", site + "/");
  const html = loaded.body;

  let title = "";
  const t = /<title>([^<]*)<\/title>/i.exec(html);
  if (t) {
    const raw = clean(unescapeHtml(t[1]));
    title = raw.replace(/短剧在线观看.*$/, "").replace(/ - .*$/, "").trim();
  }
  if (title === "") {
    const h1 = /<h1[^>]*>([\s\S]{0,120}?)<\/h1>/i.exec(html);
    if (h1) title = clean(unescapeHtml(h1[1]));
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const coverMatched = /<video[^>]*poster="([^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  const cover = coverMatched ? unescapeHtml(coverMatched[1]) : "";

  const descMatched = /<meta[^>]+name="description"[^>]+content="([^"]*)"/i.exec(html);

  const drama = {
    id: host.dramaId(slug),
    source: host.source,
    sourceId: slug,
    title: title,
    totalEpisode: 1,
  };
  if (cover !== "" && /^https:\/\//i.test(cover)) drama.cover = cover;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  const chapters = [{
    id: host.chapterId(slug, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: site + "/d/" + slug + "/",
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

// 取流：详情页的 <video src>
function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const slug = parts.length >= 2 ? clean(parts[1]) : "";
  if (slug === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/d/" + slug + "/";
  const loaded = fetchPage(pageUrl, site + "/");
  const html = loaded.body;

  const videoMatched = /<video[^>]*src="([^"]+)"/i.exec(html);
  if (!videoMatched) throw new Error(siteName + "详情页没有播放地址");
  const url = unescapeHtml(videoMatched[1]);
  if (!/^https:\/\//i.test(url)) throw new Error(siteName + "播放地址不是有效的 HTTPS 地址");

  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };
  const variants = [{ url: url, quality: 0, referer: site + "/", credentials: credentials }];

  // 站点有时给多线路（同一页多个 video 标签）
  const videoRe = /<video[^>]*src="([^"]+)"/gi;
  let matched = videoRe.exec(html);
  while (matched !== null) {
    const other = unescapeHtml(matched[1]);
    if (/^https:\/\//i.test(other) && !variants.some((one) => one.url === other)) {
      variants.push({ url: other, quality: 0, referer: site + "/", credentials: credentials });
    }
    matched = videoRe.exec(html);
  }
  return Object.assign({}, variants[0], { variants: variants });
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};
