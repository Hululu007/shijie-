// PPP.Porn（591av）站源模块
// 形态：自研静态站，国内直连可用
//   分类  /categories/{slug}/
//   列表  /new/ /pp1/ 等
//   详情  /v/{id}/
//   取流  详情页 var stream = '...m3u8'
// 重要：站点的 jmpres 分片在带 Referer 时会回落成 143 字节的假清单，
//       必须不带 Referer 请求，所以这里不设 referer/credentials。
"use strict";

const siteName = "PPP.Porn素人";
const site = "https://591av.ws";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 200;
const searchPageLimit = 50;

// 分类（站点 /categories/ 导航里的题材 slug）
// 顶层只留「最新 / 热门 / 推荐 / 题材」，其余题材挂到「题材」父项下，
// 避免顶层入口过多（宿主建议不超过 20 个）。
const genreTable = [
  { id: "china-av", name: "国产AV" },
  { id: "china", name: "国产" },
  { id: "japan", name: "日本" },
  { id: "korea", name: "韩国" },
  { id: "taiwan", name: "台湾" },
  { id: "hongkong", name: "香港" },
  { id: "se-asia", name: "东南亚" },
  { id: "amateur", name: "素人" },
  { id: "uncensored", name: "无码" },
  { id: "streamer", name: "主播" },
  { id: "cosplay", name: "Cosplay" },
  { id: "cheongsam", name: "旗袍" },
  { id: "costume", name: "制服" },
  { id: "office-lady", name: "OL" },
  { id: "maid", name: "女仆" },
  { id: "nurse", name: "护士" },
  { id: "student", name: "校园" },
  { id: "lesbian", name: "女同" },
  { id: "bdsm", name: "BDSM" },
  { id: "threesome", name: "3P" },
  { id: "exhibitionists", name: "露出" },
  { id: "first-person-pov", name: "POV" },
  { id: "flight-attendant", name: "空姐" },
  { id: "yoga-pants", name: "瑜伽裤" },
  { id: "pantyhose", name: "丝袜" },
  { id: "knee-socks", name: "及膝袜" },
  { id: "kemonomimi", name: "兽耳" },
  { id: "drama", name: "剧情" },
  { id: "acg", name: "二次元" },
  { id: "91-tanhua", name: "91漫画" },
  { id: "dolfin-shorts", name: "短片" },
  { id: "japan-producer", name: "日本厂商" },
];

// 固定入口（顶层）。注意：/categories/ 是分类总览页，不是视频列表，
// 所以只作为「题材」父项的锚点，不提供可打开的列表。
const fixedTable = [
  { id: "released", name: "最新发布", path: "/categories/released/" },
  { id: "new", name: "最新", path: "/new/" },
  { id: "hot", name: "热门", path: "/pp1/hot/" },
  { id: "pp1", name: "推荐", path: "/pp1/" },
];

// 题材父项：只做分组锚点，不参与列表
const genreParent = { id: "genres", name: "题材" };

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

// 卡片：<div class="item card-video"><a href="/v/{id}/"><img data-src="封面" alt="片名"><figcaption>时长</figcaption>
function parseList(html) {
  const items = [];
  const seen = {};
  const linkRe = /<a href="(https?:\/\/591av\.ws\/v\/([a-z0-9]+)\/)"[\s\S]{0,900}?<\/a>/g;
  let matched = linkRe.exec(html);
  while (matched !== null) {
    const id = matched[2];
    if (!seen[id]) {
      const block = matched[0];
      const titleMatched = /alt="([^"]{1,160})"/.exec(block);
      const coverMatched = /data-src="(https:\/\/[^"]+\.(?:jpg|jpeg|webp|png)[^"]*)"/.exec(block);
      const durationMatched = /<figcaption class="card-video__duration">([^<]{1,20})</.exec(block);
      const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
      if (title !== "") {
        seen[id] = true;
        const drama = {
          id: host.dramaId(id),
          source: host.source,
          sourceId: id,
          title: title,
        };
        if (coverMatched) {
          const cover = unescapeHtml(coverMatched[1]);
          if (/^https:\/\//i.test(cover)) drama.cover = cover;
        }
        if (durationMatched) drama.badge = clean(durationMatched[1]);
        items.push(drama);
      }
    }
    matched = linkRe.exec(html);
  }
  return items;
}

function categories(force) {
  const items = [];
  for (const entry of fixedTable) items.push({ id: entry.id, name: entry.name });
  items.push({ id: genreParent.id, name: genreParent.name });
  for (const entry of genreTable) items.push({ id: entry.id, name: entry.name, parent: genreParent.id });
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

function categoryPath(id) {
  const key = clean(id) || fixedTable[0].id;
  for (const entry of fixedTable) if (entry.id === key) return entry.path;
  for (const entry of genreTable) if (entry.id === key) return "/categories/" + entry.id + "/";
  return fixedTable[0].path;
}

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const key = clean(category) || fixedTable[0].id;
  if (!validCategory(key)) return { items: [], hasMore: false };

  // 「题材」父项打开的是分类总览页，这里把题材卡片当条目返回，
  // 保证父项本身也是可打开的入口（宿主要求父项能打开列表）。
  if (key === genreParent.id) {
    const loaded = fetchPage(site + "/categories/", site + "/");
    return { items: parseGenres(loaded.body), hasMore: false };
  }

  const path = categoryPath(key);
  const url = current > 1 ? site + path + "page/" + current + "/" : site + path;
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

// 分类总览页里的题材卡片（card-cat-v2）
function parseGenres(html) {
  const items = [];
  const seen = {};
  const linkRe = /<a[^>]*href="https:\/\/591av\.ws\/categories\/([a-z0-9\-]+)\/"[^>]*>([\s\S]{0,900}?)<\/a>/g;
  let matched = linkRe.exec(html);
  while (matched !== null) {
    const slug = matched[1];
    if (!seen[slug]) {
      const titleMatched = /class="card-cat-v2__title"[^>]*>([^<]{1,60})</.exec(matched[2]);
      const coverMatched = /<img[^>]*src="(https:\/\/[^"]+\.(?:jpg|jpeg|webp|png)[^"]*)"/.exec(matched[2]);
      const countMatched = /class="card-cat-v2__count"[^>]*>([^<]{1,30})</.exec(matched[2]);
      const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
      if (title !== "") {
        seen[slug] = true;
        const item = {
          id: host.dramaId(slug),
          source: host.source,
          sourceId: slug,
          title: title,
          categoryName: "题材",
        };
        if (coverMatched) {
          const cover = unescapeHtml(coverMatched[1]);
          if (/^https:\/\//i.test(cover)) item.cover = cover;
        }
        if (countMatched) item.badge = clean(countMatched[1]);
        items.push(item);
      }
    }
    matched = linkRe.exec(html);
  }
  return items;
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/search/?q=" + encodeURIComponent(keyword);
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 && current === 1 };
}

function genreName(id) {
  for (const entry of genreTable) if (entry.id === id) return entry.name;
  return "题材";
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (id === "") throw new Error(siteName + "影片 ID 为空");

  // 题材项：点进去展示该题材下的视频列表
  let isGenre = false;
  for (const entry of genreTable) if (entry.id === id) isGenre = true;
  if (isGenre) {
    const loaded = fetchPage(site + "/categories/" + id + "/", site + "/");
    const items = parseList(loaded.body);
    if (items.length === 0) throw new Error(siteName + "该题材没有内容");
    return {
      drama: {
        id: host.dramaId(id),
        source: host.source,
        sourceId: id,
        title: genreName(id),
        totalEpisode: items.length,
      },
      chapters: items.map((item, index) => ({
        id: host.chapterId(id, String(index + 1) + "|" + item.sourceId),
        source: host.source,
        title: item.title,
        currentEpisode: index + 1,
        pageUrl: site + "/v/" + item.sourceId + "/",
        referer: site + "/",
      })),
    };
  }

  if (!/^[a-z0-9]+$/i.test(id)) throw new Error(siteName + "影片 ID 无效");
  const loaded = fetchPage(site + "/v/" + id + "/", site + "/");
  const html = loaded.body;

  let title = "";
  const t = /<title>([^<]*)<\/title>/i.exec(html);
  if (t) title = clean(unescapeHtml(t[1]).split(" - ")[0]);
  if (title === "") {
    const h1 = /<h1[^>]*>([\s\S]{0,140}?)<\/h1>/i.exec(html);
    if (h1) title = clean(unescapeHtml(h1[1]));
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const posterMatched = /<video[^>]*poster="([^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  const cover = posterMatched ? unescapeHtml(posterMatched[1]) : "";

  const descMatched = /<meta[^>]+name="description"[^>]+content="([^"]*)"/i.exec(html);

  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    totalEpisode: 1,
  };
  if (cover !== "" && /^https:\/\//i.test(cover)) drama.cover = cover;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: site + "/v/" + id + "/",
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const id = parts.length >= 2 ? clean(parts[1]) : "";
  if (!/^[a-z0-9]+$/i.test(id)) throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/v/" + id + "/";
  const loaded = fetchPage(pageUrl, site + "/");
  const html = loaded.body;

  // var stream = 'https://.../xxx.m3u8'
  const matched = /var\s+stream\s*=\s*'([^']+)'/.exec(html);
  if (!matched) throw new Error(siteName + "播放页没有解析到播放源");
  const url = unescapeHtml(matched[1]).trim();
  if (!/^https:\/\//i.test(url)) throw new Error(siteName + "播放地址不是有效的 HTTPS 地址");

  // 关键：不带 Referer 与 Origin。站点的 jmpres 在带 Referer 时会回落成
  // 143 字节的假清单（只有一个 tip.ts 广告分片），导致播不了。
  const media = {
    url: url,
    quality: 0,
    referer: "",
    credentials: { referer: "", userAgent: desktopUA },
  };
  return media;
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};
