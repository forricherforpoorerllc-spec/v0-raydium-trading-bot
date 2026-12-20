import { ImageResponse } from 'next/og'
import { BrandTile } from '@/components/marketing/BrandTile'
export const size = { width: 48, height: 48 }
export const contentType = 'image/png'
export default function Icon2() {
  return new ImageResponse(
    <BrandTile size={size.width} radius={11}/>, {...size},
  )
}
