"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, MapPin, Phone, Plus, Star } from "lucide-react";
import { useState } from "react";
import { ChamberForm } from "@/components/chamber-form";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, PageHeader, SkeletonRows } from "@/components/ui";
import { del, errorMessage, get, post } from "@/lib/api";
import { WEEKDAYS, fmtBDT, fmtTime } from "@/lib/format";
import type { Chamber } from "@/lib/types";

export default function ChambersPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["chambers"], queryFn: () => get<Chamber[]>("/chambers/") });
  const [editing, setEditing] = useState<Chamber | "new" | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["chambers"] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };
  const makeDefault = async (c: Chamber) => {
    await post(`/chambers/${c.id}/make_default/`).catch((e) => toast("error", errorMessage(e)));
    refresh();
  };
  const remove = async (c: Chamber) => {
    if (!confirm(`Remove ${c.name}? Chambers with appointment history are deactivated, not deleted.`)) return;
    await del(`/chambers/${c.id}/`).catch((e) => toast("error", errorMessage(e)));
    refresh();
  };
  return (
    <div>
      <PageHeader title="Chambers" sub="Workplaces where you see patients. The default chamber prints on new prescriptions." actions={<Button onClick={() => setEditing("new")}><Plus className="size-4" /> Add chamber</Button>} />
      {q.isLoading ? <Card><SkeletonRows /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : !q.data?.length ? (
        <Card><EmptyState icon={<Building2 className="size-5" />} title="No chambers yet" body="Add the chamber or hospital where you practise." action={<Button onClick={() => setEditing("new")}>Add chamber</Button>} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.map((c) => (
            <Card key={c.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs capitalize text-muted">{c.kind}{!c.is_active && " · inactive"}</p>
                </div>
                {c.is_default ? <Badge tone="brand"><Star className="size-3" /> Default</Badge> : <Button size="sm" variant="ghost" onClick={() => makeDefault(c)}>Make default</Button>}
              </div>
              <div className="mt-3 space-y-1 text-sm text-ink-2">
                {c.address && <p className="flex gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-muted" /> {c.address}</p>}
                {c.phone && <p className="flex gap-2"><Phone className="mt-0.5 size-4 shrink-0 text-muted" /> {c.phone}</p>}
                <p className="text-muted">Fee {fmtBDT(c.consultation_fee)} · follow-up {fmtBDT(c.follow_up_fee)}</p>
              </div>
              <div className="mt-3 flex-1 rounded-xl bg-sunken p-3 text-sm">
                {c.schedules.length ? c.schedules.map((s, i) => (
                  <p key={i} className="tabular flex justify-between"><span>{WEEKDAYS[s.weekday]}</span><span>{fmtTime(s.start_time)} – {fmtTime(s.end_time)}</span></p>
                )) : <p className="text-muted">No weekly hours set.</p>}
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(c)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => remove(c)}>Remove</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Add chamber" : "Edit chamber"} wide>
        {editing && <ChamberForm chamber={editing === "new" ? undefined : editing} onSaved={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />}
      </Dialog>
    </div>
  );
}
