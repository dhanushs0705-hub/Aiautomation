import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = (request.nextUrl.searchParams.get("username") || "")
    .trim()
    .toLowerCase();

  if (!/^[a-z0-9_.-]{3,30}$/.test(raw)) {
    return NextResponse.json({
      available: false,
      reason: "Use 3–30 lowercase letters, numbers, '.', '_' or '-'.",
    });
  }

  const admin = createAdminSupabaseClient();
  const { data: existing } = await admin
    .from("profiles")
    .select("id")
    .eq("username", raw)
    .maybeSingle();

  const available = !existing || existing.id === user.id;
  return NextResponse.json({
    available,
    reason: available ? undefined : "This username is already taken.",
  });
}
