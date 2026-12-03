// Isolated probe: ordering between the idempotency cache and route authorization.
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import express from 'express';
import { once } from 'node:events';

const prefix = 'aeoplanets-idempotency-adversarial-20261111';
function port(service: string, internal: string) {
  const r = spawnSync('docker', ['port', `${prefix}-${service}`, internal], { encoding: 'utf8' });
  if (r.status || !/^127\.0\.0\.1:\d+\s*$/.test(r.stdout)) throw Error('Unsafe container binding');
  return r.stdout.trim();
}
process.env.DATABASE_URL = `postgresql://lab:lab@${port('pg', '5432/tcp')}/idempotency_adversarial`;
process.env.REDIS_URL = `redis://${port('redis', '6379/tcp')}`;
process.env.FAKE_AI = '1'; process.env.FAKE_AI_DELAY_MS = '50'; process.env.FAKE_AI_ERROR_RATE = '0';
process.env.OPENAI_DIRECT_KEY = 'lab-only'; process.env.GEMINI_API_KEY = 'lab-only';

process.on('unhandledRejection', (e: any) => console.log('UNHANDLED_REJECTION', String(e?.message ?? e)));
const { pool } = await import('../../server/db');
const { storage } = await import('../../server/storage');
const admission = await import('../../server/services/ai-jobs/admission');
const { redis } = await import('../../server/services/cache');
const { perceptionAnalyzer } = await import('../../server/perception-analyzer');
const { coverageAnalyzer } = await import('../../server/coverage-analyzer');
const { readabilityAuditor } = await import('../../server/readability-auditor');
perceptionAnalyzer.analyze = async () => {};
coverageAnalyzer.analyze = async () => {};
readabilityAuditor.audit = async () => {};
const engine = await import('../../server/assessment-engine');
const { withAuthedIdempotency } = await import('../../server/middlewares/idempotency');
const { sendAiJobInFlightError } = await import('../../server/services/ai-jobs/in-flight');

await pool.query("INSERT INTO users (id,email,role) VALUES ('auth-a','auth-a@example.com','owner'),('auth-b','auth-b@example.com','owner') ON CONFLICT DO NOTHING");
const b = await pool.query("INSERT INTO brands (user_id,domain,company_name,category) VALUES ('auth-a',$1,'Auth A','database tools') RETURNING id", [`auth-${Date.now()}.example.com`]);
const brand = b.rows[0].id;
const t = await pool.query("INSERT INTO tracked_terms (brand_id,user_id,term) VALUES ($1,'auth-a','database tools') RETURNING id", [brand]);
await pool.query("INSERT INTO user_questions (tracked_term_id,user_id,question,search_volume) VALUES ($1,'auth-a','Which database tools should a small team evaluate?',100)", [t.rows[0].id]);

const source = await readFile('server/routes.ts', 'utf8');
const start = source.indexOf("  app.post('/api/brands/:id/scan',");
const bodyStart = source.indexOf('async (req, res) => {', start) + 'async (req, res) => {'.length;
const end = source.indexOf('\n  });', bodyStart);
const body = source.slice(bodyStart, end).replace("await import('./assessment-engine')", 'scanModule');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const handler = new AsyncFunction('req', 'res', 'storage', 'getOwnerIdForBrands', 'checkBrandOwnership', 'ensureAiJobReservation', 'registerAiJobBackgroundWork', 'OPENAI_WEB_SEARCH_METER', 'sendAiUsageCapError', 'sendAiJobInFlightError', 'scanModule', body);
const { OPENAI_WEB_SEARCH_METER } = await import('../../shared/ai-billing');
const owner = (req: any) => req.headers['x-test-owner'] || 'auth-a';

const app = express(); app.use(express.json());
app.use((req:any,_res:any,next:any)=>{ req.user = { id: owner(req) }; next(); });
app.post('/api/brands/:id/scan', (req, res, next) => admission.runWithAiJobAdmission(owner(req), () => { admission.attachAiJobAdmissionToResponse(res); next(); }, { feature: 'visibility_scan', getReservationCost: async () => 1000, getMaxOvershootCost: async () => 1000 }), withAuthedIdempotency, (req, res) => handler(req, res, storage, owner, (r: any, b: any) => b.userId === owner(r), admission.ensureAiJobReservation, admission.registerAiJobBackgroundWork, OPENAI_WEB_SEARCH_METER, () => false, sendAiJobInFlightError, engine));

const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
const p = (server.address() as any).port;
async function send(key: string, who: string) {
  const r = await fetch(`http://127.0.0.1:${p}/api/brands/${brand}/scan`, { method: 'POST', headers: { 'x-test-owner': who, 'Idempotency-Key': key } });
  const text = await r.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = text.replace(/\s+/g, ' ').slice(0, 140); }
  return { who, key, status: r.status, body };
}
async function jobs() { return (await pool.query("SELECT count(*)::int n FROM ai_jobs WHERE brand_id=$1", [brand])).rows[0].n; }
async function rows() { return (await pool.query("SELECT count(*)::int n FROM visibility_runs WHERE brand_id=$1", [brand])).rows[0].n; }

const out: any = { brand, steps: [] };
const keyB = `auth-probe-${Date.now()}`;
out.steps.push({ label: 'B (not owner), first use of key', result: await send(keyB, 'auth-b'), jobs: await jobs() });
out.steps.push({ label: 'A (owner), same key as B', result: await send(keyB, 'auth-a'), jobs: await jobs() });
out.steps.push({ label: 'B again, same key', result: await send(keyB, 'auth-b'), jobs: await jobs() });

const keyA = `${keyB}-owner`;
out.steps.push({ label: 'A (owner), new key', result: await send(keyA, 'auth-a'), jobs: await jobs() });
out.steps.push({ label: 'B (not owner), key owned by A', result: await send(keyA, 'auth-b'), jobs: await jobs() });

await new Promise((r) => setTimeout(r, 1500));
out.final = { rows: await rows(), jobs: await jobs() };
out.cache = await Promise.all((await redis.keys('idempotency:auth-probe*')).map(async (k) => ({ key: k, value: await redis.get(k) })));
console.log(JSON.stringify(out, null, 2));
server.close(); await redis.quit(); await pool.end();
