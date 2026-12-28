import { test } from "node:test";
import assert from "node:assert/strict";

import {
  assertAllowedKey,
  decideDeploy,
  loadSupabaseInputs,
  mergeRedirects,
  planEnv,
  planProjectSettings,
  planSupabaseAuth,
  productionEnvChanged,
  productionUrlCandidates,
  stripJsonComments,
  supabaseProjectRef,
  validateAnonKey,
  vercelDataDirCandidates,
} from "./lib.mjs";
import { ANON_KEY, SERVICE_ROLE_KEY, SUPABASE_URL } from "./fixtures.mjs";

const desired = { NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY };

test("loadSupabaseInputs: missing values name the key and where to get it", () => {
  const { errors } = loadSupabaseInputs({ env: {}, envLocalText: null });
  assert.equal(errors.length, 2);
  assert.match(errors[0], /NEXT_PUBLIC_SUPABASE_URL is missing/);
  assert.match(errors[1], /NEXT_PUBLIC_SUPABASE_ANON_KEY is missing/);
  for (const e of errors) assert.match(e, /Supabase → Project Settings → API/);
});

test("loadSupabaseInputs: .env.example placeholders count as missing", () => {
  const envLocalText =
    "NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key\n";
  const { errors, values } = loadSupabaseInputs({ env: {}, envLocalText });
  assert.deepEqual(values, {});
  assert.equal(errors.length, 2);
  for (const e of errors) assert.match(e, /placeholder.*Supabase → Project Settings → API/);
});

test("loadSupabaseInputs: environment wins over .env.local and other keys are ignored", () => {
  const envLocalText = `NEXT_PUBLIC_SUPABASE_URL=https://other.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}\nSUPABASE_SERVICE_KEY=${SERVICE_ROLE_KEY}\n`;
  const { errors, values } = loadSupabaseInputs({ env: { NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL }, envLocalText });
  assert.deepEqual(errors, []);
  assert.deepEqual(values, desired);
});

test("validateAnonKey rejects service_role and secret keys", () => {
  assert.equal(validateAnonKey(ANON_KEY), null);
  assert.equal(validateAnonKey("sb_publishable_abc123"), null);
  assert.match(validateAnonKey(SERVICE_ROLE_KEY), /service_role/);
  assert.match(validateAnonKey("sb_secret_abc123"), /secret key/);
  assert.match(validateAnonKey("hello"), /doesn't look like/);
  const { errors } = loadSupabaseInputs({
    env: { NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY },
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /service_role/);
});

test("loadSupabaseInputs rejects a URL with a path", () => {
  const { errors } = loadSupabaseInputs({
    env: { NEXT_PUBLIC_SUPABASE_URL: `${SUPABASE_URL}/rest/v1`, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY },
  });
  assert.match(errors[0], /bare https URL/);
});

test("assertAllowedKey only allows the two NEXT_PUBLIC_ Supabase keys", () => {
  assert.doesNotThrow(() => assertAllowedKey("NEXT_PUBLIC_SUPABASE_URL"));
  assert.doesNotThrow(() => assertAllowedKey("NEXT_PUBLIC_SUPABASE_ANON_KEY"));
  assert.throws(() => assertAllowedKey("SUPABASE_SERVICE_ROLE_KEY"), /Refusing to send SUPABASE_SERVICE_ROLE_KEY/);
  assert.throws(() => assertAllowedKey("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), /Refusing/);
});

const v = (id, key, value, target, extra = {}) => ({ id, key, value, type: "encrypted", target, ...extra });

test("planEnv: equal values are skipped", () => {
  const plan = planEnv(
    [v("e1", "NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL, ["production", "preview"]), v("e2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production", "preview"])],
    desired,
  );
  assert.deepEqual(plan.create, []);
  assert.deepEqual(plan.update, []);
  assert.equal(plan.skip.length, 4);
  assert.deepEqual(plan.blockers, []);
});

test("planEnv: changed value is updated; missing preview is created for preview only", () => {
  const plan = planEnv(
    [v("e1", "NEXT_PUBLIC_SUPABASE_URL", "https://old.supabase.co", ["production", "preview"]), v("e2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production"])],
    desired,
  );
  assert.deepEqual(plan.update, [
    { id: "e1", key: "NEXT_PUBLIC_SUPABASE_URL", value: SUPABASE_URL, targets: ["production", "preview"] },
  ]);
  assert.deepEqual(plan.create, [{ key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", target: "preview" }]);
  assert.equal(productionEnvChanged(plan), true);
});

test("planEnv: a multi-target var with one differing target is split", () => {
  const plan = planEnv(
    [
      v("e1", "NEXT_PUBLIC_SUPABASE_URL", "https://old.supabase.co", ["production", "preview", "development"]),
      v("e2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production", "preview"]),
    ],
    desired,
  );
  assert.deepEqual(plan.update, [{ id: "e1", key: "NEXT_PUBLIC_SUPABASE_URL", target: ["development"] }]);
  assert.deepEqual(plan.create, [
    { key: "NEXT_PUBLIC_SUPABASE_URL", target: "production" },
    { key: "NEXT_PUBLIC_SUPABASE_URL", target: "preview" },
  ]);
});

test("planEnv: a differing integration-managed var is a blocker; unrelated keys only warn", () => {
  const plan = planEnv(
    [
      v("i1", "NEXT_PUBLIC_SUPABASE_URL", "https://other.supabase.co", ["production"], { configurationId: "icfg_1" }),
      v("i2", "SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY, ["production"], { configurationId: "icfg_1" }),
    ],
    desired,
  );
  assert.equal(plan.blockers.length, 1);
  assert.match(plan.blockers[0], /NEXT_PUBLIC_SUPABASE_URL \(production\) is managed by an integration/);
  assert.match(plan.warnings.join("\n"), /SUPABASE_SERVICE_ROLE_KEY/);
  assert.ok(plan.update.every((u) => u.id !== "i1" && u.id !== "i2"));
  for (const msg of [...plan.blockers, ...plan.warnings]) {
    assert.ok(!msg.includes(SERVICE_ROLE_KEY) && !msg.includes(SUPABASE_URL), "messages never contain values");
  }
});

test("planEnv: unreadable sensitive vars are left alone unless replaceUnreadable", () => {
  const existing = [
    { id: "s1", key: "NEXT_PUBLIC_SUPABASE_URL", type: "sensitive", target: ["production", "preview"] },
    v("e2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production", "preview"]),
  ];
  const keep = planEnv(existing, desired);
  assert.deepEqual(keep.update, []);
  assert.match(keep.warnings.join("\n"), /can't be read/);
  const replace = planEnv(existing, desired, { replaceUnreadable: true });
  assert.deepEqual(replace.update, [
    { id: "s1", key: "NEXT_PUBLIC_SUPABASE_URL", value: SUPABASE_URL, targets: ["production", "preview"] },
  ]);
});

test("productionEnvChanged: preview-only changes don't need a production rebuild", () => {
  const previewOnly = planEnv(
    [v("e1", "NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL, ["production"]), v("e2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production"])],
    desired,
  );
  assert.equal(previewOnly.create.length, 2);
  assert.equal(productionEnvChanged(previewOnly), false);
  const previewValue = planEnv(
    [
      v("e1", "NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL, ["production"]),
      v("e2", "NEXT_PUBLIC_SUPABASE_URL", "https://old.supabase.co", ["preview"]),
      v("e3", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY, ["production", "preview"]),
    ],
    desired,
  );
  assert.equal(previewValue.update.length, 1);
  assert.equal(productionEnvChanged(previewValue), false);
  assert.equal(productionEnvChanged(planEnv([], desired)), true);
});

test("planProjectSettings: minimal patch and git blockers", () => {
  const ok = {
    name: "good-morning",
    rootDirectory: "apps/web",
    framework: "nextjs",
    nodeVersion: "26.x",
    link: { type: "github", org: "Fletch235", repo: "good-morning", productionBranch: "main" },
  };
  assert.deepEqual(planProjectSettings(ok), { patch: {}, blockers: [] });
  assert.deepEqual(planProjectSettings({ ...ok, nodeVersion: "22.x", rootDirectory: null }).patch, {
    rootDirectory: "apps/web",
    nodeVersion: "26.x",
  });
  assert.match(planProjectSettings({ ...ok, link: undefined }).blockers[0], /not linked/);
  assert.match(planProjectSettings({ ...ok, link: { ...ok.link, productionBranch: "dev" } }).blockers[0], /production branch/);
});

test("decideDeploy: skip, wait and create", () => {
  const sha = "a".repeat(40);
  const ready = { uid: "d1", state: "READY", readySubstate: "PROMOTED", meta: { githubCommitSha: sha }, created: 1 };
  assert.equal(decideDeploy({ deployments: [ready], headSha: sha, envChanged: false }), "skip");
  assert.equal(decideDeploy({ deployments: [ready], headSha: sha, envChanged: true }), "create");
  assert.equal(decideDeploy({ deployments: [ready], headSha: "b".repeat(40), envChanged: false }), "create");
  assert.equal(decideDeploy({ deployments: [], headSha: sha, envChanged: false }), "create");
  const building = { uid: "d2", state: "BUILDING", meta: { githubCommitSha: "b".repeat(40) }, created: 2 };
  assert.equal(decideDeploy({ deployments: [ready, building], headSha: "b".repeat(40), envChanged: false }), "wait:d2");
});

test("decideDeploy: a READY deployment that never got the production domain is not live", () => {
  const sha = "a".repeat(40);
  const deployment = (uid, created, githubCommitSha, readySubstate, checkState) => ({
    uid,
    created,
    state: "READY",
    readySubstate,
    meta: { githubCommitSha },
    checks: { "deployment-alias": { state: checkState } },
  });
  const old = deployment("d1", 1, "b".repeat(40), "PROMOTED", "succeeded");
  for (const checkState of ["pending", "failed"]) {
    const held = deployment("d2", 2, sha, "STAGED", checkState);
    assert.equal(decideDeploy({ deployments: [old, held], headSha: sha, envChanged: false }), "wait:d2");
    assert.equal(decideDeploy({ deployments: [old, held], headSha: sha, envChanged: true }), "create");
    const live = deployment("d3", 3, sha, "PROMOTED", "succeeded");
    assert.equal(decideDeploy({ deployments: [old, held, live], headSha: sha, envChanged: false }), "skip");
  }
});

test("productionUrlCandidates excludes -git- and team-slug aliases", () => {
  const project = {
    name: "good-morning",
    targets: {
      production: {
        alias: ["good-morning-x1y2.vercel.app", "good-morning-team.vercel.app", "good-morning-git-main-team.vercel.app"],
      },
    },
  };
  const domains = [{ name: "good-morning.vercel.app" }, { name: "preview.example.com", gitBranch: "dev" }, { name: "gm.example.com" }];
  assert.deepEqual(productionUrlCandidates(project, domains, "team"), [
    "https://gm.example.com",
    "https://good-morning.vercel.app",
    "https://good-morning-x1y2.vercel.app",
  ]);
});

test("mergeRedirects keeps existing entries without duplicates", () => {
  assert.equal(
    mergeRedirects("http://localhost:3000/**, https://x.example/**", ["http://localhost:3000/**", "https://gm.vercel.app/**"]),
    "http://localhost:3000/**,https://x.example/**,https://gm.vercel.app/**",
  );
  assert.equal(mergeRedirects("", ["a"]), "a");
});

test("planSupabaseAuth returns null when nothing differs", () => {
  const prod = "https://gm.vercel.app";
  const patch = planSupabaseAuth({ site_url: "http://localhost:3000", uri_allow_list: "http://localhost:3000/**" }, prod);
  assert.deepEqual(patch, { site_url: prod, uri_allow_list: "http://localhost:3000/**,https://gm.vercel.app/**" });
  assert.equal(planSupabaseAuth({ site_url: prod, uri_allow_list: patch.uri_allow_list }, prod), null);
});

test("supabaseProjectRef and stripJsonComments", () => {
  assert.equal(supabaseProjectRef(SUPABASE_URL), "abcdefghijkl");
  assert.equal(supabaseProjectRef("https://db.example.com"), null);
  assert.deepEqual(JSON.parse(stripJsonComments('// note\n{\n  // x\n  "token": "t"\n}')), { token: "t" });
});

test("vercelDataDirCandidates matches the Vercel CLI's locations", () => {
  assert.equal(
    vercelDataDirCandidates({ platform: "win32", env: { APPDATA: "C:\\U\\AppData\\Roaming" }, home: "C:\\U" })[0],
    "C:\\U\\AppData\\Roaming\\com.vercel.cli\\Data",
  );
  assert.equal(
    vercelDataDirCandidates({ platform: "darwin", env: {}, home: "/Users/u" })[0],
    "/Users/u/Library/Application Support/com.vercel.cli",
  );
  assert.equal(vercelDataDirCandidates({ platform: "linux", env: {}, home: "/home/u" })[0], "/home/u/.local/share/com.vercel.cli");
  assert.equal(vercelDataDirCandidates({ platform: "linux", env: { XDG_DATA_HOME: "/x" }, home: "/home/u" })[0], "/x/com.vercel.cli");
});
