import {Keypair} from '@solana/web3.js';
import bs58 from 'bs58';
import {
  classifyStandaloneJupiterExecuteResponse,
} from '../../src/jupiterExecutionOutcome';
import type {JupiterValidatedSignedOrder} from '../../src/jupiterSignedOrder';

const taker=Keypair.generate();
const sig=bs58.encode(new Uint8Array(64).fill(7));
const otherSig=bs58.encode(new Uint8Array(64).fill(8));
const signed:JupiterValidatedSignedOrder={
  source:'jupiter-v2-wallet-signature-validated',
  requestId:'test-order-1',taker:taker.publicKey.toBase58(),signature:sig,
  signedTransactionBase64:'not-used-by-classifier',
  inputAmountBaseUnits:'1000000',expectedOutputAmountBaseUnits:'25000000',
  signerVerified:true,exactPreparedMessageVerified:true,
  instructionPolicyReviewed:false,submissionAuthorized:false,broadcast:false,
};
function response(body: unknown,status=200) {
  return classifyStandaloneJupiterExecuteResponse(signed,{httpStatus:status,body},'22000000');
}
const success = {
  status:'Success',signature:sig,code:0,
  totalInputAmount:'1000000',totalOutputAmount:'23000000',
};

describe('Jupiter /execute outcome is never equivalent to finalized chain settlement',()=>{
  test('provider Success still requires finality and cannot resubmit',()=>{
    expect(response(success)).toMatchObject({
      kind:'provider-reported-success-unfinalized',reason:'PROVIDER_SUCCESS_AWAITING_FINALIZED_CHAIN_RECEIPT',
      signature:sig,requestId:'test-order-1',providerCode:0,
      providerInputAmountBaseUnits:'1000000',providerOutputAmountBaseUnits:'23000000',
      safeToResubmit:false,requiresChainReconciliation:true,finalized:false,
    });
  });
  test('provider Failed cannot grant automatic retry even with error code',()=>{
    expect(response({...success,status:'Failed',code:-1000})).toMatchObject({
      kind:'provider-reported-failure-unfinalized',providerCode:-1000,
      requiresChainReconciliation:true,safeToResubmit:false,finalized:false,
    });
  });
  test('output below floor is flagged even when provider says Success',()=>{
    expect(response({...success,totalOutputAmount:'21999999'})).toMatchObject({
      kind:'provider-reported-output-shortfall',safeToResubmit:false,
      providerOutputAmountBaseUnits:'21999999',
    });
  });
  test('response with different signature is unknown, never a success',()=>{
    expect(response({...success,signature:otherSig})).toMatchObject({
      kind:'pending-or-unknown',reason:'PROVIDER_SIGNATURE_IDENTITY_MISMATCH',
      safeToResubmit:false,
    });
  });
  test('missing signature is unknown',()=>{
    expect(response({...success,signature:null})).toMatchObject({
      kind:'pending-or-unknown',reason:'PROVIDER_SIGNATURE_IDENTITY_MISMATCH',
    });
  });
  test.each([429,500,502,504,null])('HTTP %s cannot prove a failed trade',httpStatus=>{
    expect(classifyStandaloneJupiterExecuteResponse(signed,{httpStatus,body:success},
      '22000000')).toMatchObject({
        kind:'pending-or-unknown',reason:'PROVIDER_HTTP_NOT_SUCCESS_OR_MISSING',
      });
  });
  test('malformed JSON and ambiguous statuses never claim settlement',()=>{
    expect(response(null).kind).toBe('pending-or-unknown');
    expect(response({...success,status:'Pending'}).kind).toBe('pending-or-unknown');
    expect(response('ok').kind).toBe('pending-or-unknown');
  });
  test.each(['23.0','-1','NaN','18446744073709551616',null])(
    'malformed output amount %s does not count as success',out=>{
      expect(response({...success,totalOutputAmount:out}).kind).toBe('pending-or-unknown');
    },
  );
  test('failed response can lack numeric amounts, still needs reconciliation',()=>{
    expect(response({status:'Failed',signature:sig,code:-2003})).toMatchObject({
      kind:'provider-reported-failure-unfinalized',
      providerInputAmountBaseUnits:null,providerOutputAmountBaseUnits:null,
      safeToResubmit:false,
    });
  });
  test('signed validation status may not be fabricated',()=>{
    expect(()=>classifyStandaloneJupiterExecuteResponse(
      {...signed,signerVerified:false} as any,{httpStatus:200,body:success},
      '22000000',
    )).toThrow('JUPITER_EXEC_OUTCOME_UNTRUSTED_SIGNED_ORDER');
  });
  test('minimum output must be a positive base-unit integer',()=>{
    expect(()=>response(success)).not.toThrow();
    expect(()=>classifyStandaloneJupiterExecuteResponse(signed,
      {httpStatus:200,body:success},'0')).toThrow('JUPITER_EXEC_OUTCOME_INVALID_MIN_OUTPUT');
  });
  test('cannot classify a malformed order signature',()=>{
    expect(()=>classifyStandaloneJupiterExecuteResponse(
      {...signed,signature:'fake'}, {httpStatus:200,body:success},'1',
    )).toThrow('JUPITER_EXEC_OUTCOME_INVALID_ORDER_SIGNATURE');
  });
});
