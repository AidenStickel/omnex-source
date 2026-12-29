use super::parse::*;

#[test]
fn front_matter_reads_quotes_blocks_and_lists() {
    let md = "---\nname: pdf-maker\ndescription: \"Makes a PDF: from notes\"\nlicense: MIT\ntags: [docs, pdf]\nrequires:\n  - ffmpeg\n  - node\nmetadata:\n  version: 2\n---\n# Body\n\nHello";
    let (m, body) = front_matter(md);
    assert_eq!(m.name, "pdf-maker");
    assert_eq!(m.description, "Makes a PDF: from notes");
    assert_eq!(m.license, "MIT");
    assert_eq!(m.tags, vec!["docs", "pdf"]);
    assert_eq!(m.requires, vec!["ffmpeg", "node"]);
    assert_eq!(m.extra.get("metadata.version").map(String::as_str), Some("2"));
    assert_eq!(body, "# Body\n\nHello");
}

#[test]
fn front_matter_folded_and_literal_blocks() {
    let md = "\u{feff}---\r\nname: x\r\ndescription: >\r\n  Long text\r\n  over lines.\r\ntest: |\r\n  line one\r\n  line two\r\n---\r\nBody";
    let (m, body) = front_matter(md);
    assert_eq!(m.description, "Long text over lines.");
    assert_eq!(m.test, "line one\nline two");
    assert_eq!(body, "Body");
}

#[test]
fn no_front_matter_keeps_the_whole_text() {
    let (m, body) = front_matter("# Just a body\n");
    assert_eq!(m, Meta::default());
    assert_eq!(body, "# Just a body");
    let (m2, _) = front_matter("---\nname: open\nno end");
    assert!(m2.name.is_empty());
}

#[test]
fn rendered_skills_read_back() {
    let md = render_skill("email-draft", "Drafts an \"email\"\nfast", &["mail".into()], "Do it.\n");
    let (m, body) = front_matter(&md);
    assert_eq!(m.name, "email-draft");
    assert_eq!(m.description, "Drafts an 'email' fast");
    assert_eq!(m.tags, vec!["mail"]);
    assert_eq!(body, "Do it.");
}

#[test]
fn names_and_slugs() {
    assert!(valid_name("daily-standup") && valid_name("a1"));
    for bad in ["", "-x", "Big", "a b", "../x", "a_b", &"x".repeat(65)] {
        assert!(!valid_name(bad), "{bad}");
    }
    assert_eq!(slug(" Daily Standup! v2 "), "daily-standup-v2");
}

#[test]
fn merge_keeps_the_best_source_and_lists_the_others() {
    let f = |n: &str, s: &str| Found { name: n.into(), source: s.into(), dir: format!("/{s}/{n}") };
    let out = merge(vec![f("pdf", "claude"), f("PDF", "omnex"), f("pdf", "codex"), f("notes", "pi"), f("pdf", "claude")]);
    assert_eq!(out.len(), 2);
    let (notes, pdf) = (&out[0], &out[1]);
    assert_eq!(notes.0.source, "pi");
    assert_eq!(pdf.0.source, "omnex");
    assert_eq!(pdf.1, vec!["claude", "codex"]);
    assert!(source_rank("own") < source_rank("omnex") && source_rank("omnex") < source_rank("claude"));
}

#[test]
fn heavy_and_light() {
    let light = weight(1200, 0, 0, 0, 0);
    assert!(!light.heavy && light.reasons.is_empty());
    let scripts = weight(800, 3, 1, 1, 0);
    assert!(scripts.heavy);
    assert!(scripts.reasons.iter().any(|r| r == "3 scripts"));
    let long = weight(20_000, 0, 0, 0, 0);
    assert!(long.heavy, "over 4,000 tokens");
    let brag = weight(9000, 1, 6, 4, 3);
    assert!(brag.heavy && brag.score >= 10);
    assert_eq!(tool_mentions("Use ffmpeg and the browser, then npx."), 3);
}

#[test]
fn model_sizes_from_names() {
    assert_eq!(model_billions("qwen3-8b"), Some(8.0));
    assert_eq!(model_billions("llama-3.1-70b-instruct"), Some(70.0));
    assert_eq!(model_billions("gemma3:4b"), Some(4.0));
    assert_eq!(model_billions("qwen2.5-coder-1.5b-q4"), Some(1.5));
    assert_eq!(model_billions("mixtral-8x7b"), Some(7.0));
    assert_eq!(model_billions("gpt-oss"), None);
    assert_eq!(model_billions("phi-4-mini"), None);
}

#[test]
fn heavy_skills_warn_on_small_or_toolless_models() {
    let heavy = weight(800, 3, 0, 0, 0);
    assert!(fits(&weight(100, 0, 0, 0, 0), Some(false), "tiny-1b").0);
    assert!(!fits(&heavy, Some(true), "qwen3-8b").0);
    assert!(!fits(&heavy, Some(false), "llama-70b").0);
    assert!(fits(&heavy, Some(true), "qwen3-32b").0);
    assert!(fits(&heavy, None, "mystery-model").0, "unknown size and untested: let it try");
    assert!(fits(&heavy, Some(true), "qwen3-8b").1.contains("small model"));
}

#[test]
fn needed_programs() {
    let (m, body) = front_matter("---\nname: brag\nrequires: [FFmpeg]\n---\nRender with npx hyperframes and a headless browser via playwright.");
    assert_eq!(needs(&m, &body, &["scripts/a.py".into(), "x.sh".into()]), vec!["browser", "ffmpeg", "node", "python"]);
    assert!(needs(&Meta::default(), "Write a short summary.", &[]).is_empty());
}

#[test]
fn prompt_list_has_names_and_descriptions_only() {
    let list = vec![("summarize-file".to_string(), "Summarizes a file\nin five bullets.".to_string()), ("make-pdf".to_string(), "x".repeat(500))];
    let p = prompt_list(&list, 4000).unwrap();
    assert!(p.contains("- summarize-file: Summarizes a file in five bullets."));
    assert!(p.contains("USE SKILL: <name>"));
    let line = p.lines().find(|l| l.starts_with("- make-pdf")).unwrap();
    assert!(line.len() < 230, "descriptions are cut to 200 characters");
    assert!(prompt_list(&[], 4000).is_none());
    let tight = prompt_list(&list, 260).unwrap();
    assert!(tight.contains("more skills hidden") && !tight.contains("make-pdf"));
}

#[test]
fn skill_block_carries_the_body_and_file_names() {
    let b = skill_block("pdf", "Do the PDF.", &["reference.md".into()], true);
    assert!(b.starts_with("<skill name=\"pdf\" version=\"short\">"));
    assert!(b.contains("Do the PDF.") && b.contains("reference.md") && b.ends_with("</skill>"));
}

#[test]
fn slash_commands() {
    assert_eq!(slash("/make-pdf my notes please"), Some(("make-pdf".into(), "my notes please".into())));
    assert_eq!(slash("/Email-Draft"), Some(("email-draft".into(), String::new())));
    assert_eq!(slash("no slash"), None);
    assert_eq!(slash("/a_b x"), None);
}

#[test]
fn simplify_takes_lists_under_headings_and_skips_code() {
    let body = "# PDF\n\nIntro text that explains.\n\n## Steps\n\n1. Read the **notes** file.\n2. Write a [title](http://x) page.\n```\n- not a step\n```\n- Save as PDF.\n| a | b |\n";
    let s = simplify("make-pdf", "Makes PDFs", body, 12);
    assert!(s.starts_with("# make-pdf (short version)\nGoal: Makes PDFs\nSteps:\n"));
    let steps = steps_of(&s);
    assert_eq!(steps, vec!["Read the notes file.", "Write a title page.", "Save as PDF.", "Say what you did and where any files are."]);
}

#[test]
fn simplify_without_lists_uses_first_sentences() {
    let s = simplify("t", "", "First do this thing. Then more.\n\nSecond paragraph here! Extra.\n\nok", 12);
    assert_eq!(steps_of(&s), vec!["First do this thing.", "Second paragraph here!", "Say what you did and where any files are."]);
    let many: String = (0..30).map(|i| format!("- step number {i}\n")).collect();
    assert_eq!(steps_of(&simplify("t", "", &many, 5)).len(), 6);
}

#[test]
fn the_starter_pack_is_light_and_testable() {
    assert_eq!(super::STARTER_FILES.len(), 7);
    for (name, md) in super::STARTER_FILES {
        let (m, body) = front_matter(md);
        assert_eq!(&m.name, name);
        assert!(m.description.len() > 20, "{name}");
        assert!(!m.test.is_empty() && !m.test_expect.is_empty(), "{name} has a test task");
        let w = weight(body.chars().count(), 0, 0, tool_mentions(&body), needs(&m, &body, &[]).len());
        assert!(!w.heavy, "{name} is light: {:?}", w.reasons);
        assert!(steps_of(&simplify(&m.name, &m.description, &body, 12)).len() >= 4, "{name}");
    }
}
