# Paddle Tide & Current Planner

Pick a launch time so your paddle rides the tail of one current out and the start of the next one back, with the turnaround at slack water.

**Live site: https://chrislanejones.github.io/paddle-planner/**

![The planner on the NOAA chart: a route near St. Augustine Inlet with launch, turn and return times, and the day's launch windows in the side panel](docs/paddle-planner.webp)

It's built for kayakers and stand-up paddleboarders on the First Coast: Baker, Clay, Duval, Flagler, Nassau, Putnam and St. Johns counties in Northeast Florida, and Camden County, Georgia. A tide table gives you times. This gives you the whole out-and-back trip and where it sits in the day: when to launch, when to turn, when to be back, whether it's daylight, and how hard the wind is blowing.

Mirrors: [GitHub](https://github.com/chrislanejones/paddle-planner) and [Codeberg](https://codeberg.org/chrislanejones/paddle-planner).

## What you get

- **Launch windows.** Pick a day and a round-trip length (1.5 to 5 hours). Each window shows launch, turn and return, with the turn centered on slack water.
- **The slack band.** Every window is drawn on a 24-hour strip: green for the way out, blue for the way back, amber at the turn, with daylight behind it. The same colors show up on the chart and the map.
- **The tide and current chart.** Drag across it to scrub through the day. The readout under it tells you the current, the tide height and the wind at that minute, and which leg the current is helping.
- **The map.** NOAA's nautical chart by default, with your route drawn on top and the inlet hazard marked where it is. Switch to OpenStreetMap or ArcGIS if you want.
- **Forty-two preset routes and one of your own.** Start at the county map. Click a county, or its name in the list, and the map zooms in and splits it into sections, each with a numbered dot. Click a section and the route list and the chart map narrow to it. A section with nothing in it is grayed out. The list opens on Top Rated Areas, then follows whatever you pick. Salt creeks, tidal rivers and the Intracoastal are in Camden, Duval, Nassau, St. Johns and Flagler. Blackwater creeks and the St. Johns River are in Baker, Clay and Putnam, and a lot of those are a drive and a carry from the nearest ramp. Draw a route on the map and it's saved in your browser. Tap each bend, or turn on Freehand and trace the creek with a finger.
- **Rivers that ignore the tide.** Blackwater creeks, the Ocklawaha side of the St. Johns and the upper river don't follow the tide, so there's no slack water to plan around. Those routes show daylight trips with the wind for each one, skip the tide chart, and say which way the out leg runs against the river's flow. They don't know how much water is in the creek. Check that before you go.
- **The last hour, measured.** A live NOAA gauge reading: the water level, whether it's rising or falling and by how much over the last hour, and how it compares with the prediction. It uses the nearest gauge that's close enough to mean something, and says how far away it is. There's no live gauge near St. Augustine or Palm Coast, so those routes borrow Mayport or show nothing.
- **Daylight and wind per window.** Windows that start or end in the dark say so.
- **A phone app at the ramp (v0.2.0, Mobile Field Edition).** On a phone the planner splits into four tabs: Plan, Map, Tides and More. Switching tabs keeps your route, day and trip. Plan shows the selected window big enough to read in glare. Change route opens a full-screen picker with search across all 42 routes, tidal or freshwater and county filters, favorites (the star), recently viewed routes and the county map if you want it. The Map tab gives the chart the whole screen, with Fit route, My location (with an accuracy ring, a reference, not navigation), Follow, Stop and a bigger layer switcher.
- **On the Water.** Start trip opens a dashboard with a live countdown to the turn and to the planned return, the predicted current, the forecast wind, sunset and daylight left, and the nearest gauge's measured level, labeled apart from the predictions. It can keep the screen on (your choice). It survives a refresh or a closed tab and keeps working without signal, because the predictions it needs are saved when you start.
- **Weak signal.** After one visit the app itself is saved on the phone and opens with no reception. The last NOAA predictions and NWS wind forecast are kept in your browser with the time they were retrieved and their station ids. Without a connection the planner uses them and says how old they are. It never makes up a forecast. Map tiles are not saved, so the chart can go blank offline; the route and your position still draw. Save trip summary shares, copies or downloads a plain-text plan for a float plan.
- **Light and dark themes.** It follows your system, or you can pick one. Contrast is checked by a test, because glare at a boat ramp is real.

## Run it

You need Node 22.12 or newer and pnpm.

```sh
pnpm install
pnpm dev
```

Then open the address Vite prints. Other scripts:

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server on all interfaces, so you can test on your phone |
| `pnpm build` | Production build into `dist/` |
| `pnpm preview` | Serve the production build |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit tests (`node --test`) |

The service worker (`public/sw.js`) only runs in a production build (`pnpm build` then `pnpm preview`). The build writes its file list into `dist/sw.js` (see `vite.config.js`).

## Where the data comes from

| Data | Source |
|---|---|
| Tide heights and times | NOAA CO-OPS predictions |
| Currents and slack water | NOAA CO-OPS current predictions, nearest station to the route |
| Live water level | NOAA CO-OPS gauges at Mayport, Fernandina, Dames Point, Jacksonville and Buckman Bridge |
| Hourly wind | National Weather Service forecast |
| Chart tiles | NOAA Office of Coast Survey nautical chart |
| Inland river lines | USGS National Hydrography Dataset, the creek's own centerline |
| County map | Florida county outlines from Wikimedia Commons, see credits |

There's no backend and no accounts. The browser talks straight to those services. If no current station is close enough, the app falls back to estimating slack from tide turns and says so on the page, because those estimates can run 30 to 90 minutes off in the rivers.

## How far ahead can you trust it

- **Tides and currents:** predictions come from harmonic math, so they hold up the full week. Wind, river runoff and storm surge can still move them.
- **Wind:** the NWS hourly forecast is solid for two or three days and gets softer after that. Treat day six wind as a hint.

## Good to know

- All times are Eastern.
- The NOAA chart service sometimes answers with an error page instead of a tile. The map retries failed tiles with a short backoff, so a blank square should fill in on its own.
- The optional ArcGIS key is stored in your browser only. The only place it's sent is ArcGIS, to load its map tiles.
- **Camden County, Georgia.** Launch points are on the water beside the named ramp, not surveyed ramp coordinates. I traced two more routes and dropped them: the upper North River and the Satilla at Burnt Fort. Neither is on the NOAA chart, so I couldn't confirm they stay on the water. There's no Cumberland Island route either. Getting there means an open crossing past the Kings Bay submarine channel.
- **Not for navigation.** Check the marine forecast, wear a PFD, and tell someone your float plan.

## Under the hood

React 19, Vite, Leaflet, plain CSS with design tokens, Phosphor icons, and self-hosted Archivo. The code is split like this:

- `src/lib/planner.js` has the window math: finding slack turns, scoring daylight and wind, Eastern-time handling that survives DST.
- `src/lib/api.js` fetches and caches the NOAA and NWS data.
- `src/lib/routes.js` holds the tidal preset routes, tide stations and inlet positions. `routesMore.js` has the river routes.
- `src/lib/counties.js` has the county sections and the dots that divide each county. `countySvg.js` and `countyShapes.js` are the outlines.
- `src/lib/tripState.js` decides what a saved plan or running trip means after a reload, and does the countdown, daylight and summary math. `routeSearch.js` is the route picker's search and filters.
- `src/components/` has the map, chart, windows list and readout, and the phone pieces: `MobileNav`, `MobileRoutePicker`, `TripSummary`, `ActiveTrip` and `OfflineStatus`.
- `src/hooks/` has the ticking clock, geolocation, the screen wake lock, online status and the forecast loaders.
- `src/mobile.css` is the phone layout. `public/sw.js` caches the app shell.
- `src/tokens.css` is the design system. `DESIGN.md` explains it and `PRODUCT.md` says who it's for.
- `paddle-planner.html` is the original single-file version, kept as a reference.

## Credits

The county map is built from [Florida Counties with Names.svg](https://commons.wikimedia.org/wiki/File:Florida_Counties_with_Names.svg) on Wikimedia Commons, by Beau Moore on a map by Cary Bass, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). I pulled the county paths out, simplified them and added section shapes. That data (`src/lib/countySvg.js`) stays under the same license. County outlines used for point checks are from the US Census Bureau. River lines come from the USGS National Hydrography Dataset.

## Deploys

Every push to `main` runs lint, tests and a build in GitHub Actions, then publishes to GitHub Pages. The workflow is in `.github/workflows/pages.yml`.
