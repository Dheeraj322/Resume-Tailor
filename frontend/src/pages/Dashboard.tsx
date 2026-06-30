import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Application, type LLMStatus } from "../api/client";
import { openPdf, downloadPdf } from "../api/pdf";
import PageHeader from "../components/PageHeader";
import { Button, Empty, Spinner, Tag, useConfirm, useToast } from "../components/ui";

export default function Dashboard() {
  const nav = useNavigate();
  const toast = useToast();
  const confirmDialog = useConfirm();
  const askOverwrite = (message: string) =>
    confirmDialog({
      title: "File already exists",
      message,
      confirmLabel: "Save anyway",
      cancelLabel: "Cancel",
    });
  const [apps, setApps] = useState<Application[]>([]);
  const [trash, setTrash] = useState<Application[]>([]);
  const [view, setView] = useState<"active" | "trash">("active");
  const [llm, setLlm] = useState<LLMStatus | null>(null);
  const [loading, setLoading] = useState(true);
  // null = "All companies"; otherwise the selected org name to filter by.
  const [activeOrg, setActiveOrg] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "compiled" | "draft" | "failed">("all");
  const [sort, setSort] = useState<"newest" | "oldest" | "company" | "role">("newest");
  const [companiesOpen, setCompaniesOpen] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectMode, setSelectMode] = useState(false);

  const load = () => {
    Promise.all([api.listApplications(), api.llmStatus(), api.listTrash()])
      .then(([a, l, t]) => {
        setApps(a);
        setLlm(l);
        setTrash(t);
      })
      .catch((e) => toast(e.message, "err"))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  // Re-fetch the active list and recycle bin after a mutation, keeping both in sync.
  const refresh = () =>
    Promise.all([api.listApplications(), api.listTrash()])
      .then(([a, t]) => {
        setApps(a);
        setTrash(t);
      })
      .catch((e) => toast(e.message, "err"));

  // Soft delete → moves the resume to the recycle bin (restorable).
  const remove = async (id: number) => {
    if (!confirm("Move this resume to the recycle bin? You can restore it later.")) return;
    await api.deleteApplication(id);
    setSelected((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
    await refresh();
    toast("Moved to recycle bin");
  };

  // ─── Recycle bin actions ────────────────────────────────────────────────────
  const restore = async (a: Application) => {
    await api.restoreApplication(a.id);
    await refresh();
    toast("Restored to applications");
  };

  const purge = async (a: Application) => {
    if (
      !confirm(
        "Permanently delete this resume? This cannot be undone — the PDF and all its data will be erased.",
      )
    )
      return;
    await api.permanentDeleteApplication(a.id);
    await refresh();
    toast("Permanently deleted");
  };

  const emptyBin = async () => {
    if (!trash.length) return;
    if (
      !confirm(
        `Permanently delete all ${trash.length} resume(s) in the recycle bin? This cannot be undone — every PDF and folder is erased for good.`,
      )
    )
      return;
    await api.emptyTrash();
    await refresh();
    toast("Recycle bin emptied");
  };

  // ─── Selection + bulk actions ───────────────────────────────────────────────
  const toggleSelect = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const selectedApps = () => apps.filter((a) => selected.has(a.id));
  const clearSelection = () => setSelected(new Set());
  const exitSelect = () => {
    setSelected(new Set());
    setSelectMode(false);
  };

  const pdfName = (a: Application) =>
    `${a.org || "resume"}_${a.role || ""}`
      .replace(/[^\w.-]+/g, "_")
      .replace(/^_+|_+$/g, "") + ".pdf";

  const bulkOpen = async () => {
    const withPdf = selectedApps().filter((a) => a.pdf_path);
    if (!withPdf.length) return toast("None of the selected have a compiled PDF.", "err");
    for (const a of withPdf) {
      try {
        await openPdf(a.id);
      } catch {
        toast(`Couldn't open ${a.org || "PDF"}.`, "err");
      }
    }
  };

  const bulkDownload = async () => {
    const withPdf = selectedApps().filter((a) => a.pdf_path);
    if (!withPdf.length) return toast("None of the selected have a compiled PDF.", "err");
    let last: string | null = null;
    let count = 0;
    for (const a of withPdf) {
      try {
        const saved = await downloadPdf(a.id, pdfName(a), askOverwrite);
        if (saved) {
          last = saved;
          count++;
        }
      } catch {
        toast(`Couldn't download ${a.org || "PDF"}.`, "err");
      }
    }
    if (count === 1 && last) toast(`Saved ${last}`);
    else if (count > 1) toast(`Saved ${count} PDF(s).`);
  };

  const downloadOne = async (a: Application) => {
    try {
      const saved = await downloadPdf(a.id, pdfName(a), askOverwrite);
      if (saved) toast(`Saved ${saved}`);
    } catch {
      toast("Couldn't download the PDF.", "err");
    }
  };

  const openOne = async (a: Application) => {
    try {
      await openPdf(a.id);
    } catch {
      toast("Couldn't open the PDF.", "err");
    }
  };

  const bulkDelete = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    if (!confirm(`Move ${ids.length} resume(s) to the recycle bin?`)) return;
    await Promise.all(ids.map((id) => api.deleteApplication(id).catch(() => null)));
    clearSelection();
    await refresh();
    toast(`Moved ${ids.length} resume(s) to the recycle bin.`);
  };

  // Companies applied to, with a per-org count, sorted by most applications.
  const companies = (() => {
    const counts = new Map<string, number>();
    for (const a of apps) {
      const org = a.org?.trim() || "—";
      counts.set(org, (counts.get(org) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  })();

  const prettyOrg = (o: string) => o.replace(/([a-z])([A-Z])/g, "$1 $2"); // CamelCase → spaced

  const q = query.trim().toLowerCase();
  const visible = apps
    .filter((a) => (activeOrg ? (a.org?.trim() || "—") === activeOrg : true))
    .filter((a) => (status === "all" ? true : a.status === status))
    .filter((a) => {
      if (!q) return true;
      // Search across role, company, and the stored job-description text.
      const hay = `${a.role} ${prettyOrg(a.org || "")} ${a.org || ""} ${a.jd_text || ""}`.toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => {
      if (sort === "company") return (a.org || "").localeCompare(b.org || "");
      if (sort === "role") return (a.role || "").localeCompare(b.role || "");
      const ta = a.created_at ? Date.parse(a.created_at) : 0;
      const tb = b.created_at ? Date.parse(b.created_at) : 0;
      return sort === "oldest" ? ta - tb : tb - ta;
    });

  const filtersActive = !!q || status !== "all" || activeOrg !== null;
  const resetFilters = () => {
    setQuery("");
    setStatus("all");
    setActiveOrg(null);
  };

  return (
    <div>
      <PageHeader
        index="01"
        title="Dashboard"
        subtitle="Your tailoring history. Every application keeps its JD, the model's decisions, and the rendered PDF."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={view === "trash" ? "primary" : "outline"}
              onClick={() => setView((v) => (v === "trash" ? "active" : "trash"))}
            >
              {view === "trash" ? "← Applications" : `Recycle bin${trash.length ? ` (${trash.length})` : ""}`}
            </Button>
            <Button variant="primary" onClick={() => nav("/tailor")}>
              + New tailoring
            </Button>
          </div>
        }
      />

      {llm && !llm.configured && (
        <div className="card mb-6 rise border-accent/40 bg-accent-wash p-4 text-sm text-accent-deep">
          <strong className="font-display">No LLM key detected.</strong> Set{" "}
          <span className="font-mono">ANTHROPIC_API_KEY</span> (recommended) or{" "}
          <span className="font-mono">GROQ_API_KEY</span> to enable tailoring. See Settings.
        </div>
      )}
      {llm && !llm.latex_available && (
        <div className="card mb-6 rise border-accent/40 bg-accent-wash p-4 text-sm text-accent-deep">
          <strong className="font-display">latexmk not found.</strong> Install MacTeX / TeX Live to
          compile PDFs.
        </div>
      )}

      <div className="rise mb-6 grid grid-cols-2 gap-4">
        <Stat label="Applications" value={apps.length} />
        <Stat
          label="Engine"
          value={llm?.active_provider ?? "—"}
          mono
        />
      </div>

      {view === "trash" ? (
        <div className="rise flex flex-col gap-3">
          <div className="card flex flex-wrap items-center gap-3 border-accent/40 bg-accent-wash p-4">
            <div className="min-w-0">
              <div className="font-display text-lg leading-tight">Recycle bin</div>
              <p className="mt-0.5 text-sm text-ink-soft">
                Deleted resumes stay here until you empty the bin. Restore one to send
                it back, or delete it permanently — that erases the PDF and its folder
                for good.
              </p>
            </div>
            {trash.length > 0 && (
              <Button variant="primary" className="ml-auto" onClick={emptyBin}>
                Empty recycle bin ({trash.length})
              </Button>
            )}
          </div>

          {trash.length === 0 ? (
            <Empty
              title="Recycle bin is empty"
              hint="Deleted resumes appear here, where you can restore or permanently remove them."
            />
          ) : (
            trash.map((a, i) => (
              <div
                key={a.id}
                className="card flex items-center justify-between gap-4 p-4"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg leading-tight">
                      {a.role.replace(/_/g, " ") || "Untitled role"}
                    </h3>
                    <StatusTag status={a.status} />
                  </div>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    <span className="font-mono">{a.org || "—"}</span>
                    {a.deleted_at &&
                      ` · deleted ${new Date(a.deleted_at).toLocaleDateString()}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button variant="outline" onClick={() => restore(a)}>
                    Restore
                  </Button>
                  <Button variant="ghost" onClick={() => purge(a)}>
                    Delete forever
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : loading ? (
        <Spinner label="Loading applications…" />
      ) : apps.length === 0 ? (
        <Empty
          title="No applications yet"
          hint="Paste a job description in Tailor to generate your first resume."
        />
      ) : (
        <div
          className={`rise grid gap-6 transition-[grid-template-columns] duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)] ${
            companiesOpen ? "md:grid-cols-[15rem_minmax(0,1fr)]" : "md:grid-cols-[2.5rem_minmax(0,1fr)]"
          }`}
        >
          {/* Companies side menu */}
          <aside className="md:sticky md:top-6 md:self-start">
            {companiesOpen ? (
              <div className="fade-in">
                <div className="mb-2 flex items-center justify-between">
                  <span className="label flex items-center gap-1.5">
                    Companies
                    <span className="font-mono text-ink-faint">({companies.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCompaniesOpen(false)}
                    title="Collapse companies"
                    className="flex h-7 w-7 items-center justify-center rounded-[var(--radius)] border border-line-strong bg-panel text-ink-soft hover:border-ink hover:text-accent"
                  >
                    ‹
                  </button>
                </div>
                <div className="card overflow-hidden">
                  <CompanyItem
                    label="All companies"
                    count={apps.length}
                    active={activeOrg === null}
                    onClick={() => setActiveOrg(null)}
                  />
                  <div className="max-h-[60vh] overflow-y-auto">
                    {companies.map(([org, count]) => (
                      <CompanyItem
                        key={org}
                        label={prettyOrg(org)}
                        count={count}
                        active={activeOrg === org}
                        onClick={() => setActiveOrg(org)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              // Collapsed: a thin rail with a prominent expand button.
              <button
                type="button"
                onClick={() => setCompaniesOpen(true)}
                title="Show companies"
                className="fade-in flex h-28 w-full flex-col items-center justify-center gap-2 rounded-[var(--radius)] border border-line-strong bg-panel text-ink-soft shadow-[2px_2px_0_var(--color-line-strong)] hover:border-ink hover:text-accent"
              >
                <span className="text-lg leading-none">›</span>
                <span
                  className="label !mb-0 tracking-[0.15em]"
                  style={{ writingMode: "vertical-rl" }}
                >
                  Companies ({companies.length})
                </span>
              </button>
            )}
          </aside>

          {/* Applications (filtered + searched) */}
          <div className="flex flex-col gap-3">
            {/* Search + filters toolbar */}
            <div className="card flex flex-wrap items-center gap-2 p-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search role, company, or job description…"
                className="min-w-[12rem] flex-1 rounded-[var(--radius)] border border-line bg-panel px-3 py-2 text-sm focus-ring"
              />
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className="rounded-[var(--radius)] border border-line bg-panel px-2.5 py-2 text-sm focus-ring"
              >
                <option value="all">All statuses</option>
                <option value="compiled">Compiled</option>
                <option value="draft">Draft</option>
                <option value="failed">Failed</option>
              </select>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                className="rounded-[var(--radius)] border border-line bg-panel px-2.5 py-2 text-sm focus-ring"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="company">Company A–Z</option>
                <option value="role">Role A–Z</option>
              </select>
              {filtersActive && (
                <Button variant="ghost" onClick={resetFilters}>
                  Reset
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3 px-1 text-sm text-ink-soft">
              {selectMode && visible.length > 0 && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={visible.every((a) => selected.has(a.id))}
                    ref={(el) => {
                      if (el)
                        el.indeterminate =
                          visible.some((a) => selected.has(a.id)) &&
                          !visible.every((a) => selected.has(a.id));
                    }}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        visible.forEach((a) => (e.target.checked ? n.add(a.id) : n.delete(a.id)));
                        return n;
                      })
                    }
                  />
                  Select all
                </label>
              )}
              <span>
                {visible.length} of {apps.length} application{apps.length > 1 ? "s" : ""}
                {activeOrg && (
                  <>
                    {" · "}
                    <strong className="text-ink">{prettyOrg(activeOrg)}</strong>
                  </>
                )}
              </span>
              {apps.length > 0 &&
                (selectMode ? (
                  <Button variant="ghost" className="ml-auto" onClick={exitSelect}>
                    Done
                  </Button>
                ) : (
                  <Button variant="ghost" className="ml-auto" onClick={() => setSelectMode(true)}>
                    Select
                  </Button>
                ))}
            </div>

            {/* Bulk action bar — appears when items are selected */}
            {selectMode && selected.size > 0 && (
              <div className="card fade-in sticky top-2 z-10 flex flex-wrap items-center gap-2 border-accent/40 bg-accent-wash p-3">
                <span className="text-sm font-medium text-accent-deep">
                  {selected.size} selected
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button variant="outline" onClick={bulkOpen}>
                    Open all ↗
                  </Button>
                  <Button variant="outline" onClick={bulkDownload}>
                    Download
                  </Button>
                  <Button variant="outline" onClick={bulkDelete}>
                    Delete
                  </Button>
                  <Button variant="ghost" onClick={clearSelection}>
                    Clear
                  </Button>
                </div>
              </div>
            )}

            {visible.length === 0 ? (
              <Empty title="No matches" hint="Try a different search or reset the filters." />
            ) : (
              visible.map((a, i) => (
              <div
                key={a.id}
                className={`card flex items-center justify-between gap-4 p-4 transition-shadow hover:shadow-[3px_3px_0_var(--color-line-strong)] ${
                  selectMode && selected.has(a.id) ? "ring-2 ring-accent" : ""
                }`}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {selectMode && (
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-accent"
                      checked={selected.has(a.id)}
                      onChange={() => toggleSelect(a.id)}
                    />
                  )}
                  <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg leading-tight">
                      {a.role.replace(/_/g, " ") || "Untitled role"}
                    </h3>
                    <StatusTag status={a.status} />
                  </div>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    <span className="font-mono">{a.org || "—"}</span>
                    {a.page_count != null && ` · ${a.page_count} page${a.page_count > 1 ? "s" : ""}`}
                    {a.created_at && ` · ${new Date(a.created_at).toLocaleDateString()}`}
                  </p>
                  {a.pdf_path && (
                    <p className="mt-0.5 truncate font-mono text-xs text-ink-faint" title={a.pdf_path}>
                      {a.pdf_path}
                    </p>
                  )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {a.pdf_path && (
                    <>
                      <Button variant="outline" onClick={() => openOne(a)}>
                        Open PDF ↗
                      </Button>
                      <Button variant="outline" onClick={() => downloadOne(a)}>
                        Download
                      </Button>
                    </>
                  )}
                  <Button variant="ghost" onClick={() => remove(a.id)}>
                    Delete
                  </Button>
                </div>
              </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CompanyItem({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-2 border-b border-line px-3 py-2.5 text-left text-sm transition-colors last:border-0 ${
        active ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-deep hover:text-ink"
      }`}
    >
      <span className="min-w-0 truncate font-medium">{label}</span>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[0.65rem] ${
          active ? "bg-paper/20 text-paper" : "bg-paper-deep text-ink-faint"
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function Stat({ label, value, mono }: { label: string; value: string | number; mono?: boolean }) {
  return (
    <div className="card p-4">
      <div className="label mb-1">{label}</div>
      <div className={`text-2xl ${mono ? "font-mono lowercase" : "font-display"}`}>{value}</div>
    </div>
  );
}


function StatusTag({ status }: { status: string }) {
  if (status === "compiled") return <Tag tone="pine">compiled</Tag>;
  if (status === "failed") return <Tag tone="accent">failed</Tag>;
  return <Tag>draft</Tag>;
}
