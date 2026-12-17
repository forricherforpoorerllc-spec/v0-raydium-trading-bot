type Candle={x:number;yOpen:number;yClose:number;wickTop:number;wickBottom:number;up:boolean}
const CLOSES=[27,29,26,30,35,33,38,34,40,43,39,44,47,46,51,56,50,52,57,63,58,66,71,69,72,67,74,78,76,83,79,88,84,91,95,93,99,103,101,107,110,106,112,118]
const candles:Candle[]=CLOSES.map((close,i)=>{const previous=i===0?close-2:CLOSES[i-1];const yClose=600-close*4.15,yOpen=600-previous*4.15;return {x:i*19.35+8,yOpen,yClose,wickTop:Math.min(yOpen,yClose)-10-(i%4)*2,wickBottom:Math.max(yOpen,yClose)+10+(i%3)*3,up:close>=previous}})
const line=(offset:number)=>candles.map((c,i)=>(i===0?"M":"L")+c.x.toFixed(1)+" "+(c.yClose+offset+(offset>0?Math.sin(i/2.5)*5:0)).toFixed(1)).join(" ")
/** Pure SVG chart: deterministic, decorative, never presented as live market data. */
export function MarketingHeroChart(){
 const path=line(0);return <svg className="slx-chart" viewBox="0 0 850 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs><filter id="slx-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="slx-purple" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><linearGradient id="slx-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#00e8e9" stopOpacity=".22"/><stop offset="1" stopColor="#00e8e9" stopOpacity="0"/></linearGradient></defs>
  <g stroke="#27f6f2" strokeOpacity=".085">{Array.from({length:9},(_,i)=><line key={"h"+i} x1="0" y1={95+i*59} x2="850" y2={95+i*59}/>)}{Array.from({length:13},(_,i)=><line key={"v"+i} x1={24+i*65} y1="60" x2={24+i*65} y2="590"/>)}</g>
  <path fill="url(#slx-area)" d={path+" L 850 595 L 0 595 Z"}/>
  <g>{candles.map((c,i)=><g key={i} className="slx-candle" style={{animationDelay:Math.min(i*.055,2.1)+"s"}}><line x1={c.x} y1={c.wickTop} x2={c.x} y2={c.wickBottom} stroke={c.up?"#00f0d7":"#cd58f1"} strokeWidth="1.4"/><rect x={c.x-5} y={Math.min(c.yOpen,c.yClose)} width="10" height={Math.max(5,Math.abs(c.yClose-c.yOpen))} rx="1" fill={c.up?"#00efda":"#d16ae7"}/></g>)}</g>
  <path className="slx-chart-purple" d={line(43)}/>
  <path className="slx-chart-track" d={path}/>
 </svg>
}
