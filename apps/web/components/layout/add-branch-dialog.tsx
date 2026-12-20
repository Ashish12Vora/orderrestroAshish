"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBranch } from "@/hooks/use-branch";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";

interface Created {
  branch: { id: string; name: string };
  copiedCategories: number;
  copiedItems: number;
  skippedItems: number;
}

export function AddBranchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { branches, branchId, setBranchId } = useBranch();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [copyMenu, setCopyMenu] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api.post<Created>("/branches", {
        name: name.trim(),
        address: address.trim() || undefined,
        copyFromBranchId: copyMenu ? branchId ?? undefined : undefined,
        copyMenu: copyMenu || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
      setBranchId(res.branch.id);
      toast.success(
        copyMenu
          ? `Branch added. Copied ${res.copiedItems} items${res.skippedItems ? ` (${res.skippedItems} combo/weighed items left out)` : ""}.`
          : "Branch added",
      );
      setName("");
      setAddress("");
      setCopyMenu(false);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add the branch");
    } finally {
      setBusy(false);
    }
  };

  const from = branches.find((b) => b.id === branchId)?.name;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add branch</DialogTitle>
          <DialogDescription>
            The new branch starts empty, with the same country and tax setup as {from ?? "this branch"}. Tables, stock and staff access are set up per branch.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-branch-name">Branch name</Label>
            <Input id="new-branch-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-branch-address">Address (optional)</Label>
            <Input id="new-branch-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={copyMenu} onChange={(e) => setCopyMenu(e.target.checked)} className="mt-1" />
            <span>
              Copy the menu from {from ?? "this branch"}
              <span className="block text-xs text-muted-foreground">
                Categories and plain items with prices. Combos, weighed items, modifiers, kitchen stations and recipes are not copied. Prices can then differ per branch.
              </span>
            </span>
          </label>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "Adding…" : "Add branch"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
