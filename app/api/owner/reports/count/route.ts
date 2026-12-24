// app/api/owner/reports/count/route.ts
import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer'
import { verifyOwnerAccess } from '@/lib/owner-auth'

export async function GET() {
  try {
    const auth = await verifyOwnerAccess()
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 })
    }

    const supabase = await supabaseServer()

    // Count pending reports for this owner's shop
    const { count, error } = await supabase
      .from('issue_reports')
      .select('*', { count: 'exact', head: true })
      .eq('shop_id', auth.shopId)
      .eq('status', 'pending')

    if (error) {
      console.error('Error counting reports:', error)
      return NextResponse.json({ error: 'Failed to count reports' }, { status: 500 });
    }

    return NextResponse.json({ count: count || 0 }, { status: 200 });
    
  } catch (error) {
    console.error('Error counting reports:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}