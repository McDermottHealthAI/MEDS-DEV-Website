/**
 * Where the datasets come from, as the MEDS website's Datasets page maps them: the institution that each dataset's
 * own documentation names as the source of its records, from the MEDS website's `static/data/dataset_locations.yaml`,
 * and the land outline of its world map (`src/lib/worldMap/worldOutline.ts`, Natural Earth, public domain). Both are
 * read from the MEDS website's repository when needed, as the stats snapshot is; nothing is copied here. The
 * datasets are named by their labels on the MEDS website (see `medsLabelForDataset` in datasetStats.ts).
 */
import { parse } from "yaml";
import type { DatasetLocation, DatasetLocations, LocatedDataset } from "./summaryStats/types";

export type { DatasetLocation, DatasetLocations };

export { DEFAULT_LOCATIONS_URL, DEFAULT_WORLD_OUTLINE_URL } from "./config";
/** The file on GitHub, for people. */
export const LOCATIONS_FILE_URL =
  "https://github.com/Medical-Event-Data-Standard/medical-event-data-standard.github.io/blob/main/static/data/dataset_locations.yaml";

type Fields = Record<string, unknown>;
const isMapping = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const httpsUrl = (v: unknown): string | null => {
  const t = text(v);
  return t && /^https:\/\/\S+$/.test(t) ? t : null;
};
const coordinate = (v: unknown, limit: number): number | null => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= limit ? v : null);

function located(v: unknown): LocatedDataset | null {
  if (!isMapping(v)) return null;
  const label = text(v.label);
  const source = httpsUrl(v.source);
  return label && source ? { label, source, caveat: text(v.caveat) } : null;
}

function location(v: unknown): DatasetLocation | null {
  if (!isMapping(v)) return null;
  const institution = text(v.institution);
  const city = text(v.city);
  const country = text(v.country);
  const latitude = coordinate(v.latitude, 90);
  const longitude = coordinate(v.longitude, 180);
  const datasets = Array.isArray(v.datasets) ? v.datasets.map(located).filter((d): d is LocatedDataset => d !== null) : [];
  if (!institution || !city || !country || latitude === null || longitude === null || !datasets.length) return null;
  return {
    institution,
    openalexId: text(v.openalex),
    coordinatesSource: httpsUrl(v.coordinates_source),
    city,
    country,
    latitude,
    longitude,
    caveat: text(v.caveat),
    datasets,
  };
}

/**
 * The parsed `dataset_locations.yaml`, in the shapes of the MEDS website's own types. The MEDS website validates the
 * file strictly when it builds; here an entry that can't be placed is left out instead, so that a change there
 * can't break this site.
 */
export function parseDatasetLocations(raw: unknown): DatasetLocations {
  if (!isMapping(raw)) return { locations: [], unplaced: [] };
  const locations = (Array.isArray(raw.locations) ? raw.locations : []).map(location).filter((l): l is DatasetLocation => l !== null);
  const unplaced = (Array.isArray(raw.unplaced) ? raw.unplaced : []).flatMap((v) => {
    if (!isMapping(v)) return [];
    const datasets = (Array.isArray(v.datasets) ? v.datasets : []).map(text).filter((d): d is string => d !== null);
    const reason = text(v.reason);
    const source = httpsUrl(v.source);
    return datasets.length && reason && source ? [{ datasets, reason, source }] : [];
  });
  return { locations, unplaced };
}

/** The land of the MEDS website's world map: the SVG path that its `worldOutline.ts` exports, or null. */
export function parseWorldOutline(source: string): string | null {
  return source.match(/WORLD_LAND_PATH\s*=\s*(['"])([^'"]+)\1/)?.[2] ?? null;
}

export interface DatasetPlaces {
  /** Null if the file could not be loaded or read. */
  locations: DatasetLocations | null;
  /** The map's land outline; null if it could not be loaded (the map then shows only its pins). */
  outline: string | null;
}

/** Loads the locations and the map's outline, in parallel; either can fail on its own. */
export async function loadDatasetPlaces({
  locationsUrl,
  outlineUrl,
  fetchText,
}: {
  locationsUrl: string;
  outlineUrl: string;
  fetchText: (url: string) => Promise<string>;
}): Promise<DatasetPlaces> {
  const [locations, outline] = await Promise.all([
    fetchText(locationsUrl).then(
      (t) => {
        const raw: unknown = parse(t);
        return isMapping(raw) && Array.isArray(raw.locations) ? parseDatasetLocations(raw) : null;
      },
      () => null,
    ),
    fetchText(outlineUrl).then(parseWorldOutline, () => null),
  ]);
  return { locations, outline };
}

export type Place =
  | { kind: "located"; location: DatasetLocation; dataset: LocatedDataset }
  | { kind: "unplaced"; reason: string; source: string };

/** Where the dataset with this label (on the MEDS website) comes from, why it is off the map, or null if neither is recorded. */
export function placeOf(locations: DatasetLocations, label: string | null | undefined): Place | null {
  if (!label) return null;
  for (const location of locations.locations) {
    const dataset = location.datasets.find((d) => d.label === label);
    if (dataset) return { kind: "located", location, dataset };
  }
  const off = locations.unplaced.find((u) => u.datasets.includes(label));
  return off ? { kind: "unplaced", reason: off.reason, source: off.source } : null;
}

export interface PlacePin {
  key: string;
  latitude: number;
  longitude: number;
  /** The institutions at this point, each with the labels of the datasets asked for that come from it. */
  institutions: { institution: string; city: string; country: string; caveat: string | null; datasets: string[] }[];
}

/**
 * The map's pins for the datasets with the given labels: one per point, listing the institutions there (several
 * can share coordinates, such as two Stanford institutions) and their datasets; places without any are left out.
 */
export function mapPins(locations: DatasetLocations, labels: readonly string[]): PlacePin[] {
  const shown = new Set(labels);
  const pins = new Map<string, PlacePin>();
  for (const l of locations.locations) {
    const datasets = l.datasets.map((d) => d.label).filter((d) => shown.has(d));
    if (!datasets.length) continue;
    const key = `${l.latitude.toFixed(2)},${l.longitude.toFixed(2)}`;
    const pin = pins.get(key) ?? { key, latitude: l.latitude, longitude: l.longitude, institutions: [] };
    pin.institutions.push({ institution: l.institution, city: l.city, country: l.country, caveat: l.caveat, datasets });
    pins.set(key, pin);
  }
  return [...pins.values()];
}

const regions = new Intl.DisplayNames(["en"], { type: "region" });

/** "United States" for `US`; a code that isn't one is kept as it is. */
export function countryName(code: string): string {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}
