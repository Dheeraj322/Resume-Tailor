# Resume Tailor

An LLM-powered tool that tailors a LaTeX résumé to any job description. Keep a
**library** of more experiences, projects, and skills than fit on one page; paste a
**job description**; and the app picks the most relevant entries, rewrites your job
title / summary opener / skills to match, compiles a clean PDF, and keeps a history
of every application.

It's a single-user, self-hosted **web app** — **FastAPI + SQLite** backend, sandboxed
**latexmk** for PDF compilation, **React + Vite + Tailwind** frontend. The LLM side is
provider-agnostic: Claude (Anthropic) is the recommended default, with any
OpenAI-compatible provider (Groq, OpenAI, OpenRouter, Ollama, …) also supported.

> **Runs on macOS, Windows, and Linux** — via Docker or from source. See
> [platform support](#platform-support).

---

## Quick start — set it up for your system

Pick the path that matches what you already have. Both work on **macOS, Windows, and
Linux**.

### → If you have Docker (simplest — recommended)

Nothing else to install: the container ships its own Python, Node build, and full
TeX Live. From the repository root:

```bash
docker compose up -d --build      # first build is large (downloads TeX Live)
```

Open **http://localhost:8000**. That's it. Full details:
[Run with Docker](#run-with-docker-any-os-one-dependency).

### → If you'd rather run from source (for development)

You'll need **Python 3.11+**, **Node.js 18+**, and a **LaTeX install** with `latexmk`
+ `pdflatex` on your `PATH`:

| Your OS | Install LaTeX | Activate the Python venv |
|---|---|---|
| **macOS** | `brew install --cask mactex-no-gui` (or [MacTeX](https://www.tug.org/mactex/)) | `source .venv/bin/activate` |
| **Linux** | `sudo apt install texlive-latex-extra latexmk` | `source .venv/bin/activate` |
| **Windows** | [MiKTeX](https://miktex.org/download) or [TeX Live](https://www.tug.org/texlive/) | `.venv\Scripts\Activate.ps1` |

Then, from the repository root:

```bash
# 1. Backend (FastAPI on :8000)
cd backend
python -m venv .venv          # then activate it per the table above
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Frontend (Vite dev server on :5173) — in a second terminal
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. Full details, including a production build:
[Run from source](#run-from-source).

> **No LLM key needed to start.** The library, preview, and dashboard work without
> one — only the *Tailor* feature needs an API key, which you can add later in the
> in-app **Settings** screen. See [Configuring an LLM provider](#configuring-an-llm-provider).

---

## Contents

- [Quick start](#quick-start--set-it-up-for-your-system)
- [Features](#features)
- [Platform support](#platform-support)
- [Run with Docker (any OS, one dependency)](#run-with-docker-any-os-one-dependency)
- [Run from source](#run-from-source)
- [Configuring an LLM provider](#configuring-an-llm-provider)
- [Where your data lives](#where-your-data-lives)
- [Security — API keys](#security--api-keys)
- [Architecture](#architecture)
- [About](#about)
- [License](#license)

---

## Features

- **Resume library** — CRUD for header/contact, summary, experiences, projects,
  education, a skills pool, and custom sections. Reorder, hide, and live-preview.
- **Tailor to a JD** — paste a job description; the LLM selects the best entries,
  reorders them, rewrites the title/summary/skills, and shows its reasoning. Review
  and override every decision before compiling.
- **PDF compilation** — renders your tailored résumé via `latexmk` and fits it to a
  configurable page limit.
- **Applications dashboard** — search, filter, and revisit past applications (org,
  role, JD, generated PDF, decisions).

---

## Platform support

| | macOS | Windows | Linux |
|---|:---:|:---:|:---:|
| **Docker** | ✅ | ✅ | ✅ |
| **From source** | ✅ | ✅ | ✅ |

The backend uses only cross-platform APIs (`pathlib`, no shell-syntax subprocess
calls), and LaTeX is provided either by the container or your local TeX install — so
nothing is tied to one operating system. **Docker is the simplest path on every OS.**

---

## Run with Docker (any OS, one dependency)

The container bundles **full TeX Live** and everything else, so the only thing you
need installed is Docker (Docker Desktop on macOS/Windows, Docker Engine on Linux).
From the repository root:

```bash
docker compose up -d --build
```

Then open **http://localhost:8000**.

- **API keys are optional** — set them in the app's **Settings** screen (persisted in
  the `resume-data` Docker volume), or drop a `.env` next to `docker-compose.yml`
  (copy `.env.example`) with e.g. `ANTHROPIC_API_KEY=...`.
- Your data (SQLite DB + generated PDFs) lives in the `resume-data` volume and
  survives restarts and rebuilds.
- Stop with `docker compose down` (add `-v` to also wipe stored data/keys).

> The image runs everything in one container (the backend serves the built
> frontend). First build is slow and large because it installs every LaTeX package
> (`texlive-full`), making compilation immune to missing-package errors; subsequent
> builds are cached.

---

## Run from source

**Prerequisites (all platforms):**

- **Python 3.11+** and **Node.js 18+**
- **TeX Live / MiKTeX** with `latexmk` and `pdflatex` on your `PATH`, for PDF
  compilation:
  - **macOS** — [MacTeX](https://www.tug.org/mactex/) (or `brew install --cask mactex-no-gui`)
  - **Windows** — [MiKTeX](https://miktex.org/download) or [TeX Live](https://www.tug.org/texlive/)
  - **Linux** — `sudo apt install texlive-latex-extra latexmk` (Debian/Ubuntu) or your distro's equivalent
- An **LLM API key** (optional — only needed for the Tailor feature; you can also
  configure a provider from the in-app Settings UI)

### 1. Backend (FastAPI on :8000)

**macOS / Linux:**

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Windows (PowerShell):**

```powershell
cd backend
python -m venv .venv; .venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend (Vite dev server on :5173, proxies `/api` to the backend)

```bash
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173**.

### Production build

`cd frontend && npm run build` produces `frontend/dist`, which the backend serves
automatically (API routes take priority; everything else falls through to the SPA).
In that mode you only run the backend and open **http://localhost:8000**.

---

## Configuring an LLM provider

The library, preview, and dashboard all work **without a key** — only tailoring
requires one. Two ways to configure it:

**1. In-app (recommended).** Open the **Settings** screen and add/switch providers
(Claude, Groq, OpenAI, OpenRouter, Ollama, or any OpenAI-compatible custom endpoint).
Keys set here are stored encrypted (see [Security](#security--api-keys)).

**2. Environment file.** Copy `.env.example` to `.env` at the repo root:

```env
ANTHROPIC_API_KEY=sk-ant-...
# ANTHROPIC_MODEL=claude-opus-4-8   # optional model override
```

Other providers are auto-detected from their env keys (`GROQ_API_KEY`,
`OPENAI_API_KEY`, `OPENROUTER_API_KEY`), or force one with `LLM_PROVIDER=groq`.

### Get a free API key from Groq

Don't have a paid Claude/OpenAI key? **[Groq](https://groq.com) is free to start** and
works great with this app. To get a key:

1. Go to **[console.groq.com](https://console.groq.com)** and sign in (Google/GitHub
   or email — no credit card required).
2. Open **API Keys** in the left sidebar → **[console.groq.com/keys](https://console.groq.com/keys)**.
3. Click **Create API Key**, give it a name, and **copy it** (it's shown only once —
   it looks like `gsk_...`).
4. Add it to the app one of two ways:
   - **In-app:** open **Settings**, pick **Groq**, paste the key, save.
   - **Env file:** put `GROQ_API_KEY=gsk_...` in your `.env` at the repo root.

That's it — you can now use the **Tailor** feature for free. Groq's free tier has
generous rate limits that are plenty for personal résumé tailoring; see their
[docs](https://console.groq.com/docs/rate-limits) for current limits.

---

## Where your data lives

| Mode | Location |
|---|---|
| **Source / dev** | `data/` at the repo root (`app.db`, generated PDFs under `Applications/`) |
| **Docker** | the `resume-data` named volume |

All of it — library, applications, settings, API keys, generated PDFs — persists
across restarts. `data/` and `.env` are git-ignored, so nothing sensitive is
committed.

---

## Security — API keys

API keys are stored in the SQLite database (`data/app.db`). To protect them:

- **`data/` and `.env` are git-ignored**, so the database and secrets are never
  committed or pushed.
- **Keys are encrypted at rest** with Fernet (AES-128-CBC + HMAC). Encryption is on
  by default: if you don't set **`APP_SECRET_KEY`**, the app auto-generates a
  per-install secret in `data/.secret_key` (git-ignored) on first run — so a fresh
  local clone gets encryption with zero setup.
- **Set `APP_SECRET_KEY`** (any long random string — see `.env.example`) for a stable,
  portable secret you control: required if you want the same secret across machines,
  redeploys, or Docker volumes. An explicit `APP_SECRET_KEY` always takes priority
  over the auto-generated local one.
- Encryption only falls back to plaintext if no secret can be resolved (e.g. `data/`
  isn't writable), in which case the server logs a warning on startup.

```bash
# generate a strong secret, then put it in your .env as APP_SECRET_KEY=...
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

> Encryption is keyed to `APP_SECRET_KEY`. If you change or lose it, previously stored
> keys can't be decrypted — just re-enter them in **Settings**. Existing plaintext
> keys (saved before you set a secret) keep working and become encrypted the next time
> you save them in Settings.

---

## Architecture

```
React + Vite + Tailwind SPA  ──/api──>  FastAPI (uvicorn)
                                            │
                          ┌─────────────────┼──────────────────┐
                          ▼                 ▼                  ▼
                    SQLite (app.db)   LLM provider        latexmk / pdflatex
                    library, apps,    (Anthropic or       sandboxed temp-dir
                    encrypted keys    OpenAI-compatible)   PDF compilation
```

| Path | What it is |
|---|---|
| `backend/` | FastAPI app — routers, SQLite models, LLM clients, LaTeX compile pipeline |
| `frontend/` | React + Vite + Tailwind SPA |
| `Dockerfile` / `docker-compose.yml` | Single-container image (backend serves the built frontend) |
| `.env.example` | Template for optional environment configuration (API keys, `APP_SECRET_KEY`) |

In production the backend serves the built SPA from `frontend/dist`, so the whole app
runs as one process on a single port.

---

## About

**This tool is completely free.** No paywall, no accounts, no upsell — just an app I
built and wanted to share.

I made Resume Tailor out of frustration. Anyone who's been through a job search knows
how grinding it can be: endlessly rewording the same résumé for every posting,
second-guessing what to cut, and doing it all over again for the next role. Along the
way a lot of people helped me — with advice, referrals, feedback, and encouragement —
and I wouldn't have gotten through it without them. This app is my way of giving back
to that community: if it saves you even a little of the time and stress it cost me,
it's done its job.

Built by **Sarthak Mahire** ([@sarduck](https://github.com/sarduck)).

Credit to **Dheeraj Bharagur** ([@Dheeraj322](https://github.com/Dheeraj322)) for the
early prototype idea of managing your résumé as modular, reusable pieces — the seed
this project grew from.

If this helped you, pay it forward to someone else in their search. 💙

---

## License

This project is licensed under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**.

**Plain-English summary** (the [`LICENSE`](LICENSE) file is the binding text):

- **Free for noncommercial use** — students, individuals, hobbyists, researchers,
  and non-profits (schools, universities, charities, government) may use, modify, and
  share it at no cost.
- **No commercial use** — businesses and for-profit use are **not permitted**, free
  or paid. You may not sell it, charge for access, or build a paid product on it.
- **Not-for-profit only.** Copyright is retained by the author, who may grant a
  separate commercial license on request.

This is a *source-available* license, not an OSI-approved "open source" one (open
source by definition must allow commercial use). "Noncommercial" has genuine gray
areas; this is not legal advice — for anything with real money or risk at stake, get
a professional review.

For commercial licensing inquiries, contact the author.
