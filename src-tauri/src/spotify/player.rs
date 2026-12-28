//! Playback on this PC only (owner's answer 4): the Spotify app on this computer is picked from the device list (type
//! "Computer", named like this PC); if Spotify isn't running it is opened and waited for. Phones and speakers are never
//! touched: every command carries this PC's device id. Search picks the best match (Spotify's `best_match`, Personal
//! tier, December 2026) and plays a track, or an album / artist / playlist as a context.

use serde::Serialize;
use serde_json::{json, Value};

use super::net::{BoxFut, Req};

/// One Web API call (the live one goes through the stored token; tests script the answers).
pub trait Caller: Send + Sync {
    fn req<'a>(&'a self, r: Req) -> BoxFut<'a, Value>;
}

pub const NEEDS_APP: &str = "That needs Spotify open on this PC.";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub active: bool,
    pub volume: Option<u8>,
}

pub fn devices_of(v: &Value) -> Vec<Device> {
    v["devices"].as_array().map(|a| a.iter().map(|d| Device {
        id: d["id"].as_str().unwrap_or("").into(),
        name: d["name"].as_str().unwrap_or("").into(),
        kind: d["type"].as_str().unwrap_or("").into(),
        active: d["is_active"].as_bool().unwrap_or(false),
        volume: d["volume_percent"].as_u64().map(|x| x.min(100) as u8),
    }).filter(|d| !d.id.is_empty()).collect()).unwrap_or_default()
}

/// This PC's name as Spotify shows it (Windows' computer name).
pub fn this_pc() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_default()
}

/// The Spotify app on this PC: a "Computer" device named `want` (case and spaces ignored). Nothing else, ever.
pub fn pick_device<'a>(list: &'a [Device], want: &str) -> Option<&'a Device> {
    let w = want.trim().to_lowercase();
    if w.is_empty() {
        return None;
    }
    list.iter().find(|d| d.kind.eq_ignore_ascii_case("computer") && d.name.trim().to_lowercase() == w)
}

/// This PC's device id: from the list, or after opening Spotify and waiting for it (`tries` × `wait_ms`).
pub async fn ensure_device(c: &dyn Caller, want: &str, launch: &(dyn Fn() + Send + Sync), tries: u32, wait_ms: u64) -> Result<String, String> {
    let list = devices_of(&c.req(Req::new("GET", "/me/player/devices")).await?);
    if let Some(d) = pick_device(&list, want) {
        return Ok(d.id.clone());
    }
    launch();
    for _ in 0..tries {
        tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
        let list = devices_of(&c.req(Req::new("GET", "/me/player/devices")).await?);
        if let Some(d) = pick_device(&list, want) {
            return Ok(d.id.clone());
        }
    }
    Err(NEEDS_APP.into())
}

/// Opens the Spotify app on this PC (its `spotify:` link), without stealing focus where possible.
pub fn launch_spotify() {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd").args(["/C", "start", "", "/min", "spotify:"]).creation_flags(0x0800_0000).spawn();
    }
}

// ------------------------------------------------------------------ what to play

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Any,
    Track,
    Album,
    Artist,
    Playlist,
    /// "my Gym playlist": the owner's own playlists first.
    Mine,
}

impl Kind {
    pub fn of(s: &str) -> Kind {
        match s {
            "track" | "song" => Kind::Track,
            "album" => Kind::Album,
            "artist" => Kind::Artist,
            "playlist" => Kind::Playlist,
            "mine" => Kind::Mine,
            _ => Kind::Any,
        }
    }
    fn types(self) -> &'static str {
        match self {
            Kind::Track => "track",
            Kind::Album => "album",
            Kind::Artist => "artist",
            Kind::Playlist | Kind::Mine => "playlist",
            Kind::Any => "track,album,artist,playlist",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pick {
    pub uri: String,
    pub name: String,
    /// The artist (tracks and albums) or the owner (playlists).
    pub by: String,
    pub kind: String,
}

fn artists(v: &Value) -> String {
    v["artists"].as_array().map(|a| a.iter().filter_map(|x| x["name"].as_str()).take(2).collect::<Vec<_>>().join(" and ")).unwrap_or_default()
}

pub fn pick_of(item: &Value) -> Option<Pick> {
    let kind = item["type"].as_str()?.to_string();
    let uri = item["uri"].as_str()?.to_string();
    let by = match kind.as_str() {
        "track" | "album" => artists(item),
        "playlist" => item["owner"]["display_name"].as_str().unwrap_or("").to_string(),
        _ => String::new(),
    };
    Some(Pick { uri, name: item["name"].as_str().unwrap_or("").to_string(), by, kind })
}

/// The best search result: Spotify's best match when asked for anything, else the first of the wanted type.
pub fn choose(kind: Kind, v: &Value) -> Option<Pick> {
    if kind == Kind::Any
        && let Some(p) = v["best_match"]["items"].as_array().and_then(|a| a.first()).and_then(pick_of)
    {
        return Some(p);
    }
    let order: &[&str] = match kind {
        Kind::Any | Kind::Track => &["tracks", "artists", "albums", "playlists"],
        Kind::Album => &["albums"],
        Kind::Artist => &["artists"],
        Kind::Playlist | Kind::Mine => &["playlists"],
    };
    order.iter().find_map(|k| v[*k]["items"].as_array().and_then(|a| a.iter().find(|x| !x.is_null())).and_then(pick_of))
}

/// Squashed for matching names ("Gym 💪" → "gym").
pub fn squash(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// The owner's playlist by name: exact, then starts with, then contains (squashed); "playlist" said or not.
pub fn find_named<'a>(items: &'a [Value], name: &str) -> Option<&'a Value> {
    let w = squash(name.trim().trim_end_matches(" playlist"));
    if w.is_empty() {
        return None;
    }
    let n = |x: &Value| squash(x["name"].as_str().unwrap_or(""));
    items.iter().find(|x| n(x) == w).or_else(|| items.iter().find(|x| n(x).starts_with(&w))).or_else(|| items.iter().find(|x| !w.is_empty() && n(x).contains(&w)))
}

pub async fn my_playlists(c: &dyn Caller) -> Result<Vec<Value>, String> {
    let v = c.req(Req::new("GET", "/me/playlists").q("limit", 50)).await?;
    Ok(v["items"].as_array().map(|a| a.iter().filter(|x| !x.is_null()).cloned().collect()).unwrap_or_default())
}

/// The search words: "Bohemian Rhapsody by Queen" → a track and artist filter.
pub fn search_q(query: &str, kind: Kind) -> String {
    let q = query.trim();
    if matches!(kind, Kind::Track | Kind::Any | Kind::Album)
        && let Some((a, b)) = q.rsplit_once(" by ")
        && !a.trim().is_empty()
        && !b.trim().is_empty()
    {
        let field = if kind == Kind::Album { "album" } else { "track" };
        return format!("{field}:{} artist:{}", a.trim(), b.trim());
    }
    q.to_string()
}

/// Finds what was asked for.
pub async fn find(c: &dyn Caller, query: &str, kind: Kind) -> Result<Option<Pick>, String> {
    if kind == Kind::Mine || kind == Kind::Playlist {
        let mine = my_playlists(c).await?;
        if let Some(p) = find_named(&mine, query).and_then(pick_of) {
            return Ok(Some(p));
        }
    }
    let req = Req::new("GET", "/search").q("q", search_q(query, kind)).q("type", kind.types()).q("limit", 5).q("best_match", kind == Kind::Any);
    Ok(choose(kind, &c.req(req).await?))
}

pub fn play_body(p: &Pick) -> Value {
    if p.kind == "track" { json!({ "uris": [p.uri] }) } else { json!({ "context_uri": p.uri }) }
}

pub fn playing_say(p: &Pick) -> String {
    match p.kind.as_str() {
        "track" if !p.by.is_empty() => format!("Playing {} by {}.", p.name, p.by),
        "album" if !p.by.is_empty() => format!("Playing the album {} by {}.", p.name, p.by),
        "album" => format!("Playing the album {}.", p.name),
        "playlist" => format!("Playing the {} playlist.", p.name.trim_end_matches(" playlist")),
        _ => format!("Playing {}.", p.name),
    }
}

/// "play …": find it, make sure this PC's Spotify is there, play it on this PC.
pub async fn play(c: &dyn Caller, dev: &str, query: &str, kind: Kind) -> Result<Value, String> {
    let Some(p) = find(c, query, kind).await? else {
        return Err(format!("I couldn't find {} on Spotify.", query.trim()));
    };
    c.req(Req::new("PUT", "/me/player/play").q("device_id", dev).body(play_body(&p))).await?;
    Ok(json!({ "say": playing_say(&p), "pick": p }))
}

// ------------------------------------------------------------------ now playing

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Now {
    pub uri: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// The album art (the ~300 px one), "" when none.
    pub art: String,
    pub progress_ms: u64,
    pub duration_ms: u64,
    pub playing: bool,
    pub shuffle: bool,
    pub repeat: String,
    pub volume: Option<u8>,
    /// Playing on this PC (not a phone or speaker).
    pub here: bool,
}

pub fn now_of(v: &Value, want: &str) -> Option<Now> {
    let it = &v["item"];
    if it.is_null() {
        return None;
    }
    let imgs = it["album"]["images"].as_array();
    let art = imgs.and_then(|a| a.iter().find(|i| i["width"].as_u64().is_some_and(|w| (200..=400).contains(&w))).or(a.first())).and_then(|i| i["url"].as_str()).unwrap_or("");
    let dev = &v["device"];
    Some(Now {
        uri: it["uri"].as_str().unwrap_or("").into(),
        title: it["name"].as_str().unwrap_or("").into(),
        artist: artists(it),
        album: it["album"]["name"].as_str().unwrap_or("").into(),
        art: art.into(),
        progress_ms: v["progress_ms"].as_u64().unwrap_or(0),
        duration_ms: it["duration_ms"].as_u64().unwrap_or(0),
        playing: v["is_playing"].as_bool().unwrap_or(false),
        shuffle: v["shuffle_state"].as_bool().unwrap_or(false),
        repeat: v["repeat_state"].as_str().unwrap_or("off").into(),
        volume: dev["volume_percent"].as_u64().map(|x| x.min(100) as u8),
        here: dev["type"].as_str().is_some_and(|t| t.eq_ignore_ascii_case("computer")) && dev["name"].as_str().is_some_and(|n| n.trim().eq_ignore_ascii_case(want.trim())),
    })
}

pub async fn now(c: &dyn Caller, want: &str) -> Result<Option<Now>, String> {
    let v = c.req(Req::new("GET", "/me/player")).await?;
    Ok(now_of(&v, want))
}

/// The current song's uri, or a plain "nothing is playing".
pub async fn current_uri(c: &dyn Caller, want: &str) -> Result<Now, String> {
    match now(c, want).await? {
        Some(n) if n.uri.starts_with("spotify:track:") || n.uri.starts_with("spotify:episode:") => Ok(n),
        _ => Err("Nothing is playing on Spotify right now.".into()),
    }
}

// ------------------------------------------------------------------ control and the queue

pub fn mmss(ms: u64) -> String {
    let s = ms / 1000;
    format!("{}:{:02}", s / 60, s % 60)
}

/// The volume after "up" / "down" / "to N" (steps of 10, kept in 0..=100).
pub fn volume_after(cur: u8, op: &str, n: Option<i64>) -> u8 {
    let v = match op {
        "up" => cur as i64 + n.unwrap_or(10),
        "down" => cur as i64 - n.unwrap_or(10),
        _ => n.unwrap_or(cur as i64),
    };
    v.clamp(0, 100) as u8
}

/// Where a seek lands: "ahead 30" / "back 10" from the position, or "to 80" seconds; inside the song.
pub fn seek_to(pos_ms: u64, dur_ms: u64, how: &str, secs: i64) -> u64 {
    let t = match how {
        "ahead" => pos_ms as i64 + secs * 1000,
        "back" => pos_ms as i64 - secs * 1000,
        _ => secs * 1000,
    };
    let max = if dur_ms > 1000 { dur_ms as i64 - 1000 } else { i64::MAX };
    t.clamp(0, max) as u64
}

pub fn repeat_state(s: &str) -> &'static str {
    match s {
        "track" | "song" | "one" | "this" => "track",
        "context" | "on" | "all" | "album" | "playlist" => "context",
        _ => "off",
    }
}

/// Pause, resume, next, back, volume, shuffle, repeat, seek, queue: every one aimed at this PC.
pub async fn control(c: &dyn Caller, dev: &str, want: &str, op: &str, a: &Value) -> Result<Value, String> {
    let n = a["n"].as_i64();
    let say = |s: String| Ok(json!({ "say": s }));
    match op {
        "pause" => {
            c.req(Req::new("PUT", "/me/player/pause").q("device_id", dev)).await?;
            say("Paused.".into())
        }
        "resume" => {
            c.req(Req::new("PUT", "/me/player/play").q("device_id", dev)).await?;
            say("Playing.".into())
        }
        "next" => {
            c.req(Req::new("POST", "/me/player/next").q("device_id", dev)).await?;
            say("Skipped.".into())
        }
        "previous" => {
            c.req(Req::new("POST", "/me/player/previous").q("device_id", dev)).await?;
            say("Going back.".into())
        }
        "volume" => {
            let how = a["how"].as_str().unwrap_or("to");
            let cur = if how == "to" { 0 } else { now(c, want).await?.and_then(|x| x.volume).unwrap_or(50) };
            let v = volume_after(cur, how, n);
            c.req(Req::new("PUT", "/me/player/volume").q("volume_percent", v).q("device_id", dev)).await?;
            say(format!("Spotify volume {v} percent."))
        }
        "shuffle" => {
            let on = a["on"].as_bool().unwrap_or(true);
            c.req(Req::new("PUT", "/me/player/shuffle").q("state", on).q("device_id", dev)).await?;
            say(if on { "Shuffle is on.".into() } else { "Shuffle is off.".into() })
        }
        "repeat" => {
            let st = repeat_state(a["mode"].as_str().unwrap_or("off"));
            c.req(Req::new("PUT", "/me/player/repeat").q("state", st).q("device_id", dev)).await?;
            say(match st { "track" => "Repeating this song.".into(), "context" => "Repeat is on.".into(), _ => "Repeat is off.".into() })
        }
        "seek" => {
            let how = a["how"].as_str().unwrap_or("to");
            let cur = current_uri(c, want).await?;
            let to = seek_to(cur.progress_ms, cur.duration_ms, how, n.unwrap_or(0));
            c.req(Req::new("PUT", "/me/player/seek").q("position_ms", to).q("device_id", dev)).await?;
            say(format!("At {}.", mmss(to)))
        }
        "queue_add" => {
            let q = a["query"].as_str().unwrap_or("");
            let Some(p) = find(c, q, Kind::Track).await? else { return Err(format!("I couldn't find {q} on Spotify.")) };
            if p.kind != "track" {
                return Err(format!("I can only queue songs, and {} isn't one.", p.name));
            }
            c.req(Req::new("POST", "/me/player/queue").q("uri", &p.uri).q("device_id", dev)).await?;
            say(if p.by.is_empty() { format!("{} is up next.", p.name) } else { format!("{} by {} is up next.", p.name, p.by) })
        }
        "queue_list" => {
            let v = c.req(Req::new("GET", "/me/player/queue")).await?;
            let items: Vec<String> = v["queue"].as_array().map(|q| q.iter().take(5).map(|t| {
                let by = artists(t);
                let name = t["name"].as_str().unwrap_or("");
                if by.is_empty() { name.to_string() } else { format!("{name} by {by}") }
            }).collect()).unwrap_or_default();
            say(if items.is_empty() { "Your queue is empty.".into() } else { format!("Up next: {}.", items.join(", ")) })
        }
        _ => Err(format!("Spotify can't do “{op}”.")),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::collections::VecDeque;
    use std::sync::Mutex;

    /// Scripted answers, every request recorded.
    #[derive(Default)]
    pub struct Script {
        pub answers: Mutex<VecDeque<Result<Value, String>>>,
        pub reqs: Mutex<Vec<Req>>,
    }
    impl Script {
        pub fn new(a: Vec<Result<Value, String>>) -> Self {
            Script { answers: Mutex::new(a.into()), reqs: Mutex::new(vec![]) }
        }
        /// Every request so far (a copy, so no lock is held across an await).
        pub fn all(&self) -> Vec<Req> {
            self.reqs.lock().unwrap().clone()
        }
        pub fn paths(&self) -> Vec<String> {
            self.reqs.lock().unwrap().iter().map(|r| format!("{} {}", r.method, r.path)).collect()
        }
    }
    impl Caller for Script {
        fn req<'a>(&'a self, r: Req) -> BoxFut<'a, Value> {
            self.reqs.lock().unwrap().push(r);
            let a = self.answers.lock().unwrap().pop_front().unwrap_or(Ok(Value::Null));
            Box::pin(async move { a })
        }
    }

    pub fn devices() -> Value {
        json!({ "devices": [
            { "id": "phone1", "name": "Pixel 9", "type": "Smartphone", "is_active": true, "volume_percent": 80 },
            { "id": "spk", "name": "DESKTOP-OMNEX", "type": "Speaker", "is_active": false },
            { "id": "pc1", "name": "desktop-omnex ", "type": "Computer", "is_active": false, "volume_percent": 55 },
            { "id": "lap", "name": "LAPTOP", "type": "Computer", "is_active": false }
        ]})
    }

    #[test]
    fn this_pc_only() {
        let list = devices_of(&devices());
        assert_eq!(pick_device(&list, "DESKTOP-OMNEX").map(|d| d.id.as_str()), Some("pc1"), "a Computer with this PC's name");
        assert_eq!(pick_device(&list, "KITCHEN"), None, "no phone, speaker or other computer stands in");
        assert_eq!(pick_device(&list, ""), None);
        assert_eq!(list[2].volume, Some(55));
    }

    #[tokio::test]
    async fn opens_spotify_and_waits_for_it() {
        let launched = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let l2 = launched.clone();
        let c = Script::new(vec![Ok(json!({ "devices": [] })), Ok(json!({ "devices": [] })), Ok(devices())]);
        let id = ensure_device(&c, "DESKTOP-OMNEX", &move || l2.store(true, std::sync::atomic::Ordering::SeqCst), 5, 1).await.unwrap();
        assert_eq!(id, "pc1");
        assert!(launched.load(std::sync::atomic::Ordering::SeqCst));
        let c = Script::new(vec![Ok(json!({ "devices": [] }))]);
        assert_eq!(ensure_device(&c, "X", &|| {}, 2, 1).await.unwrap_err(), NEEDS_APP);
    }

    #[test]
    fn choosing_results() {
        let v = json!({
            "best_match": { "items": [{ "type": "artist", "uri": "spotify:artist:drake", "name": "Drake" }] },
            "tracks": { "items": [{ "type": "track", "uri": "spotify:track:t1", "name": "Hotline Bling", "artists": [{ "name": "Drake" }] }] }
        });
        assert_eq!(choose(Kind::Any, &v).unwrap().uri, "spotify:artist:drake");
        assert_eq!(choose(Kind::Track, &v).unwrap().uri, "spotify:track:t1");
        assert_eq!(choose(Kind::Album, &v), None);
        let p = choose(Kind::Track, &v).unwrap();
        assert_eq!(playing_say(&p), "Playing Hotline Bling by Drake.");
        assert_eq!(play_body(&p), json!({ "uris": ["spotify:track:t1"] }));
        let a = Pick { uri: "spotify:album:a".into(), name: "Abbey Road".into(), by: "The Beatles".into(), kind: "album".into() };
        assert_eq!(play_body(&a), json!({ "context_uri": "spotify:album:a" }));
        assert_eq!(playing_say(&a), "Playing the album Abbey Road by The Beatles.");
        assert_eq!(search_q("Bohemian Rhapsody by Queen", Kind::Any), "track:Bohemian Rhapsody artist:Queen");
        assert_eq!(search_q("Abbey Road by the beatles", Kind::Album), "album:Abbey Road artist:the beatles");
        assert_eq!(search_q("Drake", Kind::Any), "Drake");
    }

    #[test]
    fn playlist_names() {
        let items = vec![json!({ "name": "Gym 💪" }), json!({ "name": "Chill Vibes" }), json!({ "name": "Late Night Chill" })];
        assert_eq!(find_named(&items, "gym").unwrap()["name"], "Gym 💪");
        assert_eq!(find_named(&items, "chill").unwrap()["name"], "Chill Vibes", "starts with beats contains");
        assert_eq!(find_named(&items, "night chill playlist").unwrap()["name"], "Late Night Chill");
        assert!(find_named(&items, "metal").is_none());
    }

    #[tokio::test]
    async fn play_my_playlist_on_this_pc() {
        let c = Script::new(vec![Ok(json!({ "items": [{ "type": "playlist", "uri": "spotify:playlist:g", "name": "Gym", "owner": { "display_name": "me" } }] })), Ok(Value::Null)]);
        let v = play(&c, "pc1", "gym", Kind::Mine).await.unwrap();
        assert_eq!(v["say"], "Playing the Gym playlist.");
        let r = c.all();
        assert_eq!(r[1].path, "/me/player/play");
        assert_eq!(r[1].query, vec![("device_id".to_string(), "pc1".to_string())]);
        assert_eq!(r[1].json, Some(json!({ "context_uri": "spotify:playlist:g" })));
    }

    #[tokio::test]
    async fn search_with_best_match() {
        let c = Script::new(vec![Ok(json!({ "best_match": { "items": [{ "type": "track", "uri": "spotify:track:b", "name": "Bohemian Rhapsody", "artists": [{ "name": "Queen" }] }] } })), Ok(Value::Null)]);
        let v = play(&c, "pc1", "bohemian rhapsody", Kind::Any).await.unwrap();
        assert_eq!(v["say"], "Playing Bohemian Rhapsody by Queen.");
        let r = c.all();
        assert!(r[0].query.contains(&("best_match".into(), "true".into())));
        assert!(r[0].query.contains(&("limit".into(), "5".into())), "Personal tier: 10 at most");
        let c = Script::new(vec![Ok(json!({}))]);
        assert!(play(&c, "pc1", "zzqx", Kind::Any).await.unwrap_err().contains("couldn't find zzqx"));
    }

    #[test]
    fn now_playing() {
        let v = json!({ "is_playing": true, "progress_ms": 61000, "shuffle_state": true, "repeat_state": "track",
            "device": { "type": "Computer", "name": "DESKTOP-OMNEX", "volume_percent": 40 },
            "item": { "uri": "spotify:track:x", "name": "Song", "duration_ms": 200000, "artists": [{ "name": "A" }, { "name": "B" }],
                "album": { "name": "Alb", "images": [{ "url": "big", "width": 640 }, { "url": "mid", "width": 300 }, { "url": "small", "width": 64 }] } } });
        let n = now_of(&v, "desktop-omnex").unwrap();
        assert_eq!((n.title.as_str(), n.artist.as_str(), n.album.as_str(), n.art.as_str()), ("Song", "A and B", "Alb", "mid"));
        assert!(n.playing && n.shuffle && n.here);
        assert_eq!((n.repeat.as_str(), n.volume), ("track", Some(40)));
        assert!(now_of(&json!({}), "x").is_none());
    }

    #[test]
    fn volume_seek_repeat_math() {
        assert_eq!(volume_after(50, "up", None), 60);
        assert_eq!(volume_after(95, "up", None), 100);
        assert_eq!(volume_after(5, "down", None), 0);
        assert_eq!(volume_after(5, "to", Some(40)), 40);
        assert_eq!(seek_to(60_000, 200_000, "ahead", 30), 90_000);
        assert_eq!(seek_to(5_000, 200_000, "back", 10), 0);
        assert_eq!(seek_to(5_000, 200_000, "to", 80), 80_000);
        assert_eq!(seek_to(5_000, 200_000, "to", 900), 199_000, "inside the song");
        assert_eq!(repeat_state("song"), "track");
        assert_eq!(repeat_state("on"), "context");
        assert_eq!(repeat_state("nah"), "off");
        assert_eq!(mmss(80_000), "1:20");
    }

    #[tokio::test]
    async fn controls_aim_at_this_pc() {
        let c = Script::new(vec![Ok(json!({ "device": { "volume_percent": 30 }, "item": { "uri": "spotify:track:x" } })), Ok(Value::Null)]);
        let v = control(&c, "pc1", "PC", "volume", &json!({ "how": "up" })).await.unwrap();
        assert_eq!(v["say"], "Spotify volume 40 percent.");
        let r = c.all();
        assert_eq!(r[1].path, "/me/player/volume");
        assert!(r[1].query.contains(&("device_id".into(), "pc1".into())));
        let c = Script::new(vec![Ok(json!({ "currently_playing": {}, "queue": [{ "name": "One", "artists": [{ "name": "X" }] }, { "name": "Two", "artists": [] }] }))]);
        assert_eq!(control(&c, "pc1", "PC", "queue_list", &json!({})).await.unwrap()["say"], "Up next: One by X, Two.");
        let c = Script::new(vec![Ok(json!({ "tracks": { "items": [{ "type": "track", "uri": "spotify:track:q", "name": "Q", "artists": [{ "name": "Z" }] }] } })), Ok(Value::Null)]);
        assert_eq!(control(&c, "pc1", "PC", "queue_add", &json!({ "query": "q" })).await.unwrap()["say"], "Q by Z is up next.");
        assert_eq!(c.paths(), vec!["GET /search", "POST /me/player/queue"]);
        let c = Script::new(vec![Ok(json!({ "progress_ms": 60000, "item": { "uri": "spotify:track:x", "duration_ms": 200000 } })), Ok(Value::Null)]);
        assert_eq!(control(&c, "pc1", "PC", "seek", &json!({ "how": "ahead", "n": 30 })).await.unwrap()["say"], "At 1:30.");
    }
}
