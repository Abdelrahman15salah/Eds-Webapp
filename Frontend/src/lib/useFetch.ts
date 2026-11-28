"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import { FRESH_MS, remember, remembered } from "./fetchCache";

type State<T> = { path: string | null; data?: T; error?: Error };

// Loads a GET endpoint and keeps the answer. Pass null to wait.
// Coming back to a page shows what was loaded last time at once and refreshes it quietly; an answer under a few seconds old is
// not asked for again. reload() always asks the server and keeps showing the old data meanwhile.
export function useFetch<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ path: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    const hit = remembered<T>(path);
    if (tick === 0 && hit && Date.now() - hit.at < FRESH_MS) {
      // Fresh enough: no request. The page keeps its own copy, so a change made elsewhere meanwhile (which empties the memory) cannot leave it empty.
      Promise.resolve(hit.data as T).then((data) => alive && setState({ path, data }));
      return () => {
        alive = false;
      };
    }
    api
      .get<T>(path)
      .then((data) => {
        remember(path, data);
        if (alive) setState({ path, data });
      })
      .catch((error: Error) => alive && setState({ path, error }));
    return () => {
      alive = false;
    };
  }, [path, tick]);

  const current = state.path === path;
  const cached = path ? (remembered<T>(path)?.data as T | undefined) : undefined;
  const data = current && state.data !== undefined ? state.data : cached;
  const error = current ? state.error : undefined;
  return { data, error, loading: path !== null && data === undefined && !error, reload: () => setTick((t) => t + 1) };
}
