import assert from 'node:assert/strict';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { catalog, importContent } from './import-content.mjs';
import { read, migrationFiles, hash, tables } from './local.mjs';
import { exportContent } from './export-content.mjs';
import { parseContent } from './source.mjs';

const ref='fzmdpfwsstxbtlgwmidt';
const role='portfolio_initial_import';
const rows=catalog();
const media=new Set(rows.media_assets.map(row=>row.id));
for(const table of tables){
  const ids=new Set();
  for(const row of rows[table]){
    assert(row.id && !ids.has(row.id),'Duplicate or missing ID in '+table);
    ids.add(row.id);
    for(const key of ['source_id','cover_id','portrait_id','asset_id','poster_id','full_id','preview_id']){
      if(row[key])assert(media.has(row[key]),'Invalid media reference in '+table);
    }
  }
}
const digest=hash(JSON.stringify(rows));
console.log(JSON.stringify({ref,digest,counts:Object.fromEntries(tables.map(t=>[t,rows[t].length]))},null,2));
const [mode,approvedRef,approvedDigest]=process.argv.slice(2);
async function loadAndVerify(db){
  for(const t of tables){
    const expected=new Set(rows[t].map(r=>r.id));
    const existing=(await db.query('select id from private.'+t)).rows;
    assert(existing.every(r=>expected.has(r.id)),'Unexpected existing record in '+t);
  }
  for(let pass=1;pass<=2;pass++){
    await importContent(db,rows);
    for(const t of tables){
      const actual=(await db.query('select id from private.'+t+' order by id')).rows.map(r=>r.id);
      assert.deepEqual(actual,rows[t].map(r=>r.id).sort());
    }
  }
  const snapshot=await exportContent(db);
  const expected=parseContent();
  for(const p of expected.projects)p.featured??=!!p.caseStudy;
  assert.deepEqual(snapshot.data,expected);
  assert.equal(snapshot.pages.length,5);
  console.log('Repeat import, IDs and content parity passed. Private export:',snapshot.out,snapshot.pages);
}
if(mode==='--rehearse'){
  const db=new PGlite();
  try{
    await db.exec(read('supabase/tests/embedded-platform.sql'));
    for(const file of migrationFiles())await db.exec(read('supabase/migrations/'+file));
    await db.exec('create role '+role+'; grant usage on schema private to '+role);
    for(const table of tables){
      await db.exec(`grant select,insert on private.${table} to ${role};
        create policy initial_read on private.${table} for select to ${role} using(true);
        create policy initial_load on private.${table} for insert to ${role} with check(true)`);
    }
    await db.exec('set role '+role);
    await loadAndVerify(db);
    for(const t of tables)assert.equal((await db.query('select count(*)::int as n from private.'+t)).rows[0].n,rows[t].length);
    console.log('Disposable scoped-role repeat import passed.');
  }finally{await db.close()}
}else if(mode==='--apply'){
  assert.equal(approvedRef,ref);
  assert.equal(approvedDigest,digest);
  assert.equal(digest,'df771fbbcccae102814d4a35e1cb1b45f5352b372af2003229dd0e98e32fbee9');
  assert(process.env.PORTFOLIO_IMPORT_PASSWORD,'Missing scoped importer password');
  const pooler=process.env.PORTFOLIO_SESSION_POOLER;
  if(pooler)assert(/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(pooler),'Invalid session pooler hostname');
  const db=new pg.Client({host:pooler||'db.'+ref+'.supabase.co',port:5432,database:'postgres',user:pooler?role+'.'+ref:role,
    password:process.env.PORTFOLIO_IMPORT_PASSWORD,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:12000});
  await db.connect();
  try{
    const {rows:roles}=await db.query(`select rolname from pg_roles where rolname=current_user and not
      (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication) and rolvaliduntil>now()
      and rolvaliduntil<=now()+interval '1 day' and not exists(select from pg_auth_members where member=pg_roles.oid)`);
    assert.equal(roles[0]?.rolname,role,'Expected short-lived scoped role');
    await loadAndVerify(db);
  }finally{await db.end()}
}else if(mode && mode!=='--manifest')throw Error('Unknown mode');
