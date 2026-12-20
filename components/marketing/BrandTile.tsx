import { BrandGlyph } from "./BrandGlyph"

export function BrandTile({ size, radius }: { size: number; radius: number }) {
  return <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#07131d", borderRadius: radius }}>
    <BrandGlyph width={Math.round(size * 0.84)} height={Math.round(size * 0.71)}/>
  </div>
}
