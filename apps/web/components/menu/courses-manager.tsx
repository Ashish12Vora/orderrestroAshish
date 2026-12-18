"use client";

import { useI18n } from "@/lib/i18n/context";
import { ApiError } from "@/lib/api";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCourses, useCreateCourse, useDeleteCourse, useUpdateCourse } from "@/hooks/use-menu";

// Courses (Starters, Mains, Desserts...) for course pacing: kitchen
// tickets for later courses start on hold until fired. Managed here;
// assigned per item (default course) or per cart line at the till.
export function CoursesManagerDialog({ branchId }: { branchId: string | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [sortOrder, setSortOrder] = useState("");
  const { data: courses } = useCourses(branchId);
  const createCourse = useCreateCourse(branchId);
  const updateCourse = useUpdateCourse(branchId);
  const deleteCourse = useDeleteCourse(branchId);

  const onError = (err: unknown, fallback: string) =>
    toast.error(err instanceof ApiError ? err.message : fallback);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm">
            {t("Courses")}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Courses")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {t("Kitchen tickets for later courses start on hold until fired. Order matters: lower numbers fire first.")}
        </p>
        <div className="flex flex-col gap-2">
          {(courses ?? []).map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
            >
              <span className={!c.isActive ? "text-muted-foreground line-through" : undefined}>
                <span className="tabular-nums text-muted-foreground">{c.sortOrder}.</span> {c.name}
              </span>
              <span className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    updateCourse.mutate(
                      { id: c.id, dto: { isActive: !c.isActive } },
                      { onError: (e) => onError(e, t("Could not update the course")) },
                    )
                  }
                >
                  {c.isActive ? t("Deactivate") : t("Activate")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    if (!confirm(t("Delete the \"{name}\" course? This cannot be undone.", { name: c.name }))) return;
                    deleteCourse.mutate(c.id, {
                      onSuccess: () => toast.success(t("\"{name}\" deleted", { name: c.name })),
                      onError: (e) => onError(e, t("Could not delete the course")),
                    });
                  }}
                >
                  {t("Delete")}
                </Button>
              </span>
            </div>
          ))}
          {(courses ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">{t("No courses yet.")}</p>
          )}
        </div>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            createCourse.mutate(
              { name: name.trim(), sortOrder: sortOrder.trim() === "" ? undefined : Number(sortOrder) },
              {
                onSuccess: () => {
                  toast.success(t("\"{name}\" added", { name: name.trim() }));
                  setName("");
                  setSortOrder("");
                },
                onError: (err) => onError(err, t("Could not add the course")),
              },
            );
          }}
        >
          <Label htmlFor="course-name">{t("Course name")}</Label>
          <Input
            id="course-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            className="rounded-xl"
          />
          <Label htmlFor="course-order">{t("Order")}</Label>
          <Input
            id="course-order"
            type="number"
            step="1"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
            placeholder={t("Leave empty for last")}
            className="rounded-xl"
          />
          <Button type="submit" disabled={createCourse.isPending || !name.trim()}>
            {t("Add course")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
