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

function lint(code: string): string {
  fs.writeFileSync(path.join(folder, "example.ts"), code);
  const biome = path.join(root, "node_modules/@biomejs/biome/bin/biome");
  const run = spawnSync(
    process.execPath,
    [biome, "lint", "--vcs-enabled=false", "example.ts"],
    { cwd: folder, encoding: "utf8" },
  );
  const output = run.stdout + run.stderr;
  // Or a Biome that could not start would pass for one with nothing to report.
  expect(output).toContain("Checked 1 file");
  return output;
}

it.each([
  ["a module", REQUIRE, 'export const a = require("./dates");\n'],
  ["a computed name", ENV, "export const a = (k: string) => process.env[k];\n"],
  ["destructuring", ENV, "const { A } = process.env;\nexport const a = A;\n"],
])("reports %s", (_name, message, code) => {
  expect(lint(code)).toContain(message);
});

it.each([
  ["an asset", 'export const a = require("../assets/images/icon.png");\n'],
  ["a name in full", "export const a = process.env.EXPO_OS;\n"],
])("allows %s", (_name, code) => {
  expect(lint(code)).toContain("Checked 1 file");
  expect(lint(code)).not.toMatch(/example\.ts:\d+:\d+ plugin/);
});
