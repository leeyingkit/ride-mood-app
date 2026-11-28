# Ride Mood

Tell it how you feel, or tap through four quick choices, and it suggests a bike ride from where you are to a place
that suits the mood, with the route on a map, the distance, the riding time, and why it fits.

## Use it

On your phone: **https://leeyingkit.github.io/ride-mood-app/** (allow location when asked, or type a place).

To run it locally instead:

    python3 -m http.server 8090 --bind 127.0.0.1     # in this folder, then open http://127.0.0.1:8090

## How it works

- **Mood:** keyword rules in `core.js` (nine moods, seven themes, cues for time, effort and "there and back").
  You always see what it understood and can adjust the time and effort before searching.
- **Places:** Photon (komoot), 4 small lookups around you; if Photon fails or finds nothing, Overpass with mirrors
  (the first answer wins). Results are kept for 30 minutes.
- **Routes:** FOSSGIS OSRM bike routing, with BRouter as the fallback. Every candidate is routed before it is
  suggested, and a place that is near in a straight line but far by road (water, a border) is dropped.
- **Ranking:** mood fit 55%, closeness to the distance you asked for 37%, size of a park or lake 8%; the three picks
  are of different kinds where possible.
- **Appearance:** Automatic (follows your device), Light or Dark, remembered on this device.
- Nothing is stored on a server; your location goes only to the OpenStreetMap services above.

## Tests

    node --test core.test.js                         # 19 unit tests, offline
    python3 e2e_test.py --leaflet <leaflet-1.9.4>    # 36 browser checks on a phone viewport, every service stubbed
    node live_check.mjs                              # 5 real places in Singapore against the live services
