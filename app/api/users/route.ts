import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { UserRole } from '@/lib/types';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function authenticateCaller(req: NextRequest) {
  const admin = getAdminClient();
  if (!admin) {
    return {
      error: NextResponse.json(
        {
          error:
            'Server is missing SUPABASE_SERVICE_ROLE_KEY in environment variables. Add it to .env.local (see supabase/SETUP_GUIDE.md).',
        },
        { status: 500 }
      ),
    };
  }

  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { error: NextResponse.json({ error: 'Missing Authorization token.' }, { status: 401 }) };
  }

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData.user) {
    return { error: NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 }) };
  }

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('id, role, is_active, email, full_name')
    .eq('id', userData.user.id)
    .single();

  if (profErr || !profile || !profile.is_active) {
    return { error: NextResponse.json({ error: 'Account not authorized or disabled.' }, { status: 403 }) };
  }

  if (profile.role !== 'admin' && profile.role !== 'engineer') {
    return {
      error: NextResponse.json(
        { error: 'Only Administrators and Engineers can manage user accounts.' },
        { status: 403 }
      ),
    };
  }

  return { admin, caller: profile };
}

export async function GET(req: NextRequest) {
  const auth = await authenticateCaller(req);
  if ('error' in auth) return auth.error;

  const { admin } = auth;
  const { data, error } = await admin
    .from('profiles')
    .select('id, email, full_name, role, job_title, is_active, created_by, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ users: data || [] });
}

export async function POST(req: NextRequest) {
  const auth = await authenticateCaller(req);
  if ('error' in auth) return auth.error;

  const { admin, caller } = auth;
  let body: {
    email?: string;
    password?: string;
    full_name?: string;
    job_title?: string;
    role?: UserRole;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const fullName = (body.full_name || '').trim();
  const jobTitle = (body.job_title || '').trim();
  const requestedRole = (body.role || 'technician') as UserRole;

  if (!email || !password || password.length < 6) {
    return NextResponse.json(
      { error: 'Valid email and password (minimum 6 characters) are required.' },
      { status: 400 }
    );
  }

  const allowedRoles: UserRole[] = ['admin', 'engineer', 'technician', 'requestor'];
  if (!allowedRoles.includes(requestedRole)) {
    return NextResponse.json({ error: 'Invalid role specified.' }, { status: 400 });
  }

  // Engineers are only permitted to create Maintenance Technician accounts
  if (caller.role === 'engineer' && requestedRole !== 'technician') {
    return NextResponse.json(
      { error: 'Engineers can only create Maintenance Technician accounts.' },
      { status: 403 }
    );
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName || email.split('@')[0],
      job_title: jobTitle,
    },
  });

  if (createErr || !created.user) {
    return NextResponse.json(
      { error: createErr?.message || 'Failed to create auth user.' },
      { status: 400 }
    );
  }

  // Upsert profile with explicit privileged role set server-side
  const { error: upsertErr } = await admin.from('profiles').upsert(
    {
      id: created.user.id,
      email,
      full_name: fullName || email.split('@')[0],
      role: requestedRole,
      job_title: jobTitle || (requestedRole === 'technician' ? 'Maintenance Technician' : ''),
      is_active: true,
      created_by: caller.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (upsertErr) {
    return NextResponse.json({ error: upsertErr.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    user: { id: created.user.id, email, full_name: fullName, role: requestedRole },
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await authenticateCaller(req);
  if ('error' in auth) return auth.error;

  const { admin, caller } = auth;
  let body: {
    id?: string;
    role?: UserRole;
    is_active?: boolean;
    full_name?: string;
    job_title?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!body.id) {
    return NextResponse.json({ error: 'Target user id is required.' }, { status: 400 });
  }

  const { data: target, error: fetchErr } = await admin
    .from('profiles')
    .select('id, role')
    .eq('id', body.id)
    .single();

  if (fetchErr || !target) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  // Engineers may only modify technician accounts and cannot promote roles
  if (caller.role === 'engineer') {
    if (target.role !== 'technician') {
      return NextResponse.json(
        { error: 'Engineers can only manage Maintenance Technician accounts.' },
        { status: 403 }
      );
    }
    if (body.role && body.role !== 'technician') {
      return NextResponse.json(
        { error: 'Engineers cannot change user roles.' },
        { status: 403 }
      );
    }
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.is_active === 'boolean') updates.is_active = body.is_active;
  if (typeof body.full_name === 'string') updates.full_name = body.full_name.trim();
  if (typeof body.job_title === 'string') updates.job_title = body.job_title.trim();
  if (body.role && caller.role === 'admin') {
    const allowedRoles: UserRole[] = ['admin', 'engineer', 'technician', 'requestor'];
    if (!allowedRoles.includes(body.role)) {
      return NextResponse.json({ error: 'Invalid role.' }, { status: 400 });
    }
    updates.role = body.role;
  }

  const { error: updErr } = await admin.from('profiles').update(updates).eq('id', body.id);
  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
