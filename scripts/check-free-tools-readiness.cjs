// Read-only, explicit opt-in smoke checks. Never prints values or calls trading RPCs.
'use strict'
const {createHash}=require('node:crypto')
function httpsUrl(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash?u:null}catch{return null}}
function same(a,b){return b&&createHash('sha256').update(a).digest('hex')===createHash('sha256').update(b).digest('hex')}
const env=process.env
async function run(){
  const problems=[]
  const rpc=httpsUrl(env.FREE_TOOLS_RPC_URL)
  if(!rpc)problems.push('FREE_TOOLS_RPC_URL must be a dedicated HTTPS endpoint')
  if(rpc&&['RPC_URL','RPC_URL_2','RPC_URL_3','RPC_URL_FALLBACK_1','RPC_URL_FALLBACK_2'].some(k=>same(rpc.href,httpsUrl(env[k])?.href)))problems.push('Free-tool RPC must not reuse a configured trading RPC')
  if(env.FREE_TOOLS_REQUIRE_DEDICATED_RPC!=='true')problems.push('Set FREE_TOOLS_REQUIRE_DEDICATED_RPC=true for production')
  if(env.FREE_TOOLS_STATE_MODE!=='shared')problems.push('Shared state is required for durable analytics and a shared public quota')
  const state=httpsUrl(env.FREE_TOOLS_STATE_REST_URL)
  if(!state||state.search||!env.FREE_TOOLS_STATE_REST_TOKEN?.trim())problems.push('Dedicated HTTPS shared-state URL and token required')
  if(!env.FREE_TOOLS_RATE_LIMIT_SALT||env.FREE_TOOLS_RATE_LIMIT_SALT.length<32)problems.push('Generate a separate random >=32-character client-bucket salt')
  if(!/^[1-8]$/.test(env.FREE_TOOLS_TRUSTED_PROXY_HOPS||''))problems.push('Confirm origin isolation and actual trusted proxy hop count; then set 1–8')
  if(problems.length){console.error(problems.join('\n'));process.exitCode=1;return}
  if(!process.argv.includes('--check-remote')){
    console.log('PASS: free-tool configuration shape only; no remote provider or proxy verification performed.')
    return
  }
  try{
    const read=await fetch(rpc.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',{encoding:'base64',commitment:'confirmed'}]}),redirect:'error',signal:AbortSignal.timeout(10000)})
    const data=await read.json()
    if(!read.ok||data.error||data.result?.value?.owner!=='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'||Buffer.from(data.result.value.data[0],'base64')[44]!==6)throw Error()
    const ping=await fetch(state.href,{method:'POST',headers:{Authorization:'Bearer '+env.FREE_TOOLS_STATE_REST_TOKEN,'Content-Type':'application/json'},body:'["PING"]',redirect:'error',signal:AbortSignal.timeout(3000)})
    if(!ping.ok||(await ping.json()).result!=='PONG')throw Error()
    console.log('PASS: dedicated RPC returned the expected USDC mint data and dedicated state responded to PING. No transactions or writes.')
  }catch{console.error('FAIL: dedicated free-tool provider or state connectivity. Check secret configuration privately.');process.exitCode=1}
}
run()
