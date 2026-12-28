// One-press local AI setup: the shapes the Rust side sends (src-tauri/src/onepress). Types only.

export type FeatureKey = "quick" | "smart" | "coding" | "hearing" | "voice" | "vision" | "embed" | "image" | "knowledge";
export type Action = "keep" | "install" | "switch" | "reuse" | "guide" | "skip";

export interface Drive { mount: string; freeMb: number; totalMb: number; removable: boolean }

export interface Specs {
  cpu: string;
  cores: number;
  ramMb: number;
  gpu: string;
  gpuBrand: string;
  vramMb: number;
  vramOthersMb: number;
  backend: string;
  unified: boolean;
  os: string;
  drives: Drive[];
  ollamaDir: string;
  ollamaUp: boolean;
  notes: string[];
}

export interface Fit { fits: boolean; place: string; gpuPct: number; cardMb: number; tokS: number | null; ms: number | null; measured: boolean; text: string }

export interface Choice {
  id: string;
  name: string;
  runtime: string;
  reference: string;
  sizeMb: number;
  quant: string;
  license: string;
  quality: number;
  score: number;
  fit: Fit;
  speedClass: string;
  strengths: string[];
  weaknesses: string[];
  installed: boolean;
  discovered: boolean;
  reusedFrom: FeatureKey | null;
}

export interface Write { kind: string; key: string; value: string; about: string }

export interface Item {
  feature: FeatureKey;
  label: string;
  enabled: boolean;
  action: Action;
  pick: Choice | null;
  ranked: Choice[];
  current: string | null;
  currentName: string | null;
  downloadMb: number;
  dest: string;
  extra: string[];
  writes: Write[];
  note: string;
}

export interface Dest { key: string; what: string; folder: string; drive: string; freeMb: number; needMb: number; ok: boolean }
export interface Deletable { tag: string; sizeMb: number; was: string }

export interface Plan {
  items: Item[];
  totalMb: number;
  budgetMb: number;
  drive: string;
  dests: Dest[];
  deletable: Deletable[];
  card: string;
  notes: string[];
}

export interface Online { status: "skipped" | "ok" | "partly" | "failed"; checked: string[]; found: string[]; notes: string[]; at: number }

export interface Settings { budgetGb: number | null; drive: string | null; monthly: boolean }

export interface Step { feature: FeatureKey | null; model: string; status: "waiting" | "working" | "done" | "swapped" | "skipped" | "failed"; line: string }
export interface BrainTest { model: string; tokS: number; logic: number; total: number; misses: string[]; error: string | null; at: number }

export interface Run {
  at: number;
  doneAt: number;
  status: "running" | "done" | "partly" | "failed";
  steps: Step[];
  tests: BrainTest[];
  totalMb: number;
  from: string;
}

export interface Upgrade { feature: FeatureKey | null; from: string; to: string; toName: string; betterPct: number; text: string }
export interface Monthly { lastCheck: number; pending: Upgrade[]; pendingAt: number }

export interface ScanAnswer {
  specs: Specs;
  plan: Plan;
  online: Online;
  curatedVersion: number;
  curatedUpdated: string;
  settings: Settings;
  monthly: Monthly;
  run: Run | null;
}

/** What the owner chose in the panel (sent with plan and install). */
export interface Choices { off: FeatureKey[]; budgetGb: number | null; drive: string | null; delete: string[] }
