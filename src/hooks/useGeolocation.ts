import { useCallback, useEffect, useState } from "react";

export interface GeoState {
  position: { lat: number; lon: number } | null;
  error: string | null;
  loading: boolean;
  refresh: () => void;
}

// One-shot geolocation. We avoid watchPosition because each position update
// would re-snap the map and trigger a fresh forecast fetch — burning Open-
// Meteo quota for what should be a cheap UI nicety. The locate button can
// call refresh() to ask again.
export function useGeolocation(autoRequest: boolean): GeoState {
  const [position, setPosition] = useState<{ lat: number; lon: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(autoRequest);

  const request = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setError("Geolocation not supported");
      setLoading(false);
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 10_000 },
    );
  }, []);

  useEffect(() => {
    if (autoRequest) request();
  }, [autoRequest, request]);

  return { position, error, loading, refresh: request };
}
