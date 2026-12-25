use super::*;

// ----- pure helpers -----

#[test]
fn slug_rules() {
    assert_eq!(slug("Fix the Login bug!"), "fix-the-login-bug");
    assert_eq!(slug("  --  "), "task");
    assert_eq!(slug("日本語"), "task");
    assert_eq!(slug("Café au lait"), "caf-au-lait");
    assert_eq!(slug("con"), "con-task");
    let long = slug("this is a very long task title that keeps going and going");
    assert!(long.len() <= 40, "{long}");
    assert!(!long.ends_with('-'));
    assert_eq!(long, "this-is-a-very-long-task-title-that-keep");
}

#[test]
fn rel_path_rejects_escapes() {
    assert_eq!(rel_path("src/a.rs").unwrap(), "src/a.rs");
    assert_eq!(rel_path("./src//a.rs").unwrap(), "src/a.rs");
    assert!(rel_path("../outside.txt").is_err());
    assert!(rel_path("src/../../x").is_err());
    assert!(rel_path("/etc/passwd").is_err());
    assert!(rel_path("").is_err());
    if cfg!(windows) {
        assert_eq!(rel_path(r"src\a.rs").unwrap(), "src/a.rs");
        assert!(rel_path(r"C:\Windows\x").is_err());
    }
}

#[test]
fn check_arg_blocks_options() {
    assert!(check_arg("abc123", "x").is_ok());
    assert!(check_arg("--upload-pack=evil", "x").is_err());
    assert!(check_arg("a b", "x").is_err());
    assert!(check_arg("", "x").is_err());
}

fn sample_diff() -> String {
    [
        "diff --git a/src/app.ts b/src/app.ts",
        "index 83db48f..bf269f4 100644",
        "--- a/src/app.ts",
        "+++ b/src/app.ts",
        "@@ -1,4 +1,5 @@ function main() {",
        " line1",
        "-line2",
        "+line2 changed",
        "+line2b",
        " line3",
        " line4",
        "@@ -10,3 +11,3 @@",
        " a",
        "--- not a header",
        "+++ not a header either",
        " c",
        "diff --git a/new.txt b/new.txt",
        "new file mode 100644",
        "index 0000000..3b18e51",
        "--- /dev/null",
        "+++ b/new.txt",
        "@@ -0,0 +1,2 @@",
        "+hello",
        "+world",
        "\\ No newline at end of file",
        "diff --git a/old.txt b/old.txt",
        "deleted file mode 100644",
        "index 3b18e51..0000000",
        "--- a/old.txt",
        "+++ /dev/null",
        "@@ -1 +0,0 @@",
        "-bye",
        "diff --git a/from.rs b/to.rs",
        "similarity index 100%",
        "rename from from.rs",
        "rename to to.rs",
        "diff --git a/img.png b/img.png",
        "index 1111111..2222222 100644",
        "Binary files a/img.png and b/img.png differ",
        "diff --git \"a/we\\\"ird name.txt\" \"b/we\\\"ird name.txt\"",
        "index 1111111..2222222 100644",
        "--- \"a/we\\\"ird name.txt\"",
        "+++ \"b/we\\\"ird name.txt\"",
        "@@ -1 +1 @@",
        "-x",
        "+y",
        "diff --git a/my file.txt b/my file.txt",
        "index 1111111..2222222 100644",
        "--- a/my file.txt\t",
        "+++ b/my file.txt\t",
        "@@ -1 +1 @@",
        "-a",
        "+b",
        "diff --git \"a/caf\\303\\251.txt\" \"b/caf\\303\\251.txt\"",
        "new file mode 100644",
        "index 0000000..1111111",
        "--- /dev/null",
        "+++ \"b/caf\\303\\251.txt\"",
        "@@ -0,0 +1 @@",
        "+x",
        "diff --git a/old dir/a b.rs b/new dir/a b.rs",
        "similarity index 90%",
        "rename from old dir/a b.rs",
        "rename to new dir/a b.rs",
        "index 1111111..2222222 100644",
        "--- a/old dir/a b.rs\t",
        "+++ b/new dir/a b.rs\t",
        "@@ -1,2 +1,2 @@",
        " keep",
        "-old",
        "+new",
        "diff --git a/empty.txt b/empty.txt",
        "new file mode 100644",
        "index 0000000..e69de29",
        "",
    ]
    .join("\n")
}

#[test]
fn parses_a_full_git_diff() {
    let files = parse_unified(&sample_diff());
    let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            "src/app.ts",
            "new.txt",
            "old.txt",
            "to.rs",
            "img.png",
            "we\"ird name.txt",
            "my file.txt",
            "café.txt",
            "new dir/a b.rs",
            "empty.txt"
        ]
    );

    let app = &files[0];
    assert_eq!(app.status, "modified");
    assert_eq!((app.adds, app.dels), (3, 2));
    assert_eq!(app.hunks.len(), 2);
    let h = &app.hunks[0];
    assert_eq!(h.header, "@@ -1,4 +1,5 @@ function main() {");
    assert_eq!((h.old_start, h.old_lines, h.new_start, h.new_lines), (1, 4, 1, 5));
    assert_eq!(h.lines[0], DiffLine { t: ' ', old: Some(1), new: Some(1), s: "line1".into() });
    assert_eq!(h.lines[1], DiffLine { t: '-', old: Some(2), new: None, s: "line2".into() });
    assert_eq!(h.lines[2], DiffLine { t: '+', old: None, new: Some(2), s: "line2 changed".into() });
    assert_eq!(h.lines[3].new, Some(3));
    assert_eq!(h.lines[4], DiffLine { t: ' ', old: Some(3), new: Some(4), s: "line3".into() });
    // Lines that look like headers inside a hunk are content.
    let h2 = &app.hunks[1];
    assert_eq!(h2.lines.len(), 4);
    assert_eq!(h2.lines[1], DiffLine { t: '-', old: Some(11), new: None, s: "-- not a header".into() });
    assert_eq!(h2.lines[2], DiffLine { t: '+', old: None, new: Some(12), s: "++ not a header either".into() });

    let new = &files[1];
    assert_eq!(new.status, "added");
    assert_eq!(new.adds, 2);
    assert_eq!(new.hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));
    assert!(hunk_is_whole(&new.hunks[0]));

    assert_eq!(files[2].status, "deleted");
    assert_eq!(files[2].dels, 1);
    assert_eq!(files[2].hunks[0].old_lines, 1);

    assert_eq!(files[3].status, "renamed");
    assert_eq!(files[3].old_path.as_deref(), Some("from.rs"));
    assert!(files[3].hunks.is_empty());

    assert!(files[4].binary);
    assert_eq!(files[4].status, "modified");

    assert_eq!(files[5].hunks[0].lines.len(), 2);
    assert_eq!(files[6].status, "modified");
    assert_eq!(files[6].adds, 1);
    assert_eq!(files[7].status, "added");

    assert_eq!(files[8].status, "renamed");
    assert_eq!(files[8].old_path.as_deref(), Some("old dir/a b.rs"));
    assert_eq!((files[8].adds, files[8].dels), (1, 1));

    assert_eq!(files[9].status, "added");
    assert!(files[9].hunks.is_empty());
}

#[test]
fn parse_keeps_crlf_and_survives_garbage() {
    let crlf = "diff --git a/w.txt b/w.txt\r\n--- a/w.txt\r\n+++ b/w.txt\r\n@@ -1,2 +1,2 @@\r\n one\r\n-two\r\n+TWO\r\n";
    let files = parse_unified(crlf);
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].path, "w.txt");
    assert_eq!(files[0].hunks[0].lines[1].s, "two\r");

    assert!(parse_unified("").is_empty());
    for junk in ["@@ -1 +1 @@\n+x\n", "diff --git \n", "diff --git \"unterminated\n+++ \n", "\\\n-\n+\n", "@@ -99999999999 +1 @@"] {
        let _ = parse_unified(junk);
    }
    // Plain unified diff without a git header.
    let plain = parse_unified("--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-a\n+b\n--- a/y.txt\n+++ b/y.txt\n@@ -1 +1 @@\n-c\n+d\n");
    assert_eq!(plain.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["x.txt", "y.txt"]);
}

#[test]
fn header_paths() {
    assert_eq!(git_header_paths("a/x y b/x y"), (Some("x y".into()), Some("x y".into())));
    assert_eq!(git_header_paths("a/one b/two"), (Some("one".into()), Some("two".into())));
    assert_eq!(git_header_paths("a/x \"b/y\\tz\""), (Some("x".into()), Some("y\tz".into())));
    assert_eq!(git_header_paths("nonsense"), (None, None));
}

#[test]
fn cuts_long_files() {
    let mut f = added_file("big.txt".into(), Content::Text("x\n".repeat(5000)));
    assert_eq!(f.adds, 5000);
    cut_lines(&mut f, MAX_FILE_LINES);
    let lines = &f.hunks[0].lines;
    assert_eq!(lines.len(), MAX_FILE_LINES + 1);
    assert!(is_cut_marker(&lines[MAX_FILE_LINES]));

    // The first hunk has 6 lines and the second 4.
    let mut two = parse_unified(&sample_diff()).remove(0);
    cut_lines(&mut two, 8);
    assert_eq!(two.hunks.len(), 2);
    assert_eq!(two.hunks[1].lines.len(), 3);
    assert!(is_cut_marker(&two.hunks[1].lines[2]));
    assert_eq!((two.adds, two.dels), (3, 2), "stats keep the full counts");

    let mut edge = parse_unified(&sample_diff()).remove(0);
    cut_lines(&mut edge, 6);
    assert_eq!(edge.hunks[1].lines.len(), 1);
    assert!(is_cut_marker(&edge.hunks[1].lines[0]));

    let mut short = parse_unified(&sample_diff()).remove(0);
    cut_lines(&mut short, 100);
    assert!(!short.hunks.iter().flat_map(|h| &h.lines).any(is_cut_marker));
}

#[test]
fn diff_line_serializes_t_as_string() {
    let v = serde_json::to_value(DiffLine { t: '+', old: None, new: Some(3), s: "x".into() }).unwrap();
    assert_eq!(v, serde_json::json!({"t": "+", "old": null, "new": 3, "s": "x"}));
    let f = parse_unified(&sample_diff()).remove(1);
    let back: FileDiff = serde_json::from_str(&serde_json::to_string(&f).unwrap()).unwrap();
    assert_eq!(back, f);
    assert!(serde_json::to_string(&f).unwrap().contains("\"oldPath\""));
}

#[test]
fn builds_hunk_patches() {
    let files = parse_unified(&sample_diff());
    let p = hunk_patch("my file.txt", "modified", "100644", &files[6].hunks[0]);
    assert_eq!(p, "diff --git a/my file.txt b/my file.txt\n--- a/my file.txt\t\n+++ b/my file.txt\t\n@@ -1,1 +1,1 @@\n-a\n+b\n");
    let p = hunk_patch("new.txt", "added", "100644", &files[1].hunks[0]);
    assert!(p.contains("new file mode 100644\n--- /dev/null\n+++ b/new.txt\n"));
    assert!(p.ends_with("+world\n\\ No newline at end of file\n"));
    assert_eq!(patch_name("a/", "we\"ird"), "\"a/we\\\"ird\"");
}

#[test]
fn commit_messages() {
    let file = |path: &str, status: &str, adds: u32| FileDiff {
        path: path.into(),
        old_path: None,
        status: status.into(),
        binary: false,
        adds,
        dels: 0,
        hunks: vec![],
    };
    assert_eq!(default_commit_message(&[]), "Update files");
    assert_eq!(default_commit_message(&[file("src/code/worktree.rs", "added", 4)]), "Add worktree.rs");
    assert_eq!(
        default_commit_message(&[
            file("a.ts", "modified", 1),
            file("src/pages/ChatPage.tsx", "modified", 30),
            file("b.ts", "added", 2)
        ]),
        "Update ChatPage.tsx and 2 other files"
    );
    assert_eq!(default_commit_message(&[file("x", "deleted", 0), file("y", "deleted", 0)]), "Remove x and 1 other file");
    let mut renamed = file("new.rs", "renamed", 0);
    renamed.old_path = Some("src/old.rs".into());
    assert_eq!(default_commit_message(&[renamed]), "Rename old.rs to new.rs");
}

#[test]
fn maps_checks_and_pr_json() {
    let rollup = serde_json::json!([
        {"__typename": "CheckRun", "name": "build", "status": "COMPLETED", "conclusion": "SUCCESS",
         "detailsUrl": "https://github.com/o/r/actions/runs/123456/job/789"},
        {"__typename": "CheckRun", "name": "test", "status": "COMPLETED", "conclusion": "FAILURE",
         "detailsUrl": "https://github.com/o/r/actions/runs/42/job/1"},
        {"__typename": "CheckRun", "name": "lint", "status": "IN_PROGRESS", "conclusion": "", "detailsUrl": ""},
        {"__typename": "CheckRun", "name": "docs", "status": "COMPLETED", "conclusion": "SKIPPED"},
        {"__typename": "StatusContext", "context": "ci/circleci", "state": "PENDING", "targetUrl": "https://circleci.com/x"},
        {"context": "vercel", "state": "ERROR"},
        "not an object"
    ]);
    let checks = parse_checks(&rollup);
    let summary: Vec<(&str, &str, Option<u64>)> =
        checks.iter().map(|c| (c.name.as_str(), c.status.as_str(), c.run_id)).collect();
    assert_eq!(
        summary,
        [
            ("build", "pass", Some(123456)),
            ("test", "fail", Some(42)),
            ("lint", "pending", None),
            ("docs", "skipped", None),
            ("ci/circleci", "pending", None),
            ("vercel", "fail", None)
        ]
    );
    assert_eq!(checks[2].url, None);
    assert_eq!(checks[4].url.as_deref(), Some("https://circleci.com/x"));
    assert!(parse_checks(&Value::Null).is_empty());

    let pr = pr_info(&serde_json::json!({
        "number": 7, "url": "https://github.com/o/r/pull/7", "state": "OPEN", "isDraft": true,
        "mergeable": "MERGEABLE", "statusCheckRollup": rollup, "reviewDecision": "",
        "comments": [{"body": "a"}, {"body": "b"}]
    }));
    assert_eq!(pr.number, 7);
    assert!(pr.is_draft);
    assert_eq!(pr.mergeable.as_deref(), Some("MERGEABLE"));
    assert_eq!(pr.review_comments, 2);
    assert_eq!(pr.checks.len(), 6);
    let empty = pr_info(&serde_json::json!({}));
    assert_eq!((empty.number, empty.checks.len(), empty.mergeable), (0, 0, None));

    let comments = review_comments(&serde_json::json!([
        {"id": 9, "user": {"login": "octo"}, "body": "Nit", "path": "src/a.rs", "line": null, "original_line": 12,
         "html_url": "https://github.com/o/r/pull/7#discussion_r9"}
    ]));
    assert_eq!(comments[0].author, "octo");
    assert_eq!(comments[0].line, Some(12));
    assert_eq!(pr_number("#12"), Some(12));
    assert_eq!(pr_number("https://github.com/o/r/pull/34/files"), Some(34));
    assert_eq!(pr_number("abc"), None);
}

// ----- integration with the real git CLI -----

/// Clears read-only flags (git objects) and deletes a test folder.
fn wipe(dir: &Path) {
    fn writable(p: &Path) {
        if let Ok(entries) = fs::read_dir(p) {
            for e in entries.flatten() {
                let path = e.path();
                if path.is_dir() {
                    writable(&path);
                } else if let Ok(meta) = fs::metadata(&path) {
                    let mut perm = meta.permissions();
                    #[allow(clippy::permissions_set_readonly_false)]
                    perm.set_readonly(false);
                    let _ = fs::set_permissions(&path, perm);
                }
            }
        }
    }
    writable(dir);
    let _ = fs::remove_dir_all(dir);
}

/// A fresh repository with one commit, or `None` when git is unavailable.
fn test_repo(name: &str, files: &[(&str, &str)]) -> Option<PathBuf> {
    if !git_ok(Path::new("."), &["--version"]) {
        eprintln!("git is not installed; skipping {name}");
        return None;
    }
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("omnex-git-tests")
        .join(format!("{name}-{}", std::process::id()));
    wipe(&dir);
    fs::create_dir_all(&dir).ok()?;
    git(&dir, &["init", "-q", "-b", "main"]).ok()?;
    // Never let a test touch an outer repository.
    let root = repo_root(&dir)?;
    if fs::canonicalize(&root).ok()? != fs::canonicalize(&dir).ok()? {
        eprintln!("test repo is not its own root; skipping {name}");
        return None;
    }
    for (k, v) in [
        ("user.name", "Omnex Test"),
        ("user.email", "test@example.com"),
        ("commit.gpgsign", "false"),
        ("core.autocrlf", "false"),
        ("core.hooksPath", ".no-hooks"),
    ] {
        git(&dir, &["config", k, v]).ok()?;
    }
    for (path, text) in files {
        write(&dir, path, text);
    }
    git(&dir, &["add", "-A"]).ok()?;
    git(&dir, &["commit", "-q", "-m", "init"]).ok()?;
    Some(dir)
}

fn write(root: &Path, rel: &str, text: &str) {
    let path = on_disk(root, rel);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, text).unwrap();
}

fn read(root: &Path, rel: &str) -> String {
    fs::read_to_string(on_disk(root, rel)).unwrap()
}

#[test]
fn worktree_diff_revert_commit_merge_flow() {
    let Some(repo) = test_repo(
        "flow",
        &[("a.txt", "one\ntwo\nthree\n"), ("b.txt", "bee\n"), ("[id].tsx", "page\n"), ("i.tsx", "eye\n")],
    ) else {
        return;
    };
    let wt = worktree_add(&repo, "Fix the Login bug!").unwrap();
    assert_eq!(wt.branch, "omnex/fix-the-login-bug");
    assert_eq!(wt.base_branch.as_deref(), Some("main"));
    assert_eq!(wt.base, head(&repo).unwrap());
    assert!(Path::new(&wt.path).is_dir());
    assert!(Path::new(&wt.path).ends_with(Path::new(".omnex").join("worktrees").join("fix-the-login-bug")));
    let exclude = read(&repo, ".git/info/exclude");
    assert_eq!(exclude.matches(".omnex/").count(), 1);
    let wt2 = worktree_add(&repo, "fix the login bug").unwrap();
    assert_eq!(wt2.branch, "omnex/fix-the-login-bug-2");
    assert_eq!(read(&repo, ".git/info/exclude").matches(".omnex/").count(), 1);
    assert_eq!(git(&repo, &["status", "--porcelain"]).unwrap(), "", "worktrees must not show in the main folder");

    let w = PathBuf::from(&wt.path);
    write(&w, "a.txt", "one\nTWO\nthree\nfour\n");
    fs::remove_file(on_disk(&w, "b.txt")).unwrap();
    write(&w, "new dir/c d.txt", "hello\nworld");
    write(&w, "[id].tsx", "PAGE\n");
    write(&w, "i.tsx", "EYE\n");
    write(&w, "logo.bin", "a\0b");

    let files = diff(&w, &wt.base).unwrap();
    let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["[id].tsx", "a.txt", "b.txt", "i.tsx", "logo.bin", "new dir/c d.txt"]);
    let a = &files[1];
    assert_eq!((a.status.as_str(), a.adds, a.dels, a.hunks.len()), ("modified", 2, 1, 1));
    assert_eq!(files[2].status, "deleted");
    assert!(files[4].binary && files[4].hunks.is_empty());
    let c = &files[5];
    assert_eq!((c.status.as_str(), c.adds), ("added", 2));
    assert_eq!(c.hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));
    assert_eq!(diff_stat(&w, &wt.base).unwrap(), (6, 2 + 1 + 1 + 2, 1 + 1 + 1 + 1));

    revert_hunk(&w, a, 0).unwrap();
    assert_eq!(read(&w, "a.txt"), "one\ntwo\nthree\n");
    revert_file(&w, &wt.base, "b.txt").unwrap();
    assert_eq!(read(&w, "b.txt"), "bee\n");
    // A literal file name, not a glob: i.tsx must stay changed.
    revert_file(&w, &wt.base, "[id].tsx").unwrap();
    assert_eq!(read(&w, "[id].tsx"), "page\n");
    assert_eq!(read(&w, "i.tsx"), "EYE\n");
    revert_file(&w, &wt.base, "logo.bin").unwrap();
    assert!(!on_disk(&w, "logo.bin").exists());
    assert!(revert_file(&w, &wt.base, "../escape.txt").is_err());

    let left: Vec<String> = diff(&w, &wt.base).unwrap().into_iter().map(|f| f.path).collect();
    assert_eq!(left, ["i.tsx", "new dir/c d.txt"]);

    let sha = commit_all(&w, "Add c d").unwrap();
    assert!(sha.is_some());
    assert_eq!(commit_all(&w, "again").unwrap(), None);
    // Committed changes still show relative to the base.
    let after = diff(&w, &wt.base).unwrap();
    assert_eq!(after.len(), 2);
    assert_eq!(after[1].status, "added");
    assert_eq!(after[1].hunks[0].lines.last().map(|l| l.t), Some(NO_EOL));

    // Push to a local bare remote.
    let remote = repo.with_file_name(format!("{}-remote.git", repo.file_name().unwrap().to_string_lossy()));
    wipe(&remote);
    git(&repo, &["init", "-q", "--bare", &remote.to_string_lossy()]).unwrap();
    assert!(push(&w, &wt.branch).is_err(), "no origin yet");
    git(&repo, &["remote", "add", "origin", &remote.to_string_lossy()]).unwrap();
    push(&w, &wt.branch).unwrap();
    assert!(git_ok(&remote, &["show-ref", "--verify", "--quiet", "refs/heads/omnex/fix-the-login-bug"]));

    let summary = merge_into(&repo, &wt.branch, None).unwrap();
    assert!(summary.starts_with("Merged omnex/fix-the-login-bug into main"), "{summary}");
    assert_eq!(read(&repo, "new dir/c d.txt"), "hello\nworld");
    assert!(merge_into(&repo, &wt.branch, None).unwrap().contains("already has"));

    worktree_remove(&repo, &w, Some(&wt.branch), false).unwrap();
    assert!(!w.exists());
    assert!(!git_ok(&repo, &["show-ref", "--verify", "--quiet", "refs/heads/omnex/fix-the-login-bug"]));

    let w2 = PathBuf::from(&wt2.path);
    write(&w2, "scratch.txt", "x\n");
    assert!(worktree_remove(&repo, &w2, Some(&wt2.branch), false).is_err(), "dirty worktree needs force");
    worktree_remove(&repo, &w2, Some(&wt2.branch), true).unwrap();
    assert!(!w2.exists());
    // Removing twice is harmless.
    worktree_remove(&repo, &w2, Some(&wt2.branch), true).unwrap();

    wipe(&remote);
    wipe(&repo);
}

#[test]
fn hunks_renames_crlf_and_no_newline() {
    let long: String = (1..=20).map(|i| format!("line {i}\n")).collect();
    let Some(repo) = test_repo(
        "hunks",
        &[
            ("src/long.txt", long.as_str()),
            ("old name.txt", "same content\nfor rename\ndetection\n"),
            ("crlf.txt", "one\r\ntwo\r\nthree\r\n"),
            ("noeol.txt", "a\nb"),
        ],
    ) else {
        return;
    };
    let wt = worktree_add(&repo, "hunks").unwrap();
    let w = PathBuf::from(&wt.path);
    write(&w, "src/long.txt", &long.replace("line 2\n", "line two\n").replace("line 18\n", "line eighteen\n"));
    git(&w, &["mv", "old name.txt", "new name.txt"]).unwrap();
    write(&w, "crlf.txt", "one\r\nTWO\r\nthree\r\n");
    write(&w, "noeol.txt", "a\nc");
    write(&w, "tmp/deep/x.txt", "x\n");

    let files = diff(&w, &wt.base).unwrap();
    let find = |p: &str| files.iter().find(|f| f.path == p).unwrap_or_else(|| panic!("missing {p}"));
    let long_diff = find("src/long.txt");
    assert_eq!(long_diff.hunks.len(), 2);
    let renamed = find("new name.txt");
    assert_eq!(renamed.status, "renamed");
    assert_eq!(renamed.old_path.as_deref(), Some("old name.txt"));
    assert!(find("crlf.txt").hunks[0].lines.iter().any(|l| l.s == "TWO\r"));

    revert_hunk(&w, long_diff, 1).unwrap();
    let now = read(&w, "src/long.txt");
    assert!(now.contains("line two\n") && now.contains("line 18\n"));
    revert_hunk(&w, find("crlf.txt"), 0).unwrap();
    assert_eq!(read(&w, "crlf.txt"), "one\r\ntwo\r\nthree\r\n");
    revert_hunk(&w, find("noeol.txt"), 0).unwrap();
    assert_eq!(read(&w, "noeol.txt"), "a\nb");
    // A stale hunk is refused instead of corrupting the file.
    assert!(revert_hunk(&w, long_diff, 1).is_err());

    revert_file(&w, &wt.base, "new name.txt").unwrap();
    assert!(on_disk(&w, "old name.txt").exists());
    assert!(!on_disk(&w, "new name.txt").exists());

    revert_hunk(&w, find("tmp/deep/x.txt"), 0).unwrap();
    assert!(!on_disk(&w, "tmp").exists(), "empty folders are tidied");

    let left: Vec<String> = diff(&w, &wt.base).unwrap().into_iter().map(|f| f.path).collect();
    assert_eq!(left, ["src/long.txt"]);

    // A deleted file comes back with the reverse patch.
    fs::remove_file(on_disk(&w, "crlf.txt")).unwrap();
    let deleted = diff(&w, &wt.base).unwrap().into_iter().find(|f| f.path == "crlf.txt").unwrap();
    assert_eq!(deleted.status, "deleted");
    revert_hunk(&w, &deleted, 0).unwrap();
    assert_eq!(read(&w, "crlf.txt"), "one\r\ntwo\r\nthree\r\n");
    assert_eq!(diff(&w, &wt.base).unwrap().len(), 1);

    worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
    wipe(&repo);
}

#[test]
fn merge_conflicts_are_aborted() {
    let Some(repo) = test_repo("conflict", &[("a.txt", "base\n")]) else { return };
    let wt = worktree_add(&repo, "conflict").unwrap();
    let w = PathBuf::from(&wt.path);
    write(&w, "a.txt", "theirs\n");
    commit_all(&w, "theirs").unwrap();
    write(&repo, "a.txt", "ours\n");
    git(&repo, &["commit", "-q", "-am", "ours"]).unwrap();

    let err = merge_into(&repo, &wt.branch, None).unwrap_err().to_string();
    assert!(err.contains("a.txt") && err.contains("conflict"), "{err}");
    assert_eq!(git(&repo, &["status", "--porcelain"]).unwrap(), "");
    assert!(!git_ok(&repo, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]));

    write(&repo, "a.txt", "dirty\n");
    let err = merge_into(&repo, &wt.branch, None).unwrap_err().to_string();
    assert!(err.contains("uncommitted"), "{err}");
    assert!(merge_into(&repo, "omnex/missing", None).is_err());

    worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
    wipe(&repo);
}

#[test]
fn merge_refuses_when_the_main_folder_switched_branch() {
    let Some(repo) = test_repo("target", &[("a.txt", "base\n")]) else { return };
    let wt = worktree_add(&repo, "target").unwrap();
    let w = PathBuf::from(&wt.path);
    write(&w, "b.txt", "new\n");
    commit_all(&w, "add b").unwrap();
    git(&repo, &["checkout", "-q", "-b", "release"]).unwrap();
    let before = head(&repo).unwrap();
    let err = merge_into(&repo, &wt.branch, Some("main")).unwrap_err().to_string();
    assert!(err.contains("release") && err.contains("main"), "{err}");
    assert_eq!(head(&repo).unwrap(), before, "nothing lands on the other branch");
    assert!(!on_disk(&repo, "b.txt").exists());
    git(&repo, &["checkout", "-q", "main"]).unwrap();
    assert!(merge_into(&repo, &wt.branch, Some("main")).unwrap().starts_with("Merged"));
    assert!(on_disk(&repo, "b.txt").exists());
    worktree_remove(&repo, &w, Some(&wt.branch), true).unwrap();
    wipe(&repo);
}

#[test]
fn friendly_errors_outside_a_repo() {
    if !git_ok(Path::new("."), &["--version"]) {
        return;
    }
    let dir = std::env::temp_dir();
    // The system temp folder is not a repository on a normal machine.
    if repo_root(&dir).is_none() {
        assert_eq!(head(&dir).unwrap_err().to_string(), NOT_A_REPO);
        assert_eq!(worktree_add(&dir, "x").unwrap_err().to_string(), NOT_A_REPO);
    }
}
