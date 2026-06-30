import { useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import Library from "./pages/Library";
import Onboarding from "./pages/Onboarding";
import Tailor from "./pages/Tailor";
import Settings from "./pages/Settings";
import { api } from "./api/client";

const NAV = [
  { to: "/", label: "Dashboard", end: true, num: "01" },
  { to: "/tailor", label: "Tailor", end: false, num: "02" },
  { to: "/library", label: "Library", end: false, num: "03" },
  { to: "/onboarding", label: "Profile", end: false, num: "04" },
  { to: "/settings", label: "Settings", end: false, num: "05" },
];

function Sidebar() {
  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-line bg-panel/60">
      <div className="px-6 pt-7 pb-6">
        <div className="label mb-1">Resume</div>
        <div className="font-display text-2xl leading-none">
          Tailor<span className="text-accent">.</span>
        </div>
        <div className="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.2em] text-ink-faint">
          Print Studio
        </div>
      </div>
      <nav className="flex flex-col gap-0.5 px-3">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-[var(--radius)] px-3 py-2.5 text-sm transition-colors ${
                isActive
                  ? "bg-ink text-paper"
                  : "text-ink-soft hover:bg-paper-deep hover:text-ink"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`font-mono text-[0.62rem] ${
                    isActive ? "text-accent" : "text-ink-faint"
                  }`}
                >
                  {n.num}
                </span>
                <span className="font-medium tracking-tight">{n.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto px-4 py-4">
        <p className="mb-3 px-2 font-mono text-[0.6rem] leading-relaxed text-ink-faint">
          content library → LLM selection → LaTeX → PDF
        </p>
        <div className="rounded-[var(--radius)] border border-line bg-paper-deep/50 px-3.5 py-3">
          <div className="flex items-center gap-1.5">
            <span className="label">Free forever</span>
            <span className="text-[0.7rem] text-accent">♥</span>
          </div>
          <p className="mt-1.5 font-mono text-[0.58rem] leading-relaxed text-ink-faint">
            A free tool, built out of the frustration of job-hunting — to give back to
            the community that helped me through mine.
          </p>
          <div className="mt-2 flex flex-col gap-0.5 font-mono text-[0.58rem] text-ink-faint">
            <span>
              by{" "}
              <a
                href="https://github.com/sarduck"
                target="_blank"
                rel="noreferrer"
                className="text-ink-soft transition-colors hover:text-accent"
              >
                Sarthak Mahire
              </a>
            </span>
            <span>
              idea{" "}
              <a
                href="https://github.com/Dheeraj322"
                target="_blank"
                rel="noreferrer"
                className="text-ink-soft transition-colors hover:text-accent"
              >
                Dheeraj Bharagur
              </a>
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

// Nudges a fresh user toward Settings until an LLM provider is configured.
// Re-checks on every navigation so it disappears as soon as a key is saved.
function ConfigBanner() {
  const { pathname } = useLocation();
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    api
      .llmStatus()
      .then((s) => active && setConfigured(s.configured))
      .catch(() => active && setConfigured(null));
    return () => {
      active = false;
    };
  }, [pathname]);

  // Hide while loading/unknown, once configured, or while already on Settings.
  if (configured !== false || pathname.startsWith("/settings")) return null;

  return (
    <div className="mb-6 flex items-center justify-between gap-4 rounded-[var(--radius)] border border-accent/30 bg-accent-wash px-4 py-3">
      <p className="text-sm text-ink">
        <span className="font-medium">No LLM provider configured.</span>{" "}
        <span className="text-ink-soft">
          Add an API key to start tailoring — no <code className="font-mono text-[0.8em]">.env</code> needed.
        </span>
      </p>
      <NavLink
        to="/settings"
        className="shrink-0 rounded-[var(--radius)] bg-ink px-3 py-1.5 text-sm font-medium text-paper transition-colors hover:bg-accent"
      >
        Open Settings
      </NavLink>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  // Library and Tailor use a side-by-side editor + full PDF preview, so they span
  // the whole width; other pages stay centered at a comfortable reading width.
  const fullWidth = pathname.startsWith("/library") || pathname.startsWith("/tailor");
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="flex-1 px-8 py-7 lg:px-12">
        <div className={fullWidth ? "" : "mx-auto max-w-5xl"}>
          <ConfigBanner />
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/tailor" element={<Tailor />} />
            <Route path="/library" element={<Library />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
