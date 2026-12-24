// app/api/owner/users/route.ts
import { supabaseServer } from '@/lib/supabaseServer'
import { supabaseAnon } from '@/lib/supabaseAnon'
import { NextResponse } from 'next/server'

// Define proper TypeScript interfaces
interface Role {
  name: string;
}

interface UserRole {
  user_id: string;
  role_id: string;
  roles: Role;
}

interface Shop {
  id: string;
  name: string;
}

interface Branch {
  id: string;
  name: string;
  shop_id: string;
}

interface ManagedStaffTarget {
  in_shop: boolean;
  is_manageable_in_shop: boolean;
  has_other_shop_assignments: boolean;
  has_privileged_role: boolean;
}

function errorResponse(msg: string, status: number) {
  return NextResponse.json({ error: msg, message: msg }, { status })
}

// Helper function to verify owner access
async function verifyOwnerAccess() {
  try {
    const supabase = await supabaseServer()
    
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    
    if (userError) {
      return { authorized: false as const, error: "Session error", status: 401 }
    }
    
    if (!user) {
      return { authorized: false as const, error: "Not authenticated", status: 401 }
    }

    // Check if user has owner role
    const { data: roleData, error: roleError } = await supabase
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
      return { authorized: false as const, error: "Failed to check permissions", status: 500 }
    }

    const hasOwnerRole = roleData?.some(role => role.roles?.name === 'owner')
    
    if (!hasOwnerRole) {
      return { authorized: false as const, error: "Owner access required", status: 403 }
    }

    // Get owner's shop and branches
    const { data: shop, error: shopError } = await supabase
      .from("shops")
      .select("id, name")
      .eq("owner_id", user.id)
      .single() as { data: Shop | null, error: { message: string } | null }

    if (shopError || !shop) {
      return { authorized: false as const, error: "No shop found for this owner", status: 404 }
    }

    // Get all branches for this shop
    const { data: branches, error: branchesError } = await supabase
      .from("shop_branches")
      .select("id, name, shop_id")
      .eq("shop_id", shop.id)
      .eq("is_active", true) as { data: Branch[] | null, error: { message: string } | null }

    if (branchesError) {
      return { authorized: false as const, error: "Failed to fetch branches", status: 500 }
    }

    return { 
      authorized: true as const, 
      supabase,
      userId: user.id,
      shopId: shop.id,
      shopName: shop.name,
      branches: branches || []
    }

  } catch {
    return { authorized: false as const, error: "Internal server error", status: 500 }
  }
}

// GET - Fetch all users for owner's shop with branch info
export async function GET() {
  try {
    const authResult = await verifyOwnerAccess()
    
    if (!authResult.authorized) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { supabase } = authResult

    // Get users with their branch assignments
    const { data: assignments, error: assignmentsError } = await supabase
      .from("shop_user_assignments")
      .select(`
        user_id,
        role_in_shop,
        branch_id,
        users (
          id,
          full_name,
          email,
          created_at
        ),
        branch:shop_branches(
          id,
          name
        )
      `)
      .eq("shop_id", authResult.shopId)
      .in("role_in_shop", ["employee", "delivery"])
      .eq("is_active", true) as { data: Array<{ users: { id: string; full_name: string | null; email: string; created_at: string }; role_in_shop: string; branch_id: string | null; branch: { name: string } | null }> | null, error: { message: string } | null }

    if (assignmentsError) {
      return NextResponse.json({ error: "Failed to fetch accounts" }, { status: 500 })
    }

    // Transform data to match frontend expectations
    const transformedAccounts = assignments?.map(assignment => ({
      id: assignment.users.id,
      name: assignment.users.full_name || "No Name",
      email: assignment.users.email,
      role: assignment.role_in_shop === "delivery" ? "deliveryman" : assignment.role_in_shop,
      branch_id: assignment.branch_id,
      branch_name: assignment.branch?.name || "No Branch",
      created_at: assignment.users.created_at
    })) || []

    return NextResponse.json({ 
      accounts: transformedAccounts,
      shopId: authResult.shopId,
      shopName: authResult.shopName,
      branches: authResult.branches
    })

  } catch {
    return NextResponse.json({ 
      error: "Internal server error" 
    }, { status: 500 })
  }
}

// POST - Create new user (employee/deliveryman) with branch assignment
export async function POST(request: Request) {
  try {
    const authResult = await verifyOwnerAccess()
    if (!authResult.authorized) {
      return errorResponse(authResult.error, authResult.status)
    }

    const { supabase } = authResult
    const body = await request.json()
    
    const { email, password, name, role, branch_id } = body

    if (!email || !password || !name || !role || !branch_id) {
      return errorResponse("Missing required fields", 400)
    }

    // Validate branch belongs to owner's shop
    const isValidBranch = (authResult.branches ?? []).some(branch => branch.id === branch_id)
    if (!isValidBranch) {
      return errorResponse("Invalid branch selected", 400)
    }

    // Map frontend role to database role
    const dbRole = role === "deliveryman" ? "delivery" : role
    
    if (!["employee", "delivery"].includes(dbRole)) {
      return errorResponse("Invalid role", 400)
    }

    const normalizedEmail = String(email).trim().toLowerCase()

    // Create user in auth
    const { data: authData, error: authError } = await supabaseAnon().auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: { 
          full_name: name,
          name: name,
          role: dbRole, 
          shop_id: authResult.shopId,
          branch_id: branch_id
        },
        emailRedirectTo: process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL}/login` : undefined
      }
    })

    if (authError) {
      const isDuplicate = authError.message?.toLowerCase().includes('already') || authError.status === 422
      return errorResponse(isDuplicate ? "Email already registered" : "Failed to create user", 400)
    }

    if (!authData.user || !authData.user.identities || authData.user.identities.length === 0) {
      return errorResponse("Email already registered", 400)
    }

    // Step 1: Create user in users table
    const { error: userError } = await supabase
      .from('users')
      .insert({
        id: authData.user.id,
        email: normalizedEmail,
        full_name: name,
      })

    if (userError) {
      return errorResponse("Failed to create user record", 400)
    }

    // Step 2: Add to user_roles table
    const { data: roleData, error: roleLookupError } = await supabase
      .from('roles')
      .select('id')
      .eq('name', dbRole)
      .single()

    if (roleLookupError || !roleData) {
      // Clean up
      await supabase.from('users').delete().eq('id', authData.user.id)
      return errorResponse("Failed to assign role", 400)
    }

    const { error: userRoleError } = await supabase
      .from('user_roles')
      .insert({
        user_id: authData.user.id,
        role_id: roleData.id
      })

    if (userRoleError) {
      // Clean up
      await supabase.from('users').delete().eq('id', authData.user.id)
      return errorResponse("Failed to assign role", 400)
    }

    // Step 3: Add to shop_user_assignments table with branch
    const { error: assignmentError } = await supabase
      .from('shop_user_assignments')
      .insert({
        user_id: authData.user.id,
        shop_id: authResult.shopId,
        branch_id: branch_id,
        role_in_shop: dbRole,
        is_active: true
      })

    if (assignmentError) {
      // Clean up
      await supabase.from('users').delete().eq('id', authData.user.id)
      await supabase.from('user_roles').delete().eq('user_id', authData.user.id)
      return errorResponse("Failed to assign to shop", 400)
    }

    return NextResponse.json({ 
      success: true,
      emailConfirmationRequired: !authData.session,
      user: {
        id: authData.user.id,
        email: normalizedEmail,
        name,
        role,
        branch_id
      }
    })

  } catch {
    return errorResponse("Failed to create user", 500)
  }
}

// PUT - Update user (including branch assignment and optional password reset email)
export async function PUT(request: Request) {
  try {
    const authResult = await verifyOwnerAccess()
    if (!authResult.authorized || !authResult.shopId) {
      return errorResponse(authResult.authorized ? "No shop found" : authResult.error, authResult.authorized ? 404 : authResult.status)
    }

    const { supabase } = authResult
    const { id, name, password, sendPasswordReset, branch_id } = await request.json()

    if (!id) {
      return errorResponse("User ID required", 400)
    }

    if (id === authResult.userId) {
      return errorResponse("Cannot modify your own account via staff management", 403)
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc('inspect_managed_staff_target', {
      p_target_user_id: id,
      p_owner_shop_id: authResult.shopId,
    })

    if (rpcError) {
      return errorResponse("Failed to verify staff account", 500)
    }

    const target: ManagedStaffTarget | null = Array.isArray(rpcData) ? (rpcData[0] ?? null) : rpcData

    if (!target || !target.in_shop) {
      return errorResponse("User not found or access denied", 404)
    }

    if (!target.is_manageable_in_shop || target.has_privileged_role) {
      return errorResponse("Cannot manage privileged or non-staff accounts", 403)
    }

    const wantsPasswordReset = sendPasswordReset === true || Boolean(typeof password === 'string' && password.trim())

    if ((wantsPasswordReset || name) && target.has_other_shop_assignments) {
      return errorResponse("Cannot modify global credentials or profile for a user assigned to other shops", 403)
    }

    // Update user's name
    if (name) {
      const { error: updateError } = await supabase
        .from('users')
        .update({ full_name: name })
        .eq('id', id)

      if (updateError) {
        return errorResponse("Failed to update user", 400)
      }
    }

    // Update branch assignment if provided
    if (branch_id) {
      // Validate new branch belongs to owner's shop
      const isValidBranch = (authResult.branches ?? []).some(branch => branch.id === branch_id)
      if (!isValidBranch) {
        return errorResponse("Invalid branch selected", 400)
      }

      const { error: branchUpdateError } = await supabase
        .from('shop_user_assignments')
        .update({ branch_id })
        .eq('user_id', id)
        .eq('shop_id', authResult.shopId)

      if (branchUpdateError) {
        return errorResponse("Failed to update branch", 400)
      }
    }

    // Send self-service password reset email if requested (only reached for single-shop, non-privileged staff)
    if (wantsPasswordReset) {
      const { data: targetUser, error: targetUserError } = await supabase
        .from('users')
        .select('email')
        .eq('id', id)
        .single()

      if (targetUserError || !targetUser?.email) {
        return errorResponse("Failed to look up staff email for password reset", 400)
      }

      const origin = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, '')
      const { error: resetError } = await supabaseAnon().auth.resetPasswordForEmail(
        targetUser.email,
        { redirectTo: `${origin}/callback` }
      )

      if (resetError) {
        return errorResponse("Failed to send password reset email", 400)
      }

      return NextResponse.json({
        success: true,
        passwordResetSent: true,
        message: 'Account updated. A password reset link has been emailed to the staff member.'
      })
    }

    return NextResponse.json({ success: true })

  } catch {
    return errorResponse("Failed to update user", 500)
  }
}

// DELETE - Remove staff from owner's shop; revoke login if single-shop non-privileged staff
export async function DELETE(request: Request) {
  try {
    const authResult = await verifyOwnerAccess()
    if (!authResult.authorized || !authResult.shopId) {
      return errorResponse(authResult.authorized ? "No shop found" : authResult.error, authResult.authorized ? 404 : authResult.status)
    }

    const { supabase } = authResult
    const { id } = await request.json()

    if (!id) {
      return errorResponse("User ID required", 400)
    }

    if (id === authResult.userId) {
      return errorResponse("Cannot delete your own account", 403)
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc('inspect_managed_staff_target', {
      p_target_user_id: id,
      p_owner_shop_id: authResult.shopId,
    })

    if (rpcError) {
      return errorResponse("Failed to verify staff account", 500)
    }

    const target: ManagedStaffTarget | null = Array.isArray(rpcData) ? (rpcData[0] ?? null) : rpcData

    if (!target || !target.in_shop) {
      return errorResponse("User not found or access denied", 404)
    }

    if (!target.is_manageable_in_shop) {
      return errorResponse("Only employee and delivery staff can be removed from this endpoint", 403)
    }

    // 1. Always remove from this shop's assignments first
    const { error: assignmentDeleteError } = await supabase
      .from('shop_user_assignments')
      .delete()
      .eq('user_id', id)
      .eq('shop_id', authResult.shopId)

    if (assignmentDeleteError) {
      return errorResponse("Failed to remove user from shop", 500)
    }

    // Separate shop removal from global access revocation:
    // never revoke global roles if user has privileged roles or assignments in other shops.
    if (target.has_privileged_role || target.has_other_shop_assignments) {
      return NextResponse.json({
        success: true,
        accessRevoked: true,
        message: "User removed from your shop (global account retained)"
      })
    }

    // 2. Delete from user_roles so login is immediately revoked
    const { error: rolesDeleteError } = await supabase
      .from('user_roles')
      .delete()
      .eq('user_id', id)

    if (rolesDeleteError) {
      return errorResponse("Removed from shop, but failed to revoke application access", 500)
    }

    return NextResponse.json({
      success: true,
      accessRevoked: true,
      message: "User removed from shop and application access revoked"
    })

  } catch {
    return errorResponse("Failed to delete user", 500)
  }
}
