/**
 * Curated destinations for the Weekly Pass "Region hop" perk:
 * browse another city's nearby map without sharing GPS.
 */
export interface HopRegion {
  id: string;
  label: string;
  country: string;
  lat: number;
  lng: number;
}

export const HOP_REGIONS: readonly HopRegion[] = [
  { id: "mumbai", label: "Mumbai", country: "India", lat: 19.076, lng: 72.8777 },
  { id: "delhi", label: "Delhi", country: "India", lat: 28.6139, lng: 77.209 },
  { id: "bengaluru", label: "Bengaluru", country: "India", lat: 12.9716, lng: 77.5946 },
  { id: "london", label: "London", country: "United Kingdom", lat: 51.5074, lng: -0.1278 },
  { id: "berlin", label: "Berlin", country: "Germany", lat: 52.52, lng: 13.405 },
  { id: "paris", label: "Paris", country: "France", lat: 48.8566, lng: 2.3522 },
  { id: "new-york", label: "New York", country: "United States", lat: 40.7128, lng: -74.006 },
  { id: "los-angeles", label: "Los Angeles", country: "United States", lat: 34.0522, lng: -118.2437 },
  { id: "toronto", label: "Toronto", country: "Canada", lat: 43.6532, lng: -79.3832 },
  { id: "mexico-city", label: "Mexico City", country: "Mexico", lat: 19.4326, lng: -99.1332 },
  { id: "sao-paulo", label: "São Paulo", country: "Brazil", lat: -23.5505, lng: -46.6333 },
  { id: "lagos", label: "Lagos", country: "Nigeria", lat: 6.5244, lng: 3.3792 },
  { id: "dubai", label: "Dubai", country: "UAE", lat: 25.2048, lng: 55.2708 },
  { id: "singapore", label: "Singapore", country: "Singapore", lat: 1.3521, lng: 103.8198 },
  { id: "tokyo", label: "Tokyo", country: "Japan", lat: 35.6762, lng: 139.6503 },
  { id: "sydney", label: "Sydney", country: "Australia", lat: -33.8688, lng: 151.2093 },
];
