// Stops a Nexus page or changelog that mentions a paid service (the owner's rule, 2026-12-17: nothing about one
// anywhere on Nexus Mods, which removed both of EDGEanim's pages). A feature that needs such a service is left off the
// page whole, since naming the feature without saying what it needs would mislead.
// It reads words only: look at every picture on the page by eye too (REDcode had two with the Keys view open, 2026-12-17).
// This is the one list for every Edgemodders repo: copy the file, and ask for a new word here.
//   node tools/nexus-words.mjs <file> [<file> ...]
import { readFileSync } from "node:fs";

const words = [
  /\b(uthana|elevenlabs|eleven labs|openai|chatgpt|tripo|gemini|meshy|stability ai|midjourney)\b/i,
  /\b(claude|anthropic|copilot|redagent|edgechat)\b/i,
  /\b(paid|pricing|subscription|free tier|credits? (per|on|with|from)|spends?|charges? (you|about|only|per))\b/i,
  /[$€£]\s?\d/,
  /\b(api|ai|service|own|your|voice|uthana) keys?\b/i,
  /\bAI (text|image|voice|motion|3D|language)?[- ]?(to-\w+ )?service/i,
  /\b(voice|motion|image|3D|text-to-\w+) services?\b/i,
  /\bEDGEanim\b/i,
];
let bad = 0;
for (const file of process.argv.slice(2)) {
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
    for (const w of words) {
      const m = w.exec(line);
      if (!m) continue;
      bad++;
      console.error(`${file}:${i + 1}: "${m[0]}" in: ${line.slice(Math.max(0, m.index - 50), m.index + 60).trim()}`);
    }
  });
}
if (bad) {
  console.error(`\nNothing on Nexus mentions a paid service or EDGEanim: take ${bad === 1 ? "it" : "them"} out.`);
  process.exit(1);
}
console.log(`Nexus words: nothing about a paid service in ${process.argv.length - 2} file(s)`);
