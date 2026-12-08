import { lookup } from 'node:dns/promises';

const MAX_PAGE_TEXT = 18000;
const MAX_TOTAL_TEXT = 60000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_PDFS = 2;
const BLOCKED_HOSTS = ['scribd.com'];
const PERMISSION_HOSTS = ['easyelimu.com', 'quizmaster.co.ke', 'knec.ac.ke'];
const QUESTION_START = /^(?:(?:question|q)\s*)?\d{1,3}\s*[.)\-:]\s+/i;
const QUESTION_OPTION = /^(?:[a-d][.)]|\([a-d]\))\s+/i;
const RELEVANT_LINK = /(exam|examination|paper|past[-_ ]?paper|assessment|quiz|test|question|revision)/i;

function hostMatches(host, root) {
  const h=host.toLowerCase().replace(/^www\./,'');
  const r=root.toLowerCase().replace(/^www\./,'');
  return h===r||h.endsWith(`.${r}`);
}
function csvHosts(value='') { return value.split(',').map(v=>v.trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/$/,'')).filter(Boolean); }
export function sourceAccessPolicy(hostname, authorizedHosts='') {
  const host=hostname.toLowerCase().replace(/^www\./,'');
  if(BLOCKED_HOSTS.some(root=>hostMatches(host,root))) return {allowed:false,reason:'Scribd terms prohibit automated scraping in their published terms. This scanner will not automate access or bypass its controls.'};
  const special=PERMISSION_HOSTS.find(root=>hostMatches(host,root));
  if(special&&!csvHosts(authorizedHosts).some(entry=>hostMatches(host,entry))) return {allowed:false,reason:`${special} is disabled until you have written permission for automated access and the intended use.`};
  return {allowed:true,reason:''};
}
export function extractQuestionCandidates(text,limit=200) {
  const lines=String(text||'').split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean);
  const blocks=[];let current='';
  for(const line of lines){
    const option=QUESTION_OPTION.test(line);
    const question=QUESTION_START.test(line)||(line.length>25&&line.includes('?'));
    if(option&&current)current+=`\n${line}`;
    else if(question){if(current)blocks.push(current.trim());current=line;}
    else if(current&&current.length<1400)current+=`\n${line}`;
  }
  if(current)blocks.push(current.trim());
  return blocks.filter(x=>x.length>12).slice(0,limit);
}
async function assertPublicHttps(url){
  if(url.protocol!=='https:')throw new Error('Only HTTPS website links are accepted.');
  if(url.username||url.password)throw new Error('URLs containing credentials are not allowed.');
  const host=url.hostname.toLowerCase();
  if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local'))throw new Error('Local network hosts are not allowed.');
  const records=await lookup(host,{all:true,verbatim:true});
  if(!records.length)throw new Error('The website hostname could not be resolved.');
  for(const record of records){
    const mod=await import('ipaddr.js');
    if(mod.default.parse(record.address).range()!=='unicast')throw new Error('Private or reserved network addresses are not allowed.');
  }
}
async function sameOriginFetch(url,origin,maxBytes=MAX_PAGE_TEXT*4){
  let current=new URL(url);
  for(let i=0;i<4;i++){
    if(current.origin!==origin)throw new Error('External redirects are not followed.');
    await assertPublicHttps(current);
    const response=await fetch(current,{redirect:'manual',signal:AbortSignal.timeout(9000),headers:{'User-Agent':'CBE-Exam-Studio-Reader/1.0 (admin initiated public page reader)'}});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get('location');if(!location||i===3)throw new Error('Too many redirects.');current=new URL(location,current);continue;
    }
    if(!response.ok)throw new Error(`Website returned HTTP ${response.status}.`);
    const len=Number(response.headers.get('content-length')||0);if(len>maxBytes)throw new Error('Page or file exceeds the scan size limit.');
    const buffer=Buffer.from(await response.arrayBuffer());if(buffer.length>maxBytes)throw new Error('Page or file exceeds the scan size limit.');
    return {response,buffer,url:current};
  }
  throw new Error('Could not read the page.');
}
function decodeEntities(value){
  return String(value||'').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Math.min(0x10ffff,Number(n)||32))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(Math.min(0x10ffff,parseInt(n,16)||32)));
}
function cleanHtml(html){
  return decodeEntities(String(html||'').replace(/<(script|style|noscript|svg|header|footer|nav|form)[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/[\t ]+/g,' ').replace(/\n\s+/g,'\n').replace(/\n{3,}/g,'\n\n')).trim();
}
function extractLinks(html,base){
  const out=[];const re=/<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;let m;
  while((m=re.exec(html))!==null){try{const href=m[1]||m[2]||m[3]||'';const url=new URL(decodeEntities(href),base);const label=cleanHtml(m[4]).slice(0,160);if(url.protocol==='https:')out.push({url,label});}catch{}}
  return out;
}
async function readRobots(origin){
  try{
    const url=new URL('/robots.txt',origin);await assertPublicHttps(url);
    const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(5000),headers:{'User-Agent':'CBE-Exam-Studio-Reader/1.0'}});
    if(response.status===404||response.status===410)return [];
    if(!response.ok)return ['/'];
    const body=(await response.text()).slice(0,100000),rules=[];let applies=false;
    for(const raw of body.split(/\r?\n/)){const line=raw.replace(/#.*$/,'').trim();if(!line)continue;const i=line.indexOf(':');if(i<0)continue;const key=line.slice(0,i).trim().toLowerCase(),value=line.slice(i+1).trim();if(key==='user-agent')applies=value==='*'||value.toLowerCase().includes('cbe-exam-studio');else if(applies&&key==='disallow'&&value)rules.push(value);}
    return rules;
  }catch{return ['/'];}
}
function allowedByRobots(pathname,rules){return !rules.some(rule=>rule==='/'||pathname.startsWith(rule));}
function accessGate(text,status){return [401,402,403,429].includes(status)||/captcha|verify you are human|access denied|subscribe to access|subscription required|purchase to view|log in to continue|sign in to view|members only|payment required/i.test(text.slice(0,7000));}
async function pdfText(url,origin){
  const {buffer}=await sameOriginFetch(url,origin,MAX_PDF_BYTES);const {PDFParse}=await import('pdf-parse');const parser=new PDFParse({data:buffer});try{return (await parser.getText()).text||'';}finally{await parser.destroy();}
}
/** Lightweight public-page reader. It does not use Chromium or sign in, click protected buttons, or bypass access controls. */
export async function scanWebsite(rawUrl,{authorizedHosts='',maxPages=4,rightsConfirmed=false}={}){
  if(!rightsConfirmed)throw new Error('Confirm that you have permission to scan and use this source before continuing.');
  let start;try{start=new URL(rawUrl);}catch{throw new Error('Enter a valid website URL.');}
  const policy=sourceAccessPolicy(start.hostname,authorizedHosts);if(!policy.allowed)throw new Error(policy.reason);
  await assertPublicHttps(start);const origin=start.origin;const pageLimit=Math.max(1,Math.min(5,Number(maxPages)||4));
  const robots=await readRobots(origin);if(!allowedByRobots(start.pathname,robots))throw new Error('The website robots.txt disallows reading this page.');
  const queue=[start.href],seen=new Set(),visited=[],texts=[],pdfLinks=new Set(),discovered=new Set();let blocked='';
  while(queue.length&&visited.length<pageLimit){
    const url=queue.shift();if(seen.has(url))continue;seen.add(url);const target=new URL(url);if(target.origin!==origin||!allowedByRobots(target.pathname,robots))continue;
    try{
      const {buffer,response,url:finalUrl}=await sameOriginFetch(url,origin,MAX_PAGE_TEXT*4);const type=response.headers.get('content-type')||'';
      if(type.includes('pdf')||finalUrl.pathname.toLowerCase().endsWith('.pdf')){pdfLinks.add(finalUrl.href);continue;}
      if(!type.includes('html')&&!type.includes('text'))continue;
      const html=buffer.toString('utf8');const text=cleanHtml(html);if(accessGate(text,response.status)){blocked='The page appears to require login, payment, CAPTCHA or special access. The scanner stopped.';continue;}
      if(!text)continue;const title=decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'').replace(/<[^>]+>/g,'').trim();
      visited.push({url:finalUrl.href,title,characters:text.length});texts.push(`SOURCE PAGE: ${finalUrl.href}\nTITLE: ${title}\n${text.slice(0,MAX_PAGE_TEXT)}`);
      for(const link of extractLinks(html,finalUrl.href)){
        if(link.url.origin!==origin)continue;
        if(link.url.pathname.toLowerCase().endsWith('.pdf'))pdfLinks.add(link.url.href);
        else if(RELEVANT_LINK.test(`${link.label} ${link.url.pathname}`)){discovered.add(link.url.href);if(!seen.has(link.url.href)&&queue.length<pageLimit*3)queue.push(link.url.href);}
      }
    }catch{/* a failed linked page does not stop the rest */}
  }
  let pdfCount=0;for(const url of [...pdfLinks].slice(0,MAX_PDFS)){try{const text=await pdfText(url,origin);if(text.trim()){pdfCount++;texts.push(`SOURCE PDF: ${url}\n${text.slice(0,MAX_PAGE_TEXT)}`);}}catch{/* skip inaccessible PDF */}}
  if(!texts.length)throw new Error(blocked||'No readable public text was found. This simple reader cannot execute JavaScript pages; upload an authorized PDF/DOCX instead.');
  const text=texts.join('\n\n---\n\n').slice(0,MAX_TOTAL_TEXT);const questions=extractQuestionCandidates(text);
  return {kind:'website-scan',url:start.href,originalName:start.hostname,pageCount:visited.length,pdfCount,scannedPages:visited,discoveredLinks:[...discovered].slice(0,30),questionCountDetected:questions.length,questions,text,extractedCharacters:text.length,warning:'Simple public-page reader: it reads accessible static HTML and same-site selectable-text PDFs. It does not execute JavaScript. Review the extract and use only material you are authorized to process.'};
}
