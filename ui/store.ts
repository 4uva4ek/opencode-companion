import { invoke } from "@tauri-apps/api/core";
import { parse, modify, applyEdits, type ParseError } from "jsonc-parser";
import checks from "./validation.js";
import schema from "./schema.json";
export type Obj = Record<string, any>;
export interface Document {
  text: string | null;
  path: string;
}
export const sections = schema.properties as Obj;
export const defs = schema.$defs as Obj;
export function validate(key: string, data: unknown) {
  const check = checks[Object.keys(sections).indexOf(key)];
  if (check && !check(data))
    throw Error(
      key +
        " " +
        check.errors?.map((e) => e.instancePath + " " + e.message).join(", "),
    );
}
export function decode(d: Document): Obj {
  const errors: ParseError[] = [];
  const v = parse(d.text?.trim() || "{}", errors, { allowTrailingComma: true });
  if (errors.length || !object(v))
    throw Error("Invalid JSON / JSONC · " + d.path);
  return v;
}
export function object(x: any): x is Obj {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}
export function equal(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  return (
    object(a) &&
    object(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
type Change = { path: string[]; before: any; after: any };
function diff(before: Obj, after: Obj, path: string[] = []): Change[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
    (k) => {
      const p = [...path, k],
        a = before[k],
        b = after[k];
      if (equal(a, b)) return [];
      if (object(a) && object(b)) return diff(a, b, p);
      return [{ path: p, before: a, after: b }];
    },
  );
}
export function merge(base: Obj, draft: Obj, latest: Document, check: boolean) {
  let text = latest.text?.trim() ? latest.text : "{}";
  const current = decode(latest),
    changes = diff(base, draft);
  for (const c of changes) {
    let old: any = base,
      now: any = current;
    for (const key of c.path) {
      if (object(old) && !object(now))
        throw Error("Conflict · " + c.path.join("."));
      old = old?.[key];
      now = now?.[key];
    }
    if (equal(now, c.after)) continue;
    if (!equal(now, c.before)) throw Error("Conflict · " + c.path.join("."));
    const edits = modify(text!, c.path, c.after, {
      formattingOptions: {
        insertSpaces: true,
        tabSize: 2,
        eol: text!.includes("\r\n") ? "\r\n" : "\n",
      },
    });
    text = applyEdits(text!, edits);
  }
  const merged = decode({ ...latest, text });
  if (check)
    for (const key of new Set(changes.map((c) => c.path[0])))
      if (Object.hasOwn(merged, key)) validate(key, merged[key]);
  return text!.endsWith("\n") ? text! : text + "\n";
}
export const load = (kind = "config") => invoke<Document>("document", { kind });
export async function save(kind: string, doc: Document, draft: Obj) {
  const latest = await load(kind);
  if (latest.path !== doc.path) throw Error("Active configuration changed");
  const text = merge(decode(doc), draft, latest, kind === "config");
  return invoke<Document>("save_document", {
    kind,
    expectedPath: latest.path,
    original: latest.text,
    text,
  });
}
export const pretty = (v: any) => JSON.stringify(v, null, 2);
export function cloneEdit(data: Obj, path: string[], value: any): Obj {
  const copy = structuredClone(data);
  let node = copy;
  for (const k of path.slice(0, -1)) {
    if (!Object.hasOwn(node, k))
      Object.defineProperty(node, k, {
        value: {},
        writable: true,
        enumerable: true,
        configurable: true,
      });
    node = node[k];
    if (!object(node)) throw Error("Invalid path · " + k);
  }
  const k = path.at(-1)!;
  if (value === undefined) delete node[k];
  else
    Object.defineProperty(node, k, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  return copy;
}
