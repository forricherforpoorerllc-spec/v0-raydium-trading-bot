import {MemoryLookupGate,LookupBusy,clientBucket,LOOKUP_LIMITS} from "../../lib/marketing/free-tools/limit"
import {ToolRpcCircuit} from "../../lib/marketing/free-tools/circuit"
import {makeRestToolState,getToolState} from "../../lib/marketing/free-tools/state"
import {validateBrowserMetric,scopeForPath} from "../../lib/marketing/free-tools/metrics-schema"

describe("free tools only: local traffic protection",()=>{
  test("per-client request budget, idempotent release and expiry",()=>{
    let now=1
    const gate=new MemoryLookupGate(()=>now)
    for(let i=0;i<LOOKUP_LIMITS.perClient;i++){const release=gate.enter("a");release();release()}
    expect(()=>gate.enter("a")).toThrow(LookupBusy)
    gate.enter("b")()
    now+=LOOKUP_LIMITS.windowMs
    gate.enter("a")()
  })
  test("global and concurrent limits cannot be bypassed by changing client keys",()=>{
    const gate=new MemoryLookupGate()
    const held=[gate.enter("a"),gate.enter("b"),gate.enter("c")]
    expect(()=>gate.enter("d")).toThrow(LookupBusy)
    held.forEach(release=>release())
    for(let i=3;i<LOOKUP_LIMITS.global;i++)gate.enter("client"+i)()
    expect(()=>gate.enter("other")).toThrow(LookupBusy)
  })
  test("forwarded addresses are trusted only from a configured right-hand proxy chain",()=>{
    const h=(s:string)=>new Headers({"x-forwarded-for":s,"x-real-ip":"198.51.100.9"})
    expect(clientBucket(h("198.51.100.1, 192.0.2.10"),"")).toBe("anonymous")
    expect(clientBucket(h("198.51.100.1, 192.0.2.10"),"1")).toBe(clientBucket(h("198.51.100.2, 192.0.2.10"),"1"))
    expect(clientBucket(h("198.51.100.1, 192.0.2.10"),"1")).not.toContain("192.0.2.10")
    expect(clientBucket(h("not-an-ip"),"1")).toBe("anonymous")
  })
  test("free RPC cooldown opens and permits a single recovery probe",()=>{
    let now=1
    const breaker=new ToolRpcCircuit(()=>now)
    for(let i=0;i<3;i++){breaker.enter();breaker.failure()}
    expect(()=>breaker.enter()).toThrow("TOOL_RPC_COOLDOWN")
    now+=30000
    breaker.enter()
    expect(()=>breaker.enter()).toThrow("TOOL_RPC_COOLDOWN")
    breaker.success();expect(()=>breaker.enter()).not.toThrow()
  })
  test("a failed shared store fails closed without revealing its endpoint or credential",async()=>{
    const request=jest.fn(async()=>({ok:false}) as Response) as unknown as typeof fetch
    const state=makeRestToolState("https://example.invalid","fake-only-test",request)
    await expect(state.command(["GET","demo"])).rejects.toThrow("TOOL_STATE_UNAVAILABLE")
    expect(()=>makeRestToolState("http://example.invalid","fake-only-test",request)).toThrow("TOOL_STATE_UNAVAILABLE")
    const previous=process.env.FREE_TOOLS_STATE_MODE,previousUrl=process.env.FREE_TOOLS_STATE_REST_URL
    try{process.env.FREE_TOOLS_STATE_MODE="shared";delete process.env.FREE_TOOLS_STATE_REST_URL;expect(()=>getToolState()).toThrow("TOOL_STATE_UNAVAILABLE")}
    finally{if(previous===undefined)delete process.env.FREE_TOOLS_STATE_MODE;else process.env.FREE_TOOLS_STATE_MODE=previous;if(previousUrl===undefined)delete process.env.FREE_TOOLS_STATE_REST_URL;else process.env.FREE_TOOLS_STATE_REST_URL=previousUrl}
  })
  test("browser telemetry accepts only enum-only events, never token addresses or URLs",()=>{
    const valid={event:"handoff",scope:"calculator",source:"unknown"}
    expect(validateBrowserMetric(valid)).toEqual(valid)
    for(const invalid of [{...valid,mint:"some-wallet"},{...valid,scope:"https://example.com/private"},{...valid,source:"real-referrer"}, {...valid,event:"trade_paid"},{...valid,scope:"home"}])expect(validateBrowserMetric(invalid)).toBeNull()
    expect(scopeForPath("/dashboard/pumpfun")).toBe("other")
  })
})
