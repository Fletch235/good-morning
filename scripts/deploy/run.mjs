// The deploy flow. Every side effect (fetch, files, git, auth, sleep, logging)
// is injected so tests can run it against a fake Vercel API.
//
// Phase 1 is read-only: it validates inputs, reads Vercel and builds a plan.
// Any problem stops the run there, before anything changes.
// Phase 2 applies only what differs, deploys if needed, waits and smoke-tests.
//
// Never log env values or tokens: only key names, targets and actions.

import path from "node:path";
import {
  ALLOWED_KEYS,
  DESIRED_SETTINGS,
  GIT_REPO,
  GIT_REPO_URL,
  PRODUCTION_BRANCH,
  PROJECT_DEFAULT_NAME,
  SMOKE_PATHS,
  assertAllowedKey,
  decideDeploy,
  envPlanChanges,
  productionEnvChanged,
  linkedRepo,
  loadSupabaseInputs,
  normalizeDeployment,
  planEnv,
  planProjectSettings,
  planSupabaseAuth,
  productionUrlCandidates,
  supabaseAuthTargets,
  supabaseProjectRef,
} from "./lib.mjs";
import { schemaProblem } from "./schema.mjs";

const KNOWN_FLAGS = new Set(["--dry-run", "--replace-unreadable"]);
const POLL_INTERVAL_MS = 5_000;
const DEPLOY_TIMEOUT_MINUTES = 45;
const SMOKE_ATTEMPTS = 12;

function vercelClient({ fetch, token, teamId }) {
  async function call(method, pathname, body, { allow404 = false } = {}) {
    const url = new URL(pathname, "https://api.vercel.com");
    if (teamId) url.searchParams.set("teamId", teamId);
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(url.toString(), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (allow404 && res.status === 404) return null;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const reason = data?.error?.message ?? `HTTP ${res.status}`;
      const err = new Error(`Vercel API ${method} ${url.pathname} failed (${res.status}): ${reason}`);
      err.status = res.status;
      err.code = data?.error?.code;
      throw err;
    }
    return data;
  }
  return {
    get: (p, opts) => call("GET", p, undefined, opts),
    post: (p, body) => call("POST", p, body),
    patch: (p, body) => call("PATCH", p, body),
  };
}

async function googleSignInProblem({ fetch, supabaseUrl, anonKey }) {
  let settings;
  try {
    const res = await fetch(new URL("/auth/v1/settings", supabaseUrl), { headers: { apikey: anonKey } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    settings = await res.json();
  } catch (err) {
    return (
      `Couldn't verify Google sign-in: reading Supabase /auth/v1/settings failed (${err.message}). ` +
      "Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY and re-run."
    );
  }
  if (settings?.external?.google === true) return null;
  return (
    'Google sign-in is disabled, so "Continue with Google" on /login will fail. ' +
    "Enable it in Supabase → Authentication → Providers → Google (README §4) and re-run."
  );
}

function reportAuthUrls({ log, prodUrl, supabaseDone }) {
  const { siteUrl, redirects } = supabaseAuthTargets(prodUrl);
  log(`\nProduction URL: ${prodUrl}`);
  log(`Supabase Site URL: ${siteUrl}`);
  log(`Supabase Redirect URLs (keep any others): ${redirects.join(", ")}`);
  if (!supabaseDone) {
    log("Set these in Supabase → Authentication → URL Configuration (or set SUPABASE_ACCESS_TOKEN and re-run).");
  }
}

function scopeFromEnv(env) {
  if (env.VERCEL_TEAM_ID) return env.VERCEL_TEAM_ID;
  if (env.VERCEL_ORG_ID?.startsWith("team_")) return env.VERCEL_ORG_ID;
  return null;
}

function describeEnvPlan(plan) {
  const lines = [];
  for (const c of plan.create) lines.push(`  create ${c.key} (${c.target})`);
  for (const u of plan.update) {
    lines.push(
      u.value !== undefined
        ? `  update ${u.key} (new value)`
        : `  narrow ${u.key} to ${u.target.join(", ")} (a changed target gets its own entry)`,
    );
  }
  for (const s of plan.skip) lines.push(`  keep   ${s.key} (${s.target})`);
  return lines;
}

/**
 * @returns {Promise<number>} process exit code
 */
export async function run(deps) {
  const {
    fetch,
    env = {},
    argv = [],
    readFile,
    writeFile,
    gitHeadSha,
    resolveVercelAuth,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    log = console.log,
    repoRoot,
  } = deps;

  try {
    return await deploy();
  } catch (err) {
    log(`\nError: ${err.message}`);
    return 1;
  }

  async function deploy() {
    const unknown = argv.filter((a) => !KNOWN_FLAGS.has(a));
    if (unknown.length) {
      log(`Unknown option(s): ${unknown.join(" ")}. Supported: ${[...KNOWN_FLAGS].join(", ")}.`);
      return 1;
    }
    const dryRun = argv.includes("--dry-run");
    const replaceUnreadable = argv.includes("--replace-unreadable");

    // ---------- Phase 1: read-only preflight ----------
    const envLocalText = await readFile(path.join(repoRoot, "apps", "web", ".env.local"));
    const { values, errors } = loadSupabaseInputs({ env, envLocalText });
    if (errors.length) {
      log("Stopping before any change. Fix these and re-run:");
      for (const e of errors) log(`  - ${e}`);
      return 1;
    }

    const missingSchema = await schemaProblem({
      fetch,
      supabaseUrl: values.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: values.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
    if (missingSchema) {
      log(`Stopping before any change. ${missingSchema}`);
      return 1;
    }
    log("The database has every expected table and column.");

    let auth;
    try {
      auth = await resolveVercelAuth();
    } catch (err) {
      log(`Stopping before any change. ${err.message}`);
      return 1;
    }
    const teamId = scopeFromEnv(env) ?? auth.currentTeam ?? null;
    const vercel = vercelClient({ fetch, token: auth.token, teamId });

    let orgId = teamId;
    let teamSlug = null;
    if (teamId) {
      teamSlug = (await vercel.get(`/v2/teams/${teamId}`))?.slug ?? null;
    } else {
      const user = (await vercel.get("/v2/user"))?.user ?? {};
      orgId = user.id ?? user.uid;
      teamSlug = user.username ?? null;
    }
    log(`Vercel scope: ${teamSlug ?? orgId}`);

    let headSha;
    try {
      headSha = await gitHeadSha();
    } catch (err) {
      log(`Stopping before any change. Couldn't read ${PRODUCTION_BRANCH}'s HEAD from ${GIT_REPO_URL}: ${err.message}`);
      return 1;
    }
    log(`${GIT_REPO}@${PRODUCTION_BRANCH} is at ${headSha.slice(0, 7)}`);

    const projectName = env.VERCEL_PROJECT || PROJECT_DEFAULT_NAME;
    let project = await vercel.get(`/v9/projects/${encodeURIComponent(projectName)}`, { allow404: true });

    if (!project) {
      const list = await vercel.get(`/v9/projects?repoUrl=${encodeURIComponent(GIT_REPO_URL)}`);
      const others = (list?.projects ?? []).filter(
        (p) => linkedRepo(p.link)?.toLowerCase() === GIT_REPO.toLowerCase(),
      );
      if (others.length) {
        const names = others.map((p) => p.name);
        log(
          `Stopping before any change. There is no Vercel project named "${projectName}", but ${names
            .map((n) => `"${n}"`)
            .join(", ")} is already linked to ${GIT_REPO}. Creating "${projectName}" too would build and deploy every push twice.\n` +
            `Either re-run with VERCEL_PROJECT=${names[0]} to use it, or rename it to "${projectName}" in Vercel → ${names[0]} → Settings → General → Project Name.`,
        );
        return 1;
      }
    }

    const existingEnv = project
      ? ((await vercel.get(`/v10/projects/${project.id}/env?decrypt=true`))?.envs ?? [])
      : [];
    // The list endpoint may return encrypted values still encrypted; fetch the
    // decrypted value of our own keys one by one so comparisons are real.
    for (const [i, e] of existingEnv.entries()) {
      if (ALLOWED_KEYS.includes(e.key) && e.type === "encrypted" && e.decrypted === false) {
        const full = await vercel.get(`/v1/projects/${project.id}/env/${e.id}`);
        if (typeof full?.value === "string") existingEnv[i] = { ...e, value: full.value, decrypted: true };
      }
    }
    const envPlan = planEnv(existingEnv, values, { replaceUnreadable });
    let settings = project ? planProjectSettings(project) : null;
    const deployments = project
      ? ((await vercel.get(`/v6/deployments?projectId=${project.id}&target=production&limit=20`))?.deployments ?? [])
      : [];

    const blockers = [...envPlan.blockers, ...(settings?.blockers ?? [])];
    for (const w of envPlan.warnings) log(`Warning: ${w}`);
    if (blockers.length) {
      log("Stopping before any change:");
      for (const b of blockers) log(`  - ${b}`);
      return 1;
    }

    const decision = decideDeploy({ deployments, headSha, envChanged: productionEnvChanged(envPlan) });

    log(`\nPlan for Vercel project "${projectName}":`);
    if (!project) {
      log(`  create project (${Object.entries(DESIRED_SETTINGS).map(([k, v]) => `${k} ${v}`).join(", ")}, Git ${GIT_REPO})`);
    } else if (Object.keys(settings.patch).length) {
      log(`  update settings: ${Object.entries(settings.patch).map(([k, v]) => `${k} → ${v}`).join(", ")}`);
    } else {
      log("  settings already match");
    }
    for (const line of describeEnvPlan(envPlan)) log(line);
    log(
      decision === "skip"
        ? `  deploy: skip (${headSha.slice(0, 7)} is already live in production)`
        : decision.startsWith("wait:")
          ? `  deploy: wait for the existing deployment of ${headSha.slice(0, 7)} to go live`
          : `  deploy: deploy ${PRODUCTION_BRANCH} (${headSha.slice(0, 7)}) to production`,
    );

    if (dryRun) {
      log("\nDry run: nothing was changed.");
      return 0;
    }

    // ---------- Phase 2: apply ----------
    let changes = 0;

    if (!project) {
      let created;
      try {
        created = await vercel.post("/v11/projects", {
          name: projectName,
          framework: DESIRED_SETTINGS.framework,
          rootDirectory: DESIRED_SETTINGS.rootDirectory,
          gitRepository: { type: "github", repo: GIT_REPO },
        });
      } catch (err) {
        throw new Error(
          `${err.message}\nIf this is about the Git repository, install the Vercel GitHub app and give it access to ${GIT_REPO}: https://github.com/apps/vercel`,
        );
      }
      changes++;
      log(`Created Vercel project "${projectName}".`);
      project = await vercel.get(`/v9/projects/${created.id}`);
      settings = planProjectSettings(project);
      if (settings.blockers.length) {
        for (const b of settings.blockers) log(`  - ${b}`);
        return 1;
      }
    }

    if (Object.keys(settings.patch).length) {
      await vercel.patch(`/v9/projects/${project.id}`, settings.patch);
      changes++;
      log(`Updated project settings: ${Object.keys(settings.patch).join(", ")}.`);
    }

    // Every env write goes through assertAllowedKey.
    for (const u of envPlan.update) {
      assertAllowedKey(u.key);
      const body = u.value !== undefined ? { value: u.value } : { target: u.target };
      await vercel.patch(`/v9/projects/${project.id}/env/${u.id}`, body);
      changes++;
      log(`Updated ${u.key}.`);
    }
    for (const c of envPlan.create) {
      assertAllowedKey(c.key);
      await vercel.post(`/v10/projects/${project.id}/env`, {
        key: c.key,
        value: values[c.key],
        type: "encrypted",
        target: [c.target],
      });
      changes++;
      log(`Set ${c.key} for ${c.target}.`);
    }

    const linkPath = path.join(repoRoot, ".vercel", "project.json");
    const link = { projectId: project.id, orgId, projectName: project.name };
    let currentLink = null;
    try {
      currentLink = JSON.parse((await readFile(linkPath)) ?? "null");
    } catch {
      currentLink = null;
    }
    if (
      currentLink?.projectId !== link.projectId ||
      currentLink?.orgId !== link.orgId ||
      currentLink?.projectName !== link.projectName
    ) {
      await writeFile(linkPath, `${JSON.stringify(link, null, 2)}\n`);
      changes++;
      log("Linked this checkout (.vercel/project.json).");
    }

    // Deploy (Git-based: Vercel builds main from GitHub, never the local tree).
    let deploymentId = null;
    if (decision === "create") {
      if (!project.link?.repoId) {
        throw new Error(`Vercel project "${project.name}" has no Git repository ID; connect ${GIT_REPO} in Vercel → Settings → Git.`);
      }
      const created = await vercel.post("/v13/deployments", {
        name: project.name,
        project: project.id,
        target: "production",
        gitSource: { type: "github", repoId: project.link.repoId, ref: PRODUCTION_BRANCH, sha: headSha },
      });
      changes++;
      deploymentId = created.id;
      log(`Started production deployment of ${headSha.slice(0, 7)}.`);
    } else if (decision.startsWith("wait:")) {
      deploymentId = decision.slice("wait:".length);
      log(`Waiting for the existing deployment of ${headSha.slice(0, 7)} to go live.`);
    } else {
      log("Production is already up to date; not redeploying.");
    }

    let deploymentAliases = [];
    if (deploymentId) {
      const deadline = (DEPLOY_TIMEOUT_MINUTES * 60_000) / POLL_INTERVAL_MS;
      let loggedHeld = false;
      for (let i = 0; ; i++) {
        const d = await vercel.get(`/v13/deployments/${deploymentId}`);
        const { state, promoted, checksState, inspectorUrl } = normalizeDeployment(d);
        if (promoted) {
          deploymentAliases = d.alias ?? [];
          log("Deployment is live on the production domain.");
          break;
        }
        if (state === "ERROR" || state === "CANCELED") {
          log(`Deployment ${state}. Build logs: ${inspectorUrl ?? `https://vercel.com (deployment ${deploymentId})`}`);
          return 1;
        }
        if (checksState === "failed") {
          const runs = (await vercel.get(`/v2/deployments/${deploymentId}/check-runs`))?.runs ?? [];
          log("Deployment Checks did not pass, so the previous version is still live:");
          for (const r of runs.filter((r) => r.blocks === "deployment-alias" && r.conclusion !== "succeeded")) {
            log(`  - ${r.name}: ${r.conclusion ?? r.status}${r.externalUrl ? ` (${r.externalUrl})` : ""}`);
          }
          log("Fix or re-run the failed job in GitHub, then run this script again.");
          return 1;
        }
        const held = state === "READY";
        if (i >= deadline) {
          log(
            `Deployment still ${held ? "READY but not on the production domain" : state} after ${DEPLOY_TIMEOUT_MINUTES} minutes. ` +
              `Check ${inspectorUrl ?? "the Vercel dashboard"}.`,
          );
          return 1;
        }
        if (held && !loggedHeld) {
          log("Deployment is built. Waiting for its Deployment Checks and the production domain.");
          loggedHeld = true;
        }
        await sleep(POLL_INTERVAL_MS);
      }
    }

    // Smoke test against a public production domain.
    project = await vercel.get(`/v9/projects/${project.id}`);
    const domains = (await vercel.get(`/v9/projects/${project.id}/domains`))?.domains ?? [];
    const candidates = productionUrlCandidates(project, domains, teamSlug, deploymentAliases);
    if (!candidates.length) {
      log("Couldn't find a production domain for the smoke test. Check Vercel → Project → Settings → Domains.");
      return 1;
    }

    const status = async (url) => (await fetch(url, { method: "GET", redirect: "manual" })).status;
    let prodUrl = null;
    let failures = [];
    for (let attempt = 0; attempt < SMOKE_ATTEMPTS; attempt++) {
      if (attempt > 0) await sleep(POLL_INTERVAL_MS);
      failures = [];
      prodUrl = null;
      for (const c of candidates) {
        const s = await status(`${c}/`).catch(() => 0);
        if (s === 200) {
          prodUrl = c;
          break;
        }
        failures.push(`${c}/ → ${s || "no response"}`);
      }
      if (!prodUrl) continue;
      failures = [];
      for (const p of SMOKE_PATHS) {
        const s = await status(`${prodUrl}${p}`).catch(() => 0);
        if (s !== 200) failures.push(`${prodUrl}${p} → ${s || "no response"}`);
      }
      if (!failures.length) break;
    }
    if (!prodUrl || failures.length) {
      log("Smoke test failed:");
      for (const f of failures) log(`  - ${f}`);
      if (failures.some((f) => / → 3\d\d$/.test(f))) {
        log(
          "A 3xx usually means Vercel Deployment Protection (SSO) is in front of that domain. " +
            "Use a domain that isn't protected, or adjust Vercel → Project → Settings → Deployment Protection.",
        );
      }
      return 1;
    }
    log(`Smoke test passed: ${SMOKE_PATHS.join(", ")} return 200 on ${prodUrl}.`);

    // Supabase auth URLs.
    const ref = supabaseProjectRef(values.NEXT_PUBLIC_SUPABASE_URL);
    let supabaseDone = false;
    if (env.SUPABASE_ACCESS_TOKEN && ref) {
      const endpoint = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
      const headers = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` };
      const res = await fetch(endpoint, { method: "GET", headers });
      if (!res.ok) throw new Error(`Supabase Management API GET /config/auth failed (${res.status}).`);
      const patch = planSupabaseAuth(await res.json(), prodUrl);
      if (patch) {
        const upd = await fetch(endpoint, {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!upd.ok) throw new Error(`Supabase Management API PATCH /config/auth failed (${upd.status}).`);
        changes++;
        log("Updated Supabase Site URL / Redirect URLs.");
      } else {
        log("Supabase Site URL and Redirect URLs already match.");
      }
      supabaseDone = true;
    } else if (env.SUPABASE_ACCESS_TOKEN) {
      log("SUPABASE_ACCESS_TOKEN is set, but the project ref can't be read from NEXT_PUBLIC_SUPABASE_URL (custom domain?), so set the URLs by hand.");
    }

    log(`Only ${ALLOWED_KEYS.join(" and ")} are managed by this script.`);
    log(changes === 0 ? "No changes made." : `${changes} change${changes === 1 ? "" : "s"} made.`);

    reportAuthUrls({ log, prodUrl, supabaseDone });
    const problem = await googleSignInProblem({
      fetch,
      supabaseUrl: values.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: values.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
    if (problem) {
      log(`\n${problem}`);
      return 1;
    }
    log("Google sign-in is enabled.");
    return 0;
  }
}
