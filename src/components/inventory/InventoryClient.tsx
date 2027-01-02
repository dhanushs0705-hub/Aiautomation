"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Boxes,
  LayoutDashboard,
  Package,
  Truck,
  ShoppingCart,
  ArrowLeftRight,
  History,
  Plus,
  Download,
  AlertTriangle,
  Search,
  CheckCircle2,
  XCircle,
  Loader2,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type InvTab =
  | "dashboard"
  | "catalog"
  | "purchasing"
  | "sales"
  | "transfers"
  | "ledger";

export function InventoryClient() {
  const [tab, setTab] = useState<InvTab>("dashboard");
  const [data, setData] = useState<any>(null);
  const [loadError,setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupKind, setSetupKind] = useState<"location" | "supplier">("location");
  const [setupName,setSetupName] = useState("");
  const [setupCode,setSetupCode] = useState("");

  const [catalogSearch, setCatalogSearch] = useState("");
  const [ledgerSearch, setLedgerSearch] = useState("");

  // Modals
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [showNewPo, setShowNewPo] = useState(false);
  const [showNewSo, setShowNewSo] = useState(false);
  const [receivePo, setReceivePo] = useState<any>(null);
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<string, number>>(
    {}
  );

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/inventory/overview");
      const json = await res.json();
      if (res.ok) {setData(json);setLoadError(null);} else setLoadError(json.error || "Unable to load inventory.");
    } catch { setLoadError("Unable to load inventory. Check your connection."); } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    if (setupBusy) return;
    setSetupBusy(true);
    try {
      const res = await fetch("/api/inventory/setup", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify(setupKind === "location" ? {kind:setupKind,name:setupName,code:setupCode,type:"RETAIL_STORE"} : {kind:setupKind,name:setupName}),
      });
      const result = await res.json();
      if (!res.ok) { toast.error(result.error || "Unable to save."); return; }
      setSetupName(""); setSetupCode(""); setSetupOpen(false);
      toast.success("Saved."); await loadOverview();
    } catch { toast.error("Unable to save. Try again."); } finally { setSetupBusy(false); }
  }

  async function handleQuickDraftPo(alert: any) {
    const suppliers = data?.suppliers ?? [];
    if (suppliers.length !== 1) { setShowNewPo(true); return; }
    const sup = suppliers[0];
    const res = await fetch("/api/inventory/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplier_id: sup.id,
        location_id: alert.location_id,
        status: "DRAFT",
        notes: `Auto-drafted for low-stock ${alert.sku}`,
        items: [
          {
            variant_id: alert.variant_id,
            ordered_qty: alert.reorder_qty,
            unit_cost: alert.cost_price,
          },
        ],
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Could not draft PO.");
    toast.success(`Draft PO created for ${alert.sku}.`);
    setTab("purchasing");
    void loadOverview();
  }

  async function handleSalesAction(soId: string, action: "confirm" | "cancel") {
    const res = await fetch("/api/inventory/sales-orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ so_id: soId, action }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Action failed.");
    toast.success(
      action === "confirm"
        ? "Order fulfilled & stock deducted!"
        : "Order cancelled & reserved stock released."
    );
    void loadOverview();
  }

  async function handleReceiveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!receivePo) return;
    const items = receivePo.items
      .map((i: any) => ({
        variant_id: i.variant_id,
        receive_qty: Number(receiveQtyMap[i.variant_id] || 0),
      }))
      .filter((i: any) => i.receive_qty > 0);

    if (items.length === 0) return toast.error("Enter quantity > 0.");
    const res = await fetch("/api/inventory/purchase-orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ po_id: receivePo.id, items }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Failed to receive.");
    toast.success(`Goods received for ${receivePo.po_number}.`);
    setReceivePo(null);
    void loadOverview();
  }

  if (loading && !data) {
    return (
      <div className="flex h-96 items-center justify-center text-xs text-[#596270]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#B54708]" />
        Loading Inventory System...
      </div>
    );
  }

  if (data?.needsMigration) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16 text-center">
        <Card className="p-8 space-y-3">
          <Boxes className="mx-auto h-10 w-10 text-[#B54708]" />
          <h1 className="font-display text-xl font-semibold text-[#19212D]">
            Run Inventory Migration in Supabase
          </h1>
          <p className="text-xs text-[#596270]">
            Paste and run{" "}
            <code className="rounded bg-[#F7F8FA] px-1.5 py-0.5 font-mono-num">
              supabase/migrations/0005_inventory_system.sql
            </code>{" "}
            in your Supabase SQL Editor, then refresh this page.
          </p>
          <Button onClick={loadOverview} variant="outline" size="sm">
            Retry Connection
          </Button>
        </Card>
      </div>
    );
  }

  if (loadError) return <div role="alert" className="m-6 rounded-xl border border-border p-6"><p>{loadError}</p><Button className="mt-4" onClick={() => void loadOverview()}>Retry</Button></div>;
  const locations = data?.locations ?? [];
  const categories = data?.categories ?? [];
  const suppliers = data?.suppliers ?? [];
  const variants = data?.variants ?? [];
  const lowStockAlerts = data?.lowStockAlerts ?? [];
  const movements = data?.movements ?? [];
  const purchaseOrders = data?.purchaseOrders ?? [];
  const salesOrders = data?.salesOrders ?? [];
  const transfers = data?.transfers ?? [];

  const filteredVariants = variants.filter((v: any) => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      v.sku.toLowerCase().includes(q) ||
      v.name.toLowerCase().includes(q) ||
      (v.product?.name || "").toLowerCase().includes(q)
    );
  });

  const filteredMovements = movements.filter((m: any) => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (m.variant?.sku || "").toLowerCase().includes(q) ||
      (m.type || "").toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: InvTab; label: string; icon: any }> = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "catalog", label: "Catalog & Stock", icon: Package },
    { id: "purchasing", label: "Purchasing (PO)", icon: Truck },
    { id: "sales", label: "Sales Orders", icon: ShoppingCart },
    { id: "transfers", label: "Transfers & Adj.", icon: ArrowLeftRight },
    { id: "ledger", label: "Audit Ledger & CSV", icon: History },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 animate-folio-in">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B54708]">
            Multi-Location Inventory Management
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#19212D]">
            Inventory &amp; Stock Ledger
          </h1>
          <p className="mt-1 text-xs text-[#596270]">
            3-bucket stock (Physical / Reserved / Available), atomic POs &amp;
            Sales Orders, and immutable audit ledger.
          </p>
        </div>

        <Button onClick={() => setSetupOpen(v => !v)}><Plus size={16}/> Add location or supplier</Button>
      </header>

      {locations.length === 0 && <div className="rounded-xl border border-border bg-white p-5"><h2 className="font-semibold">Start with your real shop</h2><p className="mt-1 text-sm text-muted">Add a location and supplier, then enter your catalog and opening stock. No sample records are generated.</p></div>}
      {setupOpen && <form onSubmit={handleSetup} className="rounded-xl border border-border bg-white p-5 space-y-3">
        <label className="block text-sm font-medium">Record type<select className="ml-3 rounded border border-border p-2" value={setupKind} onChange={e => setSetupKind(e.target.value === "supplier" ? "supplier":"location")}><option value="location">Location</option><option value="supplier">Supplier</option></select></label>
        <label className="block text-sm">Name<Input required maxLength={100} value={setupName} onChange={e => setSetupName(e.target.value)} /></label>
        {setupKind === "location" && <label className="block text-sm">Location code<Input required pattern="[A-Za-z0-9_-]{2,30}" value={setupCode} onChange={e => setSetupCode(e.target.value)} /></label>}
        <div className="flex gap-2"><Button type="submit" disabled={setupBusy}>{setupBusy ? "Saving…":"Save"}</Button><Button type="button" variant="outline" onClick={() => setSetupOpen(false)}>Cancel</Button></div>
      </form>}
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E1E4E8] bg-white p-1.5">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[#FFF1E7] text-[#993B08]"
                  : "text-[#495567] hover:bg-[#F7F8FA]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. DASHBOARD */}
      {tab === "dashboard" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="pb-2">
                <p className="text-xs text-[#596270]">Valuation (Cost)</p>
                <CardTitle className="font-mono-num text-xl">
                  {formatCurrency(data?.kpis?.totalCostValuation ?? 0)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <p className="text-xs text-[#596270]">Valuation (Retail)</p>
                <CardTitle className="font-mono-num text-xl">
                  {formatCurrency(data?.kpis?.totalRetailValuation ?? 0)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <p className="text-xs text-[#596270]">Low-Stock Alerts</p>
                <CardTitle className="font-mono-num text-xl text-[#925419]">
                  {data?.kpis?.lowStockCount ?? 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <p className="text-xs text-[#596270]">Pending POs</p>
                <CardTitle className="font-mono-num text-xl text-[#5B7C99]">
                  {data?.kpis?.pendingPoCount ?? 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <p className="text-xs text-[#596270]">Today&apos;s Sales</p>
                <CardTitle className="font-mono-num text-xl text-[#4C7050]">
                  {formatCurrency(data?.kpis?.todaySalesTotal ?? 0)}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <AlertTriangle className="h-4 w-4 text-[#925419]" />
                  Low-Stock Reorder Alerts
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E1E4E8] text-[#596270]">
                      <th className="py-2">SKU</th>
                      <th className="py-2">Location</th>
                      <th className="py-2 text-right">Available</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    {lowStockAlerts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-6 text-center text-[#687282]"
                        >
                          All SKUs are above reorder thresholds.
                        </td>
                      </tr>
                    ) : (
                      lowStockAlerts.map((a: any) => (
                        <tr key={`${a.variant_id}-${a.location_id}`}>
                          <td className="py-2.5">
                            <div className="font-mono-num font-semibold">
                              {a.sku}
                            </div>
                            <div className="text-[11px] text-[#596270]">
                              {a.product_name}
                            </div>
                          </td>
                          <td className="py-2.5">{a.location_name}</td>
                          <td className="py-2.5 text-right font-mono-num font-semibold text-[#993B08]">
                            {a.available_qty} / {a.reorder_point}
                          </td>
                          <td className="py-2.5 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleQuickDraftPo(a)}
                            >
                              Draft PO ({a.reorder_qty})
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="text-sm">Recent Stock Movements</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {movements.slice(0, 8).map((m: any) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-xl border border-[#F0EFEA] bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-mono-num font-semibold text-[#19212D]">
                        {m.variant?.sku} ·{" "}
                        <span className="text-[#B54708]">{m.type}</span>
                      </p>
                      <p className="text-[11px] text-[#596270]">
                        {m.location?.name} • {m.reason || m.reference_type}
                      </p>
                    </div>
                    <span
                      className={`font-mono-num font-bold ${
                        m.quantity_delta > 0
                          ? "text-[#4C7050]"
                          : "text-[#B54545]"
                      }`}
                    >
                      {m.quantity_delta > 0
                        ? `+${m.quantity_delta}`
                        : m.quantity_delta}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* 2. CATALOG */}
      {tab === "catalog" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#687282]" />
              <Input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search SKU or product..."
                className="pl-9"
              />
            </div>
            <Button size="sm" onClick={() => setShowNewProduct(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Product &amp; Variant
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-y border-[#E1E4E8] bg-[#FFFFFF] text-[#596270]">
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product &amp; Variant</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3 text-right">Selling (GST)</th>
                  <th className="px-4 py-3">
                    3-Bucket Stock (Phys / Res / Avail)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {filteredVariants.map((v: any) => (
                  <tr key={v.id}>
                    <td className="px-4 py-3 font-mono-num font-semibold">
                      {v.sku}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{v.product?.name}</div>
                      <div className="text-[11px] text-[#596270]">{v.name}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num">
                      {formatCurrency(Number(v.cost_price))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-semibold">
                      {formatCurrency(Number(v.selling_price))} ({v.tax_rate}%)
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {v.levels.map((l: any) => (
                          <span
                            key={l.id}
                            className="rounded-md border border-[#E1E4E8] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                          >
                            <strong>{l.location_code}:</strong> {l.physical_qty}{" "}
                            / {l.reserved_qty} /{" "}
                            <strong className="text-[#B54708]">
                              {l.available_qty}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* 3. PURCHASING */}
      {tab === "purchasing" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowNewPo(true)}>
              <Plus className="h-3.5 w-3.5" />
              Create Purchase Order
            </Button>
          </div>
          {purchaseOrders.map((po: any) => (
            <Card key={po.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFEA] pb-3">
                <div>
                  <span className="font-mono-num font-bold">{po.po_number}</span>
                  <Badge className="ml-2">{po.status}</Badge>
                  <p className="mt-0.5 text-xs text-[#596270]">
                    {po.supplier?.name} → {po.location?.name}
                  </p>
                </div>
                {po.status !== "RECEIVED" && po.status !== "CANCELLED" && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const map: Record<string, number> = {};
                      (po.items ?? []).forEach((it: any) => {
                        map[it.variant_id] = Math.max(
                          0,
                          it.ordered_qty - it.received_qty
                        );
                      });
                      setReceiveQtyMap(map);
                      setReceivePo(po);
                    }}
                  >
                    Receive Goods
                  </Button>
                )}
              </div>
              <div className="mt-2 space-y-1 text-xs">
                {(po.items ?? []).map((it: any) => (
                  <div key={it.id} className="flex justify-between">
                    <span>
                      {it.variant?.sku} — {it.variant?.name}
                    </span>
                    <span className="font-mono-num">
                      Received {it.received_qty} / {it.ordered_qty}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* 4. SALES ORDERS */}
      {tab === "sales" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowNewSo(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Sales Order
            </Button>
          </div>
          {salesOrders.map((so: any) => (
            <Card key={so.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFEA] pb-3">
                <div>
                  <span className="font-mono-num font-bold">
                    {so.order_number}
                  </span>
                  <Badge className="ml-2">{so.status}</Badge>
                  <p className="mt-0.5 text-xs text-[#596270]">
                    Customer: {so.customer_name} · {so.location?.name} · Total:{" "}
                    <strong className="text-[#19212D]">
                      {formatCurrency(Number(so.total_amount))}
                    </strong>
                  </p>
                </div>
                {so.status === "PENDING" && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => void handleSalesAction(so.id, "confirm")}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Fulfill &amp; Deduct
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleSalesAction(so.id, "cancel")}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* 5. TRANSFERS & ADJUSTMENTS */}
      {tab === "transfers" && (
        <TransfersPanel
          locations={locations}
          variants={variants}
          transfers={transfers}
          onDone={loadOverview}
        />
      )}

      {/* 6. LEDGER & CSV */}
      {tab === "ledger" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#687282]" />
              <Input
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Filter by SKU or type..."
                className="pl-9"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href="/api/inventory/ledger?export=valuation">
                  <Download className="h-3.5 w-3.5" />
                  Valuation CSV
                </a>
              </Button>
              <Button size="sm" asChild>
                <a href="/api/inventory/ledger?export=movements">
                  <Download className="h-3.5 w-3.5" />
                  Movements CSV
                </a>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-y border-[#E1E4E8] bg-[#FFFFFF] text-[#596270]">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Delta</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {filteredMovements.map((m: any) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 font-mono-num text-[11px] text-[#596270]">
                      {new Date(m.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num font-semibold">
                      {m.variant?.sku}
                    </td>
                    <td className="px-4 py-2.5">{m.location?.name}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant="neutral">{m.type}</Badge>
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                        m.quantity_delta > 0
                          ? "text-[#4C7050]"
                          : "text-[#B54545]"
                      }`}
                    >
                      {m.quantity_delta > 0
                        ? `+${m.quantity_delta}`
                        : m.quantity_delta}
                    </td>
                    <td className="px-4 py-2.5 text-[#596270]">
                      {m.reason || m.reference_id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Receive Goods Modal */}
      {receivePo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#19212D]/25 p-4">
          <form
            onSubmit={handleReceiveSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E1E4E8] bg-white p-6 shadow-xl"
          >
            <h3 className="font-display text-base font-semibold">
              Receive Goods — {receivePo.po_number}
            </h3>
            {(receivePo.items ?? []).map((it: any) => {
              const rem = Math.max(0, it.ordered_qty - it.received_qty);
              return (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-mono-num font-semibold">
                      {it.variant?.sku}
                    </p>
                    <p className="text-[#596270]">Remaining: {rem}</p>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={rem}
                    value={receiveQtyMap[it.variant_id] ?? 0}
                    onChange={(e) =>
                      setReceiveQtyMap((p) => ({
                        ...p,
                        [it.variant_id]: Number(e.target.value),
                      }))
                    }
                    className="w-24 font-mono-num"
                  />
                </div>
              );
            })}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReceivePo(null)}
              >
                Cancel
              </Button>
              <Button type="submit">Confirm Receipt</Button>
            </div>
          </form>
        </div>
      )}

      {showNewProduct && (
        <NewProductModal
          categories={categories}
          onClose={() => setShowNewProduct(false)}
          onDone={() => {
            setShowNewProduct(false);
            void loadOverview();
          }}
        />
      )}

      {showNewPo && (
        <NewPoModal
          suppliers={suppliers}
          locations={locations}
          variants={variants}
          onClose={() => setShowNewPo(false)}
          onDone={() => {
            setShowNewPo(false);
            void loadOverview();
          }}
        />
      )}

      {showNewSo && (
        <NewSoModal
          locations={locations}
          variants={variants}
          onClose={() => setShowNewSo(false)}
          onDone={() => {
            setShowNewSo(false);
            void loadOverview();
          }}
        />
      )}
    </div>
  );
}

function TransfersPanel({ locations, variants, transfers, onDone }: any) {
  const [srcId, setSrcId] = useState(locations[0]?.id || "");
  const [dstId, setDstId] = useState(locations[1]?.id || "");
  const [trVarId, setTrVarId] = useState(variants[0]?.id || "");
  const [trQty, setTrQty] = useState(1);

  const [adjLocId, setAdjLocId] = useState(locations[0]?.id || "");
  const [adjVarId, setAdjVarId] = useState(variants[0]?.id || "");
  const [adjType, setAdjType] = useState<"DAMAGE" | "RETURN" | "ADJUSTMENT">(
    "DAMAGE"
  );
  const [adjDelta, setAdjDelta] = useState(-1);
  const [adjReason, setAdjReason] = useState("");

  async function submitTransfer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "transfer",
        source_location_id: srcId,
        destination_location_id: dstId,
        variant_id: trVarId,
        quantity: trQty,
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Transfer failed.");
    toast.success(`Transfer ${json.transferNumber} completed.`);
    void onDone();
  }

  async function submitAdj(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "adjustment",
        variant_id: adjVarId,
        location_id: adjLocId,
        type: adjType,
        quantity_delta: adjDelta,
        reason: adjReason,
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Adjustment failed.");
    toast.success("Adjustment recorded in ledger.");
    setAdjReason("");
    void onDone();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <form onSubmit={submitTransfer} className="space-y-3 text-xs">
          <h3 className="font-display text-sm font-semibold">
            Inter-Location Transfer
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={srcId}
              onChange={(e) => setSrcId(e.target.value)}
              className="h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              {locations.map((l: any) => (
                <option key={l.id} value={l.id}>
                  From: {l.name}
                </option>
              ))}
            </select>
            <select
              value={dstId}
              onChange={(e) => setDstId(e.target.value)}
              className="h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              {locations.map((l: any) => (
                <option key={l.id} value={l.id}>
                  To: {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={trVarId}
              onChange={(e) => setTrVarId(e.target.value)}
              className="col-span-2 h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              {variants.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.sku} — {v.name}
                </option>
              ))}
            </select>
            <Input
              type="number"
              min={1}
              value={trQty}
              onChange={(e) => setTrQty(Number(e.target.value))}
              className="font-mono-num"
            />
          </div>
          <Button type="submit" size="sm">
            Execute Transfer
          </Button>
          <div className="border-t border-[#F0EFEA] pt-2 text-[11px] text-[#596270]">
            Recent:{" "}
            {transfers.slice(0, 3).map((t: any) => t.transfer_number).join(", ") ||
              "None"}
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <form onSubmit={submitAdj} className="space-y-3 text-xs">
          <h3 className="font-display text-sm font-semibold">
            Damage / Return / Adjustment
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={adjLocId}
              onChange={(e) => setAdjLocId(e.target.value)}
              className="h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              {locations.map((l: any) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as any)}
              className="h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              <option value="DAMAGE">DAMAGE</option>
              <option value="RETURN">RETURN</option>
              <option value="ADJUSTMENT">ADJUSTMENT</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={adjVarId}
              onChange={(e) => setAdjVarId(e.target.value)}
              className="col-span-2 h-9 rounded-lg border border-[#E1E4E8] px-2"
            >
              {variants.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.sku} — {v.name}
                </option>
              ))}
            </select>
            <Input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(Number(e.target.value))}
              className="font-mono-num"
            />
          </div>
          <Input
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Mandatory reason note *"
            required
          />
          <Button type="submit" size="sm" variant="dark">
            Record Adjustment
          </Button>
        </form>
      </Card>
    </div>
  );
}

function NewProductModal({ categories, onClose, onDone }: any) {
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [variantName, setVariantName] = useState("Standard");
  const [cost, setCost] = useState("400");
  const [price, setPrice] = useState("899");
  const [catId, setCatId] = useState(categories[0]?.id || "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        category_id: catId || null,
        sku,
        variant_name: variantName,
        cost_price: Number(cost),
        selling_price: Number(price),
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Failed.");
    toast.success(`Created ${sku}.`);
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#19212D]/25 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-3 rounded-2xl border border-[#E1E4E8] bg-white p-6 text-xs shadow-xl"
      >
        <h3 className="font-display text-base font-semibold">
          New Product &amp; Variant
        </h3>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Product Name *"
          required
        />
        <div className="grid grid-cols-2 gap-2">
          <Input
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="SKU *"
            required
          />
          <Input
            value={variantName}
            onChange={(e) => setVariantName(e.target.value)}
            placeholder="Variant (Size/Color) *"
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            placeholder="Cost ₹"
          />
          <Input
            type="number"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Selling ₹"
          />
        </div>
        <select
          value={catId}
          onChange={(e) => setCatId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {categories.map((c: any) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Create</Button>
        </div>
      </form>
    </div>
  );
}

function NewPoModal({ suppliers, locations, variants, onClose, onDone }: any) {
  const [supId, setSupId] = useState(suppliers[0]?.id || "");
  const [locId, setLocId] = useState(locations[0]?.id || "");
  const [varId, setVarId] = useState(variants[0]?.id || "");
  const [qty, setQty] = useState(25);
  const [cost, setCost] = useState(400);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplier_id: supId,
        location_id: locId,
        status: "ORDERED",
        items: [{ variant_id: varId, ordered_qty: qty, unit_cost: cost }],
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Failed.");
    toast.success(`Created ${json.po.po_number}.`);
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#19212D]/25 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-3 rounded-2xl border border-[#E1E4E8] bg-white p-6 text-xs shadow-xl"
      >
        <h3 className="font-display text-base font-semibold">
          Create Purchase Order
        </h3>
        <select
          value={supId}
          onChange={(e) => setSupId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {suppliers.map((s: any) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={locId}
          onChange={(e) => setLocId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {locations.map((l: any) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <select
          value={varId}
          onChange={(e) => setVarId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {variants.map((v: any) => (
            <option key={v.id} value={v.id}>
              {v.sku} — {v.name}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
          />
          <Input
            type="number"
            min={0}
            value={cost}
            onChange={(e) => setCost(Number(e.target.value))}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Create PO</Button>
        </div>
      </form>
    </div>
  );
}

function NewSoModal({ locations, variants, onClose, onDone }: any) {
  const [locId, setLocId] = useState(locations[0]?.id || "");
  const [customer, setCustomer] = useState("");
  const [varId, setVarId] = useState(variants[0]?.id || "");
  const [qty, setQty] = useState(1);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/sales-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        location_id: locId,
        customer_name: customer,
        items: [{ variant_id: varId, quantity: qty }],
      }),
    });
    const json = await res.json();
    if (!res.ok) return toast.error(json.error || "Failed.");
    toast.success("Sales order created & stock reserved.");
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#19212D]/25 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-3 rounded-2xl border border-[#E1E4E8] bg-white p-6 text-xs shadow-xl"
      >
        <h3 className="font-display text-base font-semibold">New Sales Order</h3>
        <Input
          value={customer}
          onChange={(e) => setCustomer(e.target.value)}
          placeholder="Customer Name *"
          required
        />
        <select
          value={locId}
          onChange={(e) => setLocId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {locations.map((l: any) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <select
          value={varId}
          onChange={(e) => setVarId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[#E1E4E8] px-2"
        >
          {variants.map((v: any) => (
            <option key={v.id} value={v.id}>
              {v.sku} — {v.name}
            </option>
          ))}
        </select>
        <Input
          type="number"
          min={1}
          value={qty}
          onChange={(e) => setQty(Number(e.target.value))}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Reserve Stock &amp; Create SO</Button>
        </div>
      </form>
    </div>
  );
}
