// Renders guide.html to docs/Omnex_Usage_Meter_Accuracy_Guide.pdf. Run: node pdf.cjs (with Playwright on NODE_PATH)
const { chromium } = require("playwright");
const path = require("path");
const { pathToFileURL } = require("url");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const p = await b.newPage();
  await p.goto(pathToFileURL(path.join(__dirname, "guide.html")).href);
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: path.join(__dirname, "..", "Omnex_Usage_Meter_Accuracy_Guide.pdf"), format: "Letter", printBackground: true, margin: { top: "0.7in", bottom: "0.7in", left: "0.75in", right: "0.75in" } });
  await b.close();
  console.log("pdf written");
})();
