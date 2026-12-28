import { test } from "node:test";
import assert from "node:assert/strict";

import { ALLOWED_KEYS } from "./lib.mjs";
import { run } from "./run.mjs";
import { ANON_KEY, SERVICE_ROLE_KEY, SUPABASE_URL } from "./fixtures.mjs";

const TEAM_ID = "team_test";
const TEAM_SLUG = "team";
const HEAD_SHA = "c".repeat(40);
const REPO_ROOT = "/repo";
const ENV_LOCAL = `${REPO_ROOT}/apps/web/.env.local`.replaceAll("/", "|");

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * An in-memory Vercel (plus Supabase Management API and production domains).
 * Records every request so tests can count mutations and inspect bodies.
 */
function fakeWorld({
  projects = [],
  deployments = [],
  apiCreatedCheckStatesPerPoll,
  checkRuns = [],
  supabaseAuth = null,
  encryptedList = false,
  authSettings = () => json({ external: { google: true } }),
  rest = () => json({ code: "42501" }, 401),
} = {}) {
  const state = {
    projects: structuredClone(projects),
    deployments: structuredClone(deployments),
    supabaseAuth: structuredClone(supabaseAuth),
    publicHosts: new Set(),
    requests: [],
    nextId: 1,
  };
  for (const p of state.projects) {
    p.envs ??= [];
    for (const a of p.targets?.production?.alias ?? []) if (!a.includes(TEAM_SLUG)) state.publicHosts.add(a);
  }
  const findProject = (idOrName) => state.projects.find((p) => p.id === idOrName || p.name === idOrName);
  const publicProject = ({ envs, ...rest }) => structuredClone(rest);
  const hasNoChecks = (d) => !d.checkStatesPerPoll;
  const isPromoted = (d) => d.readyState === "READY" && (hasNoChecks(d) || d.checkStatesPerPoll[0] === "succeeded");
  const advanceToNextCheckStateOrKeepLast = (d) => {
    if (d.checkStatesPerPoll.length > 1) d.checkStatesPerPoll.shift();
  };
  const releaseFields = (d) => ({
    ...(d.readyState === "READY" && { readySubstate: isPromoted(d) ? "PROMOTED" : "STAGED" }),
    ...(d.checkStatesPerPoll && { checks: { "deployment-alias": { state: d.checkStatesPerPoll[0] } } }),
  });

  async function fetch(url, init = {}) {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    const u = new URL(url);
    state.requests.push({ method, host: u.host, path: u.pathname, body });

    if (u.host === "api.supabase.com") {
      if (method === "GET") return json(state.supabaseAuth);
      Object.assign(state.supabaseAuth, body);
      return json(state.supabaseAuth);
    }
    if (u.pathname === "/auth/v1/settings") {
      assert.equal(init.headers?.apikey, ANON_KEY);
      return authSettings();
    }
    if (u.pathname.startsWith("/rest/v1/")) {
      assert.equal(init.headers?.apikey, ANON_KEY);
      return rest(u.pathname.slice("/rest/v1/".length));
    }
    if (u.host !== "api.vercel.com") {
      // A production domain: public ones answer 200, everything else is SSO-gated.
      return new Response("", { status: state.publicHosts.has(u.host) ? 200 : 302 });
    }

    assert.equal(u.searchParams.get("teamId"), TEAM_ID, `teamId on ${method} ${u.pathname}`);
    const seg = u.pathname.split("/").filter(Boolean);
    const route = `${method} /${seg[0]}/${seg[1]}`;

    if (route === "GET /v2/teams") return json({ id: TEAM_ID, slug: TEAM_SLUG });
    if (method === "GET" && seg[1] === "projects" && seg.length === 2) {
      const repoUrl = u.searchParams.get("repoUrl");
      return json({
        projects: state.projects
          .filter((p) => p.link && `https://github.com/${p.link.org}/${p.link.repo}` === repoUrl)
          .map(publicProject),
      });
    }
    if (method === "POST" && seg[0] === "v11" && seg[1] === "projects") {
      const p = {
        id: `prj_${state.nextId++}`,
        name: body.name,
        framework: body.framework,
        rootDirectory: body.rootDirectory,
        nodeVersion: "22.x",
        link: { type: "github", org: "Fletch235", repo: "good-morning", repoId: 4242, productionBranch: "main" },
        targets: {},
        envs: [],
      };
      state.projects.push(p);
      return json(publicProject(p));
    }
    if (seg[1] === "projects") {
      const p = findProject(decodeURIComponent(seg[2]));
      if (!p) return json({ error: { code: "not_found", message: "Project not found" } }, 404);
      if (seg.length === 3 && method === "GET") return json(publicProject(p));
      if (seg.length === 3 && method === "PATCH") {
        Object.assign(p, body);
        return json(publicProject(p));
      }
      if (seg[3] === "domains") return json({ domains: [] });
      if (seg[3] === "env" && method === "GET" && seg[4]) {
        assert.equal(seg[0], "v1");
        return json({ ...p.envs.find((x) => x.id === seg[4]), decrypted: true });
      }
      if (seg[3] === "env" && method === "GET") {
        // encryptedList mimics a list response that doesn't decrypt values.
        const envs = structuredClone(p.envs).map((e) =>
          encryptedList && e.type === "encrypted" ? { ...e, value: `enc:${e.id}`, decrypted: false } : e,
        );
        return json({ envs });
      }
      if (seg[3] === "env" && method === "POST") {
        const e = { id: `env_${state.nextId++}`, type: body.type, key: body.key, value: body.value, target: body.target };
        p.envs.push(e);
        return json({ created: e });
      }
      if (seg[3] === "env" && method === "PATCH") {
        const e = p.envs.find((x) => x.id === seg[4]);
        Object.assign(e, body);
        return json(e);
      }
    }
    if (route === "GET /v6/deployments") {
      return json({
        deployments: state.deployments
          .filter((d) => d.projectId === u.searchParams.get("projectId"))
          .map((d) => ({ uid: d.id, state: d.readyState, meta: { githubCommitSha: d.sha }, created: d.created, ...releaseFields(d) })),
      });
    }
    if (route === "POST /v13/deployments") {
      const p = findProject(body.project);
      assert.equal(body.target, "production");
      assert.equal(body.gitSource.ref, "main");
      assert.equal(body.gitSource.repoId, p.link.repoId);
      const d = { id: `dpl_${state.nextId++}`, projectId: p.id, readyState: "BUILDING", sha: body.gitSource.sha, created: state.nextId };
      if (apiCreatedCheckStatesPerPoll) d.checkStatesPerPoll = [...apiCreatedCheckStatesPerPoll];
      state.deployments.push(d);
      return json({ id: d.id, readyState: d.readyState });
    }
    if (route === "GET /v2/deployments" && seg[3] === "check-runs") return json({ runs: checkRuns });
    if (route === "GET /v13/deployments") {
      const d = state.deployments.find((x) => x.id === seg[2]);
      if (d.readyState === "BUILDING") {
        d.readyState = "READY"; // ready on the second poll
        return json({ id: d.id, readyState: "BUILDING" });
      }
      if (!isPromoted(d)) {
        const held = { id: d.id, readyState: d.readyState, ...releaseFields(d) };
        advanceToNextCheckStateOrKeepLast(d);
        return json(held);
      }
      const p = findProject(d.projectId);
      const aliases = [`${p.name}-x1y2.vercel.app`, `${p.name}-${TEAM_SLUG}.vercel.app`, `${p.name}-git-main-${TEAM_SLUG}.vercel.app`];
      p.targets = { production: { id: d.id, alias: aliases } };
      state.publicHosts.add(aliases[0]);
      return json({ id: d.id, readyState: d.readyState, alias: aliases, ...releaseFields(d) });
    }
    throw new Error(`fake Vercel: unhandled ${method} ${u.pathname}`);
  }

  return { state, fetch };
}

function fakeFs(files = {}) {
  const store = new Map(Object.entries(files));
  return {
    store,
    readFile: async (p) => store.get(p.replaceAll("\\", "|").replaceAll("/", "|")) ?? null,
    writeFile: async (p, text) => void store.set(p.replaceAll("\\", "|").replaceAll("/", "|"), text),
  };
}

const goodEnvLocal = `NEXT_PUBLIC_SUPABASE_URL=${SUPABASE_URL}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}\n`;

async function runWith(world, fs, { env = {}, argv = [] } = {}) {
  const lines = [];
  const before = world.state.requests.length;
  const code = await run({
    fetch: world.fetch,
    env,
    argv,
    readFile: fs.readFile,
    writeFile: fs.writeFile,
    gitHeadSha: async () => HEAD_SHA,
    resolveVercelAuth: async () => ({ token: "test-token", currentTeam: TEAM_ID }),
    sleep: async () => {},
    log: (m) => lines.push(m),
    repoRoot: REPO_ROOT,
  });
  const requests = world.state.requests.slice(before);
  return {
    code,
    out: lines.join("\n"),
    requests,
    mutations: requests.filter((r) => r.method !== "GET"),
  };
}

function assertOnlyAllowedEnvWrites(requests) {
  for (const r of requests) {
    if (r.host === "api.vercel.com" && r.path.includes("/env") && r.method !== "GET") {
      if (r.body.key !== undefined) assert.ok(ALLOWED_KEYS.includes(r.body.key), `unexpected env key ${r.body.key}`);
      assert.ok(!JSON.stringify(r.body).includes(SERVICE_ROLE_KEY), "service_role value never sent");
    }
  }
}

function assertNoSecretsLogged(out) {
  assert.ok(!out.includes(ANON_KEY), "anon key not logged");
  assert.ok(!out.includes(SERVICE_ROLE_KEY), "service_role key not logged");
  assert.ok(!out.includes("test-token"), "token not logged");
}

test("fresh account: creates, configures and deploys; second run changes nothing", async () => {
  const world = fakeWorld();
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });

  const first = await runWith(world, fs);
  assert.equal(first.code, 0, first.out);
  const vercelMutations = first.mutations.filter((r) => r.host === "api.vercel.com");
  const created = vercelMutations.find((r) => r.method === "POST" && r.path === "/v11/projects");
  assert.deepEqual(created.body, {
    name: "good-morning",
    framework: "nextjs",
    rootDirectory: "apps/web",
    gitRepository: { type: "github", repo: "Fletch235/good-morning" },
  });
  const project = world.state.projects[0];
  assert.equal(project.nodeVersion, "26.x");
  assert.equal(project.rootDirectory, "apps/web");
  assert.equal(project.framework, "nextjs");
  const envPosts = vercelMutations.filter((r) => r.method === "POST" && r.path.endsWith("/env"));
  assert.deepEqual(
    envPosts.map((r) => `${r.body.key}:${r.body.target.join(",")}`).sort(),
    [
      "NEXT_PUBLIC_SUPABASE_ANON_KEY:preview",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY:production",
      "NEXT_PUBLIC_SUPABASE_URL:preview",
      "NEXT_PUBLIC_SUPABASE_URL:production",
    ],
  );
  assert.equal(vercelMutations.filter((r) => r.path === "/v13/deployments").length, 1);
  assert.equal(world.state.deployments[0].readyState, "READY");
  const smoke = first.requests.filter((r) => r.host === "good-morning-x1y2.vercel.app").map((r) => r.path);
  for (const p of ["/", "/login", "/auth/error"]) assert.ok(smoke.includes(p), `smoke-tested ${p}`);
  assert.match(first.out, /Production URL: https:\/\/good-morning-x1y2\.vercel\.app/);
  assert.match(first.out, /Supabase Redirect URLs.*http:\/\/localhost:3000\/\*\*, https:\/\/good-morning-x1y2\.vercel\.app\/\*\*/);
  assert.ok(fs.store.get("|repo|.vercel|project.json").includes(project.id));
  assert.ok(first.requests.some((r) => r.host === new URL(SUPABASE_URL).host && r.path === "/auth/v1/settings"));
  assert.match(first.out, /Google sign-in is enabled/);
  assertOnlyAllowedEnvWrites(first.requests);
  assertNoSecretsLogged(first.out);

  const second = await runWith(world, fs);
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(second.mutations, []);
  assert.match(second.out, /Smoke test passed/);
  assert.match(second.out, /No changes made\./);
  assert.equal(world.state.deployments.length, 1);
});

test("missing anon key stops before any network call", async () => {
  const world = fakeWorld();
  const fs = fakeFs({ [ENV_LOCAL]: `NEXT_PUBLIC_SUPABASE_URL=${SUPABASE_URL}\n` });
  const res = await runWith(world, fs);
  assert.equal(res.code, 1);
  assert.equal(world.state.requests.length, 0);
  assert.match(res.out, /NEXT_PUBLIC_SUPABASE_ANON_KEY is missing/);
  assert.match(res.out, /Supabase → Project Settings → API/);
  assert.ok(!fs.store.has("|repo|.vercel|project.json"));
});

test("a service_role key in place of the anon key is refused before any network call", async () => {
  const world = fakeWorld();
  const fs = fakeFs({ [ENV_LOCAL]: `NEXT_PUBLIC_SUPABASE_URL=${SUPABASE_URL}\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${SERVICE_ROLE_KEY}\n` });
  const res = await runWith(world, fs);
  assert.equal(res.code, 1);
  assert.equal(world.state.requests.length, 0);
  assert.match(res.out, /service_role/);
  assertNoSecretsLogged(res.out);
});

const integrationVar = (id, key, value) => ({ id, key, value, type: "encrypted", target: ["production"], configurationId: "icfg_supabase" });

function integrationProject(urlValue = SUPABASE_URL) {
  return {
    id: "prj_existing",
    name: "good-morning",
    framework: "nextjs",
    rootDirectory: "apps/web",
    nodeVersion: "26.x",
    link: { type: "github", org: "Fletch235", repo: "good-morning", repoId: 4242, productionBranch: "main" },
    targets: {},
    envs: [
      integrationVar("i1", "NEXT_PUBLIC_SUPABASE_URL", urlValue),
      integrationVar("i2", "NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY),
      integrationVar("i3", "SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY),
      integrationVar("i4", "POSTGRES_PASSWORD", "pg-secret"),
    ],
  };
}

test("integration-managed vars are never modified or re-sent", async () => {
  const world = fakeWorld({ projects: [integrationProject()] });
  const seeded = structuredClone(world.state.projects[0].envs);
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });

  const res = await runWith(world, fs);
  assert.equal(res.code, 0, res.out);
  const envWrites = res.mutations.filter((r) => r.path.includes("/env"));
  assert.ok(envWrites.every((r) => r.method === "POST"), "no PATCH of existing (integration) vars");
  assert.deepEqual(envWrites.map((r) => `${r.body.key}:${r.body.target}`).sort(), [
    "NEXT_PUBLIC_SUPABASE_ANON_KEY:preview",
    "NEXT_PUBLIC_SUPABASE_URL:preview",
  ]);
  assert.deepEqual(world.state.projects[0].envs.slice(0, 4), seeded);
  assert.match(res.out, /does not manage and will not touch: POSTGRES_PASSWORD, SUPABASE_SERVICE_ROLE_KEY/);
  assertOnlyAllowedEnvWrites(res.requests);
  assertNoSecretsLogged(res.out);
});

test("a differing integration-managed var stops the run with no changes", async () => {
  const world = fakeWorld({ projects: [integrationProject("https://zzzzzzzzzzzz.supabase.co")] });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 1);
  assert.deepEqual(res.mutations, []);
  assert.match(res.out, /managed by an integration/);
});

test("another project already linked to the repo stops the run with no changes", async () => {
  const web = { ...integrationProject(), id: "prj_web", name: "web" };
  const world = fakeWorld({ projects: [web] });
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });
  const res = await runWith(world, fs);
  assert.equal(res.code, 1);
  assert.deepEqual(res.mutations, []);
  assert.match(res.out, /"web" is already linked to Fletch235\/good-morning/);
  assert.match(res.out, /VERCEL_PROJECT=web/);
  assert.equal(world.state.projects.length, 1);

  const adopted = await runWith(world, fs, { env: { VERCEL_PROJECT: "web" }, argv: ["--dry-run"] });
  assert.equal(adopted.code, 0, adopted.out);
  assert.deepEqual(adopted.mutations, []);
  assert.match(adopted.out, /Dry run: nothing was changed/);
});

test("SUPABASE_ACCESS_TOKEN: auth URLs are patched once, then left alone", async () => {
  const world = fakeWorld({
    supabaseAuth: { site_url: "http://localhost:3000", uri_allow_list: "http://localhost:3000/**,https://keep.example/**" },
  });
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });
  const env = { SUPABASE_ACCESS_TOKEN: "sbp_test" };

  const first = await runWith(world, fs, { env });
  assert.equal(first.code, 0, first.out);
  const patches = first.mutations.filter((r) => r.host === "api.supabase.com");
  assert.equal(patches.length, 1);
  assert.equal(patches[0].path, "/v1/projects/abcdefghijkl/config/auth");
  assert.deepEqual(world.state.supabaseAuth, {
    site_url: "https://good-morning-x1y2.vercel.app",
    uri_allow_list: "http://localhost:3000/**,https://keep.example/**,https://good-morning-x1y2.vercel.app/**",
  });

  const second = await runWith(world, fs, { env });
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(second.mutations, []);
  assert.match(second.out, /No changes made\./);
});

test("a changed local value updates the var and redeploys", async () => {
  const world = fakeWorld();
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });
  assert.equal((await runWith(world, fs)).code, 0);

  fs.store.set(ENV_LOCAL, `NEXT_PUBLIC_SUPABASE_URL=https://newprojectref.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}\n`);
  const res = await runWith(world, fs);
  assert.equal(res.code, 0, res.out);
  const patches = res.mutations.filter((r) => r.method === "PATCH" && r.path.includes("/env/"));
  assert.equal(patches.length, 2); // production and preview entries
  assert.equal(res.mutations.filter((r) => r.path === "/v13/deployments").length, 1);
  assert.match(res.out, /3 changes made\./);
});

test("values the list endpoint leaves encrypted are fetched one by one, so re-runs stay no-ops", async () => {
  const world = fakeWorld({ encryptedList: true });
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });
  assert.equal((await runWith(world, fs)).code, 0);
  const second = await runWith(world, fs);
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(second.mutations, []);
  assert.equal(second.requests.filter((r) => r.path.startsWith("/v1/projects/")).length, 4);
});

test("existing integration project, production READY at HEAD: adds Preview vars only and doesn't redeploy", async () => {
  const project = {
    ...integrationProject(),
    targets: { production: { alias: ["web-abc123.vercel.app", `web-${TEAM_SLUG}.vercel.app`, `web-git-main-${TEAM_SLUG}.vercel.app`] } },
  };
  const world = fakeWorld({
    projects: [project],
    deployments: [{ id: "dpl_live", projectId: project.id, readyState: "READY", sha: HEAD_SHA, created: 1 }],
  });
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });

  const first = await runWith(world, fs);
  assert.equal(first.code, 0, first.out);
  const vercelMutations = first.mutations.filter((r) => r.host === "api.vercel.com");
  assert.deepEqual(vercelMutations.map((r) => `${r.method} ${r.body.key}:${r.body.target}`).sort(), [
    "POST NEXT_PUBLIC_SUPABASE_ANON_KEY:preview",
    "POST NEXT_PUBLIC_SUPABASE_URL:preview",
  ]);
  assert.match(first.out, /deploy: skip/);
  assert.match(first.out, /Production URL: https:\/\/web-abc123\.vercel\.app/);
  assert.match(first.out, /3 changes made\./); // 2 env vars + .vercel/project.json

  const second = await runWith(world, fs);
  assert.equal(second.code, 0, second.out);
  assert.deepEqual(second.mutations, []);
  assert.match(second.out, /Smoke test passed/);
  assert.match(second.out, /No changes made\./);
});

const OLD_HOST = "web-abc123.vercel.app";
const failedCheckRuns = [
  {
    name: "database",
    status: "completed",
    conclusion: "failed",
    blocks: "deployment-alias",
    externalUrl: "https://github.com/Fletch235/good-morning/actions/runs/1/job/2",
  },
  { name: "migrate", status: "completed", conclusion: "skipped", blocks: "deployment-alias", externalUrl: null },
];

function worldServingOldCommit({ held = [], ...options }) {
  const project = { ...integrationProject(), targets: { production: { id: "dpl_old", alias: [OLD_HOST] } } };
  return fakeWorld({
    projects: [project],
    deployments: [
      { id: "dpl_old", projectId: project.id, readyState: "READY", sha: "b".repeat(40), created: 1 },
      ...held.map((d) => ({ projectId: project.id, readyState: "READY", sha: HEAD_SHA, created: 2, ...d })),
    ],
    ...options,
  });
}

const isDeploymentPoll = (r) => r.method === "GET" && r.path.startsWith("/v13/deployments/");
const isProductionHost = (r) => r.host.endsWith(".vercel.app");
const startedDeployments = (res) => res.mutations.filter((r) => r.path === "/v13/deployments");

test("HEAD is READY but its Deployment Checks are pending: waits for them, then smoke-tests", async () => {
  const world = worldServingOldCommit({ held: [{ id: "dpl_head", checkStatesPerPoll: ["pending", "pending", "succeeded"] }] });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(startedDeployments(res), []);
  assert.equal(res.requests.filter(isDeploymentPoll).length, 3);
  const firstSmokeTest = res.requests.findIndex(isProductionHost);
  assert.ok(firstSmokeTest > res.requests.findLastIndex(isDeploymentPoll), "smoke test starts after the last poll");
  assert.match(res.out, /Smoke test passed/);
});

test("HEAD is READY but a Deployment Check already failed: names the check and doesn't smoke-test or redeploy", async () => {
  const world = worldServingOldCommit({ held: [{ id: "dpl_head", checkStatesPerPoll: ["failed"] }], checkRuns: failedCheckRuns });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /database: failed .*actions\/runs\/1\/job\/2/);
  assert.doesNotMatch(res.out, /deploy: skip/);
  assert.deepEqual(startedDeployments(res), []);
  assert.ok(!res.requests.some(isProductionHost), "no smoke test");
});

test("a Deployment Check fails on the deployment the script started: names the check and doesn't smoke-test", async () => {
  const world = worldServingOldCommit({ apiCreatedCheckStatesPerPoll: ["pending", "failed"], checkRuns: failedCheckRuns });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 1, res.out);
  assert.equal(startedDeployments(res).length, 1);
  assert.match(res.out, /database: failed/);
  assert.ok(!res.requests.some(isProductionHost), "no smoke test");
});

test("Google sign-in disabled: still prints the Supabase URLs, then fails and says where to enable it", async () => {
  const world = fakeWorld({ authSettings: () => json({ external: { google: false } }) });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /Google sign-in is disabled/);
  assert.match(res.out, /Supabase → Authentication → Providers → Google/);
  assert.match(res.out, /Supabase Site URL: https:\/\/good-morning-x1y2\.vercel\.app/);
  assertNoSecretsLogged(res.out);
});

test("unreadable auth settings: the deploy fails without claiming Google is disabled", async () => {
  const world = fakeWorld({ authSettings: () => json({ message: "Invalid API key" }, 401) });
  const res = await runWith(world, fakeFs({ [ENV_LOCAL]: goodEnvLocal }));
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /Couldn't verify Google sign-in.*401/);
  assert.doesNotMatch(res.out, /disabled/);
  assertNoSecretsLogged(res.out);
});

test("an unapplied migration stops the run, dry or not, before Vercel is called", async () => {
  const world = fakeWorld({
    rest: (table) => json({ code: table === "content_progress" ? "PGRST205" : "42501" }, table === "content_progress" ? 404 : 401),
  });
  const fs = fakeFs({ [ENV_LOCAL]: goodEnvLocal });
  for (const argv of [["--dry-run"], []]) {
    const res = await runWith(world, fs, { argv });
    assert.equal(res.code, 1, res.out);
    assert.match(res.out, /missing: table content_progress\./);
    assert.ok(!res.requests.some((r) => r.host === "api.vercel.com"), "no Vercel request");
    assertNoSecretsLogged(res.out);
  }
});
