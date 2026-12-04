# Knowstead auf GitHub veröffentlichen

Diese Anleitung führt vom lokalen Ordner zum fertig eingerichteten GitHub-Repository – mit laufenden
Prüfungen, Vorlagen für Issues und vertraulichen Sicherheitsmeldungen. Sie ist für die erste
Veröffentlichung gedacht; für spätere Änderungen gilt [CONTRIBUTING.de.md](../CONTRIBUTING.de.md).

## 1. Vorbereiten

| Schritt | Warum |
| --- | --- |
| In `LICENSE` den Rechteinhaber prüfen (`Copyright (c) 2026 Knowstead contributors`) | eigener Name oder Organisation, falls gewünscht |
| Adresse des Repositorys prüfen: `BStein-coder/Knowstead` steht in `.github/ISSUE_TEMPLATE/config.yml`, `SECURITY.md`, `docs/INSTALLATION.md` und `scripts/release-notes.mjs` | Links zu Sicherheitsmeldungen, Installationsanleitung und Paketen – bei einem Fork oder Umzug dort ersetzen |
| Kontaktweg in `SECURITY.md` und `CODE_OF_CONDUCT.md` prüfen (`info@steintecdev.com`) | dort steht, wie Lücken und Verstöße gemeldet werden |
| Kontrollieren, dass keine Laufzeitdaten im Ordner landen (siehe unten) | Datenbank, Anhänge und Schlüssel gehören nie ins Repository |

Die mitgelieferte `.gitignore` schließt bereits aus: `node_modules/`, `data/` (Datenbank, Anhänge,
Sicherungen, Serverschlüssel), `web/dist/`, `.env` und `.env.*` (außer `.env.example`), Editor- und
Werkzeugordner (`.vscode/`, `.idea/`, `.claude/`) sowie in `e2e/` die Testdaten, Anmeldezustände und
Berichte.

## 2. Repository anlegen

1. Auf GitHub **New repository** wählen, Name `Knowstead`, Sichtbarkeit nach Wunsch.
2. **Kein** README, keine `.gitignore` und keine Lizenz erzeugen lassen – das bringt Knowstead mit.

## 3. Erster Upload

Voraussetzung ist [Git](https://git-scm.com/). Im Projektordner:

```bash
git init -b main
```

Name und E-Mail-Adresse, unter denen die Commits erscheinen, nur für dieses Repository festlegen:

```bash
git config user.email "info@steintecdev.com"
```

```bash
git add .
```

Unter Windows kennt das Dateisystem kein Ausführungsrecht. Damit `./start.sh` nach einem `git clone` unter
Linux direkt startet, das Recht einmal im Repository vermerken:

```bash
git update-index --chmod=+x start.sh install.sh update.sh
```

Vor dem ersten Commit die Liste der vorgemerkten Dateien prüfen – darin dürfen weder `data/` noch
`.env` noch `node_modules/` auftauchen:

```bash
git status --short
```

```bash
git commit -m "Knowstead 2.2.10"
```

```bash
git remote add origin https://github.com/BStein-coder/Knowstead.git
```

```bash
git push -u origin main
```

`.gitattributes` sorgt dafür, dass Textdateien mit LF-Zeilenenden gespeichert werden (Windows-Skripte
wie `start.cmd` mit CRLF) und Bilder, PDFs und Word-Dateien als Binärdateien gelten – egal, auf welchem
System eingecheckt wird.

## 4. Repository einrichten

Unter **Settings** des Repositorys:

| Bereich | Einstellung |
| --- | --- |
| *Security → Private vulnerability reporting* | **Enable** – dann funktioniert der Link „Sicherheitslücke melden“ |
| *Security → Dependabot alerts / security updates* | aktivieren; `.github/dependabot.yml` schlägt zusätzlich Updates vor (npm wöchentlich, Testumgebung, GitHub Actions und Docker-Basisimage monatlich) |
| *Actions → General* | Actions zulassen; die Prüfungen brauchen nur Leserechte (`permissions: contents: read`), nur der Job *GitHub-Release* fordert für sich Schreibrechte an |
| *Branches → Add branch ruleset* für `main` | Pull Request vor dem Zusammenführen verlangen und die Prüfungen **Lint, Typen, Tests, Build**, **Installationsassistenten** (Windows und Linux) und **Oberflächentests (Playwright)** als erforderlich markieren, jeweils auch den Lauf mit Node 26 |
| *General → Features* | Issues aktivieren; Discussions optional für Fragen |

Die **About**-Angaben (rechts auf der Startseite des Repositorys) mit einer kurzen Beschreibung und
Themen wie `documentation`, `wiki`, `knowledge-base`, `self-hosted`, `nodejs`, `react` füllen.

## 5. Was bei jedem Push passiert

Der Workflow `.github/workflows/ci.yml` läuft bei Pushes auf `main`, bei jedem Pull Request und auf
Knopfdruck (*Actions → CI → Run workflow*):

| Job | Inhalt | Dauer (ca.) |
| --- | --- | --- |
| **Lint, Typen, Tests, Build** | `npm ci`, ESLint mit Übersetzungsprüfung, TypeScript, Server-Tests, Build der Oberfläche, `npm audit` für Laufzeitabhängigkeiten (ab hoher Schwere) | 3–5 Minuten |
| **Installationsassistenten** (Windows, Linux) | Windows: PowerShell-Syntax, alle acht Seiten des grafischen Assistenten im Selbsttest gerendert, Probelauf ohne Rückfragen (`-WhatIf`); Linux: `bash -n`, `shellcheck`, Probelauf von `install.sh`, `update.sh` mit Root-Rechten an einer nachgestellten Installation (Eigentümer, Dienstkonto, Abbruch) | 3–4 Minuten |
| **Oberflächentests (Playwright)** | Playwright mit Chromium über alle Seiten, Barrierefreiheit hell/dunkel, mobile Ansicht; der HTML-Bericht liegt als Artefakt am Lauf | 5–8 Minuten |

Jeder Job läuft zweimal nebeneinander: mit **Node 24** (damit entstehen Release-Pakete und Container) und mit
**Node 26** (das liefert zum Beispiel `winget` unter Windows als LTS aus). Die Läufe mit 26 tragen den Zusatz
„Node 26“. `npm audit` und die Root-Prüfung von `update.sh` laufen nur einmal.

Scheitert ein Test, enthält das Artefakt `playwright-report` (bei Node 26: `playwright-report-node26`) Screenshots
und Traces des Fehlers.

Zusätzlich läuft **montags** der Workflow `.github/workflows/audit.yml` („Abhängigkeiten prüfen“, auch auf
Knopfdruck). Er meldet schon Sicherheitshinweise **mittlerer** Stufe in den Laufzeitabhängigkeiten – die CI schlägt
erst ab „hoch“ an, damit nicht jede Meldung jeden Push aufhält. Der Lauf blockiert nichts: Er schlägt nur selbst
fehl, GitHub benachrichtigt dann per E-Mail, und die Meldungen stehen in der Zusammenfassung des Laufs (dort auch,
nur zur Information, die Hinweise zu Entwicklungs- und Testwerkzeugen). Meist genügt danach `npm audit fix` – anschließend
ansehen, welche Pakete sich in der Lock-Datei geändert haben, und die Tests laufen lassen. GitHub schaltet Zeitpläne ab, wenn im Repository 60 Tage nichts geschieht – dann unter
*Actions* wieder einschalten.

## 6. Versionen veröffentlichen

1. Die Änderungen unter *Unveröffentlicht* in `CHANGELOG.md` eintragen. Dann die Version überall setzen –
   das erledigt ein Skript (`package.json` ×3, eigene Einträge der Lock-Datei, Beispiele in Dokumentation und
   Vorlagen) und macht aus *Unveröffentlicht* den Abschnitt `## [2.2.10] – JJJJ-MM-TT`:

```bash
node scripts/release.mjs bump 2.2.10
```

   Das Protokoll erscheint so, wie es ist, unter *Administration → Über*. Danach committen und pushen.
2. Vor dem Tag prüfen, ob alles zusammenpasst (gleiche Version überall, Abschnitt im Protokoll mit Datum, Versionshinweise
   lesbar, nichts Uncommittetes oder Ungepushtes, Tag noch frei) – dieselbe Prüfung macht der Workflow später:

```bash
node scripts/release.mjs check --git
```

   Dann den Tag anlegen und hochladen:

```bash
git tag -a v2.2.10 -m "Knowstead 2.2.10"
```

```bash
git push origin main --tags
```

3. Den Rest erledigt der Workflow `.github/workflows/release.yml` (ca. 15 Minuten): Er prüft, dass Tag
   und `package.json` zusammenpassen und das Änderungsprotokoll einen Abschnitt für die Version hat,
   führt auf Windows und Linux Lint, Tests und Build aus, baut die **Installationspakete** und legt das
   Release mit den Versionshinweisen aus `CHANGELOG.md` an:

| Datei | Inhalt |
| --- | --- |
| `knowstead-2.2.10-windows-x64.zip` | Programm mit vorgebauter Oberfläche und installierten Laufzeitabhängigkeiten, `Knowstead-Installation.cmd` |
| `knowstead-2.2.10-linux-x64.tar.gz` | dasselbe für Linux mit `install.sh` und `update.sh` |
| `*.sha256` | Prüfsummen zum Abgleich nach dem Herunterladen |

Die Pakete sind betriebssystemabhängig, weil eine Abhängigkeit (PDF-Vorschaubilder) native Programmteile
mitbringt. Auf dem Server ist daher weder ein Build noch ein Download von npm nötig – nur Node.js 24.
Scheitert der Workflow, entsteht kein Release; nach der Korrektur den Tag löschen und neu setzen oder den
Lauf unter *Actions → Release → Re-run* wiederholen.

Ein Paket lässt sich auch lokal bauen, z. B. zum Testen:

```bash
npm run build && node scripts/package.mjs --out release
```

Wer Knowstead als Docker-Image anbieten möchte, kann es aus dem mitgelieferten `Dockerfile` bauen und in der
GitHub Container Registry veröffentlichen; ein Workflow dafür ist bewusst nicht enthalten, weil Name,
Sichtbarkeit und Signierung Entscheidungen des Betreibers sind.

## Checkliste

- [ ] `LICENSE`, `SECURITY.md` und die Adresse des Repositorys geprüft
- [ ] `git status` zeigt weder `data/` noch `.env` noch `node_modules/`
- [ ] erster Push erfolgreich, CI grün
- [ ] private Sicherheitsmeldungen und Dependabot aktiviert
- [ ] Branch-Regel für `main` mit erforderlichen Prüfungen
- [ ] erstes Release `v2.1.0` über den Tag angelegt, beide Installationspakete am Release
