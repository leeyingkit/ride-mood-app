// Live test on the Mac against the real OpenStreetMap services, using the installed Google Chrome.
//   node live_check.mjs            (serves this folder on 127.0.0.1:8099; screenshots go to ./shots)
import { chromium } from "playwright-core";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const dir = path.dirname(new URL(import.meta.url).pathname);
fs.mkdirSync(dir + "/shots", { recursive: true });
const srv = http.createServer((q, r) => { const f = path.join(dir, q.url.split("?")[0] === "/" ? "index.html" : q.url.split("?")[0]);
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "Content-Type": f.endsWith(".js") ? "text/javascript" : "text/html" }); r.end(b); }); }).listen(8099);
const CASES = [
  { name: "tiong-bahru-stressed", at: { latitude: 1.2847, longitude: 103.8270 }, text: "Stressed after work, want something calm by the water, about half an hour" },
  { name: "punggol-restless", at: { latitude: 1.4043, longitude: 103.9020 }, text: "Restless, need a proper workout for an hour" },
  { name: "bishan-hungry", at: { latitude: 1.3510, longitude: 103.8485 }, text: "Hungry, quick ride to good coffee" },
  { name: "marina-romantic", at: { latitude: 1.2800, longitude: 103.8540 }, text: "Date night with my wife, somewhere scenic at sunset" },
  { name: "jurong-sad", at: { latitude: 1.3329, longitude: 103.7436 }, text: "Feeling a bit down and lonely today" },
];
const b = await chromium.launch({ channel: "chrome", headless: true });
const out = [];
for (const c of CASES) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, geolocation: c.at, permissions: ["geolocation"] });
  const pg = await ctx.newPage(); const errs = [];
  pg.on("pageerror", e => errs.push(String(e)));
  const t0 = Date.now(); let res = { case: c.name };
  try {
    await pg.goto("http://127.0.0.1:8099/");
    await pg.fill("#mood", c.text); await pg.click("#locate");
    await pg.waitForSelector("#locStatus.ok", { timeout: 15000 }); await pg.waitForTimeout(1500);
    res.from = await pg.innerText("#locStatus");
    await pg.click("#go");
    await pg.waitForSelector("#pick h2, #err.show", { timeout: 100000 });
    await pg.waitForFunction(() => !document.body.classList.contains("busy"), null, { timeout: 60000 });
    await pg.waitForTimeout(2500);
    if (await pg.isVisible("#err.show")) res.error = (await pg.innerText("#err")).replace(/\s+/g, " ");
    else {
      res.pick = await pg.innerText("#pick h2"); res.kind = await pg.innerText("#pick .kind");
      res.stats = (await pg.innerText("#pick .stats")).replace(/\s+/g, " ");
      res.warn = await pg.locator("#pick .warn").allInnerTexts();
      res.options = await pg.locator(".alt b").allInnerTexts();
      res.routeDrawn = await pg.locator(".leaflet-overlay-pane path").count();
      res.tiles = await pg.evaluate(() => [...document.querySelectorAll(".leaflet-tile")].filter(i => i.complete && i.naturalWidth).length);
    }
  } catch (e) { res.error = String(e).slice(0, 300); }
  res.seconds = Math.round((Date.now() - t0) / 1000); res.pageErrors = errs;
  await pg.screenshot({ path: dir + "/shots/" + c.name + ".png", fullPage: true });
  out.push(res); console.log(JSON.stringify(res));
  await ctx.close(); await new Promise(r => setTimeout(r, 2500));      // be gentle with the public services
}
await b.close(); srv.close();
