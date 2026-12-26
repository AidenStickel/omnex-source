---
name: write-report
description: Writes a short structured report (summary, findings, next steps) from notes, a topic or earlier results.
category: writing
tags: [report, writing]
test: "Write a short report from these notes: sales up 10% in May, two new customers, website slow on Mondays."
test-expect: summary
---
# Write a report

## Steps

1. Collect the input: the user's notes, files they named (read_file) or the result of the previous skill.
2. If the topic needs fresh facts and web search is allowed, use web_search for up to three searches.
3. Write the report with these headings: Summary, Findings, Next steps.
4. Keep the Summary to three sentences. Use bullets for Findings and Next steps.
5. Save it with write_file as report.md and tell the user where it is.

## Rules

- Mark anything you are unsure about with "(check)".
- No filler. Short sentences.
