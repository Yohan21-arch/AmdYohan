import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { snapshot, base } from './snapshot.mjs';

const { RELEASE_ID:id, SOURCE_SHA:source, SNAPSHOT_SHA256:digest, RELEASE_DB_PASSWORD:password }=process.env;
const mode=process.argv[2];
assert(['authorize','record'].includes(mode));
assert(/^[a-f0-9-]{36}$/.test(id) && /^[a-f0-9]{40}$/.test(source) && /^[a-f0-9]{64}$/.test(digest));
const role=mode==='authorize'?'portfolio_release_reader':'portfolio_verifier';
const login=role+'_ci';
const project='fzmdpfwsstxbtlgwmidt';
const host=process.env.SESSION_POOLER;
assert(host && /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) && password && process.env.DATABASE_CA);
const db=new pg.Client({host,port:5432,database:'postgres',user:login+'.'+project,password,
  ssl:{ca:process.env.DATABASE_CA,rejectUnauthorized:true},connectionTimeoutMillis:15000});
try{
  await db.connect();
  await db.query('set role '+role);
  if(mode==='authorize'){
    const result=await db.query('select private.release_ready($1,$2,$3) as ready',[id,digest,source]);
    assert.equal(result.rows[0]?.ready,true,'Missing, stale or mismatched approval');
  }else{
    const checked=snapshot(process.argv[3],undefined,process.argv[4]);
    assert.equal(checked.digest,digest);
    for(const [path,expected] of checked.files){
      const response=await fetch(base+path+'?verify='+digest,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
      assert.equal(response.status,200);
      assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),expected,'Live mismatch '+path);
    }
    const run=process.env.GITHUB_RUN_ID;
    assert(/^\d+$/.test(run));
    await db.query('select private.verify_release($1,$2,$3)',[id,digest,'https://github.com/Yohan21-arch/AmdYohan/actions/runs/'+run]);
  }
}catch{process.exitCode=1;console.error('Release gate failed during '+mode+'; check the approval, connection and artifact integrity.')}
finally{await db.end()}
