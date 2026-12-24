// app/api/owner/users/route.ts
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



// Helper function to verify owner access
async function verifyOwnerAccess() {
  try {
    const supabaseAuth = await supabaseServer()
    
    const { data: { user }, error: userError } = await supabaseAuth.auth.getUser()
    
    if (userError) {
      return { authorized: false, error: "Session error", status: 401 }
    }
    
    if (!user) {
      return { authorized: false, error: "Not authenticated", status: 401 }
    }

    // Check if user has owner role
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
      return { authorized: false, error: "Failed to check permissions", status: 500 }
    }

    const hasOwnerRole = roleData?.some(role => role.roles?.name === 'owner')
    
    if (!hasOwnerRole) {
      return { authorized: false, error: "Owner access required", status: 403 }
    }

    // Get owner's shop and branches
    const { data: shop, error: shopError } = await supabaseAdmin
      .from("shops")
      .select("id, name")
      .eq("owner_id", user.id)
      .single() as { data: Shop | null, error: { message: string } | null }

    if (shopError) {
      return { authorized: false, error: "No shop found for this owner", status: 404 }
    }

    if (!shop) {
      return { authorized: false, error: "No shop found for this owner", status: 404 }
    }

    // Get all branches for this shop
    const { data: branches, error: branchesError } = await supabaseAdmin
      .from("shop_branches")
      .select("id, name, shop_id")
      .eq("shop_id", shop.id)
      .eq("is_active", true) as { data: Branch[] | null, error: { message: string } | null }

    if (branchesError) {
      return { authorized: false, error: "Failed to fetch branches", status: 500 }
    }

    return { 
      authorized: true, 
      userId: user.id,
      shopId: shop.id,
      shopName: shop.name,
      branches: branches || []
    }

  } catch {
    return { authorized: false, error: "Internal server error", status: 500 }
  }
}

// GET - Fetch all users for owner's shop with branch info
export async function GET() {
  try {
    const authResult = await verifyOwnerAccess()
    
    if (!authResult.authorized) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    // Get users with their branch assignments
    const { data: assignments, error: assignmentsError } = await supabaseAdmin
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
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const body = await request.json()
    
    const { email, password, name, role, branch_id } = body

    if (!email || !password || !name || !role || !branch_id) {
      return NextResponse.json({ 
        error: "Missing required fields" 
      }, { status: 400 })
    }

    // Validate branch belongs to owner's shop
    const isValidBranch = (authResult.branches ?? []).some(branch => branch.id === branch_id)
    if (!isValidBranch) {
      return NextResponse.json({ 
        error: "Invalid branch selected" 
      }, { status: 400 })
    }

    // Map frontend role to database role
    const dbRole = role === "deliveryman" ? "delivery" : role
    
    if (!["employee", "delivery"].includes(dbRole)) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 })
    }

    // Create user in auth
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { 
        name: name,
        role: dbRole, 
        shop_id: authResult.shopId,
        branch_id: branch_id
      }
    })

    if (authError) {
      return NextResponse.json({ error: "Failed to create user" }, { status: 400 })
    }

    // Step 1: Create user in users table
    const { error: userError } = await supabaseAdmin
      .from('users')
      .insert({
        id: authData.user.id,
        email: email,
        full_name: name,
      })

    if (userError) {
      // Clean up auth user if DB insert fails
      await supabaseAdmin.auth.admin.deleteUser(authData.user.id)
      return NextResponse.json({ error: "Failed to create user record" }, { status: 400 })
    }

    // Step 2: Add to user_roles table
    const { data: roleData, error: roleLookupError } = await supabaseAdmin
      .from('roles')
      .select('id')
      .eq('name', dbRole)
      .single()

    if (roleLookupError || !roleData) {
      // Clean up
      await supabaseAdmin.auth.admin.deleteUser(authData.user.id)
      await supabaseAdmin.from('users').delete().eq('id', authData.user.id)
      return NextResponse.json({ error: "Failed to assign role" }, { status: 400 })
    }

    const { error: userRoleError } = await supabaseAdmin
      .from('user_roles')
      .insert({
        user_id: authData.user.id,
        role_id: roleData.id
      })

    if (userRoleError) {
      // Clean up
      await supabaseAdmin.auth.admin.deleteUser(authData.user.id)
      await supabaseAdmin.from('users').delete().eq('id', authData.user.id)
      return NextResponse.json({ error: "Failed to assign role" }, { status: 400 })
    }

    // Step 3: Add to shop_user_assignments table with branch
    const { error: assignmentError } = await supabaseAdmin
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
      await supabaseAdmin.auth.admin.deleteUser(authData.user.id)
      await supabaseAdmin.from('users').delete().eq('id', authData.user.id)
      await supabaseAdmin.from('user_roles').delete().eq('user_id', authData.user.id)
      return NextResponse.json({ error: "Failed to assign to shop" }, { status: 400 })
    }

    return NextResponse.json({ 
      success: true,
      user: {
        id: authData.user.id,
        email,
        name,
        role,
        branch_id
      }
    })

  } catch {
    return NextResponse.json({ error: "Failed to create user" }, { status: 500 })
  }
}

const MANAGEABLE_STAFF_ROLES = new Set(['employee', 'delivery'])
const PRIVILEGED_ROLES = new Set(['admin', 'superadmin', 'owner'])

async function inspectManagedStaffTarget(targetUserId: string, ownerShopId: string) {
  const [assignmentsRes, rolesRes, ownedShopsRes] = await Promise.all([
    supabaseAdmin
      .from('shop_user_assignments')
      .select('shop_id, branch_id, role_in_shop')
      .eq('user_id', targetUserId),
    supabaseAdmin
      .from('user_roles')
      .select('roles(name)')
      .eq('user_id', targetUserId),
    supabaseAdmin
      .from('shops')
      .select('id')
      .eq('owner_id', targetUserId)
      .limit(1)
  ])

  const assignments = assignmentsRes.data ?? []
  const shopAssignment = assignments.find(a => a.shop_id === ownerShopId)
  const hasOtherShopAssignments = assignments.some(a => a.shop_id !== ownerShopId)

  const roleNames = (rolesRes.data ?? [])
    .map((row: { roles: { name: string } | { name: string }[] | null }) =>
      Array.isArray(row.roles) ? row.roles[0]?.name : row.roles?.name
    )
    .filter((n): n is string => Boolean(n))

  const hasPrivilegedRole =
    roleNames.some(r => PRIVILEGED_ROLES.has(r)) ||
    (ownedShopsRes.data?.length ?? 0) > 0 ||
    assignments.some(a => !MANAGEABLE_STAFF_ROLES.has(a.role_in_shop))

  return {
    shopAssignment,
    isManageableInShop: Boolean(
      shopAssignment && MANAGEABLE_STAFF_ROLES.has(shopAssignment.role_in_shop)
    ),
    hasOtherShopAssignments,
    hasPrivilegedRole
  }
}

// PUT - Update user (including branch assignment)
export async function PUT(request: Request) {
  try {
    const authResult = await verifyOwnerAccess()
    if (!authResult.authorized || !authResult.shopId) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { id, name, password, branch_id } = await request.json()

    if (!id) {
      return NextResponse.json({ error: "User ID required" }, { status: 400 })
    }

    if (id === authResult.userId) {
      return NextResponse.json({ error: "Cannot modify your own account via staff management" }, { status: 403 })
    }

    const target = await inspectManagedStaffTarget(id, authResult.shopId)

    if (!target.shopAssignment) {
      return NextResponse.json({ error: "User not found or access denied" }, { status: 404 })
    }

    if (!target.isManageableInShop || target.hasPrivilegedRole) {
      return NextResponse.json(
        { error: "Cannot manage privileged or non-staff accounts" },
        { status: 403 }
      )
    }

    if ((password || name) && target.hasOtherShopAssignments) {
      return NextResponse.json(
        { error: "Cannot modify global credentials or profile for a user assigned to other shops" },
        { status: 403 }
      )
    }

    // Update user's name
    if (name) {
      const { error: updateError } = await supabaseAdmin
        .from('users')
        .update({ full_name: name })
        .eq('id', id)

      if (updateError) {
        return NextResponse.json({ error: "Failed to update user" }, { status: 400 })
      }
    }

    // Update branch assignment if provided
    if (branch_id) {
      // Validate new branch belongs to owner's shop
      const isValidBranch = (authResult.branches ?? []).some(branch => branch.id === branch_id)
      if (!isValidBranch) {
        return NextResponse.json({ error: "Invalid branch selected" }, { status: 400 })
      }

      const { error: branchUpdateError } = await supabaseAdmin
        .from('shop_user_assignments')
        .update({ branch_id })
        .eq('user_id', id)
        .eq('shop_id', authResult.shopId)

      if (branchUpdateError) {
        return NextResponse.json({ error: "Failed to update branch" }, { status: 400 })
      }
    }

    // Update password if provided (only reached for single-shop, non-privileged staff)
    if (password) {
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(
        id,
        { password }
      )
      if (authError) {
        return NextResponse.json({ error: "Failed to update password" }, { status: 400 })
      }
    }

    return NextResponse.json({ success: true })

  } catch {
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 })
  }
}

// DELETE - Remove staff from owner's shop; only delete global account if single-shop non-privileged staff
export async function DELETE(request: Request) {
  try {
    const authResult = await verifyOwnerAccess()
    if (!authResult.authorized || !authResult.shopId) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { id } = await request.json()

    if (!id) {
      return NextResponse.json({ error: "User ID required" }, { status: 400 })
    }

    if (id === authResult.userId) {
      return NextResponse.json({ error: "Cannot delete your own account" }, { status: 403 })
    }

    const target = await inspectManagedStaffTarget(id, authResult.shopId)

    if (!target.shopAssignment) {
      return NextResponse.json({ error: "User not found or access denied" }, { status: 404 })
    }

    if (!target.isManageableInShop) {
      return NextResponse.json(
        { error: "Only employee and delivery staff can be removed from this endpoint" },
        { status: 403 }
      )
    }

    // 1. Always remove from this shop's assignments first
    const { error: assignmentDeleteError } = await supabaseAdmin
      .from('shop_user_assignments')
      .delete()
      .eq('user_id', id)
      .eq('shop_id', authResult.shopId)

    if (assignmentDeleteError) {
      return NextResponse.json({ error: "Failed to remove user from shop" }, { status: 500 })
    }

    // Separate shop removal from global account deletion:
    // never delete global auth/profile if user has privileged roles or assignments in other shops.
    if (target.hasPrivilegedRole || target.hasOtherShopAssignments) {
      return NextResponse.json({
        success: true,
        message: "User removed from your shop (global account retained)"
      })
    }

    // 2. Delete from user_roles
    await supabaseAdmin
      .from('user_roles')
      .delete()
      .eq('user_id', id)

    // 3. Delete from users table
    await supabaseAdmin
      .from('users')
      .delete()
      .eq('id', id)

    // 4. Delete from Auth system
    const { error: authDeleteError } = await supabaseAdmin.auth.admin.deleteUser(id)

    if (authDeleteError) {
      return NextResponse.json({ error: "Failed to delete user account" }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: "User successfully deleted"
    })

  } catch {
    return NextResponse.json({ error: "Failed to delete user" }, { status: 500 })
  }
}
