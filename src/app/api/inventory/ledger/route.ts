import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function esc(v: unknown) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const exportType = request.nextUrl.searchParams.get("export");
  const supabase = await createServerSupabaseClient();

  if (exportType === "valuation") {
    const { data: levels } = await supabase
      .from("inv_levels")
      .select("*, variant:inv_variants(sku, name, cost_price, selling_price, product:inv_products(name)), location:inv_locations(name, code)")
      .eq("user_id", context.userId);

    const headers = [
      "SKU",
      "Product",
      "Variant",
      "Location",
      "Physical Qty",
      "Reserved Qty",
      "Available Qty",
      "Cost Price (INR)",
      "Cost Valuation (INR)",
      "Selling Price (INR)",
      "Retail Valuation (INR)",
    ];
    const rows = (levels ?? []).map((l: any) => {
      const phys = Number(l.physical_qty || 0);
      const res = Number(l.reserved_qty || 0);
      const cost = Number(l.variant?.cost_price || 0);
      const sell = Number(l.variant?.selling_price || 0);
      return [
        l.variant?.sku,
        l.variant?.product?.name,
        l.variant?.name,
        l.location?.name,
        phys,
        res,
        phys - res,
        cost.toFixed(2),
        (phys * cost).toFixed(2),
        sell.toFixed(2),
        (phys * sell).toFixed(2),
      ]
        .map(esc)
        .join(",");
    });

    return new NextResponse([headers.join(","), ...rows].join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="inventory_valuation_${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const { data: movements } = await supabase
    .from("inv_movements")
    .select("*, variant:inv_variants(sku, name), location:inv_locations(name, code)")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: false })
    .limit(500);

  const headers = [
    "Timestamp",
    "SKU",
    "Location",
    "Type",
    "Quantity Delta",
    "Reference Type",
    "Reference ID",
    "Reason",
  ];
  const rows = (movements ?? []).map((m: any) =>
    [
      m.created_at,
      m.variant?.sku,
      m.location?.name,
      m.type,
      m.quantity_delta,
      m.reference_type,
      m.reference_id,
      m.reason ?? "",
    ]
      .map(esc)
      .join(",")
  );

  return new NextResponse([headers.join(","), ...rows].join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inventory_movements_${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
