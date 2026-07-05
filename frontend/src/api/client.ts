// Typed client for the Resume Tailor API. Same-origin: Vite proxies /api in dev,
// FastAPI serves both the SPA and /api in production.

export interface Link {
  label: string;
  url: string;
}
export interface Contact {
  name: string;
  title: string;
  location: string;
  email: string;
  phone: string;
  links: Link[];
}
export interface Summary {
  body: string;
  role_opener: string;
}
export interface Profile {
  name: string;
  prompt_text: string;
  settings: Record<string, any>;
  onboarded: boolean;
}
export interface Experience {
  id: number;
  title: string;
  company: string;
  start: string;
  end: string;
  location: string;
  summary: string;
  bullets: string[];
  sort_order: number;
  enabled: boolean;
}
export interface Project {
  id: number;
  title: string;
  start: string;
  end: string;
  bullets: string[];
  sort_order: number;
  enabled: boolean;
}
export interface Education {
  id: number;
  degree: string;
  institution: string;
  location: string;
  grade: string;
  note: string;
  sort_order: number;
  enabled: boolean;
}
export interface SkillCategory {
  id: number;
  name: string;
  skills: string[];
  sort_order: number;
  enabled: boolean;
}
export interface CustomEntry {
  heading: string;
  meta: string;
  bullets: string[];
}
export interface CustomSection {
  id: number;
  title: string;
  entries: CustomEntry[];
  selectable: boolean;
  enabled: boolean;
  sort_order: number;
}
export interface Decisions {
  experiences: number[];
  project: number[];
  new_title: string;
  summary_title: string;
  new_skills: string[];
  org_name: string;
  role_name: string;
  reasoning: string;
}
export interface TailorResponse {
  ok: boolean;
  application_id: number;
  decisions: Decisions;
  errors: string[];
  provider: string;
}
export interface CompileResponse {
  success: boolean;
  application_id: number;
  page_count: number | null;
  trims_applied: string[];
  status: string;
  pdf_url: string | null;
  error: string | null;
  log_tail: string | null;
}
export interface Application {
  id: number;
  org: string;
  role: string;
  jd_text: string;
  decisions: Decisions;
  pdf_path: string | null;
  cover_letter_path: string | null;
  page_count: number | null;
  status: string;
  created_at: string | null;
  deleted_at: string | null;
}
export interface LLMStatus {
  active_provider: string | null;
  active_model: string | null;
  configured: boolean;
  latex_available: boolean;
}
export interface LLMProviderPreset {
  id: string;
  label: string;
  kind: string;
  default_model: string;
  default_base_url: string | null;
  needs_key: boolean;
  supports_base_url: boolean;
  env_key_present: boolean;
}
export interface LLMConfig {
  provider: string;
  model: string;
  base_url: string | null;
  api_key_present: boolean;
  temperature: number | null;
  active_provider: string | null;
  active_model: string | null;
  configured: boolean;
  presets: LLMProviderPreset[];
}
export interface LLMConfigUpdate {
  provider?: string;
  model?: string;
  base_url?: string | null;
  api_key?: string | null;
  temperature?: number | null;
}
export interface LLMTestResult {
  ok: boolean;
  provider: string | null;
  model: string | null;
  message: string;
}
export interface Question {
  key: string;
  type: string;
  question: string;
  section?: string;
  help?: string;
  placeholder?: string;
  optional?: boolean;
  default?: any;
  options?: string[];
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers:
      body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const j = await res.json();
      detail = (j.detail ?? JSON.stringify(j)) as string;
    } catch {
      /* keep statusText */
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  // profile
  getProfile: () => req<Profile>("GET", "/api/profile"),
  updateProfile: (p: Partial<Profile>) =>
    req<Profile>("PUT", "/api/profile", p),
  getContact: () => req<Contact>("GET", "/api/contact"),
  updateContact: (c: Contact) => req<Contact>("PUT", "/api/contact", c),
  getSummary: () => req<Summary>("GET", "/api/summary"),
  updateSummary: (s: Summary) => req<Summary>("PUT", "/api/summary", s),

  // library
  listExperiences: () => req<Experience[]>("GET", "/api/experiences"),
  createExperience: (e: Partial<Experience>) =>
    req<Experience>("POST", "/api/experiences", e),
  updateExperience: (id: number, e: Partial<Experience>) =>
    req<Experience>("PUT", `/api/experiences/${id}`, e),
  deleteExperience: (id: number) =>
    req<void>("DELETE", `/api/experiences/${id}`),

  listProjects: () => req<Project[]>("GET", "/api/projects"),
  createProject: (p: Partial<Project>) =>
    req<Project>("POST", "/api/projects", p),
  updateProject: (id: number, p: Partial<Project>) =>
    req<Project>("PUT", `/api/projects/${id}`, p),
  deleteProject: (id: number) => req<void>("DELETE", `/api/projects/${id}`),

  listEducation: () => req<Education[]>("GET", "/api/education"),
  createEducation: (e: Partial<Education>) =>
    req<Education>("POST", "/api/education", e),
  updateEducation: (id: number, e: Partial<Education>) =>
    req<Education>("PUT", `/api/education/${id}`, e),
  deleteEducation: (id: number) => req<void>("DELETE", `/api/education/${id}`),

  listSkillCategories: () =>
    req<SkillCategory[]>("GET", "/api/skill-categories"),
  createSkillCategory: (c: Partial<SkillCategory>) =>
    req<SkillCategory>("POST", "/api/skill-categories", c),
  updateSkillCategory: (id: number, c: Partial<SkillCategory>) =>
    req<SkillCategory>("PUT", `/api/skill-categories/${id}`, c),
  deleteSkillCategory: (id: number) =>
    req<void>("DELETE", `/api/skill-categories/${id}`),

  getRequiredSkills: () => req<string[]>("GET", "/api/required-skills"),
  setRequiredSkills: (skills: string[]) =>
    req<string[]>("PUT", "/api/required-skills", { skills }),

  // persist a new order for a list section (experiences | projects | education | …)
  reorder: (resource: string, ordered_ids: number[]) =>
    req<void>("POST", `/api/${resource}/reorder`, { ordered_ids }),

  listCustomSections: () => req<CustomSection[]>("GET", "/api/custom-sections"),
  createCustomSection: (c: Partial<CustomSection>) =>
    req<CustomSection>("POST", "/api/custom-sections", c),
  updateCustomSection: (id: number, c: Partial<CustomSection>) =>
    req<CustomSection>("PUT", `/api/custom-sections/${id}`, c),
  deleteCustomSection: (id: number) =>
    req<void>("DELETE", `/api/custom-sections/${id}`),

  getDefaultPrompt: () =>
    req<{ prompt_text: string }>("GET", "/api/profile/default-prompt"),

  // pickFolder: () => req<{ path: string | null }>("POST", "/api/system/pick-folder"),

  savePreview: (dir: string, filename: string) =>
    req<{ path: string }>("POST", "/api/preview/save", { dir, filename }),

  // onboarding
  getQuestions: () =>
    req<{ questions: Question[] }>("GET", "/api/onboarding/questions"),
  draftProfile: (answers: Record<string, any>, existing_prompt?: string) =>
    req<{ prompt_text: string; settings: Record<string, any> }>(
      "POST",
      "/api/onboarding/draft",
      { answers, existing_prompt },
    ),

  // llm config
  llmStatus: () => req<LLMStatus>("GET", "/api/llm-status"),
  getLlmConfig: () => req<LLMConfig>("GET", "/api/llm-config"),
  updateLlmConfig: (c: LLMConfigUpdate) =>
    req<LLMConfig>("PUT", "/api/llm-config", c),
  testLlmConfig: () => req<LLMTestResult>("POST", "/api/llm-config/test"),

  // tailor + compile
  tailor: (jd: string, page_limit?: number, optimize_skills?: boolean) =>
    req<TailorResponse>("POST", "/api/tailor", {
      jd,
      page_limit,
      optimize_skills,
    }),
  compile: (appId: number, decisions: Decisions, page_limit?: number) =>
    req<CompileResponse>("POST", `/api/applications/${appId}/compile`, {
      decisions,
      page_limit,
    }),

  // applications
  listApplications: () => req<Application[]>("GET", "/api/applications"),
  getApplication: (id: number) =>
    req<Application>("GET", `/api/applications/${id}`),
  // Soft delete → moves to the recycle bin (restorable).
  deleteApplication: (id: number) =>
    req<void>("DELETE", `/api/applications/${id}`),
  // Recycle bin
  listTrash: () => req<Application[]>("GET", "/api/applications/trash"),
  restoreApplication: (id: number) =>
    req<Application>("POST", `/api/applications/${id}/restore`),
  // Permanent: erases the row + its files (irreversible).
  permanentDeleteApplication: (id: number) =>
    req<void>("DELETE", `/api/applications/${id}/permanent`),
  emptyTrash: () => req<void>("DELETE", "/api/applications/trash"),
  pdfUrl: (id: number) => `/api/applications/${id}/pdf`,
  // desktop-only native PDF actions (webview can't open tabs / trigger downloads)
  openApplicationPdf: (id: number) =>
    req<{ ok: boolean }>("POST", `/api/applications/${id}/open`),
  saveApplicationPdf: (id: number, overwrite = false) =>
    req<{ path: string; exists: boolean; saved: boolean }>(
      "POST",
      `/api/applications/${id}/save?overwrite=${overwrite}`,
    ),

  // runtime environment: true when running inside the desktop shell
  health: () => req<{ status: string; desktop: boolean }>("GET", "/api/health"),
};
