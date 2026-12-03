import type { FuelType, GeocodeResult } from '../../src/types/terragrid.ts';

export interface RawPlantSeed {
  id: string;
  name: string;
  fuelType: FuelType;
  capacityMw: number;
  status: 'Operating' | 'Construction' | 'Announced';
  country: string;
  lat: number;
  lon: number;
  owner: string;
}

export interface RawSubstationSeed {
  id: string;
  name: string;
  voltageKv: number;
  operator: string;
  substationType: 'Transmission' | 'Generation Step-Up' | 'Distribution';
  lat: number;
  lon: number;
  circuits: number;
}

export const PRESET_ENERGY_HUBS: GeocodeResult[] = [
  {
    name: 'Mojave Solar Corridor, CA',
    displayName: 'Mojave Desert Renewable Zone, California, United States',
    lat: 35.011,
    lon: -117.328,
    country: 'United States',
    region: 'California',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'West Texas Permian Grid, TX',
    displayName: 'Roscoe & Permian Wind/Solar Corridor, Texas, United States',
    lat: 32.446,
    lon: -100.538,
    country: 'United States',
    region: 'Texas',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'North Sea Hornsea Offshore, UK',
    displayName: 'Hornsea Offshore Wind Zone, North Sea, United Kingdom',
    lat: 53.885,
    lon: 1.791,
    country: 'United Kingdom',
    region: 'North Sea',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'Atacama Solar Basin, Chile',
    displayName: 'Antofagasta / Atacama High-Irradiance Corridor, Chile',
    lat: -23.599808,
    lon: -68.395725,
    country: 'Chile',
    region: 'Antofagasta',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'Mid-Atlantic Offshore Node',
    displayName: 'North Atlantic Coordinate Reference (30.395725, -23.599808)',
    lat: 30.395725,
    lon: -23.599808,
    country: 'International Waters',
    region: 'North Atlantic',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'Ouarzazate Solar Complex, Morocco',
    displayName: 'Noor Ouarzazate CSP & PV Hub, Draa-Tafilalet, Morocco',
    lat: 31.046,
    lon: -6.863,
    country: 'Morocco',
    region: 'Draa-Tafilalet',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'Bhadla Solar Park, India',
    displayName: 'Bhadla Renewable Energy Zone, Rajasthan, India',
    lat: 27.539,
    lon: 71.915,
    country: 'India',
    region: 'Rajasthan',
    source: 'TerraGrid Hub Registry',
  },
  {
    name: 'Tirunelveli / Muppandal Wind Hub, India',
    displayName: 'Tirunelveli & Muppandal Wind Corridor, Tamil Nadu, India',
    lat: 8.7139,
    lon: 77.7567,
    country: 'India',
    region: 'Tamil Nadu',
    source: 'TerraGrid Hub Registry',
  },
];

export const GEM_PLANT_CATALOG: RawPlantSeed[] = [
  // Mojave / California / Nevada
  { id: 'GEM-US-101', name: 'Solar Star I & II', fuelType: 'Solar', capacityMw: 579, status: 'Operating', country: 'United States', lat: 34.831, lon: -118.398, owner: 'BHE Renewables' },
  { id: 'GEM-US-102', name: 'Mojave Solar Project (Abengoa)', fuelType: 'Solar', capacityMw: 280, status: 'Operating', country: 'United States', lat: 35.012, lon: -117.328, owner: 'Atlantica Sustainable' },
  { id: 'GEM-US-103', name: 'Edwards Sanborn Solar & Storage', fuelType: 'Storage', capacityMw: 875, status: 'Operating', country: 'United States', lat: 34.974, lon: -117.786, owner: 'Terra-Gen' },
  { id: 'GEM-US-104', name: 'Alta Wind Energy Center', fuelType: 'Wind', capacityMw: 1548, status: 'Operating', country: 'United States', lat: 35.032, lon: -118.321, owner: 'Brookfield / NRG' },
  { id: 'GEM-US-105', name: 'Ivanpah Solar Electric Generating System', fuelType: 'Solar', capacityMw: 392, status: 'Operating', country: 'United States', lat: 35.556, lon: -115.461, owner: 'NRG / BrightSource' },
  { id: 'GEM-US-106', name: 'Desert Sunlight Solar Farm', fuelType: 'Solar', capacityMw: 550, status: 'Operating', country: 'United States', lat: 33.826, lon: -115.394, owner: 'NextEra Energy' },
  { id: 'GEM-US-107', name: 'SEGS VIII & IX Harper Lake', fuelType: 'Solar', capacityMw: 160, status: 'Operating', country: 'United States', lat: 35.031, lon: -117.348, owner: 'Terra-Gen' },
  { id: 'GEM-US-108', name: 'Coolwater Combined Cycle (Retiring)', fuelType: 'Natural Gas', capacityMw: 620, status: 'Operating', country: 'United States', lat: 34.864, lon: -116.846, owner: 'NRG Energy' },

  // Texas Permian
  { id: 'GEM-US-201', name: 'Roscoe Wind Farm', fuelType: 'Wind', capacityMw: 781, status: 'Operating', country: 'United States', lat: 32.446, lon: -100.538, owner: 'RWE Clean Energy' },
  { id: 'GEM-US-202', name: 'Horse Hollow Wind Energy Center', fuelType: 'Wind', capacityMw: 735, status: 'Operating', country: 'United States', lat: 32.192, lon: -99.998, owner: 'NextEra Energy' },
  { id: 'GEM-US-203', name: 'Sweetwater Wind Farm', fuelType: 'Wind', capacityMw: 585, status: 'Operating', country: 'United States', lat: 32.337, lon: -100.415, owner: 'Leeward Renewable' },
  { id: 'GEM-US-204', name: 'Prospero Solar I & II', fuelType: 'Solar', capacityMw: 629, status: 'Operating', country: 'United States', lat: 32.021, lon: -102.536, owner: 'Longroad Energy' },
  { id: 'GEM-US-205', name: 'Samson Solar Energy Center', fuelType: 'Solar', capacityMw: 1310, status: 'Construction', country: 'United States', lat: 33.621, lon: -95.211, owner: 'Invenergy' },
  { id: 'GEM-US-206', name: 'Graham & Permian Basin Peaker', fuelType: 'Natural Gas', capacityMw: 450, status: 'Operating', country: 'United States', lat: 32.391, lon: -100.922, owner: 'Vistra Corp' },

  // North Sea / UK / Europe
  { id: 'GEM-UK-301', name: 'Hornsea One Offshore Wind Farm', fuelType: 'Wind', capacityMw: 1218, status: 'Operating', country: 'United Kingdom', lat: 53.885, lon: 1.791, owner: 'Ørsted' },
  { id: 'GEM-UK-302', name: 'Hornsea Two Offshore Wind Farm', fuelType: 'Wind', capacityMw: 1386, status: 'Operating', country: 'United Kingdom', lat: 53.941, lon: 1.552, owner: 'Ørsted' },
  { id: 'GEM-UK-303', name: 'Hornsea Three Offshore Wind Farm', fuelType: 'Wind', capacityMw: 2852, status: 'Construction', country: 'United Kingdom', lat: 53.872, lon: 2.382, owner: 'Ørsted' },
  { id: 'GEM-UK-304', name: 'Dogger Bank A & B Offshore Wind', fuelType: 'Wind', capacityMw: 2400, status: 'Construction', country: 'United Kingdom', lat: 54.771, lon: 1.912, owner: 'SSE / Equinor' },
  { id: 'GEM-UK-305', name: 'Race Bank Offshore Wind', fuelType: 'Wind', capacityMw: 573, status: 'Operating', country: 'United Kingdom', lat: 53.276, lon: 0.842, owner: 'Ørsted' },
  { id: 'GEM-UK-306', name: 'Drax Biomass & Gas Hub', fuelType: 'Natural Gas', capacityMw: 2600, status: 'Operating', country: 'United Kingdom', lat: 53.736, lon: -0.996, owner: 'Drax Group' },

  // Atacama Chile
  { id: 'GEM-CL-401', name: 'Cerro Dominador CSP + PV Complex', fuelType: 'Solar', capacityMw: 210, status: 'Operating', country: 'Chile', lat: -22.771, lon: -69.481, owner: 'EIG Global Energy' },
  { id: 'GEM-CL-402', name: 'Campos del Sol Solar Plant', fuelType: 'Solar', capacityMw: 382, status: 'Operating', country: 'Chile', lat: -27.089, lon: -69.882, owner: 'Enel Green Power' },
  { id: 'GEM-CL-403', name: 'Sierra Gorda Este Wind Farm', fuelType: 'Wind', capacityMw: 112, status: 'Operating', country: 'Chile', lat: -22.893, lon: -69.288, owner: 'Enel Green Power' },
  { id: 'GEM-CL-404', name: 'Tchamma & Atacama BESS Hub', fuelType: 'Storage', capacityMw: 420, status: 'Construction', country: 'Chile', lat: -22.478, lon: -68.932, owner: 'AES Andes' },
  { id: 'GEM-CL-405', name: 'Mejillones Thermal Complex', fuelType: 'Coal', capacityMw: 697, status: 'Operating', country: 'Chile', lat: -23.095, lon: -70.443, owner: 'ENGIE Energía Chile' },

  // Morocco / North Africa
  { id: 'GEM-MA-501', name: 'Noor Ouarzazate I, II & III', fuelType: 'Solar', capacityMw: 580, status: 'Operating', country: 'Morocco', lat: 31.046, lon: -6.863, owner: 'MASEN / ACWA Power' },
  { id: 'GEM-MA-502', name: 'Midelt Hybrid Solar Complex', fuelType: 'Solar', capacityMw: 800, status: 'Announced', country: 'Morocco', lat: 32.685, lon: -4.735, owner: 'MASEN' },

  // India Rajasthan & Tamil Nadu
  { id: 'GEM-IN-601', name: 'Bhadla Solar Park Phase I-IV', fuelType: 'Solar', capacityMw: 2245, status: 'Operating', country: 'India', lat: 27.539, lon: 71.915, owner: 'Rajasthan Solar Park Dev' },
  { id: 'GEM-IN-602', name: 'Fatehgarh Ultra Mega Solar & Wind', fuelType: 'Wind', capacityMw: 950, status: 'Operating', country: 'India', lat: 26.521, lon: 71.211, owner: 'Adani Green Energy' },
  { id: 'GEM-IN-603', name: 'Pokhran Solar Corridor', fuelType: 'Solar', capacityMw: 750, status: 'Operating', country: 'India', lat: 26.918, lon: 71.919, owner: 'NTPC Renewable' },
  { id: 'GEM-IN-604', name: 'Kamuthi Solar Power Project', fuelType: 'Solar', capacityMw: 648, status: 'Operating', country: 'India', lat: 9.348, lon: 78.392, owner: 'Adani Green Energy' },
  { id: 'GEM-IN-605', name: 'Kayathar Wind Corridor Cluster', fuelType: 'Wind', capacityMw: 320, status: 'Operating', country: 'India', lat: 8.948, lon: 77.771, owner: 'NIWE / ReNew Power' },
  { id: 'GEM-IN-606', name: 'Tuticorin Thermal Power Station', fuelType: 'Coal', capacityMw: 1050, status: 'Operating', country: 'India', lat: 8.765, lon: 78.179, owner: 'TANGEDCO' },
  { id: 'GEM-IN-607', name: 'Muppandal Wind Farm Cluster', fuelType: 'Wind', capacityMw: 1500, status: 'Operating', country: 'India', lat: 8.261, lon: 77.547, owner: 'Tamil Nadu Wind Consortium' },
  { id: 'GEM-IN-608', name: 'Thoothukudi Solar & BESS Park', fuelType: 'Solar', capacityMw: 400, status: 'Construction', country: 'India', lat: 8.812, lon: 78.081, owner: 'NLC India / TANGEDCO' },
];

export const SUBSTATION_CATALOG: RawSubstationSeed[] = [
  // Mojave / California
  { id: 'SUB-CA-01', name: 'Kramer Junction 230kV Switching Station', voltageKv: 230, operator: 'Southern California Edison (SCE)', substationType: 'Transmission', lat: 34.994, lon: -117.541, circuits: 6 },
  { id: 'SUB-CA-02', name: 'Lugo 500kV High-Desert Hub', voltageKv: 500, operator: 'Southern California Edison (SCE)', substationType: 'Transmission', lat: 34.365, lon: -117.345, circuits: 8 },
  { id: 'SUB-CA-03', name: 'Coolwater 230kV Interconnect', voltageKv: 230, operator: 'SCE / CAISO', substationType: 'Generation Step-Up', lat: 34.862, lon: -116.849, circuits: 4 },
  { id: 'SUB-CA-04', name: 'Windhub 500kV Collector Substation', voltageKv: 500, operator: 'SCE Tehachapi Renewable Tx', substationType: 'Transmission', lat: 35.019, lon: -118.212, circuits: 6 },
  { id: 'SUB-CA-05', name: 'Eldorado 500kV HVDC Terminal', voltageKv: 500, operator: 'LADWP / NV Energy', substationType: 'Transmission', lat: 35.788, lon: -114.988, circuits: 7 },

  // Texas ERCOT
  { id: 'SUB-TX-01', name: 'CREZ Sweetwater 345kV Station', voltageKv: 345, operator: 'Oncor Electric Delivery', substationType: 'Transmission', lat: 32.473, lon: -100.409, circuits: 6 },
  { id: 'SUB-TX-02', name: 'Dermot 345kV Switching Hub', voltageKv: 345, operator: 'Wind Energy Transmission Texas', substationType: 'Transmission', lat: 32.785, lon: -101.021, circuits: 5 },
  { id: 'SUB-TX-03', name: 'Bitter Creek 138kV Collector', voltageKv: 138, operator: 'AEP Texas', substationType: 'Generation Step-Up', lat: 32.391, lon: -100.511, circuits: 3 },

  // North Sea / UK National Grid
  { id: 'SUB-UK-01', name: 'Killingholme 400kV Onshore Converter', voltageKv: 400, operator: 'National Grid ESO', substationType: 'Transmission', lat: 53.652, lon: -0.244, circuits: 6 },
  { id: 'SUB-UK-02', name: 'Hornsea One Offshore HVDC Platform', voltageKv: 220, operator: 'Ørsted Transmission', substationType: 'Generation Step-Up', lat: 53.882, lon: 1.785, circuits: 4 },
  { id: 'SUB-UK-03', name: 'Bicker Fen 400kV Substation', voltageKv: 400, operator: 'National Grid UK', substationType: 'Transmission', lat: 52.921, lon: -0.181, circuits: 5 },

  // Atacama Chile
  { id: 'SUB-CL-01', name: 'Kimal 500kV HVDC Backbone Node', voltageKv: 500, operator: 'Coordinador Eléctrico Nacional', substationType: 'Transmission', lat: -22.426, lon: -69.297, circuits: 6 },
  { id: 'SUB-CL-02', name: 'Crucero 220kV Desert Substation', voltageKv: 220, operator: 'Transelec S.A.', substationType: 'Transmission', lat: -22.263, lon: -69.512, circuits: 5 },
  { id: 'SUB-CL-03', name: 'Laberinto 220kV Interconnect', voltageKv: 220, operator: 'Engie / TEN', substationType: 'Generation Step-Up', lat: -22.971, lon: -69.299, circuits: 4 },

  // Morocco
  { id: 'SUB-MA-01', name: 'Ouarzazate 225kV Collector Hub', voltageKv: 225, operator: 'ONEE Grid Morocco', substationType: 'Generation Step-Up', lat: 31.028, lon: -6.871, circuits: 4 },

  // India
  { id: 'SUB-IN-01', name: 'Bhadla-II 765kV PGCIL Pooling Station', voltageKv: 765, operator: 'Power Grid Corp of India', substationType: 'Transmission', lat: 27.512, lon: 71.884, circuits: 8 },
  { id: 'SUB-IN-02', name: 'Fatehgarh-II 400kV Green Energy Corridor', voltageKv: 400, operator: 'PGCIL / RRVPNL', substationType: 'Transmission', lat: 26.548, lon: 71.241, circuits: 6 },
  { id: 'SUB-IN-03', name: 'Madurai 400kV PGCIL Grid Substation', voltageKv: 400, operator: 'Power Grid Corp of India', substationType: 'Transmission', lat: 9.852, lon: 78.021, circuits: 6 },
  { id: 'SUB-IN-04', name: 'Samayanallur 230kV TANTRANSCO Substation', voltageKv: 230, operator: 'TANTRANSCO', substationType: 'Transmission', lat: 9.997, lon: 78.053, circuits: 4 },
  { id: 'SUB-IN-05', name: 'Kamuthi 400kV Solar Pooling Station', voltageKv: 400, operator: 'TANTRANSCO', substationType: 'Generation Step-Up', lat: 9.354, lon: 78.381, circuits: 6 },
  { id: 'SUB-IN-06', name: 'Kayathar 400kV Wind Pooling Substation', voltageKv: 400, operator: 'TANTRANSCO Green Corridor', substationType: 'Transmission', lat: 8.952, lon: 77.782, circuits: 6 },
];
