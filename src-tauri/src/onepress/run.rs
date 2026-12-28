//! "Install and set up": the fully automatic run. For each ticked feature, in budget order: pull the Ollama model
//! (Ollama keeps its own folder), download speech and voice files through the model slots' verified downloads
//! (which test and switch), fetch the Library archive, write the feature's settings and check each one, then the
//! real speed + logic test for the brains with the swap rule. Old models are deleted only when their own box was
//! ticked. Progress of every download shows in the Downloads bar (each installer reports to it).

use std::collections::{BTreeMap, BTreeSet};

use super::Feature;
use super::logic::{self, BrainTest};
use super::pick::{self, Item, Plan};
use super::store::{Run, Step};
use super::writes::{self, Write};

/// At most this many swaps per feature after failed tests.
pub const MAX_SWAPS: usize = 2;

/// What the run needs from the PC (tests pass a fake that records calls and never downloads).
pub(crate) trait Installer {
    /// Ollama has this model.
    async fn has(&self, tag: &str) -> bool;
    /// Pulls through Ollama (shows in the Downloads bar). Ok once Ollama says it's done.
    async fn pull(&self, tag: &str) -> Result<(), String>;
    /// A model slot: download if needed, test, switch. Ok(message) when the slot uses it.
    async fn slot(&self, slot: &str, model: &str) -> Result<String, String>;
    /// Downloads a Library archive ("name|flavour") and waits for it.
    async fn library(&self, reference: &str) -> Result<String, String>;
    fn get(&self, key: &str) -> Option<String>;
    fn set(&self, key: &str, value: &str) -> Result<(), String>;
    async fn test(&self, tag: &str) -> BrainTest;
    async fn delete(&self, tag: &str) -> Result<(), String>;
    /// A local image engine answering (Forge on 7860, ComfyUI on 8188), by name.
    async fn image_engine(&self) -> Option<String>;
    /// Progress for the panel (the run so far).
    fn report(&self, run: &Run);
}

fn step(run: &mut Run, f: Feature, model: &str, status: &str, line: impl Into<String>) {
    let line = line.into();
    match run.steps.iter_mut().find(|s| s.feature == Some(f)) {
        Some(s) => {
            s.model = model.into();
            s.status = status.into();
            s.line = line;
        }
        None => run.steps.push(Step { feature: Some(f), model: model.into(), status: status.into(), line }),
    }
}

/// Writes one change and checks it took. Returns true when something changed.
async fn apply<I: Installer>(ins: &I, w: &Write) -> Result<bool, String> {
    match w.kind.as_str() {
        "setting" => {
            if ins.get(&w.key).as_deref() == Some(w.value.as_str()) {
                return Ok(false);
            }
            ins.set(&w.key, &w.value)?;
            if ins.get(&w.key).as_deref() != Some(w.value.as_str()) {
                return Err(format!("{} didn't save", w.about));
            }
            Ok(true)
        }
        "router" => {
            let rules = ins.get("router.rules");
            if writes::router_target(rules.as_deref()).as_deref() == Some(w.value.as_str()) {
                return Ok(false);
            }
            ins.set("router.rules", &writes::router_with(rules.as_deref(), &w.value))?;
            if writes::router_target(ins.get("router.rules").as_deref()).as_deref() != Some(w.value.as_str()) {
                return Err("the coding router rule didn't save".into());
            }
            Ok(true)
        }
        "slot" => ins.slot(&w.key, &w.value).await.map(|_| true),
        _ => Ok(false),
    }
}

/// Gets an Ollama model onto the PC and checks Ollama lists it.
async fn ensure<I: Installer>(ins: &I, tag: &str) -> Result<bool, String> {
    if ins.has(tag).await {
        return Ok(false);
    }
    ins.pull(tag).await?;
    if !ins.has(tag).await {
        return Err(format!("Ollama doesn't list {tag} after the download"));
    }
    Ok(true)
}

/// Installs, wires and (for brains) tests one choice. Ok(line) or Err(why).
async fn set_up<I: Installer>(ins: &I, f: Feature, it: &Item, c: &pick::Choice, swapped: bool, writes_for: &[Write], tests: &mut BTreeMap<String, BrainTest>) -> Result<String, String> {
    let mut did = Vec::new();
    match c.runtime.as_str() {
        "ollama" => {
            if ensure(ins, &c.reference).await? {
                did.push("downloaded");
            }
        }
        "library" => {
            if !c.installed {
                return ins.library(&c.reference).await.map(|m| if m.is_empty() { "Downloaded to the Library.".into() } else { m });
            }
            return Ok("Already in your Library.".into());
        }
        "image" => {
            return Ok(match ins.image_engine().await {
                Some(e) => format!("{e} is running: add {} in it (its models folder), then pick it on the Images page.", c.name),
                None => format!("Install Forge or ComfyUI (Images page), then add {}. Omnex can't install an image engine by itself yet.", c.name),
            });
        }
        _ => {}
    }
    for tag in &it.extra {
        ensure(ins, tag).await?;
    }
    let mut changed = 0;
    let mut kept_note = String::new();
    for w in writes_for {
        match apply(ins, w).await {
            Ok(true) => changed += 1,
            Ok(false) => {}
            // Voice control's Thinking slot runs its own test and keeps its model when the new one fails it: a note,
            // not a reason to swap the brain everywhere else.
            Err(e) if f.is_brain() && w.kind == "slot" => kept_note = format!(" Voice control kept its model ({e})."),
            Err(e) => return Err(e),
        }
    }
    if changed > 0 {
        did.push("settings changed");
    }
    // The real test: brains downloaded now, newly put to work, or swapped in (a kept brain already works here).
    let must = swapped || !c.installed || it.action == "switch";
    if f.is_brain() && c.runtime == "ollama" && must {
        let t = match tests.get(&c.reference) {
            Some(t) => t.clone(),
            None => {
                let t = ins.test(&c.reference).await;
                tests.insert(c.reference.clone(), t.clone());
                t
            }
        };
        let v = logic::verdict(f, &t, if c.fit.measured { None } else { c.fit.tok_s });
        if v != "pass" {
            return Err(logic::why(f, &t, c.fit.tok_s));
        }
        return Ok(format!("{} ({}).{kept_note}", if did.is_empty() { "Ready".to_string() } else { cap(&did.join(", ")) }, logic::why(f, &t, c.fit.tok_s)));
    }
    Ok(format!("{}{kept_note}", if did.is_empty() { "Already set up.".to_string() } else { format!("{}.", cap(&did.join(", "))) }))
}

fn cap(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// The whole run. `delete_ok`: the old models the owner ticked for deletion (nothing else is ever deleted).
pub(crate) async fn run<I: Installer>(ins: &I, plan: &Plan, delete_ok: &BTreeSet<String>, mut r: Run) -> Run {
    r.status = "running".into();
    let todo: Vec<&Item> = Feature::BUDGET_ORDER.iter().filter_map(|f| plan.items.iter().find(|i| i.feature == Some(*f))).filter(|i| i.enabled && i.pick.is_some()).collect();
    for it in &todo {
        let f = it.feature.unwrap_or(Feature::Quick);
        step(&mut r, f, &it.pick.as_ref().map(|p| p.name.clone()).unwrap_or_default(), "waiting", "Waiting");
    }
    ins.report(&r);
    let mut tests: BTreeMap<String, BrainTest> = BTreeMap::new();
    let mut fails = 0;
    for it in todo {
        let f = it.feature.unwrap_or(Feature::Quick);
        let Some(first) = it.pick.clone() else { continue };
        let mut tried: BTreeSet<String> = BTreeSet::new();
        let mut choice = first.clone();
        let mut swaps: Vec<String> = Vec::new();
        loop {
            tried.insert(choice.id.clone());
            step(&mut r, f, &choice.name, "working", format!("Setting up {}…", choice.name));
            ins.report(&r);
            let w = if choice.id == first.id { it.writes.clone() } else { swap_writes(&it.writes, &first, &choice) };
            match set_up(ins, f, it, &choice, choice.id != first.id, &w, &mut tests).await {
                Ok(line) => {
                    // An image model without an engine on this PC is a step for the owner, not a finished setup.
                    let guided = choice.runtime == "image" && line.starts_with("Install");
                    let (status, line) = if guided { ("skipped", line) } else if swaps.is_empty() { ("done", line) } else { ("swapped", format!("Swapped to {}: {} {line}", choice.name, swaps.join(" "))) };
                    step(&mut r, f, &choice.name, status, line);
                    break;
                }
                Err(why) => {
                    let next = if f.is_brain() && swaps.len() < MAX_SWAPS { pick::next_best(it, &tried).cloned() } else { None };
                    match next {
                        Some(n) => {
                            swaps.push(format!("{} was dropped because {why}.", choice.name));
                            choice = n;
                        }
                        None => {
                            fails += 1;
                            let line = if swaps.is_empty() { format!("{} didn't work: {why}.", choice.name) } else { format!("{} Then {} didn't work: {why}.", swaps.join(" "), choice.name) };
                            step(&mut r, f, &choice.name, "failed", line);
                            break;
                        }
                    }
                }
            }
        }
        ins.report(&r);
    }
    for d in plan.deletable.iter().filter(|d| delete_ok.contains(&d.tag)) {
        match ins.delete(&d.tag).await {
            Ok(()) => r.steps.push(Step { feature: None, model: d.tag.clone(), status: "done".into(), line: format!("Deleted {} (you said yes).", d.tag) }),
            Err(e) => r.steps.push(Step { feature: None, model: d.tag.clone(), status: "failed".into(), line: format!("Couldn't delete {}: {e}", d.tag) }),
        }
    }
    r.tests = tests.into_values().collect();
    r.status = if fails == 0 { "done" } else if r.steps.iter().any(|s| s.status == "done" || s.status == "swapped") { "partly" } else { "failed" }.into();
    ins.report(&r);
    r
}

/// The same writes with the swapped-in model's tag in place of the first pick's. Hands keeps its model (the
/// replacement may not see pictures).
fn swap_writes(ws: &[Write], from: &pick::Choice, to: &pick::Choice) -> Vec<Write> {
    ws.iter().filter(|w| w.key != writes::HANDS_MODEL).map(|w| Write { value: w.value.replace(&from.reference, &to.reference), ..w.clone() }).collect()
}
