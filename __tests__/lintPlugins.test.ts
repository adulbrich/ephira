import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The rules in scripts/lint/ match code by pattern. One that stops matching,
// after a Biome upgrade say, reports nothing and leaves lint green. This lints
// real files with the repo's own config, because Biome skips plugins for code
// it is piped.

const root = path.resolve(__dirname, "..");
const REQUIRE = "Only assets, such as images and fonts";
const ENV = "Write process.env.NAME in full";

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "lint-plugins-"));
  fs.copyFileSync(
    path.join(root, "biome.jsonc"),
    path.join(folder, "biome.jsonc"),
  );
  fs.cpSync(
    path.join(root, "scripts/lint"),
    path.join(folder, "scripts/lint"),
    {
      recursive: true,
    },
  );
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true });
});

function lint(file: string, code: string) {
  fs.writeFileSync(path.join(folder, file), code);
  const biome = path.join(root, "node_modules/@biomejs/biome/bin/biome");
  const run = spawnSync(
    process.execPath,
    [biome, "lint", "--vcs-enabled=false", file],
    { cwd: folder, encoding: "utf8" },
  );
  return { status: run.status, output: run.stdout + run.stderr };
}

it.each([
  ["a module", REQUIRE, 'export const a = require("./dates");\n'],
  ["a typed module", REQUIRE, 'export const a = require<string>("./b");\n'],
  ["an assignment", REQUIRE, 'import a = require("./b");\nexport { a };\n'],
  ["a built path", REQUIRE, `export const a = require(\`./\${1}.png\`);\n`],
  ["a joined path", REQUIRE, 'export const a = require("./a" + ".png");\n'],
  ["a computed name", ENV, "export const a = (k: string) => process.env[k];\n"],
  ["destructuring", ENV, "const { A } = process.env;\nexport const a = A;\n"],
  ["typed", ENV, "const { A }: any = process.env;\nexport const a = A;\n"],
  [
    "a second one",
    ENV,
    "const b = 1,\n  { A } = process.env;\nexport { A, b };\n",
  ],
  ["a copy", ENV, "const env = process.env;\nexport const a = env.A;\n"],
])("reports %s", (_name, message, code) => {
  for (const file of ["example.ts", "example.tsx"]) {
    const { status, output } = lint(file, code);
    expect(output).toContain(message);
    expect(status).toBe(1);
  }
});

it.each([
  ["an image", 'export const a = require("../assets/images/icon.png");\n'],
  ["a font", 'export const a = require("../assets/fonts/Mono.ttf");\n'],
  ["a name in full", "export const a = process.env.EXPO_OS;\n"],
])("allows %s", (_name, code) => {
  const { status, output } = lint("example.tsx", code);
  expect(output).toContain("Checked 1 file");
  expect(status).toBe(0);
});
