import type { Spot } from "../types";

// Curated list of well-known wingfoil / kitesurf spots.
// Easy to extend; ids are stable so they can be referenced later.
export const SPOTS: Spot[] = [
  // --- Europe / Mediterranean ---
  { id: "tarifa", name: "Tarifa", country: "ES", lat: 36.0143, lon: -5.6044, kind: "both", notes: "Levante & Poniente" },
  { id: "almanarre", name: "L'Almanarre", country: "FR", lat: 43.0853, lon: 6.1467, kind: "both", notes: "Mistral classic" },
  { id: "rouet", name: "Le Rouet", country: "FR", lat: 43.3358, lon: 5.1647, kind: "both" },
  { id: "leucate", name: "La Franqui / Leucate", country: "FR", lat: 42.9367, lon: 3.0394, kind: "both", notes: "Tramontane" },
  { id: "wissant", name: "Wissant", country: "FR", lat: 50.8856, lon: 1.6592, kind: "kitesurf" },
  { id: "la-torche", name: "La Torche", country: "FR", lat: 47.8378, lon: -4.3531, kind: "both" },
  { id: "gruissan", name: "Gruissan", country: "FR", lat: 43.1067, lon: 3.0989, kind: "both" },
  { id: "sotavento", name: "Sotavento (Fuerteventura)", country: "ES", lat: 28.0561, lon: -14.2233, kind: "both" },
  { id: "el-medano", name: "El Médano (Tenerife)", country: "ES", lat: 28.0461, lon: -16.5378, kind: "both" },
  { id: "pozo", name: "Pozo Izquierdo (Gran Canaria)", country: "ES", lat: 27.8186, lon: -15.4258, kind: "both", notes: "PWA spot" },
  { id: "tarifa-valdevaqueros", name: "Valdevaqueros", country: "ES", lat: 36.0689, lon: -5.6975, kind: "both" },
  { id: "guincho", name: "Guincho", country: "PT", lat: 38.7314, lon: -9.4733, kind: "both" },
  { id: "obidos", name: "Lagoa de Óbidos", country: "PT", lat: 39.4156, lon: -9.2225, kind: "both" },
  { id: "sylt", name: "Sylt", country: "DE", lat: 54.9090, lon: 8.3270, kind: "kitesurf" },
  { id: "fehmarn", name: "Fehmarn", country: "DE", lat: 54.4333, lon: 11.1833, kind: "both" },
  { id: "tarifa-balneario", name: "Los Lances (Tarifa)", country: "ES", lat: 36.0250, lon: -5.6181, kind: "both" },
  { id: "rhodes-prasonisi", name: "Prasonisi (Rhodes)", country: "GR", lat: 35.8881, lon: 27.7600, kind: "both" },
  { id: "naxos", name: "Mikri Vigla (Naxos)", country: "GR", lat: 37.0372, lon: 25.4067, kind: "both" },
  { id: "lefkada", name: "Milos Beach (Lefkada)", country: "GR", lat: 38.6731, lon: 20.6217, kind: "both" },
  { id: "limnos", name: "Keros (Limnos)", country: "GR", lat: 39.8675, lon: 25.3458, kind: "both" },
  { id: "punta-trettu", name: "Punta Trettu (Sardinia)", country: "IT", lat: 39.1294, lon: 8.4636, kind: "both", notes: "Flat shallow lagoon" },
  { id: "sicily-lo-stagnone", name: "Lo Stagnone (Sicily)", country: "IT", lat: 37.8717, lon: 12.4675, kind: "both" },
  { id: "essaouira", name: "Essaouira", country: "MA", lat: 31.5125, lon: -9.7700, kind: "both" },
  { id: "dakhla", name: "Dakhla", country: "MA", lat: 23.7136, lon: -15.9358, kind: "both", notes: "Flat lagoon, very steady" },

  // --- Americas ---
  { id: "hatteras", name: "Cape Hatteras", country: "US", lat: 35.2097, lon: -75.6919, kind: "both" },
  { id: "hood-river", name: "Hood River (Columbia Gorge)", country: "US", lat: 45.7081, lon: -121.5181, kind: "both" },
  { id: "sf-3rdave", name: "3rd Avenue (San Mateo)", country: "US", lat: 37.5644, lon: -122.2519, kind: "both" },
  { id: "crissy", name: "Crissy Field (SF)", country: "US", lat: 37.8044, lon: -122.4644, kind: "both" },
  { id: "la-ventana", name: "La Ventana", country: "MX", lat: 24.0519, lon: -109.9881, kind: "both" },
  { id: "cabarete", name: "Cabarete", country: "DO", lat: 19.7589, lon: -70.4131, kind: "both" },
  { id: "jericoacoara", name: "Jericoacoara", country: "BR", lat: -2.7975, lon: -40.5142, kind: "both" },
  { id: "cumbuco", name: "Cumbuco", country: "BR", lat: -3.6219, lon: -38.7339, kind: "both" },
  { id: "ilha-do-guajiru", name: "Ilha do Guajiru", country: "BR", lat: -2.9217, lon: -39.9611, kind: "both" },

  // --- Africa / Indian Ocean ---
  { id: "le-morne", name: "Le Morne (Mauritius)", country: "MU", lat: -20.4533, lon: 57.3164, kind: "both", notes: "One Eye" },
  { id: "boucan-canot", name: "Saint-Leu (Réunion)", country: "RE", lat: -21.1719, lon: 55.2867, kind: "both" },
  { id: "langebaan", name: "Langebaan", country: "ZA", lat: -33.0883, lon: 18.0367, kind: "both" },
  { id: "cape-town-bb", name: "Bloubergstrand (Cape Town)", country: "ZA", lat: -33.8067, lon: 18.4628, kind: "both" },

  // --- Pacific / Asia / Oceania ---
  { id: "hookipa", name: "Ho'okipa (Maui)", country: "US", lat: 20.9342, lon: -156.3567, kind: "both" },
  { id: "kanaha", name: "Kanaha Beach (Maui)", country: "US", lat: 20.8983, lon: -156.4408, kind: "both" },
  { id: "bonza", name: "Sandy Point (Melbourne)", country: "AU", lat: -38.4533, lon: 145.2664, kind: "both" },
  { id: "perth-safety-bay", name: "Safety Bay (Perth)", country: "AU", lat: -32.3017, lon: 115.7228, kind: "both" },
  { id: "muine", name: "Mui Ne", country: "VN", lat: 10.9408, lon: 108.2872, kind: "both" },
  { id: "boracay", name: "Bulabog Beach (Boracay)", country: "PH", lat: 11.9697, lon: 121.9314, kind: "both" },
];
