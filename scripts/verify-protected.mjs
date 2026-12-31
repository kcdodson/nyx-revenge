import fs from "node:fs";

const files = fs.readdirSync("dist").sort();
const expected = ["apple-touch-icon.png", "favicon.png", "index.html"];
if (
  JSON.stringify(files) !== JSON.stringify(expected) ||
  !files.every((file) => fs.lstatSync("dist/" + file).isFile())
) {
  console.error("Unexpected deployment output. Refusing to deploy.");
  process.exit(1);
}
const html = fs.readFileSync("dist/index.html", "utf8");
if (!html.includes('id="encrypted-game"') || !html.includes('id="unlock-form"')) {
  console.error("Encrypted password screen is missing. Refusing to deploy.");
  process.exit(1);
}
console.log("Deployment output contains only the encrypted page and site icons.");
