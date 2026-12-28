// 火狐影视 站源模块
// 形态：苹果 CMS v10 改造版（hhxc 模板），国内直连可用
//   分类分页  /type/{tid}/page/{p}.html
//   题材/地区/年份/排序  /show/{tid}[-{area}][-{by}][-{year}].html（不翻页，每页 30 条）
//   详情      /detail/{id}.html
//   播放      /play/{id}-{sid}-{nid}.html → player_aaaa.url = m3u8
// 说明：站点的搜索接口（POST /search/…）会跳到 JS 安全验证页，无法在模块内取数，
//       因此不声明 search 能力，改用题材/地区/年份筛选覆盖找片需求。
"use strict";

const siteName = "火狐影视";
const site = "https://www.hhvod.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 300;

// 频道
const categoryTable = [
  { id: "1", name: "电影" },
  { id: "2", name: "连续剧" },
  { id: "3", name: "综艺" },
  { id: "4", name: "动漫" },
  { id: "19", name: "短剧" },
  { id: "20", name: "理论片" },
];

// 题材（站点电影频道的子分类，show 路由用数字 id）
const genreTable = [
  { id: "5", name: "动作片" },
  { id: "6", name: "喜剧片" },
  { id: "7", name: "爱情片" },
  { id: "8", name: "科幻片" },
  { id: "9", name: "恐怖片" },
  { id: "10", name: "剧情片" },
  { id: "11", name: "战争片" },
  { id: "21", name: "纪录片" },
  { id: "22", name: "邵氏大片" },
  { id: "28", name: "动漫电影" },
];

// 地区（分类 ID 用 ASCII，中文名只作展示，映射表在 areaNameMap）
const areaTable = [
  { id: "cn", name: "大陆", area: "大陆" },
  { id: "hk", name: "香港", area: "香港" },
  { id: "tw", name: "台湾", area: "台湾" },
  { id: "jp", name: "日本", area: "日本" },
  { id: "kr", name: "韩国", area: "韩国" },
  { id: "us", name: "美国", area: "美国" },
  { id: "fr", name: "法国", area: "法国" },
  { id: "uk", name: "英国", area: "英国" },
  { id: "de", name: "德国", area: "德国" },
  { id: "th", name: "泰国", area: "泰国" },
  { id: "in", name: "印度", area: "印度" },
  { id: "ru", name: "俄罗斯", area: "俄罗斯" },
  { id: "other", name: "其他", area: "其他" },
];

// 年份
const yearTable = [
  "2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018", "2017", "2016",
];

// 排序
const sortTable = [
  { id: "time", name: "最新" },
  { id: "hits", name: "最热" },
  { id: "score", name: "评分" },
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

// player_aaaa 是完整的 JSON 对象
function playerObject(html) {
  const matched = /player_aaaa\s*=\s*(\{[\s\S]*?\})\s*<\/script>/.exec(html);
  if (!matched) return null;
  try {
    return JSON.parse(matched[1]);
  } catch (error) {
    return null;
  }
}

// 列表卡片：<a class="vodlist__thumb lazyload" href="/detail/{id}.html" title="片名" data-original="封面">
function parseList(html) {
  const items = [];
  const seen = {};
  const cardRe = /<a[^>]*class="[^"]*vodlist__thumb[^"]*"[^>]*href="\/detail\/([^"]+)"[^>]*title="([^"]*)"[^>]*data-original="([^"]*)"/g;
  let matched = cardRe.exec(html);
  while (matched !== null) {
    const path = matched[1].replace(/\.html$/i, "");
    const title = clean(unescapeHtml(matched[2]));
    if (title !== "" && !seen[path]) {
      seen[path] = true;
      const drama = {
        id: host.dramaId(path),
        source: host.source,
        sourceId: path,
        title: title,
      };
      const cover = unescapeHtml(matched[3]).trim();
      if (/^https:\/\//i.test(cover)) drama.cover = cover;
      items.push(drama);
    }
    matched = cardRe.exec(html);
  }
  return items;
}

// 地区 ASCII id → 站点路由用的中文名
const areaNameMap = {};
for (const entry of areaTable) areaNameMap[entry.id] = entry.area;

// 筛选分类用扁平 ASCII id，宿主禁止分类 ID 里出现 | 等字符。
// 命名规则：
//   t{类型id}            频道
//   g{题材id}            题材（站点独立路由）
//   a{地区id}            地区
//   y{年份}              年份
//   s{排序id}            排序
// 单段筛选用各自的 ID（t1 / g5 / acn / y2026 / shits）。
// 站点的 show 路由不支持类型与其它维度组合（实测组合请求返回空页），
// 因此分类表只提供单维度入口，不做组合筛选。
const filterSpec = {};

function registerFilter(id, spec) {
  filterSpec[id] = spec;
  return id;
}

for (const entry of categoryTable) registerFilter("t" + entry.id, { type: entry.id });
for (const entry of genreTable) registerFilter("g" + entry.id, { genre: entry.id });
for (const entry of areaTable) registerFilter("a" + entry.id, { area: entry.area });
for (const year of yearTable) registerFilter("y" + year, { year: year });
for (const entry of sortTable) registerFilter("s" + entry.id, { sort: entry.id });

function parseCategory(raw) {
  const key = clean(raw);
  const single = filterSpec[key];
  if (single) {
    return {
      type: single.type !== undefined ? single.type : "1",
      genre: single.genre || "",
      area: single.area || "",
      sort: single.sort || "",
      year: single.year || "",
    };
  }
  return { type: key || categoryTable[0].id, genre: "", area: "", sort: "", year: "" };
}

// 频道走 /type/{id}/page/{p}.html（可翻页）；筛选走 /show/…（每页 30 条）
function isPagedCategory(raw) {
  const key = clean(raw);
  const parsed = parseCategory(key);
  return parsed.genre === "" && parsed.area === "" && parsed.year === "" && parsed.sort === "";
}

function categories(force) {
  const items = [];
  for (const entry of categoryTable) items.push({ id: "t" + entry.id, name: entry.name });
  for (const entry of genreTable) items.push({ id: "g" + entry.id, name: entry.name, parent: "t1" });
  for (const entry of areaTable) items.push({ id: "a" + entry.id, name: entry.name, parent: "t1" });
  for (const year of yearTable) items.push({ id: "y" + year, name: year + "年", parent: "t1" });
  for (const entry of sortTable) items.push({ id: "s" + entry.id, name: entry.name, parent: "t1" });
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

// 分类分页：频道走 /type/{tid}/page/{p}.html；筛选走 /show/…（固定 30 条，不翻页）
function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const key = clean(category) || categoryTable[0].id;
  if (!validCategory(key)) return { items: [], hasMore: false };

  if (!isPagedCategory(key)) {
    const items = showPage(key);
    return { items: items, hasMore: false };
  }
  const parsed = parseCategory(key);
  const url = site + "/type/" + encodeURIComponent(parsed.type) + "/page/" + current + ".html";
  const loaded = fetchPage(url, site + "/type/" + parsed.type + ".html");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

// 筛选路由（按站点导航的原样格式拼装，两套并行）：
//   A. 类型 + 地区/排序/年份：/show/{类型}-{地区}-{排序}---------{年份}.html
//      站点路由是 12 段：段0=类型，段1=地区，段2=排序，段3..10=空，段11=年份
//      /show/1-----------.html               全部
//      /show/1-大陆----------.html            地区
//      /show/1-----------2026.html           年份（挂在末尾）
//      /show/1--hits---------.html           排序
//   B. 题材是独立的一套：/show/{题材id}-----------.html
//      /show/5-----------.html               动作片
// 该路由每页固定 30 条，不支持翻页。
function showPath(parsed) {
  if (parsed.genre !== "") {
    // 题材路由：题材 id 占第 1 段，其余为空
    return "/show/" + encodeURIComponent(parsed.genre) + "-----------.html";
  }
  let path = "/show/" + encodeURIComponent(parsed.type);
  path += "-" + encodeURIComponent(parsed.area);
  path += "-" + encodeURIComponent(parsed.sort);
  path += "---------";
  if (parsed.year !== "") path += encodeURIComponent(parsed.year);
  path += ".html";
  return path;
}

function showPage(category) {
  const loaded = fetchPage(site + showPath(parseCategory(category)), site + "/");
  return parseList(loaded.body);
}

function detail(sourceId) {
  const path = clean(sourceId);
  if (path === "") throw new Error(siteName + "影片 ID 为空");
  const loaded = fetchPage(site + "/detail/" + path + ".html", site + "/");
  const html = loaded.body;

  // 标题在详情主体 h2；页面第一个 h1 是站点 logo
  let title = "";
  const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(html);
  if (h2) title = clean(unescapeHtml(h2[1]));
  if (title === "") {
    const t = /<title>([^<]*)<\/title>/i.exec(html);
    if (t) {
      const matched = /《([^》]+)》/.exec(unescapeHtml(t[1]));
      title = matched ? clean(matched[1]) : clean(unescapeHtml(t[1]).split("-")[0]);
    }
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const coverMatched = /vodlist__thumb[^>]*data-original="([^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  const cover = coverMatched ? unescapeHtml(coverMatched[1]).trim() : "";

  const kindMatched = /<a href="\/search\/--[^"]*"[^>]*>([^<]{1,20})<\/a>/.exec(html);
  const kind = kindMatched ? clean(unescapeHtml(kindMatched[1])) : "";

  const descMatched = /<meta[^>]+name="description"[^>]+content="([^"]*)"/i.exec(html);

  const drama = {
    id: host.dramaId(path),
    source: host.source,
    sourceId: path,
    title: title,
  };
  if (cover !== "" && /^https:\/\//i.test(cover)) drama.cover = cover;
  if (kind !== "") drama.categoryName = kind;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  // 分集：/play/{id}-{sid}-{nid}.html
  const chapters = [];
  const seen = {};
  const playRe = /href="(\/play\/[^"]+)"[^>]*>([^<]{1,40})<\/a>/g;
  let matched = playRe.exec(html);
  while (matched !== null) {
    const href = matched[1];
    const name = clean(unescapeHtml(matched[2]));
    const keyMatched = /\/play\/([A-Za-z0-9]+)-(\d+)-(\d+)\.html/.exec(href);
    if (keyMatched && !seen[href]) {
      seen[href] = true;
      const number = Number(keyMatched[3]) || chapters.length + 1;
      chapters.push({
        id: host.chapterId(path, href),
        source: host.source,
        title: name !== "" ? name : "第 " + number + " 集",
        currentEpisode: number,
        pageUrl: site + href,
        referer: site + "/",
      });
    }
    matched = playRe.exec(html);
  }
  if (chapters.length === 0) throw new Error(siteName + "详情页没有分集");
  drama.totalEpisode = chapters.length;
  return { drama: drama, chapters: chapters };
}

// 取流：解析 player_aaaa，同集多线路最多探 4 条
function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const path = parts.length >= 2 ? clean(parts[1]) : "";
  if (path === "") throw new Error(siteName + "播放信息无效，请刷新详情");

  const pageUrl = clean(chapter.pageUrl);
  if (pageUrl === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const loaded = fetchPage(pageUrl, site + "/");
  const parsed = playerObject(loaded.body);
  if (!parsed) throw new Error(siteName + "播放页没有解析到播放源");
  const url = unescapeHtml(String(parsed.url || "")).trim();
  if (!/^https?:\/\//i.test(url)) throw new Error(siteName + "该线路没有播放地址");

  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };
  const variants = [{ url: url, quality: 0, referer: site + "/", credentials: credentials }];

  // 同一集的多条线路：详情页里同 id 不同 sid 的播放页
  const lines = [];
  const lineRe = /href="(\/play\/[^"]+)"/g;
  let matched = lineRe.exec(loaded.body);
  while (matched !== null) {
    if (lines.indexOf(matched[1]) < 0) lines.push(matched[1]);
    matched = lineRe.exec(loaded.body);
  }
  const current = pageUrl.slice(site.length);
  for (const line of lines) {
    if (line === current) continue;
    if (variants.length >= 4) break;
    try {
      const other = fetchPage(site + line, site + "/");
      const otherParsed = playerObject(other.body);
      const otherUrl = otherParsed ? unescapeHtml(String(otherParsed.url || "")).trim() : "";
      if (otherUrl === "" || !/^https?:\/\//i.test(otherUrl)) continue;
      if (variants.some((one) => one.url === otherUrl)) continue;
      variants.push({ url: otherUrl, quality: 0, referer: site + "/", credentials: credentials });
    } catch (error) {
      // 单条线路失败不影响其它线路
    }
  }

  const media = Object.assign({}, variants[0], { variants: variants });
  const from = parsed.from ? String(parsed.from) : "";
  if (from !== "") host.log(siteName + " 线路来源 " + from);
  return media;
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  showPage: showPage,
};
