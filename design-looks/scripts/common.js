// Shared content and helpers for the Omnex design-look mockups.
// Deterministic: no network calls except optional Google Fonts loaded by the browser.
'use strict';

const C = {
  nav: ['Overview', 'AI Chat', 'Projects', 'Automation', 'Local Models', 'Connections', 'Analytics', 'Settings', "What's New"],
  icons: ['◈', '✦', '▤', '⟳', '⬢', '⇄', '▥', '⚙', '✸'],
  convos: [
    { t: 'Q3 release plan', s: 'Claude Opus 5.5', time: 'now', active: true },
    { t: 'SQL tuning: split view', s: 'Claude vs Llama 3.3', time: '1h' },
    { t: 'Ollama GPU memory', s: 'llama3.3:70b · local', time: '3h' },
    { t: 'Onboarding email draft', s: 'ChatGPT · GPT-5', time: 'Yesterday' },
    { t: 'Refactor auth module', s: 'Claude Opus 5.5', time: 'Mon' },
    { t: 'Weekly analytics digest', s: 'LM Studio · Qwen3', time: 'Sun' },
  ],
  user1: 'Summarize the Q3 release plan',
  intro: 'Here is the Q3 release plan in three points:',
  bullets: [
    ['Split view, v0.9 (Aug 14):', 'two chats side by side across any pair of models.'],
    ['Local Models:', 'one-click Ollama and LM Studio pulls, with GPU memory hints.'],
    ['Automation beta:', 'opens to 500 users in September. Analytics lands in v1.0.'],
  ],
  user2: 'Which item carries the most risk?',
  reply2: 'The Automation beta. It depends on the new job scheduler, which is still in review. Plan a two-week buffer before the September opening.',
  model: 'Claude Opus 5.5',
  provider: 'Anthropic · Cloud',
  placeholder: 'Message Claude Opus 5.5…',
  meta: '1,284 tokens · 2.1 s',
};

const LOGO = '../assets/omnex-logo.png';

function hex(stroke, size = 28, sw = 11, fill = 'none') {
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="flex:none"><polygon points="50,7 87,28.5 87,71.5 50,93 13,71.5 13,28.5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;
}

function bullets(cls = '') {
  return `<ul class="${cls}">${C.bullets.map(b => `<li><span><b>${b[0]}</b> ${b[1]}</span></li>`).join('')}</ul>`;
}

function fonts(families) {
  if (!families) return '';
  return `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?${families}&display=swap" rel="stylesheet">`;
}

function page(title, fontQuery, css, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
${fonts(fontQuery)}
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1440px;height:900px;overflow:hidden}
ul{list-style:none}
${css}
</style></head><body>
${body}
</body></html>`;
}

module.exports = { C, LOGO, hex, bullets, page };
