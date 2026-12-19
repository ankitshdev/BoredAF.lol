"use client";

import { useEffect, useState } from "react";
import {
  regionLabel,
  reverseGeocode,
  type GeoEntry,
  type RegionFields,
} from "@/lib/geo-label";
import { useAppState } from "@/components/providers";

/**
 * Renders a person's region label (country if abroad, else city; see
 * regionLabel) from their self-declared fields, or — when both are missing and we hold their
 * obfuscated nearby coordinates — a cached keyless reverse geocode.
 * Renders nothing when there is no label to show.
 */
export function PersonRegion({
  region,
  coords,
  className = "",
}: {
  region: RegionFields;
  coords?: { lat: number; lng: number } | null;
  className?: string;
}) {
  const { region: mine } = useAppState();
  const direct = regionLabel(region, mine.country);
  const [geocoded, setGeocoded] = useState<GeoEntry | null>(null);

  // Depend on the primitive coordinates, not the object identity, so a
  // parent re-render that passes a fresh object doesn't re-trigger the
  // lookup effect.
  const lat = typeof coords?.lat === "number" ? coords.lat : null;
  const lng = typeof coords?.lng === "number" ? coords.lng : null;

  useEffect(() => {
    if (direct || lat === null || lng === null) return;
    let cancelled = false;
    void reverseGeocode(lat, lng).then((geo) => {
      if (!cancelled) setGeocoded(geo);
    });
    return () => {
      cancelled = true;
    };
  }, [direct, lat, lng]);

  const label = direct ?? regionLabel(geocoded ?? {}, mine.country);
  if (!label) return null;
  return <span className={className}>{label}</span>;
}
