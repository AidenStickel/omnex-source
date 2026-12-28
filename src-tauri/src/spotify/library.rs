//! The owner's library by voice (owner's answer 3): like / unlike the current song, add it to or remove it from a
//! playlist, make a playlist, delete one. Liking and adding happen right away; removing and deleting are asked about
//! first in the voice layer ("Are you sure?", the action's risk is "confirm"). Endpoints as of the February 2026
//! changes: `/me/library` for likes and playlist unfollows, `/playlists/{id}/items` for a playlist's songs.

use serde_json::{json, Value};

use super::net::Req;
use super::player::{current_uri, find_named, my_playlists, Caller};

fn named<'a>(list: &'a [Value], name: &str) -> Result<&'a Value, String> {
    find_named(list, name).ok_or_else(|| format!("You don't have a playlist called {}.", name.trim()))
}

fn id_of(p: &Value) -> String {
    p["id"].as_str().unwrap_or("").to_string()
}

fn pname(p: &Value) -> String {
    p["name"].as_str().unwrap_or("").to_string()
}

/// The playlists for the card: name, id, uri, song count, a picture.
pub fn playlist_rows(items: &[Value]) -> Value {
    Value::Array(items.iter().map(|p| json!({
        "id": id_of(p),
        "name": pname(p),
        "uri": p["uri"].as_str().unwrap_or(""),
        "count": p["items"]["total"].as_u64().or(p["tracks"]["total"].as_u64()).unwrap_or(0),
        "art": p["images"].as_array().and_then(|a| a.last()).and_then(|i| i["url"].as_str()).unwrap_or(""),
    })).collect())
}

pub async fn library(c: &dyn Caller, want: &str, op: &str, a: &Value) -> Result<Value, String> {
    let name = a["name"].as_str().unwrap_or("").trim().to_string();
    let say = |s: String| Ok(json!({ "say": s }));
    match op {
        "like" | "unlike" => {
            let n = current_uri(c, want).await?;
            let m = if op == "like" { "PUT" } else { "DELETE" };
            c.req(Req::new(m, "/me/library").q("uris", &n.uri)).await?;
            say(if op == "like" { format!("Liked {}.", n.title) } else { format!("Removed {} from your liked songs.", n.title) })
        }
        "liked" => {
            let uri = a["uri"].as_str().unwrap_or("");
            if uri.is_empty() {
                return Ok(json!({ "liked": false }));
            }
            let v = c.req(Req::new("GET", "/me/library/contains").q("uris", uri)).await?;
            Ok(json!({ "liked": v.as_array().and_then(|x| x.first()).and_then(Value::as_bool).unwrap_or(false) }))
        }
        "playlists" => Ok(playlist_rows(&my_playlists(c).await?)),
        "add" => {
            let list = my_playlists(c).await?;
            let p = named(&list, &name)?;
            let n = current_uri(c, want).await?;
            c.req(Req::new("POST", format!("/playlists/{}/items", id_of(p))).body(json!({ "uris": [n.uri] }))).await?;
            say(format!("Added {} to {}.", n.title, pname(p)))
        }
        "remove" => {
            let list = my_playlists(c).await?;
            let p = named(&list, &name)?;
            let n = current_uri(c, want).await?;
            c.req(Req::new("DELETE", format!("/playlists/{}/items", id_of(p))).body(json!({ "items": [{ "uri": n.uri }] }))).await?;
            say(format!("Removed {} from {}.", n.title, pname(p)))
        }
        "create" => {
            if name.is_empty() {
                return Err("What should the playlist be called?".into());
            }
            let v = c.req(Req::new("POST", "/me/playlists").body(json!({ "name": name, "public": false, "description": "Made by Argus" }))).await?;
            let made = v["name"].as_str().unwrap_or(&name).to_string();
            say(format!("Made a playlist called {made}."))
        }
        "delete" => {
            let list = my_playlists(c).await?;
            let p = named(&list, &name)?;
            let uri = p["uri"].as_str().map(String::from).unwrap_or_else(|| format!("spotify:playlist:{}", id_of(p)));
            c.req(Req::new("DELETE", "/me/library").q("uris", uri)).await?;
            say(format!("Deleted the {} playlist.", pname(p)))
        }
        _ => Err(format!("Spotify can't do “{op}”.")),
    }
}

#[cfg(test)]
mod tests {
    use super::super::player::tests::Script;
    use super::*;

    fn cur() -> Value {
        json!({ "item": { "uri": "spotify:track:t", "name": "Song" } })
    }
    fn lists() -> Value {
        json!({ "items": [{ "id": "c1", "uri": "spotify:playlist:c1", "name": "Chill", "items": { "total": 12 }, "images": [{ "url": "big" }, { "url": "small" }] }] })
    }

    #[tokio::test]
    async fn like_and_unlike_the_current_song() {
        let c = Script::new(vec![Ok(cur()), Ok(Value::Null)]);
        assert_eq!(library(&c, "PC", "like", &json!({})).await.unwrap()["say"], "Liked Song.");
        let r = c.all();
        assert_eq!((r[1].method, r[1].path.as_str()), ("PUT", "/me/library"));
        assert_eq!(r[1].query, vec![("uris".to_string(), "spotify:track:t".to_string())]);
        let c = Script::new(vec![Ok(Value::Null)]);
        assert!(library(&c, "PC", "like", &json!({})).await.unwrap_err().contains("Nothing is playing"));
    }

    #[tokio::test]
    async fn add_remove_create_delete() {
        let c = Script::new(vec![Ok(lists()), Ok(cur()), Ok(json!({ "snapshot_id": "s" }))]);
        assert_eq!(library(&c, "PC", "add", &json!({ "name": "chill" })).await.unwrap()["say"], "Added Song to Chill.");
        let r = c.all();
        assert_eq!((r[2].method, r[2].path.as_str()), ("POST", "/playlists/c1/items"));
        assert_eq!(r[2].json, Some(json!({ "uris": ["spotify:track:t"] })));
        let c = Script::new(vec![Ok(lists()), Ok(cur()), Ok(Value::Null)]);
        library(&c, "PC", "remove", &json!({ "name": "Chill" })).await.unwrap();
        assert_eq!(c.all()[2].json, Some(json!({ "items": [{ "uri": "spotify:track:t" }] })));
        let c = Script::new(vec![Ok(json!({ "name": "Road Trip" }))]);
        assert_eq!(library(&c, "PC", "create", &json!({ "name": "Road Trip" })).await.unwrap()["say"], "Made a playlist called Road Trip.");
        assert_eq!(c.all()[0].json.as_ref().unwrap()["public"], false);
        let c = Script::new(vec![Ok(lists()), Ok(Value::Null)]);
        assert_eq!(library(&c, "PC", "delete", &json!({ "name": "chill" })).await.unwrap()["say"], "Deleted the Chill playlist.");
        assert_eq!(c.paths(), vec!["GET /me/playlists", "DELETE /me/library"]);
        let c = Script::new(vec![Ok(lists())]);
        assert!(library(&c, "PC", "delete", &json!({ "name": "metal" })).await.unwrap_err().contains("don't have a playlist called metal"));
    }

    #[test]
    fn rows_for_the_card() {
        let r = playlist_rows(lists()["items"].as_array().unwrap());
        assert_eq!(r[0]["count"], 12);
        assert_eq!(r[0]["art"], "small");
    }
}
