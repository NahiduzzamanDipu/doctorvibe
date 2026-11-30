"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pill, Plus, Search, Star } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Spinner, Tabs } from "@/components/ui";
import { ApiError, errorMessage, get, post } from "@/lib/api";
import { useDebounced } from "@/lib/session";
import type { Medicine } from "@/lib/types";

export default function MedicineLibrary() {
  const toast = useToast();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"search" | "favorites" | "custom">("search");
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q.trim(), 200);
  const res = useQuery({ queryKey: ["med-search", dq, "lib"], queryFn: () => get<{ results: Medicine[] }>("/medicines/search/", { q: dq, limit: 40 }), enabled: dq.length >= 2 });
  const quick = useQuery({ queryKey: ["med-quick"], queryFn: () => get<{ favorites: Medicine[]; recent: Medicine[] }>("/medicines/quick/") });
  const custom = useQuery({ queryKey: ["med-custom"], queryFn: () => get<Medicine[]>("/medicines/custom/"), enabled: tab === "custom" });

  const fav = async (m: Medicine) => {
    try {
      await post(`/medicines/${m.id}/favorite/`, { favorite: !m.is_favorite });
      qc.invalidateQueries({ queryKey: ["med-quick"] });
      qc.invalidateQueries({ queryKey: ["med-search"] });
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const list = tab === "search" ? res.data?.results : tab === "favorites" ? quick.data?.favorites : custom.data;

  return (
    <div>
      <PageHeader title="Medicine library" sub="Search the catalogue by brand, generic, company, strength, form or drug group." actions={<Button variant="secondary" onClick={() => setAdding(true)}><Plus className="size-4" /> My medicine</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "search", label: "Search" }, { id: "favorites", label: "Favourites" }, { id: "custom", label: "My medicines" }]} />
      <Card className="mt-4">
        {tab === "search" && (
          <div className="border-b border-line p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Napa, Paracetamol, NSAID, Omeprazole 20, Tab Azithro" className="h-11 pl-10" aria-label="Search medicines" />
            </div>
          </div>
        )}
        {tab === "search" && dq.length < 2 ? (
          <EmptyState icon={<Pill className="size-5" />} title="Start typing to search" body="Catalogue entries marked “unverified” have not yet been checked against an official source." />
        ) : (tab === "search" ? res.isLoading : tab === "custom" ? custom.isLoading : quick.isLoading) ? <Spinner /> : !list?.length ? (
          <EmptyState title={tab === "search" ? "No medicines found" : tab === "favorites" ? "No favourites yet" : "No private medicines"} body={tab === "search" ? "Try the generic name or fewer words." : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.form_abbr && <span className="font-normal text-muted">{m.form_abbr} </span>}{m.brand_name} <span className="font-medium text-ink-2">{m.strength}</span></p>
                  <p className="text-sm text-muted">{m.generic || "—"} · {m.dosage_form || "—"} · {m.manufacturer || "—"}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {m.groups.map((g) => <Badge key={g} tone="brand">{g}</Badge>)}
                    {m.data_quality !== "verified" && <Badge tone="warning">{m.data_quality}</Badge>}
                    {m.is_custom && <Badge>My medicine</Badge>}
                  </div>
                </div>
                {!m.is_custom && (
                  <button onClick={() => fav(m)} aria-label={m.is_favorite ? "Remove favourite" : "Add favourite"} className="grid size-10 place-items-center rounded-lg hover:bg-sunken">
                    <Star className={m.is_favorite ? "size-5 fill-warning text-warning" : "size-5 text-muted"} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a private medicine">
        <CustomForm onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ["med-custom"] }); setTab("custom"); }} />
      </Dialog>
    </div>
  );
}

function CustomForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ brand_name: "", generic: "", strength: "", dosage_form: "", manufacturer: "" });
  const [err, setErr] = useState<ApiError | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await post("/medicines/custom/", f);
      toast("success", "Medicine added to your private list");
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
    }
  };
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <p className="text-sm text-muted sm:col-span-2">Visible only to you. Use for items missing from the catalogue; they print exactly as entered.</p>
      {(["brand_name", "generic", "strength", "dosage_form", "manufacturer"] as const).map((k) => (
        <Field key={k} label={k.replace("_", " ").replace(/^./, (c) => c.toUpperCase())} error={err?.fieldError(k)} required={k === "brand_name"}>
          {(id) => <Input id={id} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
        </Field>
      ))}
      <div className="sm:col-span-2"><Button type="submit" disabled={!f.brand_name.trim()}>Add medicine</Button></div>
    </form>
  );
}
