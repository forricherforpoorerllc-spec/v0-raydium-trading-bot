"use client"
import {useEffect,useState} from "react"
type Row={date:string;counts:Record<string,number>}
type Summary={mode:"memory"|"shared";daily:Row[];retentionDays:number}
function count(rows:Row[],event:string,scope?:string,source?:string){
  return rows.reduce((sum,row)=>sum+Object.entries(row.counts).reduce((n,[field,value])=>{
    const [e,s,r]=field.split(":")
    return n+(e===event&&(!scope||scope===s)&&(!source||source===r)?value:0)
  },0),0)
}
const num=(n:number)=>n.toLocaleString("en-US")
export function FreeToolsAnalyticsPanel({token}:{token:string}){
  const [open,setOpen]=useState(false),[data,setData]=useState<Summary|null>(null),[error,setError]=useState(false),[days,setDays]=useState(7),[refresh,setRefresh]=useState(0)
  useEffect(()=>{
    if(!open)return
    const controller=new AbortController()
    setData(null);setError(false)
    fetch("/api/admin/free-tools-analytics",{headers:{"x-owner-token":token},cache:"no-store",signal:controller.signal}).then(async r=>{
      const json=await r.json()
      if(!r.ok||!json.ok||!Array.isArray(json.data?.daily))throw Error("unavailable")
      if(!controller.signal.aborted)setData(json.data)
    }).catch(()=>{if(!controller.signal.aborted)setError(true)})
    return()=>controller.abort()
  },[open,token,refresh])
  const rows=data?.daily.slice(-days)||[],ok=count(rows,"lookup_ok"),latency=count(rows,"lookup_ms"),views=count(rows,"page_view"),handoffs=count(rows,"handoff")
  const metrics=[
    ["Tab visits",count(rows,"session_start")],["Page views",views],["Successful lookups",ok],["Calculator interactions",count(rows,"calculator_interaction")],["Launch workflow clicks",handoffs],["RPC requests",count(rows,"rpc_request")],["RPC HTTP/network errors",count(rows,"rpc_failure")],["Lookup errors",count(rows,"lookup_failed")],["Throttled lookups",count(rows,"lookup_limited")],["Cache / coalesced hits",count(rows,"cache_hit")],
  ] as const
  return <>
    <button type="button" onClick={()=>setOpen(true)} className="rounded border border-emerald-500/40 px-3 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/10">Free-tool analytics</button>
    {open&&<div role="dialog" aria-modal="true" aria-label="Free-tool analytics" className="fixed inset-0 z-[100] overflow-y-auto bg-black/80 p-3 md:p-8" onKeyDown={e=>{if(e.key==="Escape")setOpen(false)}}>
      <div className="mx-auto max-w-4xl rounded-xl border border-white/15 bg-[#101216] p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">Free-tool analytics</h2>
          <div className="flex items-center gap-2"><label className="text-xs">Period <select className="rounded bg-black p-1" value={days} onChange={e=>setDays(Number(e.target.value))}><option value={1}>Today (UTC)</option><option value={7}>7 days</option><option value={30}>30 days</option></select></label><button type="button" onClick={()=>setRefresh(n=>n+1)} className="rounded border border-white/20 p-2 text-xs">Refresh</button><button autoFocus type="button" onClick={()=>setOpen(false)} className="rounded border border-white/20 p-2 text-xs">Close</button></div>
        </div>
        <p className="mt-3 text-xs leading-5 text-white/60">Aggregate, best-effort marketing counts. Tab visits are not unique people; workflow clicks are not purchases. No wallet or transaction data is collected.</p>
        {error?<p role="alert" className="mt-4 text-red-300">Free-tool analytics are temporarily unavailable. The existing owner console is unaffected.</p>:!data?<p role="status" className="mt-4">Loading free-tool analytics…</p>:<>
          <p className="mt-3 text-xs text-white/60">{data.mode==="shared"?"Shared aggregate storage":"Single-process memory — counts reset on restart; not suitable for shared production reporting."}</p>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">{metrics.map(([label,value])=><div key={label} className="min-w-0 rounded-lg border border-white/10 p-3"><p className="text-xs text-white/60">{label}</p><p className="mt-2 break-all text-xl font-semibold text-emerald-300">{num(value)}</p></div>)}</div>
          <p className="mt-4 text-xs text-white/70">Average successful lookup: {ok?Math.round(latency/ok)+" ms":"—"} · Workflow clicks per 100 public page views: {views?(handoffs/views*100).toFixed(1):"—"}</p>
          <h3 className="mt-6 font-semibold">Tool usage</h3><div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="text-white/60"><th className="py-2">Tool</th><th>Views</th><th>Successful lookups / interactions</th><th>Workflow clicks</th></tr></thead><tbody>{([["Token checker","token"],["Graduation checker","graduation"],["Metadata checker","metadata"],["Cost calculator","calculator"]] as const).map(([label,scope])=><tr key={scope} className="border-t border-white/10"><td className="py-2">{label}</td><td>{num(count(rows,"page_view",scope))}</td><td>{num(count(rows,scope==="calculator"?"calculator_interaction":"lookup_ok",scope))}</td><td>{num(count(rows,"handoff",scope))}</td></tr>)}</tbody></table></div>
          <h3 className="mt-6 font-semibold">Visit sources</h3><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{["direct","search","social","referral","internal","unknown"].map(source=><div key={source} className="flex justify-between rounded border border-white/10 p-2 text-xs"><span className="capitalize text-white/60">{source}</span><span>{num(count(rows,"session_start",undefined,source))}</span></div>)}</div>
          <h3 className="mt-6 font-semibold">Daily trend (UTC)</h3><div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="text-white/60"><th>Date</th><th>Views</th><th>Lookups</th><th>Clicks</th></tr></thead><tbody>{rows.map(row=><tr key={row.date} className="border-t border-white/10"><td className="py-2">{row.date}</td><td>{num(count([row],"page_view"))}</td><td>{num(count([row],"lookup_ok"))}</td><td>{num(count([row],"handoff"))}</td></tr>)}</tbody></table></div>
        </>}
      </div>
    </div>}
  </>
}
