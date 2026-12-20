import assert from "node:assert/strict";
import {execFileSync, spawnSync} from "node:child_process";

function cli(...args) {
  // Startup/status may include keys. Keep raw output in process memory.
  const r = spawnSync("supabase", args, {encoding:"utf8", maxBuffer:32*1024*1024});
  if (r.status !== 0) {
    const lines=(r.stderr+"\n"+r.stdout).split("\n");
    const safe=lines.filter(l=>/error|failed|no space|unhealthy|denied|timeout/i.test(l) &&
      !/password|secret|bearer|token|eyJ|apikey|sb_|:\/\/[^ ]+@/i.test(l));
    throw Error("supabase "+args[0]+" failed: "+safe.slice(-5).join(" ").slice(0,1200));
  }
  return r.stdout;
}
console.log("Supabase CLI",cli("--version").trim());
cli("start");
let first;
for (let build=1;build<=2;build++){
  console.log("Resetting runner-local database for build",build);
  cli("db","reset");
  const raw=cli("status","-o","env");
  const vars=Object.fromEntries(raw.split(/\r?\n/).flatMap(line=>{
    const match=line.match(/^([A-Z_0-9]+)="([^"]*)"$/);
    return match?[[match[1],match[2]]]:[];
  }));
  function endpoint(key,port){
    const url=new URL(vars[key]);
    assert(["localhost","127.0.0.1"].includes(url.hostname) && url.port===port,"Unexpected local endpoint "+key);
    return url;
  }
  endpoint("API_URL","54321");
  const password=decodeURIComponent(endpoint("DB_URL","54322").password);
  const env={...process.env,LOCAL_DB_PASSWORD:password,LOCAL_ANON_KEY:vars.ANON_KEY,LOCAL_SERVICE_KEY:vars.SERVICE_ROLE_KEY};
  for(const k of ["LOCAL_DB_PASSWORD","LOCAL_ANON_KEY","LOCAL_SERVICE_KEY"]){
    assert(env[k],"Missing local status field "+k);
    console.log("::add-mask::"+env[k]);
  }
  for(const path of ["/auth/v1/health","/rest/v1/","/storage/v1/bucket"]){
    const r=await fetch("http://127.0.0.1:54321"+path,{redirect:"error",headers:{apikey:env.LOCAL_SERVICE_KEY,Authorization:"Bearer "+env.LOCAL_SERVICE_KEY}});
    assert(r.ok,"Service readiness failed: "+path+" "+r.status);
  }
  const result=execFileSync(process.execPath,["scripts/validate-content.mjs"],{env,encoding:"utf8",stdio:["ignore","pipe","inherit"]});
  const digest=result.match(/rollback: ([a-f0-9]{64})/)?.[1];
  assert(digest,"Missing validated export digest");
  console.log(result.trim());
  if(first)assert.equal(digest,first,"Clean rebuild artifacts differ");
  first=digest;
  execFileSync(process.execPath,["scripts/test-local-services.mjs"],{env,stdio:"inherit"});
  execFileSync(process.execPath,["admin/integration.mjs"],{env,stdio:"inherit"});
}
