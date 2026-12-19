/**
 * Region labels: "country if from a different country, city if from
 * the same one".
 *
 * Self-declared country/city win. When a person skipped the setup
 * fields and we hold their OBFUSCATED nearby coordinates, we fall
 * back to a keyless client-side reverse geocode (BigDataCloud free
 * tier, cached in localStorage on a ~1 km grid). People we have
 * neither of get no label.
 */

export interface RegionFields {
  country?: string | null;
  city?: string | null;
}

export interface GeoEntry {
  country: string | null;
  city: string | null;
}

const CACHE_KEY = "rt:geo-cache:v1";
const memory = new Map<string, GeoEntry | null>();
/** In-flight reverse-geocode requests, keyed by grid cell. */
const inflight = new Map<string, Promise<GeoEntry | null>>();
let cacheLoaded = false;

/** ~1 km grid — plenty for city-level labels, keeps the cache small. */
function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(1)}:${lng.toFixed(1)}`;
}

function loadCache() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, GeoEntry | null>;
    for (const [key, value] of Object.entries(parsed)) {
      memory.set(key, value);
    }
  } catch {
    // corrupt or unavailable cache — start empty
  }
}

function saveCache() {
  try {
    const obj: Record<string, GeoEntry | null> = {};
    memory.forEach((value, key) => {
      obj[key] = value;
    });
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(obj));
  } catch {
    // storage full/unavailable — the in-memory cache still works
  }
}

/** Reverse-geocodes obfuscated coordinates; cached; never throws. */
export async function reverseGeocode(
  lat: number,
  lng: number
): Promise<GeoEntry | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  loadCache();
  const key = cacheKey(lat, lng);
  if (memory.has(key)) return memory.get(key) ?? null;
  const pending = inflight.get(key);
  if (pending) return pending;

  const request = (async (): Promise<GeoEntry | null> => {
    try {
      const response = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
      );
      if (!response.ok) throw new Error(`geocoder ${response.status}`);
      const data = (await response.json()) as {
        countryName?: string;
        city?: string;
      };
      const entry: GeoEntry = {
        country: data.countryName?.trim() || null,
        city: data.city?.trim() || null,
      };
      memory.set(key, entry);
      saveCache();
      return entry;
    } catch {
      memory.set(key, null);
      saveCache();
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, request);
  return request;
}

/**
 * One short label: their country if it differs from the viewer's,
 * otherwise their city (country as fallback). Unknown viewer country
 * means city first.
 */
export function regionLabel(
  target: RegionFields,
  viewerCountry?: string | null
): string | null {
  const targetCity = target.city?.trim() || null;
  const targetCountry = target.country?.trim() || null;
  const mine = viewerCountry?.trim().toLowerCase();
  if (mine && targetCountry && targetCountry.toLowerCase() !== mine) {
    return targetCountry;
  }
  return targetCity ?? targetCountry;
}
