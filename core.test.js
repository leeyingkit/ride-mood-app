// Offline unit tests for core.js:  node --test
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("./core.js");
const TB = { lat: 1.2847, lon: 103.8270 };                  // Tiong Bahru

test("stressed + water + half an hour -> easy, 30 min, water and quiet weighted", () => {
  const p = C.parseMood("Stressed after work, want something calm by the water, about half an hour");
  assert.equal(p.mood, "stressed"); assert.equal(p.effort, "easy"); assert.equal(p.minutes, 30);
  assert.equal(p.themes.water, 1); assert.equal(p.themes.quiet, 1); assert.ok(p.asked.includes("water"));
});
test("times in text: minutes, hours, words", () => {
  assert.equal(C.parseMood("45 min ride").minutes, 45);
  assert.equal(C.parseMood("I have 1.5 hours").minutes, 90);
  assert.equal(C.parseMood("an hour or so").minutes, 60);
  assert.equal(C.parseMood("just a quick one").minutes, 20);
  assert.equal(C.parseMood("ride for 900 minutes").minutes, 180);       // clamped
  assert.equal(C.parseMood("5 min").minutes, 10);                       // clamped
});
test("effort cues override mood defaults", () => {
  assert.equal(C.parseMood("restless").effort, "hard");
  assert.equal(C.parseMood("restless but keep it easy").effort, "easy");
  assert.equal(C.parseMood("tired, but I want a workout").effort, "hard");
});
test("unknown words fall back to a gentle scenic ride", () => {
  const p = C.parseMood("blah");
  assert.equal(p.mood, null); assert.equal(p.effort, "easy"); assert.equal(p.minutes, 30); assert.ok(p.themes.green > 0 && p.themes.water > 0);
  assert.equal(C.parseMood("").minutes, 30);
});
test("round trip halves the one-way distance", () => {
  const one = C.target({ effort: "moderate", minutes: 60, roundTrip: false });
  const both = C.target({ effort: "moderate", minutes: 60, roundTrip: true });
  assert.equal(one.km, 16); assert.equal(both.km, 8);
  assert.ok(one.min < one.km && one.max > one.km);
});
test("guided choices give the same shape", () => {
  const p = C.fromChoices({ mood: "hungry", minutes: 20, see: ["food", "quiet"] });
  assert.equal(p.mood, "hungry"); assert.equal(p.minutes, 20); assert.equal(p.effort, "easy");
  assert.equal(p.themes.food, 1); assert.equal(p.themes.quiet, 1);
  const q = C.fromChoices({});
  assert.equal(q.mood, null); assert.equal(q.effort, "easy"); assert.equal(q.minutes, 30);
});
test("haversine and minutes", () => {
  assert.ok(Math.abs(C.haversine({ lat: 1.3, lon: 103.8 }, { lat: 1.3, lon: 103.9 }) - 11.12) < 0.05);
  assert.equal(C.minutesFor(6, "easy"), 30); assert.equal(C.minutesFor(16, "moderate"), 60); assert.equal(C.minutesFor(0, "easy"), 1);
});
test("overpass query: food and culture only when wanted, radius capped at 25 km", () => {
  const calm = C.parseMood("stressed");
  const q1 = C.overpassQuery(calm, TB, C.target(calm));
  assert.ok(q1.includes('"leisure"="park"') && !q1.includes('"amenity"="cafe"') && !q1.includes("museum"));
  const hungry = C.parseMood("hungry for coffee and a museum");
  const q2 = C.overpassQuery(hungry, TB, C.target(hungry));
  assert.ok(q2.includes('"amenity"="cafe"') && q2.includes("museum"));
  const far = { mood: null, effort: "hard", minutes: 180, themes: { green: 1 }, roundTrip: false };
  const qf = C.overpassQuery(far, TB, C.target(far)), bb = qf.match(/\[bbox:([^\]]+)\]/)[1].split(",").map(Number);
  assert.ok(Math.abs((bb[2] - bb[0]) / 2 * 111.32 - 25) < 0.5, "radius capped at 25 km");     // half-height of the box
  assert.ok(!qf.includes("around:"));
});

const el = (id, tags, lat, lon, type) => ({ type: type || "node", id, tags, lat, lon });
const way = (id, tags, lat, lon) => ({ type: "way", id, tags, center: { lat, lon } });
const SAMPLE = { elements: [
  way(1, { leisure: "park", name: "Kallang Riverside Park" }, 1.3010, 103.8690),     // ~5.4 km
  way(2, { natural: "water", water: "reservoir", name: "MacRitchie Reservoir" }, 1.3420, 103.8330), // ~6.4 km
  el(3, { amenity: "cafe", name: "Tiong Bahru Bakery" }, 1.2850, 103.8320),           // ~0.55 km
  el(4, { tourism: "viewpoint" }, 1.2780, 103.8180),                                   // unnamed viewpoint ~1.2 km
  way(5, { leisure: "park", name: "Kallang Riverside Park" }, 1.3015, 103.8695),     // duplicate, dropped
  el(6, { leisure: "garden", name: "Private Garden", access: "private" }, 1.29, 103.83), // private garden excluded
  el(7, { shop: "bakery", name: "Not a destination" }, 1.29, 103.83),
  way(8, { leisure: "park", name: "No centre" }),
  way(9, { natural: "beach", name: "Far Beach" }, 1.30, 104.30),                       // ~52 km
] };
test("placesFrom: categories, names, centres, duplicates, private", () => {
  const ps = C.placesFrom(SAMPLE);
  const names = ps.map(p => p.name);
  assert.deepEqual(names.sort(), ["Far Beach", "Kallang Riverside Park", "MacRitchie Reservoir", "Tiong Bahru Bakery", "Viewpoint"].sort());
  assert.equal(ps.find(p => p.name === "MacRitchie Reservoir").cat, "reservoir");
  assert.equal(C.placesFrom({}).length, 0); assert.equal(C.placesFrom(null).length, 0);
});
test("rank: stressed by the water prefers water at the right distance, varied categories", () => {
  const p = C.parseMood("stressed, calm by the water, 30 minutes");   // easy 12 km/h -> 6 km
  const r = C.rank(C.placesFrom(SAMPLE), p, TB, 3);
  assert.equal(r[0].name, "MacRitchie Reservoir");
  assert.ok(!r.some(x => x.name === "Far Beach"));                      // out of range
  assert.ok(new Set(r.map(x => x.cat)).size === r.length);
  assert.ok(r.every((x, i) => i === 0 || r[i - 1].score >= x.score));
});
test("rank: hungry and quick picks the cafe", () => {
  const p = C.parseMood("hungry, quick ride to coffee");               // easy 20 min -> 4 km window from ~1.8 km
  const s = C.suggest(C.placesFrom(SAMPLE), C.parseMood("hungry, 10 minutes"), TB, 3);   // 2 km target; cafe at ~0.7 km
  assert.equal(s.picks[0].cat, "cafe"); assert.equal(s.wide, true); assert.ok(p.themes.food === 1);
  const t = C.suggest(C.placesFrom(SAMPLE), C.parseMood("hungry"), TB, 3);                // 5 km target
  assert.equal(t.wide, false);
});
test("rank: widened search finds what the normal window misses", () => {
  const p = { mood: null, effort: "hard", minutes: 120, themes: { water: 1 }, asked: ["water"], roundTrip: false };   // 42 km target
  const ps = C.placesFrom(SAMPLE);
  assert.equal(C.rank(ps, p, TB, 3).length, 0);
  const wide = C.rank(ps, p, TB, 3, true);
  assert.ok(wide.length >= 1 && wide.some(x => x.name === "Far Beach"));
});
test("a theme asked for by name outranks a general mood match", () => {
  const p = C.parseMood("by the water");
  assert.ok(C.themeFit(p, C.CATEGORIES.reservoir) > C.themeFit(p, C.CATEGORIES.park) * 1.5);
  const q = C.parseMood("stressed");                                     // nothing named: plain weighted fit
  assert.equal(C.themeFit(q, C.CATEGORIES.park), (0.8 * 0.9 + 1 * 0.6) / (0.9 + 0.8 + 1));
});
test("suggest returns nothing, not an error, for an empty area", () => {
  assert.deepEqual(C.suggest([], C.parseMood("happy"), TB, 3), { picks: [], wide: false });
});
test("reasons mention mood, what was asked, time, and dark hours", () => {
  const p = C.parseMood("stressed, by the water");
  const r = C.reasons({ cat: "reservoir" }, p, 6, 21);
  assert.ok(r[0].includes("stress")); assert.ok(r.some(x => x.includes("You wanted water")));
  assert.ok(r.some(x => x.includes("30 min"))); assert.ok(r.some(x => x.includes("dark")));
  assert.ok(!C.reasons({ cat: "park" }, p, 6, 12).some(x => x.includes("dark")));
});

test("photon: four points (centre + ring at target), tags per need, places parsed with size", () => {
  const p = C.parseMood("stressed by the water, 30 minutes");                     // 6 km target
  const us = C.photonUrls(p, TB, C.target(p));
  assert.equal(us.length, 4);
  assert.ok(us.every(u => u.includes("osm_tag=leisure%3Apark") && !u.includes("amenity%3Acafe")));
  const ring = us.slice(1).map(u => ({ lat: +u.match(/lat=([\d.-]+)/)[1], lon: +u.match(/lon=([\d.-]+)/)[1] }));
  assert.ok(ring.every(q => Math.abs(C.haversine(TB, q) - 6 / 1.3) < 0.1));
  assert.ok(C.photonUrls(C.parseMood("hungry"), TB, C.target(C.parseMood("hungry")))[0].includes("amenity%3Acafe"));
  const f = (name, k, v, lon, lat, extent) => ({ geometry: { coordinates: [lon, lat] }, properties: { name, osm_key: k, osm_value: v, osm_type: "W", osm_id: 1, extent } });
  const ps = C.placesFromPhoton([{ features: [f("Bishan Park", "leisure", "park", 103.84, 1.36, [103.83, 1.365, 103.85, 1.355]),
    f("garden", "leisure", "garden", 103.8, 1.3), f(undefined, "tourism", "viewpoint", 103.81, 1.29), f("Shop", "shop", "bakery", 103.8, 1.3)] },
    { features: [f("Bishan Park", "leisure", "park", 103.8401, 1.3601)] }, null]);
  assert.deepEqual(ps.map(x => x.name), ["Bishan Park", "Viewpoint"]);
  assert.ok(ps[0].areaKm2 > 2 && ps[0].areaKm2 < 3);
});
test("size breaks a tie: a big park beats a dog run at the same distance", () => {
  const p = C.parseMood("stressed");
  const at = TB, mk = (name, areaKm2) => ({ id: name, name, cat: "park", lat: 1.3200, lon: 103.8270, areaKm2 });
  const r = C.rank([mk("Dog run", 0.001), mk("Big Park", 1.5)], p, at, 2);
  assert.equal(r[0].name, "Big Park");
});

test("pools are not lakes; tiny water bodies dropped", () => {
  const f = (name, extent) => ({ geometry: { coordinates: [103.8, 1.3] }, properties: { name, osm_key: "natural", osm_value: "water", osm_id: name, extent } });
  const ps = C.placesFromPhoton([{ features: [f("Cityscape swimming pool"), f("Tiny Pond", [103.8, 1.3001, 103.8002, 1.3]), f("Bedok Reservoir", [103.92, 1.345, 103.94, 1.335])] }]);
  assert.deepEqual(ps.map(x => x.name), ["Bedok Reservoir"]);
});
test("routeOk rejects a place that is near in a straight line but far by road", () => {
  const p = C.parseMood("restless, workout for an hour");                         // 21 km target
  assert.equal(C.routeOk({ estKm: 19.5 }, 168, p), false);                        // across the strait
  assert.equal(C.routeOk({ estKm: 19.5 }, 23, p), true);
  assert.equal(C.routeOk({ estKm: 5 }, 14, p), false);                            // 2.8x the estimate
  assert.equal(C.routeOk({ estKm: 0.5 }, 1.2, C.parseMood("hungry")), true);      // short hops get slack
});

test("the Overpass path drops pools and dog runs too", () => {
  const ps = C.placesFrom({ elements: [
    { type: "way", id: 1, tags: { natural: "water", water: "pond", name: "Cityscape swimming pool" }, center: { lat: 1.3, lon: 103.8 } },
    { type: "way", id: 2, tags: { leisure: "park", name: "Sit Wah Road dog run" }, center: { lat: 1.3, lon: 103.8 } },
    { type: "way", id: 3, tags: { natural: "water", water: "reservoir", name: "Lower Peirce Reservoir" }, center: { lat: 1.37, lon: 103.82 } }] });
  assert.deepEqual(ps.map(x => x.name), ["Lower Peirce Reservoir"]);
});
