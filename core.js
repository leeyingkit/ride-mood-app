/* Ride Mood core: mood -> ride preferences -> ranked destinations. No DOM, no network: unit-tested in core.test.js. */
(function (root) {
  "use strict";
  const THEMES = ["water", "green", "views", "food", "city", "quiet", "culture"];
  const SPEED = { easy: 12, moderate: 16, hard: 21 };          // km/h on a city bike, including stops
  const DETOUR = 1.3;                                         // road distance / straight-line distance, typical in cities

  // Moods: words that signal them, and what a ride for that mood should feel like.
  const MOODS = {
    stressed:    { label: "stressed", words: ["stress", "anxious", "anxiety", "overwhelm", "tense", "burnt out", "burned out", "pressure", "worried", "frazzled"],
                   effort: "easy", minutes: 30, themes: { water: .9, green: .8, quiet: 1 } },
    tired:       { label: "tired", words: ["tired", "sleepy", "exhausted", "drained", "lazy", "low energy", "knackered"],
                   effort: "easy", minutes: 20, themes: { food: .7, green: .5, quiet: .6 } },
    sad:         { label: "a bit down", words: ["sad", "down", "lonely", "blue", "upset", "heartbroken", "gloomy", "miss "],
                   effort: "easy", minutes: 35, themes: { green: .8, water: .7, views: .6, food: .4 } },
    happy:       { label: "happy", words: ["happy", "great", "good mood", "excited", "celebrat", "joy", "awesome", "amazing"],
                   effort: "moderate", minutes: 40, themes: { views: .8, food: .7, city: .6, water: .5 } },
    restless:    { label: "restless", words: ["restless", "bored", "energ", "pumped", "fidget", "cooped"],
                   effort: "hard", minutes: 50, themes: { views: .8, green: .6, water: .5 } },
    adventurous: { label: "adventurous", words: ["adventur", "explore", "something new", "discover", "curious", "wander"],
                   effort: "moderate", minutes: 60, themes: { views: .9, green: .6, culture: .6, water: .5 } },
    romantic:    { label: "romantic", words: ["romantic", "date", "partner", "girlfriend", "boyfriend", "wife", "husband", "sunset"],
                   effort: "easy", minutes: 35, themes: { water: 1, views: .9, food: .5 } },
    hungry:      { label: "hungry", words: ["hungry", "starving", "craving", "snack", "peckish"],
                   effort: "easy", minutes: 25, themes: { food: 1, city: .4 } },
    angry:       { label: "frustrated", words: ["angry", "frustrat", "annoyed", "mad ", "pissed", "irritat", "furious"],
                   effort: "hard", minutes: 40, themes: { green: .7, views: .6, quiet: .5 } },
  };
  // Things the rider might want to see, and the words for them.
  const THEME_WORDS = {
    water: ["water", "sea", "beach", "river", "lake", "reservoir", "bay", "coast", "waterfront", "marina", "pier", "ocean", "seaside", "breeze"],
    green: ["park", "tree", "nature", "green", "forest", "garden", "grass", "leafy", "jungle", "woods", "birds"],
    views: ["view", "sunset", "sunrise", "hill", "lookout", "skyline", "scenic", "panorama", "vista", "photo"],
    food: ["coffee", "cafe", "café", "food", "eat", "brunch", "breakfast", "lunch", "dinner", "dessert", "ice cream", "hawker", "kopi", "bubble tea", "drink", "snack"],
    city: ["city", "lights", "buzz", "shops", "people", "lively", "downtown", "street", "urban"],
    quiet: ["quiet", "peace", "calm", "alone", "solitude", "serene", "relax", "unwind", "breathe", "chill", "slow down"],
    culture: ["museum", "history", "historic", "art", "temple", "heritage", "culture", "architecture", "gallery"],
  };
  const EASY = ["easy", "gentle", "chill", "slow", "relax", "leisure", "cruise", "flat", "not too far", "nearby", "close by", "short"];
  const HARD = ["workout", "sweat", "push", "hard", "fast", "train", "challenge", "intense", "long ride", "far", "hills", "climb"];

  // Destination categories found on OpenStreetMap, and which themes each one serves.
  const CATEGORIES = {
    park:      { label: "Park", q: ['nwr["leisure"="park"]["name"]'], ph: ["leisure:park"], themes: { green: .9, quiet: .6 }, area: true },
    nature:    { label: "Nature reserve", q: ['nwr["leisure"="nature_reserve"]["name"]'], ph: ["leisure:nature_reserve"], themes: { green: 1, quiet: .9, views: .4 }, area: true },
    garden:    { label: "Garden", q: ['nwr["leisure"="garden"]["name"]["access"!="private"]'], ph: ["leisure:garden"], themes: { green: .8, quiet: .7, culture: .3 }, area: true },
    beach:     { label: "Beach", q: ['nwr["natural"="beach"]["name"]'], ph: ["natural:beach"], themes: { water: 1, views: .6, quiet: .3 }, area: true },
    waterfront:{ label: "Waterfront", q: ['nwr["leisure"="marina"]["name"]', 'nwr["man_made"="pier"]["name"]'], ph: ["leisure:marina", "man_made:pier"], themes: { water: .9, views: .6, city: .3 } },
    reservoir: { label: "Reservoir or lake", q: ['nwr["natural"="water"]["water"~"^(reservoir|lake)$"]["name"]'], ph: ["natural:water"], themes: { water: .9, quiet: .7, green: .5 }, area: true },
    viewpoint: { label: "Viewpoint", q: ['nwr["tourism"="viewpoint"]'], ph: ["tourism:viewpoint"], themes: { views: 1, quiet: .3 } },
    cafe:      { label: "Café", q: ['nwr["amenity"="cafe"]["name"]', 'nwr["amenity"="ice_cream"]["name"]'], ph: ["amenity:cafe", "amenity:ice_cream"], themes: { food: .9, city: .4 }, need: "food" },
    foodcourt: { label: "Food centre", q: ['nwr["amenity"="food_court"]["name"]'], ph: ["amenity:food_court"], themes: { food: .9, city: .5 }, need: "food" },
    culture:   { label: "Museum or sight", q: ['nwr["tourism"~"^(museum|attraction|gallery)$"]["name"]'], ph: ["tourism:museum", "tourism:attraction", "tourism:gallery"], themes: { culture: .9, city: .5, views: .3 }, need: "culture" },
  };

  const has = (t, w) => t.includes(w);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function parseMinutes(t) {
    let m = t.match(/(\d+(?:\.\d+)?)\s*(?:-|to)?\s*(?:\d+\s*)?(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/);
    if (m) return Math.round(parseFloat(m[1]) * (m[2][0] === "h" ? 60 : 1));
    if (/half an? hour|half hour|30ish/.test(t)) return 30;
    if (/an hour|one hour|1 hour/.test(t)) return 60;
    if (/couple of hours|two hours|all afternoon|all morning/.test(t)) return 120;
    if (/quick|short|little|not much time/.test(t)) return 20;
    if (/long|whole day|ages/.test(t)) return 75;
    return null;
  }

  /** Free text -> { mood, effort, minutes, themes{...}, understood[] }. Unknown words fall back to a gentle, scenic ride. */
  function parseMood(text) {
    const t = " " + String(text || "").toLowerCase().replace(/[’']/g, "'") + " ";
    const themes = Object.fromEntries(THEMES.map(k => [k, 0]));
    let mood = null, best = 0;
    for (const [k, m] of Object.entries(MOODS)) {
      const hits = m.words.filter(w => has(t, w)).length;
      if (hits > best) { best = hits; mood = k; }
    }
    const base = mood ? MOODS[mood] : { effort: "easy", minutes: 30, themes: { green: .6, water: .6, views: .5 } };
    for (const [k, v] of Object.entries(base.themes)) themes[k] = v;
    const asked = [];
    for (const [k, ws] of Object.entries(THEME_WORDS)) if (ws.some(w => has(t, w))) { themes[k] = 1; asked.push(k); }
    let effort = base.effort;
    if (EASY.some(w => has(t, w))) effort = "easy";
    if (HARD.some(w => has(t, w))) effort = "hard";
    const minutes = clamp(parseMinutes(t) || base.minutes, 10, 180);
    return { mood, effort, minutes, themes, asked, roundTrip: /round ?trip|loop|back home|there and back/.test(t) };
  }

  /** Guided picks -> the same shape as parseMood. */
  function fromChoices(c) {
    const m = MOODS[c.mood] || null;
    const themes = Object.fromEntries(THEMES.map(k => [k, 0]));
    if (m) for (const [k, v] of Object.entries(m.themes)) themes[k] = v;
    for (const k of c.see || []) if (k in themes) themes[k] = 1;
    return { mood: m ? c.mood : null, effort: c.effort || (m ? m.effort : "easy"), minutes: c.minutes || (m ? m.minutes : 30),
             themes, asked: (c.see || []).slice(), roundTrip: !!c.roundTrip };
  }

  /** How far to ride one way, in km, and the acceptable window. */
  function target(p) {
    const ride = p.roundTrip ? p.minutes / 2 : p.minutes;
    const km = SPEED[p.effort] * ride / 60;
    return { km: +km.toFixed(2), min: Math.max(0.6, km * 0.45), max: km * 1.5 };
  }

  function haversine(a, b) {
    const R = 6371, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /** One Overpass query for the categories this ride needs, around the rider. */
  function overpassQuery(p, at, t) {
    // One query covers the widened window too. A bounding box is far cheaper for Overpass than (around:) on large
    // areas such as parks; distance is checked afterwards anyway (rank).
    const R = Math.min(Math.max(t.km * 2, 1.5) / DETOUR, 25);
    const dLat = R / 111.32, dLon = R / (111.32 * Math.max(0.2, Math.cos(at.lat * Math.PI / 180)));
    const bb = [at.lat - dLat, at.lon - dLon, at.lat + dLat, at.lon + dLon].map(x => x.toFixed(4)).join(",");
    const cats = Object.entries(CATEGORIES).filter(([, c]) => !c.need || p.themes[c.need] >= .3);
    const parts = cats.map(([k, c]) => "(" + c.q.map(s => s + ";").join("") + ")->." + k + ";." + k + " out center tags" + (c.need ? " 300" : "") + ";");   // cafes and sights can number thousands
    return "[out:json][timeout:25][bbox:" + bb + "];" + parts.join("");
  }

  /** Things tagged like a destination that are not one: condo pools and fountains tagged as water, tiny ponds. */
  function notADestination(pl) {
    if (pl.cat === "reservoir" && /pool|swimming|fountain|drain|tank|jacuzzi|aquarium|basin|canal|koi|pong\b/i.test(pl.name)) return true;
    if (pl.cat === "reservoir" && pl.areaKm2 != null && pl.areaKm2 < 0.01) return true;
    if (/dog run|playground|fitness corner|carpark|car park/i.test(pl.name)) return true;
    return false;
  }

  /** Overpass elements -> places [{id,name,cat,lat,lon}], deduplicated by name and proximity. */
  function placesFrom(json) {
    const out = [], seen = new Map();
    let cat = null;
    for (const e of (json && json.elements) || []) {
      const tags = e.tags || {};
      const c = Object.entries(CATEGORIES).find(([, v]) => v.q.some(q => matches(q, tags)));
      if (!c) continue;
      cat = c[0];
      const lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
      if (lat == null || lon == null) continue;
      const name = tags.name || (cat === "viewpoint" ? "Viewpoint" : null);
      if (!name) continue;
      const key = name.toLowerCase();
      const prev = seen.get(key);
      if (prev && haversine(prev, { lat, lon }) < 1.5) continue;
      const p = { id: e.type + "/" + e.id, name, cat, lat, lon };
      if (notADestination(p)) continue;
      seen.set(key, p); out.push(p);
    }
    return out;
  }

  /** Photon (komoot) reverse search: fast, but it returns the nearest 50 matches only, so ask from the start and from
      three points on a ring at the target distance (4 small lookups: light on a free public service). -> [url] */
  function photonUrls(p, at, t, base) {
    base = base || "https://photon.komoot.io/reverse";
    const cats = Object.values(CATEGORIES).filter(c => !c.need || p.themes[c.need] >= .3);
    const tags = cats.flatMap(c => c.ph).map(x => "&osm_tag=" + encodeURIComponent(x)).join("");
    const ring = Math.max(0.8, t.km / DETOUR), rad = Math.max(1.5, Math.min(14, ring * 0.9));
    const pts = [at];
    for (let i = 0; i < 3; i++) {
      const a = i * 2 * Math.PI / 3 + Math.PI / 6, dLat = ring * Math.cos(a) / 111.32, dLon = ring * Math.sin(a) / (111.32 * Math.max(0.2, Math.cos(at.lat * Math.PI / 180)));
      pts.push({ lat: at.lat + dLat, lon: at.lon + dLon });
    }
    return pts.map(q => base + "?lat=" + q.lat.toFixed(5) + "&lon=" + q.lon.toFixed(5) + "&radius=" + rad.toFixed(1) + "&limit=50&lang=en" + tags);
  }

  /** Photon GeoJSON responses -> places, same shape as placesFrom, with areaKm2 where Photon gives an extent. */
  function placesFromPhoton(responses) {
    const byTag = {};
    for (const [k, c] of Object.entries(CATEGORIES)) for (const t of c.ph) byTag[t] = k;
    const out = [], seen = new Map();
    for (const r of responses || []) for (const f of (r && r.features) || []) {
      const pr = f.properties || {}, cat = byTag[pr.osm_key + ":" + pr.osm_value];
      const c = f.geometry && f.geometry.coordinates;
      if (!cat || !c) continue;
      let name = pr.name;
      if (!name || name.toLowerCase() === String(pr.osm_value).replace(/_/g, " ")) name = cat === "viewpoint" ? "Viewpoint" : null;
      if (!name) continue;
      const pl = { id: (pr.osm_type || "?") + "/" + pr.osm_id, name, cat, lat: c[1], lon: c[0] };
      if (Array.isArray(pr.extent) && pr.extent.length === 4) {
        const [w, n, e, s] = pr.extent;
        pl.areaKm2 = +(Math.abs(e - w) * 111.32 * Math.cos(c[1] * Math.PI / 180) * Math.abs(n - s) * 111.32).toFixed(3);
      }
      if (notADestination(pl)) continue;
      const key = name.toLowerCase(), prev = seen.get(key);
      if (prev && haversine(prev, pl) < 1.5) continue;
      seen.set(key, pl); out.push(pl);
    }
    return out;
  }

  /** After routing: is this a sensible ride? Rejects places that look near but are far by road (across water,
      behind a border crossing) or are way beyond what the rider asked for. */
  function routeOk(pl, routeKm, p, wide) {
    const t = target(p);
    return routeKm <= Math.max(pl.estKm * 2.2, 1.5) && routeKm <= (wide ? t.km * 2.5 : t.max * 1.3);
  }

  // Minimal matcher for the tag filters used in CATEGORIES.
  function matches(q, tags) {
    const re = /\["([^"]+)"(?:(=|!=|~)"([^"]*)")?\]/g; let m;
    while ((m = re.exec(q))) {
      const v = tags[m[1]];
      if (!m[2]) { if (v == null) return false; }
      else if (m[2] === "=") { if (v !== m[3]) return false; }
      else if (m[2] === "!=") { if (v === m[3]) return false; }
      else if (!(v != null && new RegExp(m[3]).test(v))) return false;
    }
    return true;
  }

  function themeFit(p, cat) {
    let num = 0, den = 0;
    for (const k of THEMES) { num += (p.themes[k] || 0) * (cat.themes[k] || 0); den += p.themes[k] || 0; }
    const base = den ? num / den : .5;
    // Themes the rider named outright count most: a place that serves none of them is marked down.
    const asked = p.asked || [];
    if (!asked.length) return base;
    const served = asked.filter(k => (cat.themes[k] || 0) >= .5).length / asked.length;
    return base * (0.5 + 0.5 * served);
  }

  /** Score and rank: theme fit and distance fit, then pick a varied top list. */
  function rank(places, p, at, n, wide) {
    const t0 = target(p);
    const t = wide ? { km: t0.km, min: t0.km * 0.25, max: t0.km * 2 } : t0;
    const scored = places.map(pl => {
      const km = haversine(at, pl) * DETOUR;
      const fit = themeFit(p, CATEGORIES[pl.cat]);
      const dist = km < t.min * 0.5 ? 0 : Math.exp(-(((km - t.km) / (0.5 * t.km)) ** 2));
      // A real park beats a dog run: a small bonus for size, where the size is known (0.3 when it isn't).
      const size = !CATEGORIES[pl.cat].area ? 0.3 : pl.areaKm2 == null ? 0.3 : clamp(Math.log10(pl.areaKm2 * 1000 + 1) / 3.5, 0, 1);
      return Object.assign({}, pl, { estKm: +km.toFixed(2), fit: +fit.toFixed(3), score: +(0.55 * fit + 0.37 * dist + 0.08 * size).toFixed(4) });
    }).filter(x => x.estKm >= Math.max(0.4, t.min) && x.estKm <= t.max && x.fit > 0.05)
      .sort((a, b) => b.score - a.score);
    const pick = [], cats = new Set();
    for (const x of scored) { if (pick.length >= n) break; if (!cats.has(x.cat)) { pick.push(x); cats.add(x.cat); } }
    for (const x of scored) { if (pick.length >= n) break; if (!pick.includes(x) && pick.every(y => haversine(x, y) > 0.8)) pick.push(x); }
    return pick.sort((a, b) => b.score - a.score);
  }

  /** Normal window first; if nothing fits, widen once (0.25x-2x). -> { picks, wide } */
  function suggest(places, p, at, n) {
    let picks = rank(places, p, at, n || 3, false);
    if (picks.length) return { picks, wide: false };
    picks = rank(places, p, at, n || 3, true);
    return { picks, wide: picks.length > 0 };
  }

  function minutesFor(km, effort) { return Math.max(1, Math.round(km / SPEED[effort] * 60)); }

  /** Plain-language reasons this place suits this rider. */
  function reasons(pl, p, km, hour) {
    const c = CATEGORIES[pl.cat], out = [];
    const mins = minutesFor(km, p.effort);
    const moodLine = {
      stressed: "Water, greenery and a slow pace are the classic way to let stress drain off.",
      tired: "Short and flat, with a reason to stop when you get there.",
      sad: "Fresh air, open space and gentle movement are reliably good for a low mood.",
      happy: "A lively spot to match your mood.",
      restless: "Long enough to burn off that energy properly.",
      adventurous: "Somewhere with something to discover at the end.",
      romantic: "A scenic spot that's lovely to share.",
      hungry: "Food at the finish line.",
      angry: "A ride you can push hard on, ending somewhere that settles you down.",
    }[p.mood];
    if (moodLine) out.push(moodLine);
    const liked = Object.keys(c.themes).filter(k => (p.asked || []).includes(k));
    const words = { water: "water", green: "greenery", views: "a view", food: "food", city: "some buzz", quiet: "quiet", culture: "culture" };
    if (liked.length) out.push("You wanted " + liked.map(k => words[k]).join(" and ") + ", and a " + c.label.toLowerCase() + " gives you " + (liked.length > 1 ? "both" : "that") + ".");
    out.push("About " + mins + " min at " + ({ easy: "an easy", moderate: "a moderate", hard: "a workout" })[p.effort] + " pace (" + km.toFixed(1) + " km)" + (p.roundTrip ? " each way." : "."));
    if (hour != null && (hour >= 19 || hour < 6)) out.push("It's dark out: use lights and stick to lit park connectors.");
    return out;
  }

  const api = { THEMES, SPEED, MOODS, CATEGORIES, parseMood, fromChoices, target, haversine, overpassQuery, placesFrom, photonUrls, placesFromPhoton, routeOk, rank, suggest, minutesFor, reasons, themeFit };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.RideCore = api;
})(this);
