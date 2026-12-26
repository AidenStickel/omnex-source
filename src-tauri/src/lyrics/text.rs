//! Live captions, the text part: each chunk of the PC's sound overlaps the last one by about a second, so whisper
//! hears the same words twice. Only the new words are kept (the overlap is matched on normalized words, allowing
//! a cut-off word or two at the chunk's start), and whisper's well-known made-up lines on music or silence are
//! dropped.

/// A word for matching: lowercase letters and digits only.
pub fn norm(w: &str) -> String {
    w.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The words of `next` that `tail` (the captions so far) doesn't already end with.
pub fn merge_new(tail: &str, next: &str) -> String {
    let raw: Vec<&str> = next.split_whitespace().collect();
    let words: Vec<(String, &str)> = raw.iter().map(|w| (norm(w), *w)).filter(|(n, _)| !n.is_empty()).collect();
    if words.is_empty() {
        return String::new();
    }
    let prev: Vec<String> = tail.split_whitespace().map(norm).filter(|n| !n.is_empty()).collect();
    let prev = &prev[prev.len().saturating_sub(24)..];
    let n: Vec<&str> = words.iter().map(|(n, _)| n.as_str()).collect();
    // Already said: the whole chunk is inside the end of the captions.
    if n.len() <= prev.len() && prev.windows(n.len()).any(|w| w.iter().map(String::as_str).eq(n.iter().copied())) {
        return String::new();
    }
    // The longest run where the end of the captions is the start of the chunk (after up to 2 cut-off words).
    let mut best: Option<usize> = None;
    for skip in 0..=2usize.min(n.len().saturating_sub(1)) {
        let max = prev.len().min(n.len() - skip);
        let min = if skip == 0 { 1 } else { 2 };
        for k in (min..=max).rev() {
            if prev[prev.len() - k..].iter().map(String::as_str).eq(n[skip..skip + k].iter().copied()) {
                if best.is_none_or(|b| skip + k > b) {
                    best = Some(skip + k);
                }
                break;
            }
        }
    }
    let from = best.unwrap_or(0);
    words[from..].iter().map(|(_, w)| *w).collect::<Vec<_>>().join(" ")
}

/// The last `n` words of `text`.
pub fn keep_tail(text: &str, n: usize) -> String {
    let w: Vec<&str> = text.split_whitespace().collect();
    w[w.len().saturating_sub(n)..].join(" ")
}

/// Whisper's made-up lines on music, silence or noise: dropped when they are the whole chunk.
pub fn made_up(text: &str) -> bool {
    const LINES: [&str; 9] = ["thank you", "thanks for watching", "thank you for watching", "please subscribe", "subscribe", "you", "bye", "thank you so much", "like and subscribe"];
    let t = text.split_whitespace().map(norm).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    t.is_empty() || LINES.contains(&t.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_overlap_is_left_out() {
        assert_eq!(merge_new("we're no strangers to love you know", "to love, you know the rules"), "the rules");
        assert_eq!(merge_new("", "Hello there."), "Hello there.");
        assert_eq!(merge_new("hello there", "general Kenobi"), "general Kenobi", "no overlap: all of it is new");
    }

    #[test]
    fn punctuation_and_case_do_not_matter() {
        assert_eq!(merge_new("And so, today we", "so, today we look"), "look");
        assert_eq!(merge_new("THE RULES", "the rules. And so do I"), "And so do I");
    }

    #[test]
    fn a_cut_off_word_at_the_chunk_start_is_skipped() {
        assert_eq!(merge_new("you know the rules and so", "ules and so do I"), "do I");
        assert_eq!(merge_new("a full commitment's what I'm", "nt's what I'm thinking of"), "thinking of");
    }

    #[test]
    fn a_chunk_already_said_adds_nothing() {
        assert_eq!(merge_new("never gonna give you up never gonna let", "give you up"), "");
        assert_eq!(merge_new("anything", "   "), "");
    }

    #[test]
    fn the_longest_match_wins() {
        // "you" alone matches, but "give you up" is the real overlap.
        assert_eq!(merge_new("never gonna give you up", "give you up, never gonna let you down"), "never gonna let you down");
    }

    #[test]
    fn tail_keeps_the_last_words() {
        assert_eq!(keep_tail("a b c d e", 2), "d e");
        assert_eq!(keep_tail("a b", 5), "a b");
        assert_eq!(keep_tail("", 3), "");
    }

    #[test]
    fn whispers_made_up_lines_are_dropped() {
        assert!(made_up("Thank you."));
        assert!(made_up(" Thanks for watching! "));
        assert!(made_up(""));
        assert!(!made_up("Thank you for the music"));
    }
}
