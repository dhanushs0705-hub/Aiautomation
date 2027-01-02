import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const setup = z.discriminatedUnion("kind", [
  z.object({kind: z.literal("location"), name: z.string().trim().min(2).max(100), code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,30}$/), type: z.enum(["WAREHOUSE","RETAIL_STORE","TRANSIT_HUB"]), address: z.string().trim().max(300).optional()}),
  z.object({kind: z.literal("supplier"), name: z.string().trim().min(2).max(160), phone: z.string().trim().max(30).optional(), email: z.string().trim().email().max(254).or(z.literal("")).optional()}),
]);
export async function POST(request: NextRequest) {
  const {context,response} = await requireApiAuth();
  if (response) return response;
  const result = setup.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({error:"Invalid location or supplier details."},{status:400});
  const supabase = await createServerSupabaseClient();
  const record = result.data;
  const table = record.kind === "location" ? "inv_locations" : "inv_suppliers";
  const {kind: _kind, ...fields} = record;
  const {data,error} = await supabase.from(table).insert({...fields,user_id:context.userId}).select("id,name").single();
  if (error) return NextResponse.json({error: error.code === "23505" ? "This name or code already exists." : "Unable to save details."},{status:error.code === "23505" ? 409 : 400});
  return NextResponse.json({record:data},{status:201});
}
