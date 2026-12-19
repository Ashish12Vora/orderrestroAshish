# Dokumentenlenkung (ISO 9001:2015, Kapitel 7.5)
<!-- qms: id=QMS-09 version=1.0 stand=2026-12-19 autor=chrisadm freigabe=chrisadm naechste-pruefung=2027-06-30 -->

## Gelenkte Dokumente

Gelenkt sind die Dokumente mit `<!-- qms: ... -->`-Kopfzeile. Das Verzeichnis
der verbindlichen Versionen ist
[`docs/register/qms-dokumente.csv`](register/qms-dokumente.csv)
(Stand 2026-12-19: 11 Dokumente, nächste Prüfung 2027-06-30).

- **Identität, Version, Freigabe, Stand, nächste Prüfung** stehen je Dokument
  im QMS-Kommentar-Header.
- **Versionierung und Historie** liefert Git; das Register legt fest, *welche*
  Version verbindlich ist.
- **Geprüft wird** mit `node scripts/dev/docctl.mjs check` — es prüft beide
  Richtungen (Header ohne Registerzeile, Registerzeile ohne Datei) und
  Datums- sowie Eintrags-Konsistenz. Überfällige Prüfungen sind Warnung,
  kein Merge-Blocker.

## Bewusst ausgenommen (Fachdokumentation)

Alles Übrige im Repository ist Fachdokumentation und wird **nicht** gelenkt:
Changelogs, Roadmap-Notizen, Modul-Design-Dokumente, Tutorials, API-Doku,
Architektur-Notizen ohne QMS-Bezug. Fehlende Datums-/Freigabezeilen dort sind
**Entscheidung, kein Versäumnis** — diese Dateien sind nicht als
QMS-Nachweis deklariert.

Ein neueres Datei-Datum im Git-Log widerspricht dem Register nicht; das
Register nennt die verbindliche Version.

## Neues gelenktes Dokument

Drei Dinge gehören in **denselben Commit**: der `<!-- qms: -->`-Header in der
Datei, die Registerzeile in `docs/register/qms-dokumente.csv`, und stimmige
`stand`/`naechste-pruefung`-Werte in beiden. `datei geändert, register nicht`
schlagen beide Richtungen des Checks an.
