import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = resolve(process.cwd(), "website");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".otf": "font/otf",
};
const server = createServer(async (request, response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const file = resolve(root, `.${pathname}`);
    if (file !== root && !file.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end();
      return;
    }
    const content = await readFile(file);
    response.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404).end("Not found");
  }
});
server.listen(0, "127.0.0.1");
await new Promise((resolveReady) => server.once("listening", resolveReady));

const fixture = {
  categories: [
    { id: "mobile", en: "Mobile Design", zh: "移动设计" },
    { id: "graphic", en: "Graphic Design", zh: "平面设计" },
  ],
  templates: [
    { id: "weather", title: { en: "Weather App", zh: "天气应用" }, description: { en: "A bright mobile forecast.", zh: "清爽的天气预报界面。" }, categories: ["mobile"], preview: "https://voo.run/discovery-fixture/weather.svg", author: "Mika", updatedAt: "2026-12-01T00:00:00Z", mediaType: "image" },
    { id: "poster", title: { en: "Orange Poster", zh: "橙色海报" }, description: { en: "An expressive editorial poster.", zh: "富有表现力的编辑风海报。" }, categories: ["graphic"], preview: "https://voo.run/discovery-fixture/poster.svg", author: "Ari", updatedAt: "2026-12-02T00:00:00Z", mediaType: "image" },
  ],
};
const styleFixture = [
  { id: "brand-native", name: "Native", nameZh: "原生", tagline: "Clear glass.", taglineZh: "清透玻璃。", coverImage: "https://voo.run/discovery-fixture/native.svg", sourceName: "Stringers", section: "styles" },
  { id: "brand-onyx", name: "Onyx Chapters", nameZh: "黑曜章节", tagline: "A quiet black deck.", taglineZh: "安静的黑色底板。", coverImage: "https://voo.run/discovery-fixture/onyx.svg", sourceName: "VOO", section: "styles" },
  { id: "brand-moss", name: "Moss Chorus", nameZh: "苔藓合唱", tagline: "Know every bird.", taglineZh: "认识每一声鸟鸣。", coverImage: "", colors: { canvas: "#152016", text: "#F5F8F1", action: "#9FF0A8" }, sourceName: "VOO", section: "styles" },
  { id: "inspiration-ui", name: "Editorial UI", nameZh: "编辑风 UI", tagline: "A crisp interface.", taglineZh: "清爽的界面。", coverImage: "https://voo.run/discovery-fixture/editorial.svg", sourceName: "Stringers", section: "inspiration" },
  { id: "inspiration-mobile", name: "Mobile Notes", nameZh: "移动笔记", tagline: "A calm mobile study.", taglineZh: "安静的移动端设计。", coverImage: "https://voo.run/discovery-fixture/notes.svg", sourceName: "Stringers", section: "inspiration" },
];

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/discover/catalog.json", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(styleFixture),
  }));
  await page.route("**/api/v1/templates", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(fixture),
  }));
  await page.route("https://voo.run/discovery-fixture/**", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1);
      const height = name.includes("poster") ? 420 : name.includes("weather") ? 280 : 320;
    return route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 ${height}"><defs><linearGradient id="g"><stop stop-color="#b2ffd6"/><stop offset="1" stop-color="#b984ff"/></linearGradient></defs><rect width="240" height="${height}" fill="#151518"/><rect x="16" y="16" width="208" height="${height - 32}" rx="16" fill="url(#g)"/></svg>`,
    });
  });

  await page.goto(`http://127.0.0.1:${server.address().port}/discover/`, { waitUntil: "domcontentloaded" });
  await page.locator(".card").nth(fixture.templates.length - 1).waitFor();
  assert.equal(await page.locator(".card").count(), 3, "The first tab shows all design styles");
  assert.equal(await page.locator("#tab-styles").getAttribute("aria-selected"), "true", "Design styles is the first selected tab");
  assert.equal(await page.locator(".feed").evaluate((element) => getComputedStyle(element).columnCount), "5");
  assert.equal(await page.locator(".card__image img").count(), 2, "Design style cards keep their full preview images");
  assert.equal(await page.locator(".card__specimen").count(), 1, "Styles without a cover still get a real palette specimen");

  await page.locator("#tab-inspiration").click();
  assert.equal(await page.locator(".card").count(), 4, "The second tab combines every inspiration and template item");
  assert.equal(await page.locator("#tab-inspiration").getAttribute("aria-selected"), "true", "Inspiration is the second tab");

  await page.locator("#search").fill("Weather");
  assert.equal(await page.locator(".card").count(), 1, "Search filters the full feed");
  await page.locator("#search").fill("");
  await page.locator('[data-category="graphic"]').click();
  assert.equal(await page.locator(".card").count(), 1, "Category filter keeps matching cards");

  await page.locator("#lang-toggle").click();
  assert.equal(await page.locator("h1").textContent(), "发现正在发生的创意。");
  assert.equal(await page.locator(".card h2").first().textContent(), "橙色海报");
  await page.locator("#lang-toggle").click();
  await page.locator("[data-category=all]").click();

  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    columns: getComputedStyle(document.querySelector(".feed")).columnCount,
    cards: [...document.querySelectorAll(".card")].map((card) => ({
      width: card.getBoundingClientRect().width,
      scrollWidth: card.scrollWidth,
    })),
  }));
  assert.equal(mobile.scrollWidth, mobile.width, "The discovery page has no mobile horizontal overflow");
  assert.equal(mobile.columns, "2", "The complete inspiration feed keeps two masonry columns on mobile");
  assert.ok(mobile.cards.every((card) => card.scrollWidth <= card.width + 1), "Mobile cards fit their columns");
  assert.deepEqual(errors, [], "The discovery page has no browser runtime errors");
  console.log(JSON.stringify({ passed: ["first design styles tab", "second complete inspiration tab", "search", "category filter", "English/Chinese switch", "mobile columns and width", "no browser errors"], mobile }));
} finally {
  await browser?.close();
  await new Promise((resolveClosed, reject) => server.close((error) => error ? reject(error) : resolveClosed()));
}
