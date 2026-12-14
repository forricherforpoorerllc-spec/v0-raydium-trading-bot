import {calculatePumpLaunchBudget} from '../../src/launch/pumpLaunchBudget'

describe('Pump.fun launch wallet budget — no broadcast',()=>{
 test('default no-snipe launch budgets fee, rent/gas reserve and Jito tip',()=>{
  const x=calculatePumpLaunchBudget({})
  expect(x.platformFeeLamports).toBe(45_000_000)
  expect(x.jitoTipLamports).toBe(100_000)
  expect(x.estimatedRentAndGasReserveLamports).toBe(20_000_000)
  expect(x.requiredLamports).toBe(65_100_000)
 })
 test('includes initial buy, every funded wallet, gas reserve and deferred platform fee',()=>{
  const x=calculatePumpLaunchBudget({
   devBuySol:0.4,snipeCount:3,snipeSolPerWallet:0.1,jitoTipLamports:250000,
  })
  expect(x.platformFeeLamports).toBe(165_000_000)
  expect(x.devBuyLamports).toBe(400_000_000)
  expect(x.snipeFundingLamports).toBe(300_000_000)
  expect(x.estimatedRentAndGasReserveLamports).toBe(35_000_000)
  expect(x.requiredLamports).toBe(900_250_000)
 })
 test('rejects non-integer/out-of-range wallet counts and Jito tips',()=>{
  expect(()=>calculatePumpLaunchBudget({snipeCount:-1})).toThrow(/COUNT_OUT_OF_RANGE/)
  expect(()=>calculatePumpLaunchBudget({snipeCount:1.2})).toThrow(/COUNT_OUT_OF_RANGE/)
  expect(()=>calculatePumpLaunchBudget({snipeCount:4})).toThrow(/COUNT_OUT_OF_RANGE/)
  expect(()=>calculatePumpLaunchBudget({jitoTipLamports:0})).toThrow(/TIP_OUT_OF_RANGE/)
  expect(()=>calculatePumpLaunchBudget({jitoTipLamports:10_000_000})).toThrow(/TIP_OUT_OF_RANGE/)
 })
 test('rejects invalid SOL amounts before metadata upload or any fee',()=>{
  expect(()=>calculatePumpLaunchBudget({devBuySol:-0.1})).toThrow(/INVALID_PUMPFUN_DEV_BUY/)
  expect(()=>calculatePumpLaunchBudget({devBuySol:Infinity})).toThrow(/INVALID_PUMPFUN_DEV_BUY/)
  expect(()=>calculatePumpLaunchBudget({devBuySol:NaN})).toThrow(/INVALID_PUMPFUN_DEV_BUY/)
  expect(()=>calculatePumpLaunchBudget({snipeCount:1,snipeSolPerWallet:-1})).toThrow(/INVALID_PUMPFUN_SNIPE/)
  expect(()=>calculatePumpLaunchBudget({snipeCount:1,snipeSolPerWallet:0})).toThrow(/SNIPE_WALLET_AMOUNT_TOO_SMALL/)
 })
})
