import { createClient } from "@supabase/supabase-js";
import { isAdminAccount } from "../../../config/admins.js";

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

/** Verifies the Bearer token and returns { user, isAdmin } or null. */
export async function authenticate(request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !url || !anon || !service) return null;
  const caller = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await caller.auth.getUser(token);
  if (error || !data?.user) return null;
  const admin = await isAdminAccount(createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }), data.user);
  return { user: data.user, isAdmin: admin };
}

export const readJson = async (request, maxBytes = 5_000_000) => {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) return null;
  try {
    return await request.json();
  } catch {
    return {};
  }
};
