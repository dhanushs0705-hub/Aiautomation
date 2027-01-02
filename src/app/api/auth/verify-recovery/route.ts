import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {createAdminSupabaseClient} from "@/lib/supabase/admin";
import {createServerSupabaseClient} from "@/lib/supabase/server";
import {checkAuthThrottle} from "@/lib/supabase/auth-throttle";
import {createRecoveryProof,RECOVERY_COOKIE,RECOVERY_TTL_SECONDS,sessionId} from "@/lib/supabase/recovery-proof";

const input=z.object({identifier:z.string().trim().min(2).max(120),otp:z.string().regex(/^\d{6}$/)});
const invalid=()=>NextResponse.json({error:"Invalid or expired code. Request a new email code if necessary."},{status:400});
export async function POST(request: NextRequest) {
  try {
    const parsed=input.safeParse(await request.json().catch(()=>null));
    if(!parsed.success) return invalid();
    const identifier=parsed.data.identifier.toLowerCase();
    const throttle=await checkAuthThrottle("verify",identifier);
    if(throttle==="limited") return NextResponse.json({error:"Too many attempts. Try again in 15 minutes."},{status:429,headers:{"Retry-After":"900"}});
    if(throttle==="unavailable") return NextResponse.json({error:"Recovery temporarily unavailable."},{status:503});
    const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!secret) return NextResponse.json({error:"Recovery temporarily unavailable."},{status:503});
    const admin=createAdminSupabaseClient();
    const {data:profile}=await admin.from("profiles").select("id,email,is_allowed,onboarding_completed").eq(identifier.includes("@")?"email":"username",identifier).maybeSingle();
    if(!profile?.is_allowed||!profile.onboarding_completed) return invalid();
    const supabase=await createServerSupabaseClient();
    const {data,error}=await supabase.auth.verifyOtp({email:profile.email,token:parsed.data.otp,type:"recovery"});
    const sid=sessionId(data.session?.access_token);
    if(error||data.user?.id!==profile.id||!sid) {
      if(data.session) await supabase.auth.signOut({scope:"local"});
      return invalid();
    }
    const response=NextResponse.json({success:true,redirectTo:"/reset-password"});
    response.cookies.set(RECOVERY_COOKIE,createRecoveryProof(profile.id,sid,secret),{httpOnly:true,secure:request.nextUrl.protocol==="https:"||process.env.NODE_ENV==="production",sameSite:"strict",path:"/api/auth/reset-password",maxAge:RECOVERY_TTL_SECONDS});
    return response;
  } catch {return NextResponse.json({error:"Recovery temporarily unavailable."},{status:503});}
}
