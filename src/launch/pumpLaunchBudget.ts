import {launchPlatformFeeLamports} from './launchPricing'
/**
 * Pre-submit launch budget for the Pump.fun dashboard.
 * An unfunded owner must fail BEFORE uploading metadata, paying a platform
 * fee, funding ancillary wallets or sending a Jito bundle.
 */
import {LAMPORTS_PER_SOL} from '@solana/web3.js'

export interface PumpLaunchBudgetInput {
 devBuySol?:number
 snipeCount?:number
 snipeSolPerWallet?:number
 jitoTipLamports?:number
}

export interface PumpLaunchBudget {
 requiredLamports:number
 platformFeeLamports:number
 devBuyLamports:number
 snipeFundingLamports:number
 jitoTipLamports:number
 estimatedRentAndGasReserveLamports:number
}

const BUFFER_LAMPORTS=20_000_000 // mint, metadata, associated token accounts, fee/rent/gas headroom
const SNIPE_RESERVE_PER_WALLET=5_000_000 // fees + token account rent

function solToLamports(value:number,label:string):number {
 if(!Number.isFinite(value)||value<0||value>100)
  throw new Error('INVALID_PUMPFUN_'+label+'_SOL')
 const lamports=Math.ceil(value*LAMPORTS_PER_SOL)
 if(!Number.isSafeInteger(lamports))
  throw new Error('INVALID_PUMPFUN_'+label+'_LAMPORTS')
 return lamports
}

export function calculatePumpLaunchBudget(input:PumpLaunchBudgetInput):PumpLaunchBudget {
 const count=input.snipeCount ?? 0
 const tip=input.jitoTipLamports ?? 100_000
 if(!Number.isSafeInteger(count)||count<0||count>3)
  throw new Error('PUMPFUN_SNIPE_WALLET_COUNT_OUT_OF_RANGE')
 if(!Number.isSafeInteger(tip)||tip<1_000||tip>5_000_000)
  throw new Error('PUMPFUN_JITO_TIP_OUT_OF_RANGE')
 const devBuySol=input.devBuySol??0
 const devBuyLamports=solToLamports(devBuySol,'DEV_BUY')
 const perSnipeLamports=solToLamports(input.snipeSolPerWallet ?? 0.1,'SNIPE')
 if(count>0 && perSnipeLamports<10_000)
  throw new Error('PUMPFUN_SNIPE_WALLET_AMOUNT_TOO_SMALL')
 const platformFeeLamports=launchPlatformFeeLamports('pumpfun',count)
 const snipeFundingLamports=count*perSnipeLamports
 const estimatedRentAndGasReserveLamports=BUFFER_LAMPORTS+count*SNIPE_RESERVE_PER_WALLET
 const requiredLamports=platformFeeLamports+devBuyLamports+snipeFundingLamports+
  tip+estimatedRentAndGasReserveLamports
 if(!Number.isSafeInteger(requiredLamports)||requiredLamports<=0)
  throw new Error('PUMPFUN_LAUNCH_BUDGET_OVERFLOW')
 return {
  requiredLamports,platformFeeLamports,devBuyLamports,
  snipeFundingLamports,jitoTipLamports:tip,estimatedRentAndGasReserveLamports,
 }
}
