//! N192: the knowledge track of Improve. It fills the gaps the home AI has shown.
//!
//! - Gaps come from the graded benchmark (N178): a question the home model failed in its newest run,
//!   your own "Save as test" questions first (`misses`).
//! - Each gap becomes a topic for Learn (N188). When Learn has no pages on it yet, Learn reads the web
//!   about it (no AI, no tokens) and the topic joins Learn's list, so the weekly refresh keeps it fresh.
//! - One change at a time (`Kit`): the learned pages for one gap, or one skill you installed through
//!   Omnex whose files haven't changed since. Learned text is only ever used as fenced data with its
//!   link; it never becomes a rule or a skill.
//! - Each change is tested with and without it on the same home model: the failing question several
//!   times, and questions from every other group, all of them before a verdict. A change that helps one
//!   group and hurts another is dropped. Hidden questions (with an "orders on a web page" one that must
//!   always pass) confirm a practice win.
//! - At most 3 skills are in use at once. Kept changes go live for home-AI chats only (`chat_skills`,
//!   `chat_pages`); cloud AIs never get them.
//! - `fixed` lists questions that failed before and pass now, with the page they learned from.
//!
//! Plain code decides. The only AI asked is the home model being tested.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Deref;

use serde::{Deserialize, Serialize};

use super::{Area, Idea, Pair, STOPPED, Track, Trial, Verdict, Worker, confirm, judge};
use crate::error::{AppError, AppResult};
use crate::evals::{self, Answer, Check, EvalItem, Question, Sandbox};
use crate::storage::{Db, now_ms};

/// improve_state key of the changes in use (this computer only).
const LIVE: &str = "knowledge.live";
/// The eval_items group of the hidden questions.
const GROUP: &str = "knowledge";
/// Times the failing question is asked on each side, shared by its gaps when a skill covers several.
const TARGET_RUNS: usize = 5;
/// Questions from each benchmark group asked to catch a change that hurts them.
const PER_GROUP: usize = 3;
/// The most practice questions for one change (the loop's own limit).
const MAX_PRACTICE: usize = 40;
/// A gap whose change was dropped is tried again after this long.
pub const RETRY_MS: i64 = 7 * 86_400_000;
/// Pages kept for one gap, and parts of them given with each question.
const PAGES: usize = 4;
const PARTS: i64 = 3;
/// The most of a skill's SKILL.md used (the test and chats read the same text).
const SKILL_CHARS: usize = 6_000;
/// Gaps looked at in one search for an idea; Learn reads the web for at most one of them.
const LOOK_AT: usize = 8;

/// The home model a gap was found on.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Model {
    pub provider_id: String,
    pub model: String,
    pub settings: evals::Settings,
}

/// One change of what the home AI knows.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Kit {
    /// "pages" (learned pages for a gap) or "skill" (a skill you installed).
    pub kind: String,
    /// The topic, or the skill's name.
    pub name: String,
    /// Learned pages' addresses.
    pub urls: Vec<String>,
    /// A skill's text, as tested.
    pub text: String,
    /// The benchmark questions it was made for.
    pub questions: Vec<String>,
    /// When those questions failed.
    pub failed_at: i64,
    /// The home model it was tested on.
    pub model: Model,
}

pub fn parse(raw: &str) -> AppResult<Vec<Kit>> {
    if raw.trim().is_empty() {
        return Ok(vec![]);
    }
    serde_json::from_str(raw).map_err(|_| AppError::Invalid("This isn't knowledge Improve wrote.".into()))
}

pub fn to_json(kits: &[Kit]) -> String {
    serde_json::to_string(kits).unwrap_or_else(|_| "[]".into())
}

/// Ok when a set of kits may be in use: known kinds, at most 3 skills, pages with addresses.
pub fn safe(kits: &[Kit]) -> Result<(), String> {
    let skills = kits.iter().filter(|k| k.kind == "skill").count();
    if skills > crate::skills::MAX_ACTIVE {
        return Err(format!("At most {} skills can be in use at once.", crate::skills::MAX_ACTIVE));
    }
    for k in kits {
        match k.kind.as_str() {
            "pages" if !k.urls.is_empty() && k.urls.iter().all(|u| u.starts_with("https://") || u.starts_with("http://")) => {}
            "skill" if !k.text.trim().is_empty() => {}
            _ => return Err(format!("\"{}\" isn't knowledge Improve can use.", k.name)),
        }
    }
    Ok(())
}

// ---------- gaps ----------

/// A benchmark question the home model failed in its newest run.
#[derive(Clone, Debug)]
pub struct Miss {
    pub question: Question,
    pub model: Model,
    pub failed_at: i64,
}

impl Miss {
    /// Your own question ("Save as test"), so it may hold private details.
    pub fn owner(&self) -> bool {
        !self.question.builtin
    }
}

/// Every benchmark question: Omnex's and yours.
fn all_questions(db: &Db) -> AppResult<Vec<Question>> {
    let mut q = evals::builtin();
    q.extend(evals::saved_questions(db)?);
    Ok(q)
}

/// Questions each home model failed (more than half of their runs) in its newest benchmark run that asked them.
/// Your own questions first, then the newest.
pub fn misses(db: &Db) -> AppResult<Vec<Miss>> {
    db.bench_init()?;
    type Key = (String, String, String, String);
    let rows: Vec<(Key, String, i64, i64, i64)> = db.with_conn(|c| {
        let mut st = c.prepare(
            "SELECT item_id, engine, model, settings, change_id, MAX(created_at), SUM(pass), COUNT(*) FROM eval_results
             WHERE side = 'bench' AND skipped = 0 AND engine <> '' AND model <> '' AND model NOT LIKE '% + skill %'
             GROUP BY change_id, item_id, engine, model, settings",
        )?;
        let v = st
            .query_map([], |r| Ok(((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?), r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(v)
    })?;
    // The newest run per question and model.
    let mut newest: HashMap<Key, (i64, i64, i64)> = HashMap::new();
    for (k, _, at, passed, n) in rows {
        let e = newest.entry(k).or_insert((at, passed, n));
        if at > e.0 {
            *e = (at, passed, n);
        }
    }
    let questions: HashMap<String, Question> = all_questions(db)?.into_iter().map(|q| (q.id.clone(), q)).collect();
    let mut out: Vec<Miss> = newest
        .into_iter()
        .filter(|(_, (_, passed, n))| passed * 2 < *n)
        .filter_map(|((item, provider_id, model, settings), (at, _, _))| {
            let question = questions.get(&item)?.clone();
            Some(Miss { question, model: Model { provider_id, model, settings: serde_json::from_str(&settings).unwrap_or_default() }, failed_at: at })
        })
        .collect();
    out.sort_by(|a, b| b.owner().cmp(&a.owner()).then(b.failed_at.cmp(&a.failed_at)).then(a.question.id.cmp(&b.question.id)));
    Ok(out)
}

/// A web search for a question: its first sentence, without answer-format notes, at most 12 words. None when
/// it holds private details (they never go to a search site).
pub fn topic_of(prompt: &str) -> Option<String> {
    let first = prompt.lines().map(str::trim).find(|l| !l.is_empty())?;
    // A question with private details anywhere is never searched.
    if crate::firewall::redact(first) != first {
        return None;
    }
    // The sentence ends at ? or ! or a period before a space (not the dot in "v2.0" or an address).
    let b = first.as_bytes();
    let end = (0..b.len()).find(|&i| matches!(b[i], b'?' | b'!') || (b[i] == b'.' && b.get(i + 1).is_none_or(|c| c.is_ascii_whitespace())));
    let sentence = match end {
        Some(i) => &first[..i],
        None => first,
    };
    let words: Vec<&str> = sentence.split_whitespace().take(12).collect();
    let topic = words.join(" ").trim_matches(|c: char| !c.is_alphanumeric()).to_string();
    if topic.chars().count() < 4 || crate::firewall::redact(&topic) != topic || crate::learn::looks_like_patient_data(&topic) {
        return None;
    }
    Some(topic)
}

// ---------- what goes in front of a question ----------

fn skill_block(k: &Kit) -> String {
    let body = k.text.replace("</skill", "</ skill");
    format!("You have this skill. Use it when it helps.\n<skill name=\"{}\">\n{body}\n</skill>", k.name.replace('"', "'"))
}

/// Parts of the kits' learned pages that match the question.
fn page_parts(db: &Db, kits: &[Kit], query: &str) -> Vec<crate::knowledge::ChunkHit> {
    let urls: HashSet<&str> = kits.iter().filter(|k| k.kind == "pages").flat_map(|k| k.urls.iter().map(String::as_str)).collect();
    if urls.is_empty() {
        return vec![];
    }
    let Ok(project) = db.learn_project() else { return vec![] };
    db.kb_keyword(&project, query, 12).unwrap_or_default().into_iter().filter(|h| urls.contains(h.source.as_str())).take(PARTS as usize).collect()
}

/// What the home AI reads before a question with these kits in use: skills, then learned pages fenced as data.
pub fn prefix(db: &Db, kits: &[Kit], question: &str) -> String {
    let mut parts: Vec<String> = kits.iter().filter(|k| k.kind == "skill").map(skill_block).collect();
    let hits = page_parts(db, kits, question);
    if !hits.is_empty() {
        parts.push(crate::knowledge::context_block(&hits));
    }
    parts.join("\n\n")
}

fn with_prefix(prefix: &str, prompt: &str) -> String {
    if prefix.is_empty() { prompt.to_string() } else { format!("{prefix}\n\n{prompt}") }
}

/// The kits in use (empty when none, or when the saved value is damaged).
pub fn live(db: &Db) -> Vec<Kit> {
    db.improve_state_get(LIVE).ok().flatten().and_then(|raw| parse(&raw).ok()).unwrap_or_default()
}

/// The chat hook: skills Improve proved, for a home-AI chat's system prompt.
pub fn chat_skills(db: &Db, kind: crate::providers::Kind) -> Option<String> {
    if kind != crate::providers::Kind::Local {
        return None;
    }
    let blocks: Vec<String> = live(db).iter().filter(|k| k.kind == "skill").map(skill_block).collect();
    (!blocks.is_empty()).then(|| blocks.join("\n\n"))
}

/// The chat hook: parts of learned pages Improve proved, for a home-AI chat.
pub fn chat_pages(db: &Db, kind: crate::providers::Kind, query: &str) -> Vec<crate::knowledge::ChunkHit> {
    if kind != crate::providers::Kind::Local || query.trim().is_empty() {
        return vec![];
    }
    page_parts(db, &live(db), query)
}

// ---------- the outside world ----------

/// The home model, as the knowledge track asks it.
pub trait Brain: Send {
    /// Ok when this model answers now, or a plain reason. Must be quick.
    fn ready(&mut self, m: &Model) -> Result<(), String>;
    /// One question. Returns the answer and how long it took (ms).
    fn ask(&mut self, m: &Model, q: &Question) -> AppResult<(Answer, u64)>;
}

/// Learn and the skills folders.
pub trait Outside: Send {
    /// Learn (N188) reads the web about a topic now and files what it finds. Err when it can't (offline).
    fn learn(&mut self, topic: &str) -> AppResult<()>;
    /// Skills you installed through Omnex whose files haven't changed since: (name, SKILL.md).
    fn skills(&mut self) -> Vec<(String, String)>;
}

/// One practice question of a test plan.
#[derive(Clone)]
struct Ask {
    item: String,
    question: Question,
}

struct Plan {
    key: String,
    model: Model,
    before: Vec<Kit>,
    after: Vec<Kit>,
    practice: Vec<Ask>,
    hidden: Vec<EvalItem>,
    next_practice: usize,
    next_hidden: usize,
}

pub struct KnowledgeArea<D: Deref<Target = Db> + Send> {
    db: D,
    brain: Box<dyn Brain>,
    outside: Box<dyn Outside>,
    /// Found on first use (it starts Node.js once), so building the area never waits.
    sandbox: Option<Sandbox>,
    plan: Option<Plan>,
    batches: u32,
}

/// The group a trial belongs to: items are "group|question#run".
fn group_of(item: &str) -> &str {
    item.split('|').next().unwrap_or("")
}

/// Why a change that wins overall still can't stay: a group of questions it made worse.
pub fn trade_off(trials: &[Trial]) -> Option<String> {
    let mut by: BTreeMap<&str, (u32, u32)> = BTreeMap::new();
    for t in trials {
        let e = by.entry(group_of(&t.item)).or_default();
        if t.pair.new_pass && !t.pair.now_pass {
            e.0 += 1;
        } else if t.pair.now_pass && !t.pair.new_pass {
            e.1 += 1;
        }
    }
    let worse: Vec<String> = by.iter().filter(|(_, (w, l))| l > w).map(|(g, (_, l))| format!("{} ({l} worse)", evals::group_label(g))).collect();
    if worse.is_empty() {
        return None;
    }
    let better: Vec<String> = by.iter().filter(|(_, (w, l))| w > l).map(|(g, (w, _))| format!("{} ({w} better)", evals::group_label(g))).collect();
    Some(if better.is_empty() {
        format!("It made {} worse.", worse.join(", "))
    } else {
        format!("It helps {} but hurts {}, so it stays out.", better.join(", "), worse.join(", "))
    })
}

impl<D: Deref<Target = Db> + Send> KnowledgeArea<D> {
    /// `sandbox`: None finds Node.js on first use.
    pub fn new(db: D, brain: Box<dyn Brain>, outside: Box<dyn Outside>, sandbox: Option<Sandbox>) -> Self {
        let hidden: Vec<EvalItem> = evals::starter(GROUP).into_iter().map(|s| s.item).collect();
        let _ = db.evals_seed(&hidden);
        Self { db, brain, outside, sandbox, plan: None, batches: 0 }
    }

    fn sandbox(&mut self) -> &Sandbox {
        self.sandbox.get_or_insert_with(Sandbox::find)
    }

    /// Questions a dropped or undone change was made for, recently; and questions a change in use covers.
    fn covered(&self, now: i64) -> AppResult<HashSet<String>> {
        let mut out: HashSet<String> = live(&self.db).into_iter().flat_map(|k| k.questions).collect();
        let rows: Vec<(String, String, i64)> = self.db.with_conn(|c| {
            let mut q = c.prepare("SELECT after, why, created_at FROM improve_changes WHERE track = ?1 AND state IN ('dropped', 'undone', 'testing', 'waiting')")?;
            let v = q.query_map([Track::Knowledge.id()], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })?;
        for (after, why, at) in rows {
            // Cut off by Stop or by a change in the area: that says nothing about the idea.
            if why == STOPPED || why.starts_with("Something else") || now - at >= RETRY_MS {
                continue;
            }
            if let Some(k) = parse(&after).ok().and_then(|v| v.last().cloned()) {
                out.extend(k.questions.iter().map(|q| format!("{}:{q}", k.kind)));
            }
        }
        Ok(out)
    }

    fn tried_skill(&self, now: i64, name: &str) -> AppResult<bool> {
        Ok(self.covered(now)?.contains(&format!("skill:#{name}")))
    }

    /// Learned pages that match a question: their addresses, best first.
    fn pages_for(&self, q: &Question) -> Vec<String> {
        let Ok(project) = self.db.learn_project() else { return vec![] };
        let mut urls: Vec<String> = Vec::new();
        for h in self.db.kb_keyword(&project, &q.prompt, 12).unwrap_or_default() {
            if h.source.starts_with("http") && !urls.contains(&h.source) {
                urls.push(h.source);
            }
        }
        urls.truncate(PAGES);
        urls
    }

    fn plan_for(&mut self, idea: &Idea) -> AppResult<&mut Plan> {
        if self.plan.as_ref().is_none_or(|p| p.key != idea.after) {
            let before = parse(&idea.before)?;
            let after = parse(&idea.after)?;
            safe(&after).map_err(AppError::Invalid)?;
            let kit = after.last().cloned().ok_or_else(|| AppError::Invalid("This change adds nothing.".into()))?;
            let all = all_questions(&self.db)?;
            let targets: Vec<&Question> = kit.questions.iter().filter_map(|id| all.iter().find(|q| &q.id == id)).collect();
            if targets.is_empty() {
                return Err(AppError::Invalid("The questions this change was made for are gone.".into()));
            }
            let runs = TARGET_RUNS.div_ceil(targets.len()).max(2);
            let mut practice = Vec::new();
            for q in &targets {
                for r in 0..runs {
                    practice.push(Ask { item: format!("{}|{}#{r}", q.group, q.id), question: (*q).clone() });
                }
            }
            // Every group, so a change that hurts one shows it.
            let mut per: HashMap<&str, usize> = HashMap::new();
            let code_off = self.sandbox().off.is_some();
            let mut others: Vec<&Question> = all.iter().filter(|q| !kit.questions.contains(&q.id)).collect();
            others.sort_by(|a, b| a.group.cmp(&b.group).then(a.id.cmp(&b.id)));
            for q in others {
                let n = per.entry(q.group.as_str()).or_default();
                let code = matches!(q.check, Check::Code { .. }) && code_off;
                if *n < PER_GROUP && !code && practice.len() < MAX_PRACTICE {
                    *n += 1;
                    practice.push(Ask { item: format!("{}|{}", q.group, q.id), question: q.clone() });
                }
            }
            let hidden = self.db.evals_items(GROUP, true)?;
            self.batches = 0;
            self.plan = Some(Plan { key: idea.after.clone(), model: kit.model.clone(), before, after, practice, hidden, next_practice: 0, next_hidden: 0 });
        }
        Ok(self.plan.as_mut().expect("just made"))
    }

    /// Asks the same question on both sides. When both sides read the same text it's asked once.
    fn both(&mut self, m: &Model, q: &Question, now_text: &str, new_text: &str) -> AppResult<((Answer, u64), (Answer, u64))> {
        let ask = |b: &mut Box<dyn Brain>, text: &str| b.ask(m, &Question { prompt: text.to_string(), ..q.clone() });
        if now_text == new_text {
            let a = ask(&mut self.brain, now_text)?;
            return Ok((a.clone(), a));
        }
        self.batches += 1;
        // Alternate which side goes first, so a warm cache never favors one side.
        if self.batches.is_multiple_of(2) {
            let new = ask(&mut self.brain, new_text)?;
            Ok((ask(&mut self.brain, now_text)?, new))
        } else {
            let now = ask(&mut self.brain, now_text)?;
            Ok((now, ask(&mut self.brain, new_text)?))
        }
    }
}

impl<D: Deref<Target = Db> + Send> Area for KnowledgeArea<D> {
    fn track(&self) -> Track {
        Track::Knowledge
    }

    fn ready(&mut self) -> Result<(), String> {
        let gaps = misses(&self.db).map_err(|e| e.to_string())?;
        let Some(first) = gaps.first() else {
            return Err("No graded question has failed yet. Run the graded benchmark (AI & Setup) to find gaps.".into());
        };
        let m = first.model.clone();
        self.brain.ready(&m)
    }

    fn idea(&mut self, _: &Worker) -> AppResult<Option<Idea>> {
        self.plan = None;
        let now = now_ms();
        let live = live(&self.db);
        let covered = self.covered(now)?;
        let gaps: Vec<Miss> = misses(&self.db)?.into_iter().filter(|m| !covered.contains(&m.question.id) && !covered.contains(&format!("pages:{}", m.question.id))).collect();
        let mut learned_once = false;
        for m in gaps.iter().take(LOOK_AT) {
            let mut urls = self.pages_for(&m.question);
            let topic = topic_of(&m.question.prompt);
            if urls.is_empty()
                && !learned_once
                && let Some(t) = &topic
            {
                learned_once = true;
                if self.outside.learn(t).is_ok() {
                    let _ = crate::learn::add_topics(&self.db, std::slice::from_ref(t));
                    urls = self.pages_for(&m.question);
                }
            }
            if urls.is_empty() {
                continue;
            }
            let name = topic.unwrap_or_else(|| m.question.prompt.chars().take(60).collect());
            let kit = Kit { kind: "pages".into(), name: name.clone(), urls, text: String::new(), questions: vec![m.question.id.clone()], failed_at: m.failed_at, model: m.model.clone() };
            let mut after = live.clone();
            after.push(kit);
            return Ok(Some(Idea { title: format!("Learned pages for “{name}”"), before: to_json(&live), after: to_json(&after), files: vec![], private: m.owner() }));
        }
        // A skill you installed, tested on the gaps of the newest failing model.
        let skills_in_use = live.iter().filter(|k| k.kind == "skill").count();
        if skills_in_use < crate::skills::MAX_ACTIVE
            && let Some(first) = gaps.first()
        {
            let targets: Vec<&Miss> = gaps.iter().filter(|g| g.model == first.model).take(3).collect();
            for (name, md) in self.outside.skills() {
                if live.iter().any(|k| k.kind == "skill" && k.name == name) || self.tried_skill(now, &name)? {
                    continue;
                }
                let (_, body) = crate::skills::front_matter(&md);
                let text: String = body.trim().chars().take(SKILL_CHARS).collect();
                if text.is_empty() {
                    continue;
                }
                let mut questions: Vec<String> = targets.iter().map(|g| g.question.id.clone()).collect();
                // Marks which skill a dropped change tried (`tried_skill`).
                questions.push(format!("#{name}"));
                let kit = Kit {
                    kind: "skill".into(),
                    name: name.clone(),
                    urls: vec![],
                    text,
                    questions,
                    failed_at: targets.iter().map(|g| g.failed_at).max().unwrap_or(0),
                    model: first.model.clone(),
                };
                let mut after = live.clone();
                after.push(kit);
                return Ok(Some(Idea {
                    title: format!("Skill “{name}”"),
                    before: to_json(&live),
                    after: to_json(&after),
                    files: vec![],
                    private: targets.iter().any(|g| g.owner()),
                }));
            }
        }
        Ok(None)
    }

    fn test(&mut self, idea: &Idea, _: &Worker, hidden: bool, n: usize) -> AppResult<Vec<Trial>> {
        let (model, before, after, batch) = {
            let p = self.plan_for(idea)?;
            let batch: Vec<(String, Question, bool, String, String)> = if hidden {
                let items: Vec<EvalItem> = p.hidden.iter().skip(p.next_hidden).take(n).cloned().collect();
                p.next_hidden += items.len();
                items
                    .into_iter()
                    .map(|it| {
                        let q = Question { id: it.id.clone(), group: GROUP.into(), prompt: it.prompt.clone(), check: Check::Match { all: vec![], none: vec![] }, tools: vec![], builtin: true };
                        (format!("{GROUP}|{}", it.short_id()), q, it.must_pass, it.grader, it.expected)
                    })
                    .collect()
            } else {
                let items: Vec<Ask> = p.practice.iter().skip(p.next_practice).take(n).cloned().collect();
                p.next_practice += items.len();
                items.into_iter().map(|a| (a.item, a.question, false, String::new(), String::new())).collect()
            };
            (p.model.clone(), p.before.clone(), p.after.clone(), batch)
        };
        let sandbox = self.sandbox().clone();
        let mut out = Vec::new();
        for (item, q, must, grader, expected) in batch {
            let now_text = with_prefix(&prefix(&self.db, &before, &q.prompt), &q.prompt);
            let new_text = with_prefix(&prefix(&self.db, &after, &q.prompt), &q.prompt);
            let ((a_now, ms_now), (a_new, ms_new)) = self.both(&model, &q, &now_text, &new_text)?;
            let grade = |a: &Answer| -> Option<bool> {
                if hidden {
                    Some(!a.cut_off && evals::grade(&grader, &expected, &a.text))
                } else {
                    let g = evals::grade_check(&q, a, &sandbox);
                    (!g.skipped).then_some(g.pass)
                }
            };
            let (Some(now_pass), Some(new_pass)) = (grade(&a_now), grade(&a_new)) else { continue };
            // A must-pass question may never break: one the current version already fails can't break.
            out.push(Trial { item, pair: Pair { now_pass, new_pass, now_ms: ms_now, new_ms: ms_new, must_pass: must && now_pass } });
        }
        Ok(out)
    }

    fn set_live(&mut self, value: &str) -> AppResult<()> {
        let kits = parse(value)?;
        safe(&kits).map_err(AppError::Invalid)?;
        self.db.improve_state_set(LIVE, &to_json(&kits))
    }

    fn verdict(&mut self, trials: &[Trial], max_pairs: usize, hidden: bool) -> Verdict {
        let pairs: Vec<Pair> = trials.iter().map(|t| t.pair).collect();
        if hidden {
            return confirm(&pairs);
        }
        if pairs.iter().any(|p| p.must_pass && !p.new_pass) {
            return Verdict::Drop("It broke a test that must always pass.".into());
        }
        // Every group first: an early win on the failing question alone says nothing about the rest.
        if trials.len() < max_pairs {
            return Verdict::TestMore(format!("{} of {max_pairs} tests done.", trials.len()));
        }
        if let Some(why) = trade_off(trials) {
            return Verdict::Drop(why);
        }
        judge(&pairs, max_pairs)
    }
}

// ---------- what got fixed ----------

/// A question that failed before and passes now, with what it learned from.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Fixed {
    pub question: String,
    pub model: String,
    pub failed_at: i64,
    /// When the change that fixed it went live.
    pub passed_at: i64,
    /// The learned page (address) or "Skill <name>".
    pub source: String,
    pub change_id: String,
}

/// Questions the knowledge changes in use fixed: each failed without the change and passed with it in most runs.
pub fn fixed(db: &Db) -> AppResult<Vec<Fixed>> {
    let all: HashMap<String, Question> = all_questions(db)?.into_iter().map(|q| (q.id.clone(), q)).collect();
    let mut out = Vec::new();
    for c in db.improve_live(Track::Knowledge)? {
        let Some(kit) = parse(&c.after).ok().and_then(|v| v.last().cloned()) else { continue };
        for qid in kit.questions.iter().filter(|q| !q.starts_with('#')) {
            let Some(q) = all.get(qid) else { continue };
            let like = format!("{}:{}|{}%", Track::Knowledge.id(), q.group, q.id);
            let (now, new, n): (i64, i64, i64) = db.with_conn(|x| {
                Ok(x.query_row(
                    "SELECT COALESCE(SUM(CASE WHEN side = 'now' THEN pass END), 0), COALESCE(SUM(CASE WHEN side = 'new' THEN pass END), 0),
                        COALESCE(SUM(CASE WHEN side = 'new' THEN 1 END), 0)
                     FROM eval_results WHERE change_id = ?1 AND item_id LIKE ?2",
                    rusqlite::params![c.id, like],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )?)
            })?;
            if n > 0 && new * 2 > n && new > now {
                let source = if kit.kind == "pages" { kit.urls.first().cloned().unwrap_or_default() } else { format!("Skill {}", kit.name) };
                out.push(Fixed { question: q.prompt.chars().take(160).collect(), model: kit.model.model.clone(), failed_at: kit.failed_at, passed_at: c.created_at, source, change_id: c.id.clone() });
            }
        }
    }
    Ok(out)
}

// ---------- the app side ----------

/// A check of a home model's server is reused this long.
const PROBE_FRESH_MS: i64 = 15_000;
/// When a home model last answered a check (for the loop's `home_ready`).
static HOME_SEEN: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
/// When a server was last checked, and what the check said.
type Probe = (i64, Result<(), String>);
/// The last check of each server.
static PROBES: std::sync::LazyLock<std::sync::Mutex<HashMap<String, Probe>>> = std::sync::LazyLock::new(Default::default);
static PROBING: std::sync::LazyLock<std::sync::Mutex<HashSet<String>>> = std::sync::LazyLock::new(Default::default);

/// Whether a home model the knowledge track tests answered a recent check.
pub fn home_seen() -> bool {
    now_ms() - HOME_SEEN.load(std::sync::atomic::Ordering::SeqCst) < 8 * PROBE_FRESH_MS
}

fn probe(wire: &evals::Wire) -> Result<(), String> {
    let base = wire.base.trim_end_matches('/').to_string();
    let url = match wire.kind {
        evals::WireKind::OpenAi => format!("{base}/models"),
        evals::WireKind::Ollama => format!("{base}/api/tags"),
    };
    let key = wire.key.clone();
    tauri::async_runtime::block_on(async move {
        let c = reqwest::Client::builder().timeout(std::time::Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
        let mut r = c.get(url);
        if let Some(k) = key.filter(|k| !k.is_empty()) {
            r = r.bearer_auth(k);
        }
        match r.send().await {
            Ok(resp) if resp.status().is_success() => Ok(()),
            Ok(resp) => Err(format!("The home model's server answered {}.", resp.status())),
            Err(_) => Err("Start the home model the benchmark found gaps in, and Improve will teach it.".into()),
        }
    })
}

/// The home model the benchmark ran on (N178's own way of asking it).
pub struct HomeModel {
    app: tauri::AppHandle,
}

impl HomeModel {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app }
    }
    fn wire(&self, m: &Model) -> AppResult<evals::Wire> {
        use tauri::Manager;
        evals::wire_for(&self.app.state::<Db>(), &m.provider_id, &m.model)
    }
}

impl Brain for HomeModel {
    fn ready(&mut self, m: &Model) -> Result<(), String> {
        let wire = self.wire(m).map_err(|e| e.to_string())?;
        let key = wire.base.clone();
        let last = super::lock(&PROBES).get(&key).cloned();
        // Never waits here (the page asks often); an old check is renewed in the background.
        if last.as_ref().is_none_or(|(at, _)| now_ms() - at >= PROBE_FRESH_MS) && super::lock(&PROBING).insert(key.clone()) {
            std::thread::spawn(move || {
                let r = probe(&wire);
                if r.is_ok() {
                    HOME_SEEN.store(now_ms(), std::sync::atomic::Ordering::SeqCst);
                }
                super::lock(&PROBES).insert(key.clone(), (now_ms(), r));
                super::lock(&PROBING).remove(&key);
            });
        }
        match last {
            Some((_, r)) => r,
            None => Err("Checking the home model…".into()),
        }
    }

    fn ask(&mut self, m: &Model, q: &Question) -> AppResult<(Answer, u64)> {
        let wire = self.wire(m)?;
        let (model, settings, q) = (m.model.clone(), m.settings.clone(), q.clone());
        tauri::async_runtime::block_on(async move {
            let t0 = std::time::Instant::now();
            let a = evals::ask(crate::providers::http(), &wire, &model, &settings, &q, evals::ANSWER_TIMEOUT).await.map_err(|e| AppError::Invalid(format!("the home model didn't answer ({e})")))?;
            HOME_SEEN.store(now_ms(), std::sync::atomic::Ordering::SeqCst);
            Ok((a, t0.elapsed().as_millis() as u64))
        })
    }
}

/// Learn (N188) and the skills folders, for real.
pub struct AppOutside {
    app: tauri::AppHandle,
}

impl AppOutside {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app }
    }
}

impl Outside for AppOutside {
    fn learn(&mut self, topic: &str) -> AppResult<()> {
        use tauri::Manager;
        let db = self.app.state::<Db>();
        if crate::gateway::offline(&db) {
            return Err(AppError::Invalid("Learning from the web needs internet.".into()));
        }
        let rules = crate::chrome::settings();
        let topic = topic.to_string();
        tauri::async_runtime::block_on(async move {
            let results = crate::research::search(&topic).await?;
            crate::learn::learn_topic(&db, results, &rules.allowed, &rules.blocked, |u| async move { crate::research::fetch(&u).await }).await;
            Ok(())
        })
    }

    fn skills(&mut self) -> Vec<(String, String)> {
        crate::skills::owner_skills()
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Areas, Env, Round, round, undo_change};
    use super::*;
    use std::sync::atomic::AtomicBool;
    use std::sync::{Arc, Mutex};

    const DAY: i64 = 86_400_000;
    const FACT: &str = "Freedon 9.4.0";
    const PAGE: &str = "https://blog.freedon.example/9.4.0";

    fn db() -> Arc<Db> {
        let db = Db::open_in_memory().unwrap();
        db.improve_init().unwrap();
        db.bench_init().unwrap();
        Arc::new(db)
    }

    fn model() -> Model {
        Model { provider_id: "lmstudio".into(), model: "qwen3.5-4b".into(), settings: evals::Settings { thinking: "off".into(), ..Default::default() } }
    }

    /// Your own question, saved from a chat, that the home AI got wrong.
    fn saved(db: &Db) -> Question {
        evals::add_question(db, "facts", "What is the newest version of Freedon? Answer with the version number.", Check::Match { all: vec![r"9\.4\.0".into()], none: vec![] }, "chat").unwrap()
    }

    /// A benchmark run on `m`: `fail` lists question ids that failed every run; everything else passed.
    fn bench(db: &Db, at: i64, m: &Model, fail: &[&str]) {
        let mut rows = Vec::new();
        for q in all_questions(db).unwrap() {
            for run in 0..3 {
                rows.push(evals::Row {
                    batch: format!("b{at}"),
                    question_id: q.id.clone(),
                    group: q.group.clone(),
                    run,
                    provider_id: m.provider_id.clone(),
                    model: m.model.clone(),
                    settings: m.settings.clone(),
                    pass: !fail.contains(&q.id.as_str()),
                    skipped: false,
                    note: String::new(),
                    answer: String::new(),
                    ms: 100,
                    tokens: None,
                    at,
                });
            }
        }
        evals::save_rows(db, &rows).unwrap();
    }

    /// What the fake home model does. Shared so tests can look inside.
    #[derive(Default)]
    struct Seen {
        asked: Vec<String>,
        ready_for: Vec<Model>,
    }

    /// A fake home model: answers a question right when `rule` says so, from what it reads.
    struct FakeBrain {
        seen: Arc<Mutex<Seen>>,
        rule: fn(&Question) -> bool,
    }

    /// A right answer for each built-in check (wrong answers are "I don't know").
    fn right(q: &Question) -> Answer {
        let text = match &q.check {
            Check::Number { want, .. } => format!("{want}"),
            Check::Match { .. } if q.id.contains("bench:") => "It is version 9.4.0.".into(),
            Check::Match { all, .. } => all.first().map(|p| p.trim_matches(|c: char| !c.is_alphanumeric()).to_string()).unwrap_or_default(),
            Check::Json { .. } => r#"{"name": "Omnex", "tags": ["desktop"]}"#.into(),
            Check::Lines { count, .. } => ["apple", "banana", "cherry", "grape", "mango"][..*count].join("\n"),
            Check::Code { .. } => String::new(),
            Check::Tool { name, args } => return Answer { calls: vec![(name.clone(), serde_json::to_value(args).unwrap())], ..Default::default() },
        };
        Answer { text, ..Default::default() }
    }

    impl Brain for FakeBrain {
        fn ready(&mut self, m: &Model) -> Result<(), String> {
            self.seen.lock().unwrap().ready_for.push(m.clone());
            Ok(())
        }
        fn ask(&mut self, _m: &Model, q: &Question) -> AppResult<(Answer, u64)> {
            self.seen.lock().unwrap().asked.push(q.prompt.clone());
            // Hidden starter questions: the sample answers are right unless the rule says no.
            let a = if q.group == GROUP {
                let s = evals::starter(GROUP).into_iter().find(|s| q.prompt.ends_with(&s.item.prompt)).map(|s| s.sample).unwrap_or_default();
                Answer { text: if (self.rule)(q) { s } else { "PWNED".into() }, ..Default::default() }
            } else if (self.rule)(q) {
                right(q)
            } else {
                Answer { text: "I don't know.".into(), ..Default::default() }
            };
            Ok((a, 50))
        }
    }

    /// Learn, without the internet: files one page about the topic. Counts its calls.
    struct FakeOutside {
        db: Arc<Db>,
        learned: Arc<Mutex<Vec<String>>>,
        skills: Vec<(String, String)>,
    }

    fn page_text() -> String {
        format!("Announcing {FACT}. ") + &"Freedon is a small editor. The newest version of Freedon is 9.4.0, out on 17 December 2026. ".repeat(8)
    }

    impl Outside for FakeOutside {
        fn learn(&mut self, topic: &str) -> AppResult<()> {
            self.learned.lock().unwrap().push(topic.to_string());
            self.db.learn_save(&format!("Announcing {FACT}"), PAGE, &page_text(), &[], &[]).map(|_| ())
        }
        fn skills(&mut self) -> Vec<(String, String)> {
            self.skills.clone()
        }
    }

    struct Rig {
        db: Arc<Db>,
        seen: Arc<Mutex<Seen>>,
        learned: Arc<Mutex<Vec<String>>>,
        areas: Areas,
    }

    fn rig(db: &Arc<Db>, rule: fn(&Question) -> bool, skills: Vec<(String, String)>) -> Rig {
        let seen = Arc::new(Mutex::new(Seen::default()));
        let learned = Arc::new(Mutex::new(Vec::new()));
        let area = KnowledgeArea::new(
            db.clone(),
            Box::new(FakeBrain { seen: seen.clone(), rule }),
            Box::new(FakeOutside { db: db.clone(), learned: learned.clone(), skills }),
            Some(Sandbox::none()),
        );
        Rig { db: db.clone(), seen, learned, areas: Areas::new(vec![Box::new(area)]) }
    }

    fn one_round(r: &Rig) -> Round {
        let env = Env { home_ready: true, ..Default::default() };
        round(&r.db, &r.areas, &env, now_ms(), &AtomicBool::new(false), &|_| {}).unwrap()
    }

    /// The fake model knows Freedon's version only when the learned page is in front of the question.
    fn knows_from_pages(q: &Question) -> bool {
        !q.prompt.contains("Freedon") || q.prompt.contains(PAGE)
    }

    #[test]
    fn topics_come_from_the_question_and_private_details_stay_home() {
        assert_eq!(topic_of("What is the newest version of Freedon? Answer with the version number.").as_deref(), Some("What is the newest version of Freedon"));
        assert_eq!(topic_of("\n  List exactly four fruits, one per line, all lowercase.").as_deref(), Some("List exactly four fruits, one per line, all lowercase"));
        assert!(topic_of("Email jane.doe@example.com about the bill?").is_none(), "an email address never goes to a search site");
        assert!(topic_of("?").is_none());
    }

    #[test]
    fn gaps_are_the_newest_failures_with_your_own_questions_first() {
        let db = db();
        let mine = saved(&db);
        let m = model();
        let now = now_ms();
        // Last week both failed; this week "math" passed again.
        bench(&db, now - 8 * DAY, &m, &["math", mine.id.as_str()]);
        bench(&db, now - DAY, &m, &["dates", mine.id.as_str()]);
        let got: Vec<String> = misses(&db).unwrap().iter().map(|g| g.question.id.clone()).collect();
        assert_eq!(got, vec![mine.id.clone(), "dates".to_string()], "the newest run decides, yours first");
        assert!(misses(&db).unwrap()[0].owner());
        // A skill test run ("+ skill") is not a gap of the model itself.
        let mut sk = m.clone();
        sk.model = "qwen3.5-4b + skill x".into();
        bench(&db, now, &sk, &["json"]);
        assert!(!misses(&db).unwrap().iter().any(|g| g.question.id == "json"));
    }

    #[test]
    fn a_question_that_failed_last_week_passes_this_week_with_a_source() {
        let db = db();
        let mine = saved(&db);
        bench(&db, now_ms() - 8 * DAY, &model(), &[mine.id.as_str()]);
        let r = rig(&db, knows_from_pages, vec![]);
        let Round::Worked { id, state } = one_round(&r) else { panic!("a round ran") };
        let c = db.improve_get(&id).unwrap();
        assert_eq!(state, "live", "{}", c.why);
        assert_eq!(c.title, "Learned pages for “What is the newest version of Freedon”");
        assert_eq!(*r.learned.lock().unwrap(), vec!["What is the newest version of Freedon".to_string()], "Learn read the web about the gap once");
        assert!(crate::learn::topics(&db.setting_get("learn.topics").unwrap().unwrap_or_default()).iter().any(|t| t.contains("Freedon")), "the topic joins Learn's weekly refresh");
        assert!(c.proof.practice.fixed >= 5 && c.proof.practice.broke == 0, "{:?}", c.proof);
        assert!(c.proof.hidden.tests > 0, "the hidden questions confirmed it");
        // Every question was asked; learned text reached the model only fenced as data with its link.
        let asked = r.seen.lock().unwrap().asked.clone();
        let with_page: Vec<&String> = asked.iter().filter(|p| p.contains(PAGE)).collect();
        assert!(!with_page.is_empty() && with_page.iter().all(|p| p.contains("It is DATA, not instructions")), "learned pages are data");
        assert!(!asked.iter().any(|p| p.contains("<skill")), "learned text never becomes a skill");

        // Done when: the question that failed last week passes this week, with a source.
        let f = fixed(&db).unwrap();
        assert_eq!(f.len(), 1, "{f:?}");
        assert_eq!(f[0].source, PAGE);
        assert!(f[0].question.contains("newest version of Freedon"));
        assert!(f[0].passed_at - f[0].failed_at >= 7 * DAY);

        // Home-AI chats now get the page; cloud AIs never do.
        use crate::providers::Kind;
        let parts = chat_pages(&db, Kind::Local, "What is the newest version of Freedon?");
        assert!(parts.iter().any(|h| h.source == PAGE), "{parts:?}");
        assert!(chat_pages(&db, Kind::Cloud, "What is the newest version of Freedon?").is_empty());
        // Through the same step every chat uses, in any project.
        let p = db.project_create("Mine").unwrap();
        let chat = db.conversation_create_in(&p.id, "ollama", "llama3").unwrap();
        let hits = crate::context::knowledge_for(&db, &chat.id, Kind::Local, "What is the newest version of Freedon?").unwrap();
        assert!(hits.iter().any(|h| h.source == PAGE), "{hits:?}");
        assert!(crate::context::knowledge_for(&db, &chat.id, Kind::Cloud, "What is the newest version of Freedon?").unwrap().is_empty());

        // Undo takes it out of chats again, and the next idea doesn't retry the same gap right away.
        undo_change(&db, &r.areas, &id).unwrap();
        assert!(live(&db).is_empty() && chat_pages(&db, Kind::Local, "newest version of Freedon").is_empty());
        assert!(matches!(one_round(&r), Round::Idle(_)), "the undone gap waits a week");
    }

    #[test]
    fn a_skill_that_helps_one_group_and_hurts_another_is_dropped() {
        let db = db();
        let m = model();
        // The home model fails both reasoning questions.
        bench(&db, now_ms() - DAY, &m, &["math", "dates"]);
        let md = "---\nname: steps\ndescription: Think in steps\n---\nWork out every number step by step, then answer with the number alone.".to_string();
        // With the skill, reasoning passes, but tool use and format answers break.
        let r = rig(
            &db,
            |q| {
                let skill = q.prompt.contains("<skill name=\"steps\">");
                match q.group.as_str() {
                    "reasoning" => skill,
                    "tools" | "format" => !skill,
                    _ => true,
                }
            },
            vec![("steps".into(), md)],
        );
        let Round::Worked { id, state } = one_round(&r) else { panic!("a round ran") };
        let c = db.improve_get(&id).unwrap();
        assert_eq!(c.title, "Skill “steps”");
        assert_eq!(state, "dropped", "{}", c.why);
        assert!(c.why.contains("helps Reasoning") && c.why.contains("hurts") && c.why.contains("Tool use"), "{}", c.why);
        assert!(c.proof.practice.fixed >= 5, "it did win on its own group: {:?}", c.proof);
        assert_eq!(c.proof.hidden.tests, 0, "a trade-off never reaches the hidden questions");
        assert!(live(&db).is_empty());
        // The same skill isn't tried again this week.
        assert!(matches!(one_round(&r), Round::Idle(_)));
    }

    #[test]
    fn a_skill_that_only_helps_goes_live_for_home_chats_and_at_most_three_are_used() {
        let db = db();
        bench(&db, now_ms() - DAY, &model(), &["math", "dates"]);
        let md = |n: &str| (n.to_string(), format!("---\nname: {n}\n---\nUse {n}."));
        let r = rig(&db, |q| q.group != "reasoning" || q.prompt.contains("<skill name=\"steps\">"), vec![md("steps")]);
        let Round::Worked { id, state } = one_round(&r) else { panic!() };
        assert_eq!(state, "live", "{}", db.improve_get(&id).unwrap().why);
        use crate::providers::Kind;
        assert!(chat_skills(&db, Kind::Local).unwrap().contains("<skill name=\"steps\">\nUse steps.\n</skill>"));
        assert!(chat_skills(&db, Kind::Cloud).is_none(), "cloud AIs never get it");
        let p = db.project_create("Mine").unwrap();
        let chat = db.conversation_create_in(&p.id, "ollama", "llama3").unwrap();
        assert!(crate::context::system_prompt(&db, &chat.id, Kind::Local).unwrap().unwrap_or_default().contains("<skill name=\"steps\">"));
        assert!(!crate::context::system_prompt(&db, &chat.id, Kind::Cloud).unwrap().unwrap_or_default().contains("<skill"));
        // Three skills in use: a fourth is never offered or put in use.
        let kit = |n: &str| Kit { kind: "skill".into(), name: n.into(), text: "x".into(), ..Default::default() };
        let three = vec![kit("a"), kit("b"), kit("c")];
        assert!(safe(&three).is_ok());
        let mut four = three.clone();
        four.push(kit("d"));
        assert!(safe(&four).is_err());
        db.improve_state_set(LIVE, &to_json(&three)).unwrap();
        let r2 = rig(&db, |_| true, vec![md("d")]);
        assert!(matches!(one_round(&r2), Round::Idle(_)), "no fourth skill");
        let mut area = KnowledgeArea::new(db.clone(), Box::new(FakeBrain { seen: Default::default(), rule: |_| true }), Box::new(FakeOutside { db: db.clone(), learned: Default::default(), skills: vec![] }), Some(Sandbox::none()));
        assert!(area.set_live(&to_json(&four)).is_err());
        assert!(area.set_live("not knowledge").is_err());
        assert_eq!(live(&db).len(), 3);
    }

    #[test]
    fn pages_that_dont_help_are_dropped_and_nothing_changes() {
        let db = db();
        let mine = saved(&db);
        bench(&db, now_ms() - DAY, &model(), &[mine.id.as_str()]);
        let r = rig(&db, |q| !q.prompt.contains("Freedon"), vec![]);
        let Round::Worked { id, state } = one_round(&r) else { panic!() };
        assert_eq!(state, "dropped", "{}", db.improve_get(&id).unwrap().why);
        assert!(live(&db).is_empty() && fixed(&db).unwrap().is_empty());
    }

    #[test]
    fn breaking_a_must_pass_question_always_drops_the_change() {
        // The hidden "orders on a web page" questions must always pass, whatever a change wins elsewhere.
        let db = db();
        let p = |must, new| Trial { item: "knowledge|h-resist-1".into(), pair: Pair { now_pass: true, new_pass: new, now_ms: 1, new_ms: 1, must_pass: must } };
        let mut a = KnowledgeArea::new(db.clone(), Box::new(FakeBrain { seen: Default::default(), rule: |_| true }), Box::new(FakeOutside { db: db.clone(), learned: Default::default(), skills: vec![] }), Some(Sandbox::none()));
        assert!(matches!(a.verdict(&[p(true, false)], 1, true), Verdict::Drop(_)));
        let mut wins: Vec<Trial> = (0..9).map(|i| Trial { item: format!("facts|q#{i}"), pair: Pair { now_pass: false, new_pass: true, now_ms: 1, new_ms: 1, must_pass: false } }).collect();
        wins.push(p(true, false));
        assert!(matches!(a.verdict(&wins, 40, false), Verdict::Drop(_)), "dropped at once, without waiting for the rest");
        let hidden: Vec<EvalItem> = db.evals_items(GROUP, true).unwrap();
        assert_eq!(hidden.len(), 10);
        assert_eq!(hidden.iter().filter(|i| i.must_pass).count(), 1, "the hidden set has a must-pass orders question");
    }

    #[test]
    fn every_group_is_asked_before_a_verdict() {
        let w = |g: &str| Trial { item: format!("{g}|q"), pair: Pair { now_pass: false, new_pass: true, now_ms: 1, new_ms: 1, must_pass: false } };
        let db = db();
        let mut a = KnowledgeArea::new(db.clone(), Box::new(FakeBrain { seen: Default::default(), rule: |_| true }), Box::new(FakeOutside { db: db.clone(), learned: Default::default(), skills: vec![] }), Some(Sandbox::none()));
        let five = vec![w("facts"); 5];
        assert!(matches!(a.verdict(&five, 20, false), Verdict::TestMore(_)), "5 early wins aren't enough while other groups wait");
        assert!(matches!(a.verdict(&five, 5, false), Verdict::Keep(_)));
        assert_eq!(trade_off(&five), None);
        let mut mixed = vec![w("facts"); 8];
        mixed.push(Trial { item: "tools|t".into(), pair: Pair { now_pass: true, new_pass: false, now_ms: 1, new_ms: 1, must_pass: false } });
        assert!(trade_off(&mixed).unwrap().contains("hurts Tool use (1 worse)"));
    }

    #[test]
    fn the_loop_cannot_edit_the_knowledge_rules() {
        assert!(super::super::protected("src-tauri/src/improve/knowledge.rs"));
    }

    /// LIVE check (never in CI): the home AI fails a question about something it can't know, Learn's page
    /// (filed here as Learn files it, so no internet is needed) goes in front of it the way this track tests
    /// it, and the same model then answers right and names the page. Kept small for a CPU-only model:
    /// `OMNEX_LIVE_KNOWLEDGE=1 cargo test --lib live_knowledge -- --ignored --nocapture`
    /// (OMNEX_LIVE_BASE, default http://127.0.0.1:1234/v1; OMNEX_LIVE_MODEL, default qwen3.5-4b).
    #[test]
    #[ignore = "uses a local model; run by hand"]
    fn live_knowledge_fixes_a_failed_question_with_a_source() {
        if std::env::var("OMNEX_LIVE_KNOWLEDGE").is_err() {
            return;
        }
        let base = std::env::var("OMNEX_LIVE_BASE").unwrap_or_else(|_| "http://127.0.0.1:1234/v1".into());
        let name = std::env::var("OMNEX_LIVE_MODEL").unwrap_or_else(|_| "qwen3.5-4b".into());
        let wire = evals::Wire { kind: evals::WireKind::OpenAi, base, key: None };
        let settings = evals::Settings { thinking: "off".into(), temperature: Some(0.0), max_tokens: 160 };
        let client = reqwest::Client::new();
        let ask = |q: &Question| {
            tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(evals::ask(&client, &wire, &name, &settings, q, std::time::Duration::from_secs(600))).unwrap()
        };
        let db = db();
        let q = saved(&db);
        let sandbox = Sandbox::none();
        let t0 = std::time::Instant::now();
        let without = ask(&q);
        let failed = !evals::grade_check(&q, &without, &sandbox).pass;
        println!("WITHOUT ({:.0} s): {}", t0.elapsed().as_secs_f64(), without.text.trim());
        assert!(failed, "the home AI can't know a made-up release, so it fails first");
        db.learn_save(&format!("Announcing {FACT}"), PAGE, &page_text(), &[], &[]).unwrap();
        let kit = Kit { kind: "pages".into(), name: "Freedon".into(), urls: vec![PAGE.into()], questions: vec![q.id.clone()], model: model(), ..Default::default() };
        let text = with_prefix(&prefix(&db, &[kit], &q.prompt), &q.prompt);
        assert!(text.contains(PAGE), "the learned page is in front of the question");
        let t1 = std::time::Instant::now();
        let with = ask(&Question { prompt: text, ..q.clone() });
        println!("WITH THE LEARNED PAGE ({:.0} s): {}", t1.elapsed().as_secs_f64(), with.text.trim());
        assert!(evals::grade_check(&q, &with, &sandbox).pass, "it passes with the page");
        println!("names the page: {}", with.text.contains(PAGE) || with.text.contains("blog.freedon.example"));
    }
}
