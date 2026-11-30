"use client";

import { useQuery } from "@tanstack/react-query";
import { LayoutTemplate, Trash2 } from "lucide-react";
import { useToast } from "@/components/providers";
import { Card, EmptyState, ErrorState, PageHeader, SkeletonRows } from "@/components/ui";
import { del, errorMessage, get } from "@/lib/api";
import type { RxItem } from "@/lib/types";

type Tpl = { id: string; name: string; diagnosis: string[]; items: RxItem[]; investigations: { name: string }[]; advice: string; use_count: number };

export default function TemplatesPage() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["rx-templates"], queryFn: () => get<Tpl[]>("/rx-templates/") });
  const remove = async (t: Tpl) => {
    if (!confirm(`Delete template “${t.name}”?`)) return;
    await del(`/rx-templates/${t.id}/`).catch((e) => toast("error", errorMessage(e)));
    q.refetch();
  };
  return (
    <div>
      <PageHeader title="Prescription templates" sub="Save a prescription as a template from the builder (Medicines › Templates). Templates are never applied automatically." />
      {q.isLoading ? <Card><SkeletonRows /></Card> : q.isError ? <Card><ErrorState error={q.error} /></Card> : !q.data?.length ? (
        <Card><EmptyState icon={<LayoutTemplate className="size-5" />} title="No templates yet" body="While writing a prescription, open Templates and choose “Save current prescription as template”." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.map((t) => (
            <Card key={t.id} className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold">{t.name}</p>
                  <p className="text-xs text-muted">Used {t.use_count} time{t.use_count === 1 ? "" : "s"}</p>
                </div>
                <button aria-label={`Delete ${t.name}`} onClick={() => remove(t)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-50 hover:text-danger"><Trash2 className="size-4" /></button>
              </div>
              {!!t.diagnosis.length && <p className="mt-2 text-sm"><b>Dx:</b> {t.diagnosis.join(", ")}</p>}
              <ol className="mt-2 space-y-1 text-sm text-ink-2">
                {t.items.map((i, n) => <li key={n}>{n + 1}. {i.medicine_name} <span className="text-muted">{[i.dose, i.frequency, i.duration].filter(Boolean).join(" · ")}</span></li>)}
              </ol>
              {!!t.investigations.length && <p className="mt-2 text-xs text-muted">Inv: {t.investigations.map((i) => i.name).join(", ")}</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
