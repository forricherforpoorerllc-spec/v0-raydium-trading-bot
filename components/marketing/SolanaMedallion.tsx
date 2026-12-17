/** Lightweight SVG artwork matching the approved 3D coin direction, independent of the page text. */
export function SolanaMedallion() {
 return <svg className="slx-coin" viewBox="0 0 620 622" width="620" height="622" fill="none" role="presentation" aria-hidden="true">
  <defs>
   <linearGradient id="slx-edge" x1="80" y1="75" x2="510" y2="530" gradientUnits="userSpaceOnUse"><stop stopColor="#2dfdec"/><stop offset=".19" stopColor="#12626c"/><stop offset=".34" stopColor="#071b29"/><stop offset=".57" stopColor="#005c75"/><stop offset=".76" stopColor="#bb3ff4"/><stop offset=".9" stopColor="#07eadf"/><stop offset="1" stopColor="#07131b"/></linearGradient>
   <linearGradient id="slx-face" x1="113" y1="142" x2="492" y2="492"><stop stopColor="#0f3543"/><stop offset=".32" stopColor="#091a28"/><stop offset=".77" stopColor="#040914"/><stop offset="1" stopColor="#09292f"/></linearGradient>
   <linearGradient id="slx-coin-tint" x1="130" y1="125" x2="470" y2="460"><stop stopColor="#02ffe5" stopOpacity=".35"/><stop offset=".48" stopColor="#0f566e" stopOpacity=".08"/><stop offset="1" stopColor="#aa31ff" stopOpacity=".31"/></linearGradient>
   <linearGradient id="slx-mark1" x1="160" y1="190" x2="445" y2="480"><stop stopColor="#0dfce6"/><stop offset=".48" stopColor="#08bff1"/><stop offset="1" stopColor="#aa60ff"/></linearGradient>
   <linearGradient id="slx-mark2" x1="200" y1="255" x2="450" y2="465"><stop stopColor="#4998fc"/><stop offset=".5" stopColor="#a05fff"/><stop offset="1" stopColor="#f767e4"/></linearGradient>
   <linearGradient id="slx-shine" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#50fff8"/><stop offset=".45" stopColor="#0596ba"/><stop offset="1" stopColor="#912ad7"/></linearGradient>
   <filter id="slx-medallion-shadow" x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation="15"/></filter>
   <filter id="slx-medallion-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <ellipse cx="308" cy="576" rx="220" ry="28" fill="#06f9e6" opacity=".22" filter="url(#slx-medallion-shadow)"/>
  <g transform="rotate(-16 310 305)">
   <ellipse cx="325" cy="329" rx="252" ry="271" fill="#06131f" stroke="#0cc6d9" strokeWidth="12" opacity=".85"/>
   <ellipse cx="306" cy="301" rx="253" ry="267" fill="url(#slx-edge)" stroke="url(#slx-shine)" strokeWidth="6"/>
   <ellipse cx="306" cy="301" rx="235" ry="248" stroke="#19fff1" strokeWidth="3" opacity=".74"/>
   <ellipse cx="306" cy="301" rx="216" ry="227" fill="url(#slx-face)" stroke="#071b28" strokeWidth="13"/>
   <ellipse cx="306" cy="301" rx="216" ry="227" fill="url(#slx-coin-tint)"/>
   <ellipse cx="306" cy="301" rx="202" ry="214" stroke="#13e5e4" strokeWidth="2" opacity=".42"/>
   <g filter="url(#slx-medallion-glow)">
    <path d="M207 169H473L435 221H167L207 169Z" fill="#020c17" opacity=".9" transform="translate(6 9)"/>
    <path d="M207 169H473L435 221H167L207 169Z" fill="url(#slx-mark1)"/>
    <path d="M167 267H435L473 321H207L167 267Z" fill="#020b16" opacity=".9" transform="translate(6 9)"/>
    <path d="M167 267H435L473 321H207L167 267Z" fill="url(#slx-mark2)"/>
    <path d="M207 370H473L435 423H167L207 370Z" fill="#020b16" opacity=".9" transform="translate(6 9)"/>
    <path d="M207 370H473L435 423H167L207 370Z" fill="url(#slx-mark2)"/>
   </g>
  </g>
 </svg>
}
