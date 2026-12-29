// Popular Ollama models for the Local AI Center browser (5.2).
// Names, tags, labels and sizes were read from ollama.com/library on 2026-11-29.
// Sizes are only listed where the page showed them; others show "size shown at download".
// Cloud-only tags are deliberately left out: they don't download to this PC.

export type CatalogTag = { tag: string; gb: number | null };
export type CatalogModel = {
  name: string;
  family: string;
  description: string;
  labels: ("tools" | "vision" | "thinking" | "embedding" | "coding" | "audio")[];
  tags: CatalogTag[];
};

const t = (tag: string, gb: number | null = null): CatalogTag => ({ tag, gb });

export const OLLAMA_CATALOG: CatalogModel[] = [
  // qwen4 read from ollama.com/library/qwen4/tags on 2026-12-27.
  { name: "qwen4", family: "Alibaba", description: "Qwen 4 mixture-of-experts (3B active): coding, agents, long multi-step work, text and images.", labels: ["vision", "tools", "thinking", "coding"],
    tags: [t("35b-a3b", 37)] },
  { name: "qwen3", family: "Alibaba", description: "Qwen3 dense and mixture-of-experts models. Strong all-rounder with a thinking mode.", labels: ["tools", "thinking"],
    tags: [t("0.6b", 0.52), t("1.7b", 1.4), t("4b", 2.5), t("8b", 5.2), t("14b", 9.3), t("30b", 19), t("32b", 20)] },
  { name: "qwen3.5", family: "Alibaba", description: "Open multimodal Qwen 3.5 family: text and images, tools and thinking.", labels: ["vision", "tools", "thinking"],
    tags: [t("0.8b", 1.3), t("2b", 3.1), t("4b", 4.0), t("9b", 7.6), t("27b", 20), t("35b", 22)] },
  { name: "gemma4", family: "Google", description: "Google Gemma 4 for reasoning, agents, coding and multimodal work.", labels: ["vision", "tools", "thinking", "audio"],
    tags: [t("e2b", 7.5), t("e4b", 9.5), t("12b", 8.0), t("26b", 19), t("31b", 20)] },
  { name: "gemma3", family: "Google", description: "Google model built to run on a single GPU, with image input.", labels: ["vision"],
    tags: [t("270m", 0.29), t("1b", 0.81), t("4b", 3.4), t("12b", 8.2), t("27b", 17)] },
  { name: "gpt-oss", family: "OpenAI", description: "OpenAI's open-weight reasoning and agentic models.", labels: ["tools", "thinking"],
    tags: [t("20b", 14), t("120b", 65)] },
  { name: "deepseek-r1", family: "DeepSeek", description: "Open reasoning models that think step by step before answering.", labels: ["tools", "thinking"],
    tags: [t("1.5b", 1.1), t("7b", 4.7), t("8b", 5.2), t("14b", 9.0), t("32b", 20), t("70b", 43)] },
  { name: "llama3.1", family: "Meta", description: "Meta Llama 3.1, a dependable general model with tool use.", labels: ["tools"],
    tags: [t("8b", 4.9), t("70b", 43)] },
  { name: "llama3.2", family: "Meta", description: "Small Meta Llama 3.2 models for fast answers on modest hardware.", labels: ["tools"],
    tags: [t("1b", 1.3), t("3b", 2.0)] },
  { name: "llama3.3", family: "Meta", description: "Meta Llama 3.3 70B for high-quality answers on big machines.", labels: ["tools"], tags: [t("70b")] },
  { name: "mistral", family: "Mistral AI", description: "Mistral 7B v0.3, quick and capable.", labels: ["tools"], tags: [t("7b", 4.4)] },
  { name: "mistral-nemo", family: "Mistral AI", description: "12B model with a 128K context, built with NVIDIA.", labels: ["tools"], tags: [t("12b")] },
  { name: "phi4", family: "Microsoft", description: "Microsoft Phi-4 14B: strong reasoning for its size.", labels: [], tags: [t("14b")] },
  { name: "qwen2.5", family: "Alibaba", description: "General-purpose multilingual models with a 128K context.", labels: ["tools"],
    tags: [t("0.5b", 0.4), t("1.5b", 0.99), t("3b", 1.9), t("7b", 4.7), t("14b", 9.0), t("32b", 20)] },
  { name: "qwen2.5-coder", family: "Alibaba", description: "Code-specialized Qwen2.5 for writing and fixing code.", labels: ["tools", "coding"],
    tags: [t("0.5b", 0.4), t("1.5b", 0.99), t("3b", 1.9), t("7b", 4.7), t("14b", 9.0), t("32b", 20)] },
  { name: "qwen3-coder", family: "Alibaba", description: "Long-context coding and agentic models.", labels: ["tools", "coding"], tags: [t("30b", 19)] },
  { name: "deepseek-coder", family: "DeepSeek", description: "Coding model trained on code and natural language.", labels: ["coding"], tags: [t("1.3b"), t("6.7b"), t("33b")] },
  { name: "codellama", family: "Meta", description: "Code generation and discussion.", labels: ["coding"], tags: [t("7b"), t("13b"), t("34b")] },
  { name: "qwen3-vl", family: "Alibaba", description: "Qwen vision-language model: reads screenshots, photos and documents.", labels: ["vision", "tools", "thinking"],
    tags: [t("2b"), t("4b"), t("8b"), t("30b"), t("32b")] },
  { name: "qwen2.5vl", family: "Alibaba", description: "Qwen2.5 vision-language model.", labels: ["vision"], tags: [t("3b"), t("7b"), t("32b")] },
  { name: "llava", family: "LLaVA", description: "LLaVA 1.6 vision-language model.", labels: ["vision"], tags: [t("7b"), t("13b"), t("34b")] },
  { name: "llama3.2-vision", family: "Meta", description: "Llama 3.2 image-reasoning models.", labels: ["vision"], tags: [t("11b"), t("90b")] },
  { name: "minicpm-v", family: "OpenBMB", description: "Compact multimodal model for vision-language tasks.", labels: ["vision"], tags: [t("8b")] },
  { name: "glm-ocr", family: "Zhipu", description: "Multimodal OCR for reading and understanding documents.", labels: ["vision", "tools"], tags: [t("latest")] },
  { name: "dolphin3", family: "Cognitive Computations", description: "Dolphin 3.0 general instruct model (Llama 3.1 8B).", labels: [], tags: [t("8b")] },
  { name: "smollm2", family: "Hugging Face", description: "Tiny SmolLM2 models for very low-end hardware.", labels: ["tools"], tags: [t("135m"), t("360m"), t("1.7b")] },
  { name: "tinyllama", family: "TinyLlama", description: "Compact 1.1B Llama trained on 3T tokens.", labels: [], tags: [t("1.1b")] },
  { name: "nomic-embed-text", family: "Nomic", description: "Embedding model with a large context. Powers Knowledge meaning search in Omnex.", labels: ["embedding"], tags: [t("latest", 0.27)] },
  { name: "mxbai-embed-large", family: "mixedbread.ai", description: "Large, accurate embedding model.", labels: ["embedding"], tags: [t("335m")] },
  { name: "bge-m3", family: "BAAI", description: "Multilingual, multi-granularity embedding model.", labels: ["embedding"], tags: [t("567m")] },
  { name: "qwen3-embedding", family: "Alibaba", description: "Qwen3-based text embedding models.", labels: ["embedding"], tags: [t("0.6b"), t("4b"), t("8b")] },
  { name: "all-minilm", family: "Sentence Transformers", description: "Small, fast sentence embedding models.", labels: ["embedding"], tags: [t("22m"), t("33m")] },
];

export const CATALOG_CHECKED = "Nov. 29, 2026";

export function searchCatalog(query: string, label: string): CatalogModel[] {
  const q = query.trim().toLowerCase();
  return OLLAMA_CATALOG.filter((m) =>
    (label === "all" || m.labels.includes(label as CatalogModel["labels"][number])) &&
    (!q || [m.name, m.family, m.description, ...m.labels, ...m.tags.map((x) => x.tag)].join(" ").toLowerCase().includes(q)));
}

/** Rough fit: weights plus ~20% overhead against available RAM. */
export function fits(gb: number | null, availableBytes: number | undefined): "fits" | "tight" | "too-big" | "unknown" {
  if (gb === null || !availableBytes) return "unknown";
  const need = gb * 1024 ** 3 * 1.2;
  if (need < availableBytes * 0.8) return "fits";
  if (need < availableBytes) return "tight";
  return "too-big";
}
