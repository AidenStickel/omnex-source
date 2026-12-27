//! Argus Hands: the owner's game libraries (spec docs/superpowers/specs/2026-12-27-argus-jarvis.md, answer 12).
//! Reads what each store already wrote on disk, no store accounts and no network: Steam (libraryfolders.vdf and
//! appmanifest_*.acf), Epic (the launcher's .item manifests in ProgramData), Riot Client (RiotClientInstalls.json
//! and its Metadata folder), EA app (the Windows uninstall list, publisher Electronic Arts) and GOG Galaxy (its
//! registry key). The parsers are plain functions with tests; the scan only reads files and `reg query` output.
//! Launch targets stay in Rust: the window only ever passes a game id from this list.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// One game the owner has installed.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    /// "steam:730", "epic:Fortnite", "riot:valorant", "ea:<name>", "gog:<id>".
    pub id: String,
    pub name: String,
    /// "steam" | "epic" | "riot" | "ea" | "gog".
    pub store: String,
    /// Unix seconds, when the store records it (Steam).
    pub last_played: Option<i64>,
    /// The install folder (for "is a game in front?"), when known.
    pub dir: Option<String>,
    #[serde(skip)]
    pub launch: Launch,
}

/// How to start a game. Never built from speech: only from the files read here.
#[derive(Clone, Debug, PartialEq, Default)]
pub enum Launch {
    /// A store link: steam://, com.epicgames.launcher://.
    Url(String),
    /// A program with fixed arguments, started in `cwd`.
    Exe { path: String, args: Vec<String>, cwd: Option<String> },
    #[default]
    None,
}

// ---------- Valve's KeyValues (VDF / ACF) ----------

/// A VDF value: a string or a nested block (keys keep their order).
#[derive(Clone, Debug, PartialEq)]
pub enum Vdf {
    Str(String),
    Obj(Vec<(String, Vdf)>),
}

impl Vdf {
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Vdf::Obj(kv) => kv.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            Vdf::Str(_) => None,
        }
    }
    pub fn str(&self, key: &str) -> Option<&str> {
        match self.get(key)? {
            Vdf::Str(s) => Some(s.as_str()),
            Vdf::Obj(_) => None,
        }
    }
    pub fn entries(&self) -> &[(String, Vdf)] {
        match self {
            Vdf::Obj(kv) => kv,
            Vdf::Str(_) => &[],
        }
    }
}

fn vdf_tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' => {
                let mut s = String::new();
                while let Some(c) = it.next() {
                    match c {
                        '\\' => match it.next() {
                            Some('n') => s.push('\n'),
                            Some('t') => s.push('\t'),
                            Some(o) => s.push(o),
                            None => break,
                        },
                        '"' => break,
                        o => s.push(o),
                    }
                }
                out.push(format!("\"{s}"));
            }
            '{' | '}' => out.push(c.to_string()),
            '/' if it.peek() == Some(&'/') => {
                for c in it.by_ref() {
                    if c == '\n' {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// Parses a VDF/ACF file into one block (top-level keys in order). Broken input gives what could be read.
pub fn parse_vdf(text: &str) -> Vdf {
    fn block(toks: &[String], i: &mut usize) -> Vec<(String, Vdf)> {
        let mut kv = Vec::new();
        while *i < toks.len() {
            let t = &toks[*i];
            if t == "}" {
                *i += 1;
                break;
            }
            let Some(key) = t.strip_prefix('"') else {
                *i += 1;
                continue;
            };
            *i += 1;
            match toks.get(*i).map(String::as_str) {
                Some("{") => {
                    *i += 1;
                    kv.push((key.to_string(), Vdf::Obj(block(toks, i))));
                }
                Some(v) if v.starts_with('"') => {
                    kv.push((key.to_string(), Vdf::Str(v[1..].to_string())));
                    *i += 1;
                }
                _ => {}
            }
        }
        kv
    }
    let toks = vdf_tokens(text);
    let mut i = 0;
    Vdf::Obj(block(&toks, &mut i))
}

/// Steam library folders from libraryfolders.vdf (new and old layouts).
pub fn steam_libraries(vdf: &Vdf) -> Vec<String> {
    let root = vdf.get("libraryfolders").or_else(|| vdf.get("LibraryFolders")).unwrap_or(vdf);
    let mut out = Vec::new();
    for (k, v) in root.entries() {
        if !k.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let p = match v {
            Vdf::Str(s) => Some(s.clone()),
            Vdf::Obj(_) => v.str("path").map(str::to_string),
        };
        if let Some(p) = p.filter(|p| !p.trim().is_empty()) {
            out.push(p);
        }
    }
    out
}

/// Not games: Steam's runtimes, redistributables, tools and soundtracks.
pub fn steam_skip(appid: &str, name: &str) -> bool {
    let n = name.to_lowercase();
    matches!(appid, "228980" | "1070560" | "1391110" | "1628350" | "1493710" | "250820")
        || ["redistributable", "steamworks", "proton", "steam linux runtime", "soundtrack", "dedicated server", "sdk", "steamvr"].iter().any(|w| n.contains(w))
}

/// One appmanifest_*.acf → a game (only fully installed ones, StateFlags with bit 4).
pub fn steam_game(acf: &str, library: &str) -> Option<Game> {
    let v = parse_vdf(acf);
    let app = v.get("AppState")?;
    let appid = app.str("appid")?.trim().to_string();
    let name = app.str("name")?.trim().to_string();
    if appid.is_empty() || name.is_empty() || steam_skip(&appid, &name) {
        return None;
    }
    let flags: u32 = app.str("StateFlags").and_then(|s| s.trim().parse().ok()).unwrap_or(4);
    if flags & 4 == 0 {
        return None;
    }
    let dir = app.str("installdir").map(|d| Path::new(library).join("steamapps").join("common").join(d).to_string_lossy().into_owned());
    let last = app.str("LastPlayed").and_then(|s| s.trim().parse::<i64>().ok()).filter(|n| *n > 0);
    Some(Game { id: format!("steam:{appid}"), name, store: "steam".into(), last_played: last, dir, launch: Launch::Url(format!("steam://rungameid/{appid}")) })
}

// ---------- Epic ----------

fn url_part(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// One Epic launcher manifest (.item JSON) → a game. Add-ons and half-installed games are skipped.
pub fn epic_game(json: &str) -> Option<Game> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
    let (name, app) = (s("DisplayName"), s("AppName"));
    if name.is_empty() || app.is_empty() || v.get("bIsIncompleteInstall").and_then(|b| b.as_bool()) == Some(true) {
        return None;
    }
    let cats: Vec<String> = v.get("AppCategories").and_then(|c| c.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_lowercase)).collect()).unwrap_or_default();
    if !cats.is_empty() && !cats.iter().any(|c| c == "games") {
        return None;
    }
    let (ns, item) = (s("CatalogNamespace"), s("CatalogItemId"));
    let target = if ns.is_empty() || item.is_empty() { url_part(&app) } else { format!("{}%3A{}%3A{}", url_part(&ns), url_part(&item), url_part(&app)) };
    let dir = Some(s("InstallLocation")).filter(|d| !d.is_empty());
    Some(Game { id: format!("epic:{app}"), name, store: "epic".into(), last_played: None, dir, launch: Launch::Url(format!("com.epicgames.launcher://apps/{target}?action=launch&silent=true")) })
}

// ---------- Riot ----------

/// Riot's product ids → names people say.
pub fn riot_name(product: &str) -> Option<&'static str> {
    Some(match product {
        "valorant" => "VALORANT",
        "league_of_legends" => "League of Legends",
        "bacon" => "Legends of Runeterra",
        "lion" => "2XKO",
        _ => return None,
    })
}

/// The Riot Client program from RiotClientInstalls.json.
pub fn riot_client(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    ["rc_default", "rc_live", "rc_beta"].iter().find_map(|k| v.get(*k).and_then(|x| x.as_str()).filter(|s| !s.trim().is_empty()).map(str::to_string))
}

/// "valorant.live" (a Metadata folder) → ("valorant", "live").
pub fn riot_product(folder: &str) -> Option<(String, String)> {
    let (p, line) = folder.split_once('.')?;
    (!p.is_empty() && !line.is_empty() && !line.contains('.')).then(|| (p.to_string(), line.to_string()))
}

/// The install folder in a product_settings.yaml ("product_install_full_path: ...").
pub fn riot_install_dir(yaml: &str) -> Option<String> {
    yaml.lines().find_map(|l| l.trim().strip_prefix("product_install_full_path:")).map(|v| v.trim().trim_matches('"').to_string()).filter(|v| !v.is_empty())
}

pub fn riot_game(client: &str, product: &str, patchline: &str, dir: Option<String>) -> Option<Game> {
    let name = riot_name(product)?;
    Some(Game {
        id: format!("riot:{product}"),
        name: name.into(),
        store: "riot".into(),
        last_played: None,
        dir,
        launch: Launch::Exe { path: client.into(), args: vec![format!("--launch-product={product}"), format!("--launch-patchline={patchline}")], cwd: None },
    })
}

// ---------- the registry (EA app, GOG Galaxy) ----------

/// `reg query <key> /s` output → key path → (value name → data). Only REG_SZ / REG_EXPAND_SZ / REG_DWORD values.
pub fn parse_reg(out: &str) -> BTreeMap<String, BTreeMap<String, String>> {
    let mut map: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    let mut key: Option<String> = None;
    for line in out.lines() {
        if line.starts_with("HKEY_") {
            key = Some(line.trim().to_string());
            map.entry(line.trim().to_string()).or_default();
            continue;
        }
        let Some(k) = &key else { continue };
        let t = line.trim_start();
        if t.is_empty() || !line.starts_with("    ") {
            continue;
        }
        let Some((name, rest)) = t.split_once("    ") else { continue };
        let rest = rest.trim_start();
        let Some((ty, data)) = rest.split_once("    ").or_else(|| rest.starts_with("REG_").then_some((rest, ""))) else { continue };
        if !matches!(ty.trim(), "REG_SZ" | "REG_EXPAND_SZ" | "REG_DWORD") {
            continue;
        }
        map.entry(k.clone()).or_default().insert(name.trim().to_string(), data.trim().to_string());
    }
    map
}

/// A program path from DisplayIcon ("C:\\Games\\X\\x.exe,0", quoted or not), skipping uninstallers.
pub fn icon_exe(icon: &str) -> Option<String> {
    let p = icon.trim().trim_matches('"');
    let p = match p.rfind(',') {
        Some(i) if p[i + 1..].trim().parse::<i32>().is_ok() => &p[..i],
        _ => p,
    };
    let p = p.trim().trim_matches('"');
    let low = p.to_lowercase();
    (low.ends_with(".exe") && !["unins", "uninstall", "cleanup", "touchup", "installer", "eadesktop", "eabackgroundservice"].iter().any(|w| low.contains(w))).then(|| p.to_string())
}

/// EA games from the Windows uninstall list (publisher Electronic Arts; the EA app itself is skipped).
pub fn ea_games(reg: &BTreeMap<String, BTreeMap<String, String>>) -> Vec<Game> {
    let mut out = Vec::new();
    for vals in reg.values() {
        let publisher = vals.get("Publisher").map(|s| s.to_lowercase()).unwrap_or_default();
        let name = vals.get("DisplayName").cloned().unwrap_or_default();
        let low = name.to_lowercase();
        if !publisher.contains("electronic arts") || name.is_empty() || ["ea app", "origin", "ea desktop", "ea background"].iter().any(|w| low == *w || low.starts_with(&format!("{w} "))) {
            continue;
        }
        let dir = vals.get("InstallLocation").filter(|d| !d.is_empty()).cloned();
        let launch = vals.get("DisplayIcon").and_then(|i| icon_exe(i)).map(|path| Launch::Exe { path, args: vec![], cwd: dir.clone() }).unwrap_or_default();
        out.push(Game { id: format!("ea:{}", slug(&name)), name, store: "ea".into(), last_played: None, dir, launch });
    }
    out
}

/// GOG Galaxy games from HKLM\SOFTWARE\WOW6432Node\GOG.com\Games.
pub fn gog_games(reg: &BTreeMap<String, BTreeMap<String, String>>) -> Vec<Game> {
    let mut out = Vec::new();
    for vals in reg.values() {
        let (Some(name), Some(exe)) = (vals.get("gameName").or_else(|| vals.get("GAMENAME")), vals.get("exe").or_else(|| vals.get("EXE"))) else { continue };
        if name.is_empty() || exe.is_empty() {
            continue;
        }
        let id = vals.get("gameID").cloned().unwrap_or_else(|| slug(name));
        let dir = vals.get("path").filter(|d| !d.is_empty()).cloned();
        let cwd = vals.get("workingDir").filter(|d| !d.is_empty()).cloned().or_else(|| dir.clone());
        out.push(Game { id: format!("gog:{id}"), name: name.clone(), store: "gog".into(), last_played: None, dir, launch: Launch::Exe { path: exe.clone(), args: vec![], cwd } });
    }
    out
}

pub fn slug(s: &str) -> String {
    s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect::<String>().split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-")
}

/// One list: no repeats (same id), sorted by name.
pub fn merge(mut all: Vec<Game>) -> Vec<Game> {
    all.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.id.cmp(&b.id)));
    all.dedup_by(|a, b| a.id == b.id);
    all
}

// ---------- the scan (files only) ----------

fn read(p: &Path) -> Option<String> {
    std::fs::read_to_string(p).ok()
}

/// Steam: every library in libraryfolders.vdf, then each appmanifest in it.
pub fn scan_steam(steam_root: &Path) -> Vec<Game> {
    let mut libs = read(&steam_root.join("steamapps").join("libraryfolders.vdf")).map(|t| steam_libraries(&parse_vdf(&t))).unwrap_or_default();
    let root = steam_root.to_string_lossy().into_owned();
    if !libs.iter().any(|l| Path::new(l) == steam_root) {
        libs.insert(0, root);
    }
    let mut out = Vec::new();
    for lib in libs {
        let Ok(rd) = std::fs::read_dir(Path::new(&lib).join("steamapps")) else { continue };
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if n.starts_with("appmanifest_") && n.ends_with(".acf")
                && let Some(g) = read(&e.path()).and_then(|t| steam_game(&t, &lib))
            {
                out.push(g);
            }
        }
    }
    out
}

pub fn scan_epic(manifests: &Path) -> Vec<Game> {
    let Ok(rd) = std::fs::read_dir(manifests) else { return vec![] };
    rd.flatten().filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("item"))).filter_map(|e| read(&e.path()).and_then(|t| epic_game(&t))).collect()
}

pub fn scan_riot(riot_data: &Path) -> Vec<Game> {
    let Some(client) = read(&riot_data.join("RiotClientInstalls.json")).and_then(|t| riot_client(&t)) else { return vec![] };
    let Ok(rd) = std::fs::read_dir(riot_data.join("Metadata")) else { return vec![] };
    let mut found: Vec<RiotLine> = Vec::new();
    for e in rd.flatten() {
        let folder = e.file_name().to_string_lossy().into_owned();
        let Some((product, line)) = riot_product(&folder) else { continue };
        let dir = read(&e.path().join(format!("{folder}.product_settings.yaml"))).and_then(|y| riot_install_dir(&y));
        found.push((product, line, dir));
    }
    riot_pick_lines(found).into_iter().filter_map(|(p, l, d)| riot_game(&client, &p, &l, d)).collect()
}

/// A Riot product, its patchline and its install folder.
pub type RiotLine = (String, String, Option<String>);

/// One patchline per product: "live" when there is one (PBE and test lines are skipped then).
pub fn riot_pick_lines(mut found: Vec<RiotLine>) -> Vec<RiotLine> {
    found.sort_by(|a, b| a.0.cmp(&b.0).then((b.1 == "live").cmp(&(a.1 == "live"))));
    found.dedup_by(|a, b| a.0 == b.0);
    found
}

#[cfg(windows)]
pub fn reg_query(key: &str, value: Option<&str>) -> String {
    use std::os::windows::process::CommandExt;
    let mut c = std::process::Command::new("reg");
    c.arg("query").arg(key);
    match value {
        Some(v) => c.arg("/v").arg(v),
        None => c.arg("/s"),
    };
    c.creation_flags(0x0800_0000).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

#[cfg(not(windows))]
pub fn reg_query(_key: &str, _value: Option<&str>) -> String {
    String::new()
}

/// Every library on this PC (Windows paths; elsewhere the list is empty).
pub fn scan_all() -> Vec<Game> {
    if !cfg!(windows) {
        return vec![];
    }
    let pd = PathBuf::from(std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into()));
    let steam = parse_reg(&reg_query(r"HKCU\Software\Valve\Steam", Some("SteamPath"))).values().find_map(|v| v.get("SteamPath").cloned()).map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\Steam"));
    let mut all = scan_steam(&steam);
    all.extend(scan_epic(&pd.join(r"Epic\EpicGamesLauncher\Data\Manifests")));
    all.extend(scan_riot(&pd.join("Riot Games")));
    let mut uninstall = parse_reg(&reg_query(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", None));
    uninstall.extend(parse_reg(&reg_query(r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall", None)));
    all.extend(ea_games(&uninstall));
    all.extend(gog_games(&parse_reg(&reg_query(r"HKLM\SOFTWARE\WOW6432Node\GOG.com\Games", None))));
    merge(all)
}

/// The game whose folder holds this program, if any (for "is a game in front?").
pub fn game_for_exe<'a>(games: &'a [Game], exe_path: &str) -> Option<&'a Game> {
    let e = exe_path.replace('/', "\\").to_lowercase();
    games.iter().filter_map(|g| g.dir.as_ref().map(|d| (g, d.replace('/', "\\").trim_end_matches('\\').to_lowercase()))).filter(|(_, d)| d.len() > 3 && e.starts_with(&format!("{d}\\"))).max_by_key(|(_, d)| d.len()).map(|(g, _)| g)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIBS: &str = r#""libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"apps" { "730" "123" }
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}"#;

    #[test]
    fn steam_library_folders_new_and_old_layout() {
        assert_eq!(steam_libraries(&parse_vdf(LIBS)), vec![r"C:\Program Files (x86)\Steam".to_string(), r"D:\SteamLibrary".to_string()]);
        let old = "\"LibraryFolders\" { \"TimeNextStatsReport\" \"1\" \"1\" \"E:\\\\Games\" }";
        assert_eq!(steam_libraries(&parse_vdf(old)), vec![r"E:\Games".to_string()]);
    }

    #[test]
    fn steam_app_manifests_become_games() {
        let acf = "\"AppState\"\n{\n\t\"appid\"\t\t\"730\"\n\t\"name\"\t\t\"Counter-Strike 2\"\n\t\"StateFlags\"\t\t\"4\"\n\t\"installdir\"\t\t\"Counter-Strike Global Offensive\"\n\t\"LastPlayed\"\t\t\"1766000000\"\n}";
        let g = steam_game(acf, r"D:\SteamLibrary").unwrap();
        assert_eq!(g.id, "steam:730");
        assert_eq!(g.name, "Counter-Strike 2");
        assert_eq!(g.last_played, Some(1_766_000_000));
        assert_eq!(g.launch, Launch::Url("steam://rungameid/730".into()));
        assert!(g.dir.unwrap().ends_with("Counter-Strike Global Offensive"));
        // Still downloading (no bit 4), and Steam's own runtimes, are not games.
        assert!(steam_game(&acf.replace("\"4\"", "\"1026\""), "D:").is_none());
        assert!(steam_game("\"AppState\" { \"appid\" \"228980\" \"name\" \"Steamworks Common Redistributables\" }", "C:").is_none());
        assert!(steam_game("not a manifest", "C:").is_none());
    }

    #[test]
    fn epic_manifests_launch_through_the_launcher() {
        let item = r#"{"DisplayName":"Fortnite","AppName":"Fortnite","CatalogNamespace":"fn","CatalogItemId":"4fe75bbc","InstallLocation":"C:\\Program Files\\Epic Games\\Fortnite","AppCategories":["public","games","applications"]}"#;
        let g = epic_game(item).unwrap();
        assert_eq!(g.id, "epic:Fortnite");
        assert_eq!(g.launch, Launch::Url("com.epicgames.launcher://apps/fn%3A4fe75bbc%3AFortnite?action=launch&silent=true".into()));
        assert!(epic_game(&item.replace("\"games\",", "\"addons\",")).is_none(), "add-ons are not games");
        assert!(epic_game(&item.replace("{\"Display", "{\"bIsIncompleteInstall\":true,\"Display")).is_none());
    }

    #[test]
    fn riot_products_launch_through_the_riot_client() {
        assert_eq!(riot_client(r#"{"rc_default":"C:/Riot Games/Riot Client/RiotClientServices.exe"}"#).as_deref(), Some("C:/Riot Games/Riot Client/RiotClientServices.exe"));
        assert_eq!(riot_product("valorant.live"), Some(("valorant".into(), "live".into())));
        assert_eq!(riot_product("Riot Client"), None);
        assert_eq!(riot_install_dir("product_install_full_path: \"C:/Riot Games/VALORANT/live\"\n").as_deref(), Some("C:/Riot Games/VALORANT/live"));
        let g = riot_game("C:/RC.exe", "valorant", "live", None).unwrap();
        assert_eq!(g.name, "VALORANT");
        assert_eq!(g.launch, Launch::Exe { path: "C:/RC.exe".into(), args: vec!["--launch-product=valorant".into(), "--launch-patchline=live".into()], cwd: None });
        assert!(riot_game("C:/RC.exe", "riot_client", "live", None).is_none());
        assert_eq!(riot_product("league_of_legends.live.game_patch"), None, "patch folders aren't products");
        let picked = riot_pick_lines(vec![("league_of_legends".into(), "pbe".into(), None), ("league_of_legends".into(), "live".into(), None), ("lion".into(), "live".into(), None)]);
        assert_eq!(picked.iter().map(|(p, l, _)| format!("{p}.{l}")).collect::<Vec<_>>(), vec!["league_of_legends.live", "lion.live"]);
    }

    const REG: &str = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{BF2042}\r\n    DisplayName    REG_SZ    Battlefield 2042\r\n    Publisher    REG_SZ    Electronic Arts\r\n    DisplayIcon    REG_SZ    \"C:\\Program Files\\EA Games\\Battlefield 2042\\BF2042.exe\",0\r\n    InstallLocation    REG_SZ    C:\\Program Files\\EA Games\\Battlefield 2042\r\n\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EAapp\r\n    DisplayName    REG_SZ    EA app\r\n    Publisher    REG_SZ    Electronic Arts\r\n\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other\r\n    DisplayName    REG_SZ    Notepad++\r\n    Publisher    REG_SZ    Notepad++ Team\r\n    EstimatedSize    REG_DWORD    0x1234\r\n";

    #[test]
    fn the_uninstall_list_gives_ea_games_only() {
        let reg = parse_reg(REG);
        assert_eq!(reg.len(), 3);
        let ea = ea_games(&reg);
        assert_eq!(ea.len(), 1, "the EA app itself and other publishers are skipped");
        assert_eq!(ea[0].name, "Battlefield 2042");
        assert_eq!(ea[0].launch, Launch::Exe { path: r"C:\Program Files\EA Games\Battlefield 2042\BF2042.exe".into(), args: vec![], cwd: Some(r"C:\Program Files\EA Games\Battlefield 2042".into()) });
        assert_eq!(icon_exe(r"C:\Games\X\unins000.exe,0"), None);
        assert_eq!(icon_exe(r"C:\Games\X\x.ico"), None);
    }

    #[test]
    fn gog_galaxy_games_from_the_registry() {
        let out = "HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\1207658924\r\n    gameID    REG_SZ    1207658924\r\n    gameName    REG_SZ    The Witcher 3\r\n    exe    REG_SZ    D:\\GOG\\Witcher 3\\bin\\x64\\witcher3.exe\r\n    path    REG_SZ    D:\\GOG\\Witcher 3\r\n";
        let g = gog_games(&parse_reg(out));
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].id, "gog:1207658924");
        assert!(matches!(&g[0].launch, Launch::Exe { path, .. } if path.ends_with("witcher3.exe")));
    }

    #[test]
    fn merged_sorted_without_repeats_and_found_by_program() {
        let a = Game { id: "steam:1".into(), name: "zeta".into(), store: "steam".into(), last_played: None, dir: Some(r"D:\Steam\common\Zeta".into()), launch: Launch::None };
        let b = Game { id: "epic:2".into(), name: "Alpha".into(), store: "epic".into(), last_played: None, dir: Some(r"C:\Epic\Alpha".into()), launch: Launch::None };
        let all = merge(vec![a.clone(), b.clone(), a.clone()]);
        assert_eq!(all.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), vec!["Alpha", "zeta"]);
        assert_eq!(game_for_exe(&all, r"d:\steam\common\zeta\bin\zeta.exe").map(|g| g.id.as_str()), Some("steam:1"));
        assert_eq!(game_for_exe(&all, r"C:\Epic\AlphaBeta\x.exe"), None, "a folder prefix must end at a separator");
        assert_eq!(slug("Battlefield™ 2042: Ultimate"), "battlefield-2042-ultimate");
    }
}
