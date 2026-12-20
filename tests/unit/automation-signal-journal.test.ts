import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {claimSignal,markSignal,readSignal,withAutomationOwnerLock} from '../../src/automation/signalJournal';
const owner='DQeSuTR5MnvYNXEdoU5vtnY6x6BoA1mxJFyKuxvN7ibs';
const mint='8GTcgY7pN7Wm9tk8rMobsk6AX2GLWbdUgWkL4NtWPkDC';
const sourceSignature='3CPFXffHTo7WTotSK2uRZbQroAmVWCbPd4fTPmVDJpFXoqkfPxTTGYPDx8PXdJTQGoUM6rHgcTrLjcPxiEm2Wkr8';
const tradeSignature='4RYXxpKaQJCve18boyw4YiiDdwDPmPSQHzSMUnPiQkuBwYwoQjHtEAwBti582qqqpT8QUzFnxCwTzKFURoSBoidh';
let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'automation-journal-'));
  process.env.AUTOMATION_JOURNAL_DIR=dir});
afterEach(()=>{delete process.env.AUTOMATION_JOURNAL_DIR;fs.rmSync(dir,{recursive:true,force:true})});
test('a source trade is claimed once, even after unknown or completed outcome',()=>{
  const input={sourceSignature,strategy:'copy' as const,owner,mint};
  const entry=claimSignal(input);
  expect(readSignal(input)?.state).toBe('claimed');
  expect(()=>claimSignal(input)).toThrow();
  expect(markSignal(entry,'unknown',{reason:'RPC outcome unavailable'}).state).toBe('unknown');
  expect(()=>claimSignal(input)).toThrow();
  expect(()=>markSignal(entry,'finalized',{tradeSignature})).toThrow('AUTOMATION_JOURNAL_ALREADY_TERMINAL');
});
test('finalized entry requires the actual swap signature',()=>{
  const entry=claimSignal({sourceSignature,strategy:'sniper',owner,mint});
  expect(()=>markSignal(entry,'finalized')).toThrow('AUTOMATION_JOURNAL_FINAL_RECEIPT_REQUIRED');
  expect(markSignal(entry,'finalized',{tradeSignature}).tradeSignature).toBe(tradeSignature);
});
test('persistent storage is mandatory before a claim',()=>{
  delete process.env.AUTOMATION_JOURNAL_DIR;
  expect(()=>claimSignal({sourceSignature,strategy:'copy',owner,mint}))
    .toThrow('AUTOMATION_PERSISTENT_JOURNAL_REQUIRED');
});
test('same funded owner is serialized and an unknown result remains locked',async()=>{
  await withAutomationOwnerLock(owner,async()=>{
    await expect(withAutomationOwnerLock(owner,async()=>null)).rejects.toMatchObject({code:'EEXIST'});
  });
  await expect(withAutomationOwnerLock(owner,async()=>{throw Error('unknown settlement')}))
    .rejects.toThrow('unknown settlement');
  await expect(withAutomationOwnerLock(owner,async()=>null)).rejects.toMatchObject({code:'EEXIST'});
});
