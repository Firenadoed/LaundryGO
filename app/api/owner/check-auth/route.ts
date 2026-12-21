// app/api/owner/check-auth/route.ts
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { supabaseServer } from '@/lib/supabaseServer'
import { NextResponse } from 'next/server'

// Define proper TypeScript interfaces
interface Role {
  name: string;
}

interface UserRole {
  user_id: string;
  role_id: string;
  roles: Role; // ← Object, not array!
}

export async function GET() {
  try {
    // Use the same server client for session check as in login
    const supabaseAuth = await supabaseServer()
    
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser()
    
    if (userError) {
      console.error("Session error:", userError)
      return NextResponse.json({ authorized: false, error: "Session error" })
    }
    
    if (!user) {
      return NextResponse.json({ authorized: false, error: "Not authenticated" })
    }

    // Use supabaseAdmin for role query (bypasses RLS)
    const { data: roleData, error: roleError } = await supabaseAdmin
      .from("user_roles")
      .select(`
        user_id,
        role_id,
        roles (
          name
        )
      `)
      .eq("user_id", user.id) as { data: UserRole[] | null, error: { message: string } | null }

    if (roleError) {
      console.error("Role query error:", roleError)
      return NextResponse.json({ authorized: false, error: "Failed to check permissions" })
    }

    if (!roleData || roleData.length === 0) {
      return NextResponse.json({ authorized: false, error: "No role assigned. Please contact support." })
    }

    // CORRECTED: roles is an object, not array
    const hasOwnerRole = roleData.some(role => role.roles?.name === 'owner')

    if (!hasOwnerRole) {
      
      return NextResponse.json({ authorized: false, error: "Owner access required" })
    }

    return NextResponse.json({ 
      authorized: true,
      user: {
        id: user.id,
        email: user.email
      }
    })

  } catch (error) {
    console.error("Owner auth check error:", error)
    return NextResponse.json({ 
      authorized: false, 
      error: "Internal server error" 
    }, { status: 500 })
  }
}