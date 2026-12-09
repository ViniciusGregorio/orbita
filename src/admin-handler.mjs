const COOKIE = '__Host-orbita_admin';
const jwt = value => typeof value === 'string' && value.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
const baseHeaders = { 'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer', 'x-frame-options':'DENY' };
const json = (value, status, extra = {}) => new Response(JSON.stringify(value), {status,headers:{...baseHeaders,'content-type':'application/json; charset=utf-8',...extra}});
const setCookie = value => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600`;
const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
const routes = new Set(['/admin','/admin.css','/admin.mjs','/api/admin/session','/api/admin/action','/api/admin/logout']);
function cookie(request) {
  const values=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(`${COOKIE}=`));
  const token=values.length===1 ? values[0].slice(COOKIE.length+1) : '';
  return jwt(token) ? token : '';
}
async function readJson(request) {
  if (!request.body) throw Error('missing body');
  const reader=request.body.getReader(), chunks=[]; let size=0;
  while(true){ const {done,value}=await reader.read(); if(done) break; size+=value.byteLength; if(size>8192){await reader.cancel();throw Error('too large');} chunks.push(value); }
  const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder().decode(all));
}
export function createAdminRouter(assets) {
  return {
    handles(request) { return routes.has(new URL(request.url).pathname); },
    async fetch(request, env) {
      const path=new URL(request.url).pathname;
      if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(env.SUPABASE_URL||'') || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY||'')) return json({error:'not_configured'},503);
      if (['/admin','/admin.css','/admin.mjs'].includes(path)) {
        if(request.method!=='GET' && request.method!=='HEAD') return json({error:'method_not_allowed'},405);
        const item=assets[path]; if (!item) return json({error:'not_found'},404);
        return new Response(item.body,{headers:{...baseHeaders,'content-type':item.type,'content-security-policy':`default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ${env.SUPABASE_URL}`}});
      }
      if(request.method!=='POST') return json({error:'method_not_allowed'},405);
      if(request.headers.get('origin')!==new URL(request.url).origin) return json({error:'origin_forbidden'},403);
      if(path==='/api/admin/logout') return json({signed_out:true},200,{'set-cookie':clearCookie});
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||'')) return json({error:'bad_request'},400);
      let data;try{data=await readJson(request)}catch{return json({error:'bad_request'},400)}
      const token=path==='/api/admin/session' ? data?.access_token : cookie(request);
      if(!jwt(token)) return json({error:'unauthorized'},401);
      const payload=path==='/api/admin/session' ? {action:'status'} : data;
      if (path==='/api/admin/action' && (!payload || !['grant','reconcile','recovery'].includes(payload.action))) return json({error:'bad_request'},400);
      try {
        const upstream=await fetch(`${env.SUPABASE_URL}/functions/v1/orbita-admin`,{method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(payload)});
        let reply; try{reply=await upstream.json()}catch{return json({error:'service_unavailable'},503)}
        if(!upstream.ok) return json({error:typeof reply?.error==='string'?reply.error:'service_unavailable'},[400,401,403,409,429].includes(upstream.status)?upstream.status:503);
        if(path==='/api/admin/session') {
          if(reply?.administrator!==true) return json({error:'forbidden'},403);
          return json({administrator:true},200,{'set-cookie':setCookie(token)});
        }
        // Forward only well-defined fields; never pass upstream diagnostics or keys.
        return json({status:reply.status,expires_at:reply.expires_at??null,invite_link:reply.invite_link??null},200);
      } catch{return json({error:'service_unavailable'},503)}
    },
  };
}
