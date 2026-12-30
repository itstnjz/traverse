// scripts/obf.mjs FILE...  Obfuscates already-built, minified JavaScript bundles in place.
// The goal is to make the shipped code hard to read and to hide its strings; it is NOT and cannot be made impossible to
// recover, since the code has to run on the device. The heavy, fragile transforms (control-flow flattening, self-defending,
// debug traps) are deliberately left off: they slow the app and can break it, and the app working matters more.
import fs from "node:fs";
import JO from "javascript-obfuscator";

const OPTS = {
  compact: true,
  target: "browser",
  identifierNamesGenerator: "mangled-shuffled",
  renameGlobals: false, // the bundle has none that leak; renaming them can break the page's own entry
  stringArray: true,
  stringArrayThreshold: 0.72,
  stringArrayEncoding: ["base64"],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayWrappersCount: 1,
  stringArrayWrappersType: "function",
  simplify: true,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
  disableConsoleOutput: true, // drops console.* so internals are not printed
  // Deliberately OFF — reliability and speed first:
  controlFlowFlattening: false,
  deadCodeInjection: false,
  selfDefending: false,
  debugProtection: false,
};

export function obfuscate(file) {
  const src = fs.readFileSync(file, "utf8");
  const out = JO.obfuscate(src, OPTS).getObfuscatedCode();
  fs.writeFileSync(file, out);
  return { from: src.length, to: out.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const f of process.argv.slice(2)) {
    const r = obfuscate(f);
    console.log("obf", f, Math.round(r.from / 1024) + "→" + Math.round(r.to / 1024) + " KB");
  }
}
