// Small, safe Markdown renderer for model cards. Builds React elements (no raw HTML):
// headings, paragraphs, lists, quotes, code blocks, tables, bold, italics, inline code and links.
// HTML tags are dropped. Links are handed to onLink instead of navigating. Images are drawn by
// onImage when given (5.9: chat answers), otherwise dropped.
import type { ReactNode } from "react";

type LinkFn = (url: string) => void;
export type ImageFn = (alt: string, src: string, key: string) => ReactNode;

function inline(text: string, onLink: LinkFn, key: string, onImage?: ImageFn): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(!\[[^\]]*\]\(<?[^)>]+>?\))|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (m[2] || m[3]) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (m[4]) out.push(<em key={k}>{t.slice(1, -1)}</em>);
    else if (m[5]) {
      const [, alt, src] = /^!\[([^\]]*)\]\(<?([^)>]+?)>?\)$/.exec(t) ?? [];
      if (onImage && src) out.push(onImage(alt ?? "", src.trim(), k));
    } else {
      const [, label, url] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t) ?? [];
      out.push(/^https?:\/\//.test(url ?? "")
        ? <button key={k} className="md-link" title={url} onClick={() => onLink(url!)}>{label}</button>
        : <span key={k}>{label}</span>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Strips HTML tags and Markdown images, keeping their text. */
export function cleanCard(md: string): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n");
}

/** raw: keep the text as written (chat answers; React still escapes it). onCode: draws a code block (5.8 Artifacts). */
export function MiniMarkdown(props: { text: string; onLink: LinkFn; raw?: boolean; onCode?: (lang: string, code: string, key: string) => ReactNode; onImage?: ImageFn }) {
  const il = (t: string, k: string) => inline(t, props.onLink, k, props.onImage);
  const lines = (props.raw ? props.text : cleanCard(props.text)).split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;
  let n = 0;
  const key = () => `b${n++}`;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const lang = line.replace(/^\s*```/, "").trim().toLowerCase();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      const k = key();
      blocks.push(props.onCode ? props.onCode(lang, code.join("\n"), k) : <pre key={k} className="md-code">{code.join("\n")}</pre>);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const k = key();
      const level = Math.min(h[1].length + 2, 6);
      const body = inline(h[2].replace(/#+\s*$/, ""), props.onLink, k);
      blocks.push(level <= 3 ? <h3 key={k}>{body}</h3> : level === 4 ? <h4 key={k}>{body}</h4> : <h5 key={k}>{body}</h5>);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
        i++;
      }
      const k = key();
      blocks.push(
        <div key={k} className="md-table"><table><tbody>{rows.slice(0, 40).map((r, ri) => (
          <tr key={ri}>{r.map((c, ci) => ri === 0 ? <th key={ci}>{il(c, `${k}${ri}${ci}`)}</th> : <td key={ci}>{il(c, `${k}${ri}${ci}`)}</td>)}</tr>
        ))}</tbody></table></div>,
      );
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const items: string[] = [];
      const ordered = /^\s*\d/.test(line);
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
      const k = key();
      const lis = items.map((t, j) => <li key={j}>{il(t, `${k}${j}`)}</li>);
      blocks.push(ordered ? <ol key={k}>{lis}</ol> : <ul key={k}>{lis}</ul>);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      const k = key();
      blocks.push(<blockquote key={k}>{il(q.join(" "), k)}</blockquote>);
      continue;
    }
    if (!line.trim() || /^\s*([-*_])\1{2,}\s*$/.test(line)) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(\s*```|#{1,6}\s|\s*\||\s*([-*+]|\d+[.)])\s+|\s*>)/.test(lines[i])) para.push(lines[i++].trim());
    const k = key();
    blocks.push(<p key={k}>{il(para.join(" "), k)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
