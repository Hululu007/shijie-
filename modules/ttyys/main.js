// 电影天堂 站源模块
// 形态：自研静态路由站（国内直连可用）
//   分类  /movie/ /series/ /anime/ /other/（?page=N 翻页）
//   详情  /{类型}/{slug}.html
//   播放  /play/{slug}-{集号}.html?provider={线路名}
// 取流：播放页里是 HTML 实体化的 JSON 数组，形如
//   {"provider":"360zy","name":"360 M3U8","url":"https://.../index.m3u8"}
// 说明：同一集有多条线路（provider 不同），分别对应不同 CDN。
"use strict";

const siteName = "电影天堂";
const site = "https://www.ttyys.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 200;
const searchPageLimit = 50;

// 分类
const categoryTable = [
  { id: "movie", name: "电影" },
  { id: "series", name: "剧集" },
  { id: "anime", name: "动漫" },
  { id: "other", name: "其他" },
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

// 页面里部分 JSON 被 HTML 实体化（&#34; 等），先反转义再取
function decodeEntities(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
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
    timeoutMs: 20000,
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

// 列表卡片：<a href="/{类型}/{slug}.html" ...><img src="封面" ...><h3>片名</h3>
// sourceId 用 "{类型}/{slug}"，详情页需要类型才能定位路径
function parseList(html, types) {
  const items = [];
  const seen = {};
  const pattern = types.join("|");
  const linkRe = new RegExp('href="/(' + pattern + ')/([a-z0-9\\-]+(?:-\\d+)?\\.html)"', "gi");
  const links = [];
  let matched = linkRe.exec(html);
  while (matched !== null) {
    const key = matched[1] + "/" + matched[2];
    if (links.indexOf(key) < 0) links.push(key);
    matched = linkRe.exec(html);
  }
  for (const key of links) {
    if (seen[key]) continue;
    const slug = key.replace(/\.html$/i, "");
    const at = html.indexOf('href="/' + key + '"');
    const card = html.slice(Math.max(0, at - 400), at + 900);
    const titleMatched = /<h[23][^>]*>([\s\S]{0,120}?)<\/h[23]>/i.exec(card) ||
      /title="([^"]{1,120})"/i.exec(card) ||
      /alt="([^"]{1,120})"/i.exec(card);
    const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
    if (title === "") continue;
    const coverMatched = /(?:src|data-src|poster)="(https:\/\/[^"]+\.(?:jpg|jpeg|webp|png)[^"]*)"/i.exec(card);
    seen[key] = true;
    const drama = {
      id: host.dramaId(slug),
      source: host.source,
      sourceId: slug,
      title: title,
    };
    if (coverMatched) {
      const cover = unescapeHtml(coverMatched[1]);
      if (/^https:\/\//i.test(cover)) drama.cover = cover;
    }
    items.push(drama);
  }
  return items;
}

function categories(force) {
  const items = categoryTable.map((entry) => ({ id: entry.id, name: entry.name }));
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
  for (const entry of categoryTable) if (entry.id === key) return true;
  return false;
}

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const type = clean(category) || categoryTable[0].id;
  if (!validCategory(type)) return { items: [], hasMore: false };
  const url = site + "/" + type + "/" + (current > 1 ? "?page=" + current : "");
  const loaded = fetchPage(url, site + "/" + type + "/");
  const items = parseList(loaded.body, [type]);
  return { items: items, hasMore: items.length > 0 };
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/search?wd=" + encodeURIComponent(keyword) + (current > 1 ? "&page=" + current : "");
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body, ["movie", "series", "anime", "other"]);
  // 站点的搜索结果只有一页，翻页会返回同样的内容
  return { items: items, hasMore: items.length > 0 && current === 1 };
}

// 详情：/play/{slug}-{集号}.html?provider={线路}
function detail(sourceId) {
  const slug = clean(sourceId);
  if (slug === "") throw new Error(siteName + "影片 ID 为空");
  const slash = slug.indexOf("/");
  const type = slash > 0 ? slug.slice(0, slash) : "movie";
  const name = slash > 0 ? slug.slice(slash + 1) : slug;
  const loaded = fetchPage(site + "/" + type + "/" + name + ".html", site + "/");
  const html = loaded.body;

  let title = "";
  const t = /<title>([^<]*)<\/title>/i.exec(html);
  if (t) title = clean(unescapeHtml(t[1]).split("_")[0].replace(/免费观看.*$/, ""));
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const coverMatched = /(?:data-poster|poster|og:image)[^>]*content="(https:\/\/[^"]+)"/i.exec(html) ||
    /(?:data-poster|poster)="(https:\/\/[^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="(https:\/\/[^"]+)"/i.exec(html);
  const cover = coverMatched ? unescapeHtml(coverMatched[1]) : "";

  const descMatched = /<div[^>]*class="[^"]*(?:detail-desc|plot|summary|content)[^"]*"[^>]*>([\s\S]{0,3000}?)<\/div>/i.exec(html) ||
    /<meta[^>]+name="description"[^>]+content="([^"]*)"/i.exec(html);

  const drama = {
    id: host.dramaId(slug),
    source: host.source,
    sourceId: slug,
    title: title,
  };
  if (cover !== "" && /^https:\/\//i.test(cover)) drama.cover = cover;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  // 分集：按集号聚合，同一集的多条线路并入一条分集
  const episodeMap = {};
  const order = [];
  const playRe = /href="\/play\/([a-z0-9\-]+)-(\d+)\.html\?provider=([a-z0-9_]+)"/gi;
  let matched = playRe.exec(html);
  while (matched !== null) {
    const number = Number(matched[2]) || 0;
    const provider = matched[3];
    if (number > 0) {
      if (!episodeMap[number]) {
        episodeMap[number] = { number: number, providers: [] };
        order.push(number);
      }
      if (episodeMap[number].providers.indexOf(provider) < 0) {
        episodeMap[number].providers.push(provider);
      }
    }
    matched = playRe.exec(html);
  }
  if (order.length === 0) throw new Error(siteName + "详情页没有分集");

  order.sort((a, b) => a - b);
  const chapters = [];
  for (const number of order) {
    const entry = episodeMap[number];
    const providers = entry.providers.join(",");
    chapters.push({
      id: host.chapterId(slug, number + "|" + providers),
      source: host.source,
      title: "第 " + number + " 集",
      currentEpisode: number,
      pageUrl: site + "/play/" + name + "-" + number + ".html",
      referer: site + "/" + type + "/" + name + ".html",
    });
  }
  drama.totalEpisode = chapters.length;
  return { drama: drama, chapters: chapters };
}

// 取流：播放页里是 HTML 实体化的 JSON 数组
function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const key = parts.length >= 2 ? clean(parts[1]) : "";
  if (key === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const fields = key.split("|");
  // key 形如 "{类型}/{slug}"，分集键里带集号与线路
  const source = fields[0] || "";
  const number = Number(fields[1]) || 1;
  const providers = fields.length > 2 && fields[2] !== "" ? fields[2].split(",") : [];
  const slash = source.indexOf("/");
  const type = slash > 0 ? source.slice(0, slash) : "movie";
  const name = slash > 0 ? source.slice(slash + 1) : source;
  if (name === "") throw new Error(siteName + "播放信息无效，请刷新详情");

  const pageUrl = clean(chapter.pageUrl) || site + "/play/" + name + "-" + number + ".html";
  const loaded = fetchPage(pageUrl, site + "/" + type + "/" + name + ".html");
  const decoded = decodeEntities(loaded.body);

  const variants = [];
  const seen = {};
  const jsonRe = /\{"provider":"([^"]*)","name":"([^"]*)","url":"(https:[^"]+)"\}/g;
  let matched = jsonRe.exec(decoded);
  while (matched !== null) {
    const provider = matched[1];
    const url = matched[3];
    if (providers.length > 0 && providers.indexOf(provider) < 0) {
      matched = jsonRe.exec(decoded);
      continue;
    }
    if (!seen[url]) {
      seen[url] = true;
      variants.push({ url: url, quality: 0, provider: provider, name: matched[2] });
    }
    matched = jsonRe.exec(decoded);
  }
  if (variants.length === 0) {
    // 兜底：直接抓页面里的 m3u8
    const fallback = /https:\/\/[^"'\s\\]+\.m3u8/.exec(decoded);
    if (fallback) variants.push({ url: fallback[0], quality: 0, provider: "", name: "" });
  }
  if (variants.length === 0) throw new Error(siteName + "播放页没有解析到播放源");

  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };
  const lines = variants.map((variant) => ({
    url: variant.url,
    quality: variant.quality,
    referer: site + "/",
    credentials: credentials,
  }));
  return Object.assign({}, lines[0], { variants: lines });
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};
