#!/usr/bin/env python3
"""Browser tests on a phone viewport with every outside service stubbed (no internet needed).
    python3 e2e_test.py [--leaflet DIR] [--shots DIR]
DIR: an unpacked leaflet@1.9.4 package (its dist/ folder is served in place of unpkg)."""
import base64, functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
LEAF = sys.argv[sys.argv.index("--leaflet") + 1] if "--leaflet" in sys.argv else "/tmp/rmdeps/package"
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else "/tmp/rm-shots"
os.makedirs(SHOTS, exist_ok=True)
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6XOt3cAAAAASUVORK5CYII=")
TB = {"latitude": 1.2847, "longitude": 103.8270}
OVERPASS = {"elements": [
    {"type": "way", "id": 1, "tags": {"leisure": "park", "name": "Kallang Riverside Park"}, "center": {"lat": 1.3010, "lon": 103.8690}},
    {"type": "way", "id": 2, "tags": {"natural": "water", "water": "reservoir", "name": "MacRitchie Reservoir"}, "center": {"lat": 1.3420, "lon": 103.8330}},
    {"type": "node", "id": 3, "tags": {"amenity": "cafe", "name": "Tiong Bahru Bakery"}, "lat": 1.2850, "lon": 103.8320},
    {"type": "node", "id": 4, "tags": {"tourism": "viewpoint"}, "lat": 1.2780, "lon": 103.8020},
    {"type": "way", "id": 5, "tags": {"leisure": "marina", "name": "Keppel Marina"}, "center": {"lat": 1.2650, "lon": 103.8180}},
    {"type": "node", "id": 6, "tags": {"amenity": "cafe", "name": "Common Man Coffee"}, "lat": 1.2930, "lon": 103.8480},
]}
def osrm(url):
    a, b = url.split("/driving/")[1].split("?")[0].split(";")
    (x1, y1), (x2, y2) = [tuple(map(float, p.split(","))) for p in (a, b)]
    import math
    km = 6371 * 2 * math.asin(math.sqrt(math.sin(math.radians(y2 - y1) / 2) ** 2 + math.cos(math.radians(y1)) * math.cos(math.radians(y2)) * math.sin(math.radians(x2 - x1) / 2) ** 2)) * 1.3
    if abs(y2 - 1.2650) < 1e-4 and abs(x2 - 103.8180) < 1e-4: km = 168.0          # the marina: far by road (water in the way)
    return {"code": "Ok", "routes": [{"distance": km * 1000, "duration": km * 240, "geometry": {"type": "LineString",
            "coordinates": [[x1, y1], [(x1 + x2) / 2, y1], [(x1 + x2) / 2, y2], [x2, y2]]}}]}
SEARCH = [{"lat": "1.2847", "lon": "103.8270", "display_name": "Tiong Bahru, Bukit Merah, Singapore"},
          {"lat": "1.2860", "lon": "103.8310", "display_name": "Tiong Bahru Market, Seng Poh Road, Singapore"}]

fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (("  " + str(extra)) if extra and not cond else ""))
    if not cond: fails.append(name)

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=HERE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d/index.html" % srv.server_port

PHOTON_TAG = {"park": ("leisure", "park"), "reservoir": ("natural", "water"), "cafe": ("amenity", "cafe"), "viewpoint": ("tourism", "viewpoint"), "marina": ("leisure", "marina")}
def photon_features():
    out = []
    for e in OVERPASS["elements"]:
        t = e["tags"]; k = next(((a, b) for a, b in t.items() if (a, b) in PHOTON_TAG.values()), None)
        if not k: continue
        c = e.get("center") or {"lat": e["lat"], "lon": e["lon"]}
        out.append({"geometry": {"coordinates": [c["lon"], c["lat"]]}, "properties": {"name": t.get("name"), "osm_key": k[0], "osm_value": k[1], "osm_type": "W", "osm_id": e["id"]}})
    return {"features": out}

def stub(page, overpass="ok", router="ok", leaflet=True, search=SEARCH, photon="ok"):
    hits = {"overpass": 0, "router": 0, "photon": 0}
    def handle(route):
        u = route.request.url
        if "unpkg.com/leaflet" in u:
            if not leaflet: return route.abort()
            f = os.path.join(LEAF, "dist", u.split("/dist/")[1].split("?")[0])
            return route.fulfill(path=f)
        if "tile.openstreetmap.org" in u: return route.fulfill(body=PNG, content_type="image/png")
        if "photon.komoot.io" in u:
            hits["photon"] += 1
            if photon == "down": return route.fulfill(status=502, body="down")
            return route.fulfill(json={"features": []} if photon == "empty" else photon_features())
        if "/api/interpreter" in u:
            hits["overpass"] += 1
            if overpass == "down": return route.fulfill(status=504, body="busy")
            if overpass == "main-hangs" and "overpass-api.de" in u: return None     # never answered
            body = {"elements": []} if overpass == "empty" else OVERPASS
            return route.fulfill(json=body)
        if "routed-bike" in u or "brouter.de" in u:
            hits["router"] += 1
            if router == "down": return route.fulfill(status=503, body="down")
            return route.fulfill(json=osrm(u)) if "routed-bike" in u else route.fulfill(status=503, body="x")
        if "nominatim" in u and "/reverse" in u: return route.fulfill(json={"address": {"suburb": "Tiong Bahru"}})
        if "nominatim" in u and "/search" in u: return route.fulfill(json=search)
        if u.startswith(BASE.rsplit("/", 1)[0]): return route.continue_()
        return route.abort()
    page.route("**/*", handle)
    return hits

with sync_playwright() as p:
    b = p.chromium.launch()
    phone = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)

    # 1. Free text + location granted: best pick with route, reasons, alternatives, Google Maps link
    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    hits = stub(pg); pg.goto(BASE)
    check("E-1 Find is disabled until a location is set", pg.is_disabled("#go"))
    pg.fill("#mood", "Stressed after work, want something calm by the water, about half an hour")
    heard = pg.inner_text("#heard")
    check("E-2 the app says what it understood", "stressed" in heard and "water" in heard, heard)
    check("E-3 adjust controls show 30 min and easy", pg.input_value("#adj-min") == "30" and pg.input_value("#adj-eff") == "easy")
    pg.screenshot(path=SHOTS + "/1-ask.png", full_page=True)
    pg.click("#locate"); pg.wait_for_selector("#locStatus.ok")
    pg.wait_for_function("document.querySelector('#locStatus').textContent.includes('Tiong Bahru')")
    check("E-4 location named after reverse lookup", "Tiong Bahru" in pg.inner_text("#locStatus"))
    pg.click("#go"); pg.wait_for_selector("#pick h2")
    pg.wait_for_timeout(400)
    name = pg.inner_text("#pick h2")
    check("E-5 best pick is the reservoir (water, right distance)", name == "MacRitchie Reservoir", name)
    check("E-6 shows minutes and km from the bike route", "min" in pg.inner_text("#pick .stats") and "by bike route" in pg.inner_text("#pick .stats"))
    check("E-7 reasons mention the mood", "stress" in pg.inner_text("#pick .why"))
    check("E-8 exactly 3 options listed (pick + 2)", pg.locator(".alt").count() == 3, pg.locator(".alt").count())
    href = pg.get_attribute("#pick a.primary", "href")
    check("E-9 Google Maps bicycling link", "travelmode=bicycling" in href and "destination=1.342" in href, href)
    check("E-10 route drawn on the map", pg.locator(".leaflet-overlay-pane path").count() >= 1)
    pg.screenshot(path=SHOTS + "/2-result.png", full_page=True)
    pg.locator(".alt").nth(1).click(); pg.wait_for_timeout(500)
    check("E-11 tapping an alternative switches the pick", pg.inner_text("#pick h2") != name)
    check("E-12 nothing wider than the phone", pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    pg.click("#again"); check("E-13 back keeps the text", pg.input_value("#mood").startswith("Stressed"))
    check("E-14 no page errors", not errs, errs); ctx.close()

    # 2. Location refused -> typed place with a choice of matches
    ctx = b.new_context(**phone); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script("navigator.geolocation.getCurrentPosition = (ok, bad) => setTimeout(() => bad({code: 1}), 50);")
    stub(pg); pg.goto(BASE); pg.click("#t-guide")
    for sel in ('[data-group=mood] [data-v=hungry]', '[data-group=minutes] [data-v="20"]', '[data-group=see] [data-v=food]'):
        pg.click(sel)
    check("E-15 guided picks drive the summary", "hungry" in pg.inner_text("#heard") and pg.input_value("#adj-min") == "20")
    pg.click("#locate"); pg.wait_for_selector("#locStatus.bad")
    check("E-16 refused location explains and offers typing", "Type where you are" in pg.inner_text("#locStatus")
          and pg.evaluate("document.activeElement.id") == "where")
    pg.fill("#where", "Tiong Bahru"); pg.press("#where", "Enter"); pg.wait_for_selector("#sugg li")
    check("E-17 several matches -> pick one", pg.locator("#sugg li").count() == 2)
    pg.locator("#sugg button").nth(1).click()
    check("E-18 choosing a match enables Find", not pg.is_disabled("#go") and "Tiong Bahru Market" in pg.inner_text("#locStatus"))
    pg.screenshot(path=SHOTS + "/3-guided.png", full_page=True)
    pg.click("#go"); pg.wait_for_selector("#pick h2, #err.show")
    check("E-19 hungry 20 min -> a cafe at ride distance", pg.is_visible("#pick h2") and pg.inner_text("#pick h2") == "Common Man Coffee", pg.inner_text("#pick") if pg.is_visible("#pick") else pg.inner_text("#err"))
    check("E-20 no page errors", not errs, errs); ctx.close()

    # 3. Outages: places service down, routing down, map library down, nothing found
    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    hits = stub(pg, overpass="down", photon="down"); pg.goto(BASE); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok"); pg.click("#go")
    pg.wait_for_selector("#err.show")
    check("E-21 places outage: clear message, retry, all mirrors tried", "Can't reach" in pg.inner_text("#err") and hits["overpass"] == 3, hits)
    pg.screenshot(path=SHOTS + "/4-outage.png", full_page=True); ctx.close()

    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    stub(pg, router="down"); pg.goto(BASE); pg.fill("#mood", "stressed by the water"); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok"); pg.click("#go")
    pg.wait_for_selector("#pick h2")
    check("E-22 routing outage: estimate + straight line + explanation", "estimated" in pg.inner_text("#pick .stats") and "didn't answer" in pg.inner_text("#pick"))
    ctx.close()

    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    stub(pg, leaflet=False); pg.goto(BASE); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok"); pg.click("#go"); pg.wait_for_selector("#pick h2")
    check("E-23 map library unreachable: message, ride details still shown", "couldn't load" in pg.inner_text("#mapmsg") and not errs, errs)
    ctx.close()

    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    stub(pg, overpass="empty", photon="empty"); pg.goto(BASE); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok"); pg.click("#go"); pg.wait_for_selector("#err.show")
    check("E-24 nothing found: says so with two actions", "Nothing that fits" in pg.inner_text("#err") and pg.locator("#err [data-act]").count() == 2)
    pg.click("#err [data-act=back]"); check("E-25 'change mood' returns to the form", pg.is_visible("#mood"))
    ctx.close()

    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    hits = stub(pg, overpass="main-hangs", photon="down"); pg.goto(BASE); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok")
    import time as _t; t0 = _t.time(); pg.click("#go"); pg.wait_for_selector("#pick h2, #err.show", timeout=30000); took = _t.time() - t0
    check("E-28 main places server hangs: a mirror answers within seconds", pg.is_visible("#pick h2") and took < 15 and hits["overpass"] >= 2, (round(took, 1), hits, pg.is_visible("#pick h2")))
    pg.click("#again"); t0 = _t.time(); pg.click("#go"); pg.wait_for_selector("#pick h2"); n = hits["overpass"]
    check("E-29 searching again uses the cached places (no new request)", _t.time() - t0 < 5 and n == hits["overpass"], hits)
    ctx.close()

    ctx = b.new_context(**phone, geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page()
    hits = stub(pg); pg.goto(BASE); pg.fill("#mood", "stressed by the water"); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok")
    t0 = _t.time(); pg.click("#go"); pg.wait_for_selector("#pick h2"); took = _t.time() - t0
    check("E-30 Photon answers: 4 quick lookups, Overpass never asked", hits["photon"] == 4 and hits["overpass"] == 0 and took < 8, (hits, round(took, 1)))
    opts = pg.locator(".alt b").all_inner_texts()
    check("E-31 a place far by road (168 km) is never suggested", "Keppel Marina" not in opts and pg.inner_text("#pick h2") != "Keppel Marina", opts)
    ctx.close()

    # Appearance: Automatic / Light / Dark, remembered, overrides the system both ways
    ctx = b.new_context(**phone, color_scheme="dark"); pg = ctx.new_page(); stub(pg); pg.goto(BASE)
    bg = lambda: pg.evaluate("getComputedStyle(document.body).backgroundColor")
    auto_dark = bg(); pg.click('#theme [data-theme=light]'); forced_light = bg(); pg.reload(); remembered = bg()
    pg.click('#theme [data-theme=auto]'); back_auto = bg(); pg.reload(); auto_after = (bg(), pg.get_attribute('#theme [data-theme=auto]', "aria-checked"))
    check("E-32 appearance: Automatic follows the system; Light overrides a dark system and is remembered",
          auto_dark == "rgb(0, 0, 0)" and forced_light == "rgb(242, 242, 247)" and remembered == forced_light and back_auto == auto_dark and auto_after == (auto_dark, "true"),
          (auto_dark, forced_light, remembered, back_auto, auto_after))
    ctx.close()
    ctx = b.new_context(**phone, color_scheme="light"); pg = ctx.new_page(); stub(pg); pg.goto(BASE)
    pg.click('#theme [data-theme=dark]'); d = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    check("E-33 Dark overrides a light system", d == "rgb(0, 0, 0)" and pg.get_attribute('#theme [data-theme=dark]', "aria-checked") == "true", d)
    ctx.close()

    ctx = b.new_context(**phone, reduced_motion="reduce", geolocation=TB, permissions=["geolocation"]); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e))); stub(pg); pg.goto(BASE); pg.fill("#mood", "stressed by the water")
    pg.click("#locate"); pg.wait_for_selector("#locStatus.ok"); pg.click("#go"); pg.wait_for_selector("#pick h2"); pg.wait_for_timeout(300)
    anim = pg.evaluate("[...document.querySelectorAll('.alt, .pick, .pin-drop, .heard .mood')].map(e => getComputedStyle(e).animationName).filter(n => n !== 'none')")
    check("E-34 Reduce Motion: no animations, the ride still shows", not anim and pg.locator(".alt").count() == 3 and not errs, (anim, errs))
    cat = pg.evaluate("getComputedStyle(document.querySelector('.alt .dot')).backgroundColor")
    check("E-35 options carry their category colour", cat not in ("rgba(0, 0, 0, 0)", "rgb(255, 255, 255)"), cat)
    ctx.close()

    # 4. Small phone, dark mode
    ctx = b.new_context(viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True, color_scheme="dark", geolocation=TB, permissions=["geolocation"])
    pg = ctx.new_page(); stub(pg); pg.goto(BASE); pg.fill("#mood", "romantic sunset ride with my wife"); pg.click("#locate"); pg.wait_for_selector("#locStatus.ok")
    check("E-26 360px wide: no sideways scroll", pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    small = pg.evaluate("[...document.querySelectorAll('button,.chip,select,input,a.btn')].filter(e => e.offsetParent && (e.closest('label') || e).getBoundingClientRect().height < 40).map(e => e.id || e.textContent.trim().slice(0,20))")
    check("E-27 tap targets at least 40px tall", not small, small)
    pg.click("#go"); pg.wait_for_selector("#pick h2"); pg.wait_for_timeout(300)
    pg.screenshot(path=SHOTS + "/5-dark.png", full_page=True); ctx.close()
    b.close()

srv.shutdown()
print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
