import { useEffect, useState } from "react";
import {
  api,
  type LLMConfig,
  type LLMProviderPreset,
  type LLMTestResult,
  type Profile,
} from "../api/client";
import PageHeader from "../components/PageHeader";
import {
  Button,
  Field,
  Spinner,
  Tag,
  TextInput,
  useToast,
} from "../components/ui";

export default function Settings() {
  const toast = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    api.getProfile().then(setProfile);
  }, []);
  if (!profile) return <Spinner label="Loading…" />;

  const saveProfile = async () => {
    await api.updateProfile({ name: profile.name, settings: profile.settings });
    toast("Settings saved");
  };
  const setSetting = (k: string, v: any) =>
    setProfile({ ...profile, settings: { ...profile.settings, [k]: v } });

  // const browseExportDir = async () => {
  //   try {
  //     const { path } = await api.pickFolder();
  //     if (path) setSetting("export_dir", path);
  //   } catch (e: any) {
  //     toast(e.message ?? "Could not open folder picker", "err");
  //   }
  // };

  return (
    <div>
      <PageHeader
        index="05"
        title="Settings"
        subtitle="Choose and customize your LLM provider, set defaults, and configure output naming."
      />

      <div className="rise grid gap-6 lg:grid-cols-2">
        <LLMPanel />

        {/* Defaults */}
        <div className="card p-5">
          <h3 className="mb-4 font-display text-lg">Defaults</h3>
          <div className="flex flex-col gap-4">
            <Field label="Candidate name">
              <TextInput
                value={profile.name}
                onChange={(e) =>
                  setProfile({ ...profile, name: e.target.value })
                }
              />
            </Field>
            <Field label="Default page limit">
              <TextInput
                type="number"
                value={profile.settings.page_limit ?? 1}
                onChange={(e) =>
                  setSetting("page_limit", Number(e.target.value))
                }
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Experiences per resume">
                <TextInput
                  type="number"
                  min={1}
                  value={profile.settings.num_experiences ?? 5}
                  onChange={(e) =>
                    setSetting(
                      "num_experiences",
                      Math.max(1, Number(e.target.value)),
                    )
                  }
                />
              </Field>
              <Field label="Projects per resume">
                <TextInput
                  type="number"
                  min={0}
                  value={profile.settings.num_projects ?? 1}
                  onChange={(e) =>
                    setSetting(
                      "num_projects",
                      Math.max(0, Number(e.target.value)),
                    )
                  }
                />
              </Field>
            </div>
            <p className="-mt-1 font-mono text-[0.7rem] text-ink-faint">
              The LLM selects exactly this many; in Tailor they're the upper
              limit you can deselect from.
            </p>
            <Field label="File-name format">
              <TextInput
                value={profile.settings.naming_format ?? "{name}_{org}_{role}"}
                onChange={(e) => setSetting("naming_format", e.target.value)}
              />
            </Field>
            <p className="-mt-1 font-mono text-[0.7rem] text-ink-faint">
              placeholders: {"{name}"} {"{org}"} {"{role}"}
            </p>
            {/* <Field label="Upload folder (flat copy)">
              <div className="flex gap-2">
                <TextInput
                  value={profile.settings.export_dir ?? ""}
                  onChange={(e) => setSetting("export_dir", e.target.value)}
                  placeholder="e.g. /Users/you/Desktop/To Upload — blank = off"
                  className="flex-1"
                />
                <Button variant="outline" onClick={browseExportDir} className="shrink-0">
                  Browse…
                </Button>
                {profile.settings.export_dir && (
                  <Button
                    variant="ghost"
                    onClick={() => setSetting("export_dir", "")}
                    className="shrink-0"
                  >
                    Clear
                  </Button>
                )}
              </div>
            </Field> */}
            <p className="-mt-1 font-mono text-[0.7rem] text-ink-faint">
              A copy of each compiled resume is also dropped here, flat (no
              &lt;Org&gt;/ subfolder), so you can grab the latest to upload.
              Leave blank to skip.
            </p>
            <Button variant="primary" onClick={saveProfile}>
              Save defaults
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

const selectClass =
  "w-full rounded-[var(--radius)] border border-line bg-panel px-3 py-2 text-sm text-ink focus-ring transition-colors hover:border-line-strong";

function LLMPanel() {
  const toast = useToast();
  const [cfg, setCfg] = useState<LLMConfig | null>(null);
  // local edits
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState(""); // blank = leave unchanged
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<LLMTestResult | null>(null);

  const load = () =>
    api.getLlmConfig().then((c) => {
      setCfg(c);
      // Reload to whatever was saved. If nothing is saved yet (fresh install,
      // no env vars), preselect a concrete provider instead of leaving the user
      // on "Auto-detect from environment" — most people don't set env vars, and
      // auto-detect just shows "not configured" for them.
      const initial = c.provider || c.active_provider || "anthropic";
      const p = c.presets.find((x) => x.id === initial);
      setProvider(initial);
      setModel(c.model || p?.default_model || "");
      setBaseUrl(c.base_url ?? p?.default_base_url ?? "");
      setApiKey("");
    });
  useEffect(() => {
    load();
  }, []);
  if (!cfg) return <Spinner label="Loading…" />;

  const preset: LLMProviderPreset | undefined = cfg.presets.find(
    (p) => p.id === provider,
  );

  const onProviderChange = (id: string) => {
    setProvider(id);
    setTest(null);
    const p = cfg.presets.find((x) => x.id === id);
    if (p) {
      // Prefill the preset defaults so the user has a working starting point.
      setModel(p.default_model);
      setBaseUrl(p.default_base_url ?? "");
    }
  };

  const save = async () => {
    setSaving(true);
    setTest(null);
    try {
      const updated = await api.updateLlmConfig({
        provider,
        model,
        base_url: baseUrl || null,
        // only send api_key when the user typed one (blank = leave unchanged)
        api_key: apiKey ? apiKey : undefined,
      });
      setCfg(updated);
      setApiKey("");
      toast("LLM settings saved");
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      setTest(await api.testLlmConfig());
    } finally {
      setTesting(false);
    }
  };

  const keyKnown = cfg.api_key_present || (preset?.env_key_present ?? false);

  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-display text-lg">LLM engine</h3>
        {cfg.configured ? (
          <Tag tone="pine">{cfg.active_provider}</Tag>
        ) : (
          <Tag tone="accent">not configured</Tag>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <Field label="Provider">
          <select
            className={selectClass}
            value={provider}
            onChange={(e) => onProviderChange(e.target.value)}
          >
            {cfg.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>

        {provider && (
          <>
            <Field label="Model">
              <TextInput
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={preset?.default_model || "model name"}
              />
            </Field>

            {preset?.supports_base_url && (
              <Field label="Base URL">
                <TextInput
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={preset?.default_base_url || "https://…/v1"}
                />
              </Field>
            )}

            <Field label={preset?.needs_key ? "API key" : "API key (optional)"}>
              <TextInput
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  keyKnown
                    ? "•••••••• (saved — leave blank to keep)"
                    : "Paste your API key"
                }
              />
            </Field>
            {preset && !preset.needs_key && (
              <p className="-mt-2 font-mono text-[0.7rem] text-ink-faint">
                Local providers like Ollama usually need no key.
              </p>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? <Spinner label="Saving…" /> : "Save provider"}
          </Button>
        </div>

        <div className="border-t border-line pt-3 text-xs leading-relaxed text-ink-soft">
          <Row label="Active model">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs">
                {cfg.active_model ?? "—"}
              </span>
              <Button variant="outline" onClick={runTest} disabled={testing}>
                {testing ? <Spinner label="Testing…" /> : "Test connection"}
              </Button>
            </div>
          </Row>

          {test && (
            <div
              className={`mt-2 rounded-[var(--radius)] p-3 text-xs leading-relaxed ${
                test.ok ? "bg-pine/10 text-pine" : "bg-accent/10 text-accent"
              }`}
            >
              {test.ok ? "✓ " : "✕ "}
              {test.message}
            </div>
          )}
          <Row label="LaTeX (latexmk)">
            <LatexStatus />
          </Row>
          <p className="mt-3 text-[0.72rem] text-ink-faint">
            Works with Claude, Groq, Ollama, OpenAI, OpenRouter, or any
            OpenAI-compatible endpoint (LM&nbsp;Studio, vLLM, a gateway). Keys
            are stored locally in this app's database; you can also leave the
            provider on “Auto-detect” and set keys via environment variables.
          </p>
        </div>
      </div>
    </div>
  );
}

function LatexStatus() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    api.llmStatus().then((s) => setOk(s.latex_available));
  }, []);
  return (
    <span className="font-mono text-xs">
      {ok === null ? "…" : ok ? "✓ available" : "— missing"}
    </span>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between border-b border-line py-2.5 last:border-0">
      <span className="text-sm text-ink-soft">{label}</span>
      {children}
    </div>
  );
}
