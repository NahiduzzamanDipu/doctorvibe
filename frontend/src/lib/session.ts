"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError, get, post } from "./api";
import type { Me } from "./types";

const ME_CACHE = "dv-me-cache";

/** True when the server could not be reached (offline, proxy/backend down). */
export function isUnreachable(e: unknown) {
  return e instanceof ApiError && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504 || e.status === 500);
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const me = await get<Me>("/auth/me/");
        try {
          localStorage.setItem(ME_CACHE, JSON.stringify(me));
        } catch {}
        return me;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          try {
            localStorage.removeItem(ME_CACHE);
          } catch {}
          return null;
        }
        // Server unreachable: keep working from the last known session so local drafts stay usable.
        if (isUnreachable(e)) {
          try {
            const cached = localStorage.getItem(ME_CACHE);
            if (cached) return { ...(JSON.parse(cached) as Me), offline: true } as Me;
          } catch {}
        }
        throw e;
      }
    },
    staleTime: 60_000,
    retry: (n, e) => !isUnreachable(e) && n < 1,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    await post("/auth/logout/").catch(() => {});
    try {
      localStorage.removeItem("dv-me-cache");
    } catch {}
    qc.clear();
    window.location.href = "/login";
  };
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
