# Medienradar – Hinweise für Claude

Medien-Tracker (Filme, Serien, Anime, Spiele, Manga, Bücher …), live unter
https://medienradar.vercel.app. Alle Funktionen und die Architektur stehen in `README.md`.

## Arbeitsweise
- Immer auf Deutsch antworten, einfach erklären, selbstständig umsetzen. Bei Ideen, um die
  ausdrücklich gebeten wird, erst fragen und dann bauen.
- `README.md` nach jeder neuen Funktion ergänzen.
- Das Repository ist öffentlich: nie Schlüssel, Zugangsdaten oder persönliche Daten hochladen;
  Commits mit der GitHub-noreply-Adresse (`git config user.email`, vorher im Log nachsehen).
- Zu Beginn `git pull`, nach fertiger Arbeit committen und pushen (an mehreren Rechnern wird
  gearbeitet).
- Alle API-Schlüssel bleiben auf dem Server (Supabase-Secrets); Nutzer tragen nie Schlüssel ein.
- Keine Hintertüren oder Test-Zugänge an Anmeldung oder Limits vorbei. Löschen und andere
  nicht umkehrbare Schritte vorher bestätigen lassen. Fehlende Berechtigungen erfragen statt umgehen.
- E-Mail-Adressen und Kontodaten aus der Datenbank nicht ausgeben. Auf der Live-Adresse nie den
  Browser-Speicher leeren.
- Anime-Daten kommen von AniList (Regeln gegen konkurrierende Tracker): vor einer breiten
  Veröffentlichung umstellen.

## Technik
- React 18, Vite 5, TypeScript, Zustand (persist `medienradar-v1`), HashRouter, Vercel, Supabase.
- Prüfen: `npx tsc -b`, `npm run build`. Im fertigen `dist` darf der Testserver (`54399`) nicht vorkommen.
- Veröffentlichen: `npm run deploy` (braucht Anmeldung bei Vercel), danach auf der Live-Adresse prüfen.
- Server: Supabase-Projekt `mqyucvgccfoauxclnoxn`. Funktionen in `supabase/functions`
  (`media-proxy`, `import-lookup`, `figuren`, `ai`, `speech`, `feeds` mit verify_jwt; `profile` ohne), Datenbank-Aufbau in
  `supabase/migrations`. Einspielen über den Supabase-Connector, danach die Datei hier mitpflegen.
- Testen ohne echte Daten: `.claude/launch.json` → `testserver` und `medienradar-test`
  (Port 5174). Helfer: `dev/helfer.js`, Testkonten legt `dev/testserver.mjs` selbst an.
  `auth`/`supabase`-Module in Tests nicht importieren (doppelte Instanzen). Handy-Breite gegen
  feste 375/360 px messen, nie gegen `innerWidth`.

## Offen
- Ungetestet: KI-Fenster und Tastatur auf einem echten iPhone, E-Mail-Versand auf dem Live-Server.
- Import: mit echten Exportdateien der Anbieter noch nicht geprüft (nur nachgebaute Beispiele
  in `dev/import-beispiele` und eine echte AniList-Liste).
- Ideen für später: Genres in der Bibliothek einheitlich auf Deutsch zusammenfassen,
  Benachrichtigungen/App aufs Handy (bewusst zurückgestellt), E-Mail-Versand über eigenen Dienst.
