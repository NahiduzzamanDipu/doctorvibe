"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { fmtDate } from "@/lib/format";
import type { Complaint, Design, DoctorHeader, Investigation, RxItem } from "@/lib/types";

export type SheetData = {
  rx_number?: string;
  status?: string;
  visit_at?: string | null;
  finalized_at?: string | null;
  verify_code?: string | null;
  doctor_header: DoctorHeader;
  patient: { name: string; code?: string; age?: string; gender?: string; phone?: string };
  weight_kg?: string | number | null;
  height_cm?: string | number | null;
  bp_systolic?: string | number | null;
  bp_diastolic?: string | number | null;
  pulse?: string | number | null;
  temperature_f?: string | number | null;
  spo2?: string | number | null;
  chief_complaints: Complaint[];
  history_present?: string;
  past_history?: string;
  drug_history?: string;
  allergy_history?: string;
  examination?: string;
  diagnosis: string[];
  differential_diagnosis?: string[];
  investigations: Investigation[];
  items: RxItem[];
  advice: string;
  non_pharm?: string;
  follow_up_date?: string | null;
  follow_up_note?: string;
};

export const DEFAULT_SECTIONS: Record<string, boolean> = {
  vitals: true,
  complaints: true,
  history: true,
  examination: true,
  diagnosis: true,
  differential: false,
  investigations: true,
  advice: true,
  follow_up: true,
  signature: true,
};

export const PAGE_MM: Record<string, [number, number]> = { A4: [210, 297], A5: [148, 210], Letter: [216, 279] };

export function pageSize(d?: Design | null): [number, number] {
  if (!d) return PAGE_MM.A4;
  if (d.page_size === "custom" && d.page_width_mm && d.page_height_mm) return [d.page_width_mm, d.page_height_mm];
  return PAGE_MM[d.page_size] || PAGE_MM.A4;
}

const FALLBACK: Design = {
  id: "",
  name: "Default",
  template: "modern",
  is_default: true,
  page_size: "A4",
  page_width_mm: null,
  page_height_mm: null,
  margins_mm: [12, 12, 12, 12],
  primary_color: "#0F5C5C",
  accent_color: "#3FB8A4",
  font_family: "Inter",
  font_size_pt: "10.5",
  density: "comfortable",
  layout_columns: 2,
  sections: {},
  header: {},
  footer_text: "",
  show_qr: true,
  qr_position: "footer",
  show_signature: true,
  pad_mode: false,
  pad_offset_x_mm: 0,
  pad_offset_y_mm: 0,
  pad_header_height_mm: 40,
  pad_footer_height_mm: 20,
  has_logo: false,
  chamber: null,
};

function useQr(text?: string) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!text) return setSrc(undefined);
    QRCode.toDataURL(text, { margin: 0, width: 160, errorCorrectionLevel: "M" }).then(setSrc).catch(() => setSrc(undefined));
  }, [text]);
  return src;
}

/** Paper-accurate prescription. Units are mm so screen preview and print match. */
export function RxSheet({
  data,
  design,
  signatureUrl,
  logoUrl,
  draft,
  verifyBase,
}: {
  data: SheetData;
  design?: Design | null;
  signatureUrl?: string;
  logoUrl?: string;
  draft?: boolean;
  verifyBase?: string;
}) {
  const d = design || FALLBACK;
  const s = { ...DEFAULT_SECTIONS, ...(d.sections || {}) };
  const [w, h] = pageSize(d);
  const [mt, mr, mb, ml] = d.margins_mm;
  const verifyUrl = data.verify_code && verifyBase ? `${verifyBase}/verify/${data.verify_code}` : undefined;
  const qr = useQr(d.show_qr && !draft ? verifyUrl : undefined);
  const color = d.primary_color;
  const accent = d.accent_color;
  const font = Number(d.font_size_pt) || 10.5;
  const gap = d.density === "compact" ? 2.2 : d.density === "spacious" ? 4.5 : 3.2;
  const twoCol = d.layout_columns === 2 && d.template !== "compact";
  const doc = data.doctor_header;
  const headerStyle = ["classic", "consultant"].includes(d.template) ? "centered" : ["minimal", "compact", "dental"].includes(d.template) ? "rule" : "band";
  const vit: string[] = [];
  if (data.bp_systolic && data.bp_diastolic) vit.push(`BP ${data.bp_systolic}/${data.bp_diastolic} mmHg`);
  if (data.pulse) vit.push(`Pulse ${data.pulse}/min`);
  if (data.temperature_f) vit.push(`Temp ${data.temperature_f}°F`);
  if (data.spo2) vit.push(`SpO₂ ${data.spo2}%`);
  if (data.weight_kg) vit.push(`Wt ${data.weight_kg} kg`);
  if (data.height_cm) vit.push(`Ht ${data.height_cm} cm`);
  const extraLines = d.header?.lines_en || [];
  const bnLines = d.header?.lines_bn || [];

  const H = ({ children }: { children: React.ReactNode }) => (
    <p style={{ color, fontSize: `${font * 0.78}pt`, letterSpacing: "0.06em", fontWeight: 700, marginBottom: "1mm" }}>{children}</p>
  );

  const clinical = (
    <div style={{ display: "flex", flexDirection: "column", gap: `${gap}mm` }}>
      {s.complaints && data.chief_complaints.length > 0 && (
        <section>
          <H>C/C</H>
          <ul>{data.chief_complaints.map((c, i) => <li key={i}>• {c.text}{c.duration ? ` — ${c.duration}` : ""}</li>)}</ul>
        </section>
      )}
      {s.history && (data.history_present || data.past_history || data.drug_history || data.allergy_history) && (
        <section>
          <H>HISTORY</H>
          {data.history_present && <p>{data.history_present}</p>}
          {data.past_history && <p><b>Past:</b> {data.past_history}</p>}
          {data.drug_history && <p><b>Drug:</b> {data.drug_history}</p>}
          {data.allergy_history && <p><b>Allergy:</b> {data.allergy_history}</p>}
        </section>
      )}
      {(s.vitals && vit.length > 0) || (s.examination && data.examination) ? (
        <section>
          <H>O/E</H>
          {s.vitals && vit.map((v) => <p key={v} className="tabular">{v}</p>)}
          {s.examination && data.examination && <p style={{ whiteSpace: "pre-line" }}>{data.examination}</p>}
        </section>
      ) : null}
      {s.diagnosis && data.diagnosis.length > 0 && (
        <section>
          <H>DIAGNOSIS</H>
          {data.diagnosis.map((x, i) => <p key={i} style={{ fontWeight: 600 }}>{x}</p>)}
          {s.differential && (data.differential_diagnosis || []).length > 0 && <p style={{ opacity: 0.75 }}>DD: {data.differential_diagnosis!.join(", ")}</p>}
        </section>
      )}
      {s.investigations && data.investigations.length > 0 && (
        <section>
          <H>INVESTIGATIONS</H>
          <ul>{data.investigations.map((x, i) => <li key={i}>• {x.name}{x.note ? ` (${x.note})` : ""}</li>)}</ul>
        </section>
      )}
    </div>
  );

  const rx = (
    <div style={{ display: "flex", flexDirection: "column", gap: `${gap}mm`, minWidth: 0 }}>
      <p style={{ fontFamily: "Georgia, serif", fontSize: `${font * 2.1}pt`, color, lineHeight: 1 }} aria-label="Prescription">℞</p>
      <ol style={{ display: "flex", flexDirection: "column", gap: `${gap * 0.85}mm` }}>
        {data.items.map((it, i) => (
          <li key={i} style={{ breakInside: "avoid" }}>
            <p style={{ fontWeight: 650 }}>
              {i + 1}. {it.medicine_name}
            </p>
            {it.generic_name && d.template !== "compact" && <p style={{ fontSize: `${font * 0.8}pt`, opacity: 0.6, paddingLeft: "4mm" }}>{it.generic_name}</p>}
            <p style={{ paddingLeft: "4mm" }}>
              {[it.dose, it.frequency, it.timing, it.duration && `— ${it.duration}`, it.route].filter(Boolean).join("  ")}
              {it.quantity && <span style={{ opacity: 0.7 }}> (Qty {it.quantity})</span>}
            </p>
            {it.instructions && <p style={{ paddingLeft: "4mm", fontStyle: "italic", opacity: 0.85 }}>{it.instructions}</p>}
          </li>
        ))}
      </ol>
      {s.advice && (data.advice || data.non_pharm) && (
        <section style={{ marginTop: "2mm" }}>
          <H>ADVICE</H>
          <p style={{ whiteSpace: "pre-line" }}>{data.advice}</p>
          {data.non_pharm && <p style={{ whiteSpace: "pre-line" }}>{data.non_pharm}</p>}
        </section>
      )}
      {s.follow_up && (data.follow_up_date || data.follow_up_note) && (
        <section style={{ borderLeft: `2px solid ${accent}`, paddingLeft: "3mm" }}>
          <H>FOLLOW-UP</H>
          <p>
            {data.follow_up_date && <b>{fmtDate(data.follow_up_date)}</b>} {data.follow_up_note}
          </p>
        </section>
      )}
    </div>
  );

  return (
    <div
      className="rx-sheet relative bg-white text-[#17201f]"
      style={{
        width: `${w}mm`,
        minHeight: `${h}mm`,
        padding: `${mt}mm ${mr}mm ${mb}mm ${ml}mm`,
        fontSize: `${font}pt`,
        lineHeight: 1.45,
        fontFamily: d.font_family === "Serif" ? "Georgia, 'Times New Roman', var(--font-bangla), serif" : "var(--font-inter), var(--font-bangla), system-ui, sans-serif",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        overflowWrap: "anywhere",
      }}
    >
      {draft && (
        <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden">
          <span style={{ transform: "rotate(-30deg)", fontSize: "48pt", fontWeight: 800, color: "rgb(178 59 59 / 0.09)", letterSpacing: "0.1em" }}>DRAFT</span>
        </div>
      )}
      {data.status === "void" && (
        <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <span style={{ transform: "rotate(-30deg)", fontSize: "56pt", fontWeight: 800, color: "rgb(178 59 59 / 0.18)" }}>VOID</span>
        </div>
      )}

      {/* Header */}
      {d.pad_mode ? (
        <div style={{ height: `${d.pad_header_height_mm}mm` }} />
      ) : (
        <header
          style={
            headerStyle === "band"
              ? { background: color, color: "#fff", margin: `-${mt}mm -${mr}mm 0 -${ml}mm`, padding: `${Math.max(mt, 8)}mm ${mr}mm 5mm ${ml}mm` }
              : headerStyle === "centered"
                ? { textAlign: "center", borderBottom: `3px double ${color}`, paddingBottom: "3mm" }
                : { borderBottom: `1.5px solid ${color}`, paddingBottom: "3mm" }
          }
        >
          <div style={{ display: "flex", gap: "6mm", justifyContent: headerStyle === "centered" ? "center" : "space-between", flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ display: "flex", gap: "3mm", alignItems: "flex-start", minWidth: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logoUrl && d.has_logo && <img src={logoUrl} alt="" onError={(e) => (e.currentTarget.style.display = "none")} style={{ height: "14mm", width: "auto" }} />}
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: `${font * 1.65}pt`, fontWeight: 700, lineHeight: 1.15, color: headerStyle === "band" ? "#fff" : color }}>{doc.name}</p>
                {doc.qualifications && <p style={{ fontWeight: 600 }}>{doc.qualifications}</p>}
                {doc.specialty && <p>{doc.specialty}</p>}
                {doc.designation && <p style={{ opacity: 0.85 }}>{doc.designation}{doc.workplace ? `, ${doc.workplace}` : ""}</p>}
                {extraLines.map((l, i) => <p key={i} style={{ opacity: 0.85 }}>{l}</p>)}
                {doc.bmdc_reg_no && <p style={{ fontSize: `${font * 0.85}pt`, opacity: 0.85 }}>BMDC Reg. No. {doc.bmdc_reg_no}</p>}
              </div>
            </div>
            {(doc.chamber || bnLines.length > 0) && headerStyle !== "centered" && (
              <div style={{ textAlign: "right", maxWidth: "45%", fontSize: `${font * 0.9}pt` }} className="bn">
                {bnLines.map((l, i) => <p key={i} style={{ fontWeight: i === 0 ? 600 : 400 }}>{l}</p>)}
                {doc.chamber && (
                  <>
                    <p style={{ fontWeight: 600 }}>{doc.chamber.name}</p>
                    {doc.chamber.address && <p>{doc.chamber.address}</p>}
                    {doc.chamber.phone && <p>Serial: {doc.chamber.phone}</p>}
                  </>
                )}
              </div>
            )}
          </div>
          {headerStyle === "centered" && doc.chamber && (
            <p style={{ marginTop: "1.5mm", fontSize: `${font * 0.9}pt` }}>
              {doc.chamber.name}{doc.chamber.address ? ` · ${doc.chamber.address}` : ""}{doc.chamber.phone ? ` · ${doc.chamber.phone}` : ""}
            </p>
          )}
        </header>
      )}

      <div style={{ transform: d.pad_mode ? `translate(${d.pad_offset_x_mm}mm, ${d.pad_offset_y_mm}mm)` : undefined, display: "flex", flexDirection: "column", flex: 1 }}>
        {/* Patient strip */}
        <div
          className="tabular"
          style={{
            display: "flex", flexWrap: "wrap", columnGap: "6mm", rowGap: "1mm", padding: "2.5mm 0", margin: "3mm 0",
            borderBottom: `1px solid ${d.pad_mode ? "transparent" : "#d9d6cd"}`, fontSize: `${font * 0.95}pt`,
          }}
        >
          <span><b>Name:</b> {data.patient.name}</span>
          {data.patient.age && <span><b>Age:</b> {data.patient.age}</span>}
          {data.patient.gender && <span><b>Sex:</b> {data.patient.gender}</span>}
          <span><b>Date:</b> {fmtDate(data.finalized_at || data.visit_at || new Date().toISOString())}</span>
          {data.patient.code && <span><b>ID:</b> {data.patient.code}</span>}
          {data.rx_number && <span><b>Rx:</b> {data.rx_number}</span>}
        </div>

        {/* Body */}
        <div style={twoCol ? { display: "grid", gridTemplateColumns: "34% 1fr", gap: "6mm", flex: 1 } : { display: "flex", flexDirection: "column", gap: `${gap}mm`, flex: 1 }}>
          <div style={twoCol ? { borderRight: `1px solid #e3e1da`, paddingRight: "4mm" } : undefined}>{clinical}</div>
          {rx}
        </div>

        {/* Footer */}
        <footer style={{ marginTop: "6mm", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "6mm", breakInside: "avoid" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "3mm", fontSize: `${font * 0.75}pt`, opacity: 0.8 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qr && <img src={qr} alt="Verification QR code" style={{ width: "18mm", height: "18mm" }} />}
            {data.verify_code && !draft && (
              <div>
                <p>Verify: {verifyBase?.replace(/^https?:\/\//, "")}/verify/{data.verify_code}</p>
                {data.rx_number && <p>{data.rx_number}</p>}
              </div>
            )}
          </div>
          {d.show_signature && s.signature && (
            <div style={{ textAlign: "center", minWidth: "45mm" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {signatureUrl && <img src={signatureUrl} alt="" onError={(e) => (e.currentTarget.style.display = "none")} style={{ height: "12mm", margin: "0 auto" }} />}
              <p style={{ borderTop: "1px solid #17201f", paddingTop: "1mm", fontSize: `${font * 0.85}pt` }}>{doc.name}</p>
            </div>
          )}
        </footer>
        {!d.pad_mode && d.footer_text && (
          <p style={{ marginTop: "3mm", borderTop: `1px solid ${accent}`, paddingTop: "2mm", textAlign: "center", fontSize: `${font * 0.8}pt`, opacity: 0.8 }} className="bn">
            {d.footer_text}
          </p>
        )}
        {d.pad_mode && <div style={{ height: `${d.pad_footer_height_mm}mm` }} />}
      </div>
    </div>
  );
}

/** Scales a paper sheet to fit its container width (screen preview only). */
export function SheetPreview({ children, design }: { children: React.ReactNode; design?: Design | null }) {
  const [w] = pageSize(design);
  const [scale, setScale] = useState(0.5);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1.2, el.clientWidth / ((w * 96) / 25.4))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, w]);
  return (
    <div ref={setEl} className="relative w-full min-w-0 overflow-hidden">
      <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: `${w}mm` }} className="absolute left-0 top-0 shadow-[var(--shadow-pop)]">
        {children}
      </div>
      <PreviewHeightFix el={el} scale={scale} />
    </div>
  );
}

function PreviewHeightFix({ el, scale }: { el: HTMLDivElement | null; scale: number }) {
  useEffect(() => {
    if (!el) return;
    const inner = el.firstElementChild as HTMLElement | null;
    if (!inner) return;
    const update = () => (el.style.height = `${inner.scrollHeight * scale}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [el, scale]);
  return null;
}
