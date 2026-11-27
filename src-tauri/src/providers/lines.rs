//! Splits a byte stream into UTF-8 lines across chunk boundaries.
//! Used for both SSE (`data: ...`) and NDJSON streams.

#[derive(Default)]
pub struct LineBuffer {
    pending: Vec<u8>,
}

impl LineBuffer {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.pending.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(pos) = self.pending.iter().position(|&b| b == b'\n') {
            let mut line: Vec<u8> = self.pending.drain(..=pos).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            out.push(String::from_utf8_lossy(&line).into_owned());
        }
        out
    }

    pub fn finish(&mut self) -> Option<String> {
        if self.pending.is_empty() {
            None
        } else {
            let s = String::from_utf8_lossy(&self.pending).trim_end_matches('\r').to_string();
            self.pending.clear();
            Some(s)
        }
    }
}

/// Returns the payload of an SSE `data:` line.
pub fn sse_data(line: &str) -> Option<&str> {
    line.strip_prefix("data:").map(|s| s.strip_prefix(' ').unwrap_or(s))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_across_chunks_and_utf8() {
        let mut b = LineBuffer::default();
        let s = "data: héllo\r\ndata: wo".as_bytes();
        // split inside the multi-byte 'é'
        let (a, c) = s.split_at(8);
        assert!(b.push(a).is_empty());
        assert_eq!(b.push(c), vec!["data: héllo".to_string()]);
        assert_eq!(b.push(b"rld\n"), vec!["data: world".to_string()]);
        assert_eq!(sse_data("data: x"), Some("x"));
        assert_eq!(sse_data("event: ping"), None);
    }
}
