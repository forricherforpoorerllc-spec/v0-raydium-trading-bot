/**
 * Real bot CLI user-initiated spot entrypoint.
 * The executor is the exact audited one-shot Jupiter/Raydium API, not a
 * replacement swap builder. No RPC, keys, signing or broadcast here.
 */
import * as fs from 'fs';
import * as path from 'path';
import {runSpotTradeMenu} from '../../src/spotMenu';
import type {AuthorizedSpotCliRequest} from '../../src/authorizedSpotCli';

describe('main bot CLI independently authorized Jupiter/Raydium trading',()=>{
  const previousDry=process.env.DRY_RUN;
  afterAll(()=>{
    if(previousDry===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previousDry;
  });
  const mint='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
  function answers(...values:string[]){
    let index=0;
    return jest.fn((_:string)=>{
      const next=values[index++];
      if(next===undefined)throw Error('TEST_UNEXPECTED_PROMPT');
      return next;
    });
  }
  const quote={selectedVenue:'jupiter-build' as const,selectedRouter:'metis' as const,
    comparedBoth:true,comparedVenues:3,amount:'0.005',direction:'buy' as const,
    estimatedOutputBaseUnits:'240000',estimatedRouteFeeLamports:'5000'};
  test('standalone spot adapter forwards wallet, mint, direction, amount and exact owner approval',async()=>{
    delete process.env.DRY_RUN;
    const ask=answers('/home/operator/wallet.json',mint,'1','0.005','APPROVE');
    const write=jest.fn();
    const execution=jest.fn(async(request:AuthorizedSpotCliRequest)=>{
      expect(request).toMatchObject({
        walletFile:'/home/operator/wallet.json',tokenMint:mint,
        direction:'buy',amount:'0.005',
      });
      expect(await request.approve(quote)).toBe(true);
      return {signature:'finalized-real-path-mock',slot:9891914,
        explorerUrl:'https://solscan.io/tx/finalized-real-path-mock',
        venue:'jupiter-build',router:'metis',direction:'buy',
        tokenDeltaBaseUnits:'240000',netSolDeltaLamports:'-5000000',
        feeLamports:5000};
    });
    await expect(runSpotTradeMenu(ask,write,execution as any))
      .resolves.toBe('finalized-real-path-mock');
    expect(execution).toHaveBeenCalledTimes(1);
    expect(write.mock.calls.flat().join(' ')).toContain('jupiter-build / metis');
    expect(write.mock.calls.flat().join(' ')).toContain('Finalized trade signature');
  });
  test('standalone Jupiter-to-Jito adapter passes delivery mode, tip and explicit confirmation',async()=>{
    delete process.env.DRY_RUN;
    const ask=answers('/home/operator/wallet.json',mint,'1','0.005','APPROVE');
    const write=jest.fn();
    const execution=jest.fn(async(request:AuthorizedSpotCliRequest)=>{
      expect(request.delivery).toBe('jito');
      const approved=await request.approve({
        ...quote,submissionTransport:'jito',jitoTipLamports:'10000',
      });
      expect(approved).toBe(true);
      return {signature:'jito-finalized-mock',slot:947312,
        explorerUrl:'https://solscan.io/tx/jito-finalized-mock',
        venue:'jupiter-build',router:'metis',direction:'buy',
        tokenDeltaBaseUnits:'240000',netSolDeltaLamports:'-5000000',feeLamports:5000};
    });
    const result=await runSpotTradeMenu(ask,write,execution as any,'jito');
    expect(result).toBe('jito-finalized-mock');
    expect(write.mock.calls.flat().join(' ')).toContain('Jito signed bundle');
    expect(write.mock.calls.flat().join(' ')).toContain('Jito tip (lamports): 10000');
  });
  test('a rejected approval is returned as false, never authorized',async()=>{
    delete process.env.DRY_RUN;
    const ask=answers('/home/operator/wallet.json',mint,'2','5.25','CANCEL');
    const execute=jest.fn(async(request:AuthorizedSpotCliRequest)=>{
      const approved=await request.approve({
        ...quote,direction:'sell',amount:'5.25',
      });
      expect(approved).toBe(false);
      return null;
    });
    const write=jest.fn();
    await expect(runSpotTradeMenu(ask,write,execute as any)).resolves.toBeNull();
    expect(write.mock.calls.flat().join(' ')).toContain('cancelled');
  });
  test('no positive amount and invalid direction are rejected before trade executor',async()=>{
    delete process.env.DRY_RUN;
    const noTrade=jest.fn();
    await expect(runSpotTradeMenu(answers('/a',mint,'1','0'),jest.fn(),noTrade))
      .rejects.toThrow('SPOT_MENU_AMOUNT_INVALID');
    await expect(runSpotTradeMenu(answers('/a',mint,'3'),jest.fn(),noTrade))
      .rejects.toThrow('SPOT_MENU_DIRECTION_INVALID');
    expect(noTrade).not.toHaveBeenCalled();
  });
  test('dry-run explicitly refuses live signing before reading a wallet path',async()=>{
    process.env.DRY_RUN='true';
    const ask=jest.fn();
    const noTrade=jest.fn();
    await expect(runSpotTradeMenu(ask,jest.fn(),noTrade))
      .rejects.toThrow('SPOT_MENU_LIVE_SIGNING_DISABLED_IN_DRY_RUN');
    expect(ask).not.toHaveBeenCalled();
    expect(noTrade).not.toHaveBeenCalled();
  });
  test('original four-option bot menu is restored with no standalone spot entrypoint',()=>{
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/index.ts'),'utf8');
    expect(source).toContain('[1] Start a new session');
    expect(source).toContain('[2] Restart session from a specific point');
    expect(source).toContain('[3] Launch a new token');
    expect(source).toContain('[4] Freeze / Thaw token accounts');
    expect(source).not.toContain('[5] Buy / Sell');
    expect(source).not.toContain('[6] Buy / Sell');
    expect(source).not.toContain('runSpotTradeMenu');
    expect(source).toContain('requireResolvedForwardWallets([');
  });
});
