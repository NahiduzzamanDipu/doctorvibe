"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, PageHeader, Spinner, Textarea } from "@/components/ui";
import { api, errorMessage, get } from "@/lib/api";

type Page = { id?: string; slug: string; title: string; body: string; is_published: boolean };

export default function ContentAdmin() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-content"], queryFn: () => get<Page[]>("/admin/content/") });
  const [edit, setEdit] = useState<Page | null>(null);
  const save = async () => {
    try {
      await api(edit!.id ? `/admin/content/${edit!.id}/` : "/admin/content/", { method: edit!.id ? "PATCH" : "POST", body: edit });
      setEdit(null);
      q.refetch();
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  return (
    <div>
      <PageHeader title="Content pages" sub="Use slugs “terms” and “privacy” for the legal pages linked at sign-up. Have them reviewed by a lawyer before publishing." actions={<Button onClick={() => setEdit({ slug: "", title: "", body: "", is_published: false })}>New page</Button>} />
      <Card>
        {q.isLoading ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {q.data?.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-5 py-3">
                <span><b>{p.title}</b> <span className="text-sm text-muted">/{p.slug}</span> {p.is_published ? <Badge tone="success">Published</Badge> : <Badge>Draft</Badge>}</span>
                <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>
              </li>
            ))}
            {!q.data?.length && <li className="px-5 py-6 text-center text-sm text-muted">No pages yet.</li>}
          </ul>
        )}
      </Card>
      <Dialog open={!!edit} onClose={() => setEdit(null)} title="Content page" wide footer={<Button onClick={save}>Save</Button>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Slug">{(id) => <Input id={id} value={edit.slug} onChange={(e) => setEdit({ ...edit, slug: e.target.value })} />}</Field>
            <Field label="Title">{(id) => <Input id={id} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />}</Field>
            <Field label="Body (plain text, paragraphs separated by blank lines)">{(id) => <Textarea id={id} className="min-h-64" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />}</Field>
            <Checkbox checked={edit.is_published} onChange={(e) => setEdit({ ...edit, is_published: e.target.checked })} label="Published" />
          </div>
        )}
      </Dialog>
    </div>
  );
}
