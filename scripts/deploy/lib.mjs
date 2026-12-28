// Pure helpers for scripts/deploy.mjs. Nothing in here does I/O, so every
// decision the deploy script makes can be unit-tested (see lib.test.mjs).

import { parseEnv } from "node:util";
import path from "node:path";

export const PROJECT_DEFAULT_NAME = "good-morning";
export const GIT_REPO = "Fletch235/good-morning";
export const GIT_REPO_URL = `https://github.com/${GIT_REPO}`;
export const PRODUCTION_BRANCH = "main";
export const DESIRED_SETTINGS = Object.freeze({
  rootDirectory: "apps/web",
  framework: "nextjs",
  nodeVersion: "26.x",
});
export const ENV_TARGETS = Object.freeze(["production", "preview"]);
export const VERCEL_CLI = "vercel@69.7.0";

// The only variables this script will ever send to Vercel.
export const ALLOWED_KEYS = Object.freeze([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
]);

export function assertAllowedKey(key) {
  if (!ALLOWED_KEYS.includes(key)) {
    throw new Error(
      `Refusing to send ${key} to Vercel: only ${ALLOWED_KEYS.join(" and ")} may be uploaded.`,
    );
  }
}

// Values copied from apps/web/.env.example. They count as "not filled in".
const PLACEHOLDERS = new Set([
  "https://your-project-ref.supabase.co",
  "your-anon-or-publishable-key",
]);

const WHERE = {
  NEXT_PUBLIC_SUPABASE_URL:
    "Copy the Project URL from Supabase → Project Settings → API into apps/web/.env.local (or set it in the environment).",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    "Copy the anon / publishable key from Supabase → Project Settings → API into apps/web/.env.local (or set it in the environment). Never use the service_role key.",
};

function isPlaceholder(value) {
  return PLACEHOLDERS.has(value) || value.includes("your-project-ref");
}

/**
 * Reads the two Supabase values. The environment wins over apps/web/.env.local.
 * Returns { values, errors }; errors name the key and where to get it.
 */
export function loadSupabaseInputs({ env = {}, envLocalText = null } = {}) {
  const fileVars = envLocalText ? parseEnv(envLocalText) : {};
  const values = {};
  const errors = [];
  for (const key of ALLOWED_KEYS) {
    const raw = (env[key] ?? fileVars[key] ?? "").trim();
    if (!raw) {
      errors.push(`${key} is missing. ${WHERE[key]}`);
    } else if (isPlaceholder(raw)) {
      errors.push(`${key} is still the placeholder from .env.example. ${WHERE[key]}`);
    } else {
      values[key] = raw;
    }
  }
  if (values.NEXT_PUBLIC_SUPABASE_URL) {
    const err = validateSupabaseUrl(values.NEXT_PUBLIC_SUPABASE_URL);
    if (err) errors.push(err);
  }
  if (values.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const err = validateAnonKey(values.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    if (err) errors.push(err);
  }
  return { values, errors };
}

export function validateSupabaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return `NEXT_PUBLIC_SUPABASE_URL is not a valid URL. ${WHERE.NEXT_PUBLIC_SUPABASE_URL}`;
  }
  if (url.protocol !== "https:" || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
    return `NEXT_PUBLIC_SUPABASE_URL must be a bare https URL such as https://<project-ref>.supabase.co (no path). ${WHERE.NEXT_PUBLIC_SUPABASE_URL}`;
  }
  return null;
}

function jwtRole(value) {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/** Returns an error message, or null when the value is a public anon key. */
export function validateAnonKey(value) {
  const key = "NEXT_PUBLIC_SUPABASE_ANON_KEY";
  if (value.startsWith("sb_secret_")) {
    return `${key} is a Supabase secret key (sb_secret_…). It must never be sent to the browser or Vercel. ${WHERE[key]}`;
  }
  if (value.startsWith("sb_publishable_")) return null;
  const role = jwtRole(value);
  if (role === "service_role") {
    return `${key} is the service_role key, which bypasses Row Level Security. It must never be sent to the browser or Vercel. ${WHERE[key]}`;
  }
  if (role === "anon") return null;
  return `${key} doesn't look like a Supabase anon key (an anon JWT or an sb_publishable_ key). ${WHERE[key]}`;
}

function isUnreadable(envVar) {
  return (
    envVar.type === "sensitive" ||
    envVar.type === "secret" ||
    envVar.decrypted === false ||
    typeof envVar.value !== "string"
  );
}

/**
 * Works out the env var changes needed so that each allowed key has the desired
 * value on both Production and Preview.
 * Returns { create: [{key, target}], update: [{id, key, value, targets} | {id, key, target}],
 *           skip: [{key, target}], warnings: [string], blockers: [string] }.
 * Values never appear in warnings or blockers.
 */
export function planEnv(existingVars, desired, { replaceUnreadable = false } = {}) {
  const plan = { create: [], update: [], skip: [], warnings: [], blockers: [] };

  const unrelated = [
    ...new Set(existingVars.filter((v) => !ALLOWED_KEYS.includes(v.key)).map((v) => v.key)),
  ].sort();
  if (unrelated.length) {
    plan.warnings.push(
      `The project also has variables this script does not manage and will not touch: ${unrelated.join(", ")}.`,
    );
  }

  for (const key of ALLOWED_KEYS) {
    const value = desired[key];
    // Branch-specific Preview vars only apply to one branch; leave them alone.
    const entries = existingVars.filter((v) => v.key === key && !v.gitBranch);
    const differing = new Map(); // entry id -> { entry, targets: Set }

    for (const target of ENV_TARGETS) {
      const entry = entries.find((v) => (v.target ?? []).includes(target));
      if (!entry) {
        plan.create.push({ key, target });
        continue;
      }
      const unreadable = isUnreadable(entry);
      if (entry.configurationId) {
        if (unreadable) {
          plan.warnings.push(
            `${key} (${target}) is managed by an integration and its value can't be read; leaving it alone.`,
          );
          plan.skip.push({ key, target });
        } else if (entry.value === value) {
          plan.skip.push({ key, target });
        } else {
          plan.blockers.push(
            `${key} (${target}) is managed by an integration (for example the Supabase Marketplace integration) and differs from your local value. ` +
              `This script won't overwrite integration-managed variables. Either make apps/web/.env.local match the Supabase project the integration points at, ` +
              `or remove the integration's access to this project in Vercel → Integrations → Manage, then re-run.`,
          );
        }
        continue;
      }
      if (unreadable && !replaceUnreadable) {
        plan.warnings.push(
          `${key} (${target}) is a sensitive variable whose value can't be read, so it can't be compared; leaving it alone (pass --replace-unreadable to overwrite it).`,
        );
        plan.skip.push({ key, target });
        continue;
      }
      if (!unreadable && entry.value === value) {
        plan.skip.push({ key, target });
        continue;
      }
      if (!differing.has(entry.id)) differing.set(entry.id, { entry, targets: new Set() });
      differing.get(entry.id).targets.add(target);
    }

    for (const { entry, targets } of differing.values()) {
      const keep = (entry.target ?? []).filter((t) => !targets.has(t));
      if (keep.length === 0) {
        plan.update.push({ id: entry.id, key, value, targets: [...targets] });
      } else {
        // The entry also covers targets that are fine (or not ours): narrow it
        // to those, then add fresh entries for the ones that changed.
        plan.update.push({ id: entry.id, key, target: keep });
        for (const target of targets) plan.create.push({ key, target });
      }
    }
  }
  return plan;
}

export function envPlanChanges(plan) {
  return plan.create.length + plan.update.length;
}

/**
 * True when a Production value changes. Production builds inline NEXT_PUBLIC_*
 * at build time, so only then does production need rebuilding; Preview-only
 * changes apply to the next preview build on their own.
 */
export function productionEnvChanged(plan) {
  return (
    plan.create.some((c) => c.target === "production") ||
    plan.update.some((u) => u.value !== undefined && u.targets.includes("production"))
  );
}

/** "Fletch235/good-morning" from a Vercel project's link object. */
export function linkedRepo(link) {
  if (!link) return null;
  if (link.repo && link.repo.includes("/")) return link.repo;
  if (link.org && link.repo) return `${link.org}/${link.repo}`;
  return link.repo ?? null;
}

/**
 * Returns { patch, blockers }: the minimal PATCH body for settings that differ,
 * and problems the script can't fix through the settings API.
 */
export function planProjectSettings(project) {
  const patch = {};
  for (const [field, value] of Object.entries(DESIRED_SETTINGS)) {
    if ((project[field] ?? null) !== value) patch[field] = value;
  }
  const blockers = [];
  const repo = linkedRepo(project.link);
  if (!repo || repo.toLowerCase() !== GIT_REPO.toLowerCase()) {
    blockers.push(
      `Vercel project "${project.name}" is ${repo ? `linked to ${repo}` : "not linked to a Git repository"}, not ${GIT_REPO}. ` +
        `Connect ${GIT_REPO} in Vercel → ${project.name} → Settings → Git, then re-run.`,
    );
  } else if (project.link.productionBranch && project.link.productionBranch !== PRODUCTION_BRANCH) {
    blockers.push(
      `Vercel project "${project.name}" uses "${project.link.productionBranch}" as its production branch, not "${PRODUCTION_BRANCH}". ` +
        `Change it in Vercel → ${project.name} → Settings → Git (or Environments → Production → Branch Tracking), then re-run.`,
    );
  }
  return { patch, blockers };
}

const IN_PROGRESS = new Set(["QUEUED", "BUILDING", "INITIALIZING"]);

/**
 * READY only means the build finished. PROMOTED means Vercel moved the
 * deployment to the production domain, which Deployment Checks can hold back.
 */
export function normalizeDeployment(d) {
  return {
    id: d.uid ?? d.id,
    state: d.readyState ?? d.state,
    promoted: d.readySubstate === "PROMOTED",
    checksState: d.checks?.["deployment-alias"]?.state ?? null,
    sha: d.meta?.githubCommitSha ?? d.gitSource?.sha ?? null,
    created: d.createdAt ?? d.created ?? 0,
    url: d.url ?? null,
    inspectorUrl: d.inspectorUrl ?? null,
  };
}

/**
 * Decides whether a production deploy is needed.
 * deployments: recent production deployments (any order).
 * Returns "skip", "wait:<id>" or "create".
 */
export function decideDeploy({ deployments = [], headSha, envChanged }) {
  if (envChanged) return "create";
  const list = deployments.map(normalizeDeployment).sort((a, b) => b.created - a.created);
  const latestHead = list.find((d) => d.sha === headSha && (IN_PROGRESS.has(d.state) || d.state === "READY"));
  if (latestHead && !latestHead.promoted) return `wait:${latestHead.id}`;
  const latestPromoted = list.find((d) => d.promoted);
  return latestPromoted?.sha === headSha ? "skip" : "create";
}

/**
 * Production domains to try for the smoke test, best first: custom domains,
 * then <name>.vercel.app, then other .vercel.app aliases. Git-branch aliases
 * and team-slug aliases are left out because they sit behind Vercel SSO.
 */
export function productionUrlCandidates(project, domains = [], teamSlug = null, extraAliases = []) {
  const usable = (d) => !d.redirect && !d.gitBranch && d.verified !== false;
  const domainNames = domains.filter(usable).map((d) => d.name);
  const aliases = [...(project.targets?.production?.alias ?? []), ...extraAliases];
  const all = [...new Set([...domainNames, ...aliases].map((n) => n.toLowerCase()))];

  const isVercelApp = (n) => n.endsWith(".vercel.app");
  const ssoAlias = (n) => n.includes("-git-") || (teamSlug && n.endsWith(`-${teamSlug.toLowerCase()}.vercel.app`));
  const own = `${project.name.toLowerCase()}.vercel.app`;

  const custom = all.filter((n) => !isVercelApp(n));
  const ownApp = all.filter((n) => n === own);
  const rest = all.filter((n) => isVercelApp(n) && n !== own && !ssoAlias(n));
  return [...custom, ...ownApp, ...rest].map((n) => `https://${n}`);
}

export const SMOKE_PATHS = Object.freeze(["/", "/login", "/auth/error"]);
export const LOCAL_REDIRECT = "http://localhost:3000/**";

/** Supabase uri_allow_list is a comma-separated string. Keeps existing entries. */
export function mergeRedirects(existingCsv, required) {
  const list = (existingCsv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const r of required) if (!list.includes(r)) list.push(r);
  return list.join(",");
}

export function supabaseAuthTargets(prodUrl) {
  return { siteUrl: prodUrl, redirects: [LOCAL_REDIRECT, `${prodUrl}/**`] };
}

/** Returns the PATCH body for the Supabase auth config, or null if nothing differs. */
export function planSupabaseAuth(current, prodUrl) {
  const { siteUrl, redirects } = supabaseAuthTargets(prodUrl);
  const merged = mergeRedirects(current?.uri_allow_list, redirects);
  const patch = {};
  if (current?.site_url !== siteUrl) patch.site_url = siteUrl;
  if ((current?.uri_allow_list ?? "") !== merged) patch.uri_allow_list = merged;
  return Object.keys(patch).length ? patch : null;
}

/** "abcd" from https://abcd.supabase.co, or null for custom domains. */
export function supabaseProjectRef(supabaseUrl) {
  const host = new URL(supabaseUrl).hostname;
  const m = /^([a-z0-9]+)\.supabase\.co$/i.exec(host);
  return m ? m[1] : null;
}

/** Removes whole-line // comments so the CLI's JSON files parse either way. */
export function stripJsonComments(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

/**
 * Directories the Vercel CLI may keep auth.json/config.json in, in the order
 * the CLI itself checks them (xdg-app-paths "com.vercel.cli", then legacy).
 */
export function vercelDataDirCandidates({ platform, env, home }) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const dirs = [];
  if (env.XDG_DATA_HOME) {
    dirs.push(p.join(env.XDG_DATA_HOME, "com.vercel.cli"));
  } else if (platform === "win32") {
    const appData = env.APPDATA || p.join(home, "AppData", "Roaming");
    dirs.push(p.join(appData, "com.vercel.cli", "Data"));
    dirs.push(p.join(appData, "xdg.data", "com.vercel.cli"));
  } else if (platform === "darwin") {
    dirs.push(p.join(home, "Library", "Application Support", "com.vercel.cli"));
  } else {
    dirs.push(p.join(home, ".local", "share", "com.vercel.cli"));
  }
  dirs.push(p.join(home, ".now"));
  return dirs;
}
