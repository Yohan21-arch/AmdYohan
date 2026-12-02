import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import pg from 'pg';
import { root } from './local.mjs';
import { exportContent } from './export-content.mjs';
import { snapshot } from './snapshot.mjs';

// Private workstation only. This command has no upload, approval or deploy step.
const [mode,input]=process.argv.slice(2);
assert(['--from-export','--from-hosted'].includes(mode));
let exported;
if(mode==='--from-export'){
  assert(input);exported=resolve(input);
}else{
  const pooler=process.env.SESSION_POOLER;
  assert(/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(pooler));
  assert(process.env.PREVIEW_DB_PASSWORD && process.env.DATABASE_CA);
  const db=new pg.Client({host:pooler,port:5432,database:'postgres',user:'portfolio_preview_ci.fzmdpfwsstxbtlgwmidt',
    password:process.env.PREVIEW_DB_PASSWORD,options:'-c default_transaction_read_only=on',
    ssl:{rejectUnauthorized:true,ca:process.env.DATABASE_CA}});
  await db.connect();
  try{exported=(await exportContent(db,{draftIds:input?JSON.parse(readFileSync(input,'utf8')):{}})).out}
  finally{await db.end()}
}
const local=join(root,'.local');
mkdirSync(local,{recursive:true});
const folder=mkdtempSync(join(local,'release-')),repo=join(folder,'retained'),site=join(repo,'site');
mkdirSync(site,{recursive:true});
const manifest=snapshot(exported,site);
assert.equal(snapshot(site).digest,manifest.digest);
const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8'}).trim();
git(repo,'init','--quiet','-b','snapshot');
writeFileSync(join(repo,'.gitattributes'),'site/** -text\n');
git(repo,'add','--','.gitattributes','site');
git(repo,'-c','user.name=Portfolio snapshot','-c','user.email=snapshot@localhost','-c','commit.gpgsign=false',
  'commit','--quiet','-m','Retain snapshot '+manifest.digest);
const candidate=git(repo,'rev-parse','HEAD');
git(repo,'bundle','create',join(folder,'snapshot.bundle'),'HEAD','refs/heads/snapshot');
const receipt={digest:manifest.digest,candidate,source:git(root,'rev-parse','HEAD'),files:manifest.files.length,site};
writeFileSync(join(folder,'manifest.json'),JSON.stringify({...receipt,files:manifest.files},null,2));
console.log(JSON.stringify(receipt,null,2));
