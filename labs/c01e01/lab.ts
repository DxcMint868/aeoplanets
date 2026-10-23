import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = fileURLToPath(new URL("../../", import.meta.url));
const artifacts = resolve(root, "labs/c01e01");
const container = "aeoplanets-c01e01-lab";
const marker = "aeoplanets.course=c01e01";
const command = process.argv[2] ?? "help";
const timeout = 90_000;

function docker(args: string[]): string {
  const result = spawnSync("docker", args, { encoding: "utf8", timeout });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? result.stderr.trim());
  }
  return result.stdout.trim();
}

function ownedContainer(): boolean {
  const result = spawnSync("docker", ["inspect", "--format",
    '{{index .Config.Labels "aeoplanets.course"}}', container], { encoding: "utf8" });
  if (result.status !== 0) return false;
  if (result.stdout.trim() !== "c01e01") throw new Error("Refusing non-lab container");
  return true;
}

function labUrl(): string {
  if (!ownedContainer()) throw new Error("Run npm run lab:c01e01 -- up first");
  const port = docker(["port", container, "5432/tcp"]);
  if (!/^127\.0\.0\.1:\d+$/.test(port)) throw new Error("Unexpected lab port mapping");
  return `postgresql://lab:lab@${port}/aeoplanets_c01e01`;
}

function environment(url: string): NodeJS.ProcessEnv {
  // Do not inherit DATABASE_URL, provider keys, NODE_OPTIONS, or production env.
  return { PATH: process.env.PATH, HOME: process.env.HOME,
    NODE_ENV: "test", DATABASE_URL: url, AEOPLANETS_LAB: "c01e01",
    FAKE_AI: "1", FAKE_AI_DELAY_MS: "1200", FAKE_AI_ERROR_RATE: "0",
    OPENAI_DIRECT_KEY: "lab-not-a-real-key", GEMINI_API_KEY: "lab-not-a-real-key" };
}

async function up(): Promise<void> {
  if (!ownedContainer()) {
    docker(["run", "-d", "--name", container, "--label", marker,
      "-e", "POSTGRES_USER=lab", "-e", "POSTGRES_PASSWORD=lab",
      "-e", "POSTGRES_DB=aeoplanets_c01e01", "-p", "127.0.0.1::5432",
      "postgres:16-alpine"]);
  } else {
    docker(["start", container]);
  }
  const url = labUrl();
  const deadline = Date.now() + 30_000;
  while (true) {
    const ready = spawnSync("docker", ["exec", container, "pg_isready", "-U", "lab"], { encoding: "utf8" });
    if (ready.status === 0) break;
    if (Date.now() > deadline) throw new Error("Lab PostgreSQL did not become ready");
    await new Promise((done) => setTimeout(done, 250));
  }
  // Push the actual shared schema into this dedicated database, never ambient DB.
  const schema = spawnSync(resolve(root, "node_modules/.bin/drizzle-kit"),
    ["push", "--force"], { cwd: root, env: environment(url), encoding: "utf8", timeout });
  await mkdir(artifacts, { recursive: true });
  await writeFile(resolve(artifacts, "schema.log"), schema.stdout + schema.stderr);
  if (schema.error || schema.status !== 0) throw new Error("Schema setup failed; see labs/c01e01/schema.log");
  console.log("Lab ready. Run: npm run lab:c01e01 -- reproduce");
}

async function seed(client: pg.Client): Promise<void> {
  // Dedicated lab DB only. Removes only the synthetic course owner's data.
  await client.query("DELETE FROM users WHERE id = 'course-c01e01'");
  await client.query(`INSERT INTO users (id, email, role, email_verified)
    VALUES ('course-c01e01', 'min-lab@example.com', 'owner', true)`);
  for (let id = 1; id <= 4; id++) {
    await client.query(`INSERT INTO brands (id, user_id, domain, company_name, category)
      VALUES ($1, 'course-c01e01', $2, $3, 'database tools')`,
    [id, `brand-${id}.example.com`, `Lab Brand ${id}`]);
    const term = await client.query(`INSERT INTO tracked_terms (brand_id, user_id, term)
      VALUES ($1, 'course-c01e01', 'database tools') RETURNING id`, [id]);
    await client.query(`INSERT INTO user_questions
      (tracked_term_id, user_id, question, question_type, question_category, is_active)
      VALUES ($1, 'course-c01e01', 'Which database tools should a small team evaluate?',
        'consideration', 'generic', true)`, [term.rows[0].id]);
  }
}

type Event = { event: string; requestId: string; brandId: number; pid: number; time: number; error?: string };

async function wave(url: string, label: string, ids: number[]): Promise<{ label: string; events: Event[]; peak: number }> {
  const events: Event[] = [];
  const children: ChildProcess[] = [];
  const logs: string[] = [];
  const ready: Promise<void>[] = [];
  const exits: Promise<void>[] = [];
  let timer: NodeJS.Timeout | undefined;
  try {
    ids.forEach((id, index) => {
      const child = spawn(process.execPath,
        ["--import", "tsx", "labs/c01e01/worker.ts", String(id), `${label}-${index + 1}`],
        { cwd: root, env: environment(url), stdio: ["ignore", "pipe", "pipe", "ipc"] });
      children.push(child);
      child.stdout?.on("data", (data) => logs.push(`[${label}-${index + 1}] ${data}`));
      child.stderr?.on("data", (data) => logs.push(`[${label}-${index + 1}] ${data}`));
      ready.push(new Promise((done, reject) => {
        child.on("message", (event: Event) => {
          events.push(event);
          if (event.event === "ready") done();
        });
        child.on("error", reject);
        child.on("exit", () => reject(new Error("Worker exited before ready")));
      }));
      exits.push(new Promise((done, reject) => {
        child.on("error", reject);
        child.on("exit", (code) => code === 0 ? done() : reject(new Error(`Worker failed (${code}); see ${label}.log`)));
      }));
    });
    // Attach handlers to readiness and exits immediately, including early failures.
    const work = Promise.all([
      Promise.all(ready).then(() => children.forEach((child) => child.send("go"))),
      Promise.all(exits),
    ]);
    await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Wave ${label} timed out`)), timeout);
    })]);
  } finally {
    clearTimeout(timer);
    for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
    await writeFile(resolve(artifacts, `${label}.log`), logs.join(""));
  }
  events.sort((a, b) => a.time - b.time);
  const active = new Set<string>();
  let peak = 0;
  for (const event of events) {
    if (event.event === "entered") active.add(event.requestId);
    if (event.event === "finished" || event.event === "failed") active.delete(event.requestId);
    peak = Math.max(peak, active.size);
  }
  return { label, events, peak };
}

async function experiment(verify: boolean): Promise<void> {
  const url = labUrl();
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await mkdir(artifacts, { recursive: true });
    await seed(client);
    const baseline = await wave(url, "baseline", [1]);
    const competing = await wave(url, "same-brand", [2, 2]);
    const independent = await wave(url, "different-brands", [3, 4]);
    const rows = (await client.query(`SELECT b.id, b.scan_status,
      count(v.id)::int AS result_rows, count(DISTINCT v.model_id)::int AS models
      FROM brands b LEFT JOIN visibility_runs v ON v.brand_id = b.id
      WHERE b.user_id = 'course-c01e01' GROUP BY b.id ORDER BY b.id`)).rows;
    const rowCount = (id: number) => rows.find((row) => row.id === id)?.result_rows;
    const healthy = baseline.peak === 1 && rowCount(1) === 4
      && independent.peak === 2 && rowCount(3) === 4 && rowCount(4) === 4
      && rows.every((row) => row.scan_status === "completed");
    const invariantHolds = competing.peak <= 1 && rowCount(2) === rowCount(1);
    const evidence = { recordedAt: new Date().toISOString(), boundary: "direct engine / two OS processes / real PostgreSQL",
      fakeDelayMs: 1200, baseline, competing, independent, rows, healthy, invariantHolds };
    await writeFile(resolve(artifacts, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
    console.table(rows);
    console.table([baseline, competing, independent].map(({ label, peak }) => ({ scenario: label, overlappingScanBodies: peak })));
    console.log(`Controls: ${healthy ? "PASS" : "FAIL"}; same-brand invariant: ${invariantHolds ? "PASS" : "FAIL"}`);
    console.log("Evidence: labs/c01e01/evidence.json (includes process IDs and event timeline)");
    if (!healthy) throw new Error("Lab controls failed; do not interpret this as a reproduced race");
    if (verify && !invariantHolds) process.exitCode = 1;
    if (!verify && invariantHolds) console.log("No violation observed. Investigate whether the implementation now enforces the invariant.");
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  switch (command) {
    case "up": return up();
    case "reproduce": return experiment(false);
    case "verify": return experiment(true);
    case "evidence": console.log(await readFile(resolve(artifacts, "evidence.json"), "utf8")); return;
    case "sql": {
      labUrl();
      const result = spawnSync("docker", ["exec", "-it", container, "psql", "-U", "lab", "-d", "aeoplanets_c01e01"], { stdio: "inherit" });
      process.exitCode = result.status ?? 1;
      return;
    }
    case "down":
      if (ownedContainer()) docker(["rm", "-f", container]);
      console.log("Removed only the labelled lab container; local evidence retained."); return;
    default:
      console.log("npm run lab:c01e01 -- up | reproduce | verify | evidence | sql | down");
      if (command !== "help") process.exitCode = 1;
  }
}

// One controller at a time: scenario reseeding is intentionally not concurrent.
const { open, unlink } = await import("node:fs/promises");
await mkdir(artifacts, { recursive: true });
const lockPath = resolve(artifacts, "controller.lock");
const lock = await open(lockPath, "wx").catch(() => {
  throw new Error("Another lab controller is active. If it crashed, confirm it stopped before removing labs/c01e01/controller.lock");
});
try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await lock.close();
  await unlink(lockPath);
}
