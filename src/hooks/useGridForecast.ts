import { useEffect, useRef, useState } from "react";
import { fetchGridForecast } from "../api/openMeteo";
import { gridForBounds, stepForZoom } from "../utils/grid";
import type { Bounds } from "../utils/grid";
import type { HourlyForecast } from "../types";

export interface GridCell {
  lat: number;
  lon: number;
  hourly: HourlyForecast;
}

export interface GridState {
  cells: GridCell[];
  loading: boolean;
  error: string | null;
  step: number;
  baseTime: string[]; // shared time array (cells aligned by Open-Meteo for same forecast_days)
}

const EMPTY: GridState = { cells: [], loading: false, error: null, step: 0, baseTime: [] };

export function useGridForecast(
  bounds: Bounds | null,
  zoom: number,
  enabled: boolean,
): GridState {
  const [state, setState] = useState<GridState>(EMPTY);
  const reqIdRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || !bounds) return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      const step = stepForZoom(zoom);
      const points = gridForBounds(bounds, step, 150);
      const reqId = ++reqIdRef.current;
      setState((s) => ({ ...s, loading: true, error: null, step }));
      fetchGridForecast(points, 7)
        .then((cells) => {
          if (reqId !== reqIdRef.current) return;
          setState({
            cells,
            loading: false,
            error: null,
            step,
            baseTime: cells[0]?.hourly.time ?? [],
          });
        })
        .catch((e) => {
          if (reqId !== reqIdRef.current) return;
          setState({ cells: [], loading: false, error: String(e), step, baseTime: [] });
        });
    }, 350);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [bounds?.south, bounds?.north, bounds?.west, bounds?.east, zoom, enabled]);

  return state;
}
