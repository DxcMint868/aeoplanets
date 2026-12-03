import express from 'express';
import { once } from 'node:events';
import { appendFile } from 'node:fs/promises';
const {redis}=await import('../../server/services/cache');
const {withAuthedIdempotency}=await import('../../server/middlewares/idempotency');
const app=express();
// Stand-in for isAuthenticated: the wired middleware reads req.user.id.
app.use((req:any,_res:any,next:any)=>{req.user={id:'redis-probe'};next();});
app.post('/scan',withAuthedIdempotency,async (_req,res)=>{
  await appendFile('labs/c01e02/adversarial-redis-effects.jsonl',JSON.stringify({effect:'accepted-synthetic-job',at:Date.now()})+'\n');
  res.status(202).json({accepted:true});
});
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
if(process.argv.includes('--disconnected')) redis.destroy();
const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/scan`,{method:'POST',headers:{'Idempotency-Key':'write-failure'}});
console.log(response.status,await response.text());
await new Promise(r=>setTimeout(r,200));
server.close();if(redis.isOpen) await redis.quit();
