---
name: make-pdf
description: Turns text, notes or a markdown file into a clean PDF document saved in the skill's output folder.
category: documents
tags: [pdf, documents]
test: "Make a PDF titled Test Page with the text: Hello from Omnex."
test-expect: pdf
---
# Make a PDF

## Steps

1. Get the content: the user's text, a file they named (read_file) or the previous skill's result.
2. Pick a short title. Use the user's title if they gave one.
3. Tidy the content into markdown: a title line starting with "# ", headings with "## ", bullets with "- ".
4. Call make_pdf with the title, the markdown and a file name ending in .pdf.
5. Tell the user the PDF's name and that it is in the output folder.

## Rules

- Never drop content the user gave you. Fix only obvious typos.
