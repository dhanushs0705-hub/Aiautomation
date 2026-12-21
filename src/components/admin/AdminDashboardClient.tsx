"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import {
  Users,
  Activity,
  FileText,
  HardDrive,
  Cpu,
  ShieldCheck,
  Search,
  RefreshCw,
  Coins,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { formatBytes, formatDateTime, formatShortDate } from "@/lib/utils";
import { PLAN_TIERS } from "@/lib/constants";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AdminAuditLog,
  AdminUserMetric,
  PlanTier,
  PlatformTelemetry,
} from "@/types/database";

interface AdminDashboardClientProps {
  currentOwnerId: string;
  initialTelemetry: PlatformTelemetry;
  initialUsers: AdminUserMetric[];
  initialAuditLogs: AdminAuditLog[];
}

const QUOTA_PRESETS = [
  { label: "100 MB", bytes: 100 * 1024 * 1024 },
  { label: "500 MB", bytes: 500 * 1024 * 1024 },
  { label: "5 GB", bytes: 5 * 1024 * 1024 * 1024 },
  { label: "25 GB", bytes: 25 * 1024 * 1024 * 1024 },
];

export function AdminDashboardClient({
  currentOwnerId,
  initialTelemetry,
  initialUsers,
  initialAuditLogs,
}: AdminDashboardClientProps) {
  const [telemetry, setTelemetry] =
    useState<PlatformTelemetry>(initialTelemetry);
  const [users, setUsers] = useState<AdminUserMetric[]>(initialUsers);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>(initialAuditLogs);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "blocked">(
    "all"
  );
  const [refreshing, setRefreshing] = useState(false);

  async function refreshOverview() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/overview");
      const data = await res.json();
      if (res.ok) {
        setTelemetry(data.telemetry);
        setUsers(data.users);
        setAuditLogs(data.auditLogs);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleAccess(user: AdminUserMetric, nextAllowed: boolean) {
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, is_allowed: nextAllowed } : u))
    );

    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_allowed: nextAllowed }),
    });
    const data = await res.json();

    if (!res.ok) {
      setUsers((prev) =>
        prev.map((u) =>
          u.id === user.id ? { ...u, is_allowed: user.is_allowed } : u
        )
      );
      toast.error(data.error || "Failed to update user access.");
      return;
    }

    toast.success(
      `${user.email} is now ${nextAllowed ? "Allowed" : "Blocked"}.`
    );
    void refreshOverview();
  }

  async function handleQuotaChange(user: AdminUserMetric, quotaBytes: number) {
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storage_quota_bytes: quotaBytes }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to update quota.");
      return;
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id ? { ...u, storage_quota_bytes: quotaBytes } : u
      )
    );
    toast.success(`Updated storage quota for ${user.email}.`);
    void refreshOverview();
  }

  async function handlePlanChange(user: AdminUserMetric, tier: PlanTier) {
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan_tier: tier }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to update user plan.");
      return;
    }
    const plan = PLAN_TIERS[tier];
    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id
          ? {
              ...u,
              plan_tier: tier,
              storage_quota_bytes: plan.storageQuotaBytes,
              credits_limit: plan.creditsLimit,
              credits_remaining: plan.creditsLimit,
            }
          : u
      )
    );
    toast.success(`Switched ${user.email} to ${plan.name}.`);
    void refreshOverview();
  }

  async function handleAddCredits(user: AdminUserMetric, delta: number) {
    const nextCredits = Math.max(0, user.credits_remaining + delta);
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credits_remaining: nextCredits }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to update credits.");
      return;
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id ? { ...u, credits_remaining: nextCredits } : u
      )
    );
    toast.success(
      `Updated ${user.email} credits to ${nextCredits.toLocaleString()}.`
    );
    void refreshOverview();
  }

  async function handleResetToGoogle(user: AdminUserMetric) {
    if (
      !confirm(
        `Force "${user.email}" to sign in with Google from the start and re-create their username & password? (Their archived invoices will be kept.)`
      )
    ) {
      return;
    }

    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset_to_google: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to reset user login.");
      return;
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id
          ? { ...u, username: null, onboarding_completed: false, is_online: false }
          : u
      )
    );
    toast.success(
      `${user.email} signed out & reset. They must sign in with Google from the start.`
    );
    void refreshOverview();
  }

  async function handleRemoveUser(user: AdminUserMetric) {
    if (
      !confirm(
        `Permanently REMOVE "${user.email}" from Folio? This deletes their account, profile, and all ${user.invoice_count} archived PDF(s).`
      )
    ) {
      return;
    }

    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Failed to remove user.");
      return;
    }

    setUsers((prev) => prev.filter((u) => u.id !== user.id));
    toast.success(`Removed user ${user.email} from the platform.`);
    void refreshOverview();
  }

  const onlineCount = users.filter((u) => u.is_online).length;

  const filteredUsers = users.filter((u) => {
    if (statusFilter === "online" && !u.is_online) return false;
    if (statusFilter === "blocked" && u.is_allowed) return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email.toLowerCase().includes(q) ||
      (u.username || "").toLowerCase().includes(q) ||
      (u.full_name || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-8 animate-folio-in">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#F0D1C5] bg-[#FBF0EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#B85738]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Owner Governance Portal
          </div>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
            Platform Telemetry, Users &amp; Credits
          </h1>
          <p className="mt-1 text-xs text-[#6B6961]">
            Monitor active users, remaining AI credits, storage consumption, and
            manage access in real time.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={refreshOverview}
          disabled={refreshing}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh Metrics
        </Button>
      </header>

      {/* Platform Telemetry Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Total Users</CardDescription>
              <Users className="h-4 w-4 text-[#D97757]" />
            </div>
            <CardTitle className="font-mono-num text-2xl">
              {telemetry.total_users}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#7A776E]">
              Registered Google accounts
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Actively Using Now</CardDescription>
              <Activity className="h-4 w-4 text-[#4C7050]" />
            </div>
            <CardTitle className="font-mono-num flex items-center gap-2 text-2xl">
              <span className="h-2.5 w-2.5 rounded-full bg-[#4C7050] animate-pulse" />
              {onlineCount}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#7A776E]">
              {telemetry.active_users_7d} active in last 7 days
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Invoices Processed</CardDescription>
              <FileText className="h-4 w-4 text-[#5B7C99]" />
            </div>
            <CardTitle className="font-mono-num text-2xl">
              {telemetry.total_invoices}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#7A776E]">Archival PDFs stored</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Platform Storage</CardDescription>
              <HardDrive className="h-4 w-4 text-[#B8864E]" />
            </div>
            <CardTitle className="font-mono-num text-2xl">
              {formatBytes(telemetry.total_storage_bytes)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#7A776E]">Supabase private bucket</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>AI Tokens Used</CardDescription>
              <Cpu className="h-4 w-4 text-[#6B679E]" />
            </div>
            <CardTitle className="font-mono-num text-2xl">
              {telemetry.total_ai_tokens.toLocaleString()}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#7A776E]">
              {telemetry.total_ai_calls} total API calls
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Owner Sections: Users vs Audit Log */}
      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">
            Users ({users.length} total · {onlineCount} active)
          </TabsTrigger>
          <TabsTrigger value="audit">
            Governance Audit Log ({auditLogs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Users — Active Status, Credits &amp; Storage</CardTitle>
                <CardDescription>
                  View every registered user, live active status, plan tier,
                  remaining AI credits, storage units used, and Allow/Block gate.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={statusFilter}
                  onValueChange={(v) =>
                    setStatusFilter(v as "all" | "online" | "blocked")
                  }
                >
                  <SelectTrigger className="h-9 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Users ({users.length})</SelectItem>
                    <SelectItem value="online">
                      Active Now ({onlineCount})
                    </SelectItem>
                    <SelectItem value="blocked">
                      Blocked ({users.filter((u) => !u.is_allowed).length})
                    </SelectItem>
                  </SelectContent>
                </Select>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#96938A]" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter name, Gmail, @username..."
                    className="pl-9"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-y border-[#E5E4DF] bg-[#FAF9F5] text-[11px] font-semibold uppercase tracking-wider text-[#6B6961]">
                      <th className="px-4 py-3">User &amp; Status</th>
                      <th className="px-4 py-3">Plan</th>
                      <th className="px-4 py-3">Credits Left</th>
                      <th className="px-4 py-3">Storage Used</th>
                      <th className="px-4 py-3">Quota Cap</th>
                      <th className="px-4 py-3 text-right">Invoices / AI</th>
                      <th className="px-4 py-3 text-right">Access Gate</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    {filteredUsers.map((u) => {
                      const storagePct =
                        u.storage_quota_bytes > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (u.storage_used_bytes / u.storage_quota_bytes) *
                                  100
                              )
                            )
                          : 0;
                      const creditsPct =
                        u.credits_limit > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (u.credits_remaining / u.credits_limit) * 100
                              )
                            )
                          : 0;
                      const isSelf = u.id === currentOwnerId;

                      return (
                        <tr key={u.id} className="hover:bg-[#FAF9F5]/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  u.is_online ? "bg-[#4C7050]" : "bg-[#D4D2C9]"
                                }`}
                                title={
                                  u.is_online
                                    ? "Currently active (within 15 min)"
                                    : `Last active ${formatDateTime(u.last_active_at)}`
                                }
                              />
                              <span className="font-semibold text-[#1A1915]">
                                {u.full_name || u.username || "Pending Setup"}
                              </span>
                              {u.role === "owner" && (
                                <Badge variant="dark">Owner</Badge>
                              )}
                              {u.is_online && (
                                <Badge variant="success">Active</Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#6B6961]">
                              {u.email}
                            </p>
                            <p className="font-mono-num text-[10px] text-[#8C8A83]">
                              {u.username ? `@${u.username} · ` : ""}Joined{" "}
                              {formatShortDate(u.created_at)}
                            </p>
                          </td>

                          <td className="px-4 py-3.5">
                            {u.role === "owner" ? (
                              <Badge variant="dark">Unlimited</Badge>
                            ) : (
                              <Select
                                value={u.plan_tier || "lite"}
                                onValueChange={(val) =>
                                  void handlePlanChange(u, val as PlanTier)
                                }
                              >
                                <SelectTrigger className="h-8 w-28 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="lite">Lite</SelectItem>
                                  <SelectItem value="pro">Pro</SelectItem>
                                  <SelectItem value="max">Max</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          </td>

                          <td className="min-w-[165px] px-4 py-3.5">
                            {u.role === "owner" ? (
                              <span className="font-mono-num text-[11px] text-[#6B6961]">
                                Unlimited
                              </span>
                            ) : (
                              <div>
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-mono-num inline-flex items-center gap-1 font-semibold text-[#1A1915]">
                                    <Coins className="h-3 w-3 text-[#B8864E]" />
                                    {u.credits_remaining.toLocaleString()} /{" "}
                                    {u.credits_limit.toLocaleString()}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleAddCredits(u, 50)}
                                    className="inline-flex items-center gap-0.5 rounded bg-[#F4F3EE] px-1.5 py-0.5 text-[10px] font-medium text-[#57544D] hover:bg-[#EAE8E1] cursor-pointer"
                                    title="Grant +50 credits"
                                  >
                                    <Plus className="h-2.5 w-2.5" />
                                    50
                                  </button>
                                </div>
                                <Progress
                                  value={creditsPct}
                                  className="mt-1.5 h-1.5"
                                  indicatorClassName="bg-[#B8864E]"
                                />
                              </div>
                            )}
                          </td>

                          <td className="min-w-[160px] px-4 py-3.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono-num font-medium text-[#1A1915]">
                                {formatBytes(u.storage_used_bytes)}
                              </span>
                              <span className="font-mono-num text-[#8C8A83]">
                                {storagePct}%
                              </span>
                            </div>
                            <Progress
                              value={storagePct}
                              className="mt-1.5 h-1.5"
                            />
                          </td>

                          <td className="px-4 py-3.5">
                            <Select
                              value={String(u.storage_quota_bytes)}
                              onValueChange={(val) =>
                                void handleQuotaChange(u, Number(val))
                              }
                            >
                              <SelectTrigger className="h-8 w-28 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {QUOTA_PRESETS.map((p) => (
                                  <SelectItem
                                    key={p.bytes}
                                    value={String(p.bytes)}
                                  >
                                    {p.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono-num text-[#57544D]">
                            <div className="font-semibold text-[#1A1915]">
                              {u.invoice_count} invoices
                            </div>
                            <div className="text-[10px] text-[#8C8A83]">
                              {u.ai_calls_count} calls ·{" "}
                              {u.ai_tokens_used.toLocaleString()} tok
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-2.5">
                              <Badge
                                variant={u.is_allowed ? "success" : "danger"}
                              >
                                {u.is_allowed ? "Allowed" : "Blocked"}
                              </Badge>
                              <Switch
                                checked={u.is_allowed}
                                disabled={isSelf}
                                onCheckedChange={(checked) =>
                                  void handleToggleAccess(u, checked)
                                }
                                aria-label={`Toggle access for ${u.email}`}
                              />
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            {u.role === "owner" ? (
                              <span className="text-[11px] text-[#96938A]">—</span>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleResetToGoogle(u)}
                                  title="Sign out user and require fresh Google login + username setup"
                                  className="h-7 px-2 text-[11px]"
                                >
                                  <RotateCcw className="h-3 w-3 text-[#5B7C99]" />
                                  Re-auth Google
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => void handleRemoveUser(u)}
                                  title="Permanently remove user & all their invoices"
                                  className="h-7 w-7 text-[#96938A] hover:bg-[#F9EFEF] hover:text-[#B54545]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>Governance Audit Log</CardTitle>
              <CardDescription>
                Immutable trail of owner access, plan, credit &amp; quota
                changes
              </CardDescription>
            </CardHeader>
            <CardContent>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-[#96938A]">
                  No owner actions logged yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {auditLogs.slice(0, 20).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F0EFEA] bg-[#FAF9F5] px-3.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">{log.action}</Badge>
                        <span className="font-medium text-[#1A1915]">
                          {log.target_email || log.target_user_id}
                        </span>
                        <span className="text-[#7A776E]">
                          by {log.actor_email || log.actor_id}
                        </span>
                      </div>
                      <span className="font-mono-num text-[11px] text-[#8C8A83]">
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
