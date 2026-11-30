"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Printer, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/providers";
import { DEFAULT_SECTIONS, RxSheet, SheetPreview, pageSize, type SheetData } from "@/components/rx-sheet";
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select, Spinner, Textarea, cx } from "@/components/ui";
import { ApiError, api, errorMessage, get } from "@/lib/api";
import { useMe } from "@/lib/session";
import type { Chamber, Design } from "@/lib/types";

const TEMPLATES: { id: string; name: string; hint: string; preset: Partial<Design> }[] = [
  { id: "minimal", name: "Minimal Clinical", hint: "Thin rule, lots of white space", preset: { primary_color: "#17201F", accent_color: "#3FB8A4", layout_columns: 2, density: "comfortable" } },
  { id: "modern", name: "Modern Professional", hint: "Colour band header", preset: { primary_color: "#0F5C5C", accent_color: "#3FB8A4", layout_columns: 2 } },
  { id: "classic", name: "Classic Medical", hint: "Centred header, double rule, serif", preset: { primary_color: "#1F3A5F", accent_color: "#8A6D3B", font_family: "Serif", layout_columns: 2 } },
  { id: "specialist", name: "Specialist Premium", hint: "Deep band, spacious", preset: { primary_color: "#183B56", accent_color: "#C59D5F", density: "spacious" } },
  { id: "compact", name: "Compact Chamber", hint: "Single column, dense — ideal for A5", preset: { page_size: "A5", layout_columns: 1, density: "compact", font_size_pt: "9.5" } },
  { id: "pediatric", name: "Pediatric Friendly", hint: "Soft colours", preset: { primary_color: "#2D6A8E", accent_color: "#F2A541" } },
  { id: "consultant", name: "Surgery / Consultant", hint: "Formal centred layout", preset: { primary_color: "#3B2F5C", accent_color: "#7D6BB3", font_family: "Serif" } },
  { id: "womens", name: "Women's Health", hint: "Warm palette", preset: { primary_color: "#8E3B5B", accent_color: "#E0A3B8" } },
  { id: "dental", name: "Dental", hint: "Clean rule header", preset: { primary_color: "#1E6F86", accent_color: "#6CC5D9" } },
  { id: "custom", name: "Custom Layout", hint: "Start from your own settings", preset: {} },
];

const SECTION_LABELS: Record<string, string> = {
  vitals: "Vitals", complaints: "Chief complaints", history: "History", examination: "Examination", diagnosis: "Diagnosis",
  differential: "Differential diagnosis", investigations: "Investigations", advice: "Advice", follow_up: "Follow-up", signature: "Signature",
};

const blank: Omit<Design, "id"> = {
  name: "My prescription", template: "modern", is_default: false, page_size: "A4", page_width_mm: null, page_height_mm: null, margins_mm: [12, 12, 12, 12],
  primary_color: "#0F5C5C", accent_color: "#3FB8A4", font_family: "Inter", font_size_pt: "10.5", density: "comfortable", layout_columns: 2, sections: {},
  header: {}, footer_text: "", show_qr: true, qr_position: "footer", show_signature: true, pad_mode: false, pad_offset_x_mm: 0, pad_offset_y_mm: 0,
  pad_header_height_mm: 40, pad_footer_height_mm: 20, has_logo: false, chamber: null,
};

export default function DesignStudio() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const designs = useQuery({ queryKey: ["designs"], queryFn: () => get<Design[]>("/prescription-designs/") });
  const chambers = useQuery({ queryKey: ["chambers"], queryFn: () => get<Chamber[]>("/chambers/") });
  const [selected, setSelected] = useState<string | "new" | null>(null);
  const [d, setD] = useState<Omit<Design, "id"> & { id?: string }>(blank);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (selected === null && designs.data) setSelected(designs.data.find((x) => x.is_default)?.id || designs.data[0]?.id || "new");
  }, [designs.data, selected]);
  useEffect(() => {
    if (selected === "new") setD({ ...blank, is_default: !designs.data?.length });
    else if (selected) {
      const found = designs.data?.find((x) => x.id === selected);
      if (found) setD(found);
    }
  }, [selected, designs.data]);

  const sample: SheetData | null = useMemo(() => {
    if (!me?.doctor) return null;
    const ch = chambers.data?.find((c) => c.id === (d.chamber || me.doctor!.default_chamber_id)) || chambers.data?.[0];
    return {
      rx_number: "RX-SAMPLE",
      visit_at: new Date().toISOString(),
      doctor_header: { name: me.doctor.full_name, qualifications: me.doctor.qualifications || me.doctor.primary_degree, specialty: me.doctor.specialty, designation: me.doctor.designation, workplace: "", bmdc_reg_no: me.doctor.bmdc_reg_no, is_verified: me.doctor.is_verified, chamber: ch ? { name: ch.name, address: ch.address, phone: ch.phone } : null },
      patient: { name: "Sample Patient", code: "P-00000", age: "34 y", gender: "Female" },
      bp_systolic: 120, bp_diastolic: 80, pulse: 78, temperature_f: "99.2", weight_kg: "58",
      chief_complaints: [{ text: "Fever", duration: "3 days" }, { text: "Sore throat", duration: "2 days" }],
      examination: "Throat congested",
      diagnosis: ["Acute pharyngitis (sample)"],
      investigations: [{ name: "CBC", note: "" }],
      items: [
        { medicine: null, medicine_name: "Tab. Sample-A 500 mg", generic_name: "Sample generic", dose: "1 tab", frequency: "1+1+1", duration: "5 days", quantity: "", route: "", timing: "after meal", instructions: "" },
        { medicine: null, medicine_name: "Cap. Sample-B 20 mg", generic_name: "Sample generic", dose: "1 cap", frequency: "1+0+1", duration: "14 days", quantity: "", route: "", timing: "before meal", instructions: "" },
      ],
      advice: "Warm saline gargle. পর্যাপ্ত পানি পান করবেন।",
      follow_up_date: null,
      follow_up_note: "After 7 days",
    };
  }, [me, chambers.data, d.chamber]);

  const set = <K extends keyof Design>(k: K, v: Design[K]) => setD((x) => ({ ...x, [k]: v }));
  const setMargin = (i: number, v: number) => setD((x) => { const m = [...x.margins_mm] as Design["margins_mm"]; m[i] = v; return { ...x, margins_mm: m }; });
  const sections = { ...DEFAULT_SECTIONS, ...(d.sections || {}) };

  const save = async () => {
    setBusy(true);
    setErr(null);
    const [mt, mr, mb, ml] = d.margins_mm;
    const body = { ...d, margin_top_mm: mt, margin_right_mm: mr, margin_bottom_mm: mb, margin_left_mm: ml, sections };
    try {
      const saved = await api<{ id: string }>(d.id ? `/prescription-designs/${d.id}/` : "/prescription-designs/", { method: d.id ? "PATCH" : "POST", body });
      await qc.invalidateQueries({ queryKey: ["designs"] });
      setSelected(saved.id);
      toast("success", "Design saved");
    } catch (e) {
      setErr(e instanceof ApiError ? e : null);
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const uploadLogo = async (f?: File) => {
    if (!f || !d.id) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      await api(`/prescription-designs/${d.id}/logo/`, { method: "POST", body: fd });
      qc.invalidateQueries({ queryKey: ["designs"] });
      toast("success", "Logo uploaded");
    } catch (e) {
      toast("error", errorMessage(e));
    }
  };
  const [w, h] = pageSize(d as Design);
  if (designs.isLoading) return <Spinner />;

  return (
    <div>
      <style>{`@page { size: ${w}mm ${h}mm; margin: 0; }`}</style>
      <div className="no-print">
        <PageHeader title="Prescription design" sub="Templates are visual layouts only — they never add clinical content." actions={<><Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" /> Test print</Button><Button onClick={save} loading={busy}>Save design</Button></>} />
        <div className="mb-4 flex flex-wrap gap-2">
          {designs.data?.map((x) => (
            <button key={x.id} onClick={() => setSelected(x.id)} className={cx("rounded-lg border px-3 py-1.5 text-sm", selected === x.id ? "border-brand bg-brand-50 text-brand" : "border-line bg-surface")}>
              {x.name} {x.is_default && <Badge tone="brand" className="ml-1">Default</Badge>}
            </button>
          ))}
          <button onClick={() => setSelected("new")} className={cx("flex items-center gap-1 rounded-lg border border-dashed px-3 py-1.5 text-sm", selected === "new" ? "border-brand text-brand" : "border-line-strong text-muted")}>
            <Plus className="size-4" /> New design
          </button>
        </div>

        <div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card>
              <CardHeader title="Template" />
              <div className="grid grid-cols-2 gap-2 p-3">
                {TEMPLATES.map((t) => (
                  <button key={t.id} onClick={() => setD((x) => ({ ...x, template: t.id, ...t.preset }))} className={cx("rounded-xl border p-2.5 text-left", d.template === t.id ? "border-brand bg-brand-50/60" : "border-line hover:border-line-strong")}>
                    <span className="mb-2 block h-2 rounded-full" style={{ background: t.preset.primary_color || d.primary_color }} />
                    <span className="block text-[13px] font-medium">{t.name}</span>
                    <span className="block text-[11.5px] text-muted">{t.hint}</span>
                  </button>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader title="Page & style" />
              <div className="grid grid-cols-2 gap-3 p-4">
                <Field label="Design name" className="col-span-2" error={err?.fieldError("name")}>{(id) => <Input id={id} value={d.name} onChange={(e) => set("name", e.target.value)} />}</Field>
                <Field label="Page size" error={err?.fieldError("page_size")}>{(id) => <Select id={id} value={d.page_size} onChange={(e) => set("page_size", e.target.value as Design["page_size"])}><option>A4</option><option>A5</option><option>Letter</option><option value="custom">Custom</option></Select>}</Field>
                <Field label="Layout">{(id) => <Select id={id} value={d.layout_columns} onChange={(e) => set("layout_columns", Number(e.target.value))}><option value={2}>Two columns</option><option value={1}>Single column</option></Select>}</Field>
                {d.page_size === "custom" && (
                  <>
                    <Field label="Width (mm)">{(id) => <Input id={id} type="number" value={d.page_width_mm ?? ""} onChange={(e) => set("page_width_mm", Number(e.target.value) || null)} />}</Field>
                    <Field label="Height (mm)">{(id) => <Input id={id} type="number" value={d.page_height_mm ?? ""} onChange={(e) => set("page_height_mm", Number(e.target.value) || null)} />}</Field>
                  </>
                )}
                <Field label="Primary colour" error={err?.fieldError("primary_color")}>{(id) => <Input id={id} type="color" value={d.primary_color} onChange={(e) => set("primary_color", e.target.value)} className="h-10 p-1" />}</Field>
                <Field label="Accent colour">{(id) => <Input id={id} type="color" value={d.accent_color} onChange={(e) => set("accent_color", e.target.value)} className="h-10 p-1" />}</Field>
                <Field label="Font">{(id) => <Select id={id} value={d.font_family} onChange={(e) => set("font_family", e.target.value)}><option value="Inter">Sans (Inter)</option><option value="Serif">Serif</option></Select>}</Field>
                <Field label="Font size (pt)" error={err?.fieldError("font_size_pt")}>{(id) => <Input id={id} type="number" step="0.5" min={7} max={16} value={d.font_size_pt} onChange={(e) => set("font_size_pt", e.target.value)} />}</Field>
                <Field label="Density">{(id) => <Select id={id} value={d.density} onChange={(e) => set("density", e.target.value as Design["density"])}><option value="compact">Compact</option><option value="comfortable">Comfortable</option><option value="spacious">Spacious</option></Select>}</Field>
                <Field label="Chamber (optional)">{(id) => <Select id={id} value={d.chamber || ""} onChange={(e) => set("chamber", e.target.value || null)}><option value="">Any chamber</option>{chambers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
                <div className="col-span-2">
                  <p className="mb-1.5 text-[13px] font-medium text-ink-2">Margins (mm) — top, right, bottom, left</p>
                  <div className="grid grid-cols-4 gap-2">{d.margins_mm.map((m, i) => <Input key={i} type="number" min={0} max={60} aria-label={["Top", "Right", "Bottom", "Left"][i] + " margin"} value={m} onChange={(e) => setMargin(i, Number(e.target.value))} />)}</div>
                </div>
              </div>
            </Card>
            <Card>
              <CardHeader title="Header & footer" />
              <div className="space-y-3 p-4">
                <Field label="Extra header lines (English)" hint="One per line, e.g. former posts or memberships">{(id, ds) => <Textarea id={id} aria-describedby={ds} value={(d.header?.lines_en || []).join("\n")} onChange={(e) => set("header", { ...d.header, lines_en: e.target.value.split("\n").filter((l, i, a) => l || i < a.length - 1) })} />}</Field>
                <Field label="Header lines (বাংলা)" hint="Shown on the right side of the header">{(id, ds) => <Textarea id={id} aria-describedby={ds} className="bn" value={(d.header?.lines_bn || []).join("\n")} onChange={(e) => set("header", { ...d.header, lines_bn: e.target.value.split("\n").filter((l, i, a) => l || i < a.length - 1) })} />}</Field>
                <Field label="Footer text">{(id) => <Input id={id} className="bn" value={d.footer_text} onChange={(e) => set("footer_text", e.target.value)} placeholder="e.g. চেম্বার: শনি–বৃহস্পতি, সন্ধ্যা ৬টা–৯টা" />}</Field>
                <div className="flex flex-wrap items-center gap-3">
                  <Checkbox checked={d.show_qr} onChange={(e) => set("show_qr", e.target.checked)} label="Verification QR code" />
                  <Checkbox checked={d.show_signature} onChange={(e) => set("show_signature", e.target.checked)} label="Signature line" />
                </div>
                {d.id ? (
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 text-sm hover:bg-sunken">
                    <Upload className="size-4" /> {d.has_logo ? "Replace logo" : "Upload logo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => uploadLogo(e.target.files?.[0])} />
                  </label>
                ) : <p className="text-xs text-muted">Save the design to upload a logo.</p>}
              </div>
            </Card>
            <Card>
              <CardHeader title="Sections" sub="Hide sections you don't use." />
              <div className="grid grid-cols-2 gap-2 p-4">
                {Object.keys(SECTION_LABELS).map((k) => <Checkbox key={k} checked={sections[k]} onChange={(e) => set("sections", { ...sections, [k]: e.target.checked })} label={SECTION_LABELS[k]} />)}
              </div>
            </Card>
            <Card>
              <CardHeader title="Pre-printed pad" sub="Print only the content onto your existing pad." />
              <div className="space-y-3 p-4">
                <Checkbox checked={d.pad_mode} onChange={(e) => set("pad_mode", e.target.checked)} label="I print on a pre-printed pad (hide header and footer)" />
                {d.pad_mode && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Pad header height (mm)">{(id) => <Input id={id} type="number" value={d.pad_header_height_mm} onChange={(e) => set("pad_header_height_mm", Number(e.target.value))} />}</Field>
                    <Field label="Pad footer height (mm)">{(id) => <Input id={id} type="number" value={d.pad_footer_height_mm} onChange={(e) => set("pad_footer_height_mm", Number(e.target.value))} />}</Field>
                    <Field label="Shift right (mm)" hint="Negative moves left">{(id) => <Input id={id} type="number" value={d.pad_offset_x_mm} onChange={(e) => set("pad_offset_x_mm", Number(e.target.value))} />}</Field>
                    <Field label="Shift down (mm)" hint="Negative moves up">{(id) => <Input id={id} type="number" value={d.pad_offset_y_mm} onChange={(e) => set("pad_offset_y_mm", Number(e.target.value))} />}</Field>
                    <p className="col-span-2 text-xs text-muted">Calibrate: run a test print on plain paper, hold it against your pad, adjust the shifts by the measured difference, and print again.</p>
                  </div>
                )}
              </div>
            </Card>
            <Checkbox checked={d.is_default} onChange={(e) => set("is_default", e.target.checked)} label="Use as my default design" />
          </div>

          <div className="min-w-0">
            <div className="sticky top-20">
              {!me?.doctor?.has_signature && <div className="mb-3"><Alert tone="brand">Add your signature image in My Profile to print it above the signature line.</Alert></div>}
              <Card className="bg-sunken p-4">
                {sample && <SheetPreview design={d as Design}><RxSheet data={sample} design={d as Design} signatureUrl={me?.doctor?.has_signature ? "/api/v1/doctor/signature/" : undefined} logoUrl={d.id && d.has_logo ? `/api/v1/prescription-designs/${d.id}/logo/` : undefined} verifyBase="https://doctorvibe.example" /></SheetPreview>}
              </Card>
            </div>
          </div>
        </div>
      </div>
      <div className="hidden print:block">{sample && <RxSheet data={sample} design={d as Design} draft />}</div>
    </div>
  );
}
