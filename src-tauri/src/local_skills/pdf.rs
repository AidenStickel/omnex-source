//! A small PDF writer for the `make_pdf` skill tool: markdown headings, bullets and paragraphs set in
//! Helvetica on A4 pages, wrapped and paged. No AI and no extra libraries.

const W: f32 = 595.0;
const H: f32 = 842.0;
const MARGIN: f32 = 56.0;

/// Text the standard PDF fonts can show (WinAnsi): other characters become '?'.
fn esc(s: &str) -> String {
    let mut o = String::new();
    for c in s.chars() {
        match c {
            '(' | ')' | '\\' => {
                o.push('\\');
                o.push(c);
            }
            '\u{2018}' | '\u{2019}' => o.push('\''),
            '\u{201C}' | '\u{201D}' => o.push('"'),
            '\u{2013}' | '\u{2014}' => o.push('-'),
            '\u{2022}' => o.push('-'),
            c if (c as u32) < 32 => {}
            c if (c as u32) < 127 => o.push(c),
            _ => o.push('?'),
        }
    }
    o
}

/// Splits text into lines that fit `width` points at `size` (Helvetica averages about half the size per letter).
pub fn wrap(text: &str, size: f32, width: f32) -> Vec<String> {
    let per = ((width / (size * 0.5)).floor() as usize).max(10);
    let mut lines = vec![];
    let mut cur = String::new();
    for word in text.split_whitespace() {
        if !cur.is_empty() && cur.chars().count() + 1 + word.chars().count() > per {
            lines.push(std::mem::take(&mut cur));
        }
        if !cur.is_empty() {
            cur.push(' ');
        }
        cur.push_str(word);
    }
    if !cur.is_empty() {
        lines.push(cur);
    }
    lines
}

/// (font size, bold, indent, text) for each line of the document.
fn layout(title: &str, md: &str) -> Vec<(f32, bool, f32, String)> {
    let mut out = vec![];
    let width = W - 2.0 * MARGIN;
    let has_title = md.trim_start().starts_with("# ");
    if !has_title && !title.trim().is_empty() {
        for l in wrap(title, 20.0, width) {
            out.push((20.0, true, 0.0, l));
        }
        out.push((8.0, false, 0.0, String::new()));
    }
    for raw in md.lines() {
        let line = raw.trim_end().replace("**", "").replace('`', "");
        let t = line.trim_start();
        let (size, bold, indent, text) = if let Some(h) = t.strip_prefix("# ") {
            (20.0, true, 0.0, h.to_string())
        } else if let Some(h) = t.strip_prefix("## ") {
            (15.0, true, 0.0, h.to_string())
        } else if let Some(h) = t.strip_prefix("### ") {
            (12.5, true, 0.0, h.to_string())
        } else if let Some(b) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            (11.0, false, 14.0, format!("- {b}"))
        } else if t.is_empty() {
            out.push((6.0, false, 0.0, String::new()));
            continue;
        } else {
            (11.0, false, 0.0, t.to_string())
        };
        for (i, l) in wrap(&text, size, width - indent).into_iter().enumerate() {
            out.push((size, bold, if i == 0 { indent } else { indent + 9.0 }, l));
        }
    }
    out
}

/// The PDF file's bytes.
pub fn from_markdown(title: &str, md: &str) -> Vec<u8> {
    let mut pages: Vec<String> = vec![];
    let mut cur = String::new();
    let mut y = H - MARGIN;
    for (size, bold, indent, text) in layout(title, md) {
        let lead = size * 1.4;
        if y - lead < MARGIN {
            pages.push(std::mem::take(&mut cur));
            y = H - MARGIN;
        }
        y -= lead;
        if !text.is_empty() {
            cur.push_str(&format!("BT /{} {size} Tf {:.1} {:.1} Td ({}) Tj ET\n", if bold { "F2" } else { "F1" }, MARGIN + indent, y, esc(&text)));
        }
    }
    pages.push(cur);
    // Objects: 1 catalog, 2 pages, 3 F1, 4 F2, then a page and its content per page.
    let mut objs: Vec<String> = vec![String::new(); 4];
    let kids: Vec<String> = (0..pages.len()).map(|i| format!("{} 0 R", 5 + 2 * i)).collect();
    objs[0] = "<< /Type /Catalog /Pages 2 0 R >>".into();
    objs[1] = format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), pages.len());
    objs[2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".into();
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".into();
    for (i, content) in pages.iter().enumerate() {
        objs.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {} 0 R >>", 6 + 2 * i));
        objs.push(format!("<< /Length {} >>\nstream\n{content}endstream", content.len()));
    }
    let mut out = String::from("%PDF-1.4\n");
    let mut offsets = vec![];
    for (i, o) in objs.iter().enumerate() {
        offsets.push(out.len());
        out.push_str(&format!("{} 0 obj\n{o}\nendobj\n", i + 1));
    }
    let xref = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1));
    for off in offsets {
        out.push_str(&format!("{off:010} 00000 n \n"));
    }
    out.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objs.len() + 1));
    out.into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wraps_words() {
        let l = wrap("one two three four five six seven", 11.0, 60.0);
        assert!(l.len() > 1 && l.iter().all(|x| x.len() <= 12));
        assert!(wrap("", 11.0, 100.0).is_empty());
    }

    #[test]
    fn makes_a_valid_looking_pdf_with_pages() {
        let md: String = (0..200).map(|i| format!("- item {i} (with brackets)\n")).collect();
        let pdf = String::from_utf8(from_markdown("Title “quoted”", &format!("## Heading\n{md}"))).unwrap();
        assert!(pdf.starts_with("%PDF-1.4") && pdf.ends_with("%%EOF\n"));
        assert!(pdf.matches("/Type /Page /Parent").count() >= 4, "200 bullets need several pages");
        assert!(pdf.contains("item 0 \\(with brackets\\)"));
        assert!(pdf.contains("Title \"quoted\""));
        let xref_at: usize = pdf.rsplit("startxref\n").next().unwrap().lines().next().unwrap().parse().unwrap();
        assert!(pdf[xref_at..].starts_with("xref"));
    }
}
