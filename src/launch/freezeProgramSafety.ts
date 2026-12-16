/**
 * Shared mint-ownership and authority inspection for legacy SPL and Token-2022.
 * Fail closed when RPC state is unavailable or inconsistent. Read-only utilities;
 * authorization never submits a freeze/thaw instruction.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  AccountLayout, MintLayout,
} from '@solana/spl-token';

export interface FreezeMintState {
  programId: PublicKey;
  freezeAuthority: PublicKey | null;
}
export interface FreezeAccountRecord {
  address: PublicKey;
  owner: PublicKey;
  amount: bigint;
  isFrozen: boolean;
}

/** Determine the TOKEN program from the mint's actual owner, not its symbol. */
export async function readFreezeMintState(
  connection: Connection, mint: PublicKey,
): Promise<FreezeMintState> {
  const info=await connection.getAccountInfo(mint,'confirmed');
  if(!info)throw new Error('FREEZE_MINT_NOT_FOUND');
  if(!info.owner.equals(TOKEN_PROGRAM_ID)&&!info.owner.equals(TOKEN_2022_PROGRAM_ID))
    throw new Error('FREEZE_MINT_UNSUPPORTED_TOKEN_PROGRAM');
  if(info.data.length<MintLayout.span)throw new Error('FREEZE_MINT_INVALID_LAYOUT');
  const decoded=MintLayout.decode(info.data.subarray(0,MintLayout.span));
  if(!decoded.isInitialized)throw new Error('FREEZE_MINT_NOT_INITIALIZED');
  return {
    programId:info.owner,
    freezeAuthority:decoded.freezeAuthorityOption===1
      ? new PublicKey(decoded.freezeAuthority):null,
  };
}

export function requireFreezeAuthority(
  mint: FreezeMintState, signer: PublicKey,
): void {
  if(!mint.freezeAuthority)throw new Error('FREEZE_AUTHORITY_REVOKED');
  if(!mint.freezeAuthority.equals(signer))
    throw new Error('FREEZE_AUTHORITY_KEY_MISMATCH');
}

/** Enumeration uses only the mint-owner program; Token-2022 accounts
 * may be >165 bytes because of extensions and must NOT use dataSize=165.
 * dataSlice reads the fixed 165-byte base layout, including amount/state. */
export async function readFreezeHolderAccounts(
  connection: Connection, mintAddress: PublicKey, mintState: FreezeMintState,
): Promise<FreezeAccountRecord[]> {
  const filters: Array<{dataSize:number}|{memcmp:{offset:number;bytes:string}}>=
    [{memcmp:{offset:0,bytes:mintAddress.toBase58()}}];
  if(mintState.programId.equals(TOKEN_PROGRAM_ID))
    filters.unshift({dataSize:AccountLayout.span});
  const accounts=await connection.getProgramAccounts(mintState.programId,{
    filters,dataSlice:{offset:0,length:AccountLayout.span},
  });
  const seen=new Set<string>();
  return accounts.map(({pubkey,account})=>{
    const k=pubkey.toBase58();
    if(seen.has(k))throw new Error('FREEZE_DUPLICATE_ACCOUNT_IN_RPC_RESULTS');
    seen.add(k);
    if(!account.owner.equals(mintState.programId)||
       account.data.length<AccountLayout.span)
      throw new Error('FREEZE_UNEXPECTED_TOKEN_ACCOUNT_PROGRAM_OR_SIZE');
    const data=AccountLayout.decode(account.data.subarray(0,AccountLayout.span));
    if(!new PublicKey(data.mint).equals(mintAddress))
      throw new Error('FREEZE_HOLDER_MINT_MISMATCH');
    return {
      address:pubkey,owner:new PublicKey(data.owner),
      amount:data.amount,isFrozen:data.state===2,
    };
  });
}

export async function inspectFreezeTokenAccount(
  connection: Connection, tokenAccount: PublicKey,
  mintAddress: PublicKey, mintState: FreezeMintState,
): Promise<FreezeAccountRecord> {
  const info=await connection.getAccountInfo(tokenAccount,'confirmed');
  if(!info)throw new Error('FREEZE_TOKEN_ACCOUNT_NOT_FOUND');
  if(!info.owner.equals(mintState.programId) ||
     info.data.length<AccountLayout.span)
    throw new Error('FREEZE_TOKEN_ACCOUNT_WRONG_PROGRAM_OR_LAYOUT');
  const data=AccountLayout.decode(info.data.subarray(0,AccountLayout.span));
  if(!new PublicKey(data.mint).equals(mintAddress))
    throw new Error('FREEZE_TOKEN_ACCOUNT_MINT_MISMATCH');
  return {
    address:tokenAccount,owner:new PublicKey(data.owner),
    amount:data.amount,isFrozen:data.state===2,
  };
}
