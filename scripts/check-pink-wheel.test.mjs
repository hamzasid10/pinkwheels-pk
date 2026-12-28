import assert from "node:assert/strict";
import {spawnSync} from 'node:child_process';
const mock = `
globalThis.fetch = async (url,opts) => {
 if(!url.startsWith("https://vdvigmaqvjtxvtttldwf.supabase.co/")) throw Error("wrong host");
 let data = url.endsWith("/auth/v1/settings") ? {external:{google:true,email:true,apple:!process.env.NOAPPLE}} : url.includes("bucket") ? {public:!!process.env.PUBLIC_BUCKET,file_size_limit:10485760} : url.includes("rest/v1") ? ["car","bike","scooty"].map(vehicle=>({vehicle})) : {};
 return Response.json(data, {status:process.env.NOADMIN && url.includes("admin/users")?401:200});
};
await import("./scripts/check-pink-wheel.mjs");
`;
const env={LOVABLE_API_KEY:"fixture",GOOGLE_API_KEY:"fixture",GOOGLE_MAPS_API_KEY:"fixture",TWILIO_API_KEY:"fixture",SUPABASE_SERVICE_ROLE_KEY:"sb_secret_test_fixture"};
for (const changes of [{},{SUPABASE_URL:'https://example.invalid'},{SUPABASE_SERVICE_ROLE_KEY:''},{VITE_SERVICE_ROLE_KEY:"unsafe"},{NOADMIN:'1'},{PUBLIC_BUCKET:'1'},{NOAPPLE:'1'},{TWILIO_API_KEY:''}]){
 const result=spawnSync(process.execPath,['--env-file=.env.pinkwheel','--input-type=module','-e',mock],{env:{...env,...changes},encoding:"utf8"});
 assert.equal(result.status,Object.keys(changes).length?1:0,result.stderr);
 assert.ok(!result.stderr.includes('sb_secret_test_fixture'));
}
console.log("8 mocked configuration checks passed");
