import assert from "node:assert/strict";
import { build } from "esbuild";
import { test } from "node:test";
const code = await build({
  entryPoints: ["ui/store.ts"],
  bundle: true,
  format: "esm",
  write: false,
  platform: "browser",
  mainFields: ["module", "main"],
});
const { merge, decode, cloneEdit } = await import(
  "data:text/javascript;base64," +
    Buffer.from(code.outputFiles[0].text).toString("base64")
);
const doc = (text) => ({ path: "/fixture/opencode.jsonc", text });
test("settings preserve comments, trailing commas and concurrent changes", () => {
  const original = doc(
      '{\n  // owner\n  "username": "old",\n  "shell": "zsh",\n}',
    ),
    base = decode(original);
  const latest = doc(original.text.replace("zsh", "fish"));
  const text = merge(base, { ...base, username: "new" }, latest, true);
  assert.match(text, /\/\/ owner/);
  assert.deepEqual(decode(doc(text)), { username: "new", shell: "fish" });
});
test("overlapping edits and removed parents conflict", () => {
  const base = { agents: { plan: { mode: "primary" } } },
    draft = cloneEdit(base, ["agents", "plan", "mode"], "all");
  for (const latest of [{ agents: { plan: { mode: "subagent" } } }, {}])
    assert.throws(
      () => merge(base, draft, doc(JSON.stringify(latest)), true),
      /Conflict/,
    );
});
test("invalid input and schema failures do not produce output", () => {
  assert.throws(() => decode(doc('{"shell": }')), /Invalid/);
  assert.throws(() => merge({}, { shell: false }, doc(null), true), /shell/);
});
test("a provider ID can be an ordinary JavaScript property name", () => {
  const draft = cloneEdit({}, ["providers", "constructor"], { name: "Local" });
  assert.deepEqual(decode(doc(merge({}, draft, doc(null), true))), draft);
});
