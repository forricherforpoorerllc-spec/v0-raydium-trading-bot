/** Public planning values only. Never read or transfer a wallet credential, authorize recovery, or submit a transaction. */
export type LaunchBudgetAction="spl"|"token2022"|"pumpfun"|"launchlab"|"raydium-cpmm"|"raydium-amm-v4"|"pumpswap"
export type LaunchFeeOption={
  id:LaunchBudgetAction;label:string;platformFeeSol:number;href:string;
  creatorBuy?:boolean;liquidity?:boolean;buyers?:"optional-fixed"|"required-variable"
}
export const PUMP_BUYER_SOL_ESTIMATE=0.1
export const CALCULATOR_SOURCE="cost-calculator"
type Params={get:(key:string)=>string|null}

export function parseBudgetSol(raw:string|null,max=1000000):string|undefined{
  if(raw===null||!/^(0|[1-9]\d{0,6})(?:\.\d{1,6})?$/.test(raw))return undefined
  const n=Number(raw)
  return Number.isFinite(n)&&n<=max?raw:undefined
}
function parseBuyerCount(raw:string|null,min:number):number|undefined{
  return raw!==null&&/^[0-3]$/.test(raw)&&Number(raw)>=min?Number(raw):undefined
}
export function readBudgetHandoff(params:Params,action:LaunchBudgetAction){
  if(params.get("source")!==CALCULATOR_SOURCE||params.get("action")!==action)return undefined
  return {
    creatorBuy:action==="pumpfun"||action==="launchlab"?parseBudgetSol(params.get("creatorBuy"),action==="launchlab"?10:1000000):undefined,
    liquidity:action==="raydium-cpmm"||action==="raydium-amm-v4"||action==="pumpswap"?parseBudgetSol(params.get("liquidity")):undefined,
    buyers:action==="pumpfun"||action==="raydium-amm-v4"?parseBuyerCount(params.get("buyers"),action==="raydium-amm-v4"?1:0):undefined,
    buyerSol:action==="raydium-amm-v4"?parseBudgetSol(params.get("buyerSol")):undefined,
  }
}
export function budgetHandoffHref(option:LaunchFeeOption,values:{buy:string;liquidity:string;wallets:number;buyerSol:string}){
  const [path,query]=option.href.split("?")
  const q=new URLSearchParams(query||"")
  q.set("source",CALCULATOR_SOURCE)
  q.set("action",option.id)
  if(option.creatorBuy)q.set("creatorBuy",values.buy)
  if(option.liquidity)q.set("liquidity",values.liquidity)
  if(option.buyers)q.set("buyers",String(values.wallets))
  if(option.buyers==="required-variable")q.set("buyerSol",values.buyerSol)
  return path+"?"+q.toString()
}
