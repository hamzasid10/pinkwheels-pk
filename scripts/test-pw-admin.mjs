import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const src = readFileSync('src/integrations/supabase/pink-wheel-admin.server.ts','utf8')
 .replace(/^import .*$/gm,'').replaceAll('import.meta.env','build').replace('export const supabaseAdmin = adminForBuild();','adminForBuild()');
const code=stripTypeScriptTypes(src);
const target='https://vdvigmaqvjtxvtttldwf.supabase.co';
const key='sb_secret_test_fixture';
const old = {};
let req;
function run(client,server,secret,mode='production'){
  return vm.runInNewContext(code,{
    originalAdmin:old,Request,URL,
    build:{VITE_SUPABASE_URL:client,MODE:mode},
    process:{env:{SUPABASE_URL:server,PW_SUPABASE_SECRET_KEY:secret,SUPABASE_SERVICE_ROLE_KEY:'sb_secret_old_fixture'}},
    createClient:(url,apiKey,opts)=>{assert.equal(url,target);assert.equal(apiKey,key);return opts.global.fetch},
    fetch:(request,options)=>{assert.equal(options.redirect,'error');req=request;return new Response('ok')}
  });
}
assert.equal(run('old','old',key),old);
for(const args of [[target,target,undefined],[target,'old',key],['old',target,key],['old','old',key,'pinkwheel'],[target,target,'sb_publishable_test']]){
 assert.throws(()=>run(...args),/Invalid Pink Wheel/);
}
const send=run(target,target,key);
await send(target+'/rest/v1/test',{method:'POST',body:'{}',headers:{Authorization:'Bearer '+key}});
assert.equal(req.headers.get('authorization'),null);
assert.equal(req.headers.get('apikey'),key);
assert.equal(await req.text(),'{}');
assert.throws(()=>send('https://example.invalid/'),/Unexpected Supabase/);
console.log('Server routing, host isolation and request assertions passed');
