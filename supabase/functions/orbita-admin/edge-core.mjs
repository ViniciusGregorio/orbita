// Server-only Edge Function core. No keys are sent to the browser.
export function createAdminEdge(env, fetcher = fetch) {
  const base=env.SUPABASE_URL, secret=env.SUPABASE_SERVICE_ROLE_KEY, publicKey=env.SUPABASE_ANON_KEY, redirect=env.ORBITA_INVITE_REDIRECT;
  const valid = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base||'') && !!secret && !!publicKey && /^https:\/\/[a-z0-9.-]+(?:\/[^?#]*)?$/i.test(redirect||'');
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  const headers={apikey:secret,authorization:`Bearer ${secret}`,'content-type':'application/json'};
  async function rpc(name,payload){
    const r=await fetcher(`${base}/rest/v1/rpc/${name}`,{method:'POST',headers,body:JSON.stringify(payload)});
    if(!r.ok)throw Error('service failure'); return r.json();
  }
  async function safeSettings(){
    const r=await fetcher(`${base}/auth/v1/settings`,{headers:{apikey:publicKey}});
    if(!r.ok)return false;
    const settings=await r.json(); return settings.disable_signup===true && settings.mailer_autoconfirm===false;
  }
  async function readBounded(request){
    if(!request.body)throw Error('missing body');
    const reader=request.body.getReader(),chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw Error('body too large')}chunks.push(value)}
    const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength}return JSON.parse(new TextDecoder().decode(bytes));
  }
  return async request=>{
    if(!valid)return reply({error:'not_configured'},503);
    if(request.method!=='POST')return reply({error:'method_not_allowed'},405);
    const authorization=request.headers.get('authorization')||'';
    if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization))return reply({error:'unauthorized'},401);
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return reply({error:'bad_request'},400);
    try {
      const userResponse=await fetcher(`${base}/auth/v1/user`,{headers:{apikey:publicKey,authorization}});
      if(!userResponse.ok)return reply({error:'unauthorized'},401);
      const actor=await userResponse.json();
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actor.id||'') || !actor.email_confirmed_at || actor.is_anonymous)return reply({error:'unauthorized'},401);
      if(await rpc('orbita_admin_check',{p_actor:actor.id})!==true)return reply({error:'forbidden'},403);
      let body;try{body=await readBounded(request)}catch{return reply({error:'bad_request'},400)}
      if(body.action==='status')return reply({administrator:true});
      if(!['grant','reconcile','recovery'].includes(body.action) || typeof body.reference!=='string')return reply({error:'invalid_input'},400);
      const ref=body.reference.trim();if(!/^E[0-9]{20}[A-Za-z0-9]{11}$/.test(ref))return reply({error:'invalid_input'},400);
      if(!await safeSettings())return reply({error:'unsafe_auth_settings'},503);
      if(body.action==='recovery'){
        // The operator must establish identity through an independent private channel.
        if(body.identityConfirmed!==true)return reply({error:'invalid_input'},400);
        const rows=await rpc('orbita_payment_recovery',{p_actor:actor.id,p_ref:ref});
        const record=rows?.[0];
        // Do not distinguish unknown, pending, expired, or unconfirmed accounts.
        if(!record)return reply({error:'review_required'},409);
        const endpoint=new URL(`${base}/auth/v1/admin/generate_link`);endpoint.searchParams.set('redirect_to',redirect);
        const response=await fetcher(endpoint,{method:'POST',headers,body:JSON.stringify({type:'recovery',email:record.buyer_email})});
        if(!response.ok)return reply({error:'review_required'},409);
        const recovery=await response.json();let link;
        try{link=new URL(recovery.action_link)}catch{return reply({error:'review_required'},409)}
        if((recovery.id||recovery.user?.id)!==record.buyer_id || link.origin!==base || recovery.redirect_to!==redirect || link.searchParams.get('redirect_to')!==redirect || link.searchParams.get('type')!=='recovery')return reply({error:'review_required'},409);
        return reply({status:'recovery_ready',expires_at:record.expires_at,invite_link:link.href});
      }
      if(body.action==='reconcile'){
        const rows=await rpc('orbita_payment_status',{p_actor:actor.id,p_ref:ref}); const item=rows?.[0];
        if(!item)return reply({status:'not_found'});
        if(item.status==='granted')return reply({status:'granted',expires_at:item.expires_at});
        if(item.status==='cancelled')return reply({status:'cancelled'});
        // A known pre-existing confirmed buyer can be finished safely and
        // atomically; an uncertain invite remains for manual investigation.
        if(item.status==='pending' && item.buyer_id){
          const expires=await rpc('orbita_payment_finalize',{p_actor:actor.id,p_ref:ref,p_buyer:item.buyer_id});
          return reply({status:'granted',expires_at:expires});
        }
        return reply({status:'pending_review'});
      }
      if(body.manuallyConfirmed!==true || typeof body.email!=='string')return reply({error:'invalid_input'},400);
      const email=body.email.trim().toLowerCase(); if(email.length>254||!/^[^@\s]+@[^@\s]+$/.test(email))return reply({error:'invalid_input'},400);
      const records=await rpc('orbita_payment_reserve',{p_actor:actor.id,p_ref:ref,p_email:email}); const reservation=records?.[0];
      if(!reservation)return reply({error:'review_required'},409);
      if(!reservation.is_new){
        if(reservation.status==='granted'){
          const rows=await rpc('orbita_payment_status',{p_actor:actor.id,p_ref:ref});
          return reply({status:'already_granted',expires_at:rows?.[0]?.expires_at??null});
        }
        return reply({error:reservation.status==='unconfirmed_existing'?'unconfirmed_existing':'pending_review'},409);
      }
      let buyerId=reservation.buyer_id, inviteLink=null;
      if(!buyerId){
        // Signups must remain disabled throughout this operation, and the SQL
        // reservation has rejected any existing unconfirmed account.
        if(!await safeSettings())return reply({error:'pending_review'},409);
        const endpoint=new URL(`${base}/auth/v1/admin/generate_link`);endpoint.searchParams.set('redirect_to',redirect);
        const response=await fetcher(endpoint,{method:'POST',headers,body:JSON.stringify({type:'invite',email})});
        if(!response.ok)return reply({error:'pending_review'},409);
        const invitation=await response.json();buyerId=invitation.id||invitation.user?.id;
        let link;try{link=new URL(invitation.action_link)}catch{return reply({error:'pending_review'},409)}
        if(!/^[0-9a-f-]{36}$/i.test(buyerId||'') || link.origin!==base || invitation.redirect_to!==redirect || link.searchParams.get('redirect_to')!==redirect)return reply({error:'pending_review'},409);
        inviteLink=link.href;
      }
      const expires=await rpc('orbita_payment_finalize',{p_actor:actor.id,p_ref:ref,p_buyer:buyerId});
      return reply({status:'granted',expires_at:expires,invite_link:inviteLink});
    } catch {return reply({error:'review_required'},503)}
  };
}
