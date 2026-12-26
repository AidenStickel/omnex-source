---
name: meeting-notes
description: Turns a meeting transcript or rough notes into clean notes with decisions, action items (owner, date) and open questions.
category: work
tags: [meetings, notes]
test: "Make meeting notes: Ana will send the budget by Monday. We agreed to launch in March. Nobody knows who owns the website."
test-expect: action
---
# Meeting notes

## Steps

1. Read the transcript or notes (pasted, or a file via read_file).
2. Write four headings: Summary, Decisions, Action items, Open questions.
3. Action items: one per line as "- Owner: task (due date)". Write "Owner: ?" when nobody was named.
4. Keep the Summary to two sentences.
5. If the user wants it kept, save it with save_note as a note titled with the meeting's topic and date.

## Rules

- Only what was said. Never invent owners or dates.
