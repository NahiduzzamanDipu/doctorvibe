"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Logo } from "@/components/brand";
import { Spinner } from "@/components/ui";
import { ApiError, get } from "@/lib/api";
import { fmtDate } from "@/lib/format";

export default function LegalPage() {
  const { slug } = useParams<{ slug: string }>();
  const q = useQuery({
    queryKey: ["content", slug],
    queryFn: async () => {
      try {
        return await get<{ title: string; body: string; updated_at: string }>(`/public/content/${slug}/`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
  });
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Logo />
      {q.isLoading ? <Spinner /> : q.data ? (
        <article className="mt-8">
          <h1 className="text-3xl font-semibold tracking-tight">{q.data.title}</h1>
          <p className="mt-1 text-sm text-muted">Last updated {fmtDate(q.data.updated_at)}</p>
          <div className="mt-6 space-y-4 leading-relaxed text-ink-2">{q.data.body.split(/\n\s*\n/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}</div>
        </article>
      ) : (
        <div className="mt-8">
          <h1 className="text-2xl font-semibold">This page has not been published yet</h1>
          <p className="mt-2 text-muted">The platform administrator has not published this document. Please contact support before relying on it.</p>
        </div>
      )}
    </div>
  );
}
