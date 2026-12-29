import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderBashIconMap, renderLuaIconMap } from "../build.js";
import { parseMapping, validateMappingName } from "../validate.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("mapping file names are restricted to safe icon names", () => {
  assert.equal(validateMappingName(":safari:"), null);
  assert.equal(validateMappingName(":b2:"), null);

  for (const name of [
    ":safari",
    "safari",
    ":foo$bar:",
    ":foo`bar:",
    ":foo\\bar:",
    ":foo\"bar:",
    ":foo|bar:",
    ":foo\nbar:",
    ":foo;id:",
    ":foo/bar:",
  ]) {
    assert.notEqual(validateMappingName(name), null, `expected ${JSON.stringify(name)} to be rejected`);
  }
});

test("mapping entries allow quoted literals and outside wildcards only", () => {
  const valid = parseMapping('"Live" | "Adobe Bridge"* | "音乐"');
  assert.deepEqual(valid.errors, []);
  assert.deepEqual(valid.entries, [
    { name: "Live", wildcard: false },
    { name: "Adobe Bridge", wildcard: true },
    { name: "音乐", wildcard: false },
  ]);

  for (const content of [
    "",
    "Unquoted",
    '"App" |',
    '"App*"',
    '"App$(touch /tmp/pwned)"',
    '"App`id`"',
    '"App\\"',
    '"App[0]"',
    '"App]]"',
    '"App\nName"',
    '"App | Name"',
    '"App\u0000"',
  ]) {
    const result = parseMapping(content);
    assert.ok(
      result.errors.length > 0,
      `expected ${JSON.stringify(content)} to be rejected`
    );
  }
});

test("every mapping currently in the repo passes validation", () => {
  const mappingsDir = path.join(repoRoot, "mappings");
  for (const file of fs.readdirSync(mappingsDir).filter((f) => f !== ".DS_Store")) {
    assert.equal(validateMappingName(file), null, `invalid mapping file name: ${file}`);
    const { entries, errors } = parseMapping(
      fs.readFileSync(path.join(mappingsDir, file), "utf8")
    );
    assert.deepEqual(errors, [], `invalid mapping content: ${file}`);
    assert.ok(entries.length > 0, `empty mapping: ${file}`);
  }
});

test("generated bash escapes untrusted mapping values", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "icon-map-bash-"));
  const marker = path.join(tmp, "pwned");
  const iconName = `:evil:$(touch ${marker})`;
  const appName = `App$(touch ${marker})\`id\`"\\']]`;
  const rendered = renderBashIconMap([
    {
      iconName,
      entries: [
        { name: appName, wildcard: false },
        { name: "Wild", wildcard: true },
      ],
    },
  ]);

  const script = `${rendered}\n__icon_map "$1"\nprintf '%s' "$icon_result"`;
  const run = (input) =>
    execFileSync("bash", ["-c", script, "--", input], { encoding: "utf8" });

  assert.equal(run(appName), iconName);
  assert.equal(run("Wildcard App"), iconName);
  assert.equal(run("unmatched"), ":default:");
  assert.equal(fs.existsSync(marker), false, "command injection executed");
});

test("generated Lua uses escaped quoted strings instead of long brackets", () => {
  const lua = renderLuaIconMap([
    {
      iconName: ':evil:"\\',
      entries: [
        { name: 'a"b\\c]]', wildcard: false },
        { name: "Safari", wildcard: false },
      ],
    },
  ]);

  const key = '"a\\"b\\\\c]]"';
  const value = '":evil:\\"\\\\"';
  assert.ok(lua.includes(`\t[${key}] = ${value},`));
  assert.ok(!lua.includes("[["));
});
