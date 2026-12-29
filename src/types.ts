export type Portal = "idealista" | "fotocasa" | "habitaclia" | "pisoscom" | "otro";

export interface PricePoint {
  date: string; // ISO
  price: number;
}

/** Un piso tal como lo guardamos en data/listings.json. */
export interface Listing {
  key: string; // "<portal>:<id>"
  portal: Portal;
  portalId: string;
  url: string;
  title: string;
  zone: string | null; // zona normalizada de criterios.json, si encaja
  rawZone: string | null; // lo que decía el anuncio
  address: string | null;
  price: number | null;
  m2: number | null;
  rooms: number | null;
  baths: number | null;
  floor: string | null;
  hasPool: boolean | null;
  hasLift: boolean | null;
  hasParking: boolean | null;
  newBuild: boolean | null;
  summary: string | null;
  score: number | null; // 0-10, nota de la IA
  pros: string[];
  cons: string[];
  flags: string[]; // avisos graves: nuda propiedad, okupado, subasta...
  meetsCriteria: boolean;
  failed: string[]; // criterios que incumple
  missing: string[]; // datos que faltan para confirmar
  priceHistory: PricePoint[];
  firstSeen: string;
  lastSeen: string;
  lastPriceDrop: string | null;
  duplicateOf: string | null; // mismo piso en otro portal
}

export interface Store {
  updatedAt: string | null;
  listings: Record<string, Listing>;
}

export interface State {
  uidValidity: string | null;
  lastUid: number;
}

export interface Criteria {
  zonas: { nombre: string; alias: string[] }[];
  metrosMinimos: number;
  habitacionesMinimas: number;
  habitacionesPreferidas: number;
  piscinaObligatoria: boolean;
  precioMaximo: number | null;
  notasParaLaIA: string;
}

export interface RawEmail {
  id: string; // Message-ID o nombre de archivo
  from: string;
  subject: string;
  date: string;
  text: string; // cuerpo en texto plano con los enlaces visibles
}
