import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

import { SCHEMA, schemaProblem } from "./schema.mjs";
import { ANON_KEY, SUPABASE_URL } from "./fixtures.mjs";

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);

async function migratedSchema() {
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  const texts = await Promise.all(files.map((f) => readFile(new URL(f, MIGRATIONS), "utf8")));
  const sql = texts.join("\n").replace(/--.*$/gm, "");
  const tables = {};
  for (const [, table, body] of sql.matchAll(/create table (?:if not exists )?public\.(\w+)\s*\(([\s\S]*?)\n\s*\);/gi)) {
    tables[table] = body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !/^(primary|unique|check|constraint|foreign)\b/i.test(line))
      .map((line) => line.split(/\s+/)[0]);
  }
  for (const [, table, actions] of sql.matchAll(/alter table (?:if exists )?public\.(\w+)\s+([^;]*);/gi)) {
    for (const [, column] of actions.matchAll(/add column (?:if not exists )?(\w+)/gi)) tables[table].push(column);
  }
  return tables;
}

const sorted = (schema) => Object.fromEntries(Object.entries(schema).map(([t, columns]) => [t, [...columns].sort()]));

test("SCHEMA matches the tables and columns in supabase/migrations", async () => {
  assert.deepEqual(sorted(SCHEMA), sorted(await migratedSchema()));
});

const reply = (status, body) => new Response(JSON.stringify(body), { status });
const denied = () => reply(401, { code: "42501", message: "permission denied" });

function check(answer = () => null) {
  return schemaProblem({
    supabaseUrl: SUPABASE_URL,
    anonKey: ANON_KEY,
    fetch: async (url, init = {}) => {
      const u = new URL(url);
      assert.equal(init.method ?? "GET", "GET");
      assert.equal(init.headers?.apikey, ANON_KEY);
      assert.equal(u.searchParams.get("limit"), "0");
      const table = u.pathname.replace("/rest/v1/", "");
      return answer(table, u.searchParams.get("select")) ?? (table === "content_items" ? reply(200, []) : denied());
    },
  });
}

test("a fully migrated database passes, including tables the anon key may not read", async () => {
  assert.equal(await check(), null);
});

test("a missing table is named once", async () => {
  const problem = await check((table) =>
    table === "content_progress" ? reply(404, { code: "PGRST205" }) : null,
  );
  assert.equal(problem.match(/content_progress/g).length, 1, problem);
  assert.match(problem, /table content_progress/);
  assert.match(problem, /supabase\/migrations/);
});

test("a missing column is named, and only that one", async () => {
  const problem = await check((table, column) =>
    table === "neetcode_progress" && column === "review_card" ? reply(400, { code: "42703" }) : null,
  );
  assert.match(problem, /column neetcode_progress\.review_card/);
  assert.doesNotMatch(problem, /leetcode_slug|profiles|content_/);
});

test("a missing column that shares its name with an aggregate is still named", async () => {
  const problem = await check((table, column) => (column === "rank" ? reply(400, { code: "42809" }) : null));
  assert.match(problem, /missing: column content_items\.rank\./);
});

test("an invalid key or a network error is not a pass", async () => {
  const badKey = await check(() => reply(401, { message: "Invalid API key" }));
  assert.match(badKey, /Couldn't verify.*401/);
  const offline = await check(() => {
    throw new TypeError("fetch failed");
  });
  assert.match(offline, /Couldn't verify.*fetch failed/);
  for (const problem of [badKey, offline]) assert.ok(!problem.includes(ANON_KEY), "anon key not in the message");
});
