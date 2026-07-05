import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  api,
  type Contact,
  type CustomSection,
  type Education,
  type Experience,
  type Profile,
  type Project,
  type SkillCategory,
  type Summary,
} from "../api/client";
import PageHeader from "../components/PageHeader";
import PdfPreview from "../components/PdfPreview";
import {
  Button,
  Field,
  Label,
  Modal,
  Spinner,
  Tag,
  TextArea,
  TextInput,
  useToast,
} from "../components/ui";

const TABS = [
  "Header",
  "Summary",
  "Experience",
  "Projects",
  "Education",
  "Skills",
  "Custom",
  "Layout",
] as const;
type Tab = (typeof TABS)[number];

// New library entries start with this many empty bullet fields.
const DEFAULT_BULLETS = ["", "", ""];

// Native HTML5 drag-to-reorder for a list of {id} items. Only the drag handle is
// draggable (so card text stays selectable); the cards are drop targets that
// reorder live as you hover, then persist the final order on drop.
function useReorder<T extends { id: number }>(
  items: T[],
  setItems: (next: T[]) => void,
  persist: (orderedIds: number[]) => void,
) {
  const [dragId, setDragId] = useState<number | null>(null);

  const onHandleDragStart = (id: number) => setDragId(id);

  const onItemDragOver = (overId: number) => (e: DragEvent) => {
    e.preventDefault();
    if (dragId === null || dragId === overId) return;
    const from = items.findIndex((i) => i.id === dragId);
    const to = items.findIndex((i) => i.id === overId);
    if (from < 0 || to < 0) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setItems(next);
  };

  const onDragEnd = () => {
    if (dragId === null) return;
    persist(items.map((i) => i.id));
    setDragId(null);
  };

  return { dragId, onHandleDragStart, onItemDragOver, onDragEnd };
}

// FLIP animation: when the list order changes, glide each card from its previous
// position to its new one instead of snapping. Returns a ref-callback to attach
// to every reorderable card, keyed by item id.
function useFlip(orderKey: string) {
  const nodes = useRef(new Map<number, HTMLElement>());
  const prevRects = useRef(new Map<number, DOMRect>());

  const register = (id: number) => (el: HTMLElement | null) => {
    if (el) nodes.current.set(id, el);
    else nodes.current.delete(id);
  };

  useLayoutEffect(() => {
    const prev = prevRects.current;
    nodes.current.forEach((el, id) => {
      const last = el.getBoundingClientRect();
      const first = prev.get(id);
      if (first) {
        const dy = first.top - last.top;
        if (dy) {
          // Invert to the old spot instantly, then play to the new one.
          el.style.transition = "none";
          el.style.transform = `translateY(${dy}px)`;
          el.getBoundingClientRect(); // force reflow
          requestAnimationFrame(() => {
            el.style.transition =
              "transform 200ms cubic-bezier(0.2, 0.7, 0.2, 1)";
            el.style.transform = "";
          });
        }
      }
    });
    const snapshot = new Map<number, DOMRect>();
    nodes.current.forEach((el, id) =>
      snapshot.set(id, el.getBoundingClientRect()),
    );
    prevRects.current = snapshot;
  }, [orderKey]);

  return register;
}

// Standard resume sections that can be reordered/hidden (header + summary are
// fixed). Each maps to a stable numeric id for the drag/FLIP helpers.
const SECTION_DEFS: { key: string; label: string }[] = [
  { key: "experience", label: "Work Experience" },
  { key: "projects", label: "Projects" },
  { key: "education", label: "Education" },
  { key: "skills", label: "Skills" },
  { key: "custom", label: "Custom Sections" },
];
const SECTION_ID: Record<string, number> = {
  experience: 1,
  projects: 2,
  education: 3,
  skills: 4,
  custom: 5,
};
const SECTION_LABEL: Record<string, string> = Object.fromEntries(
  SECTION_DEFS.map((s) => [s.key, s.label]),
);

type LayoutItem = { id: number; key: string; enabled: boolean };

// Merge the stored layout with the known sections, preserving saved order/visibility
// and appending any sections not yet in the stored layout.
function normalizeLayout(raw: unknown): LayoutItem[] {
  const stored = Array.isArray(raw)
    ? (raw as { key?: string; enabled?: boolean }[])
    : [];
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const s of stored) {
    if (s?.key && SECTION_ID[s.key] && !seen.has(s.key)) {
      out.push({
        id: SECTION_ID[s.key],
        key: s.key,
        enabled: s.enabled !== false,
      });
      seen.add(s.key);
    }
  }
  for (const d of SECTION_DEFS) {
    if (!seen.has(d.key))
      out.push({ id: SECTION_ID[d.key], key: d.key, enabled: true });
  }
  return out;
}

// The grip affordance placed at the left of each draggable card.
function DragHandle({
  onDragStart,
  onDragEnd,
}: {
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  return (
    <span
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title="Drag to reorder"
      className="mt-1 cursor-grab select-none text-base leading-none text-ink-faint hover:text-accent active:cursor-grabbing"
    >
      ⠿
    </span>
  );
}

// Drop blank bullet fields before persisting (empties are just unused rows).
const cleanBullets = (b: string[] | undefined) =>
  (b ?? []).filter((x) => x && x.trim());

// Dates are stored as readable "Month YYYY" strings (what the resume renders) and
// edited with a Month dropdown + Year field. Native <input type="month"> is NOT
// used because Safari doesn't support it. parseMY is tolerant of partial input
// ("March", "2022") and legacy "YYYY-MM" so the value can round-trip without
// being wiped mid-edit; combineMY rebuilds the stored string.
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const PRESENT = "Present";

const selectCls =
  "rounded-[var(--radius)] border border-line bg-panel px-3 py-2 text-sm text-ink focus-ring transition-colors hover:border-line-strong disabled:opacity-40";

const parseMY = (v: string): { month: string; year: string } => {
  const s = (v || "").trim();
  const ym = s.match(/^(\d{4})-(\d{2})$/); // legacy YYYY-MM
  if (ym) return { month: MONTHS[parseInt(ym[2], 10) - 1] || "", year: ym[1] };
  const month =
    MONTHS.find((mo) => new RegExp(`(^|\\s)${mo}(\\s|$)`, "i").test(s)) || "";
  // Accept a partial year (1–4 digits) so the year field is typeable digit by digit.
  const year = (s.match(/(\d{1,4})/) || [])[1] || "";
  return { month, year };
};

const combineMY = (mo: string, yr: string): string =>
  mo && yr ? `${mo} ${yr}` : mo || yr || "";

function MonthYearPicker({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const { month, year } = parseMY(value);
  return (
    <div className="flex gap-2">
      <select
        className={`${selectCls} flex-1`}
        value={month}
        disabled={disabled}
        onChange={(e) => onChange(combineMY(e.target.value, year))}
      >
        <option value="">Month</option>
        {MONTHS.map((mo) => (
          <option key={mo} value={mo}>
            {mo}
          </option>
        ))}
      </select>
      <input
        type="number"
        className={`${selectCls} w-24`}
        value={year}
        disabled={disabled}
        placeholder="Year"
        min={1950}
        max={2100}
        onChange={(e) =>
          onChange(
            combineMY(month, e.target.value.replace(/\D/g, "").slice(0, 4)),
          )
        }
      />
    </div>
  );
}

// ─── DATE-BASED SORTING (newest first) ────────────────────────────────────────
type Dated = { id: number; start?: string; end?: string; enabled: boolean };

// A comparable recency value for "Month YYYY" / "Present" (higher = more recent);
// null when no parseable date is present.
const dateValue = (s: string): number | null => {
  const v = (s || "").trim();
  if (!v) return null;
  if (/present|current|ongoing|now/i.test(v)) return Number.POSITIVE_INFINITY;
  const { month, year } = parseMY(v);
  if (year.length !== 4) return null; // require a complete year to count as "dated"
  const mi = month ? MONTHS.indexOf(month) : 0;
  return parseInt(year, 10) * 12 + (mi >= 0 ? mi : 0);
};

// Recency of an item: prefer the end date (Present = most recent), else the start.
const itemRecency = (it: Dated): number | null => {
  const end = dateValue(it.end ?? "");
  return end !== null ? end : dateValue(it.start ?? "");
};

// Sort + the "all visible items need a date" guard, shared by Experience & Projects.
function useDateSort(items: Dated[], resource: string, after: () => void) {
  const [warn, setWarn] = useState(false);
  const missing = items.filter((i) => i.enabled && itemRecency(i) === null);

  const sortNewest = () => {
    if (missing.length) {
      setWarn(true);
      return;
    }
    const ids = [...items]
      .sort(
        (a, b) => (itemRecency(b) ?? -Infinity) - (itemRecency(a) ?? -Infinity),
      )
      .map((i) => i.id);
    api.reorder(resource, ids).then(after);
  };

  return {
    warn,
    dismiss: () => setWarn(false),
    sortNewest,
    missingCount: missing.length,
  };
}

function SortWarning({
  noun,
  count,
  onDismiss,
}: {
  noun: string;
  count: number;
  onDismiss: () => void;
}) {
  return (
    <div className="card mb-3 flex items-center justify-between gap-3 border-accent/40 bg-accent-wash p-3 text-sm text-accent-deep">
      <span>
        To sort by date, all visible {noun} must have a date — {count}{" "}
        {count === 1 ? "is" : "are"} missing one.
      </span>
      <Button variant="outline" onClick={onDismiss} className="shrink-0">
        Continue without sorting
      </Button>
    </div>
  );
}

export default function Library() {
  const [tab, setTab] = useState<Tab>("Experience");
  // Bumped whenever a panel persists a change; PdfPreview recompiles the real PDF.
  const [previewKey, setPreviewKey] = useState(0);
  const bumpPreview = () => setPreviewKey((k) => k + 1);
  const [downloadOpen, setDownloadOpen] = useState(false);

  return (
    <div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* ─── Editor ─────────────────────────────────────────── */}
        <div className="min-w-0">
          <PageHeader
            index="03"
            title="Content Library"
            subtitle="Keep more than fits on one page. The engine selects the best for each JD — this is the full source of truth it draws from."
          />
          <div className="rise mb-6 flex flex-wrap gap-1 border-b border-line">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  tab === t
                    ? "border-accent text-ink"
                    : "border-transparent text-ink-faint hover:text-ink"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="rise">
            {tab === "Header" && <HeaderPanel onSaved={bumpPreview} />}
            {tab === "Summary" && <SummaryPanel onSaved={bumpPreview} />}
            {tab === "Experience" && <ExperiencePanel onSaved={bumpPreview} />}
            {tab === "Projects" && <ProjectPanel onSaved={bumpPreview} />}
            {tab === "Education" && <EducationPanel onSaved={bumpPreview} />}
            {tab === "Skills" && <SkillsPanel onSaved={bumpPreview} />}
            {tab === "Custom" && <CustomPanel onSaved={bumpPreview} />}
            {tab === "Layout" && <LayoutPanel onSaved={bumpPreview} />}
          </div>
        </div>

        {/* ─── Live preview (real compiled PDF) ───────────────── */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <div className="mb-2 flex items-center gap-2">
            <div className="label flex items-center gap-2">
              <span>Live PDF preview</span>
              <span className="text-ink-faint normal-case tracking-normal">
                · the real LaTeX render · updates on save · all entries shown
              </span>
            </div>
            <Button
              variant="outline"
              className="ml-auto"
              onClick={() => setDownloadOpen(true)}
            >
              Download
            </Button>
          </div>
          <PdfPreview reloadKey={previewKey} />
        </div>
      </div>

      {downloadOpen && <DownloadModal onClose={() => setDownloadOpen(false)} />}
    </div>
  );
}

// ─── DOWNLOAD MODAL ────────────────────────────────────────────────────────
// Save the current library preview as a PDF. Default = browser download to the
// Downloads folder; or pick a folder (native picker) to write it there directly.
function DownloadModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [filename, setFilename] = useState("resume.pdf");
  const [dir, setDir] = useState<string | null>(null); // null = browser download
  const [busy, setBusy] = useState(false);

  const finalName = (() => {
    const n = filename.trim() || "resume.pdf";
    return n.toLowerCase().endsWith(".pdf") ? n : `${n}.pdf`;
  })();

  // const browse = async () => {
  //   try {
  //     const { path } = await api.pickFolder();
  //     if (path) setDir(path);
  //   } catch (e: any) {
  //     toast(e.message ?? "Could not open folder picker", "err");
  //   }
  // };

  const download = async () => {
    setBusy(true);
    try {
      if (dir) {
        // Save server-side into the chosen folder.
        const { path } = await api.savePreview(dir, finalName);
        toast(`Saved to ${path}`);
      } else {
        // Browser download → lands in the user's Downloads folder.
        const resp = await fetch("/api/preview/pdf", { cache: "no-store" });
        if (!resp.ok) throw new Error(`Compile failed (HTTP ${resp.status}).`);
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = finalName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        toast(`Downloading ${finalName}…`);
      }
      onClose();
    } catch (e: any) {
      toast(e.message ?? "Download failed.", "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Download resume">
      <div className="flex flex-col gap-4">
        <Field label="File name">
          <TextInput
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="resume.pdf"
          />
        </Field>

        <div>
          <Label>Save to</Label>
          <div className="flex gap-2">
            <TextInput
              value={dir ?? "Downloads folder (browser default)"}
              readOnly
              className={dir ? "" : "text-ink-faint"}
            />
            <Button variant="outline" onClick={browse} className="shrink-0">
              Browse…
            </Button>
            {dir && (
              <Button
                variant="ghost"
                onClick={() => setDir(null)}
                className="shrink-0"
              >
                Reset
              </Button>
            )}
          </div>
          <p className="mt-1.5 font-mono text-[0.7rem] text-ink-faint">
            Leave as default to download to your Downloads folder, or pick a
            folder to save there.
          </p>
        </div>

        <div className="mt-1 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={download} disabled={busy}>
            {busy ? <Spinner label="Saving…" /> : "Download"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─── HEADER / CONTACT ──────────────────────────────────────────────────────
function HeaderPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [c, setC] = useState<Contact | null>(null);
  useEffect(() => {
    api.getContact().then(setC);
  }, []);
  if (!c) return <Spinner label="Loading…" />;
  const save = async () => {
    await api.updateContact(c);
    onSaved?.();
    toast("Header saved");
  };
  const set = (p: Partial<Contact>) => setC({ ...c, ...p });
  return (
    <div className="card max-w-2xl p-5">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Full name">
          <TextInput
            value={c.name}
            onChange={(e) => set({ name: e.target.value })}
            placeholder="John Doe"
          />
        </Field>
        <Field label="Current title">
          <TextInput
            value={c.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="e.g. Software Engineer (tailored per JD)"
          />
        </Field>
        <Field label="Location">
          <TextInput
            value={c.location}
            onChange={(e) => set({ location: e.target.value })}
            placeholder="City, Country"
          />
        </Field>
        <Field label="Email">
          <TextInput
            value={c.email}
            onChange={(e) => set({ email: e.target.value })}
            placeholder="you@example.com"
          />
        </Field>
        <Field label="Phone">
          <TextInput
            value={c.phone}
            onChange={(e) => set({ phone: e.target.value })}
            placeholder="+1 555 000 0000"
          />
        </Field>
      </div>
      <div className="mt-4">
        <Label>Links</Label>
        <div className="flex flex-col gap-2">
          {c.links.map((l, i) => (
            <div key={i} className="flex gap-2">
              <TextInput
                placeholder="Label"
                value={l.label}
                onChange={(e) => {
                  const links = [...c.links];
                  links[i] = { ...l, label: e.target.value };
                  set({ links });
                }}
                className="w-40"
              />
              <TextInput
                placeholder="https://…"
                value={l.url}
                onChange={(e) => {
                  const links = [...c.links];
                  links[i] = { ...l, url: e.target.value };
                  set({ links });
                }}
              />
              <Button
                variant="ghost"
                onClick={() =>
                  set({ links: c.links.filter((_, j) => j !== i) })
                }
              >
                ×
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            className="self-start"
            onClick={() => set({ links: [...c.links, { label: "", url: "" }] })}
          >
            + Add link
          </Button>
        </div>
      </div>
      <div className="mt-5">
        <Button variant="primary" onClick={save}>
          Save header
        </Button>
      </div>
    </div>
  );
}

// ─── SUMMARY ──────────────────────────────────────────────────────────────────
function SummaryPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => {
    api.getSummary().then(setS);
  }, []);
  if (!s) return <Spinner label="Loading…" />;
  return (
    <div className="card max-w-2xl p-5">
      <Field label="Professional summary">
        <TextArea
          rows={6}
          value={s.body}
          onChange={(e) => setS({ ...s, body: e.target.value })}
          placeholder="One short professional-summary paragraph shown at the top of your resume."
        />
      </Field>
      <div className="mt-5">
        <Button
          variant="primary"
          onClick={async () => {
            // role_opener is retired — the summary is a single paragraph now.
            await api.updateSummary({ ...s, role_opener: "" });
            onSaved?.();
            toast("Summary saved");
          }}
        >
          Save summary
        </Button>
      </div>
    </div>
  );
}

// ─── EXPERIENCE ────────────────────────────────────────────────────────────
const blankExp: Partial<Experience> = {
  title: "",
  company: "",
  start: "",
  end: "",
  location: "",
  summary: "",
  bullets: [...DEFAULT_BULLETS],
};

function ExperiencePanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<Experience[]>([]);
  const [editing, setEditing] = useState<Partial<Experience> | null>(null);
  const load = () => api.listExperiences().then(setItems);
  useEffect(() => {
    load();
  }, []);

  const save = async (e: Partial<Experience>) => {
    const payload = { ...e, bullets: cleanBullets(e.bullets) };
    if (payload.id) await api.updateExperience(payload.id, payload);
    else await api.createExperience(payload);
    setEditing(null);
    await load();
    onSaved?.();
    toast("Experience saved");
  };
  const remove = async (id: number) => {
    if (!confirm("Delete this experience?")) return;
    await api.deleteExperience(id);
    await load();
    onSaved?.();
    toast("Deleted");
  };
  const toggle = async (e: Experience) => {
    await api.updateExperience(e.id, { ...e, enabled: !e.enabled });
    await load();
    onSaved?.();
  };
  const dnd = useReorder(items, setItems, (ids) =>
    api.reorder("experiences", ids).then(() => onSaved?.()),
  );
  const flip = useFlip(items.map((i) => i.id).join(","));
  const sort = useDateSort(items, "experiences", () =>
    load().then(() => {
      onSaved?.();
      toast("Sorted newest first");
    }),
  );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-soft">
          {items.length} experiences · drag <span className="font-mono">⠿</span>{" "}
          to reorder
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={sort.sortNewest}>
            Sort newest first
          </Button>
          <Button variant="primary" onClick={() => setEditing({ ...blankExp })}>
            + Add experience
          </Button>
        </div>
      </div>
      {sort.warn && (
        <SortWarning
          noun="experiences"
          count={sort.missingCount}
          onDismiss={sort.dismiss}
        />
      )}
      <div className="flex flex-col gap-3">
        {items.map((e) => (
          <div
            key={e.id}
            ref={flip(e.id)}
            onDragOver={dnd.onItemDragOver(e.id)}
            onDrop={dnd.onDragEnd}
            className={`card flex items-start justify-between gap-4 p-4 ${
              e.enabled ? "" : "opacity-55"
            } ${dnd.dragId === e.id ? "opacity-40 ring-2 ring-accent" : ""}`}
          >
            <div className="flex min-w-0 items-start gap-3">
              <DragHandle
                onDragStart={() => dnd.onHandleDragStart(e.id)}
                onDragEnd={dnd.onDragEnd}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg leading-tight">
                    {e.title}
                  </h3>
                  {!e.enabled && <Tag>hidden</Tag>}
                </div>
                <p className="font-mono text-xs text-ink-faint">
                  {e.company} · {e.start}
                  {e.end && ` – ${e.end}`} · {e.location}
                </p>
                <ul className="mt-2 list-inside list-disc space-y-0.5 text-sm text-ink-soft">
                  {e.bullets.slice(0, 2).map((b, i) => (
                    <li key={i} className="truncate">
                      {b.replace(/\*\*/g, "")}
                    </li>
                  ))}
                  {e.bullets.length > 2 && (
                    <li className="list-none font-mono text-xs text-ink-faint">
                      +{e.bullets.length - 2} more
                    </li>
                  )}
                </ul>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => toggle(e)}>
                {e.enabled ? "Hide" : "Show"}
              </Button>
              <Button variant="outline" onClick={() => setEditing(e)}>
                Edit
              </Button>
              <Button variant="ghost" onClick={() => remove(e.id)}>
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit experience" : "New experience"}
        wide
      >
        {editing && (
          <ExperienceForm value={editing} onChange={setEditing} onSave={save} />
        )}
      </Modal>
    </div>
  );
}

function ExperienceForm({
  value,
  onChange,
  onSave,
}: {
  value: Partial<Experience>;
  onChange: (e: Partial<Experience>) => void;
  onSave: (e: Partial<Experience>) => void;
}) {
  const set = (p: Partial<Experience>) => onChange({ ...value, ...p });
  const isPresent = (value.end ?? "") === PRESENT;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Title">
          <TextInput
            value={value.title ?? ""}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="Job Title"
          />
        </Field>
        <Field label="Company">
          <TextInput
            value={value.company ?? ""}
            onChange={(e) => set({ company: e.target.value })}
            placeholder="Company Name"
          />
        </Field>
        <Field label="Start">
          <MonthYearPicker
            value={value.start ?? ""}
            onChange={(v) => set({ start: v })}
          />
        </Field>
        <Field label="End">
          <MonthYearPicker
            value={isPresent ? "" : (value.end ?? "")}
            disabled={isPresent}
            onChange={(v) => set({ end: v })}
          />
          <label className="mt-1.5 flex items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={isPresent}
              onChange={(e) => set({ end: e.target.checked ? PRESENT : "" })}
              className="accent-accent"
            />
            Currently working here (Present)
          </label>
        </Field>
      </div>
      <Field label="Location">
        <TextInput
          value={value.location ?? ""}
          onChange={(e) => set({ location: e.target.value })}
          placeholder="City, Country"
        />
      </Field>
      <Field label="Summary (optional) — one line of context shown under the header; leave blank to omit">
        <TextArea
          rows={2}
          value={value.summary ?? ""}
          onChange={(e) => set({ summary: e.target.value })}
          placeholder="e.g. A global AI company serving 15+ industries, specializing in custom software and automation."
        />
      </Field>
      <BulletField
        bullets={value.bullets ?? []}
        onChange={(bullets) => set({ bullets })}
      />
      <Button
        variant="primary"
        className="self-end"
        onClick={() => onSave(value)}
      >
        Save
      </Button>
    </div>
  );
}

function BulletField({
  bullets,
  onChange,
}: {
  bullets: string[];
  onChange: (b: string[]) => void;
}) {
  const list = bullets.length ? bullets : [""];
  const setAt = (i: number, val: string) => {
    const next = [...list];
    next[i] = val;
    onChange(next);
  };
  const addBullet = () => onChange([...list, ""]);
  const removeBullet = () =>
    onChange(list.slice(0, Math.max(1, list.length - 1)));

  return (
    <div>
      <Label>Bullets — wrap keywords in **double asterisks** to bold</Label>
      <div className="flex flex-col gap-2">
        {list.map((b, i) => (
          <div key={i} className="flex items-start gap-2">
            <span className="mt-2.5 w-4 shrink-0 select-none text-right font-mono text-xs text-ink-faint">
              {i + 1}
            </span>
            <TextArea
              rows={2}
              value={b}
              onChange={(e) => setAt(i, e.target.value)}
              className="font-mono text-[0.8rem]"
              placeholder="Start with an action verb and include a measurable **result**."
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 pl-6">
        <Button type="button" variant="outline" onClick={addBullet}>
          + Add bullet
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={removeBullet}
          disabled={list.length <= 1}
        >
          − Remove bullet
        </Button>
      </div>
    </div>
  );
}

// ─── PROJECTS ──────────────────────────────────────────────────────────────
function ProjectPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<Project[]>([]);
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const load = () => api.listProjects().then(setItems);
  useEffect(() => {
    load();
  }, []);
  const save = async (p: Partial<Project>) => {
    const payload = { ...p, bullets: cleanBullets(p.bullets) };
    if (payload.id) await api.updateProject(payload.id, payload);
    else await api.createProject(payload);
    setEditing(null);
    await load();
    onSaved?.();
    toast("Project saved");
  };
  const dnd = useReorder(items, setItems, (ids) =>
    api.reorder("projects", ids).then(() => onSaved?.()),
  );
  const flip = useFlip(items.map((i) => i.id).join(","));
  const sort = useDateSort(items, "projects", () =>
    load().then(() => {
      onSaved?.();
      toast("Sorted newest first");
    }),
  );
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-soft">
          {items.length} projects · drag <span className="font-mono">⠿</span> to
          reorder
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={sort.sortNewest}>
            Sort newest first
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              setEditing({
                title: "",
                start: "",
                end: "",
                bullets: [...DEFAULT_BULLETS],
              })
            }
          >
            + Add project
          </Button>
        </div>
      </div>
      {sort.warn && (
        <SortWarning
          noun="projects"
          count={sort.missingCount}
          onDismiss={sort.dismiss}
        />
      )}
      <div className="flex flex-col gap-3">
        {items.map((p) => (
          <div
            key={p.id}
            ref={flip(p.id)}
            onDragOver={dnd.onItemDragOver(p.id)}
            onDrop={dnd.onDragEnd}
            className={`card flex items-start justify-between gap-4 p-4 ${
              p.enabled ? "" : "opacity-55"
            } ${dnd.dragId === p.id ? "opacity-40 ring-2 ring-accent" : ""}`}
          >
            <div className="flex min-w-0 items-start gap-3">
              <DragHandle
                onDragStart={() => dnd.onHandleDragStart(p.id)}
                onDragEnd={dnd.onDragEnd}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg leading-tight">
                    {p.title}
                  </h3>
                  {!p.enabled && <Tag>hidden</Tag>}
                </div>
                <p className="mt-1 font-mono text-xs text-ink-faint">
                  {[p.start, p.end].filter(Boolean).join(" – ") || "no date"} ·{" "}
                  {p.bullets.length} bullets
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await api.updateProject(p.id, { ...p, enabled: !p.enabled });
                  await load();
                  onSaved?.();
                }}
              >
                {p.enabled ? "Hide" : "Show"}
              </Button>
              <Button variant="outline" onClick={() => setEditing(p)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  if (confirm("Delete project?")) {
                    await api.deleteProject(p.id);
                    await load();
                    onSaved?.();
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit project" : "New project"}
        wide
      >
        {editing && (
          <div className="flex flex-col gap-4">
            <Field label="Title">
              <TextInput
                value={editing.title ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
                placeholder="Project Name"
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Start (optional)">
                <MonthYearPicker
                  value={editing.start ?? ""}
                  onChange={(v) => setEditing({ ...editing, start: v })}
                />
              </Field>
              <Field label="End (optional)">
                <MonthYearPicker
                  value={
                    (editing.end ?? "") === PRESENT ? "" : (editing.end ?? "")
                  }
                  disabled={(editing.end ?? "") === PRESENT}
                  onChange={(v) => setEditing({ ...editing, end: v })}
                />
                <label className="mt-1.5 flex items-center gap-2 text-sm text-ink-soft">
                  <input
                    type="checkbox"
                    checked={(editing.end ?? "") === PRESENT}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        end: e.target.checked ? PRESENT : "",
                      })
                    }
                    className="accent-accent"
                  />
                  Ongoing (Present)
                </label>
              </Field>
            </div>
            <BulletField
              bullets={editing.bullets ?? []}
              onChange={(bullets) => setEditing({ ...editing, bullets })}
            />
            <Button
              variant="primary"
              className="self-end"
              onClick={() => save(editing)}
            >
              Save
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ─── EDUCATION ─────────────────────────────────────────────────────────────
function EducationPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<Education[]>([]);
  const [editing, setEditing] = useState<Partial<Education> | null>(null);
  const load = () => api.listEducation().then(setItems);
  useEffect(() => {
    load();
  }, []);
  const save = async (e: Partial<Education>) => {
    if (e.id) await api.updateEducation(e.id, e);
    else await api.createEducation(e);
    setEditing(null);
    await load();
    onSaved?.();
    toast("Education saved");
  };
  const dnd = useReorder(items, setItems, (ids) =>
    api.reorder("education", ids).then(() => onSaved?.()),
  );
  const flip = useFlip(items.map((i) => i.id).join(","));
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-soft">
          {items.length} entries · drag <span className="font-mono">⠿</span> to
          reorder
        </p>
        <Button
          variant="primary"
          onClick={() => setEditing({ degree: "", institution: "" })}
        >
          + Add education
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        {items.map((e) => (
          <div
            key={e.id}
            ref={flip(e.id)}
            onDragOver={dnd.onItemDragOver(e.id)}
            onDrop={dnd.onDragEnd}
            className={`card flex items-start justify-between gap-4 p-4 ${
              e.enabled ? "" : "opacity-55"
            } ${dnd.dragId === e.id ? "opacity-40 ring-2 ring-accent" : ""}`}
          >
            <div className="flex items-start gap-3">
              <DragHandle
                onDragStart={() => dnd.onHandleDragStart(e.id)}
                onDragEnd={dnd.onDragEnd}
              />
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-lg leading-tight">
                    {e.degree}
                  </h3>
                  {!e.enabled && <Tag>hidden</Tag>}
                </div>
                <p className="font-mono text-xs text-ink-faint">
                  {e.institution}
                </p>
                <p className="mt-1 text-sm text-ink-soft">
                  {e.grade} {e.note && `· ${e.note}`}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await api.updateEducation(e.id, {
                    ...e,
                    enabled: !e.enabled,
                  });
                  await load();
                  onSaved?.();
                }}
              >
                {e.enabled ? "Hide" : "Show"}
              </Button>
              <Button variant="outline" onClick={() => setEditing(e)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  if (confirm("Delete?")) {
                    await api.deleteEducation(e.id);
                    await load();
                    onSaved?.();
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit education" : "New education"}
      >
        {editing && (
          <div className="flex flex-col gap-4">
            <Field label="Degree">
              <TextInput
                value={editing.degree ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, degree: e.target.value })
                }
                placeholder="Degree, Field of Study"
              />
            </Field>
            <Field label="Institution">
              <TextInput
                value={editing.institution ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, institution: e.target.value })
                }
                placeholder="Institution Name"
              />
            </Field>
            <Field label="Grade / honors">
              <TextInput
                value={editing.grade ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, grade: e.target.value })
                }
                placeholder="Optional — e.g. GPA 3.9 / 4.0 or honors"
              />
            </Field>
            <Field label="Note">
              <TextInput
                value={editing.note ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, note: e.target.value })
                }
                placeholder="Optional — e.g. relevant coursework"
              />
            </Field>
            <Button
              variant="primary"
              className="self-end"
              onClick={() => save(editing)}
            >
              Save
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ─── SKILLS ─────────────────────────────────────────────────────────────────
function SkillsPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [cats, setCats] = useState<SkillCategory[]>([]);
  const [required, setRequired] = useState<string[]>([]);
  const [reqInput, setReqInput] = useState("");
  const load = () =>
    Promise.all([api.listSkillCategories(), api.getRequiredSkills()]).then(
      ([c, r]) => {
        setCats(c);
        setRequired(r);
      },
    );
  useEffect(() => {
    load();
  }, []);

  const saveCat = async (c: SkillCategory) => {
    await api.updateSkillCategory(c.id, c);
    onSaved?.();
    toast("Category saved");
  };
  const addCat = async () => {
    await api.createSkillCategory({ name: "New category", skills: [] });
    await load();
    onSaved?.();
  };
  const saveRequired = async (next: string[]) => {
    setRequired(next);
    await api.setRequiredSkills(next);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg">Skills pool</h3>
          <Button variant="outline" onClick={addCat}>
            + Category
          </Button>
        </div>
        <div className="flex flex-col gap-3">
          {cats.map((c) => (
            <div
              key={c.id}
              className={`card p-4 ${c.enabled ? "" : "opacity-55"}`}
            >
              <div className="mb-2 flex items-center gap-2">
                <TextInput
                  value={c.name}
                  onChange={(e) =>
                    setCats((cs) =>
                      cs.map((x) =>
                        x.id === c.id ? { ...x, name: e.target.value } : x,
                      ),
                    )
                  }
                  className="max-w-xs font-display"
                />
                <Button variant="primary" onClick={() => saveCat(c)}>
                  Save
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    const next = { ...c, enabled: !c.enabled };
                    setCats((cs) => cs.map((x) => (x.id === c.id ? next : x)));
                    await api.updateSkillCategory(c.id, next);
                    onSaved?.();
                  }}
                >
                  {c.enabled ? "Hide" : "Show"}
                </Button>
                <Button
                  variant="ghost"
                  onClick={async () => {
                    if (confirm("Delete category?")) {
                      await api.deleteSkillCategory(c.id);
                      await load();
                      onSaved?.();
                    }
                  }}
                >
                  ×
                </Button>
              </div>
              <TextArea
                rows={2}
                value={c.skills.join(", ")}
                onChange={(e) =>
                  setCats((cs) =>
                    cs.map((x) =>
                      x.id === c.id
                        ? {
                            ...x,
                            skills: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }
                        : x,
                    ),
                  )
                }
                className="font-mono text-[0.78rem]"
                placeholder="comma, separated, skills"
              />
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-4 font-display text-lg">Always include</h3>
        <div className="card p-4">
          <p className="mb-3 text-xs text-ink-soft">
            These skills appear on every tailored resume regardless of the JD.
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {required.map((s) => (
              <Tag
                key={s}
                tone="accent"
                onRemove={() => saveRequired(required.filter((x) => x !== s))}
              >
                {s}
              </Tag>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reqInput.trim()) {
                saveRequired([...required, reqInput.trim()]);
                setReqInput("");
              }
            }}
          >
            <TextInput
              value={reqInput}
              onChange={(e) => setReqInput(e.target.value)}
              placeholder="Add a required skill + Enter"
            />
          </form>
        </div>
      </div>
    </div>
  );
}

// ─── CUSTOM SECTIONS ──────────────────────────────────────────────────────
function CustomPanel({ onSaved }: { onSaved?: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<CustomSection[]>([]);
  const [editing, setEditing] = useState<Partial<CustomSection> | null>(null);
  const load = () => api.listCustomSections().then(setItems);
  useEffect(() => {
    load();
  }, []);
  const save = async (c: Partial<CustomSection>) => {
    const payload = {
      ...c,
      entries: (c.entries ?? []).map((en) => ({
        ...en,
        bullets: cleanBullets(en.bullets),
      })),
    };
    if (payload.id) await api.updateCustomSection(payload.id, payload);
    else await api.createCustomSection(payload);
    setEditing(null);
    await load();
    onSaved?.();
    toast("Section saved");
  };
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-soft">
          Publications, patents, awards — toggle which appear on the resume.
        </p>
        <Button
          variant="primary"
          onClick={() =>
            setEditing({
              title: "",
              entries: [
                { heading: "", meta: "", bullets: [...DEFAULT_BULLETS] },
              ],
              enabled: true,
            })
          }
        >
          + Add section
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        {items.map((c) => (
          <div
            key={c.id}
            className="card flex items-start justify-between gap-4 p-4"
          >
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-lg leading-tight">
                  {c.title}
                </h3>
                {c.enabled ? (
                  <Tag tone="pine">on resume</Tag>
                ) : (
                  <Tag>hidden</Tag>
                )}
              </div>
              <p className="mt-1 text-sm text-ink-soft">
                {c.entries.length} entr(y/ies)
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await api.updateCustomSection(c.id, {
                    ...c,
                    enabled: !c.enabled,
                  });
                  await load();
                  onSaved?.();
                }}
              >
                {c.enabled ? "Hide" : "Show"}
              </Button>
              <Button variant="outline" onClick={() => setEditing(c)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  if (confirm("Delete section?")) {
                    await api.deleteCustomSection(c.id);
                    await load();
                    onSaved?.();
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit section" : "New section"}
        wide
      >
        {editing && (
          <div className="flex flex-col gap-4">
            <Field label="Section title">
              <TextInput
                value={editing.title ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
                placeholder="e.g. Publications, Awards, Certifications"
              />
            </Field>
            {(editing.entries ?? []).map((entry, i) => (
              <div key={i} className="card bg-paper-deep/40 p-3">
                <Field label="Heading">
                  <TextInput
                    value={entry.heading}
                    onChange={(e) => {
                      const entries = [...editing.entries!];
                      entries[i] = { ...entry, heading: e.target.value };
                      setEditing({ ...editing, entries });
                    }}
                    placeholder="Entry title, e.g. the award or publication name"
                  />
                </Field>
                <div className="mt-2">
                  <Field label="Meta line">
                    <TextInput
                      value={entry.meta}
                      onChange={(e) => {
                        const entries = [...editing.entries!];
                        entries[i] = { ...entry, meta: e.target.value };
                        setEditing({ ...editing, entries });
                      }}
                      placeholder="Optional — e.g. issuer, venue, or date"
                    />
                  </Field>
                </div>
                <div className="mt-2">
                  <BulletField
                    bullets={entry.bullets}
                    onChange={(bullets) => {
                      const entries = [...editing.entries!];
                      entries[i] = { ...entry, bullets };
                      setEditing({ ...editing, entries });
                    }}
                  />
                </div>
              </div>
            ))}
            <Button
              variant="outline"
              className="self-start"
              onClick={() =>
                setEditing({
                  ...editing,
                  entries: [
                    ...(editing.entries ?? []),
                    { heading: "", meta: "", bullets: [...DEFAULT_BULLETS] },
                  ],
                })
              }
            >
              + Add entry
            </Button>
            <Button
              variant="primary"
              className="self-end"
              onClick={() => save(editing)}
            >
              Save section
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ─── LAYOUT (section order + show/hide) ───────────────────────────────────────
function LayoutPanel({ onSaved }: { onSaved?: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [items, setItems] = useState<LayoutItem[]>([]);

  useEffect(() => {
    api.getProfile().then((p) => {
      setProfile(p);
      setItems(normalizeLayout(p.settings?.section_layout));
    });
  }, []);

  const persist = async (next: LayoutItem[]) => {
    setItems(next);
    if (!profile) return;
    const section_layout = next.map(({ key, enabled }) => ({ key, enabled }));
    const updated = await api.updateProfile({
      settings: { ...(profile.settings ?? {}), section_layout },
    });
    setProfile(updated);
    onSaved?.();
  };

  const dnd = useReorder(items, setItems, (ids) => {
    const byId = new Map(items.map((i) => [i.id, i]));
    persist(ids.map((id) => byId.get(id)).filter(Boolean) as LayoutItem[]);
  });
  const flip = useFlip(items.map((i) => i.id).join(","));

  if (!profile) return <Spinner label="Loading…" />;

  const toggle = (it: LayoutItem) =>
    persist(
      items.map((x) => (x.id === it.id ? { ...x, enabled: !x.enabled } : x)),
    );

  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-sm text-ink-soft">
        Drag <span className="font-mono">⠿</span> to reorder resume sections, or
        hide ones you don't want. Header and Summary always stay pinned at the
        top.
      </p>
      <div className="flex flex-col gap-3">
        {items.map((it) => (
          <div
            key={it.id}
            ref={flip(it.id)}
            onDragOver={dnd.onItemDragOver(it.id)}
            onDrop={dnd.onDragEnd}
            className={`card flex items-center justify-between gap-4 p-4 ${
              it.enabled ? "" : "opacity-55"
            } ${dnd.dragId === it.id ? "opacity-40 ring-2 ring-accent" : ""}`}
          >
            <div className="flex items-center gap-3">
              <DragHandle
                onDragStart={() => dnd.onHandleDragStart(it.id)}
                onDragEnd={dnd.onDragEnd}
              />
              <h3 className="font-display text-lg leading-tight">
                {SECTION_LABEL[it.key]}
              </h3>
              {!it.enabled && <Tag>hidden</Tag>}
            </div>
            <Button variant="outline" onClick={() => toggle(it)}>
              {it.enabled ? "Hide" : "Show"}
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-4 font-mono text-[0.7rem] text-ink-faint">
        Header · Summary ·{" "}
        {items
          .filter((i) => i.enabled)
          .map((i) => SECTION_LABEL[i.key])
          .join(" · ") || "(no sections shown)"}
      </p>
    </div>
  );
}
