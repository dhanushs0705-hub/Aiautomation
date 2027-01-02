import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {RECOVERY_COOKIE,sessionId,verifyRecoveryProof} from "@/lib/supabase/recovery-proof";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const resetSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .max(128, "Password is too long."),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Your reset link has expired. Please request a new one." },
        { status: 401 }
      );
    }

    const {data:session} = await supabase.auth.getSession();
    const sid=sessionId(session.session?.access_token);
    const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!sid||!secret||!verifyRecoveryProof(request.cookies.get(RECOVERY_COOKIE)?.value,user.id,sid,secret)){
      return NextResponse.json({error:"Verify a fresh email recovery code first."},{status:403});
    }
    const body = await request.json();
    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid password." },
        { status: 400 }
      );
    }

    const { error: updateError } = await supabase.auth.updateUser({ password: parsed.data.password });

    if (updateError) {
      return NextResponse.json(
        { error: "Unable to update password. Request a fresh reset link or sign in again." },
        { status: 500 }
      );
    }

    await supabase.auth.signOut({scope:"global"});
    const response=NextResponse.json({success:true,redirectTo:"/login"});
    response.cookies.set(RECOVERY_COOKIE,"",{path:"/api/auth/reset-password",maxAge:0,httpOnly:true,sameSite:"strict"});
    return response;
  } catch (err) {
    console.error("[POST /api/auth/reset-password] Error:", err);
    return NextResponse.json(
      { error: "Unable to reset password right now." },
      { status: 500 }
    );
  }
}
