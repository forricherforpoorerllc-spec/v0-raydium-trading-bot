/**
 * Read-only simulation for an already prepared, single-wallet Jupiter order.
 *
 * This function ONLY calls Solana's simulateTransaction RPC, with signature
 * verification disabled and the recent blockhash replaced by the RPC.
 * No wallets are loaded, no signatures are created, and NO transaction is
 * submitted to the cluster.
 *
 * A successful simulation is NOT execution readiness. The transaction may be
 * stale seconds later, and program/account policy review is still required.
 */
import { Connection, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { JupiterPreparedSpotOrder } from './jupiterOrder';

export interface JupiterSimulationResult {
  status: 'simulated-success' | 'simulated-failure';
  transactionSimulationOnly: true;
  signed: false;
  broadcast: false;
  unitsConsumed: number | null;
  err: unknown | null;
  outputMint: string;
  taker: string;
  estimatedTokenOutputBaseUnits: string | null;
  slot: number;
}

export async function simulateStandaloneJupiterOrder(
  order: JupiterPreparedSpotOrder,
  connection: Pick<Connection, 'simulateTransaction'>,
): Promise<JupiterSimulationResult> {
  if (order.readyForAutomaticExecution !== false ||
      order.signed !== false || order.broadcast !== false) {
    throw Error('JUPITER_SIMULATION_UNSAFE_ORDER_STATE');
  }
  if (!order.transactionBase64 ||
      !Number.isInteger(order.transactionBytes) ||
      order.transactionBytes > 1232 || order.transactionBytes < 80) {
    throw Error('JUPITER_SIMULATION_INVALID_SERIALIZED_LENGTH');
  }
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
  } catch {
    throw Error('JUPITER_SIMULATION_INVALID_TRANSACTION');
  }
  const feePayer = tx.message.staticAccountKeys[0]?.toBase58();
  const signers = tx.message.staticAccountKeys.slice(
    0, tx.message.header.numRequiredSignatures
  ).map(x=>x.toBase58());
  if (feePayer !== order.taker || !signers.includes(order.taker) ||
      order.feePayer !== feePayer) {
    throw Error('JUPITER_SIMULATION_SIGNER_MISMATCH');
  }
  if (Buffer.from(tx.serialize()).length !== order.transactionBytes) {
    throw Error('JUPITER_SIMULATION_SIZE_MISMATCH');
  }
  // This is READ ONLY. replaceRecentBlockhash permits testing an unsigned
  // transaction independently of network expiry, but cannot prove a future
  // real transaction would land.
  let simulated: Awaited<ReturnType<Connection['simulateTransaction']>>;
  try {
    simulated = await connection.simulateTransaction(tx,{
      sigVerify:false,replaceRecentBlockhash:true,commitment:'confirmed',
    });
  } catch {
    throw Error('JUPITER_SIMULATION_RPC_FAILED');
  }
  if (!simulated || !simulated.context ||
      !Number.isSafeInteger(simulated.context.slot) || !simulated.value) {
    throw Error('JUPITER_SIMULATION_INVALID_RPC_RESULT');
  }
  const value=simulated.value;
  const units = value.unitsConsumed == null ? null : value.unitsConsumed;
  if (units !== null && (!Number.isSafeInteger(units) || units < 0)) {
    throw Error('JUPITER_SIMULATION_INVALID_COMPUTE_UNITS');
  }
  // Optional: estimated token delta if RPC exposes per-owner Token-2022
  // balances. No guessing from quotes if the RPC omits balances.
  let outputDelta: string | null = null;
  try {
    const owner=new PublicKey(order.taker).toBase58();
    const pre=value.preTokenBalances ?? [];
    const post=value.postTokenBalances ?? [];
    const total=(rows:typeof pre):bigint=>(rows||[])
      .filter(x=>x.owner===owner && x.mint===order.outputMint)
      .reduce((sum,x)=>sum + BigInt(x.uiTokenAmount.amount),0n);
    if (post.some(x=>x.owner===owner && x.mint===order.outputMint)) {
      outputDelta=(total(post)-total(pre)).toString();
    }
  } catch {
    outputDelta=null;
  }
  return {
    status:value.err === null ? 'simulated-success' : 'simulated-failure',
    transactionSimulationOnly:true,signed:false,broadcast:false,
    unitsConsumed:units,err:value.err,
    outputMint:order.outputMint,taker:order.taker,
    estimatedTokenOutputBaseUnits:outputDelta,
    slot:simulated.context.slot,
  };
}
