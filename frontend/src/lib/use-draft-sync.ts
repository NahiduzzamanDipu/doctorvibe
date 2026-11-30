"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, get, put } from "./api";
import { isUnreachable } from "./session";
import { draftStore } from "./draftStore";
import { draftFromServer, draftPayload } from "./rx";
import type { DraftData, Paginated, Prescription } from "./types";

export type SyncStatus = "loading" | "saving" | "saved" | "local" | "offline" | "error" | "conflict" | "missing" | "finalized";

/** Autosave engine: every edit is written to IndexedDB immediately, then synced to the server.
 *  The server is the only authority that can finalize; nothing here ever finalizes. */
export function useDraftSync(clientId: string) {
  const [data, setData] = useState<DraftData | null>(null);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [message, setMessage] = useState("");
  const [server, setServer] = useState<Prescription | null>(null);
  const [conflict, setConflict] = useState<Prescription | null>(null);
  const [patientName, setPatientName] = useState("");
  const base = useRef<number | null>(null);
  const edits = useRef(0);
  const inflight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<DraftData | null>(null);
  const dirty = useRef(false);
  const nameRef = useRef("");
  const syncRef = useRef<() => Promise<void>>(async () => {});
  const setName = (n: string) => {
    nameRef.current = n;
    setPatientName(n);
  };

  const persistLocal = useCallback(
    (d: DraftData, isDirty: boolean, serverId?: string) =>
      draftStore.put({ clientId, data: d, baseVersion: base.current, dirty: isDirty, patientName: nameRef.current, updatedAt: Date.now(), serverId }).catch(() => {}),
    [clientId],
  );

  const sync = useCallback(async () => {
    const d = latest.current;
    if (!d || inflight.current || !dirty.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }
    inflight.current = true;
    const sentAt = edits.current;
    setStatus("saving");
    try {
      const rx = await put<Prescription>(`/prescriptions/drafts/${clientId}/`, draftPayload(d, base.current));
      base.current = rx.version;
      setServer(rx);
      if (edits.current === sentAt) {
        dirty.current = false;
        setStatus("saved");
        setMessage("");
      }
      await persistLocal(latest.current!, dirty.current, rx.id);
    } catch (e) {
      if (e instanceof ApiError) {
        if (isUnreachable(e)) {
          setStatus("offline");
        } else if (e.status === 409 && (e.data as { server?: Prescription })?.server) {
          setConflict((e.data as { server: Prescription }).server);
          setStatus("conflict");
        } else if (e.status === 409) {
          setStatus("finalized");
        } else {
          setStatus("error");
          setMessage(e.message + (e.fields ? ` ${Object.entries(e.fields).map(([k, v]) => `${k}: ${Array.isArray(v) ? v[0] : JSON.stringify(v)}`).join("; ")}` : ""));
        }
      } else {
        setStatus("error");
        setMessage("Could not save to the server. Your draft is safe on this device.");
      }
    } finally {
      inflight.current = false;
      if (dirty.current && edits.current !== sentAt) {
        clearTimeout(timer.current);
        timer.current = setTimeout(sync, 800);
      }
    }
  }, [clientId, persistLocal]);
  syncRef.current = sync;

  // Load: local IndexedDB copy first, then reconcile with the server.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = await draftStore.get(clientId).catch(() => undefined);
      if (local) setName(local.patientName);
      let srv: Prescription | null = null;
      let offline = false;
      try {
        const list = await get<Paginated<{ id: string }>>("/prescriptions/", { client_id: clientId });
        if (list.results[0]) srv = await get<Prescription>(`/prescriptions/${list.results[0].id}/`);
      } catch (e) {
        offline = isUnreachable(e);
      }
      if (cancelled) return;
      if (srv && srv.status !== "draft") {
        setServer(srv);
        setStatus("finalized");
        draftStore.remove(clientId).catch(() => {});
        return;
      }
      if (srv) {
        setServer(srv);
        setName(srv.patient.name);
      }
      if (local && (local.dirty || !srv)) {
        base.current = srv ? local.baseVersion : null;
        latest.current = local.data;
        dirty.current = true;
        setData(local.data);
        setStatus(offline ? "offline" : "local");
        if (!offline) setTimeout(() => syncRef.current(), 50);
      } else if (srv) {
        const d = draftFromServer(srv);
        base.current = srv.version;
        latest.current = d;
        setData(d);
        setStatus("saved");
        draftStore.put({ clientId, data: d, baseVersion: srv.version, dirty: false, patientName: srv.patient.name, updatedAt: Date.now(), serverId: srv.id }).catch(() => {});
      } else {
        setStatus(offline ? "offline" : "missing");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  useEffect(() => {
    const on = () => dirty.current && sync();
    const off = () => dirty.current && setStatus("offline");
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [sync]);

  const update = useCallback(
    (fn: (d: DraftData) => DraftData) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        latest.current = next;
        edits.current += 1;
        dirty.current = true;
        persistLocal(next, true, server?.id);
        return next;
      });
      setStatus((s) => (s === "conflict" ? s : navigator.onLine ? "local" : "offline"));
      clearTimeout(timer.current);
      timer.current = setTimeout(sync, 1200);
    },
    [persistLocal, sync, server?.id],
  );

  const resolveConflict = useCallback(
    (keep: "mine" | "theirs") => {
      if (!conflict) return;
      base.current = conflict.version;
      if (keep === "theirs") {
        const d = draftFromServer(conflict);
        latest.current = d;
        setData(d);
        dirty.current = false;
        setServer(conflict);
        setStatus("saved");
        persistLocal(d, false, conflict.id);
      } else {
        dirty.current = true;
        setStatus("local");
        setTimeout(sync, 10);
      }
      setConflict(null);
    },
    [conflict, persistLocal, sync],
  );

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    await sync();
  }, [sync]);

  return {
    data,
    update,
    status,
    message,
    server,
    conflict,
    resolveConflict,
    flush,
    version: base.current,
    isDirty: () => dirty.current,
    patientName,
  };
}
