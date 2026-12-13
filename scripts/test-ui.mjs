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
const { merge, decode, cloneEdit, changeProvider, teamMember } = await import(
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
test("renaming a provider preserves variants and updates only exact references", () => {
  const base = {
    providers: { local: { models: { "org/model": {} } } },
    model: "local/org/model",
    agents: {
      a: {
        model: { providerID: "local", model: "org/model", variant: "high" },
      },
      b: { model: "local2/test" },
    },
    commands: {
      review: { template: "local/org/model", model: "local/org/model#high" },
    },
  };
  const next = changeProvider(base, "local", "office", base.providers.local);
  const result = decode(
    doc(merge(base, next, doc(JSON.stringify(base)), true)),
  );
  assert.equal(result.model, "office/org/model");
  assert.deepEqual(result.agents.a.model, {
    providerID: "office",
    model: "org/model",
    variant: "high",
  });
  assert.equal(result.agents.b.model, "local2/test");
  assert.deepEqual(result.commands.review, {
    template: "local/org/model",
    model: "office/org/model#high",
  });
  assert.equal(base.model, "local/org/model");
  const removed = changeProvider(result, "office", undefined, undefined, [
    "org/model",
  ]);
  assert.equal(removed.commands.review.model, undefined);
  assert.equal(removed.agents.a.model, undefined);
  assert.equal(removed.model, undefined);
  assert.deepEqual(removed.providers.office.models, {});
});
test("rebuilding a planner preserves custom options and places role restrictions last", () => {
  const custom = { action: "shell", resource: "git *", effect: "ask" };
  const old = {
    steps: 5,
    model: "local/code",
    permissions: [custom, { action: "task", resource: "old", effect: "allow" }],
  };
  const generated = {
    mode: "primary",
    permissions: [
      { action: "shell", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "deny" },
    ],
  };
  const updated = teamMember(old, generated);
  assert.deepEqual(updated.permissions, [custom, ...generated.permissions]);
  assert.equal(updated.steps, 5);
  assert.equal(updated.model, "local/code");
  assert.deepEqual(teamMember(updated, generated), updated);
});
