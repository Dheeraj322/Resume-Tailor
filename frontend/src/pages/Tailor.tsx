import { useEffect, useRef, useState } from "react";
import {
  api,
  type CompileResponse,
  type Decisions,
  type Experience,
  type Project,
} from "../api/client";
import { downloadPdf } from "../api/pdf";
import PageHeader from "../components/PageHeader";
import { Button, Field, Label, Spinner, Tag, TextArea, TextInput, useConfirm, useToast } from "../components/ui";

// Tailor results persist for the browser-tab session so navigating away and back
// (or a reload) doesn't lose them — they only clear on a new Tailor run or Clear.
const TAILOR_KEY = "ria.tailorState";
function readSavedTailor(): Record<string, any> {
  try {
    return JSON.parse(sessionStorage.getItem(TAILOR_KEY) || "null") || {};
  } catch {
    return {};
  }
}

export default function Tailor() {
  const toast = useToast();
  const confirmDialog = useConfirm();
  const [saved] = useState(readSavedTailor); // snapshot from sessionStorage, once
  const [jd, setJd] = useState<string>(saved.jd ?? "");
  const [pageLimit, setPageLimit] = useState<number>(saved.pageLimit ?? 1);
  const [optimizeSkills, setOptimizeSkills] = useState<boolean>(saved.optimizeSkills ?? false);
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [appId, setAppId] = useState<number | null>(saved.appId ?? null);
  const [decisions, setDecisions] = useState<Decisions | null>(saved.decisions ?? null);
  const [errors, setErrors] = useState<string[]>(saved.errors ?? []);
  const [provider, setProvider] = useState<string>(saved.provider ?? "");
  const [tailoring, setTailoring] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [result, setResult] = useState<CompileResponse | null>(saved.result ?? null);
  // Cache-buster for the preview iframe, bumped only when a new PDF is compiled —
  // NOT on every render (otherwise the iframe reloads on every click/keystroke).
  const [pdfToken, setPdfToken] = useState<number>(saved.pdfToken ?? 0);
  // Don't auto-compile on the first render when results were restored — that
  // would be an unwanted refresh of an already-good preview.
  const skipAutoCompile = useRef<boolean>(saved.result != null);
  // Monotonic id so overlapping auto-compiles never show a stale (earlier) result.
  const compileSeq = useRef(0);
  // Upper limit on selected projects, from Settings (num_projects). The LLM picks
  // this many; in the review the user can deselect but not exceed it.
  const [maxProjects, setMaxProjects] = useState(1);

  useEffect(() => {
    Promise.all([api.listExperiences(), api.listProjects(), api.getProfile()])
      .then(([e, p, prof]) => {
        setExperiences(e);
        setProjects(p);
        setMaxProjects(Math.max(0, Number(prof.settings?.num_projects ?? 1)));
      })
      .catch((e) => toast(e.message, "err"));
  }, []);

  // If restored results point at an application that no longer exists (deleted
  // from the Dashboard, or the DB was reseeded), drop the stale state so the
  // preview doesn't try to load a dead PDF URL (the "Application N not found" bug).
  useEffect(() => {
    if (appId == null) return;
    api.getApplication(appId).catch(() => {
      skipAutoCompile.current = false;
      setAppId(null);
      setDecisions(null);
      setResult(null);
      setErrors([]);
      setProvider("");
    });
    // run once on mount for the restored id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist results for the tab session so navigation/reload doesn't lose them.
  useEffect(() => {
    const bundle = { jd, pageLimit, optimizeSkills, appId, decisions, errors, provider, result, pdfToken };
    try {
      sessionStorage.setItem(TAILOR_KEY, JSON.stringify(bundle));
    } catch {
      /* storage full / unavailable — non-fatal */
    }
  }, [jd, pageLimit, optimizeSkills, appId, decisions, errors, provider, result, pdfToken]);

  const runTailor = async () => {
    if (!jd.trim()) return toast("Paste a job description first.", "err");
    setTailoring(true);
    setResult(null);
    try {
      const r = await api.tailor(jd, pageLimit, optimizeSkills);
      setAppId(r.application_id);
      setDecisions(r.decisions);
      setErrors(r.errors);
      setProvider(r.provider);
      if (!r.ok) toast("Tailored with warnings — review below.", "err");
      else toast(`Tailored by ${r.provider}.`);
    } catch (e: any) {
      toast(e.message, "err");
    } finally {
      setTailoring(false);
    }
  };

  const runCompile = async () => {
    if (!appId || !decisions) return;
    const seq = ++compileSeq.current;
    setCompiling(true);
    try {
      const r = await api.compile(appId, decisions, pageLimit);
      if (seq !== compileSeq.current) return; // superseded by a newer compile
      setResult(r);
      if (r.success) setPdfToken((n) => n + 1);
      else toast("Compilation failed — see log.", "err");
    } catch (e: any) {
      if (seq === compileSeq.current) toast(e.message, "err");
    } finally {
      if (seq === compileSeq.current) setCompiling(false);
    }
  };

  const clearTailor = () => {
    compileSeq.current++; // invalidate any in-flight compile
    setDecisions(null);
    setResult(null);
    setAppId(null);
    setErrors([]);
    setProvider("");
    toast("Cleared — paste a JD and tailor again.");
  };

  const set = (patch: Partial<Decisions>) => setDecisions((d) => (d ? { ...d, ...patch } : d));

  const toggleExp = (id: number) => {
    if (!decisions) return;
    const has = decisions.experiences.includes(id);
    set({
      experiences: has
        ? decisions.experiences.filter((x) => x !== id)
        : [...decisions.experiences, id],
    });
  };
  const moveExp = (id: number, dir: -1 | 1) => {
    if (!decisions) return;
    const arr = [...decisions.experiences];
    const i = arr.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set({ experiences: arr });
  };
  const toggleProj = (id: number) => {
    if (!decisions) return;
    const has = decisions.project.includes(id);
    if (!has && decisions.project.length >= maxProjects) {
      toast(`Up to ${maxProjects} project(s) — deselect one first (set the limit in Settings).`, "err");
      return;
    }
    set({ project: has ? decisions.project.filter((x) => x !== id) : [...decisions.project, id] });
  };

  // Auto-compile (debounced) on any decision/page-limit change — and once right
  // after tailoring. Each compile persists the latest decisions + PDF server-side.
  useEffect(() => {
    if (!appId || !decisions) return;
    if (skipAutoCompile.current) {
      skipAutoCompile.current = false; // restored results — keep them as-is
      return;
    }
    const t = setTimeout(() => runCompile(), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appId, pageLimit, JSON.stringify(decisions)]);

  return (
    <div>
      <PageHeader
        index="02"
        title="Tailor to a JD"
        subtitle="Paste a job description. The engine selects your best experiences and projects, then rewrites the title, summary opener, and skills — you review every call before it compiles."
      />

      {/* JD input */}
      <div className="card rise mb-6 p-5">
        <Field label="Job description">
          <TextArea
            rows={7}
            value={jd}
            onChange={(e) => setJd(e.target.value)}
            placeholder="Paste the full job description here…"
            className="font-mono text-[0.82rem]"
          />
        </Field>
        <div className="mt-4 flex items-end justify-between gap-4">
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <span className="label !mb-0">Page limit</span>
              <input
                type="number"
                min={1}
                max={3}
                value={pageLimit}
                onChange={(e) => setPageLimit(Number(e.target.value))}
                className="w-16 rounded-[var(--radius)] border border-line bg-panel px-2 py-1.5 text-center font-mono text-sm focus-ring"
              />
            </label>
            <label className="flex max-w-md items-start gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={optimizeSkills}
                onChange={(e) => setOptimizeSkills(e.target.checked)}
                className="mt-0.5 accent-accent"
              />
              <span>
                Optimize skills for ATS
                <span className="block font-mono text-[0.7rem] text-ink-faint">
                  Let the AI add role-relevant skills beyond your library to boost match — skills to
                  learn before the interview. Off = use only your real skills.
                </span>
              </span>
            </label>
          </div>
          <Button variant="primary" onClick={runTailor} disabled={tailoring}>
            {tailoring ? <Spinner label="Thinking…" /> : "Tailor →"}
          </Button>
        </div>
      </div>

      {decisions && (
        <div className="rise grid gap-6 lg:grid-cols-2">
          {/* Decisions / review */}
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xl">Review the decisions</h2>
              <Tag tone="pine">{provider}</Tag>
              <Button variant="ghost" className="ml-auto" onClick={clearTailor}>
                Clear
              </Button>
            </div>

            {errors.length > 0 && (
              <div className="card border-accent/40 bg-accent-wash p-3 text-sm text-accent-deep">
                <div className="label mb-1 !text-accent-deep">Validation warnings</div>
                <ul className="list-inside list-disc space-y-0.5">
                  {errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {decisions.reasoning && (
              <p className="border-l-2 border-accent pl-3 text-sm italic text-ink-soft">
                “{decisions.reasoning}”
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Header title">
                <TextInput
                  value={decisions.new_title}
                  onChange={(e) => set({ new_title: e.target.value })}
                />
              </Field>
              <Field label="Org (file name)">
                <TextInput
                  value={decisions.org_name}
                  onChange={(e) => set({ org_name: e.target.value })}
                />
              </Field>
              <Field label="Role (file name)">
                <TextInput
                  value={decisions.role_name}
                  onChange={(e) => set({ role_name: e.target.value })}
                />
              </Field>
            </div>

            {/* Experiences picker */}
            <div>
              <Label>Experiences — selected in order</Label>
              <div className="card divide-y divide-line">
                {experiences.map((e) => {
                  const pos = decisions.experiences.indexOf(e.id);
                  const sel = pos >= 0;
                  return (
                    <div
                      key={e.id}
                      className={`flex items-center gap-3 px-3 py-2 text-sm ${sel ? "bg-paper-deep/60" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleExp(e.id)}
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${
                          sel
                            ? "border-accent bg-accent text-white"
                            : "border-line-strong text-ink-faint hover:border-ink"
                        }`}
                      >
                        {sel ? pos + 1 : "+"}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{e.title}</div>
                        <div className="truncate font-mono text-xs text-ink-faint">
                          {e.company} · {e.start}
                        </div>
                      </div>
                      {sel && (
                        <div className="flex flex-col">
                          <button
                            type="button"
                            onClick={() => moveExp(e.id, -1)}
                            className="text-ink-faint hover:text-accent"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => moveExp(e.id, 1)}
                            className="text-ink-faint hover:text-accent"
                          >
                            ▼
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Projects picker */}
            <div>
              <Label>
                Projects — {decisions.project.length}/{maxProjects} selected
              </Label>
              <div className="card divide-y divide-line">
                {projects.map((p) => {
                  const pos = decisions.project.indexOf(p.id);
                  const sel = pos >= 0;
                  const atLimit = decisions.project.length >= maxProjects;
                  const blocked = !sel && atLimit;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-3 px-3 py-2 text-sm ${sel ? "bg-paper-deep/60" : blocked ? "opacity-45" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleProj(p.id)}
                        disabled={blocked}
                        title={blocked ? `Limit ${maxProjects} reached — deselect one first` : undefined}
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${
                          sel
                            ? "border-accent bg-accent text-white"
                            : blocked
                              ? "border-line cursor-not-allowed text-ink-faint"
                              : "border-line-strong text-ink-faint hover:border-ink"
                        }`}
                      >
                        {sel ? pos + 1 : "+"}
                      </button>
                      <div className="min-w-0 flex-1 truncate font-medium">{p.title}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Skills */}
            <Field label="Rendered skills (one category per line)">
              <TextArea
                rows={5}
                value={decisions.new_skills.join("\n")}
                onChange={(e) => set({ new_skills: e.target.value.split("\n") })}
                className="font-mono text-[0.78rem]"
              />
            </Field>

            <div className="flex items-center gap-3">
              <Button variant="primary" onClick={runCompile} disabled={compiling}>
                {compiling ? <Spinner label="Compiling…" /> : "Recompile now"}
              </Button>
              <span className="font-mono text-[0.7rem] text-ink-faint">
                Auto-compiles &amp; saves as you edit
              </span>
            </div>
          </div>

          {/* Preview */}
          <div className="flex flex-col gap-3 lg:sticky lg:top-6 lg:self-start">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xl">Preview</h2>
              {compiling && <Spinner label="Updating…" />}
            </div>
            {result?.success && result.pdf_url ? (
              <>
                <div className="flex items-center gap-2 text-sm text-ink-soft">
                  <Tag tone="pine">{result.page_count} page(s)</Tag>
                  {result.trims_applied.map((t, i) => (
                    <Tag key={i}>{t}</Tag>
                  ))}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const saved = await downloadPdf(
                          result.application_id,
                          "resume.pdf",
                          (message) =>
                            confirmDialog({
                              title: "File already exists",
                              message,
                              confirmLabel: "Save anyway",
                              cancelLabel: "Cancel",
                            }),
                        );
                        if (saved) toast(`Saved ${saved}`);
                      } catch {
                        toast("Couldn't download the PDF.", "err");
                      }
                    }}
                    className="ml-auto underline decoration-accent underline-offset-2 hover:text-accent"
                  >
                    Download ↓
                  </button>
                </div>
                <iframe
                  title="resume preview"
                  // cache-buster MUST be in the query string, not the #fragment —
                  // a fragment-only change does not make the browser refetch the PDF.
                  src={`${result.pdf_url}?v=${pdfToken}#toolbar=0&navpanes=0`}
                  className="card h-[calc(100vh-10rem)] w-full bg-white"
                />
              </>
            ) : result && !result.success ? (
              <div className="card h-[calc(100vh-10rem)] overflow-auto border-accent/40 bg-accent-wash p-3">
                <div className="label mb-1 !text-accent-deep">Compilation failed</div>
                <pre className="whitespace-pre-wrap font-mono text-xs text-accent-deep">
                  {result.log_tail || result.error}
                </pre>
              </div>
            ) : (
              <div className="card flex h-[calc(100vh-10rem)] items-center justify-center text-center text-sm text-ink-faint">
                Compile to preview the rendered PDF here.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
