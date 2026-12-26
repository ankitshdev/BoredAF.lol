"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import type { NearbyUser } from "@/lib/types";
import { StatusDot } from "@/components/ui";
import { avatarSvg } from "@/lib/avatar";
import { Avatar } from "@/components/avatar";
import { formatDistance } from "@/lib/format";

export function zoomForRadius(radiusM: number): number {
  if (radiusM <= 3000) return 12;
  if (radiusM <= 10000) return 11;
  if (radiusM <= 20000) return 10.2;
  if (radiusM <= 50000) return 9.5;
  return 8.4;
}

const LOCAL_PITCH = 24;
const LOCAL_BEARING = -10;

/**
 * Warm, illustrated basemap built on OpenFreeMap vector tiles
 * (free, no API key, OpenStreetMap data). Styled to match the
 * cream paper + ink + coral UI instead of a stock map theme.
 */
const OPENFREEMAP_TILES = "https://tiles.openfreemap.org/planet";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

const ROAD_CASING = "#efd3b8";
const ROAD_FILL = "#fffdf8";
const ROAD_MAJOR_CASING = "#f0b48e";
const ROAD_MAJOR_FILL = "#ffd9b0";
const ROAD_SECONDARY_CASING = "#eccaa8";
const ROAD_SECONDARY_FILL = "#fff1d1";
const INK = "#201a2b";
const INK_SOFT = "#625a72";
const LABEL_HALO = "#fff7ec";
/** Prefer English place names for consistent map labels. */
const ENGLISH_NAME: ExpressionSpecification = [
  "coalesce",
  ["get", "name:en"],
  ["get", "name_en"],
  ["get", "name:latin"],
  ["get", "name"],
];

const MAP_STYLE: StyleSpecification = {
  version: 8,
  name: "nearby-warm",
  glyphs: GLYPHS,
  sources: {
    openmaptiles: {
      type: "vector",
      url: OPENFREEMAP_TILES,
      attribution:
        '&copy; <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#fff7ec" },
    },
    {
      id: "landcover-wood",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", ["get", "class"], "wood"],
      paint: { "fill-color": "#bfe6b8", "fill-opacity": 0.65 },
    },
    {
      id: "landcover-grass",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["in", ["get", "class"], ["literal", ["grass", "farmland", "wetland"]]],
      paint: { "fill-color": "#d8f0c4", "fill-opacity": 0.55 },
    },
    {
      id: "landcover-sand",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", ["get", "class"], "sand"],
      paint: { "fill-color": "#ffe9a8", "fill-opacity": 0.8 },
    },
    {
      id: "landuse-residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["==", ["get", "class"], "residential"],
      paint: { "fill-color": "#ffeedd", "fill-opacity": 0.4 },
    },
    {
      id: "landuse-school-hospital",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", ["get", "class"], ["literal", ["school", "hospital", "cemetery"]]],
      paint: { "fill-color": "#e7dcff", "fill-opacity": 0.55 },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      filter: ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false],
      paint: { "fill-color": "#c9edc0", "fill-opacity": 0.8 },
    },
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": "#9bd7ff" },
    },
    {
      id: "water-outline",
      type: "line",
      source: "openmaptiles",
      "source-layer": "water",
      minzoom: 8,
      paint: { "line-color": "#5fb8ec", "line-width": 1 },
    },
    {
      id: "waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      minzoom: 9,
      paint: {
        "line-color": "#7cc7f2",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 16, 3],
      },
    },
    {
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13.5,
      paint: {
        "fill-color": "#ffd9b8",
        "fill-outline-color": "#eda777",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 15, 0.85],
      },
    },
    {
      id: "road-minor-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 12,
      filter: [
        "in",
        ["get", "class"],
        ["literal", ["minor", "service", "track", "path"]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_CASING,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.8, 16, 5],
      },
    },
    {
      id: "road-minor",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 12,
      filter: [
        "in",
        ["get", "class"],
        ["literal", ["minor", "service", "track"]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_FILL,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 16, 3.5],
      },
    },
    {
      id: "road-path",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 13,
      filter: ["==", ["get", "class"], "path"],
      paint: {
        "line-color": "#c9a27c",
        "line-width": 1,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: "road-secondary-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 9,
      filter: [
        "in",
        ["get", "class"],
        ["literal", ["secondary", "tertiary"]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_SECONDARY_CASING,
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 16, 6],
      },
    },
    {
      id: "road-secondary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 9,
      filter: [
        "in",
        ["get", "class"],
        ["literal", ["secondary", "tertiary"]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_SECONDARY_FILL,
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 16, 4],
      },
    },
    {
      id: "road-primary-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 6,
      filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_MAJOR_CASING,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.2, 16, 7.5],
      },
    },
    {
      id: "road-primary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 6,
      filter: [
        "in",
        ["get", "class"],
        ["literal", ["motorway", "trunk", "primary"]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ROAD_MAJOR_FILL,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.6, 16, 5.5],
      },
    },
    {
      id: "road-rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 10,
      filter: ["==", ["get", "class"], "rail"],
      paint: {
        "line-color": "#b9a8c9",
        "line-width": 1.2,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "place-country",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      maxzoom: 6,
      filter: ["==", ["get", "class"], "country"],
      layout: {
        "text-field": ENGLISH_NAME,
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 0.5, 9, 2, 11, 5, 14],
        "text-max-width": 8,
        "text-letter-spacing": 0.04,
      },
      paint: {
        "text-color": INK,
        "text-halo-color": LABEL_HALO,
        "text-halo-width": 1.5,
      },
    },
    {
      id: "place-city",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 4,
      filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
      layout: {
        "text-field": ENGLISH_NAME,
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 12, 16],
        "text-max-width": 8,
      },
      paint: {
        "text-color": INK,
        "text-halo-color": LABEL_HALO,
        "text-halo-width": 2,
      },
    },
    {
      id: "place-neighbourhood",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 11.5,
      filter: ["in", ["get", "class"], ["literal", ["suburb", "quarter", "neighbourhood", "village", "hamlet"]]],
      layout: {
        "text-field": ENGLISH_NAME,
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 11.5, 9.5, 15, 12],
        "text-max-width": 8,
        // Thin out dense area labels (e.g. numbered city sectors).
        "text-padding": 14,
      },
      paint: {
        "text-color": INK_SOFT,
        "text-opacity": 0.75,
        "text-halo-color": LABEL_HALO,
        "text-halo-width": 1.8,
      },
    },
  ],
};

interface CircleFeature {
  type: "Feature";
  properties: Record<string, never>;
  geometry: {
    type: "Polygon";
    coordinates: [number, number][][];
  };
}

function circlePolygon(
  lat: number,
  lng: number,
  radiusM: number,
  steps = 96
): CircleFeature {
  const earthRadius = 6371008.8;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const d = radiusM / earthRadius;
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(
      Math.sin(latRad) * Math.cos(d) +
        Math.cos(latRad) * Math.sin(d) * Math.cos(bearing)
    );
    const lng2 =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(latRad),
        Math.cos(d) - Math.sin(latRad) * Math.sin(lat2)
      );
    ring.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }
  ring.push(ring[0]);
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [ring] },
  };
}

function hashCode(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** A rendered marker plus where it truly sits, for collision layout. */
interface PinEntry {
  marker: MapLibreMarker;
  el: HTMLElement;
  lng: number;
  lat: number;
}

/** Axis-aligned screen-space box used by the overlap relaxer. */
interface CollisionBox {
  x: number;
  y: number;
  origX: number;
  origY: number;
  hw: number; // half width
  top: number; // top edge relative to center (negative)
  bottom: number; // bottom edge relative to center (positive)
  weight: number; // higher = stays closer to the true position
  seed: number; // deterministic tie-breaker
  apply: (dx: number, dy: number) => void;
}

/** Avatar pin with a nickname + approximate-distance label. */
function createUserPin(
  user: NearbyUser,
  selected: boolean,
  onSelect: (user: NearbyUser) => void
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "nearby-pin" +
    (user.has_pass ? " nearby-pin--pass" : "") +
    (selected ? " nearby-pin--selected" : "");
  btn.dataset.pinColor = user.pin_color ?? "classic";
  btn.style.setProperty("--pin-delay", `-${hashCode(user.user_id) % 3200}ms`);
  btn.setAttribute(
    "aria-label",
    `${user.nickname}${user.has_pass ? " (Weekly Pass)" : ""}, about ${formatDistance(user.distance_m)} away, ${user.available ? "free" : "in a chat"}`
  );

  const label = document.createElement("span");
  label.className = "nearby-pin__label";
  const name = document.createElement("span");
  name.className = "nearby-pin__name";
  name.textContent = user.nickname;
  const dist = document.createElement("span");
  dist.className = "nearby-pin__dist";
  dist.textContent = `· ~${formatDistance(user.distance_m)}`;
  if (user.has_pass) {
    const pass = document.createElement("span");
    pass.className = "nearby-pin__pass";
    pass.textContent = "★";
    pass.title = "Weekly Pass";
    label.append(name, dist, pass);
  } else {
    label.append(name, dist);
  }

  const avatar = document.createElement("span");
  avatar.className = "nearby-pin__avatar";
  avatar.innerHTML = avatarSvg(user.user_id, user.avatar_frame ?? "none");

  const dot = document.createElement("span");
  dot.className =
    "nearby-pin__status" + (user.available ? "" : " nearby-pin__status--busy");

  btn.append(label, avatar, dot);
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    onSelect(user);
  });
  return btn;
}

function createMePin(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "nearby-pin nearby-pin--me";
  const label = document.createElement("span");
  label.className = "nearby-pin__label";
  label.textContent = "You";
  el.append(label);
  return el;
}

/**
 * Renders the local discovery map. Marker positions are the
 * server's OBFUSCATED coordinates (~100-200 m of uncertainty) — the
 * exact GPS position of other users is never sent to the browser.
 */
export default function NearbyMap({
  center,
  radius,
  users,
  selectedId,
  hideMe = false,
  onSelect,
  onDeselect,
  recenterKey,
  onViewChange,
}: {
  center: { lat: number; lng: number };
  radius: number;
  users: NearbyUser[];
  selectedId: string | null;
  /** Region hop: the view centre is a browsed city, not "You". */
  hideMe?: boolean;
  onSelect: (user: NearbyUser) => void;
  onDeselect: () => void;
  recenterKey: number;
  /** Reports the map centre each time the view settles (Region hop). */
  onViewChange?: (center: { lat: number; lng: number }) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pinEntriesRef = useRef<PinEntry[]>([]);
  const meMarkerRef = useRef<MapLibreMarker | null>(null);

  const [mapReady, setMapReady] = useState(false);
  // No WebGL (old GPU, hardware acceleration off, locked-down PC) or a lost context.
  const [mapFailed, setMapFailed] = useState(false);

  const callbacksRef = useRef({ onSelect, onDeselect, onViewChange });
  const viewRef = useRef({ center, radius });
  useEffect(() => {
    callbacksRef.current = { onSelect, onDeselect, onViewChange };
  }, [onSelect, onDeselect, onViewChange]);
  useEffect(() => {
    viewRef.current = { center, radius };
  }, [center, radius]);

  /**
   * Keeps the "You" marker and the avatar pins from overlapping. Every
   * marker is projected to screen pixels, then overlapping bounding
   * boxes (avatar + name label) are relaxed apart and the markers are
   * re-anchored with a small screen-space offset. Positions are
   * approximate (~100-200 m) anyway, so nudging a pin a few dozen
   * pixels keeps every person readable and tappable.
   */
  const resolveCollisions = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const { center } = viewRef.current;

    const width = map.getContainer().clientWidth;
    const height = map.getContainer().clientHeight;
    // Generous off-screen margin so pins just outside the viewport
    // don't participate (and pins near the edge still settle cleanly).
    const isOnScreen = (box: { x: number; y: number; hw: number; top: number; bottom: number }) =>
      box.x + box.hw >= -80 &&
      box.x - box.hw <= width + 80 &&
      box.y + box.bottom >= -80 &&
      box.y + box.top <= height + 80;

    const boxes: CollisionBox[] = [];

    const meMarker = meMarkerRef.current;
    if (meMarker) {
      const projected = map.project([center.lng, center.lat]);
      const label = meMarker
        .getElement()
        .querySelector<HTMLElement>(".nearby-pin__label");
      const labelW = label ? label.offsetWidth + 8 : 44;
      const labelH = label ? label.offsetHeight : 20;
      boxes.push({
        x: projected.x,
        y: projected.y,
        origX: projected.x,
        origY: projected.y,
        hw: Math.max(32, labelW) / 2,
        top: -(14 + 9 + labelH + 4),
        bottom: 18,
        weight: 2.4, // "You" stays closest to the true position
        seed: 11,
        apply: (dx, dy) => meMarker.setOffset([dx, dy]),
      });
    }

    for (const entry of pinEntriesRef.current) {
      const projected = map.project([entry.lng, entry.lat]);
      const label = entry.el.querySelector<HTMLElement>(".nearby-pin__label");
      const labelW = label ? label.offsetWidth + 8 : 56;
      const labelH = label ? label.offsetHeight : 22;
      const box: CollisionBox = {
        x: projected.x,
        y: projected.y,
        origX: projected.x,
        origY: projected.y,
        hw: Math.max(54, labelW) / 2,
        top: -(24 + 12 + labelH + 4),
        bottom: 28,
        weight: 1,
        seed:
          hashCode(entry.el.getAttribute("aria-label") ?? "") % 991 ||
          hashCode(`${entry.lng}:${entry.lat}`) % 991,
        apply: (dx, dy) => entry.marker.setOffset([dx, dy]),
      };
      if (!isOnScreen(box)) continue;
      boxes.push(box);
    }

    // Relaxation: push overlapping boxes apart along the axis of least
    // penetration until stable (or the iteration cap is reached).
    // Sweep-and-prune along x (boxes sorted by left edge) keeps each
    // pass near-linear instead of checking every pair, which matters
    // when a busy area has dozens of pins.
    for (let iteration = 0; iteration < 64; iteration++) {
      let moved = false;
      const sorted = boxes
        .slice()
        .sort((a, b) => a.x - a.hw - (b.x - b.hw));
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          // Sorted by left edge: once b starts past a's right edge,
          // no later box can overlap a on this pass.
          if (b.x - b.hw >= a.x + a.hw) break;
          const dx = b.x - a.x;
          const overlapX = a.hw + b.hw - Math.abs(dx);
          if (overlapX <= 0) continue;
          const dy = b.y - a.y;
          const overlapY =
            Math.min(a.y + a.bottom, b.y + b.bottom) -
            Math.max(a.y + a.top, b.y + b.top);
          if (overlapY <= 0) continue;

          const total = a.weight + b.weight;
          if (overlapX < overlapY) {
            const sign =
              dx !== 0
                ? Math.sign(dx)
                : (a.seed + b.seed) % 2 === 0
                  ? 1
                  : -1;
            a.x -= overlapX * sign * (b.weight / total);
            b.x += overlapX * sign * (a.weight / total);
          } else {
            const sign =
              dy !== 0
                ? Math.sign(dy)
                : (a.seed * 7 + b.seed) % 2 === 0
                  ? 1
                  : -1;
            a.y -= overlapY * sign * (b.weight / total);
            b.y += overlapY * sign * (a.weight / total);
          }
          moved = true;
        }
      }
      if (!moved) break;
    }

    // Keep resolved pins clear of the UI chrome (top bar, bottom
    // strip / sheet) so every avatar and label stays tappable.
    const insetTop = 64;
    const insetBottom = 150;
    const insetSide = 10;
    for (const box of boxes) {
      box.x = Math.min(
        Math.max(box.x, insetSide + box.hw),
        width - insetSide - box.hw
      );
      box.y = Math.min(
        Math.max(box.y, insetTop - box.top),
        height - insetBottom - box.bottom
      );
    }

    for (const box of boxes) {
      box.apply(box.x - box.origX, box.y - box.origY);
    }
  }, []);

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // MapLibre v6 loads its worker relative to the bundled module URL,
    // which Turbopack rewrites. Point it at the copy we serve from /public.
    setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        style: MAP_STYLE,
        center: [viewRef.current.center.lng, viewRef.current.center.lat],
        zoom: zoomForRadius(viewRef.current.radius),
        pitch: LOCAL_PITCH,
        bearing: LOCAL_BEARING,
        minZoom: 0.5,
        maxZoom: 18,
        maxPitch: 60,
        attributionControl: false,
        dragRotate: true,
        pitchWithRotate: true,
      });
    } catch (error) {
      // MapLibre throws when it can't get a WebGL context; show the list instead of crashing.
      console.warn("Map failed to initialise", error);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off render, only on failure
      setMapFailed(true);
      return;
    }
    // Also fired (then restored) when MapLibre restarts its worker, so recover on restore.
    map.on("webglcontextlost", () => setMapFailed(true));
    map.on("webglcontextrestored", () => setMapFailed(false));
    map.addControl(
      new AttributionControl({ compact: true }),
      "bottom-right"
    );
    mapRef.current = map;

    map.on("load", () => {
      const { center: c, radius: r } = viewRef.current;
      map.addSource("radius", {
        type: "geojson",
        data: circlePolygon(c.lat, c.lng, r),
      });
      map.addLayer({
        id: "radius-fill",
        type: "fill",
        source: "radius",
        paint: { "fill-color": "#ff6a3d", "fill-opacity": 0.06 },
      });
      map.addLayer({
        id: "radius-line",
        type: "line",
        source: "radius",
        paint: {
          "line-color": "#ff6a3d",
          "line-width": 2,
          "line-dasharray": [2, 2],
        },
      });
      setMapReady(true);
    });

    map.on("click", () => callbacksRef.current.onDeselect());

    // Re-run the overlap layout whenever the view settles. Coalesce
    // rapid moveend/resize events into one rAF-scheduled pass so the
    // layout work never runs more than once per frame.
    let collisionRaf = 0;
    const scheduleResolve = () => {
      if (collisionRaf) return;
      collisionRaf = requestAnimationFrame(() => {
        collisionRaf = 0;
        resolveCollisions();
      });
    };
    map.on("moveend", scheduleResolve);
    map.on("moveend", () => {
      const c = map.getCenter();
      callbacksRef.current.onViewChange?.({ lat: c.lat, lng: c.lng });
    });
    map.on("resize", scheduleResolve);

    return () => {
      if (collisionRaf) cancelAnimationFrame(collisionRaf);
      pinEntriesRef.current.forEach((entry) => entry.marker.remove());
      pinEntriesRef.current = [];
      meMarkerRef.current?.remove();
      meMarkerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, [resolveCollisions]);

  // Keep the radius circle in sync.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const source = map.getSource("radius") as
      | GeoJSONSource
      | undefined;
    source?.setData(circlePolygon(center.lat, center.lng, radius));
  }, [mapReady, center.lat, center.lng, radius]);

  // Dev-only debugging handle for e2e inspection (tree-shaken in prod).
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const w = window as unknown as { __rtMapDebug?: unknown };
    w.__rtMapDebug = {
      resolveCollisions,
      pinCount: () => pinEntriesRef.current.length,
      hasMe: () => meMarkerRef.current !== null,
      center: () => viewRef.current.center,
      mapReady: () => mapReady,
      project: (lng: number, lat: number) => {
        const map = mapRef.current;
        return map ? map.project([lng, lat]) : null;
      },
      containerSize: () => {
        const r = containerRef.current?.getBoundingClientRect();
        return r ? { w: r.width, h: r.height } : null;
      },
      pinPoints: () =>
        pinEntriesRef.current.map((entry) => {
          const map = mapRef.current;
          const p = map ? map.project([entry.lng, entry.lat]) : null;
          const label = entry.el.querySelector<HTMLElement>(".nearby-pin__label");
          return {
            lng: entry.lng,
            lat: entry.lat,
            projected: p ? { x: p.x, y: p.y } : null,
            labelW: label?.offsetWidth ?? null,
            labelH: label?.offsetHeight ?? null,
            tf: entry.el.style.transform,
          };
        }),
    };
    return () => {
      delete w.__rtMapDebug;
    };
  }, [resolveCollisions, mapReady]);

  // Render avatar pins for everyone nearby.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    pinEntriesRef.current.forEach((entry) => entry.marker.remove());
    pinEntriesRef.current = [];
    meMarkerRef.current?.remove();
    meMarkerRef.current = null;

    if (!hideMe) {
      const me = createMePin();
      meMarkerRef.current = new MapLibreMarker({
        element: me,
        anchor: "center",
      })
        .setLngLat([center.lng, center.lat])
        .addTo(map);
    }

    users.forEach((user) => {
      const isSelected = selectedId === user.user_id;
      const el = createUserPin(user, isSelected, (picked) =>
        callbacksRef.current.onSelect(picked)
      );
      el.style.zIndex = isSelected ? "5" : "1";
      const marker = new MapLibreMarker({ element: el, anchor: "center" })
        .setLngLat([user.lng, user.lat])
        .addTo(map);
      pinEntriesRef.current.push({ marker, el, lng: user.lng, lat: user.lat });
    });

    // Spread apart anything that landed on top of "You" or each other.
    resolveCollisions();
  }, [
    mapReady,
    users,
    selectedId,
    center.lat,
    center.lng,
    hideMe,
    resolveCollisions,
  ]);

  // Radius changes and the recenter button fly back to the local view.
  const firstViewRef = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    if (firstViewRef.current) {
      firstViewRef.current = false;
      return;
    }
    map.flyTo({
      center: [center.lng, center.lat],
      zoom: zoomForRadius(radius),
      pitch: LOCAL_PITCH,
      bearing: LOCAL_BEARING,
      duration: 900,
      essential: true,
    });
  }, [recenterKey, radius, center.lat, center.lng, mapReady]);

  // Fly to a selected person, leaving room for the bottom sheet.
  const selectedUser = selectedId
    ? users.find((u) => u.user_id === selectedId) ?? null
    : null;
  const selectedLat = selectedUser?.lat ?? null;
  const selectedLng = selectedUser?.lng ?? null;

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    if (selectedLat === null || selectedLng === null) return;
    map.flyTo({
      center: [selectedLng, selectedLat],
      zoom: Math.max(map.getZoom(), zoomForRadius(viewRef.current.radius) + 0.7),
      pitch: 18,
      padding: { top: 0, bottom: 230, left: 0, right: 0 },
      duration: 850,
      essential: true,
    });
  }, [mapReady, selectedId, selectedLat, selectedLng]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="nearby-map h-full w-full" />
      {mapFailed && (
        <div className="absolute inset-0 z-10 overflow-y-auto bg-cream px-4 pb-56 pt-20">
          <div className="mx-auto max-w-md">
            <p role="status" className="font-display text-lg font-bold text-ink">
              The map can&apos;t load on this device
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              Your browser has graphics acceleration (WebGL) turned off or
              unavailable. Here&apos;s who&apos;s nearby instead.
            </p>
            <ul className="mt-4 space-y-2">
              {users.map((user) => (
                <li key={user.user_id}>
                  <button
                    type="button"
                    onClick={() => onSelect(user)}
                    aria-pressed={selectedId === user.user_id}
                    className={
                      "flex w-full items-center gap-3 rounded-2xl border-2 border-ink px-3 py-2 text-left shadow-sticker transition-all active:scale-[0.98] " +
                      (selectedId === user.user_id ? "bg-butter" : "bg-paper hover:bg-butter/50")
                    }
                  >
                    <Avatar
                      nickname={user.nickname}
                      seed={user.user_id}
                      frame={user.avatar_frame ?? "none"}
                    />
                    <span className="min-w-0 flex-1 truncate font-bold text-ink">
                      {user.nickname}
                      {user.has_pass && (
                        <span className="ml-1 text-coral" title="Weekly Pass">★</span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-ink-soft">
                      <StatusDot online={user.available} busy={!user.available} />
                      {user.available ? "" : "Busy · "}~{formatDistance(user.distance_m)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

