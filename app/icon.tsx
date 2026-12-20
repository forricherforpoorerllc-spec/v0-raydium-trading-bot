import { ImageResponse } from 'next/og'
import { BrandTile } from '@/components/marketing/BrandTile'
export const size = { width: 192, height: 192 }
export const contentType = 'image/png'
export default function Icon() {
  return new ImageResponse(
    <BrandTile size={size.width} radius={42}/>, {...size},
  )
}
