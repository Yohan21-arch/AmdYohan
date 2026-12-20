import express from 'express';
import type {Request,Response} from 'express';
import {getIronSession} from 'iron-session';
import pg from 'pg';
import sharp from 'sharp';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import https from 'node:https';
// @ts-expect-error Reuse the B3 ESM renderer without a second implementation.
import {renderExport} from '../scripts/export-content.mjs';
// @ts-expect-error B3 snapshot contract.
import {snapshot} from '../scripts/snapshot.mjs';

const home=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(home,'..'), store=process.env.PANEL_PRIVATE_STORE||join(root,'.local','panel-previews');
const tables='profile projects case_studies project_media certificates qualifications skills achievements articles services social_links media_assets site_settings'.split(' ');
const local=process.env.PANEL_LOCAL==='1';
const origin=process.env.PANEL_ORIGIN||'https://localhost:4764';
const api=local?'http://127.0.0.1:54321':'https://fzmdpfwsstxbtlgwmidt.supabase.co';
const key=process.env.PANEL_PUBLISHABLE_KEY||'';
const password=process.env.PANEL_SESSION_SECRET||(local?randomBytes(48).toString('hex'):'');
const poolHost=process.env.PANEL_POOLER;
if(!local && (!origin.startsWith('https://')||!key||password.length<32||!poolHost||!/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(poolHost)||!process.env.PANEL_DATABASE_CA||!process.env.PANEL_DATABASE_PASSWORD))throw Error('Missing private panel configuration');
const pool=new pg.Pool({host:local?'127.0.0.1':poolHost,port:local?54322:5432,user:local?'portfolio_gateway_ci':'portfolio_gateway_ci.fzmdpfwsstxbtlgwmidt',
  database:'postgres',password:process.env.PANEL_DATABASE_PASSWORD,ssl:local?false:{ca:process.env.PANEL_DATABASE_CA,rejectUnauthorized:true},max:4,connectionTimeoutMillis:5000});
const app=express();app.disable('x-powered-by');
class Fault extends Error {status:number;constructor(status:number,message:string){super(message);this.status=status}}
const fail=(status:number,message:string):never=>{throw new Fault(status,message)};
type User={id:string;factors?:{id:string;factor_type:string;status:string}[]};
type Session={access?:string;refresh?:string;expires?:number;start?:number};
type Identity={user:User;aal:string;token:string};
const uuid=(v:unknown)=>{if(typeof v!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v))throw new Fault(400,'Invalid record identifier');return v};
async function remote(path:string,method:string,token:string,body?:unknown){
  const res=await fetch(api+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{apikey:key,Authorization:'Bearer '+(token||key),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(!res.ok)fail(res.status===429?429:res.status===401||res.status===403?401:400,'Supabase rejected the request. Check your credentials or verification code.');
  const text=await res.text();return text?JSON.parse(text):{};
}
function session(req:Request,res:Response){return getIronSession<Session>(req,res,{password,cookieName:'__Host-portfolio-panel',ttl:28800,cookieOptions:{secure:true,httpOnly:true,sameSite:'strict',path:'/'}})}
async function identify(token:string):Promise<Identity>{
  const user:User=await remote('/auth/v1/user','GET',token);
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
  if(claims.sub!==user.id || claims.role!=='authenticated'||claims.exp*1000<=Date.now())fail(401,'Expired session');
  return {user,aal:claims.aal,token};
}
async function transaction<T>(who:Identity,fn:(db:pg.PoolClient)=>Promise<T>,mfa=true):Promise<T>{
  const db=await pool.connect();
  try{
    await db.query('begin isolation level repeatable read');
    await db.query('set local role portfolio_admin_gateway');
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:'authenticated',sub:who.user.id,aal:who.aal})]);
    const {rows:[r]}=await db.query('select private.panel_member() as member,private.is_admin() as admin');
    if(!r.member||(mfa&&!r.admin))fail(403,'Administrator membership and MFA are required');
    const result=await fn(db);await db.query('commit');return result;
  }catch(e){await db.query('rollback');throw e}finally{db.release()}
}
async function remember(s:Awaited<ReturnType<typeof session>>,v:any){
  const who=await identify(v.access_token);
  await transaction(who,async()=>true,false);
  s.access=v.access_token;s.refresh=v.refresh_token;s.expires=Date.now()+v.expires_in*1000;s.start??=Date.now();await s.save();
  return who;
}
async function identity(req:Request,res:Response){
  const s=await session(req,res);
  if(!s.access||!s.start||Date.now()-s.start>28800000)throw new Fault(401,'Sign in to continue');
  if((s.expires||0)-Date.now()<45000)return remember(s,await remote('/auth/v1/token?grant_type=refresh_token','POST','',{refresh_token:s.refresh}));
  return identify(s.access);
}
app.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
  if(req.method!=='GET' && req.method!=='HEAD' && (req.headers.origin!==origin||req.headers['x-panel-request']!=='1'))return res.sendStatus(403);
  next();
});
app.use(express.json({limit:'96kb'}));
app.post('/api/login',async(req,res)=>{
  const s=await session(req,res);
  const {email,password:pw}=req.body;
  if(typeof email!=='string'||typeof pw!=='string')fail(400,'Email and password required');
  await remember(s,await remote('/auth/v1/token?grant_type=password','POST','',{email,password:pw}));
  res.sendStatus(204);
});
app.post('/api/logout',async(req,res)=>{
  const s=await session(req,res);const token=s.access;s.destroy();if(token)await remote('/auth/v1/logout?scope=local','POST',token);
  res.sendStatus(204);
});
app.get('/auth/confirm',(_req,res)=>res.sendFile(join(home,'public','index.html')));
app.post('/api/confirm',async(req,res)=>{
  const {hash,type,password:newPassword}=req.body;
  if(!['invite','recovery'].includes(type)||typeof hash!=='string'||!/^[A-Za-z0-9_-]{32,160}$/.test(hash)||
     typeof newPassword!=='string'||newPassword.length<12||newPassword.length>128)fail(400,'Use a valid invitation and a password of at least 12 characters');
  const verified=await remote('/auth/v1/verify','POST','',{token_hash:hash,type});
  const w=await identify(verified.access_token);await transaction(w,async()=>true,false);
  await remote('/auth/v1/user','PUT',w.token,{password:newPassword});
  await remember(await session(req,res),verified);res.sendStatus(204);
});
app.get('/api/session',async(req,res)=>{
  const w=await identity(req,res);await transaction(w,async()=>true,false);
  res.json({aal:w.aal,factors:w.user.factors?.filter(f=>f.factor_type==='totp'&&f.status==='verified').map(f=>f.id)||[]});
});
app.post('/api/mfa/:step',async(req,res)=>{
  const w=await identity(req,res);await transaction(w,async()=>true,false);
  if(req.params.step==='enroll'){
    if(w.user.factors?.some(f=>f.status==='verified') && w.aal!=='aal2')fail(403,'Verify your existing factor first');
    const f=await remote('/auth/v1/factors','POST',w.token,{factor_type:'totp',friendly_name:'Portfolio '+new Date().toISOString()});
    return res.json({id:f.id,secret:f.totp.secret});
  }
  if(req.params.step!=='verify'||!/^\d{6}$/.test(req.body.code))fail(400,'Enter a six-digit code');
  const prefix='/auth/v1/factors/'+uuid(req.body.id);
  const challenge=await remote(prefix+'/challenge','POST',w.token,{});
  await remember(await session(req,res),await remote(prefix+'/verify','POST',w.token,{challenge_id:challenge.id,code:req.body.code}));
  res.sendStatus(204);
});
const read=async(db:pg.PoolClient,t:string)=>(await db.query('select private.panel_read($1) as records',[t])).rows[0].records;
app.get('/api/data/:table',async(req,res)=>{
  const t=String(req.params.table);if(![...tables,'audit_logs','publish_history'].includes(t))fail(404,'Unknown section');
  const w=await identity(req,res);
  res.json(await transaction(w,async db=>({records:await read(db,t),fields:tables.includes(t)?(await db.query('select private.panel_fields($1) as fields',[t])).rows[0].fields:[]})));
});
app.post('/api/data/:table',async(req,res)=>{
  const w=await identity(req,res),{id,previous,patch,archive}=req.body;
  if(!tables.includes(String(req.params.table)) || !patch || Array.isArray(patch)||typeof patch!=='object')fail(400,'Invalid fields');
  const result=await transaction(w,db=>db.query('select private.panel_save($1,$2,$3,$4,$5) as id',[req.params.table,id?uuid(id):null,previous||null,patch,archive===true]));
  res.json(result.rows[0]);
});

async function storage(who:string,bucket:string,path:string,method:string,bytes?:Buffer){
  if(!/^[a-z0-9/-]+\.webp$/.test(path))fail(400,'Invalid media path');
  return fetch(api+'/storage/v1/object/'+bucket+'/'+path,{method,headers:{apikey:key,Authorization:'Bearer '+who,'Content-Type':'image/webp'},redirect:'error',signal:AbortSignal.timeout(20000),body:bytes?new Uint8Array(bytes):undefined});
}
async function imageBytes(input:Buffer){
  if(input.subarray(0,5).toString()==='%PDF-'){
    const dir=mkdtempSync(join(tmpdir(),'panel-document-'));
    try{
      writeFileSync(join(dir,'source.pdf'),input);
      execFileSync('pdftoppm',['-f','1','-l','1','-singlefile','-scale-to','2000','-png',join(dir,'source.pdf'),join(dir,'page')],{timeout:12000,stdio:'ignore',windowsHide:true});
      input=readFileSync(join(dir,'page.png'));
    }finally{rmSync(dir,{recursive:true,force:true})}
  }
  const image=sharp(input,{limitInputPixels:24000000,failOn:'warning'}),info=await image.metadata();
  if(!['png','jpeg','webp'].includes(info.format)||Number(info.pages||1)>1)fail(400,'Use a still JPEG, PNG, WebP or a certificate PDF');
  return image.rotate().webp({quality:88}).toBuffer({resolveWithObject:true});
}
app.post('/api/upload',async(req,res,next)=>{const w=await identity(req,res);await transaction(w,async()=>true);res.locals.w=w;next()},
  express.raw({type:'application/octet-stream',limit:'10mb'}),async(req,res)=>{
    if(!Buffer.isBuffer(req.body))fail(400,'Select a supported media file');
    const w:Identity=res.locals.w;
  const {data,info}=await imageBytes(req.body).catch(()=>fail(400,'Use a valid still JPEG, PNG, WebP or certificate PDF up to 24 megapixels.'));
  if(data.length>10485760)fail(400,'Decoded file exceeds 10 MiB');
    const d=createHash('sha256').update(data).digest('hex'),path='uploads/'+w.user.id+'/'+d+'.webp';
    const upload=await storage(w.token,'portfolio-private',path,'POST',data);
    if(!upload.ok){
      const existing=await storage(w.token,'portfolio-private',path,'GET');
      if(!existing.ok||!Buffer.from(await existing.arrayBuffer()).equals(data))fail(409,'Quarantine upload failed');
    }
    const r=await transaction(w,db=>db.query('select private.panel_media_add($1,$2,$3,$4,$5) as id',[d,info.width,info.height,data.length,null]));
    res.json(r.rows[0]);
});
app.post('/api/media/:id/:op',async(req,res)=>{
  const w=await identity(req,res),id=uuid(req.params.id),op=req.params.op;
  if(op==='alt'){await transaction(w,db=>db.query("select private.panel_media_action($1,'alt',$2)",[id,req.body.alt]));return res.sendStatus(204)}
  if(op!=='promote' && op!=='remove')fail(400,'Invalid operation');
  if(!process.env.MEDIA_WORKER_EMAIL||!process.env.MEDIA_WORKER_PASSWORD)fail(503,'Private Storage worker has not been configured');
  const a=await transaction(w,async db=>{
    await db.query('select private.panel_media_action($1,$2)',[id,op]);return (await read(db,'media_assets')).find((a:any)=>a.id===id);
  });
  const worker=await remote('/auth/v1/token?grant_type=password','POST','',{email:process.env.MEDIA_WORKER_EMAIL,password:process.env.MEDIA_WORKER_PASSWORD});
  try{
    await transaction(w,async db=>{
      await db.query('select private.panel_media_action($1,$2)',[id,op]);
      if(op==='promote'){
        const src=await storage(w.token,'portfolio-private',a.object_path,'GET');if(!src.ok)fail(409,'Quarantined source unavailable');
        const bytes=Buffer.from(await src.arrayBuffer());if(createHash('sha256').update(bytes).digest('hex')!==a.sha256)fail(409,'Media digest mismatch');
        const path='approved/'+a.sha256+'.webp';
        const put=await storage(worker.access_token,'portfolio-public',path,'POST',bytes);
        const same=await fetch(api+'/storage/v1/object/public/portfolio-public/'+path,{redirect:'error',signal:AbortSignal.timeout(20000)});
        if(!same.ok||!Buffer.from(await same.arrayBuffer()).equals(bytes))fail(409,'Could not verify promoted image (upload '+put.status+', delivery '+same.status+').');
      }else{
        await remote('/storage/v1/object/portfolio-private','DELETE',worker.access_token,{prefixes:[a.object_path]});
      }
    });
    await transaction(w,db=>db.query('select private.panel_media_action($1,$2)',[id,op==='promote'?'promoted':'removed']));
  }finally{await remote('/auth/v1/logout?scope=local','POST',worker.access_token)}
  res.sendStatus(204);
});
app.get('/api/media/:id/image',async(req,res)=>{
  const w=await identity(req,res),id=uuid(req.params.id);
  const a=await transaction(w,async db=>(await read(db,'media_assets')).find((v:any)=>v.id===id));
  if(!a||!a.mime.startsWith('image/'))throw new Fault(404,'Image unavailable');
  if(a.bucket==='repository' && /^assets\/[a-z0-9-]+\.(webp|png|svg)$/.test(a.delivery_path))return res.sendFile(join(root,a.delivery_path));
  const src=a.bucket==='portfolio-public'
    ?await fetch(api+'/storage/v1/object/public/portfolio-public/'+a.object_path,{redirect:'error',signal:AbortSignal.timeout(20000)})
    :await storage(w.token,a.bucket,a.object_path,'GET');
  if(!src.ok)throw new Fault(404,'Image unavailable');
  res.type('image/webp').send(Buffer.from(await src.arrayBuffer()));
});
app.get('/api/previews',async(req,res)=>{
  await transaction(await identity(req,res),async()=>true);
  if(!existsSync(store))return res.json([]);
  const previews=readdirSync(store,{withFileTypes:true})
    .filter(e=>e.isDirectory()&&/^[a-f0-9-]{36}$/.test(e.name))
    .map(e=>join(store,uuid(e.name),'manifest.json')).filter(path=>existsSync(path))
    .map(path=>JSON.parse(readFileSync(path,'utf8')));
  res.json(previews.sort((a,b)=>b.created.localeCompare(a.created)));
});
app.post('/api/preview',async(req,res)=>{
  const w=await identity(req,res);
  const {records,active}=await transaction(w,async db=>{
    const records:Record<string,any[]>={};
    for(const t of tables){records[t]=(await read(db,t)).filter((r:any)=>r.state!=='archived').sort((a:any,b:any)=>(a.position??0)-(b.position??0))}
    return {records,active:records.site_settings[0].active_release_id};
  });
  const references=new Set(tables.flatMap(t=>records[t].flatMap(row=>Object.entries(row)
    .filter(([k])=>k.endsWith('_id')).map(([,v])=>v))));
  records.media_assets=records.media_assets.filter(a=>{
    if(a.bucket==='repository')return true;
    if(!references.has(a.id))return false;
    if(a.bucket==='portfolio-private')fail(409,'Promote referenced quarantine media before review.');
    if(!existsSync(join(root,a.delivery_path)))fail(409,'Add the approved image to the reviewed source assets before building a release.');
    return true;
  });
  let out:string;
  try{out=renderExport(records,process.env.VERCEL?tmpdir():undefined).out}
  catch{throw new Fault(409,'Check draft links, display positions, media and template dependencies before review.')}
  const id=randomUUID(),folder=join(store,id),site=join(folder,'site');
  mkdirSync(site,{recursive:true,mode:0o700});
  let data;
  try{data=snapshot(out,site)}finally{rmSync(out,{recursive:true,force:true})}
  const source=process.env.VERCEL_GIT_COMMIT_SHA||execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const meta={id,created:new Date().toISOString(),source,base:active,digest:data.digest,files:data.files.length,drafts:Object.fromEntries(tables.filter(t=>t!=='site_settings').map(t=>[t,records[t].filter(r=>r.state==='draft').map(r=>r.id)]))};
  writeFileSync(join(folder,'manifest.json'),JSON.stringify(meta),{flag:'wx'});res.json(meta);
});
app.get(/^\/preview\/([a-f0-9-]{36})\/(.*)$/,async(req,res)=>{
  const w=await identity(req,res);await transaction(w,async()=>true);
  const file=String(req.params[1]||'index.html');if(!/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(?:js|css|html|webp|png|svg|xml|mp4)$/.test(file))fail(404,'Unknown file');
  res.set('Content-Security-Policy',"sandbox allow-scripts; default-src 'none'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; media-src 'self'; frame-ancestors 'self'; form-action 'none'");
  res.sendFile(file,{root:join(store,uuid(req.params[0]),'site')});
});
app.post('/api/approval',async(req,res)=>{
  const w=await identity(req,res),id=uuid(req.body.preview),folder=join(store,id);
  await transaction(w,async()=>true);
  if(!existsSync(join(folder,'manifest.json')))fail(404,'Retained preview unavailable');
  const m=JSON.parse(readFileSync(join(folder,'manifest.json'),'utf8'));
  let current;
  try{current=snapshot(join(folder,'site')).digest}catch{throw new Fault(409,'Preview integrity check failed')}
  if(current!==m.digest||current!==req.body.digest)fail(409,'Preview changed');
  const result=await transaction(w,async db=>{
    const base=(await read(db,'site_settings'))[0].active_release_id;
    if(req.body.rollback!==true&&base!==m.base)fail(409,'A newer release is active. Prepare a fresh preview.');
    if(req.body.rollback===true && !(await read(db,'publish_history')).some((r:any)=>r.stage==='verified'&&r.snapshot_sha256===m.digest&&r.source_commit===m.source))fail(409,'A rollback requires a previously verified snapshot');
    return db.query('select private.approve_release($1,$2,$3,$4) as id',[uuid(req.body.request),base,m.digest,m.source]);
  });res.json(result.rows[0]);
});
app.use(express.static(join(home,'public'),{index:'index.html'}));
app.use((err:any,_req:Request,res:Response,_next:express.NextFunction)=>{
  const known:Record<string,string>={'23503':'This record is referenced or its related record is missing.','23505':'A unique value or display position already exists.','23514':'A database validation rule rejected these values.','23502':'A required field is missing.','22P02':'Invalid field type.','40001':'Record changed. Refresh before editing.','22023':'Unsupported field or operation.','42501':'Access denied.'};
  const status=err instanceof Fault?err.status:err.code==='42501'?403:known[err.code]?409:err.status===413?413:503;
  res.status(status).json({error:err instanceof Fault?err.message:known[err.code]||'Operation unavailable. Check the service configuration or file format.'});
});
export const closePool=()=>pool.end();
export default app;
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.env.PANEL_TLS_CERT||!process.env.PANEL_TLS_KEY)throw Error('Provide local TLS certificate and key paths');
  https.createServer({cert:readFileSync(process.env.PANEL_TLS_CERT),key:readFileSync(process.env.PANEL_TLS_KEY)},app).listen(Number(new URL(origin).port||443),'127.0.0.1');
}
