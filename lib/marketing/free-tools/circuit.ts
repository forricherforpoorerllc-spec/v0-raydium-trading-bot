/** Local fail-fast circuit for the dedicated public lookup RPC only. */
export class ToolRpcCircuit{
  private failures=0
  private reopen=0
  private probing=false
  constructor(private now=()=>Date.now(),private threshold=3,private cooldownMs=30000){}
  enter():void{
    if(this.reopen){
      if(this.now()<this.reopen||this.probing)throw Error("TOOL_RPC_COOLDOWN")
      this.probing=true
    }
  }
  success(){this.failures=0;this.reopen=0;this.probing=false}
  failure(){
    this.failures++
    if(this.probing||this.failures>=this.threshold)this.reopen=this.now()+this.cooldownMs
    this.probing=false
  }
}
