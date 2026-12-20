import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:https';
import {once} from 'node:events';
import {mkdtempSync,rmSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {local,tables} from '../scripts/local.mjs';
import {routes} from '../scripts/snapshot.mjs';
import {browser,tls,totp} from './test-helpers.mjs';

const base='http://127.0.0.1:54321';
const origin='https://127.0.0.1:4764';
const {LOCAL_SERVICE_KEY:service,LOCAL_ANON_KEY:anon}=process.env;
assert(service && anon && process.env.LOCAL_DB_PASSWORD,'Requires disposable Supabase');
const dir=mkdtempSync(join(tmpdir(),'b4-integration-'));
const secret=()=>randomBytes(32).toString('hex');
const dbPassword=secret();
const credentials=()=>({email:randomUUID()+'@example.invalid',password:secret()});
const owner=credentials(),worker=credentials(),outsider=credentials();
Object.assign(process.env,{PANEL_LOCAL:'1',PANEL_ORIGIN:origin,PANEL_PRIVATE_STORE:dir,
  PANEL_PUBLISHABLE_KEY:anon,PANEL_DATABASE_PASSWORD:dbPassword,PANEL_SESSION_SECRET:secret(),
  MEDIA_WORKER_EMAIL:worker.email,MEDIA_WORKER_PASSWORD:worker.password});
const {default:app,closePool}=await import('./server.ts');
const keys=tls(dir);
const server=createServer(keys,app);
const createUser=async user=>{
  const r=await fetch(base+'/auth/v1/admin/users',{method:'POST',redirect:'error',
    headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
    body:JSON.stringify({...user,email_confirm:true})});
  assert(r.ok,'Disposable user creation failed '+r.status);
  return (await r.json()).id;
};
await local(async db=>{
  await db.query("create role portfolio_gateway_ci login noinherit password '"+dbPassword+"'");
  let chrome;
  try{
    await db.query('grant portfolio_admin_gateway to portfolio_gateway_ci with inherit false, set true');
    const uid=await createUser(owner);
    await createUser(outsider);
    await db.query('insert into private.admins(id) values ($1)',[uid]);
    await db.query('insert into private.media_workers(id) values ($1)',[await createUser(worker)]);
    server.listen(4764,'127.0.0.1');
    await once(server,'listening');
    chrome=await browser(keys.cert);
    const page=await chrome.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.name));
    await page.goto(origin,{waitUntil:'networkidle0'});
    async function call(path,status=200,body,csrf=true){
      const result=await page.evaluate(async(path,body,csrf)=>{
        const binary=body?.binary;
        const response=await fetch(path,{method:body===undefined?'GET':'POST',
          headers:{...(csrf?{'X-Panel-Request':'1'}:{}),'Content-Type':binary?'application/octet-stream':'application/json'},
          body:binary?Uint8Array.from(atob(binary),c=>c.charCodeAt(0)):JSON.stringify(body)});
        const json=response.headers.get('Content-Type')?.includes('application/json');
        return {status:response.status,data:json?await response.json():(await response.arrayBuffer()).byteLength};
      },path,body,csrf);
      assert.equal(result.status,status,path+' '+(result.data?.error||result.status));
      return result.data;
    }
    const records=async t=>(await call('/api/data/'+t)).records;
    const save=(t,patch,row,status=200,archive=false)=>call('/api/data/'+t,status,{id:row?.id,previous:row?.updated_at,patch,archive});
    await call('/api/data/projects',401);
    await call('/api/previews',401);
    await call('/preview/'+randomUUID()+'/index.html',401);
    await call('/api/login',403,owner,false);
    await call('/api/login',403,outsider);
    await page.type('[name=email]',owner.email);
    await page.type('[name=password]',owner.password);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#workspace.auth button');
    await call('/api/data/projects',403);
    await call('/api/preview',403,{});
    await call('/api/approval',403,{preview:randomUUID()});
    await page.click('#workspace.auth button');
    await page.waitForSelector('#fields code');
    const seed=await page.$eval('#fields code',e=>e.textContent);
    await page.type('#fields input',totp(seed));
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cards button:nth-child(5)');
    assert.equal((await call('/api/session')).aal,'aal2');
    const cookie=(await page.cookies()).find(c=>c.name==='__Host-portfolio-panel');
    assert(cookie?.httpOnly && cookie.secure && cookie.sameSite==='Strict');
    console.log('PASS: HTTPS sign-in, membership, CSRF, MFA enrollment, AAL2 and protected routes');
    for(const width of [320,375,768,1440]){
      await page.setViewport({width,height:850});
      if(width<=760)await page.click('#menu');
      await page.click('[data-section=projects]');
      await page.waitForSelector('tbody tr:nth-child(6)');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
      await page.type('input[type=search]','Bhraman');
      assert.equal(await page.$$eval('tbody tr',rows=>rows.length),1);
      await page.click('tbody button');
      await page.waitForSelector('dialog[open]');
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors,[]);
    const counts=[];
    for(const t of tables){
      const data=await call('/api/data/'+t);
      counts.push(data.records.length);
      assert(data.fields.length>0,t);
    }
    assert.deepEqual(counts,[30,1,2,6,3,7,5,1,3,5,5,5,1]);
    await call('/api/data/admins',404);
    await call('/api/data/enquiries',404);
    const q={key:'disposable',title:'Local test',detail:'Draft',position:65};
    await save('qualifications',{...q,title:''},null,409);
    const {id}=await save('qualifications',q);
    const find=async()=> (await records('qualifications')).find(r=>r.id===id);
    const row=await find();
    assert.equal(row.state,'draft');
    await save('qualifications',{title:'Changed',position:66},row);
    assert.equal((await find()).position,66);
    await save('qualifications',{title:'Stale'},row,409);
    await save('qualifications',{},await find(),200,true);
    assert.equal((await find()).state,'archived');
    const project=(await records('projects'))[0];
    await save('projects',{cover_id:randomUUID()},project,409);
    await save('projects',{state:'published'},project,409);
    assert((await records('audit_logs')).some(r=>r.entity_id===id&&r.actor_id===uid));
    console.log('PASS: desktop/mobile, all 13 modules, validation, persistence, stale edits, archive, FK and audit');
    const upload=bytes=>call('/api/upload',200,{binary:bytes.toString('base64')});
    const image=async color=>sharp({create:{width:40,height:40,channels:3,background:color}}).png().toBuffer();
    await call('/api/upload',400,{binary:Buffer.from('invalid').toString('base64')});
    const media=await upload(await image('red'));
    const pdf=await page.pdf({width:'3in',height:'3in',pageRanges:'1'});
    const certificate=await upload(Buffer.from(pdf));
    assert((await call('/api/media/'+certificate.id+'/image'))>0);
    const path='/api/media/'+media.id;
    await call(path+'/alt',204,{alt:'Red square'});
    assert((await call(path+'/image'))>0);
    const asset=async()=> (await records('media_assets')).find(r=>r.id===media.id);
    assert.equal((await asset()).bucket,'portfolio-private');
    assert.equal((await asset()).alt_text,'Red square');
    const first=await call('/api/preview',200,{});
    assert((await call('/api/previews')).some(m=>m.digest===first.digest));
    for(const route of routes)assert((await call('/preview/'+first.id+'/'+route))>100);
    const approve={preview:first.id,digest:first.digest,request:randomUUID()};
    await call('/api/approval',409,{...approve,rollback:true});
    await call('/api/approval',409,{...approve,digest:'0'.repeat(64)});
    const file=join(dir,first.id,'site','index.html'),bytes=readFileSync(file);
    appendFileSync(file,'<!-- changed -->');
    await call('/api/approval',409,approve);
    writeFileSync(file,bytes);
    const release=await call('/api/approval',200,approve);
    assert((await records('publish_history')).some(r=>r.id===release.id&&r.stage==='approved'));
    assert.equal((await records('site_settings'))[0].active_release_id,null);
    console.log('PASS: five private routes, hash tampering and rollback denied, explicit approval without activation');
    const gallery=(await records('project_media')).find(m=>m.kind==='image');
    await save('project_media',{asset_id:media.id},gallery);
    await call(path+'/remove',409,{});
    await call('/api/preview',409,{});
    await call(path+'/promote',204,{});
    assert.equal((await asset()).bucket,'portfolio-public');
    assert((await call(path+'/image'))>0);
    assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='portfolio-public' and name=$1",[(await asset()).object_path])).rows[0].n,1);
    const unused=await upload(await image('blue'));
    await call('/api/media/'+unused.id+'/remove',204,{});
    assert.equal((await records('media_assets')).find(a=>a.id===unused.id).state,'archived');
    assert.equal((await db.query('select count(*)::int as n from private.media_operations')).rows[0].n,0);
    console.log('PASS: quarantine, alt text, assignment, referenced removal denial, promotion, delivery and cleanup');
    await db.query('update private.admins set enabled=false where id=$1',[uid]);
    await call('/api/data/profile',403);
    await call('/api/logout',204,{});
    await call('/api/session',401);
    console.log('PASS: revocation and sign-out');
  }finally{
    await chrome?.close();
    server.close();
    await closePool();
    await db.query('drop role portfolio_gateway_ci');
    rmSync(dir,{recursive:true,force:true});
  }
});
