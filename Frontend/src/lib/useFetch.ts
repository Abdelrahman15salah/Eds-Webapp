"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

type State<T> = { path: string | null; data?: T; error?: Error };

// Loads a GET endpoint and keeps the answer. Pass null to wait. reload() fetches again and keeps showing the old data meanwhile.
export function useFetch<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ path: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    api
      .get<T>(path)
      .then((data) => alive && setState({ path, data }))
      .catch((error: Error) => alive && setState({ path, error }));
    return () => {
      alive = false;
    };
  }, [path, tick]);

  const current = state.path === path;
  const data = current ? state.data : undefined;
  const error = current ? state.error : undefined;
  return { data, error, loading: path !== null && data === undefined && !error, reload: () => setTick((t) => t + 1) };
}
