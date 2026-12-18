"use client";

import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { useI18n } from "@/lib/i18n/context";
import { saveFileInApp } from "@/lib/native";
import { ApiError } from "@/lib/api";
import {
  templateUrl,
  useCsvImport,
  type ImportKind,
  type ImportResult,
} from "@/hooks/use-csv-import";

/** The rejected rows as a CSV the person can fix and re-upload. */
function errorReportCsv(result: ImportResult) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return ["line,name,problem", ...result.errors.map((e) => [e.line, esc(e.name), esc(e.messages.join("; "))].join(","))].join("\r\n");
}

async function download(name: string, text: string) {
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  // Inside the Android app the web view cannot download a blob link; the app saves the file to Downloads instead.
  if (await saveFileInApp(name, blob)) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportCsvDialog({ kind, branchId }: { kind: ImportKind; branchId: string | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { preview: previewM, commit } = useCsvImport(kind, branchId);
  const { note, clear, toast } = useNoteToast();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setDone(null);
    setSkipInvalid(false);
    clear();
    if (input.current) input.current.value = "";
  };
  // Every way of closing goes through here so the next open starts fresh.
  const close = () => {
    setOpen(false);
    reset();
  };
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : t("csv.error"));

  const runPreview = (f: File, update: boolean) => {
    clear();
    setPreview(null);
    previewM.mutate({ file: f, updateExisting: update }, { onSuccess: setPreview, onError: fail });
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setDone(null);
    runPreview(f, updateExisting);
  };

  const s = preview?.summary;
  const importable = s ? s.create + s.update : 0;
  const hasErrors = (s?.errors ?? 0) > 0;
  // Nothing to write, or errors the person has not chosen to skip.
  const blocked = !s || importable === 0 || (hasErrors && !skipInvalid);

  const submit = () => {
    if (!file) return;
    clear();
    commit.mutate({ file, updateExisting, skipInvalid }, { onSuccess: setDone, onError: fail });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Upload className="h-3.5 w-3.5" />
        {t("csv.trigger")}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(`csv.${kind}.title`)}</DialogTitle>
        </DialogHeader>

        {done ? (
          <div className="flex flex-col gap-3" role="status">
            <p className="text-sm font-medium text-foreground">{t("csv.finished")}</p>
            <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <li className="rounded-lg bg-secondary p-3"><b className="block text-lg tabular-nums">{done.summary.create}</b>{t("csv.added")}</li>
              <li className="rounded-lg bg-secondary p-3"><b className="block text-lg tabular-nums">{done.summary.update}</b>{t("csv.updated")}</li>
              <li className="rounded-lg bg-secondary p-3"><b className="block text-lg tabular-nums">{done.summary.unchanged}</b>{t("csv.unchanged")}</li>
              <li className="rounded-lg bg-secondary p-3"><b className="block text-lg tabular-nums">{done.summary.errors}</b>{t("csv.skippedErrors")}</li>
            </ul>
            {done.summary.errors > 0 && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => void download("import-errors.csv", errorReportCsv(done))}>
                <Download className="h-3.5 w-3.5" /> {t("csv.downloadSkipped")}
              </Button>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={reset}>{t("csv.importAnother")}</Button>
              <Button onClick={close}>{t("csv.done")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
              <li>{t("csv.step1")}</li>
              <li>{t("csv.step2", { cols: t(`csv.${kind}.required`) })}</li>
              <li>{t("csv.step3")}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t(`csv.${kind}.key`)}</p>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" nativeButton={false} render={<a href={templateUrl(kind, true)} download />}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> {t("csv.downloadExample")}
              </Button>
              <Button variant="ghost" size="sm" nativeButton={false} render={<a href={templateUrl(kind, false)} download />}>
                {t("csv.blankTemplate")}
              </Button>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={`csv-${kind}`} className="text-sm font-medium text-foreground">{t("csv.file")}</label>
              <input
                id={`csv-${kind}`}
                ref={input}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => onFile(e.target.files?.[0])}
                className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-medium"
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={updateExisting}
                  onChange={(e) => {
                    setUpdateExisting(e.target.checked);
                    if (file) runPreview(file, e.target.checked);
                  }}
                />
                {t("csv.updateExisting", { noun: t(`csv.${kind}.noun`) })}
              </label>
            </div>

            <StatusNote note={note} onClear={clear} />
            {previewM.isPending && <p role="status" className="text-sm text-muted-foreground">{t("csv.checking")}</p>}

            {preview && s && (
              <section aria-label={t("csv.whatWillHappen")} className="flex flex-col gap-3">
                {preview.fileNote && <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">{preview.fileNote}</p>}
                <ul className="flex flex-wrap gap-2 text-sm">
                  <li><Badge variant="secondary">{t("csv.newCount", { n: s.create })}</Badge></li>
                  <li><Badge variant="secondary">{t("csv.toUpdate", { n: s.update })}</Badge></li>
                  <li><Badge variant="secondary">{t("csv.unchangedCount", { n: s.unchanged })}</Badge></li>
                  {s.skipped > 0 && <li><Badge variant="secondary">{t("csv.skippedCount", { n: s.skipped })}</Badge></li>}
                  <li>
                    <Badge variant={s.errors ? "destructive" : "secondary"}>
                      {s.errors === 1 ? t("csv.rowProblem", { n: s.errors }) : t("csv.rowProblems", { n: s.errors })}
                    </Badge>
                  </li>
                </ul>

                {(preview.newCategories.length > 0 || preview.newStations.length > 0) && (
                  <div className="rounded-lg bg-secondary/60 p-3 text-xs">
                    {preview.newCategories.length > 0 && (
                      <p><b>{t("csv.newCategories")}</b> {preview.newCategories.join(", ")}</p>
                    )}
                    {preview.newStations.length > 0 && (
                      <p><b>{t("csv.newStations")}</b> {preview.newStations.join(", ")}</p>
                    )}
                    <p className="mt-1 text-muted-foreground">{t("csv.typoHint")}</p>
                  </div>
                )}
                {preview.unknownColumns.length > 0 && (
                  <p className="text-xs text-muted-foreground">{t("csv.ignoredColumns", { cols: preview.unknownColumns.join(", ") })}</p>
                )}
                {preview.warnings.length > 0 && (
                  <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {preview.warnings.slice(0, 5).map((w) => (
                      <li key={w.line + w.message}>{t("csv.lineMessage", { line: w.line, message: w.message })}</li>
                    ))}
                    {preview.warnings.length > 5 && <li>{t("csv.moreNotes", { n: preview.warnings.length - 5 })}</li>}
                  </ul>
                )}

                {hasErrors && (
                  <div role="alert" className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                    <p className="text-sm font-medium text-destructive">{t("csv.fixRows")}</p>
                    <ul className="flex max-h-40 flex-col gap-1.5 overflow-y-auto text-xs">
                      {preview.errors.slice(0, 50).map((e) => (
                        <li key={e.line}>
                          <b>{t("csv.line", { n: e.line })}</b>{e.name ? ` · ${e.name}` : ""}: {e.messages.join(" · ")}
                        </li>
                      ))}
                      {preview.errors.length > 50 && <li>{t("csv.moreErrors", { n: preview.errors.length - 50 })}</li>}
                    </ul>
                    <Button variant="outline" size="sm" className="self-start" onClick={() => void download("import-errors.csv", errorReportCsv(preview))}>
                      <Download className="h-3.5 w-3.5" /> {t("csv.downloadProblems")}
                    </Button>
                    {importable > 0 && (
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />
                        {importable === 1 ? t("csv.importAnywayOne", { n: importable }) : t("csv.importAnyway", { n: importable })}
                      </label>
                    )}
                  </div>
                )}

                {preview.rows.length > 0 && (
                  <div className="max-h-48 overflow-auto rounded-lg border border-border">
                    <table className="w-full text-xs">
                      <caption className="sr-only">{t("csv.captionRows")}</caption>
                      <thead className="sticky top-0 bg-secondary text-left">
                        <tr><th className="px-2 py-1.5">{t("csv.col.line")}</th><th>{t("csv.col.name")}</th><th>{kind === "menu" ? t("csv.col.category") : t("csv.col.unit")}</th><th>{t("csv.col.action")}</th></tr>
                      </thead>
                      <tbody>
                        {preview.rows.map((r) => (
                          <tr key={r.line} className="border-t border-border align-top">
                            <td className="px-2 py-1 tabular-nums text-muted-foreground">{r.line}</td>
                            <td className="min-w-0 break-words py-1 pr-2">{r.name}</td>
                            <td className="py-1 pr-2">{r.detail}</td>
                            <td className="py-1 pr-2">
                              {t(`csv.action.${r.action}`)}
                              {r.changes.length > 0 && <span className="text-muted-foreground"> · {r.changes.join(", ")}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {s.total > preview.rows.length + s.errors && (
                  <p className="text-xs text-muted-foreground">{t("csv.showing", { n: preview.rows.length, total: s.total })}</p>
                )}
              </section>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={close}>{t("csv.cancel")}</Button>
              <Button disabled={blocked || commit.isPending || previewM.isPending} onClick={submit}>
                {commit.isPending
                  ? t("csv.importing")
                  : importable > 0
                    ? t("csv.importN", { n: importable, noun: t(`csv.${kind}.noun`) })
                    : t("csv.import")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
