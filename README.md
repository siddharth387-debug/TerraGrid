# TerraGrid AI — Geospatial Renewable Energy & Grid Intelligence

TerraGrid AI is a full-stack renewable energy siting, resource assessment, and electric-grid interconnection platform built with **React 19**, **MapLibre GL**, **Express**, **TypeScript**, and **Gemini function calling** (`@google/genai`).

It pairs an interactive geospatial workspace with an auditable AI orchestrator that switches seamlessly between **Beginner** mode (warm, plain-English explanations alongside exact telemetry) and **Engineer** mode (strict technical engineering briefs with source provenance).

> **Pre-Feasibility Screening Disclaimer:** Resource yield, capacity factor, and LCOE outputs are preliminary screening estimates derived from public APIs and analytical models. They do not replace bankable on-site measurements or formal utility interconnection studies.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Browser Client (React 19 + Vite)"]
    UI["MapLibre GL Vector Map & Coordinate HUD"]
    Chat["AI Chat Console (Beginner / Engineer Modes)"]
    Res["Resource Data Report & CSV Export"]
    Diag["System Status & Diagnostics Drawer"]
  end

  subgraph Server["Express API Gateway & Orchestrator"]
    API["Express Routes (/api/chat, /api/spatial-intel, /api/geocode)"]
    Pre["Smart Single-Turn Pre-Enrichment"]
    CB["Soft Circuit Breaker (4-Model Fallback + 5m Cooldown)"]
    Cache["Spatial Cache (Grid-Cell TTL, 30m, 250 entries)"]
    Coalesce["In-Flight Request Coalescing"]
  end

  subgraph Data["External Data Connectors & Fallbacks"]
    Geo["Open-Meteo -> Nominatim -> Photon -> Power Hubs"]
    NASA["NASA POWER API -> Analytical Climatology Fallback"]
    NREL["NREL Resource API -> PVWatts & Wind Extrapolation"]
    OSM["Overpass API Mirrors -> Curated GEM & Substation Catalogs"]
  end

  UI --> API
  Chat --> API
  Res --> API
  Diag --> API
  API --> Pre
  Pre --> CB
  Pre --> Cache
  CB --> Cache
  Cache --> Coalesce
  Coalesce --> Geo
  Coalesce --> NASA
  Coalesce --> NREL
  Coalesce --> OSM
```

---

## Engineering Highlights

- **Smart Single-Turn Pre-Enrichment (`server/orchestrator.ts`):** Standard site and pinned-location prompts resolve coordinates and fetch/reuse cached `getEnrichedSpatialIntel()` data upfront, cutting multi-turn tool waterfalls from 3 sequential LLM round-trips down to **1 turn**, while preserving full `TOOL_DECLARATIONS` for multi-site comparisons and custom `km`/`kV` filters.
- **Non-Destructive Soft Circuit Breaker (`getOrderedModelFallbackChain`):** Models hitting transient errors (`503`, `429`, `404`, or `15,000 ms` timeout) receive a 5-minute cooldown and move to the tail of the 4-model fallback chain rather than being dropped. Healthy models execute first on subsequent turns, while every tier—including deterministic report fallback—remains intact.
- **In-Flight Request Coalescing (`inflightNasaPromises`):** Concurrent uncached `fetchNasaPowerSolarWind` calls for the same grid cell share a single upstream HTTP promise instead of duplicating requests.
- **Decoupled LLM Context vs. UI Payloads:** Gemini receives peak-month climatology summaries and the top 8 nearest plants/substations to keep prompt latency low, while the browser receives 100% of raw monthly climatology and infrastructure arrays for MapLibre rendering and CSV export.
- **Cloud-Resilient Connector Cascade (`server/connectors.ts`):** Geocoding runs Open-Meteo ahead of Nominatim, Photon, and Power Hubs; Overpass mirrors cap per-endpoint waits at `4,000 ms` before falling back gracefully to curated GEM power plant and grid substation catalogs.

---

## Core Capabilities

- **Interactive Map Console (`MapLibreVectorMap`):** Vector map with configurable `25–250 km` assessment radius overlay, capacity-scaled and fuel-coded power plant markers (Solar, Wind, Storage, Hydro, Gas, Nuclear, Coal), substations, interconnect lines to the 3 nearest substations, and offline GeoJSON graticule fallback.
- **Auditable AI Orchestrator (`POST /api/chat`):** Server-side Gemini tool calling across 6 geospatial tools (`geocode_location`, `reverse_geocode_location`, `fetch_nasa_power_solar_wind`, `fetch_nrel_resource_assessment`, `search_gem_power_plants`, `query_grid_substations`) plus `LIVE` vs. `MODELED` provenance reporting.
- **Resource Data Breakdown (`ResourceDataView`):** Monthly climatology charts, fuel/voltage filters, and one-click CSV export.
- **System Status & Diagnostics (`SystemStatusView`):** Tucked under a subtle top-bar status pill—test individual live connectors (`POST /api/connectors/test`) and inspect grid-cell cache hits, misses, and TTLs (`GET /api/cache`).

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
   Optional variables: `GEMINI_MODEL`, `NREL_API_KEY`, `ADMIN_API_KEY` (protects `DELETE /api/cache`), `CHAT_RATE_LIMIT_PER_MIN` (default `20`).
3. Start development server:
   ```bash
   npm run dev
   ```
4. Verify types, unit/integration tests, and production bundle:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## API Gateway Endpoints

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/health` | `GET` | Service status, uptime ping target, and config flags |
| `/api/hubs` | `GET` | Curated renewable energy hub coordinates |
| `/api/geocode?q=...` | `GET` | Forward geocoding (Open-Meteo, Nominatim, Photon, Hubs, `lat, lon`) |
| `/api/reverse-geocode?lat=&lon=` | `GET` | Reverse geocoding for pinned coordinates |
| `/api/spatial-intel?lat=&lon=&radiusKm=` | `GET` | Parallel climatology, NREL metrics, plants, and substations |
| `/api/chat` | `POST` | Rate-limited Gemini orchestrator with Soft Circuit Breaker & pre-enrichment |
| `/api/cache` | `GET` / `DELETE` | Inspect or clear the spatial cache (rate-limited; optional `ADMIN_API_KEY`) |
| `/api/connectors/test` | `POST` | Run live diagnostics on a single connector |
