/** Distances come from the server already rounded to 25 m and are approximate. */
export function formatDistance(meters: number): string {
  if (meters < 950) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
