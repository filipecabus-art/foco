/* Foco: abre direto da cópia guardada no aparelho e busca a versão nova em segundo plano. */
const C='foco-v1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin)return;
 if(u.pathname.endsWith('/version.txt')||u.searchParams.has('fresh'))return;
 const page=r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('/index.html');
 if(page){e.respondWith((async()=>{const c=await caches.open(C),hit=await c.match('index.html');
  const net=fetch(r,{cache:'no-cache'}).then(async res=>{if(res&&res.ok&&res.type==='basic')await c.put('index.html',res.clone());return res}).catch(()=>null);
  if(hit){e.waitUntil(net);return hit}const res=await net;return res||new Response('<!doctype html><meta charset="utf-8"><title>Foco</title><p style="font-family:sans-serif;padding:24px">Sem conexão. Abra o Foco de novo quando a internet voltar.</p>',{status:503,headers:{'content-type':'text/html; charset=utf-8'}})})());return}
 e.respondWith(caches.open(C).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(res=>{if(res&&res.ok)c.put(r,res.clone());return res}).catch(()=>hit);return hit||net}))});
