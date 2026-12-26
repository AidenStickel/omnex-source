---
name: code-review-checklist
description: Reviews a code file or diff against a short checklist (bugs, names, errors, tests, security) and lists fixes.
category: coding
tags: [code, review]
test: "Review this code: function add(a, b) { return a - b }"
test-expect: bug
---
# Code review checklist

## Steps

1. Read the code: pasted code, or a file the user named (read_file).
2. Check each item and note problems with line numbers:
   - Bugs: wrong logic, off-by-one, missing cases.
   - Names: clear names for functions and variables.
   - Errors: are errors handled?
   - Tests: is the change tested?
   - Security: secrets, unsafe input, injection.
3. Write a list: "Must fix", "Should fix", "Nice to have". Each line names the problem and the fix.
4. End with one line: "Verdict: ready" or "Verdict: needs changes".

## Rules

- Quote the exact line you mean. Don't rewrite the whole file.
