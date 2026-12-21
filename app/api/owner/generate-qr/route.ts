import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { supabaseServer } from '@/lib/supabaseServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

// Define TypeScript interfaces


export async function POST(request: NextRequest) {
  try {

    // Use the same server client pattern as your auth API
    const supabaseAuth = await supabaseServer();
    
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser();

    if (userError || !user) {
      
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { branch_id } = await request.json();

    if (!branch_id) {
      
      return NextResponse.json({ error: 'Branch ID is required' }, { status: 400 });
    }

    // STEP 1: First get the branch and its shop_id
    
    const { data: branch, error: branchError } = await supabaseAdmin
      .from('shop_branches')
      .select('id, shop_id, name')
      .eq('id', branch_id)
      .single();

    if (branchError || !branch) {
      
      return NextResponse.json({ error: 'Branch not found' }, { status: 404 });
    }

    // STEP 2: Check if user is owner of the shop (not necessarily assigned to the specific branch)
    
    const { data: shopAssignment, error: shopError } = await supabaseAdmin
      .from('shop_user_assignments')
      .select(`
        role_in_shop,
        shops!inner(id, owner_id)
      `)
      .eq('user_id', user.id)
      .eq('shop_id', branch.shop_id)
      .eq('role_in_shop', 'owner')
      .limit(1);

    if (shopError) {
      
      return NextResponse.json({ 
        error: 'Database error checking shop ownership',
              }, { status: 500 });
    }

    if (!shopAssignment || shopAssignment.length === 0) {
      return NextResponse.json({
        error: 'Not authorized - you are not the owner of this shop'
      }, { status: 403 });
    }

    // Generate QR code data - this will be scanned by the customer app
    const qrData = JSON.stringify({
      type: 'laundry_dropoff',
      branch_id: branch_id,
      branch_name: branch.name,
      timestamp: new Date().toISOString()
    });

    // Generate QR code as data URL
    
    const qrCodeDataURL = await QRCode.toDataURL(qrData, {
      width: 400,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    });

    // Store QR code in database or update branch with QR info using admin client
    
    const { error: updateError } = await supabaseAdmin
      .from('shop_branches')
      .update({ 
        qr_code_data: qrData,
        qr_generated_at: new Date().toISOString()
      })
      .eq('id', branch_id);

    if (updateError) {
      console.error('❌ Error storing QR data:', updateError);
      return NextResponse.json({ error: 'Failed to store QR code data' }, { status: 500 });
    }

    

    return NextResponse.json({
      qr_code: qrCodeDataURL,
      branch_id: branch_id,
      branch_name: branch.name,
      generated_at: new Date().toISOString()
    });

  } catch (error) {
    console.error('💥 QR generation error:', error);
    return NextResponse.json({ 
      error: 'Internal server error',
      details: 'Internal server error'
    }, { status: 500 });
  }
}