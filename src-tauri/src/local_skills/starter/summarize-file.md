---
name: summarize-file
description: Summarizes a file or pasted text in five short bullets plus one line on what to do next.
category: writing
tags: [summary, files]
test: "Summarize this text: Omnex is a desktop app that runs AI models on your own PC. It has a chat, a companion, a code page and automation. Everything works offline."
test-expect: Omnex
---
# Summarize a file

## Steps

1. If the user named a file, read it with the read_file tool. If they pasted text, use that.
2. Find the five most important points.
3. Write them as five bullets, each under 20 words.
4. Add one line that starts with "Next:" saying what the reader should do.
5. If the user asked for a file, save the summary with write_file as summary.md.

## Rules

- Use only facts from the text. Never invent numbers or names.
- Keep the user's language.
