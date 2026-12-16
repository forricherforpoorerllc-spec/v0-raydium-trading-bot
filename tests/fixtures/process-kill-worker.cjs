'use strict';
// Process-level SIGKILL fixture. Uses the real signed journal modules,
// but NEVER loads a Solana RPC connection or broadcasts a transaction.
const path=require('path');
const bs58=require('bs58');
const {Keypair,SystemProgram,Transaction,TransactionMessage,VersionedTransaction}=require('@solana/web3.js');
const {prepareCustodyJournal}=require('../../src/custodyJournal.ts');
const {prepareTradeJournal}=require('../../src/tradeJournal.ts');
const mode=process.argv[2];
const session=process.env.PHASE4_TEST_SESSION || 'phase4_killed_child';
const payer=Keypair.generate();
const hash=Keypair.generate().publicKey.toBase58();
let signature;
if(mode==='custody'){
  const tx=new Transaction().add(SystemProgram.transfer({
    fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:10000,
  }));
  tx.feePayer=payer.publicKey;
  tx.recentBlockhash=hash;
  tx.sign(payer);
  signature=bs58.encode(tx.signature);
  prepareCustodyJournal(tx,signature,987654321,session);
}else if(mode==='trade'||mode==='jito-partial'){
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,recentBlockhash:hash,
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:10000,
    })],
  }).compileToV0Message());
  tx.sign([payer]);
  signature=bs58.encode(Buffer.from(tx.signatures[0]));
  if(mode==='trade')prepareTradeJournal(tx,signature,'swap',session);
  else prepareTradeJournal(tx,signature,'jito-bundle',session,'synthetic-crashed-bundle',3);
}else throw Error('Invalid crash worker mode');
// Stream only the PUBLIC transaction signature, never private key material.
// Parent kills with SIGKILL after this newline; write and directory fsync
// have already completed, but there is NO broadcast.
process.stdout.write('READY '+signature+'\n',()=>{
  setInterval(()=>{},10000);
});
