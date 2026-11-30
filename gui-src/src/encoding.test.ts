/**
 * Guards against mojibake: UTF-8 text that was read as Windows-1252 and saved
 * again (for example by Windows PowerShell 5.1 Get-Content | Set-Content),
 * which turns "±" into "Â±" and "−" into "âˆ’".
 * Run with: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SUSPICIOUS = /Â[ -¿]|â€|âˆ|Ã[\u0080-¿]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "encoding.test.ts") return []; // this file spells out the patterns on purpose
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css|html)$/.test(name) ? [p] : [];
  });
}

test("no mojibake in source files", () => {
  const bad = files(ROOT).flatMap((f) =>
    readFileSync(f, "utf8").split("\n").flatMap((line, i) => (SUSPICIOUS.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 80)}`] : [])),
  );
  assert.deepEqual(bad, [], "Garbled characters found (re-save as UTF-8):\n" + bad.join("\n"));
});
