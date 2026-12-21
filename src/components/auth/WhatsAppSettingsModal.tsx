"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Smartphone } from "lucide-react";

interface WhatsAppSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialNumber: string;
  initialName: string;
}

export function WhatsAppSettingsModal({
  open,
  onOpenChange,
  initialNumber,
  initialName,
}: WhatsAppSettingsModalProps) {
  const router = useRouter();
  const [phone, setPhone] = useState(initialNumber);
  const [fullName, setFullName] = useState(initialName);
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim() || undefined,
          whatsapp_number: phone.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not update profile.");
        return;
      }
      toast.success("Profile & WhatsApp link updated.");
      onOpenChange(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#4C7050]" />
            WhatsApp Ingestion Link
          </DialogTitle>
          <DialogDescription>
            Link your WhatsApp number (with country code, e.g.{" "}
            <span className="font-mono-num">+919876543210</span>). Any receipt
            forwarded to your Folio webhook from this number is automatically
            normalized to PDF, summarized, and archived in your vault.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wa-fullname">Display Name</Label>
            <Input
              id="wa-fullname"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wa-phone">WhatsApp Number (E.164 format)</Label>
            <Input
              id="wa-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919876543210"
              className="font-mono-num"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
