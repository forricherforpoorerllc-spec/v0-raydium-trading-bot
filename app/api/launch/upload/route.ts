import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const contentType = req.headers.get('content-type') || ''
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json({ ok: false, error: 'Missing file upload' }, { status: 400 })
  }

  try {
    const form = await req.formData()
    const file = form.get('file')

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Missing file upload' }, { status: 400 })
    }

    const allowed = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
    if (!allowed.includes(file.type)) {
      return NextResponse.json({ ok: false, error: 'Unsupported image type' }, { status: 400 })
    }

    const maxBytes = 5 * 1024 * 1024
    if (file.size > maxBytes) {
      return NextResponse.json({ ok: false, error: 'Image exceeds 5MB limit' }, { status: 400 })
    }

    const buf = Buffer.from(await file.arrayBuffer())
    const uri = `data:${file.type};base64,${buf.toString('base64')}`

    return NextResponse.json({ ok: true, uri })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Upload failed' }, { status: 500 })
  }
}
