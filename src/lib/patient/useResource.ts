"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { describeApiError } from "@/lib/api/patient";

/**
 * Minimal request lifecycle hook shared by every patient surface.
 *
 * Deliberately dependency-free: the repository has no data-fetching library and
 * the brief forbids adding one. It provides exactly what the four required
 * states need — loading, data, empty, error — plus stale-response protection,
 * abort on unmount, and a manual `reload`.
 *
 * There is no mock fallback. If the request fails, `data` stays `null` and
 * `error` is populated.
 */
export type ResourceState<T> = {
  data: T | null;
  error: { message: string; code?: string; status?: number; isSession: boolean } | null;
  loading: boolean;
  /** True only after a successful response — an error is never "empty". */
  loaded: boolean;
  reload: () => void;
};

export function useResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
): ResourceState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ResourceState<T>["error"]>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);

  // Only the newest request may write state.
  const requestId = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    let alive = true;

    setLoading(true);

    loaderRef
      .current(controller.signal)
      .then((value) => {
        if (!alive || id !== requestId.current) return;
        setData(value);
        setError(null);
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (!alive || id !== requestId.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(describeApiError(err));
        setLoaded(false);
      })
      .finally(() => {
        if (!alive || id !== requestId.current) return;
        setLoading(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  return { data, error, loading, loaded, reload };
}
