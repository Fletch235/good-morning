#!/usr/bin/env node
import { readFile } from "node:fs/promises";

import { loadSupabaseInputs } from "./deploy/lib.mjs";
import { schemaProblem } from "./deploy/schema.mjs";

let envLocalText = null;
try {
  envLocalText = await readFile(new URL("../apps/web/.env.local", import.meta.url), "utf8");
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

const { values, errors } = loadSupabaseInputs({ env: process.env, envLocalText });
const problem = errors.length
  ? errors.join("\n")
  : await schemaProblem({
      fetch: globalThis.fetch,
      supabaseUrl: values.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: values.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });

if (problem) {
  console.error(problem);
  process.exitCode = 1;
} else {
  console.log("All tables and columns from supabase/migrations are present.");
}
