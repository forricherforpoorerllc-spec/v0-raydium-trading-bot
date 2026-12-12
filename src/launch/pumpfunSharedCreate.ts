/**
 * Shared PumpPortal token-creation transaction constructor.
 * Used by both the dashboard API and the CLI launcher.
 *
 * This only builds and signs a transaction. It does not broadcast, buy/sell,
 * fund wallets, or submit bundles. Callers retain custody/Jito responsibilities.
 */
import {Keypair,VersionedTransaction} from '@solana/web3.js'
import fetch from 'node-fetch'

export interface PumpCreateMetadata {
 name:string
 symbol:string
 uri:string
}
export interface PumpCreateParameters {
 devBuySol:number
 slippagePercent:number
 priorityFeeSol:number
 portalUrl?:string
}
type Fetcher = typeof fetch

export async function buildSharedPumpCreateTx(
 owner:Keypair,mint:Keypair,metadata:PumpCreateMetadata,
 config:PumpCreateParameters,request:Fetcher=fetch,
):Promise<VersionedTransaction>{
 if(!metadata.name?.trim() || !metadata.symbol?.trim() || !metadata.uri?.startsWith('https://'))
  throw Error('PUMP_CREATE_INVALID_METADATA')
 if(!Number.isFinite(config.devBuySol)||config.devBuySol<0||
    !Number.isFinite(config.slippagePercent)||config.slippagePercent<0||config.slippagePercent>100||
    !Number.isFinite(config.priorityFeeSol)||config.priorityFeeSol<0||config.priorityFeeSol>0.01)
  throw Error('PUMP_CREATE_INVALID_AMOUNTS')
 const body={
  publicKey:owner.publicKey.toBase58(),
  action:'create',
  tokenMetadata:{name:metadata.name,symbol:metadata.symbol,uri:metadata.uri},
  mint:mint.publicKey.toBase58(),
  denominatedInSol:'true',
  amount:String(config.devBuySol),
  slippage:config.slippagePercent,
  priorityFee:config.priorityFeeSol,
  pool:'pump',
 }
 const response=await request(config.portalUrl||'https://pumpportal.fun/api/trade-local',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(body),
 })
 if(!response.ok){
  const msg=await response.text()
  throw Error('PumpPortal create API '+response.status+': '+msg.slice(0,300))
 }
 const bytes=Buffer.from(await response.arrayBuffer())
 if(bytes.length>4096)throw Error('PUMP_CREATE_UNEXPECTED_TRANSACTION_SIZE')
 const tx=VersionedTransaction.deserialize(bytes)
 if(tx.message.header.numRequiredSignatures!==2||
   !tx.message.staticAccountKeys[0]?.equals(owner.publicKey)||
   !tx.message.staticAccountKeys[1]?.equals(mint.publicKey))
  throw Error('PUMP_CREATE_TX_UNSAFE: unexpected signer or mint authority')
 tx.sign([owner,mint])
 if(tx.serialize().length>1232)throw Error('PUMP_CREATE_TRANSACTION_EXCEEDS_SOLANA_PACKET_LIMIT')
 return tx
}
