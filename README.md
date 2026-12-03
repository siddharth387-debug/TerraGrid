# TerraGrid AI — Geospatial Renewable Energy & Grid Intelligence

TerraGrid AI is a pre-feasibility geospatial screening and grid-infrastructure intelligence platform built with **React 19**, **MapLibre GL**, **Express**, and **Gemini function calling** (`@google/genai`).

> **Pre-Feasibility Screening Disclaimer:** Resource yield, capacity factor, and LCOE outputs are preliminary screening estimates derived from public APIs and analytical models. They do not replace statutory Detailed Project Reports (DPRs), CEA/CTUIL/STU interconnection studies, or bankable on-site measurements.

---

## Core Capabilities

- **Interactive Map Console (`MapLibreVectorMap`):** Vector map with a 120 km assessment radius overlay, capacity-scaled & fuel-coded power plant markers, transmission/step-up substations, interconnect lines to the 3 nearest substations, and an offline GeoJSON graticule fallback.
- **Auditable AI Orchestrator (`POST /api/chat`):** Server-side Gemini function calling across 5 structured spatial tools (`geocode_location`, `fetch_nasa_power_solar_wind`, `fetch_nrel_resource_assessment`, `search_gem_power_plants`, `query_grid_substations`) with expandable tool-execution traces (source, cache status, latency).
- **Multi-Source Data Connectors (`server/connectors.ts`):**
  - **NASA POWER API:** Live CERES/MERRA-2 solar GHI, clear-sky GHI, 50m/10m wind speed, and ambient temperature (with explicit `LIVE` / `MODELED` provenance badges when falling back to analytical climatology).
  - **NREL Resource Model:** Live NREL Solar Resource v1 (NSRDB Americas) when available, paired with PVWatts-style temperature-derated PV capacity factor, 80m hub-height wind extrapolation (`alpha = 0.14`), optimal tilt, and LCOE estimates.
  - **Power Plants & Grid Substations:** Curated global/India energy corridor catalogs merged with live OpenStreetMap Overpass queries (`power=plant`, `power=substation`). Unrated OSM assets are reported honestly as `Unrated` rather than defaulted.
- **Resource Report & Export (`ResourceDataView`):** Dual-axis monthly climatology SVG chart, fuel/voltage filters, and CSV export.
- **Spatial Cache & Live Architecture Tester (`SpatialCacheView`, `ArchitectureView`):** Grid-cell TTL cache inspector (30 min TTL, max 250 entries) and per-connector diagnostic runner.

---

## Run Locally

**Prerequisites:** Node.js `>=22.14.0`

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env` (see [.env.example](.env.example)):
   ```bash
   GEMINI_API_KEY="your-gemini-api-key"
   ```
   Optional variables: `NREL_API_KEY`, `ADMIN_API_KEY` (protects `DELETE /api/cache`), `CHAT_RATE_LIMIT_PER_MIN` (default `20`).
3. Start development server:
   ```bash
   npm run dev
   ```
4. Verify types, tests, and production build:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## API Gateway Endpoints

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/health` | `GET` | Service status & key configuration flags |
| `/api/hubs` | `GET` | Curated renewable energy hub coordinates |
| `/api/geocode?q=...` | `GET` | Forward geocoding (Nominatim + coordinate parsing + hub fallback) |
| `/api/reverse-geocode?lat=&lon=` | `GET` | Reverse geocoding for pinned coordinates |
| `/api/spatial-intel?lat=&lon=&radiusKm=` | `GET` | Aggregated site climatology, NREL metrics, plants, and substations |
| `/api/chat` | `POST` | Rate-limited Gemini orchestrator with tool traces |
| `/api/cache` | `GET` / `DELETE` | Inspect or clear the spatial cache (rate-limited; optional `ADMIN_API_KEY`) |
| `/api/connectors/test` | `POST` | Run live diagnostics on a single connector |
