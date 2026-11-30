// 5.6.4: skillsmp.com domains and categories (from skillsmp.com/categories, checked 2026-11-30).
// Counts are a snapshot for the Browse view; searches are always live.

export type SkillCategory = { slug: string; title: string; count: number };
export type SkillDomain = { slug: string; title: string; icon: string; count: number; categories: SkillCategory[] };

const c = (slug: string, title: string, count: number): SkillCategory => ({ slug, title, count });

export const SKILL_DOMAINS: SkillDomain[] = [
  { slug: "tools", title: "Tools", icon: "🛠", count: 1002262, categories: [c("debugging", "Debugging", 545886), c("system-admin", "System Administration", 215893), c("productivity-tools", "Productivity & Integration", 120961), c("automation-tools", "Automation Tools", 41195), c("ide-plugins", "IDE Plugins", 39727), c("cli-tools", "CLI Tools", 21981), c("domain-utilities", "Domain & DNS Tools", 17552)] },
  { slug: "business", title: "Business", icon: "💼", count: 805251, categories: [c("sales-marketing", "Sales & Marketing", 419509), c("project-management", "Project Management", 144631), c("finance-investment", "Finance & Investment", 108274), c("real-estate-legal", "Real Estate & Legal", 83869), c("ecommerce", "E-commerce", 19022), c("payment", "Payment", 13666), c("health-fitness", "Health & Fitness", 12430), c("business-apps", "Business Apps", 4931)] },
  { slug: "development", title: "Development", icon: "</>", count: 565233, categories: [c("architecture-patterns", "Architecture Patterns", 146792), c("backend", "Backend", 86296), c("frontend", "Frontend", 76270), c("gaming", "Game Development", 58400), c("mobile", "Mobile", 49494), c("package-distribution", "Package & Distribution", 32382), c("scripting", "Scripting", 30869), c("framework-internals", "Framework Internals", 28476), c("cms-platforms", "CMS & Platforms", 24971), c("full-stack", "Full Stack", 20641), c("ecommerce-development", "E-commerce Development", 13352)] },
  { slug: "testing-security", title: "Testing & Security", icon: "🛡", count: 466041, categories: [c("code-quality", "Code Quality", 208175), c("testing", "Testing", 142639), c("security", "Security", 115522)] },
  { slug: "devops", title: "DevOps", icon: "⚙", count: 329966, categories: [c("git-workflows", "Git Workflows", 186906), c("cicd", "CI/CD", 76560), c("cloud", "Cloud", 27461), c("containers", "Containers", 24220), c("monitoring", "Monitoring", 15817)] },
  { slug: "data-ai", title: "Data & AI", icon: "◆", count: 313415, categories: [c("llm-ai", "LLM & AI", 150085), c("machine-learning", "Machine Learning", 80892), c("data-engineering", "Data Engineering", 56661), c("data-analysis", "Data Analysis", 26048)] },
  { slug: "documentation", title: "Documentation", icon: "📘", count: 295098, categories: [c("knowledge-base", "Knowledge Base", 109634), c("technical-docs", "Technical Docs", 94307), c("education", "Education", 91779)] },
  { slug: "content-media", title: "Content & Media", icon: "🎨", count: 273678, categories: [c("documents", "Documents", 160164), c("content-creation", "Content Creation", 51140), c("design", "Design", 31746), c("media", "Media", 30991)] },
  { slug: "research", title: "Research", icon: "🔬", count: 177547, categories: [c("academic", "Academic", 51642), c("lab-tools", "Lab Tools", 41672), c("bioinformatics", "Bioinformatics", 32867), c("computational-chemistry", "Computational Chemistry", 28132), c("astronomy-physics", "Astronomy & Physics", 12685), c("scientific-computing", "Scientific Computing", 10626)] },
  { slug: "lifestyle", title: "Lifestyle", icon: "☘", count: 61686, categories: [c("literature-writing", "Literature & Writing", 13848), c("arts-crafts", "Arts & Crafts", 12682), c("philosophy-ethics", "Philosophy & Ethics", 12227), c("wellness-health", "Wellness & Health", 9839), c("divination-mysticism", "Divination & Mysticism", 9552), c("culinary-arts", "Culinary Arts", 3544)] },
  { slug: "databases", title: "Databases", icon: "⛁", count: 43496, categories: [c("database-tools", "Database Tools", 24473), c("sql-databases", "SQL Databases", 17018), c("nosql-databases", "NoSQL Databases", 2203)] },
  { slug: "blockchain", title: "Blockchain", icon: "⛓", count: 28608, categories: [c("smart-contracts", "Smart Contracts", 15756), c("web3-tools", "Web3 Tools", 11110), c("defi", "DeFi", 1742)] },
];

export const ALL_SKILL_CATEGORIES: SkillCategory[] = SKILL_DOMAINS.flatMap((d) => [c(d.slug, `${d.title} (all)`, d.count), ...d.categories]);
export const categoryTitle = (slug: string) => ALL_SKILL_CATEGORIES.find((x) => x.slug === slug)?.title.replace(" (all)", "") ?? slug;
export const domainOf = (slug: string) => SKILL_DOMAINS.find((d) => d.slug === slug || d.categories.some((x) => x.slug === slug));

/** The keyword used to browse a category when nothing is typed (the API needs one). */
export const browseWord = (slug: string) => categoryTitle(slug).split(/[\s&/,()-]+/).find((w) => w.length > 2)?.toLowerCase() ?? "skill";

/** Home rows: each is one live search (cached for 6 hours by the app). */
export const SKILL_ROWS: { title: string; hint: string; query: string; category: string }[] = [
  { title: "Most popular", hint: "ranked by GitHub stars", query: "use", category: "" },
  { title: "Coding & code quality", hint: "reviews, tests and refactors", query: "code", category: "code-quality" },
  { title: "Documents & writing", hint: "PDF, Word, slides and more", query: "document", category: "documents" },
];

export const compactNum = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
