# Kewing — Wingfoil Forecast

A personal, wingfoil-tuned weather forecast map. Web-based, mobile + desktop.

**Live**: https://quentincorreggi.github.io/Kewing/

## What it does (v1)

- Full-screen interactive map (Leaflet + OpenStreetMap tiles)
- **Geolocation**: centers on the user, with a "📍 Me" follow toggle
- **Layers** (top bar):
  - **Wind** — colored arrows on a regular grid; color = strength (kn), arrow points downwind
  - **Temperature** — colored 2 m air temperature dots
  - **Sun** — cloud-cover dots labeled with UV index
- **Spot markers** for ~45 well-known wingfoil / kitesurf spots worldwide
- **Timeline** under the map: scrub hour by hour, now → +7 days, with day ticks and Now / ±1h shortcuts
- **Detail panel**: click a spot or anywhere on the map to open an hourly table for the active layer (wind kn + gusts + direction, or °C + feels + rain, or cloud + UV + rain). Click any row to jump the timeline to that hour.

Forecasts are pulled live from [Open-Meteo](https://open-meteo.com/) (no API key, free for non-commercial use). Wind speeds in knots. Models: Open-Meteo's default best-available (~9–11 km).

## Run

```bash
npm install
npm run dev
```

Then open http://localhost:5173. On mobile, use the same URL on your LAN IP.

## Build

```bash
npm run build
npm run preview
```

## Layout

- `src/App.tsx` — top-level state & layout
- `src/components/MapView.tsx` — Leaflet map, viewport tracking, geo-follow
- `src/components/LayerOverlay.tsx` — renders wind arrows / temp dots / sun dots from grid forecasts
- `src/components/SpotMarkers.tsx` — clickable spot pins
- `src/components/Timeline.tsx` — hourly slider + day ticks
- `src/components/DetailPanel.tsx` — hourly table for the selected location
- `src/components/Legend.tsx` — color scale for the active layer
- `src/hooks/useGeolocation.ts` — watch position
- `src/hooks/useGridForecast.ts` — debounced multi-point forecast fetch tied to viewport bounds + zoom
- `src/api/openMeteo.ts` — Open-Meteo client (single + batched)
- `src/utils/wind.ts` — color scales (Beaufort-tuned for wingfoil) and helpers
- `src/utils/grid.ts` — viewport → grid points, zoom-aware step
- `src/data/spots.ts` — curated spot dataset

## Wind color scale

Tuned for wingfoil rideability, not pure Beaufort:

| kn       | Color      | Meaning              |
| -------- | ---------- | -------------------- |
| <8       | dark gray  | not rideable         |
| 8–12     | blue       | marginal / big wing  |
| 12–15    | teal       | entry-level          |
| 15–18    | green      | sweet spot           |
| 18–22    | lime       | sweet spot +         |
| 22–28    | orange     | strong               |
| 28–35    | red        | expert               |
| 35+      | purple     | extreme              |

## Roadmap (next iterations)

- Live wind stations (Windy, NOAA buoys, Météo-France) overlaid on spot markers
- Tide / swell layer for surf-foil days
- Spot-specific "go / no-go" badges using personal thresholds (min/max wind, direction window)
- Multi-model comparison (GFS vs ECMWF vs ICON)
- Saved favorites + push notifications when a spot is forecast in your window
- Offline cache (PWA)
- Wind streamlines / particle animation

## Notes

This is a personal project. No backend; forecasts are fetched directly from Open-Meteo by the browser.
