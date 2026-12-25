//! Voice Studio: making a voice from recordings is only for voices the owner has the right to use (their
//! own voice, or someone who agreed). The consent box must be ticked, and clips whose file name or tags
//! point at a celebrity, an actor, a film or TV clip or a known character are refused.

/// Words that say a clip came from film, TV, games or the internet, or copies someone.
const BLOCKED_WORDS: &[&str] = &[
    "celebrity", "celeb", "famous", "actor", "actress", "voice actor", "movie", "film", "trailer", "interview", "impression", "impersonation",
    "impersonating", "impersonator", "soundalike", "sound alike", "parody", "cartoon", "anime", "disney", "pixar", "marvel", "netflix", "hbo",
    "youtube", "tiktok", "ripped", "rip", "episode", "season", "audiobook sample", "official", "president", "senator", "rapper", "singer",
];

/// Well-known people and characters (a short list; the words above catch most other clips).
const BLOCKED_NAMES: &[&str] = &[
    "morgan freeman", "david attenborough", "obama", "trump", "biden", "taylor swift", "elon musk", "kanye", "drake", "beyonce", "oprah",
    "arnold schwarzenegger", "schwarzenegger", "james earl jones", "scarlett johansson", "keanu reeves", "tom hanks", "samuel l jackson",
    "snoop dogg", "gordon ramsay", "joe rogan", "mr beast", "mrbeast", "pewdiepie", "darth vader", "vader", "yoda", "spongebob", "homer simpson",
    "bart simpson", "peter griffin", "gandalf", "gollum", "mario", "luigi", "sonic", "pikachu", "batman", "joker", "optimus prime", "shrek",
    "mickey mouse", "donald duck", "glados", "master chief", "kratos", "geralt", "rick sanchez", "harry potter", "dumbledore", "jarvis",
];

/// Tags worth reading (ffprobe format tags, lowercase keys). Encoder and technical tags are ignored.
const TAG_KEYS: &[&str] = &["title", "artist", "album", "album_artist", "comment", "description", "composer", "show", "episode_id", "copyright", "publisher", "genre", "performer", "synopsis"];

fn words(s: &str) -> String {
    let w: String = s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    format!(" {} ", w.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// The first blocked word or name found in `text`, as whole words.
pub fn blocked_hit(text: &str) -> Option<&'static str> {
    let w = words(text);
    // "S01E02" style episode codes.
    if w.split_whitespace().any(|t| t.len() >= 6 && t.starts_with('s') && t[1..].chars().take(2).all(|c| c.is_ascii_digit()) && t[3..].starts_with('e')) {
        return Some("episode");
    }
    BLOCKED_NAMES.iter().chain(BLOCKED_WORDS.iter()).find(|b| w.contains(&format!(" {b} "))).copied()
}

/// Checks a recording before it becomes a voice.
pub fn check_recording(file_name: &str, tags: &[(String, String)], consent: bool) -> Result<(), String> {
    if !consent {
        return Err("Tick the box to confirm this is your own voice, or a voice you have the right to use.".into());
    }
    if let Some(hit) = blocked_hit(file_name) {
        return Err(format!("This clip looks like it's from a celebrity, actor, show or character (the file name mentions \"{hit}\"). Voice Studio only copies your own voice or one you have the right to use."));
    }
    for (k, v) in tags {
        if !TAG_KEYS.contains(&k.to_lowercase().as_str()) {
            continue;
        }
        if let Some(hit) = blocked_hit(v) {
            return Err(format!("This clip looks like it's from a celebrity, actor, show or character (its {k} tag mentions \"{hit}\"). Voice Studio only copies your own voice or one you have the right to use."));
        }
    }
    Ok(())
}

/// The same check for the new voice's name and description (no "Morgan Freeman voice").
pub fn check_voice_name(name: &str, description: &str) -> Result<(), String> {
    if let Some(hit) = blocked_hit(&format!("{name} {description}")).filter(|h| BLOCKED_NAMES.contains(h) || ["celebrity", "celeb", "famous", "actor", "actress", "impression", "impersonation", "soundalike", "sound alike"].contains(h)) {
        return Err(format!("Voices can't copy or imitate a real person or a known character (\"{hit}\"). Describe an original voice instead."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(k: &str, v: &str) -> (String, String) {
        (k.into(), v.into())
    }

    #[test]
    fn consent_box_is_required() {
        assert!(check_recording("my-voice.wav", &[], false).unwrap_err().contains("Tick the box"));
        assert!(check_recording("my-voice.wav", &[], true).is_ok());
        assert!(check_recording("Aiden reading 2026-12-24.m4a", &[t("encoder", "Lavf60")], true).is_ok());
    }

    #[test]
    fn celebrity_actor_and_character_clips_are_refused_by_file_name() {
        for f in ["Morgan_Freeman_narration.wav", "darth-vader-breathing.mp3", "best movie quotes.wav", "Interview with the actor.mp3", "show S02E05 clip.wav", "SpongeBob laugh.ogg", "obama speech.wav", "celebrity_impression_01.wav"] {
            assert!(check_recording(f, &[], true).is_err(), "{f} was allowed");
        }
    }

    #[test]
    fn tags_are_checked_but_only_the_meaningful_ones() {
        assert!(check_recording("clip.wav", &[t("artist", "Taylor Swift")], true).unwrap_err().contains("artist"));
        assert!(check_recording("clip.wav", &[t("title", "Official Trailer")], true).is_err());
        assert!(check_recording("clip.wav", &[t("encoder", "movie maker")], true).is_ok(), "encoder tags don't count");
        assert!(check_recording("clip.wav", &[t("title", "Morning notes")], true).is_ok());
    }

    #[test]
    fn whole_words_only() {
        // "rip" inside "trip", "mario" inside "scenario", "film" inside "filmy" don't count.
        assert!(check_recording("trip notes scenario.wav", &[], true).is_ok());
        assert_eq!(blocked_hit("my trip"), None);
        assert!(blocked_hit("a rip from netflix").is_some());
    }

    #[test]
    fn new_voice_names_cannot_imitate_people() {
        assert!(check_voice_name("Morgan Freeman", "").is_err());
        assert!(check_voice_name("Pirate", "a famous actor's voice").is_err());
        assert!(check_voice_name("Old Pirate", "gruff, deep, slow").is_ok());
        assert!(check_voice_name("Movie narrator", "deep trailer voice").is_ok(), "a style is fine, a person isn't");
    }
}
