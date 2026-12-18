"use client"
import {useEffect,useRef} from "react"
import {usePathname} from "next/navigation"
import {scopeForPath,type BrowserMetric,type Source} from "@/lib/marketing/free-tools/metrics-schema"
function allowed(){
  return navigator.doNotTrack!=="1"&&(navigator as Navigator&{globalPrivacyControl?:boolean}).globalPrivacyControl!==true
}
function category():Source{
  try{
    if(!document.referrer)return "direct"
    const host=new URL(document.referrer).hostname.toLowerCase()
    if(host===window.location.hostname)return "internal"
    if(/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(host))return "search"
    if(/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|youtube\.com|reddit\.com|x\.com|twitter\.com|linkedin\.com)$/.test(host))return "social"
    return "referral"
  }catch{return "unknown"}
}
function emit(metric:BrowserMetric){
  if(!allowed())return
  void fetch("/api/free-tools/events",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(metric),keepalive:true,credentials:"same-origin"}).catch(()=>{})
}
/** Only public marketing pages. No identifiers, URL query strings or wallet data. */
export function MarketingTraffic(){
  const pathname=usePathname(),last=useRef("")
  useEffect(()=>{
    if(!allowed()||!pathname||last.current===pathname)return
    last.current=pathname
    const scope=scopeForPath(pathname)
    let source:Source=category(),first=false
    try{
      first=!sessionStorage.getItem("slt:marketing-visit")
      if(first)sessionStorage.setItem("slt:marketing-visit","1")
      else source="internal"
    }catch{/* Page views only, no invented session count. */}
    if(first)emit({event:"session_start",scope,source})
    emit({event:"page_view",scope,source})
    let interacted=false
    const change=(e:Event)=>{
      if(scope==="calculator"&&!interacted&&e.target instanceof Element&&e.target.closest("#use-free-tool")){
        interacted=true;emit({event:"calculator_interaction",scope,source:"unknown"})
      }
    }
    const click=(e:MouseEvent)=>{
      if(!["calculator","token","graduation","metadata"].includes(scope)||!(e.target instanceof Element))return
      const link=e.target.closest<HTMLAnchorElement>("a[href]")
      if(!link||!link.closest("#use-free-tool"))return
      try{
        const dest=new URL(link.href,window.location.origin)
        if(dest.origin===window.location.origin&&dest.pathname.startsWith("/dashboard/"))emit({event:"handoff",scope,source:"unknown"})
      }catch{/* invalid link */}
    }
    document.addEventListener("change",change,true)
    document.addEventListener("click",click,true)
    return()=>{document.removeEventListener("change",change,true);document.removeEventListener("click",click,true)}
  },[pathname])
  return null
}
