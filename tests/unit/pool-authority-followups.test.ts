import {settleConfirmedPoolAuthorityChanges} from '../../lib/pool-authority-followups'

describe('PumpSwap follow-up authority changes are confirmed-only',()=>{
  const fn=jest.fn(async (_kind:'mint'|'freeze'):Promise<string|null>=>'test-signature')
  beforeEach(()=>fn.mockClear())
  test('no selected action is no-op regardless of pool readiness',async()=>{
    const result=await settleConfirmedPoolAuthorityChanges({
      mintRequested:false,freezeRequested:false,
      poolFinalized:false,platformFeeConfirmed:false,revoke:fn,
    })
    expect(result).toEqual({signatures:[],errors:[]})
    expect(fn).not.toHaveBeenCalled()
  })
  test.each([[false,true],[true,false],[false,false]])(
    'unconfirmed original pool=%s fee=%s means no authority transaction',
    async(poolFinalized,platformFeeConfirmed)=>{
      const result=await settleConfirmedPoolAuthorityChanges({
        mintRequested:true,freezeRequested:true,poolFinalized,
        platformFeeConfirmed,revoke:fn,
      })
      expect(fn).not.toHaveBeenCalled()
      expect(result.signatures).toEqual([])
      expect(result.errors[0]).toMatch(/original pool and service-fee receipt/)
    })
  test('signed mint and freeze receipts are independently returned',async()=>{
    fn.mockImplementation(async kind=>kind+'-confirmed-signature')
    const result=await settleConfirmedPoolAuthorityChanges({
      mintRequested:true,freezeRequested:true,
      poolFinalized:true,platformFeeConfirmed:true,revoke:fn,
    })
    expect(fn.mock.calls.map(c=>c[0])).toEqual(['mint','freeze'])
    expect(result).toEqual({
      signatures:['mint-confirmed-signature','freeze-confirmed-signature'],errors:[],
    })
  })
  test('a mint authority receipt error does not falsify freeze receipt',async()=>{
    fn.mockImplementation(async kind=>{
      if(kind==='mint')throw Error('ORIGINAL_SIGNATURE_UNKNOWN')
      return 'freeze-confirmed-signature'
    })
    const result=await settleConfirmedPoolAuthorityChanges({
      mintRequested:true,freezeRequested:true,
      poolFinalized:true,platformFeeConfirmed:true,revoke:fn,
    })
    expect(result.signatures).toEqual(['freeze-confirmed-signature'])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatch(/ORIGINAL_SIGNATURE_UNKNOWN/)
  })
})
