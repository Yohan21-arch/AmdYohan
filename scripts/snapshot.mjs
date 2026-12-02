import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
export const base='https://yohan21-arch.github.io/AmdYohan/';
const old='https://indigo-personal-portfolio.notyohan.chatgpt.site/';
const fixed=['index.html','content.js','hero-card.js','portfolio.js','project-motion.js','style.css','project-motion.css','welcome.css','sitemap.xml'];
export const routes=['index.html','work/bhraman/index.html','work/oxygen-salon/index.html','work/trailmind/index.html','writing/oxygen-salon-booking/index.html'];
const hash=b=>createHash('sha256').update(b).digest('hex');
function walk(dir,expected,prefix=''){
  return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const name=prefix+e.name;
    if(e.isDirectory() && expected.some(f=>f.startsWith(name+'/')))return walk(join(dir,e.name),expected,name+'/');
    assert(e.isFile() && expected.includes(name),'Unexpected snapshot entry '+name);
    return name;
  });
}
export function snapshot(dir,output,reference=root){
  const assets=readdirSync(join(reference,'assets')).map(f=>'assets/'+f);
  const expected=[...new Set([...fixed,...routes,...assets])].sort();
  assert(lstatSync(dir).isDirectory());
  assert.deepEqual(walk(dir,expected).sort(),expected);
  const files=[];
  for(const name of expected){
    let bytes=readFileSync(join(dir,name));
    if(name.startsWith('assets/')){
      const original=readFileSync(join(reference,name));
      if(name.endsWith('.svg'))assert.equal(bytes.toString().replaceAll('\r\n','\n'),original.toString().replaceAll('\r\n','\n'));
      else assert(bytes.equals(original),'Unreviewed media '+name);
    }else{
      let text=bytes.toString();
      if(output){
        text=text.replaceAll('\r\n','\n').replaceAll(old,base).replaceAll(encodeURIComponent(old),encodeURIComponent(base));
        bytes=Buffer.from(text);
      }
      assert(!text.includes(old) && !text.includes(encodeURIComponent(old)),'Stale publication URL');
      assert(!/-----BEGIN [A-Z ]*PRIVATE KEY|sb_secret_[\w-]{10,}|sbp_[a-f0-9]{32,}|postgres(?:ql)?:\/\/[^\s]+@|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/.test(text),'Credential-like content in '+name);
      if(routes.includes(name))assert(text.includes(base+name.replace(/index\.html$/,'')),'Missing page metadata '+name);
      if(fixed.includes(name) && /\.(?:css|js)$/.test(name) && name!=='content.js')
        assert.equal(text,readFileSync(join(reference,name),'utf8').replaceAll('\r\n','\n'),'Runtime asset drift '+name);
    }
    files.push([name,hash(bytes)]);
    if(output){
      mkdirSync(dirname(join(output,name)),{recursive:true});
      writeFileSync(join(output,name),bytes,{flag:'wx'});
    }
  }
  return {digest:hash(JSON.stringify(files)),files};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,source,dest]=process.argv.slice(2);
  assert(['build','check'].includes(action) && source);
  if(action==='build')mkdirSync(resolve(dest)); // Always a new directory.
  const result=snapshot(resolve(source),action==='build'?resolve(dest):undefined,action==='check'&&dest?resolve(dest):root);
  console.log(result.digest);
}
