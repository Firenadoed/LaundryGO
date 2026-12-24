import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { supabaseServer } from '@/lib/supabaseServer'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {

    const supabaseAuth = await supabaseServer()
    const { data: { user }, error: authError } = await supabaseAuth.auth.getUser()

    if (authError || !user) {
      console.error('❌ Auth error:', authError)
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    // Get the user's shop (with current logo URL)
    const { data: shop, error: shopError } = await supabaseAdmin
      .from('shops')
      .select('id, name, logo_url')
      .eq('owner_id', user.id)
      .single()

    if (shopError) {
      console.error('❌ Shop query error:', shopError)
      return NextResponse.json({ error: "Failed to find shop" }, { status: 500 })
    }

    if (!shop) {
      return NextResponse.json({ error: "No shop found for this user" }, { status: 404 })
    }

    

    // Validate file
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
    const maxSize = 5 * 1024 * 1024 // 5MB

    if (!validTypes.includes(file.type)) {
      return NextResponse.json({ 
        error: 'Invalid file type. Please upload JPEG, PNG, or WebP image.' 
      }, { status: 400 })
    }

    if (file.size > maxSize) {
      return NextResponse.json({ 
        error: 'File too large. Maximum size is 5MB.' 
      }, { status: 400 })
    }

    // Verify magic bytes match the declared type (file.type is client-supplied)
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
    const isPng =
      header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47
    const isWebp =
      String.fromCharCode(...header.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...header.slice(8, 12)) === 'WEBP'
    const signatureValid =
      ((file.type === 'image/jpeg' || file.type === 'image/jpg') && isJpeg) ||
      (file.type === 'image/png' && isPng) ||
      (file.type === 'image/webp' && isWebp)
    if (!signatureValid) {
      return NextResponse.json({
        error: 'Invalid file type. Please upload JPEG, PNG, or WebP image.'
      }, { status: 400 })
    }

    // DELETE OLD LOGO IF EXISTS
    if (shop.logo_url) {
      try {
        // Extract filename from current logo URL
        const currentLogoPath = shop.logo_url.split('/').pop()
        if (currentLogoPath) {
          
          const { error: deleteError } = await supabaseAdmin.storage
            .from('shop-logos')
            .remove([`${shop.id}/${currentLogoPath}`])
          
          if (deleteError) {
            console.warn('⚠️ Could not delete old logo:', deleteError.message)
            // Continue with upload even if delete fails
          } else {
            
          }
        }
      } catch (deleteError) {
        console.warn('⚠️ Error during old logo deletion:', deleteError)
        // Continue with upload
      }
    }

    // Create unique filename strictly from validated MIME type
    const mimeToExt: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }
    const fileExt = mimeToExt[file.type]
    if (!fileExt) {
      return NextResponse.json({
        error: 'Invalid file type. Please upload JPEG, PNG, or WebP image.'
      }, { status: 400 })
    }
    const fileName = `${shop.id}/logo-${Date.now()}.${fileExt}`

    // Convert file to buffer
    const fileBuffer = await file.arrayBuffer()

    // Upload to Supabase Storage
    const { error: uploadError } = await supabaseAdmin.storage
      .from('shop-logos')
      .upload(fileName, fileBuffer, {
        contentType: file.type,
        upsert: true
      })

    if (uploadError) {
      console.error('❌ Storage upload error:', uploadError)
      return NextResponse.json({ 
        error: 'Failed to upload logo' 
      }, { status: 500 })
    }

    // Get public URL
    const { data: { publicUrl } } = supabaseAdmin.storage
      .from('shop-logos')
      .getPublicUrl(fileName)

    // Update shop with new logo URL
    const { error: updateError } = await supabaseAdmin
      .from('shops')
      .update({ 
        logo_url: publicUrl,
        updated_at: new Date().toISOString()
      })
      .eq('id', shop.id)

    if (updateError) {
      console.error('❌ Shop update error:', updateError)
      
      // Clean up: delete the newly uploaded file since update failed
      try {
        await supabaseAdmin.storage
          .from('shop-logos')
          .remove([fileName])
        
      } catch (deleteError) {
        console.error('Failed to cleanup uploaded file:', deleteError)
      }
      
      return NextResponse.json({ 
        error: `Failed to update shop: ${updateError.message}` 
      }, { status: 500 })
    }

    return NextResponse.json({ 
      url: publicUrl,
      message: 'Shop logo uploaded successfully'
    })

  } catch (error) {
    console.error('💥 Unexpected error:', error)
    return NextResponse.json({ 
      error: `Upload failed: ${(error instanceof Error ? error.message : 'Unknown error')}` 
    }, { status: 500 })
  }
}
