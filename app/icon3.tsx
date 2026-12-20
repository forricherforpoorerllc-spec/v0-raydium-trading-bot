import { ImageResponse } from 'next/og'
import { BrandTile } from '@/components/marketing/BrandTile'
export const size = { width: 512, height: 512 }
export const contentType = 'image/png'
export default function Icon3() {
  return new ImageResponse(
    <BrandTile size={size.width} radius={113}/>, {...size},
  )
}
