import Ajv from "ajv/dist/2020.js";
import standalone from "ajv/dist/standalone/index.js";
import { readFileSync, writeFileSync } from "node:fs";
const schema = JSON.parse(
  readFileSync(new URL("../ui/schema.json", import.meta.url)),
);
const ajv = new Ajv({
  strict: false,
  validateFormats: false,
  code: { source: true },
});
ajv.addSchema(schema, "opencode");
const entries = Object.fromEntries(
  Object.keys(schema.properties).map((key, i) => [
    "field" + i,
    "opencode#/properties/" + key,
  ]),
);
writeFileSync(
  new URL("../ui/validation.cjs", import.meta.url),
  standalone(ajv, entries),
);

import { build } from "esbuild";
import { unlinkSync } from "node:fs";
await build({
  stdin: {
    contents:
      "import * as checks from './ui/validation.cjs'; export default [" +
      Object.keys(entries)
        .map((k) => "checks." + k)
        .join(",") +
      "]",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  outfile: "ui/validation.js",
  minify: true,
});
unlinkSync(new URL("../ui/validation.cjs", import.meta.url));
