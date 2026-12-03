import { apiRequest } from '../../client/src/lib/queryClient';
const requests:any[]=[];
globalThis.fetch=async (url:any,init:any)=>{requests.push({url,...init});return new Response('{}',{status:202});};
await apiRequest('POST','/api/brands/1/scan',undefined,'stable-key');
await apiRequest('POST','/api/brands/1/scan',{},'stable-key');
await apiRequest('POST','/api/brands/1/scan',{},'stable-key');
console.log(JSON.stringify(requests,null,2));
