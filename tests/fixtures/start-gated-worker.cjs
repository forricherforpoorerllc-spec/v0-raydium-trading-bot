'use strict';
// Synthetic worker: no trading imports, no network calls, no wallet keys.
// It can touch the marker only after an authorized parent-start handshake.
const fs=require('fs');
const {waitForDurableParentStart}=require('../../src/parentStartGate.ts');
(async ()=>{
  await waitForDurableParentStart(process.stdin,true,6000);
  fs.writeFileSync(process.env.GATE_TEST_MARKER,'authorized');
  process.stdout.write('AUTHORIZED\n');
})().catch(error=>{
  process.stderr.write('GATE_REFUSED '+String(error.message)+'\n');
  process.exitCode=1;
});
