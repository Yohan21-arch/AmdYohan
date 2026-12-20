const $=s=>document.querySelector(s), view=$('#workspace'),dialog=$('#editor'),fields=$('#fields');
const labels={overview:'Overview',profile:'Profile',projects:'Projects',case_studies:'Case studies',project_media:'Project media',certificates:'Certificates',qualifications:'Qualifications',skills:'Skills',achievements:'Achievements',articles:'Writing',services:'Services',social_links:'Social links',media_assets:'Media library',site_settings:'Site settings',publish_history:'Releases',audit_logs:'Audit log'};
const sections=Object.keys(labels),name=s=>s.replaceAll('_',' '),notice=m=>$('#notice').textContent=m;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(report);return b}
function report(e){(dialog.open?$('.feedback'):$('#notice')).textContent=e.message}
async function api(path,body,method=body===undefined?'GET':'POST'){
  const binary=body instanceof File;
  const r=await fetch('/api/'+path,{method,headers:method==='GET'?{}:{'Content-Type':binary?'application/octet-stream':'application/json','X-Panel-Request':'1'},body:body===undefined?undefined:binary?body:JSON.stringify(body)});
  if(!r.ok){const data=await r.json().catch(()=>({}));if(r.status===401&&!path.startsWith('login'))signedOut();throw Error(data.error||'Request failed. Please retry.')}
  return r.status===204?null:r.json();
}
function signedOut(){generation++;dialog.close();fields.replaceChildren();view.replaceChildren();view.hidden=true;$('#login').hidden=false;for(const s of ['#logout','#menu','#sidebar'])$(s).hidden=true}
function modal(title){dialog.querySelector('h2').textContent=title;fields.replaceChildren();$('.feedback').textContent='';if(!dialog.open)dialog.showModal()}
function input(label,type='text',value='',required=false){
  const wrap=el('label',label),c=el(type==='textarea'?'textarea':'input');
  if(type!=='textarea')c.type=type;if(type==='checkbox')c.checked=!!value;else c.value=value??'';
  c.required=required;wrap.append(c);fields.append(wrap);return c;
}
function submit(title,fn){const b=el('button',title,'primary');fields.append(b);fields.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await fn()}catch(err){report(err)}finally{b.disabled=false}}}
function confirmAction(title,explanation,action){modal(title);fields.append(el('p',explanation));submit(title,async()=>{await action();dialog.close();await show(current)})}
$('#close').onclick=()=>dialog.close();
$('#logout').onclick=async()=>{try{await api('logout',{})}catch(e){report(e)}finally{signedOut()}};
$('#menu').onclick=()=>$('#menu').setAttribute('aria-expanded',String($('#sidebar').classList.toggle('open')));
let current='overview',generation=0;
function labelOf(r){return r.title||r.name||r.label||r.asset_key||r.key||r.action||r.stage||r.caption||r.lead||r.service_quote||r.id}
async function enter(){
  const state=await api('session');
  $('#login').hidden=true;view.hidden=false;$('#logout').hidden=false;
  if(state.aal!=='aal2'){
    view.replaceChildren(el('h1','Two-step verification'));view.className='auth';
    const factor=state.factors[0];
    const verify=(id,secret)=>{
      modal(secret?'Set up your authenticator':'Verify your code');
      if(secret)fields.append(el('p','Enter this setup key in your authenticator.'),el('code',secret,'key'));
      const code=input('Six-digit code','text','',true);code.pattern='[0-9]{6}';code.inputMode='numeric';code.autocomplete='one-time-code';
      submit('Verify',async()=>{await api('mfa/verify',{id,code:code.value});dialog.close();await enter()});
    };
    view.append(button(factor?'Enter authenticator code':'Set up authenticator',async()=>{if(factor)verify(factor);else{const f=await api('mfa/enroll',{});verify(f.id,f.secret)}},'primary'));return;
  }
  view.className='';$('#sidebar').hidden=false;$('#menu').hidden=false;
  $('nav').replaceChildren(...sections.map(k=>{const b=button(labels[k],()=>show(k));b.dataset.section=k;return b}));
  await show('overview');
}
$('#login form').onsubmit=async e=>{e.preventDefault();try{const data=Object.fromEntries(new FormData(e.target));await api('login',data);e.target.reset();notice('');await enter()}catch(err){report(err)}};
async function show(key){
  const ticket=++generation;current=key;view.replaceChildren(el('h1',labels[key]));notice('');
  $('#sidebar').classList.remove('open');$('#menu').setAttribute('aria-expanded','false');
  for(const b of $('nav').children)b.setAttribute('aria-current',b.dataset.section===key?'page':'false');
  if(key==='overview'){
    const cards=el('div',null,'cards');view.append(cards);
    for(const section of ['projects','certificates','articles','media_assets','publish_history']){
      const {records}=await api('data/'+section);if(ticket!==generation)return;
      const b=button(labels[section],()=>show(section),'card');b.prepend(el('strong',String(records.length)));cards.append(b);
    }
    return;
  }
  const {records,fields:schema}=await api('data/'+key);if(ticket!==generation)return;
  const tools=el('div',null,'toolbar'),search=el('input'),filter=el('select'),list=el('div',null,'scroll');
  search.type='search';search.placeholder='Search '+labels[key].toLowerCase();search.setAttribute('aria-label',search.placeholder);
  filter.setAttribute('aria-label','Filter by status');
  for(const state of ['',...new Set(records.map(r=>r.state||r.stage).filter(Boolean))]){const o=el('option',state||'All statuses');o.value=state;filter.append(o)}
  tools.append(search,filter);view.append(tools,list);
  if(key==='publish_history'){
    tools.append(button('Prepare private preview',async()=>{const m=await api('preview',{});review(m)},'primary'));
    const retained=await api('previews');if(ticket!==generation)return;
    for(const m of retained)tools.append(button('Review '+m.digest.slice(0,10),()=>review(m)));
  }else if(key==='media_assets'){
    const file=el('input');file.type='file';file.accept='.png,.jpg,.jpeg,.webp,.pdf';file.setAttribute('aria-label','Upload private media');
    file.onchange=async()=>{try{if(!file.files[0])return;await api('upload',file.files[0]);await show(key);notice('File validated and stored in quarantine.')}catch(e){report(e)}};tools.append(file);
    view.append(el('p','Certificate PDFs use the first page. Uploads stay private until promotion.'));
  }else if(schema.length && !['profile','site_settings'].includes(key))tools.append(button('Create draft',()=>edit(key,null,schema),'primary'));
  const render=()=>{
    const found=records.filter(r=>(!filter.value||filter.value===(r.state||r.stage))&&JSON.stringify(r).toLowerCase().includes(search.value.toLowerCase())).sort((a,b)=>(a.position??0)-(b.position??0));
    list.replaceChildren();if(!found.length){list.append(el('p','No matching records.'));return}
    const table=el('table'),head=table.createTHead().insertRow();
    for(const h of ['Record','Status','Details'])head.append(el('th',h));
    const body=table.createTBody();
    for(const r of found){
      const tr=body.insertRow();tr.insertCell().textContent=labelOf(r);tr.insertCell().textContent=r.stage==='verified'?'Deployment verified':r.state||r.stage||'—';
      const cell=tr.insertCell();
      cell.append(button(schema.length?'Manage':'Inspect',()=>schema.length?edit(key,r,schema):inspect(r)));
    }list.append(table);
  };
  search.oninput=filter.onchange=render;render();
}
function inspect(r){modal('Record details');for(const [k,v] of Object.entries(r))fields.append(el('strong',name(k)),el('span',typeof v==='object'?JSON.stringify(v):String(v??'—'),'key'));fields.onsubmit=e=>e.preventDefault()}
function edit(t,r,schema){
  modal((r?'Edit ':'Create ')+labels[t]);
  if(t==='media_assets'){
    const img=el('img',null,'preview');img.alt=r.alt_text||r.asset_key;img.src='/api/media/'+r.id+'/image';if(r.mime.startsWith('image/'))fields.append(img);
    const alt=input('Image description','text',r.alt_text);
    submit('Save description',async()=>{await api('media/'+r.id+'/alt',{alt:alt.value});dialog.close();await show(t)});
    if(r.bucket==='portfolio-private' && r.state!=='archived')for(const op of ['promote','remove'])fields.append(button(op==='promote'?'Approve public delivery':'Remove unreferenced file',()=>confirmAction(op==='promote'?'Promote media':'Remove private file',op==='promote'?'The validated image will become publicly readable.':'Only an unreferenced quarantine file can be removed. Its catalog history is retained.',()=>api('media/'+r.id+'/'+op,{}))));
    return;
  }
  const controls=[];
  for(const f of schema){
    if(r && ['key','slug','anchor','template_key'].includes(f.name))continue;
    const val=r?.[f.name],type=f.type==='boolean'?'checkbox':f.type==='ARRAY'||f.type==='text'?'textarea':f.type==='integer'?'number':f.type==='date'?'date':'text';
    const c=input(name(f.name)+(f.type==='ARRAY'?' (one per line)':''),type,Array.isArray(val)?val.join('\n'):val,f.required&&type!=='checkbox');controls.push({f,c,type});
  }
  submit(t==='site_settings'?'Save settings':'Save draft',async()=>{
    const patch={};for(const {f,c,type} of controls){
      let v=type==='checkbox'?c.checked:c.value;
      if(!r && v===''&&!f.required)continue;
      if(v==='')v=null;else if(f.type==='ARRAY')v=v.split('\n').filter(Boolean);else if(type==='number')v=Number(v);
      if(!r||JSON.stringify(r[f.name])!==JSON.stringify(v))patch[f.name]=v;
    }
    if(!Object.keys(patch).length)throw Error('Change a field first.');
    const body={id:r?.id,previous:r?.updated_at,patch};
    if(r?.state==='published')return confirmAction('Save as draft','The stable ID and previously deployed snapshot are retained. Review the draft before approval.',()=>api('data/'+t,body));
    await api('data/'+t,body);dialog.close();await show(t);
  });
  if(r?.state && t!=='profile' && r.state!=='archived')fields.append(button('Archive record',()=>confirmAction('Archive record','Future previews exclude this record. Related content must remain valid.',()=>api('data/'+t,{id:r.id,previous:r.updated_at,archive:true,patch:{}})),'danger'));
}
function review(m){
  modal('Review private snapshot');fields.append(el('p',m.files+' files · '+m.digest,'key'),el('p','Changes in draft: '+Object.entries(m.drafts).filter(([,v])=>v.length).map(([k,v])=>labels[k]+' '+v.length).join(', ')));
  const link=el('a','Open private preview');link.href='/preview/'+m.id+'/index.html';link.target='_blank';link.rel='noopener';fields.append(link);
  for(const rollback of [false,true])fields.append(button(rollback?'Request rollback approval':'Approve snapshot',()=>confirmAction(rollback?'Approve retained rollback':'Approve this digest','This records MFA-backed approval. Deployment requires the separate B3 workflow.',()=>api('approval',{preview:m.id,digest:m.digest,request:crypto.randomUUID(),rollback}))));
}
if(location.pathname==='/auth/confirm'){
  const p=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'','/auth/confirm');
  modal('Set your password');const pw=input('New password (12 characters minimum)','password','',true);pw.autocomplete='new-password';pw.minLength=12;
  submit('Continue',async()=>{await api('confirm',{hash:p.get('token_hash'),type:p.get('type'),password:pw.value});dialog.close();await enter()});
}else enter().catch(e=>{signedOut();if(!/sign in/i.test(e.message))report(e)});
