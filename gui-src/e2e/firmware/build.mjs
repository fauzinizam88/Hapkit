// Builds the firmware emulator: HapticFirmware.ino + the real AS5600 and
// CytronMotorDriver libraries + harness.cpp, compiled for this PC with Zig.
//
//   node e2e/firmware/build.mjs        -> prints the path of the built executable
//
// Downloads (once, into e2e/firmware/.cache, git-ignored):
//   - AS5600 library 0.6.7 (Rob Tillaart, MIT)
//   - CytronMotorDriver 1.0.1 (Cytron Technologies)
//   - Zig 0.13.0, only if `zig` is not on PATH and $ZIG is not set
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, ".cache");
const FIRMWARE = resolve(HERE, "../../../HapticFirmware/HapticFirmware.ino");

const LIBS = [
  { dir: "AS5600-0.6.7", url: "https://github.com/RobTillaart/AS5600/archive/refs/tags/0.6.7.zip", cpp: "AS5600.cpp" },
  { dir: "CytronMotorDriver-1.0.1", url: "https://github.com/CytronTechnologies/CytronMotorDriver/archive/refs/tags/1.0.1.zip", cpp: "CytronMotorDriver.cpp" },
];
const ZIG = { dir: "zig-windows-x86_64-0.13.0", url: "https://ziglang.org/download/0.13.0/zig-windows-x86_64-0.13.0.zip" };

async function fetchAndUnzip(url, dir) {
  if (existsSync(join(CACHE, dir))) return;
  mkdirSync(CACHE, { recursive: true });
  const zip = join(CACHE, `${dir}.zip`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed ${res.status}: ${url}`);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync("tar", ["-xf", zip, "-C", CACHE]); // bsdtar (Windows 10+, macOS) reads zip
}

async function findZig() {
  if (process.env.ZIG) return process.env.ZIG;
  try { execFileSync("zig", ["version"], { stdio: "ignore" }); return "zig"; } catch {}
  if (process.platform !== "win32") throw new Error("Install Zig 0.13 (https://ziglang.org) or set $ZIG");
  await fetchAndUnzip(ZIG.url, ZIG.dir);
  return join(CACHE, ZIG.dir, "zig.exe");
}

export async function buildFirmwareEmulator() {
  for (const lib of LIBS) await fetchAndUnzip(lib.url, lib.dir);
  const zig = await findZig();
  const exe = join(CACHE, process.platform === "win32" ? "hapkit-firmware.exe" : "hapkit-firmware");
  const sources = [join(HERE, "harness.cpp"), ...LIBS.map((l) => join(CACHE, l.dir, l.cpp))];
  // Rebuild when any input's content changed. (Not file times: a file restored
  // with an older timestamp would leave a stale emulator in place.)
  const hash = createHash("sha256");
  for (const f of [FIRMWARE, join(HERE, "Arduino.h"), join(HERE, "Wire.h"), ...sources]) hash.update(f).update(readFileSync(f));
  const digest = hash.digest("hex");
  const stamp = `${exe}.sha256`;
  if (existsSync(exe) && existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return exe; // up to date

  execFileSync(zig, [
    "c++", "-std=c++17", "-O1", "-w",
    "-I", HERE, ...LIBS.flatMap((l) => ["-I", join(CACHE, l.dir)]),
    ...sources,
    ...(process.platform === "win32" ? ["-lwinmm"] : ["-lpthread"]),
    "-o", exe,
  ], { stdio: "inherit" });
  writeFileSync(stamp, digest);
  return exe;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await buildFirmwareEmulator());
}
