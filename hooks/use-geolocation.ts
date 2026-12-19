"use client";

import { useCallback, useRef, useState } from "react";

export interface Coords {
  lat: number;
  lng: number;
}

export type GeoStatus =
  | "idle" // never requested
  | "requesting" // browser permission prompt / locating
  | "granted"
  | "denied" // user (or browser) refused permission
  | "unavailable" // no geolocation support / not a secure context
  | "error"; // positioning failed (timeout etc.)

export interface GeoState {
  status: GeoStatus;
  coords: Coords | null;
  errorMessage: string | null;
}

const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 20_000,
  maximumAge: 60_000,
};

/**
 * Browser geolocation wrapper. The raw coordinates are used to
 * centre the map and are sent to the update_location()/nearby_users()
 * RPCs; they are never shared with other users (the server only
 * ever returns obfuscated positions).
 */
export function useGeolocation() {
  const [state, setState] = useState<GeoState>({
    status: "idle",
    coords: null,
    errorMessage: null,
  });
  const requestingRef = useRef(false);

  const request = useCallback(() => {
    if (requestingRef.current) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setState({
        status: "unavailable",
        coords: null,
        errorMessage: "Location is not supported by this browser.",
      });
      return;
    }
    // Browsers only expose geolocation in a secure context. Plain HTTP
    // (e.g. a local LAN address on a phone) silently fails otherwise.
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setState({
        status: "unavailable",
        coords: null,
        errorMessage:
          "Location needs a secure HTTPS connection. Open this site over HTTPS to use Nearby, or use Random Chat instead.",
      });
      return;
    }
    requestingRef.current = true;
    setState((s) => ({ ...s, status: "requesting", errorMessage: null }));

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          requestingRef.current = false;
          setState({
            status: "granted",
            coords: {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            },
            errorMessage: null,
          });
        },
        (error) => {
          requestingRef.current = false;
          if (error.code === error.PERMISSION_DENIED) {
            setState({
              status: "denied",
              coords: null,
              errorMessage:
                "Location permission is off for this site. Allow location in your browser, then try again.",
            });
          } else if (error.code === error.POSITION_UNAVAILABLE) {
            setState({
              status: "error",
              coords: null,
              errorMessage: "Your position could not be determined. Try again.",
            });
          } else {
            setState({
              status: "error",
              coords: null,
              errorMessage: "Locating you took too long. Try again.",
            });
          }
        },
        GEO_OPTIONS
      );
    } catch {
      // Some browsers throw synchronously if permission is blocked.
      requestingRef.current = false;
      setState({
        status: "error",
        coords: null,
        errorMessage: "Could not start location. Try again.",
      });
    }
  }, []);

  return { ...state, request };
}
