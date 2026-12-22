#!/usr/bin/env node
// Takes good-morning from nothing to a live Vercel deployment. Safe to re-run.
//
//   pnpm deploy:vercel                  # create/configure/deploy as needed
//   pnpm deploy:vercel --dry-run        # print the plan, change nothing
//   pnpm deploy:vercel --replace-unreadable
//
// See README §8. The flow itself lives in scripts/deploy/run.mjs.

import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { GIT_REPO_URL, PRODUCTION_BRANCH, VERCEL_CLI, stripJsonComments, vercelDataDirCandidates } from "./deploy/lib.mjs";
import { run } from "./deploy/run.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const execFileAsync = promisify(execFile);

async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

async function writeText(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text, "utf8");
}

async function readJson(file) {
  const text = await readText(file);
  return text === null ? null : JSON.parse(stripJsonComments(text));
}

async function gitHeadSha() {
  const { stdout } = await execFileAsync("git", ["ls-remote", GIT_REPO_URL, `refs/heads/${PRODUCTION_BRANCH}`], {
    timeout: 60_000,
  });
  const sha = stdout.trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("git ls-remote returned no commit");
  return sha;
}

// Runs `vercel whoami`, which refreshes an expired CLI login using the stored
// refresh token. stdin is closed so it can never prompt.
function refreshCliLogin() {
  return new Promise((resolve) => {
    // A shell is needed because npx is a .cmd shim on Windows. The command is
    // a constant, so nothing user-controlled reaches the shell.
    const child = spawn(`npx --yes ${VERCEL_CLI} whoami`, {
      stdio: ["ignore", "ignore", "ignore"],
      shell: true,
      timeout: 120_000,
    });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

const NO_LOGIN =
  `No usable Vercel login. Run \`npx ${VERCEL_CLI} login\` once on this machine, ` +
  "or set VERCEL_TOKEN (create one at https://vercel.com/account/tokens).";

async function resolveVercelAuth() {
  if (process.env.VERCEL_TOKEN) return { token: process.env.VERCEL_TOKEN, currentTeam: null };

  const dirs = vercelDataDirCandidates({ platform: process.platform, env: process.env, home: os.homedir() });
  const load = async () => {
    for (const dir of dirs) {
      const auth = await readJson(path.join(dir, "auth.json"));
      if (auth) return { auth, config: (await readJson(path.join(dir, "config.json"))) ?? {} };
    }
    return null;
  };
  const usable = (found) =>
    found?.auth?.token && !(found.auth.expiresAt && found.auth.expiresAt * 1000 < Date.now() + 60_000);

  let found = await load();
  if (!usable(found) && found?.auth?.refreshToken) {
    await refreshCliLogin();
    found = await load();
  }
  if (!usable(found)) throw new Error(NO_LOGIN);
  return { token: found.auth.token, currentTeam: found.config.currentTeam ?? null };
}

try {
  process.exitCode = await run({
    fetch: globalThis.fetch,
    env: process.env,
    argv: process.argv.slice(2),
    readFile: readText,
    writeFile: writeText,
    gitHeadSha,
    resolveVercelAuth,
    log: (msg) => console.log(msg),
    repoRoot,
  });
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
}
