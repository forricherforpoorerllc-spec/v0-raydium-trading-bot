/**
 * Server-authoritative order permit. An anonymous uid cookie is NOT a trade
 * credential: ONLY an Ed25519 wallet signature on the exact server-issued
 * Jupiter message can authorize a swap. HMAC binds immutable order bytes to
 * exact spend / settlement limits and a short expiration window.
 */
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'crypto';
import type {JupiterPreparedSpotOrder} from './jupiterOrder';
import {resolveStandaloneSpotPermitKey} from './spotExecutionAvailability';
export interface SpotPermitPayload {
  version:1;
  orderHash:string;
  nonce:string;
  issuedAt:number;
  expiresAt:number;
  inputCap:string;
  minOutput:string;
  maxNetSolDebit:string; // used for SOL buys; 0 for token sells
  direction:'buy'|'sell';
}
function secret():string{
  const key=resolveStandaloneSpotPermitKey();
  if(!key)throw Error('SPOT_PERMIT_SERVER_SECRET_NOT_CONFIGURED');
  return key;
}
function orderHash(order:JupiterPreparedSpotOrder):string{
  if(!order||order.source!=='jupiter-v2-unexecuted-order'||
     order.readyForAutomaticExecution!==false||order.signed!==false||
     order.broadcast!==false)throw Error('SPOT_PERMIT_INVALID_ORDER');
  return createHash('sha256').update(JSON.stringify(order)).digest('hex');
}
function validateUnits(s:string,zero=false){
  if(typeof s!=='string'||!(zero?/^(0|[1-9][0-9]*)$/:/^[1-9][0-9]*$/).test(s)||
      BigInt(s)>(1n<<64n)-1n)throw Error('SPOT_PERMIT_INVALID_POLICY');
}
export function issueStandaloneSpotPermit(
  order:JupiterPreparedSpotOrder,
  policy:Pick<SpotPermitPayload,'direction'|'inputCap'|'minOutput'|'maxNetSolDebit'>,
  now=Date.now(),
):string {
  const key=secret();
  validateUnits(policy.inputCap);validateUnits(policy.minOutput);
  validateUnits(policy.maxNetSolDebit,true);
  if(policy.direction!=='buy'&&policy.direction!=='sell')
    throw Error('SPOT_PERMIT_INVALID_DIRECTION');
  if(policy.direction==='buy' && BigInt(policy.maxNetSolDebit)<BigInt(policy.inputCap))
    throw Error('SPOT_PERMIT_INSUFFICIENT_DEBIT_CAP');
  if(BigInt(policy.inputCap)<BigInt(order.inputAmountBaseUnits))
    throw Error('SPOT_PERMIT_CAP_BELOW_ORDER');
  if(BigInt(policy.minOutput)>BigInt(order.expectedOutputAmountBaseUnits))
    throw Error('SPOT_PERMIT_MIN_EXCEEDS_QUOTE');
  if(!Number.isSafeInteger(now)||now<1)throw Error('SPOT_PERMIT_BAD_TIME');
  const body:SpotPermitPayload={
    version:1,orderHash:orderHash(order),nonce:randomBytes(16).toString('hex'),
    issuedAt:now,expiresAt:now+30000,
    inputCap:policy.inputCap,minOutput:policy.minOutput,
    maxNetSolDebit:policy.maxNetSolDebit,direction:policy.direction,
  };
  const payload=Buffer.from(JSON.stringify(body)).toString('base64url');
  const mac=createHmac('sha256',key).update('v1.'+payload).digest('base64url');
  return 'v1.'+payload+'.'+mac;
}
export function verifyStandaloneSpotPermit(
  order:JupiterPreparedSpotOrder,permit:string,now=Date.now(),
  statusOnly=false,
):SpotPermitPayload{
  const key=secret();
  if(typeof permit!=='string'||permit.length>2048 ||
     !/^v1\.[A-Za-z0-9_-]{100,1800}\.[A-Za-z0-9_-]{43}$/.test(permit))
    throw Error('SPOT_PERMIT_MALFORMED');
  const parts=permit.split('.');
  const expected=createHmac('sha256',key).update(parts[0]+'.'+parts[1]).digest();
  const supplied=Buffer.from(parts[2],'base64url');
  if(supplied.length!==expected.length||!timingSafeEqual(expected,supplied))
    throw Error('SPOT_PERMIT_INVALID_HMAC');
  let raw:unknown;
  try {raw=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));}
  catch{throw Error('SPOT_PERMIT_BAD_PAYLOAD');}
  const p=raw as SpotPermitPayload;
  if(!p||p.version!==1||p.orderHash!==orderHash(order)||
     typeof p.nonce!=='string'||!/^[0-9a-f]{32}$/.test(p.nonce)||
     !Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||
     p.expiresAt-p.issuedAt!==30000||
     p.issuedAt>now+1000||
     (statusOnly ? now>p.issuedAt+7*24*60*60*1000 : now>=p.expiresAt)||
     (p.direction!=='buy'&&p.direction!=='sell'))throw Error('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
  validateUnits(p.inputCap);validateUnits(p.minOutput);
  validateUnits(p.maxNetSolDebit,true);
  if(BigInt(p.inputCap)<BigInt(order.inputAmountBaseUnits)||
     BigInt(p.minOutput)>BigInt(order.expectedOutputAmountBaseUnits)||
     (p.direction==='buy'&&BigInt(p.maxNetSolDebit)<BigInt(p.inputCap))||
     (p.direction==='buy'&&order.inputMint!=='So11111111111111111111111111111111111111112')||
     (p.direction==='sell'&&order.outputMint!=='So11111111111111111111111111111111111111112'))
    throw Error('SPOT_PERMIT_POLICY_MISMATCH');
  return p;
}
