import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, request, type Server } from "node:http";
import { mkdir, open, readFile, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import pg from "pg";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = resolve(root, "labs/c01e02");
const name = "aeoplanets-c01e02-lab";
const command = process.argv[2] ?? "help";
const timeout = 60_000;
const events: Record<string, unknown>[] = [];
const output: string[] = [];
const clients = new Set<ChildProcess>();
const proxies = new Set<Server>();
const record = (event: string, data: Record<string, unknown> = {}) => events.push({ event, time: Date.now(), ...data });

function docker(args: string[]): string {
  const result = spawnSync("docker", args, { encoding: "utf8", timeout });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  return result.stdout.trim();
}
function exists(): boolean {
  const found = spawnSync("docker", ["inspect", "--format", '{{index .Config.Labels "aeoplanets.course"}}', name], { encoding: "utf8" });
  if (found.status !== 0) return false;
  if (found.stdout.trim() !== "c01e02") throw new Error("Refusing non-lab container");
  return true;
}
function url(): string {
  if (!exists()) throw new Error("Run npm run lab:c01e02 -- up first");
  const port = docker(["port", name, "5432/tcp"]);
  if (!/^127\.0\.0\.1:\d+$/.test(port)) throw new Error("Unexpected database port binding");
  return `postgresql://lab:lab@${port}/aeoplanets_c01e02`;
}
function env(): NodeJS.ProcessEnv {
  return { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "test",
    DATABASE_URL: url(), AEOPLANETS_LAB: "c01e02", FAKE_AI: "1",
    FAKE_AI_DELAY_MS: "1500", FAKE_AI_ERROR_RATE: "0",
    OPENAI_DIRECT_KEY: "lab-only", GEMINI_API_KEY: "lab-only" };
}
async function waitFor(check: () => Promise<boolean>, description: string): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${description}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}
async function up(): Promise<void> {
  if (!exists()) docker(["run", "-d", "--name", name, "--label", "aeoplanets.course=c01e02",
    "-e", "POSTGRES_USER=lab", "-e", "POSTGRES_PASSWORD=lab", "-e", "POSTGRES_DB=aeoplanets_c01e02",
    "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
  else docker(["start", name]);
  await waitFor(async () => spawnSync("docker", ["exec", name, "pg_isready", "-U", "lab"], { stdio: "ignore" }).status === 0, "PostgreSQL readiness");
  const schema = spawnSync(resolve(root, "node_modules/.bin/drizzle-kit"), ["push", "--force"],
    { cwd: root, env: env(), encoding: "utf8", timeout });
  await writeFile(resolve(folder, "schema.log"), schema.stdout + schema.stderr);
  if (schema.error || schema.status !== 0) throw new Error("Schema failed: see schema.log");
  console.log("Ready. Run npm run lab:c01e02 -- reproduce");
}
async function seed(db: pg.Client): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS lab_e02_events (
    id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(),
    attempt_id text, request_key text, brand_id integer, event text NOT NULL,
    operation_id text, detail text)`);
  await db.query("TRUNCATE lab_e02_events RESTART IDENTITY");
  await db.query("DELETE FROM users WHERE id='course-c01e02'");
  await db.query("INSERT INTO users (id,email,role) VALUES ('course-c01e02','c01e02@example.com','owner')");
  for (let id = 1; id <= 3; id++) {
    await db.query(`INSERT INTO brands (id,user_id,domain,company_name,category)
      VALUES ($1,'course-c01e02',$2,$3,'database tools')`, [id, `e02-${id}.example.com`, `Episode Two ${id}`]);
    const term = await db.query(`INSERT INTO tracked_terms (brand_id,user_id,term)
      VALUES ($1,'course-c01e02','database tools') RETURNING id`, [id]);
    await db.query(`INSERT INTO user_questions (tracked_term_id,user_id,question)
      VALUES ($1,'course-c01e02','Which database tools should a small team evaluate?')`, [term.rows[0].id]);
  }
}
async function start(): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(process.execPath, ["--import", "tsx", "labs/c01e02/server.ts"],
    { cwd: root, env: env(), stdio: ["ignore", "pipe", "pipe", "ipc"] });
  clients.add(child);
  child.stdout?.on("data", (chunk) => output.push(`[${child.pid}] ${chunk}`));
  child.stderr?.on("data", (chunk) => output.push(`[${child.pid}] ${chunk}`));
  return new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error("HTTP adapter startup timed out")), timeout);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Adapter exited: ${code}`)); });
    child.on("message", (message: Record<string, unknown>) => {
      record("adapter", message);
      if (message.event === "ready") { clearTimeout(timer); done({ child, port: Number(message.port) }); }
    });
  });
}
async function stop(child: ChildProcess): Promise<void> {
  await new Promise<void>((done, reject) => {
    const timer = setTimeout(() => reject(new Error("Adapter shutdown timed out")), timeout);
    child.once("exit", (code) => { clearTimeout(timer); clients.delete(child); code === 0 ? done() : reject(new Error(`Adapter exit ${code}`)); });
    child.send("stop");
  });
}
async function proxy(port: number, beforeDrop: () => Promise<void>): Promise<number> {
  // One-shot response loss, strictly AFTER a complete upstream 202 was received.
  let dropNext = true;
  const server = createServer((req, res) => {
    const drop = dropNext; dropNext = false;
    const upstream = request({ host: "127.0.0.1", port, method: req.method, path: req.url, headers: req.headers }, (reply) => {
      const chunks: Buffer[] = [];
      reply.on("data", (chunk: Buffer) => chunks.push(chunk));
      reply.on("error", () => res.destroy());
      reply.on("end", () => {
        void (async () => {
          const body = Buffer.concat(chunks).toString();
          record("proxy_upstream_response", { status: reply.statusCode, body, drop });
          if (drop && reply.statusCode === 202) {
            await beforeDrop();
            record("proxy_dropped_response");
            res.destroy();
          } else { res.writeHead(reply.statusCode ?? 502, reply.headers); res.end(body); }
        })().catch((error) => { record("proxy_error", { error: String(error) }); res.destroy(); });
      });
    });
    upstream.on("error", (error) => { record("proxy_error", { error: String(error) }); res.destroy(); });
    req.pipe(upstream);
  });
  proxies.add(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No proxy address");
  return address.port;
}
async function send(port: number, brand: number, key: string, expectLost = false): Promise<string | undefined> {
  return new Promise((done, reject) => {
    const req = request({ host: "127.0.0.1", port, method: "POST", path: `/brands/${brand}/scan`,
      headers: { "Idempotency-Key": key, Connection: "close" } }, (res) => {
      let body = "";
      res.on("data", (data) => body += data);
      res.on("error", reject);
      res.on("end", () => {
        record("client_response", { brand, key, status: res.statusCode, body });
        if (expectLost || res.statusCode !== 202) reject(new Error(`Unexpected HTTP outcome: ${res.statusCode} ${body}`));
        else { try { done(JSON.parse(body).operationId); } catch (error) { reject(error); } }
      });
    });
    req.setTimeout(timeout, () => req.destroy(new Error("Client deadline exceeded")));
    req.on("error", (error: NodeJS.ErrnoException) => {
      record("client_network_error", { brand, key, code: error.code, error: error.message });
      if (expectLost && error.code === "ECONNRESET") done(undefined); else reject(error);
    });
    req.end();
  });
}
async function experiment(): Promise<void> {
  const db = new pg.Client({ connectionString: url() });
  await db.connect();
  try {
    await seed(db);
    const count = async (brand: number) => Number((await db.query("SELECT count(*) FROM visibility_runs WHERE brand_id=$1", [brand])).rows[0].count);
    const settled = async () => {
      await waitFor(async () => {
        const result = await db.query(`SELECT
          (SELECT count(*) FROM lab_e02_events WHERE event='accepted') AS accepted,
          (SELECT count(*) FROM lab_e02_events WHERE event IN ('callback_completed','callback_failed')) AS finished`);
        return Number(result.rows[0].accepted) > 0 && result.rows[0].accepted === result.rows[0].finished;
      }, "all accepted callbacks settled");
    };
    let app = await start();
    // Healthy baseline.
    await send(app.port, 1, "baseline"); await settled();
    const baseline = await count(1);
    // Fault: upstream accepted the request, response lost while computation runs.
    const p = await proxy(app.port, async () => {
      await waitFor(async () => Number((await db.query("SELECT count(*) FROM lab_e02_events WHERE brand_id=2 AND event='scan_started'")).rows[0].count) > 0, "scan entry before response loss");
    });
    await send(p, 2, "customer-action-A", true);
    await send(p, 2, "customer-action-A"); await settled();
    const afterInFlightRetry = await count(2);
    const firstAccepted = (await db.query("SELECT operation_id FROM lab_e02_events WHERE brand_id=2 AND event='accepted' ORDER BY id LIMIT 1")).rows[0].operation_id;
    // Lose all adapter memory, NOT database state. Retry after original finished.
    await stop(app.child); app = await start();
    const replayId = await send(app.port, 2, "customer-action-A"); await settled();
    const afterCompletedRetry = await count(2);
    // New intent on the SAME brand must remain possible.
    const freshId = await send(app.port, 2, "customer-action-B"); await settled();
    const afterNewIntent = await count(2);
    await send(app.port, 3, "unrelated-customer-action"); await settled();
    const unrelated = await count(3);
    await stop(app.child);
    const audit = (await db.query("SELECT * FROM lab_e02_events ORDER BY id")).rows;
    const ids = audit.filter((row) => row.brand_id === 2 && row.request_key === "customer-action-A" && row.event === "accepted").map((row) => row.operation_id);
    const controlsPass = baseline === 4 && unrelated === 4
      && afterNewIntent - afterCompletedRetry === 4 && freshId !== replayId
      && audit.every((row) => row.event !== "callback_failed")
      && events.filter((row) => row.event === "proxy_dropped_response").length === 1;
    const assertions = {
      inFlightRetryAddsNoAnswers: afterInFlightRetry === baseline,
      completedRetryAddsNoAnswers: afterCompletedRetry === afterInFlightRetry,
      sameLogicalOperationReturned: ids.length === 3 && ids.every((id) => id === firstAccepted),
    };
    const passes = controlsPass && Object.values(assertions).every(Boolean);
    const checkpoints = [
      { checkpoint: "Baseline: brand 1, one attempt", saved_answers: baseline },
      { checkpoint: "Brand 2: original + in-flight retry", saved_answers: afterInFlightRetry },
      { checkpoint: "Brand 2: same action retried after restart", saved_answers: afterCompletedRetry },
      { checkpoint: "Brand 2: new intentional scan", saved_answers: afterNewIntent },
      { checkpoint: "Unrelated brand 3 control", saved_answers: unrelated },
    ];
    await writeFile(resolve(folder, "evidence.json"), JSON.stringify({ recordedAt: new Date().toISOString(),
      boundary: "lab HTTP adapter + actual scan engine; NOT production Express admission", checkpoints,
      controlsPass, assertions, passes, transportEvents: events, databaseEvents: audit }, null, 2) + "\n");
    console.table(checkpoints);
    console.table(assertions);
    console.log(`Controls: ${controlsPass ? "PASS" : "FAIL"}; replay contract: ${passes ? "PASS" : "FAIL"}`);
    console.log("Evidence: labs/c01e02/evidence.json; adapter output: labs/c01e02/server.log");
    if (!controlsPass) throw new Error("Invalid experiment: healthy control failed");
    if (command === "verify" && !passes) process.exitCode = 1;
  } finally {
    for (const server of proxies) { server.closeAllConnections(); server.close(); }
    for (const child of clients) child.kill("SIGKILL");
    await writeFile(resolve(folder, "server.log"), output.join(""));
    await db.end();
  }
}
await mkdir(folder, { recursive: true });
const lockPath = resolve(folder, "controller.lock");
const lock = await open(lockPath, "wx");
try {
  if (command === "up") await up();
  else if (command === "reproduce" || command === "verify") await experiment();
  else if (command === "evidence") console.log(await readFile(resolve(folder, "evidence.json"), "utf8"));
  else if (command === "sql") {
    url();
    const result = spawnSync("docker", ["exec", "-it", name, "psql", "-U", "lab", "-d", "aeoplanets_c01e02"], { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  } else if (command === "down") { if (exists()) docker(["rm", "-f", name]); }
  else console.log("npm run lab:c01e02 -- up | reproduce | verify | evidence | sql | down");
} catch (error) {
  console.error(error); process.exitCode = 1;
} finally {
  await lock.close(); await unlink(lockPath);
}
