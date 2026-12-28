// 634影视 站源模块
// 形态：苹果 CMS v10 + stui 模板
//   列表  /index.php/vod/show/by/{sort}/id/{tid}/page/{p}.html
//   搜索  /index.php/vod/search/wd/{kw}.html（第 2 页起 /page/{p}/wd/{kw}.html）
//   详情  /index.php/vod/detail/id/{id}.html
//   播放  /index.php/vod/play/id/{id}/sid/{sid}/nid/1.html → player_aaaa.url = m3u8
// 移植自 iDuanJu idj1 插件 com.idj.bundled.tx634，按视界模块契约改写为同步导出
"use strict";

const siteName = "634影视";
const site = "https://634.tv";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const perPage = 36;
const maxPages = 200;
const searchPageLimit = 50;

// 分区
const categoryTable = [
  { id: "1", name: "麻豆视频" },
  { id: "2", name: "日本视频" },
  { id: "3", name: "欧美视频" },
  { id: "4", name: "动漫视频" },
  { id: "5", name: "国产视频" },
  { id: "6", name: "麻豆原创" },
  { id: "7", name: "91制片厂" },
  { id: "8", name: "天美传媒" },
  { id: "9", name: "蜜桃影像" },
  { id: "10", name: "星空传媒" },
  { id: "11", name: "皇家华人" },
  { id: "12", name: "精东影业" },
];

// 排序维度（站点 /vod/show/by/{sort}/）
const sortTable = [
  { id: "time", name: "最新" },
  { id: "hits", name: "人气" },
  { id: "score", name: "评分" },
];

// 已声明的 CDN 家族：站点会漂移，未知域名记录日志
const knownCdn = [
  "634.tv", "cdn2020.com", "thm3u8.co", "98jpm3u8.vip", "97img.com",
  "jpm3u8.vip", "hs100.top", "cctv05.com", "thjpg16.vip", "98jpg1.vip", "qmjpg20.xyz",
  "jp98jpg5.bar", "thjpg12.top", "thjpg15.vip", "98jpg2.vip",
];

function clean(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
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

// 站点的 player_aaaa 是完整 JSON 对象
function playerObject(html) {
  const at = html.indexOf("player_aaaa");
  if (at < 0) return null;
  const start = html.indexOf("{", at);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch (error) {
          return null;
        }
      }
    }
  }
  return null;
}

function cdnKnown(url) {
  const matched = /^https?:\/\/([^\/]+)/i.exec(String(url || ""));
  if (!matched) return true;
  const host = matched[1].split(":")[0].toLowerCase();
  for (const item of knownCdn) {
    if (host === item || host.slice(-(item.length + 1)) === "." + item) return true;
  }
  return false;
}

// 站点把部分封面放在裸 IP:端口，App 不允许 IP 地址；这类地址一律丢弃
function coverOf(url) {
  const value = unescapeHtml(String(url || "")).trim();
  if (value === "") return "";
  if (!/^https:\/\//i.test(value)) return "";
  const matched = /^https:\/\/([^\/]+)/i.exec(value);
  if (!matched) return "";
  const host = matched[1].split(":")[0];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return "";
  return cdnKnown(value) ? value : "";
}

// 列表卡片
function parseList(html, page) {
  const items = [];
  const seen = {};
  const cardRe = /<a[^>]*class="[^"]*stui-vodlist__thumb[^"]*"[^>]*href="([^"]+)"[^>]*title="([^"]*)"[^>]*data-original="([^"]*)"/g;
  let matched = cardRe.exec(html);
  while (matched !== null) {
    const href = matched[1];
    const idMatched = /\/vod\/play\/id\/(\d+)\//.exec(href);
    if (idMatched) {
      const id = idMatched[1];
      const title = clean(unescapeHtml(matched[2]));
      if (title !== "" && !seen[id]) {
        seen[id] = true;
        const drama = {
          id: host.dramaId(id),
          source: host.source,
          sourceId: id,
          title: title,
        };
        const cover = coverOf(matched[3]);
        if (cover !== "") drama.cover = cover;
        items.push(drama);
      }
    }
    matched = cardRe.exec(html);
  }
  const hasMore = items.length > 0 && html.indexOf("/page/" + (page + 1) + ".html") >= 0;
  return { items: items, hasMore: hasMore };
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
  const key = clean(category) || categoryTable[0].id;
  if (!validCategory(key)) return { items: [], hasMore: false };
  const url = site + "/index.php/vod/show/by/time/id/" + encodeURIComponent(key) + "/page/" + current + ".html";
  const loaded = fetchPage(url, site + "/");
  const parsed = parseList(loaded.body, current);
  if (parsed.items.length === 0 && current === 1 && loaded.body.indexOf("stui-vodlist") < 0) {
    throw new Error(siteName + "分类页没有解析到条目，可能站点改版");
  }
  return parsed;
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const path = current <= 1
    ? "/index.php/vod/search/wd/" + encodeURIComponent(keyword) + ".html"
    : "/index.php/vod/search/page/" + current + "/wd/" + encodeURIComponent(keyword) + ".html";
  const loaded = fetchPage(site + path, site + "/");
  return parseList(loaded.body, current);
}

function suggestions(query) {
  const keyword = clean(query);
  if (keyword === "") return [];
  try {
    const loaded = fetchPage(site + "/index.php/ajax/suggest?mid=1&wd=" + encodeURIComponent(keyword), site + "/");
    const parsed = JSON.parse(loaded.body);
    const rows = (parsed && parsed.list) || [];
    const out = [];
    for (const row of rows) {
      if (!row) continue;
      const name = clean(unescapeHtml(row.name));
      if (name === "") continue;
      out.push(name);
      if (out.length >= 10) break;
    }
    return out;
  } catch (error) {
    return [];
  }
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (!/^\d+$/.test(id)) throw new Error(siteName + "影片 ID 无效");
  const loaded = fetchPage(site + "/index.php/vod/detail/id/" + id + ".html", site + "/");
  const html = loaded.body;

  let title = "";
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) title = clean(unescapeHtml(h1[1]).replace(/<span[\s\S]*$/, ""));
  if (title === "") {
    const t = /<title>([^<]*)<\/title>/i.exec(html);
    if (t) title = clean(unescapeHtml(t[1]).split("详情介绍")[0]);
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const coverMatched = /stui-content__thumb[\s\S]{0,600}?data-original="([^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  let cover = coverMatched ? coverOf(coverMatched[1]) : "";

  // 站点封面多在裸 IP:端口（App 不允许），用播放线路同目录的 vod.jpg 兜底
  if (cover === "") {
    try {
      const player = fetchPage(site + "/index.php/vod/play/id/" + id + "/sid/1/nid/1.html", site + "/").body;
      const parsed = playerObject(player);
      const url = parsed && parsed.url ? unescapeHtml(String(parsed.url)).trim() : "";
      if (/^https:\/\//i.test(url)) {
        const at = url.lastIndexOf("/");
        if (at > 0) {
          const candidate = coverOf(url.slice(0, at + 1) + "vod.jpg");
          if (candidate !== "") cover = candidate;
        }
      }
    } catch (error) {
      // 封面兜底失败不影响详情
    }
  }

  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    totalEpisode: 1,
  };
  if (cover !== "") drama.cover = cover;

  const detailMatched = /stui-content__detail[\s\S]{0,1500}?<\/div>\s*<\/div>/i.exec(html);
  if (detailMatched) {
    const text = clean(unescapeHtml(detailMatched[0]));
    const lines = [];
    const keys = ["类型", "地区", "年份", "主演", "导演", "更新"];
    for (const key of keys) {
      const matched = new RegExp(key + "：\\s*([^\\s]+(?:\\s+[^\\s：]+)*?)(?=\\s+(?:类型|地区|年份|主演|导演|更新|简介)：|$)").exec(text);
      if (matched) {
        const value = clean(matched[1]);
        if (value !== "" && value !== "未知" && value !== "详情") lines.push(key + "：" + value);
      }
    }
    if (lines.length > 0) drama.intro = lines.join(" · ");
  }

  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: site + "/index.php/vod/play/id/" + id + "/sid/1/nid/1.html",
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

// 逐条线路取地址并按实测码率排序
function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const id = parts.length >= 2 ? clean(parts[1]) : "";
  if (!/^\d+$/.test(id)) throw new Error(siteName + "播放信息无效，请刷新详情");

  const lines = [];
  let lastError = null;
  for (let sid = 1; sid <= 3; sid++) {
    let html = "";
    try {
      html = fetchPage(site + "/index.php/vod/play/id/" + id + "/sid/" + sid + "/nid/1.html", site + "/").body;
    } catch (error) {
      lastError = error;
      continue;
    }
    const parsed = playerObject(html);
    if (!parsed || !parsed.url) {
      lastError = lastError || new Error(siteName + "线路 " + sid + " 没有播放地址");
      continue;
    }
    const url = unescapeHtml(String(parsed.url)).trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const from = parsed.from ? String(parsed.from).toUpperCase() : "HLS";

    let kbps = 0;
    try {
      const playlist = fetchPage(url, site + "/").body;
      const target = Number((/TARGETDURATION:(\d+)/.exec(playlist) || [0, 10])[1]) || 10;
      const linesOfPlaylist = playlist.split(/\r?\n/);
      let segment = "";
      for (const line of linesOfPlaylist) {
        const value = line.trim();
        if (value !== "" && value.charAt(0) !== "#") { segment = value; break; }
      }
      if (segment !== "") {
        const segmentUrl = segment.indexOf("http") === 0 ? segment : url.slice(0, url.lastIndexOf("/") + 1) + segment;
        const response = host.fetch({
          url: segmentUrl,
          method: "GET",
          headers: { "User-Agent": desktopUA, Referer: site + "/" },
          timeoutMs: 8000,
          limit: 2 * 1024 * 1024,
          followRedirects: true,
          anyStatus: true,
        });
        if (response.status >= 200 && response.status < 300) {
          kbps = Math.round(String(response.body || "").length * 8 / target / 1000);
        }
      }
    } catch (error) {
      // 探测失败不影响该线路本身可播
    }

    const label = kbps > 0
      ? from + " · " + (kbps >= 1000 ? (kbps / 1000).toFixed(1) + "Mbps" : kbps + "kbps")
      : from;
    lines.push({ kbps: kbps, url: url, label: label });
  }
  if (lines.length === 0) {
    if (lastError) throw lastError;
    throw new Error(siteName + "所有线路都没有拿到播放地址");
  }

  lines.sort((a, b) => b.kbps - a.kbps);
  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };
  const variants = lines.map((line) => {
    if (!cdnKnown(line.url)) host.log(siteName + " 未声明的 CDN：" + line.url.split("/")[2]);
    return {
      url: line.url,
      quality: 0,
      referer: site + "/",
      credentials: credentials,
      label: line.label,
    };
  });
  return Object.assign({}, variants[0], { variants: variants });
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
  suggestions: suggestions,
};
