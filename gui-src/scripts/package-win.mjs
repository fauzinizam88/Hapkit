// Packages the built app (dist/) as a Windows program: dist-exe/HapticForceEngine-win32-x64/HapticForceEngine.exe
// Run with: npm run package-win   (after npm run build; or npm run dist-win for both)
//
// Kept in a script rather than package.json: npm runs scripts through cmd.exe on
// Windows, which strips the "^" from the ignore patterns below.
import { packager } from "@electron/packager";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// The app only needs main.js, package.json and the built dist/ at runtime;
// everything else (sources, tests, node_modules: the UI is already bundled) stays out.
const ignore = [
  /^\/node_modules/, /^\/src/, /^\/e2e/, /^\/scripts/, /^\/test-results/, /^\/playwright-report/,
  /^\/dist-exe/, /^\/assets/, /^\/index\.html$/, /^\/vite\.config\.ts$/, /^\/playwright\.config\.ts$/,
  /^\/tsconfig\.json$/, /^\/README\.md$/, /^\/metadata\.json$/, /^\/bun\.lock$/, /^\/\.env/, /^\/\.gitignore$/,
  /^\/package-lock\.json$/,
];

const paths = await packager({
  dir: ".",
  name: "HapticForceEngine",
  platform: "win32",
  arch: "x64",
  out: "dist-exe",
  overwrite: true,
  asar: true,
  appVersion: version,
  appCopyright: "USM School of Mechanical Engineering",
  win32metadata: {
    CompanyName: "USM School of Mechanical Engineering",
    ProductName: "Haptic Force Engine",
    FileDescription: "Haptic Force Engine",
  },
  ignore,
});
console.log(`Packaged ${version}: ${paths.join(", ")}`);
