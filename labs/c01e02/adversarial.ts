// Isolated adversarial probe. Does not load .env or the deliberately incomplete lab adapter.
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import express from 'express';
import { once } from 'node:events';
// Production registers these in server/index.ts; without one here a rejected
// promise kills the probe instead of being recorded as an incident.
const processFaults: string[] = [];
process.on('unhandledRejection', (reason: any) => { processFaults.push(String(reason?.message ?? reason)); console.log('UNHANDLED_REJECTION', String(reason?.message ?? reason)); });
const prefix = 'aeoplanets-idempotency-adversarial-20261111';
function port(service: string, internal: string) {
  const r = spawnSync('docker', ['port', `${prefix}-${service}`, internal], {encoding:'utf8'});
  if (r.status || !/^127\.0\.0\.1:\d+\s*$/.test(r.stdout)) throw Error('Unsafe container binding');
  return r.stdout.trim();
}
process.env.DATABASE_URL = `postgresql://lab:lab@${port('pg','5432/tcp')}/idempotency_adversarial`;
process.env.REDIS_URL = `redis://${port('redis','6379/tcp')}`;
process.env.FAKE_AI = '1'; process.env.FAKE_AI_DELAY_MS = '250'; process.env.FAKE_AI_ERROR_RATE = '0';
process.env.OPENAI_DIRECT_KEY = 'lab-only'; process.env.GEMINI_API_KEY = 'lab-only';
const { pool } = await import('../../server/db');
const { storage } = await import('../../server/storage');
const admission = await import('../../server/services/ai-jobs/admission');
const { redis } = await import('../../server/services/cache');
// Same explicit no-network secondary-analysis boundary as course lab.
const { perceptionAnalyzer } = await import('../../server/perception-analyzer');
const { coverageAnalyzer } = await import('../../server/coverage-analyzer');
const { readabilityAuditor } = await import('../../server/readability-auditor');
perceptionAnalyzer.analyze = async () => {};
coverageAnalyzer.analyze = async () => {};
readabilityAuditor.audit = async () => {};
const engine = await import('../../server/assessment-engine');
const { withAuthedIdempotency } = await import('../../server/middlewares/idempotency');
const { sendAiJobInFlightError } = await import('../../server/services/ai-jobs/in-flight');
await pool.query("INSERT INTO users (id,email,role) VALUES ('adversarial-a','adversarial-a@example.com','owner'),('adversarial-b','adversarial-b@example.com','owner') ON CONFLICT DO NOTHING");
const brands = [];
for (let i=0;i<2;i++) {
  const b = await pool.query("INSERT INTO brands (user_id,domain,company_name,category) VALUES ($1,$2,$3,'database tools') RETURNING id", ['adversarial-a',`adversarial-${Date.now()}-${i}.example.com`,`Adversarial ${i}`]);
  const id = b.rows[0].id; brands.push(id);
  const t = await pool.query("INSERT INTO tracked_terms (brand_id,user_id,term) VALUES ($1,'adversarial-a','database tools') RETURNING id",[id]);
  await pool.query("INSERT INTO user_questions (tracked_term_id,user_id,question,search_volume) VALUES ($1,'adversarial-a','Which database tools should a small team evaluate?',100)",[t.rows[0].id]);
}
// Extract latest production handler verbatim; sole import seam supplies the real engine.
const source = await readFile('server/routes.ts','utf8');
const start = source.indexOf("  app.post('/api/brands/:id/scan',");
const bodyStart = source.indexOf('async (req, res) => {',start)+'async (req, res) => {'.length;
const end = source.indexOf("\n  });",bodyStart);
const body = source.slice(bodyStart,end).replace("await import('./assessment-engine')",'scanModule');
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const handler = new AsyncFunction('req','res','storage','getOwnerIdForBrands','checkBrandOwnership','ensureAiJobReservation','registerAiJobBackgroundWork','OPENAI_WEB_SEARCH_METER','sendAiUsageCapError','sendAiJobInFlightError','scanModule',body);
const { OPENAI_WEB_SEARCH_METER } = await import('../../shared/ai-billing');
const owner = (req:any) => req.headers['x-test-owner'] || 'adversarial-a';
const app = express(); app.use(express.json());
// Stand-in for isAuthenticated: the route middleware now reads req.user.id.
app.use((req:any,_res:any,next:any)=>{ req.user = { id: owner(req) }; next(); });
app.post('/api/brands/:id/scan',(req,res,next) => admission.runWithAiJobAdmission(owner(req),()=>{admission.attachAiJobAdmissionToResponse(res);next();},{feature:'visibility_scan',getReservationCost:async()=>1000,getMaxOvershootCost:async()=>1000}),withAuthedIdempotency,(req,res)=>handler(req,res,storage,owner,(r:any,b:any)=>b.userId===owner(r),admission.ensureAiJobReservation,admission.registerAiJobBackgroundWork,OPENAI_WEB_SEARCH_METER,()=>false,sendAiJobInFlightError,engine));
async function listen() {const s=app.listen(0,'127.0.0.1');await once(s,'listening');return s;}
let server = await listen();
async function send(key?:string,brand=brands[0],who='adversarial-a') {
  const p=(server.address() as any).port;
  const r=await fetch(`http://127.0.0.1:${p}/api/brands/${brand}/scan`,{method:'POST',headers:{'x-test-owner':who,...(key?{'Idempotency-Key':key}:{})}});
  return {status:r.status,body:await r.json()};
}
async function state() {
  return {rows:(await pool.query('SELECT brand_id,count(*)::int AS n FROM visibility_runs WHERE brand_id=ANY($1) GROUP BY brand_id ORDER BY brand_id',[brands])).rows,jobs:(await pool.query("SELECT brand_id,status,count(*)::int AS n FROM ai_jobs WHERE brand_id=ANY($1) GROUP BY brand_id,status ORDER BY brand_id,status",[brands])).rows,keys:await redis.keys('*')};
}
async function settled() {for(let i=0;i<200;i++){const r=await pool.query("SELECT count(*)::int n FROM ai_jobs WHERE brand_id=ANY($1) AND status='reserved'",[brands]);if(!r.rows[0].n)return;await new Promise(r=>setTimeout(r,50));}throw Error('Unsettled work');}
const evidence:any={boundary:'Actual production middleware + extracted production scan handler + real admission/reservation/scan engine. Synthetic identity; fixed reservation estimates; secondary analyzers no-op; fake providers; no .env.',brands,tests:[]};
async function record(name:string,run:()=>Promise<any>){const before=await state();const responses=await run();await settled();await redis.ping();evidence.tests.push({name,before,responses,after:await state()});console.log(name,JSON.stringify(evidence.tests.at(-1)));}
const key=`adversarial-${Date.now()}`;
try {
  await record('dashboard-exact-request-no-body-no-header',()=>send());
  await record('baseline',()=>send(key));
  await record('completed-replay',()=>send(key));
  await new Promise<void>(r=>server.close(()=>r()));server=await listen();
  await record('completed-replay-after-http-restart',()=>send(key));
  await record('concurrent-same-key-8',()=>Promise.all(Array.from({length:8},()=>send(key+'-concurrent'))));
  await record('different-key-new-intent',()=>send(key+'-new'));
  await record('same-key-different-brand',()=>send(key,brands[1]));
  await record('unauthorized-other-owner',()=>send(key,brands[0],'adversarial-b'));
  await record('not-found',()=>send(key+'-404',2147483000));
  await record('repeat-not-found',()=>send(key+'-404',2147483000));
  evidence.processFaults=processFaults;
  evidence.cache=await Promise.all((await redis.keys('*')).map(async key=>({key,ttl:await redis.ttl(key),value:await redis.get(key)})));
} finally {
  await writeFile('labs/c01e02/adversarial-evidence.json',JSON.stringify(evidence,null,2));
  await new Promise<void>(r=>server.close(()=>r()));await redis.quit();await pool.end();
}
