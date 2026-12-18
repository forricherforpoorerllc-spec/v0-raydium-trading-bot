/** Actual Redis Lua acceptance. The dedicated throwaway CI-only server must be explicitly enabled. */
import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {enterSharedLookup,LookupBusy,LOOKUP_LIMITS} from "../../lib/marketing/free-tools/limit"
import {key,type ToolState} from "../../lib/marketing/free-tools/state"
import {sharedTokenLookup} from "../../lib/marketing/free-tools/shared-cache"
import {METRIC_INCREMENT_SCRIPT,METRIC_READ_SCRIPT} from "../../lib/marketing/free-tools/metrics"
import type {TokenReport} from "../../lib/marketing/free-tools/core"
const exec=promisify(execFile)
const enabled=process.env.FREE_TOOL_REDIS_TEST==="true"
const suite=enabled?describe:describe.skip
const state:ToolState={async command(args){
  if(!enabled)throw Error("Test store not enabled")
  const {stdout}=await exec("redis-cli",["-h","127.0.0.1","-p","6391","--json",...args.map(String)],{timeout:3000})
  return JSON.parse(stdout.trim())
}}
suite("public tools: atomic shared state across independent requests",()=>{
  beforeAll(async()=>{expect(await state.command(["PING"])).toBe("PONG")})
  beforeEach(async()=>{await state.command(["FLUSHDB"])})
  test("burst of 24 concurrent requests admits only three globally; all others fail safely",async()=>{
    const settled=await Promise.allSettled(Array.from({length:24},(_,i)=>enterSharedLookup(state,"client"+i)))
    const accepted=settled.filter((r):r is PromiseFulfilledResult<()=>Promise<void>>=>r.status==="fulfilled")
    expect(accepted).toHaveLength(3)
    expect(settled.filter(r=>r.status==="rejected").every(r=>r.status==="rejected"&&r.reason instanceof LookupBusy)).toBe(true)
    await Promise.all(accepted.map(r=>r.value()))
    const leave=await enterSharedLookup(state,"new");await leave()
    expect(await state.command(["ZCARD",key("leases")])).toBe(0)
  },15000)
  test("actual Redis maintains shared hourly client and global caps and expires dead leases",async()=>{
    for(let i=0;i<24;i++)await (await enterSharedLookup(state,"same"))()
    await expect(enterSharedLookup(state,"same")).rejects.toBeInstanceOf(LookupBusy)
    expect(await state.command(["TTL",key("quota:client:same")])).toBeGreaterThan(0)
    await state.command(["SET",key("quota:all"),LOOKUP_LIMITS.global-1,"EX",3600])
    await (await enterSharedLookup(state,"last"))()
    await expect(enterSharedLookup(state,"fresh")).rejects.toBeInstanceOf(LookupBusy)
    await state.command(["DEL",key("quota:all")])
    await state.command(["ZADD",key("leases"),1,"expired"])
    await (await enterSharedLookup(state,"other"))()
    expect(await state.command(["ZSCORE",key("leases"),"expired"])).toBeNull()
  },15000)
  test("two independent cache clients perform one lookup for the same mint and do not extend TTL",async()=>{
    const mint="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
    const result={mint,program:"SPL Token",markets:[],metadata:{},graduation:{},checkedAt:new Date().toISOString()} as TokenReport
    let runs=0
    const load=async()=>{runs++;await new Promise(r=>setTimeout(r,150));return result}
    const both=await Promise.all([sharedTokenLookup(state,mint,load),sharedTokenLookup(state,mint,load)])
    expect(both).toEqual([result,result]);expect(runs).toBe(1)
    expect(await state.command(["TTL",key("token:"+mint)])).toBeGreaterThan(0)
    const ttl=Number(await state.command(["PTTL",key("token:"+mint)]))
    await sharedTokenLookup(state,mint,load)
    expect(Number(await state.command(["PTTL",key("token:"+mint)]))).toBeLessThanOrEqual(ttl)
    expect(runs).toBe(1)
  },15000)
  test("aggregate counters are atomic, bounded to date key and expire",async()=>{
    const k=key("metrics:2026-12-17")
    await Promise.all(Array.from({length:12},()=>state.command(["EVAL",METRIC_INCREMENT_SCRIPT,1,k,3024000,"page_view:home:direct",1])))
    const rows=await state.command(["EVAL",METRIC_READ_SCRIPT,1,k])
    expect(rows).toEqual([["page_view:home:direct","12"]])
    expect(await state.command(["TTL",k])).toBeGreaterThan(0)
  },15000)
})
