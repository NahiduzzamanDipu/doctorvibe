"use client";

import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Card, Input, PageHeader, Spinner, Tabs } from "@/components/ui";
import { del, errorMessage, get, patch, post } from "@/lib/api";

type Item = { id: string; name: string; medicine_count: number; description?: string; abbreviation?: string; aliases?: string };
const KINDS = [
  { id: "medicine-groups", label: "Groups", extra: "description" },
  { id: "generics", label: "Generics" },
  { id: "manufacturers", label: "Manufacturers" },
  { id: "dosage-forms", label: "Dosage forms", extra: "abbreviation" },
] as const;

export default function CatalogueLookups() {
  const toast = useToast();
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("medicine-groups");
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [extra, setExtra] = useState("");
  const list = useQuery({ queryKey: ["lookup", kind, q], queryFn: () => get<Item[]>(`/admin/${kind}/`, { q }) });
  const meta = KINDS.find((k) => k.id === kind)!;
  const extraKey = "extra" in meta ? meta.extra : undefined;

  const add = async () => {
    try {
      await post(`/admin/${kind}/`, { name, ...(extraKey ? { [extraKey]: extra } : {}) });
      setName("");
      setExtra("");
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const rename = async (it: Item) => {
    const n = prompt("New name", it.name);
    if (!n || n === it.name) return;
    try {
      await patch(`/admin/${kind}/${it.id}/`, { name: n });
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const remove = async (it: Item) => {
    if (!confirm(`Delete ${it.name}?`)) return;
    try {
      await del(`/admin/${kind}/${it.id}/`);
      list.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader title="Groups & lookups" sub="Group membership powers searches like “NSAID”. Renaming updates search for every linked medicine." />
      <Tabs value={kind} onChange={(v) => { setKind(v); setQ(""); }} tabs={KINDS.map((k) => ({ id: k.id, label: k.label }))} />
      <Card className="mt-4">
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" className="max-w-xs" aria-label="Filter" />
          <div className="ml-auto flex flex-wrap gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`New ${meta.label.toLowerCase().replace(/s$/, "")}`} className="w-56" aria-label="Name" />
            {extraKey && <Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={extraKey} className="w-40" aria-label={extraKey} />}
            <Button onClick={add} disabled={!name.trim()}>Add</Button>
          </div>
        </div>
        {list.isLoading ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {list.data?.map((it) => (
              <li key={it.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <button onClick={() => rename(it)} className="flex-1 text-left font-medium hover:text-brand">{it.name} {it.abbreviation && <span className="text-muted">({it.abbreviation})</span>}</button>
                <span className="text-xs text-muted">{it.medicine_count} medicines</span>
                <button onClick={() => remove(it)} disabled={it.medicine_count > 0} aria-label={`Delete ${it.name}`} className="text-muted hover:text-danger disabled:opacity-30"><Trash2 className="size-4" /></button>
              </li>
            ))}
            {!list.data?.length && <li className="px-5 py-6 text-center text-sm text-muted">Nothing here yet.</li>}
          </ul>
        )}
      </Card>
    </div>
  );
}
