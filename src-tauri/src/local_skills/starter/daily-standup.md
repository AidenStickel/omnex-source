---
name: daily-standup
description: Writes a daily standup (yesterday, today, blockers) from the user's notes, recent files or memory of the last run.
category: work
tags: [standup, work, daily]
test: "Write my standup. Yesterday I fixed the login bug. Today I write tests. No blockers."
test-expect: today
---
# Daily standup

## Steps

1. Read the skill notes from last time with read_notes, if there are any.
2. Use what the user said. If they said nothing, ask one short question: "What did you do yesterday and what's next?"
3. Write three headings: Yesterday, Today, Blockers. Two or three bullets each. Write "None" if there are no blockers.
4. Save a one-line summary for next time with save_notes.
5. If the user wants it spoken, call speak with the standup.

## Rules

- Keep it under 120 words.
