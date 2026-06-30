import { useEffect, useState } from "react";
import { api, type Profile, type Question } from "../api/client";
import PageHeader from "../components/PageHeader";
import { Button, Field, Label, Spinner, Tag, TextArea, TextInput, useToast } from "../components/ui";

export default function Onboarding() {
  const toast = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [wizard, setWizard] = useState(false);

  useEffect(() => {
    api.getProfile().then(setProfile);
  }, []);
  if (!profile) return <Spinner label="Loading profile…" />;

  const save = async () => {
    await api.updateProfile({
      name: profile.name,
      prompt_text: profile.prompt_text,
      settings: profile.settings,
      onboarded: true,
    });
    toast("Profile saved");
  };
  const resetToDefaults = async () => {
    if (
      profile.prompt_text.trim() &&
      !confirm("Replace the current tailoring instructions with the built-in defaults? Your text will be overwritten.")
    )
      return;
    const { prompt_text } = await api.getDefaultPrompt();
    setProfile({ ...profile, prompt_text });
    toast("Restored default instructions — review and save.");
  };
  const setSetting = (k: string, v: any) =>
    setProfile({ ...profile, settings: { ...profile.settings, [k]: v } });

  return (
    <div>
      <PageHeader
        index="04"
        title="Tailoring Profile"
        subtitle="The single most important setting: how YOU want your resume tailored. The engine follows this for every JD."
        actions={
          <Button variant={wizard ? "outline" : "primary"} onClick={() => setWizard((w) => !w)}>
            {wizard ? "Close wizard" : "Guided wizard"}
          </Button>
        }
      />

      {wizard ? (
        <Wizard
          existingPrompt={profile.prompt_text}
          onDone={(prompt_text, settings) => {
            setProfile({ ...profile, prompt_text, settings: { ...profile.settings, ...settings } });
            setWizard(false);
            toast("Draft applied — review and save.");
          }}
        />
      ) : (
        <div className="rise grid gap-6 lg:grid-cols-[1fr_18rem]">
          <div className="card p-5">
            <Field label="Tailoring instructions (sent to the model on every JD)">
              <TextArea
                rows={20}
                value={profile.prompt_text}
                onChange={(e) => setProfile({ ...profile, prompt_text: e.target.value })}
                className="font-mono text-[0.8rem] leading-relaxed"
              />
            </Field>
            <div className="mt-4 flex items-center gap-2">
              <Button variant="primary" onClick={save}>
                Save profile
              </Button>
              <Button variant="outline" onClick={resetToDefaults}>
                Reset to defaults
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="card p-4">
              <h3 className="mb-3 font-display text-base">Structured settings</h3>
              <div className="flex flex-col gap-3">
                <NumberSetting label="Experiences" value={profile.settings.num_experiences ?? 5} onChange={(v) => setSetting("num_experiences", v)} />
                <NumberSetting label="Projects" value={profile.settings.num_projects ?? 1} onChange={(v) => setSetting("num_projects", v)} />
                <NumberSetting label="Page limit" value={profile.settings.page_limit ?? 1} onChange={(v) => setSetting("page_limit", v)} />
                <div>
                  <Label>Title blocklist</Label>
                  <ChipEditor
                    items={profile.settings.title_blocklist ?? []}
                    onChange={(v) => setSetting("title_blocklist", v)}
                    placeholder="e.g. Intern"
                  />
                </div>
                <div>
                  <Label>Locked sections</Label>
                  <ChipEditor
                    items={profile.settings.locked_sections ?? []}
                    onChange={(v) => setSetting("locked_sections", v)}
                    placeholder="e.g. Education"
                  />
                </div>
              </div>
              <div className="mt-4">
                <Button variant="outline" className="w-full" onClick={save}>
                  Save settings
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NumberSetting({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between">
      <Label>{label}</Label>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20 rounded-[var(--radius)] border border-line bg-panel px-2 py-1.5 text-center font-mono text-sm focus-ring"
      />
    </div>
  );
}

function ChipEditor({
  items,
  onChange,
  placeholder,
}: {
  items: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [input, setInput] = useState("");
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {items.map((s) => (
          <Tag key={s} onRemove={() => onChange(items.filter((x) => x !== s))}>
            {s}
          </Tag>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) {
            onChange([...items, input.trim()]);
            setInput("");
          }
        }}
      >
        <TextInput value={input} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} />
      </form>
    </div>
  );
}

// ─── WIZARD ───────────────────────────────────────────────────────────────────
function Wizard({
  existingPrompt,
  onDone,
}: {
  existingPrompt: string;
  onDone: (prompt: string, settings: Record<string, any>) => void;
}) {
  const toast = useToast();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [step, setStep] = useState(0); // index into `sections` (+1 = review)
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [drafting, setDrafting] = useState(false);

  useEffect(() => {
    api.getQuestions().then((r) => setQuestions(r.questions));
  }, []);
  if (questions.length === 0) return <Spinner label="Loading questions…" />;

  // Group questions into ordered sections (preserving server order).
  const sections: { name: string; items: Question[] }[] = [];
  for (const q of questions) {
    const name = q.section ?? "Preferences";
    const last = sections[sections.length - 1];
    if (last && last.name === name) last.items.push(q);
    else sections.push({ name, items: [q] });
  }

  const onReview = step >= sections.length;
  const section = sections[Math.min(step, sections.length - 1)];
  const set = (key: string, v: any) => setAnswers((a) => ({ ...a, [key]: v }));

  const answered = (q: Question) => {
    const v = answers[q.key];
    if (Array.isArray(v)) return v.length > 0;
    return v !== undefined && String(v).trim() !== "";
  };
  // Block advancing only on unanswered *required* questions in this section.
  const blocking = onReview ? [] : section.items.filter((q) => !q.optional && !answered(q));

  const finish = async () => {
    setDrafting(true);
    try {
      const r = await api.draftProfile(answers, existingPrompt);
      onDone(r.prompt_text, r.settings);
    } catch (e: any) {
      toast(e.message, "err");
    } finally {
      setDrafting(false);
    }
  };

  return (
    <div className="rise mx-auto max-w-2xl">
      <p className="mb-4 text-sm text-ink-soft">
        Answer as much as feels useful — richer context means sharper tailoring. The result is{" "}
        <strong>merged into your existing instructions</strong>, not overwritten. Optional questions
        can be skipped.
      </p>

      {/* Section rail */}
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        {sections.map((s, i) => (
          <button
            key={s.name}
            onClick={() => setStep(i)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              i === step
                ? "bg-accent text-white"
                : i < step
                  ? "bg-accent-wash text-accent-deep"
                  : "bg-paper-deep text-ink-faint hover:text-ink-soft"
            }`}
          >
            {s.name}
          </button>
        ))}
        <button
          onClick={() => setStep(sections.length)}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            onReview ? "bg-ink text-paper" : "bg-paper-deep text-ink-faint hover:text-ink-soft"
          }`}
        >
          Review
        </button>
      </div>

      <div className="card p-6">
        {onReview ? (
          <ReviewStep questions={questions} answers={answers} />
        ) : (
          <>
            <div className="mb-1 label">
              Section {step + 1} / {sections.length}
            </div>
            <h2 className="mb-6 font-display text-2xl leading-snug">{section.name}</h2>
            <div className="flex flex-col gap-6">
              {section.items.map((q) => (
                <QuestionField
                  key={q.key}
                  q={q}
                  value={answers[q.key]}
                  onChange={(v) => set(q.key, v)}
                />
              ))}
            </div>
          </>
        )}

        <div className="mt-8 flex items-center justify-between">
          <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            ← Back
          </Button>
          {onReview ? (
            <Button variant="primary" onClick={finish} disabled={drafting}>
              {drafting ? <Spinner label="Drafting…" /> : "Generate & append ✦"}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={blocking.length > 0}
              title={blocking.length ? "Answer the required questions to continue" : undefined}
              onClick={() => setStep((s) => s + 1)}
            >
              {step === sections.length - 1 ? "Review →" : "Next →"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function QuestionField({
  q,
  value,
  onChange,
}: {
  q: Question;
  value: any;
  onChange: (v: any) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2">
        <Label>{q.question}</Label>
        {q.optional && <span className="text-xs text-ink-faint">optional</span>}
      </div>
      {q.help && <p className="mb-2 text-xs text-ink-soft">{q.help}</p>}

      {q.type === "choice" ? (
        <div className="flex flex-wrap gap-2">
          {q.options!.map((opt) => (
            <button key={opt} onClick={() => onChange(opt)}>
              <Tag tone={(value ?? q.default) === opt ? "accent" : "neutral"}>{opt}</Tag>
            </button>
          ))}
        </div>
      ) : q.type === "number" ? (
        <input
          type="number"
          min={0}
          value={value ?? q.default ?? ""}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-28 rounded-[var(--radius)] border border-line bg-panel px-3 py-2 text-center font-mono focus-ring"
        />
      ) : q.type === "list" ? (
        <ChipEditor
          items={Array.isArray(value) ? value : value ? String(value).split(",").map((s) => s.trim()).filter(Boolean) : []}
          onChange={onChange}
          placeholder={q.placeholder ?? "type and press Enter"}
        />
      ) : (
        <TextArea
          rows={3}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={q.placeholder}
        />
      )}
    </div>
  );
}

function ReviewStep({
  questions,
  answers,
}: {
  questions: Question[];
  answers: Record<string, any>;
}) {
  const fmt = (v: any) =>
    Array.isArray(v) ? v.join(", ") : v === undefined || String(v).trim() === "" ? "" : String(v);
  const filled = questions.filter((q) => fmt(answers[q.key]) !== "");
  return (
    <div>
      <div className="mb-1 label">Review</div>
      <h2 className="mb-2 font-display text-2xl leading-snug">Your answers</h2>
      <p className="mb-6 text-sm text-ink-soft">
        These become a CANDIDATE CONTEXT block merged into your tailoring instructions. You can
        still edit the result before saving.
      </p>
      {filled.length === 0 ? (
        <p className="text-sm text-ink-faint">Nothing answered yet — go back and fill in a few.</p>
      ) : (
        <dl className="flex flex-col divide-y divide-line">
          {filled.map((q) => (
            <div key={q.key} className="py-2.5">
              <dt className="text-xs font-medium text-ink-soft">{q.question}</dt>
              <dd className="mt-0.5 text-sm text-ink">{fmt(answers[q.key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
