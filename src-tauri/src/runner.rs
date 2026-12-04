//! 5.9: the code runner guide. When "Code & files" is on for a chat (setting
//! `runner.on.<conversation id>` = "1"), every AI in that chat gets this guide in its
//! instructions. The AI answers with a ```omnex-run block; Omnex runs it in the sealed
//! frame (src/sandbox/runner.ts) and shows the output, charts and files under the answer.

pub const GUIDE: &str = r#"Omnex code runner (on for this chat):
You can run JavaScript on this person's computer in a sealed sandbox, to analyze their files, draw charts and make real files (Word, Excel, PowerPoint, PDF, CSV). The sandbox has no internet and no access to anything except the files attached in this chat.
To run code, put it in ONE fenced block whose language is omnex-run:
```omnex-run
// top-level await works; return a value to print it
```
Omnex runs it right after your answer and shows the results under it. Available names:
- files: every file attached in this chat (newest last). Each has name, mime, size, bytes (Uint8Array), text(), csv() (rows as objects, numbers parsed), json(), excel() (ExcelJS workbook), sheet(name?) (rows as objects).
  PDF, Word and PowerPoint files are also given to you as text in the chat itself.
- print(...values), table(rows, title?): show output and tables (rows: objects or arrays).
- await chart(chartJsConfig, {width, height}?): draws a Chart.js chart (same config as new Chart) and shows it; returns PNG bytes you can also put into a file.
- await save(name, data): offers a file to download. data: string, Uint8Array/ArrayBuffer, or Blob.
- Libraries: docx (the "docx" npm package: Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, ImageRun...; use await Packer.toBlob(doc)), ExcelJS (await wb.xlsx.writeBuffer()), PptxGenJS (await pptx.write({ outputType: "uint8array" })), jsPDF (new jsPDF(); doc.output("arraybuffer")), Papa (papaparse), Chart.
Rules: keep one omnex-run block per answer; explain briefly what it does before it; don't invent data or file contents; if the run fails, the person may send you the error to fix it. Never claim a file was made unless your code calls save()."#;

/// The settings key that turns the runner on for a chat.
pub fn key(conversation_id: &str) -> String {
    format!("runner.on.{conversation_id}")
}

pub fn on(db: &crate::storage::Db, conversation_id: &str) -> bool {
    db.setting_get(&key(conversation_id)).ok().flatten().as_deref() == Some("1")
}

#[cfg(test)]
mod tests {
    #[test]
    fn guide_names_every_api() {
        for name in ["files", "print(", "table(", "chart(", "save(", "docx", "ExcelJS", "PptxGenJS", "jsPDF", "omnex-run"] {
            assert!(super::GUIDE.contains(name), "{name}");
        }
        assert_eq!(super::key("abc"), "runner.on.abc");
    }
}
