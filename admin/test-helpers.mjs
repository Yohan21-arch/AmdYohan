import {createHmac, X509Certificate,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import puppeteer from 'puppeteer-core';

export function tls(dir) {
  const key = join(dir,'localhost.key');
  const cert = join(dir,'localhost.pem');
  const openssl = process.platform==='win32'
    ? join(process.env.USERPROFILE,'AppData','Local','Programs','Git','usr','bin','openssl.exe') : 'openssl';
  execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','7',
    '-keyout',key,'-out',cert,'-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'],
    {windowsHide:true,stdio:'pipe'});
  return {key:readFileSync(key),cert:readFileSync(cert)};
}
export function totp(secret) {
  const bits = [...secret.replace(/=+$/,'')].map(c=>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const key = Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)));
  const mac = createHmac('sha1',key).update(counter).digest();
  return String((mac.readUInt32BE(mac.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
}
export function browser(cert) {
  const spki=new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
  const pin=createHash('sha256').update(spki).digest('base64');
  return puppeteer.launch({
    executablePath:process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome',
    headless:true,
    args:['--ignore-certificate-errors-spki-list='+pin,...(process.env.GITHUB_ACTIONS?['--no-sandbox']:[])]
  });
}
