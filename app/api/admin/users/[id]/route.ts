// app/api/admin/users/[id]/route.ts
import { NextResponse } from 'next/server'
import { supabaseServer } from '@/lib/supabaseServer'
import { verifyAdminAccess } from '@/lib/auth-utils'

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 🔒 STEP 1: Use your existing auth utility
    const authResult = await verifyAdminAccess()
    if (!authResult.authorized) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { id } = await params;

    // 🔒 STEP 2: Input validation
    if (!id || typeof id !== 'string' || id.length === 0) {
      return NextResponse.json(
        { error: "Invalid user ID" },
        { status: 400 }
      );
    }

    // UUID format validation
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      return NextResponse.json(
        { error: "Invalid user ID format" },
        { status: 400 }
      );
    }

    // 🔒 STEP 3: Prevent self-deletion
    if (id === authResult.userId) {
      return NextResponse.json(
        { error: "Cannot delete your own account" },
        { status: 400 }
      );
    }

    const supabase = await supabaseServer()

    // 🔒 STEP 4: Verify target user exists and check permissions
    const { data: targetUserRoles, error: targetUserError } = await supabase
      .from("user_roles")
      .select(`
        user_id,
        roles (
          name
        )
      `)
      .eq("user_id", id)

    if (targetUserError) {
      return NextResponse.json(
        { error: "Failed to verify user" },
        { status: 500 }
      );
    }

    // Check if target user exists
    if (!targetUserRoles || targetUserRoles.length === 0) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    // Extract target user roles
    const targetUserRoleNames = (targetUserRoles).flatMap((userRole) => {
      const roles = userRole.roles;
      if (Array.isArray(roles)) {
        return roles.map((role) => role.name);
      }
      const r = roles as unknown as { name: string } | { name: string }[] | null; const n = Array.isArray(r) ? r[0]?.name : r?.name; return n ? [n] : [];
    }).filter(Boolean);
    
    // Get current admin's roles to check permissions
    const { data: adminRoles, error: adminRolesError } = await supabase
      .from("user_roles")
      .select(`
        user_id,
        roles (
          name
        )
      `)
      .eq("user_id", authResult.userId)

    if (adminRolesError) {
      return NextResponse.json(
        { error: "Failed to verify admin permissions" },
        { status: 500 }
      );
    }

    const adminRoleNames = (adminRoles)?.flatMap((userRole) => {
      const roles = userRole.roles;
      if (Array.isArray(roles)) {
        return roles.map((role) => role.name);
      }
      const r = roles as unknown as { name: string } | { name: string }[] | null; const n = Array.isArray(r) ? r[0]?.name : r?.name; return n ? [n] : [];
    }).filter(Boolean) || [];

    // Prevent deletion of other admins
    const targetIsAdmin = targetUserRoleNames.some(roleName => 
      roleName === 'admin' || roleName === 'superadmin'
    );
    
    // Only superadmin can delete other admins
    const isSuperAdmin = adminRoleNames.includes('superadmin');
    
    if (targetIsAdmin && !isSuperAdmin) {
      return NextResponse.json(
        { error: "Only superadmin can delete admin users" },
        { status: 403 }
      );
    }

    // 🔒 STEP 5: Revoke all shop and application access with proper cleanup order

    // 1. Remove shop ownership
    const { error: shopUpdateError } = await supabase
      .from('shops')
      .update({ owner_id: null })
      .eq('owner_id', id);

    if (shopUpdateError) {
      // Continue - user might not own a shop
    }

    // 2. Delete shop assignments
    const { error: assignmentsError } = await supabase
      .from('shop_user_assignments')
      .delete()
      .eq('user_id', id);

    if (assignmentsError) {
      // Continue - user might not have assignments
    }

    // 3. Delete from related tables to avoid foreign key constraints
    const cleanupOperations = [
      // Delete user's orders
      supabase.from('orders').delete().eq('customer_id', id),
      // Delete user's order history
      supabase.from('order_history').delete().eq('customer_id', id),
      // Delete user's notifications
      supabase.from('notifications').delete().eq('user_id', id),
      // Delete user's push tokens
      supabase.from('user_push_tokens').delete().eq('user_id', id),
      // Delete user's deliveries (as driver)
      supabase.from('deliveries').delete().eq('driver_id', id),
    ];

    // Execute all cleanup operations
    await Promise.allSettled(cleanupOperations);

    // 4. Delete user roles
    const { error: rolesError } = await supabase
      .from('user_roles')
      .delete()
      .eq('user_id', id);

    if (rolesError) {
      // Continue with revocation
    }

    // 5. Delete user profile
    const { error: profileError } = await supabase
      .from('users')
      .delete()
      .eq('id', id);

    if (profileError) {
      // Continue to audit log
    }

    // 🔒 STEP 6: Audit log the access revocation
    try {
      await supabase
        .from('admin_audit_logs')
        .insert({
          admin_id: authResult.userId,
          action: 'user_deletion',
          target_user_id: id,
          target_roles: targetUserRoleNames,
          admin_roles: adminRoleNames,
          description: `Admin revoked access for user with roles: ${targetUserRoleNames.join(', ')}`,
          ip_address: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
          user_agent: request.headers.get('user-agent') || 'unknown',
          created_at: new Date().toISOString()
        });
    } catch {
      // Don't fail the request if audit logging fails
    }

    return NextResponse.json({ 
      success: true,
      accessRevoked: true,
      message: 'User shop and application access has been revoked'
    });

  } catch {
    return NextResponse.json(
      { error: "Failed to delete user" },
      { status: 500 }
    );
  }
}
