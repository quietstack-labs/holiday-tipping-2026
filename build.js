// Regenerates the static (crawlable) guideline table in site/index.html from site/tipping.js.
// Run: node build.js        Check only: node build.js --check
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const T = require("./site/tipping.js");

const file = path.join(__dirname, "site", "index.html");
const START = "<!-- GUIDE:START -->", END = "<!-- GUIDE:END -->";

function render(html) {
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error("guide markers missing in index.html");
  return html.slice(0, a + START.length) + "\n" + T.guideTableHTML() + "\n" + html.slice(b);
}

if (require.main === module) {
  const html = fs.readFileSync(file, "utf8");
  const out = render(html);
  if (process.argv.includes("--check")) {
    if (out !== html) { console.error("index.html guide table is stale: run node build.js"); process.exit(1); }
    console.log("guide table up to date");
  } else {
    fs.writeFileSync(file, out);
    console.log("guide table written");
  }
}
module.exports = { render };
