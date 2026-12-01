# Medienradar

Persönliche Zentrale für fiktionale Medien: festhalten, was du schaust, liest und
spielst, neue Veröffentlichungen verfolgen, Universen erkunden, Tierlisten bauen –
mit Bildern, Konto, Cloud-Sync, Newsfeed, KI-Empfehlungen und teilbarem Profil.

Umsetzung des Konzepts aus `Medienradar_Projektkonzept.pdf`.

## Lokal starten

```bash
npm install
npm run dev
```

Dann <http://localhost:5173> öffnen. Produktionsbuild: `npm run build`.

**Mit Testkonten durchspielen** (ohne echte Daten): `node dev/testserver.mjs` startet
einen lokalen Ersatz für Supabase (Anmeldung, E-Mail-Links, Sync, Freunde – nur im
Arbeitsspeicher), `npm run dev -- --mode test --port 5174 --host 127.0.0.1` die App dazu
(braucht `.env.test` mit `VITE_SUPABASE_URL=http://127.0.0.1:54399` und
`VITE_SUPABASE_ANON_KEY=test`). `localhost:5174` und `127.0.0.1:5174` sind zwei getrennte
„Geräte“. Verschickte E-Mails stehen unter `http://127.0.0.1:54399/__outbox`. Der Ordner
`dev` wird nicht mit veröffentlicht.

**Stack:** TypeScript, React 18, Vite, React Router, Zustand · Supabase (Auth,
Postgres, Edge Functions) · Groq (KI, über Edge Function).

## Auf einem anderen Rechner weiterarbeiten

Der Code liegt auf GitHub. Einmalig auf dem neuen Rechner
([Git](https://git-scm.com) und [Node.js](https://nodejs.org) installieren, bei GitHub anmelden):

```bash
git clone https://github.com/QuentinKleinert/Medienradar.git
cd Medienradar
npm install
npm run dev
```

Vor dem Arbeiten den neuesten Stand holen (`git pull`), danach hochladen
(`git add -A`, `git commit -m "…"`, `git push`). Zum Veröffentlichen einmalig
`npx vercel login` und `npx vercel link --project medienradar`, danach `npm run deploy`.
Die Schlüssel der Datenquellen liegen nur auf dem Server und werden hier nicht gebraucht.
`supabase/functions` enthält alle Server-Funktionen, `supabase/migrations` den
Datenbank-Aufbau. Hinweise für Claude stehen in `CLAUDE.md`.

## Im Internet (kostenlos, Vercel)

**Live:** <https://medienradar.vercel.app> (Vercel-Projekt `medienradar`,
erstmals bereitgestellt am 13.11.2026).

Nach Änderungen am Code neu bereitstellen:

```bash
npm run deploy
```

Auf einem neuen Rechner vorher einmalig `npx vercel login` ausführen.

Danach **einmalig in Supabase** die neue Adresse eintragen, sonst führen die
Bestätigungs-E-Mails bei der Registrierung ins Leere:
Dashboard → Authentication → URL Configuration → *Site URL* =
`https://medienradar.vercel.app`, und unter *Redirect URLs* zusätzlich
`https://medienradar.vercel.app/**` sowie `http://localhost:5173/**` eintragen.

Empfehlung, sobald deine Freunde registriert sind: unter Authentication → Sign In /
Providers „Allow new users to sign up“ ausschalten. Dann kann sich niemand Fremdes
ein Konto anlegen.

## Schlüssel – nur für den Betreiber

Wer die App nutzt, muss **nichts** eintragen: Alle Schlüssel liegen als Secrets im
Supabase-Projekt (Dashboard → Edge Functions → Secrets). Den aktuellen Stand zeigt
die App unter **Einstellungen → APIs & KI**.

| Funktion | Secret-Name | Schlüssel holen |
| --- | --- | --- |
| KI (Empfehlungen, News-Zusammenfassung) | `GROQ_API_KEY` | console.groq.com/keys |
| Filme & Serien (TMDB) | `TMDB_API_KEY` | themoviedb.org → Einstellungen → API |
| Spiele (IGDB) | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | dev.twitch.tv/console/apps |
| Google Books (optional) | `GOOGLE_BOOKS_API_KEY` | Google Cloud Console → Books API |
| Comics | `COMICVINE_API_KEY` · `METRON_USER`, `METRON_PASS` | comicvine.gamespot.com/api · metron.cloud |
| AnimeSchedule | `ANIMESCHEDULE_TOKEN` | animeschedule.net (Konto → API) |
| Google-Login | – | Supabase → Authentication → Providers → Google |

Ohne Schlüssel nutzbar: TVmaze, AniList, MyAnimeList/Jikan, MangaUpdates, VNDB,
Open Library, Wikidata, E-Mail/Passwort-Login.

## Funktionen

- **Live-Suche** – sucht schon beim ersten Buchstaben über alle Quellen („a“ →
  Attack on Titan). Klick öffnet die Werkseite; „Merken“ plant das Werk ein,
  „Kenne ich“ trägt es direkt als abgeschlossen ein (zum schnellen Nachtragen).
  Ohne Eingabe zeigt die Seite Vorschläge passend zur Kategorie: beliebte Anime
  und Manga, gerade laufende Serien, Filme im Trend (TMDB, wöchentlich), Spiele im
  Trend (IGDB „wird gespielt“ + Steam-Spielerzahlen + Vorfreude), meistgelesene
  Romane.
- **Bibliothek & Fortschritt** – Status, Episoden, Seiten/Kapitel/Bände,
  Spiel-Meilensteine, Bewertung von 1 bis 10 in halben Schritten (Sterne), Tags,
  private Notizen. Sortieren nach Bewertung, A–Z, Jahr; Filter nach Kategorie
  (alle zehn Kategorien immer sichtbar, mehrere gleichzeitig wählbar), Genre,
  Status, Bewertung; wahlweise mit Überschriften je Kategorie gruppiert und als
  Karten- oder Cover-Ansicht. Die gewählte Ansicht bleibt gespeichert.
- **Filmreihen** – TMDB kennt Filmreihen („John Wick Filmreihe“, „Der Herr der
  Ringe Filmreihe“). Die Suche zeigt sie als eigenen Treffer über den Einzelfilmen;
  „Kenne ich“/„Merken“ legt **einen** Bibliothekseintrag an. Jeder Film bleibt ein
  eigenes Werk mit eigenem Status und eigener Bewertung (Gruppe „Teile der Reihe“),
  Ableger wie „Ballerina“ oder die Serie „The Continental“ kommen per
  „Hinzufügen“ in die Gruppe „Ableger“. Einzeln eingetragene Filme lassen sich auf
  ihrer Seite mit „Zur Filmreihe zusammenfassen“ einsortieren – Status und
  Bewertungen bleiben. Reihen werden auch **über die gefundenen Filme** gesucht
  (Server-Dienst `tmdb_collections_for_movies`): „batman“ findet über „Batman
  Begins“ die „The Dark Knight Filmreihe“, obwohl sie per Name weit hinten steht.
  Jede Reihen-Karte zeigt die **Regie** („Regie: Christopher Nolan“), damit man
  ähnlich benannte Reihen auseinanderhält; ab der vierten Reihe klappt die Liste
  ein. Kachel: „4/4 Filme ✓ · + Ableger (geplant)“; der Status der
  Reihe folgt den Filmen. Jeder Film lässt sich in der Liste direkt mit Sternen
  bewerten.
  **Auswählen …** übernimmt nur einen Teil einer Reihe: Filme einzeln an-/abwählen
  oder per Schauspieler-Chip (TMDB-Besetzung) z. B. nur „James Bond – Daniel Craig“.
  **Bewusst weggelassen**: Jeder Film einer Reihe hat „Weglassen“ (gesehen – gehört
  für mich nicht dazu, oder bewusst ausgelassen). Er verschwindet aus der Bibliothek,
  steht aber gedämpft unter „Bewusst weggelassen“ (`excludedParts` am Eintrag der
  Reihe); Kachel und Profil zeigen „ohne Teil 4“, der ChatGPT-Text nennt Titel und
  Grund. „Noch nicht in deiner Reihe“ listet Filme, die laut TMDB dazugehören, bei
  dir aber fehlen (Gesehen / Merken / Weglassen) – auch neu angekündigte Teile.
  Erneutes Übernehmen der Reihe holt Weggelassenes nicht zurück; „Dazunehmen“ schon.
  **Filmuniversen (Franchise-Vorlagen)**: Was TMDB nicht als eine Reihe führt, z. B.
  das Marvel Cinematic Universe, kommt über ein TMDB-Schlagwort (Server-Dienst
  `tmdb_keyword_movies`, Vorlagen in `src/lib/franchises.ts`). Kurzfilme, Making-ofs
  und Podcasts filtert die App über die Zahl der Bewertungen heraus; Special
  Presentations sind markiert. Die Suche nach „marvel“, „mcu“ oder „infinity saga“
  zeigt die Karte „Marvel Cinematic Universe“; „Auswählen …“ öffnet die Auswahl mit
  Chips für Infinity Saga (Phase 1–3, 23 Filme), Multiverse Saga und einzelne
  Phasen plus Häkchen je Film. Ergebnis ist eine eigene Filmreihe
  (`franchise_mcu`); Filme aus anderen Reihen (z. B. „Avengers Filmreihe“) wandern
  hinein, leer gewordene Reihen kommen in den Papierkorb. Auf der Seite der Reihe
  holt „Aus dem MCU wählen“ später weitere Filme dazu.
  **Eigene Filmreihen**: „Eigene Filmreihe“ auf der Filme-Seite oder auf einer
  Filmseite „Zu Reihe oder Serie hinzufügen → Zu einer Filmreihe / Neue Filmreihe“.
- **Spiele: Original, Remake & Remaster** – Auf jeder Spiel-Seite verbindet die Karte
  „Original, Remake & Remaster“ verschiedene Fassungen zu **einem** Bibliothekseintrag
  (Unterwerke mit `subGroup` „Original“/„Remake“/„Remaster“). Jede Fassung behält
  eigenen Status und kann – muss aber nicht – einzeln bewertet werden. IGDB liefert
  Vorschläge (Server-Dienst `igdb_related`: `remakes`, `remasters` und umgekehrt),
  z. B. auf „Ark: Survival Ascended“ → „Ark: Survival Evolved · Original“ mit
  „Gespielt“/„Merken“, oder „Als Original unterordnen“, wenn es schon als eigene
  Kachel da ist. „Haupteintrag“ tauscht, welche Fassung die Kachel ist. Kachel:
  „+ Original ✓“; Profil/KI: „inkl. Original: „Ark: Survival Evolved“ (gespielt, 7/10)“.
- **Eigene Kategorie** – Auf der Werkseite („Persönliches“ → „Kategorie in deiner
  Bibliothek“) lässt sich festlegen, wo ein Werk einsortiert ist, z. B. ein Anime-Film oder
  eine als „Serie“ gefundene Anime-Serie unter „Anime“ (`entry.category`, `shelfType`).
  Bibliothek, Kategorie-Seiten, Status-Abschnitte, Profil und Statistik nutzen diese
  Einordnung; was das Werk eigentlich ist (Film, Serie …), bleibt – Kopfzeile: „unter
  Anime einsortiert“.
- **Zurück zu den Sammlungen** – Tierlisten, Rankings und Stapel haben oben „← Sammlungen“
  (mit der alten Scroll-Position).
- **Manga- & Light-Novel-Reihen** (z. B. Tokyo Ghoul + Tokyo Ghoul:re, Classroom of
  the Elite + Year 2/3) – Auf der Seite eines Manga bzw. einer Light Novel erscheint
  „Mangareihe / Light-Novel-Reihe zusammenstellen“, wenn AniList Vorgänger,
  Fortsetzungen, Nebengeschichten oder Ableger derselben Art kennt
  (`lib/mangaSeries.ts`: erst zum ersten Teil zurück, dann alle Fortsetzungen).
  Hauptteile sind vorausgewählt, Ableger optional; die Reihe wird ein Eintrag, jeder
  Teil behält Status, Fortschritt (Band/Kapitel) und Bewertung. In der Reihe:
  „Von AniList ergänzen“ und „Hinzufügen“ (sucht in Manga & LN). Auf den
  Kategorie-Seiten Manga, Light Novels, Web Novels, Comics: „Eigene …reihe“.
  Kachel „1/2 Teile“, Abzeichen „Mangareihe“, Profil/KI „Mangareihe“.
- **Buchreihen** (z. B. Harry Potter, Percy Jackson) – Die Suche (Alle/Bücher) findet
  Reihen über Wikidata („Teil der Serie“ + Bandnummer; `src/lib/api/bookseries.ts`), Cover
  und Werk-ID kommen von Open Library (passend zu Büchern aus der normalen Suche). Karte
  „Buchreihe · 7 Bände · J. K. Rowling · 2 Zusatzbände optional“; „Auswählen …“ hat die
  Hauptbände vorausgewählt, Zusatzbände (z. B. „Cursed Child“, Vorgeschichte) optional.
  Ergebnis: eine Reihe (`bookseries_Q…`) mit „Teile der Reihe“ und „Zusatzbände“ – jedes
  Buch mit eigenem Status und eigenen Sternen, Kachel „7/7 Bücher ✓“, Durchschnitt per
  Schalter möglich. „Aus der Reihe wählen“ nimmt später weitere Bände dazu; „Eigene
  Buchreihe“ auf der Bücher-Seite für Reihen, die Wikidata nicht kennt. Gemeinsame
  Titelanfänge werden gekürzt („1. der Stein der Weisen“).
- **Direkt als abgeschlossen** – Werkseiten von Titeln, die noch nicht in der Bibliothek
  sind, haben neben „Als geplant merken“ und „Direkt aktiv“ den Knopf „Schon gesehen /
  gelesen / gespielt“. Wer etwas als abgeschlossen hinzufügt (dieser Knopf, „Kenne ich“
  in der Suche, Reihen-Übernahmen), bekommt alle erschienenen Folgen im eigenen Umfang
  abgehakt – auch wenn die Folgenliste erst danach geladen wird (`seenAllPending`).
  Später neu erscheinende Folgen bleiben offen. Bücher/Manga: Fortschritt bis zum Ende.
- **Bewertung oben antippen** – Auf der Werkseite ist „★ 8/10“ neben dem Status antippbar
  (ohne Bewertung: „☆ Bewerten“) und springt direkt zu „Meine Bewertung“ mit den
  Sternen – auch aus anderen Tabs heraus; praktisch vor allem am Handy.
- **Stöbern ohne Suchbegriff** – Wählt man oben eine Kategorie (oder „Mehr →“ in „Alle“),
  zeigt die Suche eine lange Liste, die beim Scrollen automatisch weiterlädt (bis etwa
  1000 Titel; `src/lib/browse.ts`, `BrowseGrid`): Anime & Manga/LN über AniList
  (Beliebteste / Gerade angesagt / Bestbewertet), Serien & Filme über TMDB (Server-Dienst
  `tmdb_discover`: Beliebteste / Läuft gerade / Bestbewertet), Spiele über IGDB
  (`igdb_browse`: Meistgespielt / Bestbewertet), Visual Novels (VNDB) und Bücher (Open
  Library). Was schon in der Bibliothek ist, trägt „✓ In Bibliothek“ (auch in den
  Reihen unter „Alle“) und lässt sich ausblenden; jede Kachel zeigt ihre Platzierung.
  „Alle“ hat jetzt auch die Reihe „Meistgelesene Romane“. Geladene Seiten bleiben für die
  Sitzung erhalten – „Zurück“ landet wieder an derselben Stelle.
- **Nach Erscheinungsjahr filtern** – Unter den Kategorien der Suche sitzt
  „📅 Erscheinungsjahr“ (`YearFilter`, `src/lib/years.ts`): Schnellauswahl (dieses/letztes
  Jahr, 2020er … 80er, Älter) oder eigener Zeitraum „von – bis“ (nur „von“ = ab, nur
  „bis“ = bis); bei einem einzelnen Jahr blättern ‹ › ein Jahr weiter. Der Filter steht in
  der Adresse (`?jahr=2015`, `?jahr=2010-2019`, `?jahr=-1979`).
  - *Stöbern* (Kategorie ohne Suchbegriff): Die Quellen filtern selbst – AniList über
    `startDate`, TMDB über `primary_release_date` / `first_air_date`, IGDB über
    `first_release_date` (Server-Dienste `tmdb_discover`, `igdb_browse` mit `from`/`to`),
    VNDB über `released`, Open Library über `first_publish_year`. „Anime aus 2015“ zeigt so
    die beliebtesten Anime dieses Jahrgangs; „Bestbewertet“ verlangt dann weniger Stimmen,
    „Läuft gerade“ fällt weg. In „Alle“ gibt es je Kategorie eine Reihe („Filme aus 2015“).
  - *Mit Suchbegriff*: AniList und IGDB suchen direkt im Zeitraum, alle übrigen Treffer
    werden nach Jahr gefiltert (ohne Jahresangabe fällt raus; ein Hinweis nennt, wie viele
    ausgeblendet sind, „alle zeigen“ hebt den Filter auf). Film-, Spiele- und Buchreihen
    bleiben, wenn mindestens ein Teil aus dem Zeitraum ist.
  - *In der Bibliothek* und auf den Kategorie-Seiten gibt es denselben Filter (Zeile
    „Jahr“, `?jahr=` in der Adresse, mit „Ansicht speichern“ merkbar). Bei Reihen zählt
    jeder Teil – die Harry-Potter-Filmreihe (2001–2011) erscheint auch bei 2005.
- **Nach Genre filtern** (`GenreFilter`, `src/lib/genres.ts`) – Knopf „Genre“ neben dem
  Erscheinungsjahr; mehrere Genres heißt: das Werk muss alle haben. Zur Wahl steht, was es
  in der Kategorie gibt (Spiele: Rollenspiel, Shooter …; Anime/Manga: Isekai, Shounen …;
  Comics und Wikidata liefern keine Genres). In der Adresse als `?genre=action,komoedie`.
  - *Stöbern*: die Quellen filtern selbst (TMDB `with_genres`, bei Serien ohne passendes
    Genre – Horror, Thriller, Romantik … – über TMDB-Schlagworte; AniList Genres und
    Schlagworte; IGDB Genres und Themen; VNDB-Schlagworte; Themen der Open Library).
  - *Suche*: Genres werden über alle Quellen eines gebündelten Treffers erkannt („Comedy“,
    „Komödie“, „Fiction, humorous“); dafür holt die App mehr Treffer. Werke ohne
    Genreangabe werden ausgeblendet. Reihen zählen, wenn mindestens die Hälfte der Teile passt.
  - Die Genres in den Treffern stehen einheitlich auf Deutsch; gespeichert bleibt die
    Angabe der Quelle. Spiele bekommen zusätzlich die IGDB-Themen (Horror, Open World …).
- **Reihen: Alles | Nur Reihen | Ohne Reihen** – Umschalter neben den Filtern (Alle, Filme,
  Spiele, Bücher). „Nur Reihen“ sucht deutlich mehr Film-, Spiele- und Buchreihen
  (`?reihen=nur`), „Ohne Reihen“ blendet sie aus und wird gemerkt. Ohne Suchbegriff zeigt
  „Nur Filmreihen“ eine lange Liste zum Stöbern (`SeriesGrid`, Server-Dienst
  `tmdb_collection_browse`): Reihen der bekanntesten, angesagten oder bestbewerteten Filme,
  mit Jahr- und Genrefilter.
- **Bester Treffer** (`src/lib/searchRank.ts`) – Die Suche stellt den
  wahrscheinlichsten Treffer hervorgehoben nach oben, darunter „Weitere Werke im
  Universum“ (Film-, Spiele-, Buchreihen, Filmuniversen) und „Weitere Treffer“. Punkte:
  wie gut der Titel passt (genau 6, beginnt damit 4, enthält alle Wörter 2) plus
  Bekanntheit 0–5 aus der Quelle (`Work.fame`: AniList-Popularität, TMDB-Stimmen,
  TVmaze-„weight“, IGDB-Bewertungen); bei Gleichstand Bekanntheit, dann Art (Serie/Anime
  vor Filmreihe vor Film …), dann das ältere Werk. Angekündigtes zählt nicht als bekannt.
  Beispiele: „attack on titan“ → Anime (ganze Serie), „harry potter“ → Filmreihe,
  „frieren“ → Anime, „breaking bad“ → Serie, „john wick“ → Filmreihe. Gleiche Werke aus
  mehreren Quellen werden gebündelt (Anime bei TVmaze/AniList = Serie bei TMDB, gleicher
  Titel inkl. Alternativtiteln, Jahr ±1): ein Treffer mit „auch bei TMDB“ bzw.
  „TVmaze + TMDB“.
- **Spoilerschutz in der Suche** – Im Spoilerprofil „Standard“ (Voreinstellung) und
  „Streng“ zeigen spätere Teile einer Reihe zunächst nur Cover, Titel, Jahr und Art;
  „Beschreibung anzeigen“ deckt sie bewusst auf. Als späterer Teil gilt, was eindeutig
  benannt ist („Season 2“, „Part 2“, „Final Season“, „II“ …) oder später erschienen ist und
  mit dem Titel eines früheren Treffers beginnt („Attack on Titan: The Last Attack“). Im
  Profil „Streng“ ohne „Handlungsdetails zeigen“ sind alle Beschreibungen verdeckt,
  „Offen“ zeigt alles.
- **Status „Gelegentlich“** – für Serien wie Die Simpsons oder Family Guy, von denen man viele
  Folgen kennt, aber nicht mehr weiß welche. Statt Folgen abzuhaken gibt man unter
  „Fortschritt“ auf Wunsch eine grobe Zahl an (`approxSeen`, „ca. 250 Folgen“). Kein „Weiter
  bei Folge“, kein Fortschrittsbalken, keine Ankündigungen; eigener Filter und Abschnitt,
  Freigabe im Profil einzeln abschaltbar.
- **Abschnitte nach Status** – Bei „Nach Kategorie gruppieren“ öffnet der Knopf
  „Abschnitte nach Status“ ein Feld für **Aktiv, Warten, Pausiert, Geplant,
  Gelegentlich und Abgebrochen**: je Status
  „Aus / Zusammen / Je Kategorie“ und „Oben / Unten“ – also z. B. „Gerade aktiv“ und
  „Pausiert“ ganz oben, „Geplant · Anime“, „Geplant · Filme“ … ganz unten
  (`libraryPrefs.statusSections`, pro Gerät; das alte `activeTop` wird übernommen).
  Normal bleiben die Kategorien vollständig; mit „Nicht zusätzlich in ihrer Kategorie
  zeigen“ (`statusOnlyThere`) steht jedes Werk nur noch in seinem Status-Abschnitt.
  **Warten** („Warten auf Neues“) ist kein Status, sondern: eigener Wartegrund (z. B.
  „Warten auf Abschlussfilm“) oder alles Erschienene gesehen und eine neue Staffel ist
  angekündigt bzw. ein vorgemerktes Extra noch nicht verfügbar (`waitingReason` – gleich
  für Start „Warte auf neue Inhalte“, den Filter „Warten“ und den Abschnitt). Ist der
  Abschnitt an, steht Wartendes nur dort (nicht zusätzlich unter Aktiv/Pausiert …); die
  Cover-Ansicht zeigt darunter, worauf du wartest.
- **Einzelne Teile planen** – Auf der Werkseite (Fortschritt) hat jede noch offene
  Staffel den Knopf „Planen“ (`plannedSeasons`); komplett gesehene Staffeln fallen von
  selbst raus. „Geplant“ (Abschnitt, Status-Filter, Kategorie-Seiten) zeigt dann auch
  Werke, in denen nur ein Teil geplant ist: geplante Staffel, geplanter Film/Buch/Spiel
  einer Reihe (Status des Teils), eigenes Vorhaben oder „Staffel 3–8 will ich noch
  schauen“ beim Umfang. Kachel: „Staffel 4 geplant“, „„Dune: Part Three“ geplant“; Start
  → „Vorgenommen“, Profil und KI-Text („will noch Staffel 4 schauen“). Abschaltbar im
  Feld „Abschnitte nach Status“ bzw. beim Filter „Geplant“ (`libraryPrefs.plannedParts`).
  In der Cover-Ansicht steht unter „Geplant“ bei solchen Werken, was geplant ist.
- **Status für angehängte Extras** – Filme, OVAs oder eingehängte Serien unter
  „Filme, OVAs & Specials“ (z. B. „The Terminal List: Dark Wolf“ unter The Terminal
  List, „Neagley“ unter Reacher) haben ein Status-Feld: Noch offen / Geplant / Gesehen.
  Gespeichert wird beim Eintrag der Hauptserie (`plannedExtras`, gesehen über
  `episodesSeen`) – das Extra bekommt keine eigene Kachel, die Hauptserie steht dann auch
  unter „Geplant“ („„Dark Wolf“ geplant“). Die Werkseite des Extras zeigt statt „Als
  geplant merken / Direkt aktiv“ dieselben Knöpfe für den Status in der Serie und eine
  Bewertung (`extraRatings`). Beim Anhängen wird ein eigener Status „geplant“
  übernommen; beim Lösen wird Geplantes wieder ein eigener Eintrag „geplant“.
- **Verknüpftes finden** – Die Suche in der Bibliothek (und auf den Kategorie-Seiten)
  findet auch, was an einem Eintrag hängt: Ableger und Teile einer Reihe, angehängte
  Extras und per „Verknüpfen“ verbundene Werke ohne eigenen Eintrag (nur Universen bis
  15 Werke, damit KI-Universen nicht alles fluten). „Neagley“ zeigt Reacher mit dem
  Hinweis „Enthält „Neagley““, „Saul“ zeigt Breaking Bad mit „Verknüpft mit „Better
  Call Saul““ (`filterRows` → `Row.via`). Auf der Suchseite steht bei solchen Treffern
  „Bei dir unter „Reacher““ (Link zur Hauptserie).
- **Bewertung als Durchschnitt** – Schalter „Aus Einzelbewertungen berechnen (Ø)“ unter
  „Meine Bewertung“ (Serien/Anime mit mehreren Staffeln, Film- und Spielereihen): Die
  Gesamtbewertung ist dann der Durchschnitt der Staffel- bzw. Film-Bewertungen
  (`ratingAuto`, eine Nachkommastelle) und zieht bei jeder Änderung automatisch nach.
  Ausschalten stellt die eigene Bewertung wieder her (`ratingManual`). Kachel/Profil:
  „★ 8,3 Ø“, KI-Text: „8,3/10 (Durchschnitt meiner Einzelbewertungen)“.
- **Einzelbewertungen in Serien** – Neben der Gesamtbewertung lassen sich Staffeln und
  zugeordnete OVAs/Filme einzeln bewerten (`entry.seasonRatings`, `entry.extraRatings`):
  im Überblick im Kasten „Einzelbewertungen“ (mit „Ø Staffeln“), im Fortschritt rechts
  in jeder Staffel-Kopfzeile und in der Karte „Filme, OVAs & Specials“. Profil/KI:
  „Einzelbewertungen: Staffel 1: 8,5/10, … · OVA „No Regrets“: 8/10“; „Auf einen Blick“
  und „Details“ im Profil zeigen sie ebenfalls. Ableger und Filme einer Filmreihe haben
  wie bisher ihre eigenen Sterne.
- **Zurück an dieselbe Stelle** – Jede Werkseite hat oben „← Bibliothek“ (bzw. „← Filme“,
  „← Suche“, „← Start“ – je nachdem, woher man kam). Beim Zurückgehen (Knopf oder
  Browser-Zurück) stellt die App die Scroll-Position der vorigen Seite wieder her
  (`Layout`, Positionen je Verlaufseintrag) und lässt das zuletzt geöffnete Werk kurz
  aufleuchten. Neue Seitenaufrufe beginnen wie gewohnt oben.
- **Alle Hinweise sehen** – Kacheln zeigen höchstens zwei Hinweise; „+n“ (oder „…“,
  wenn ein Text gekürzt ist) öffnet ein kleines Fenster mit allen Hinweisen samt
  Erklärung (Umfang, Extras, Ableger, Wartegrund, Vorhaben …). Die Werkseite hat
  dafür den Kasten „Auf einen Blick“; im Profil (für Freunde) öffnet „Details“
  dasselbe Fenster – dort sieht man die Erklärungen auch auf dem Handy.
- **Eigener Wartegrund & Vorhaben** – Auf der Werkseite („Persönliches“): „Warten auf …“
  mit Schnellknöpfen je Art (z. B. „Staffel 2 angekündigt“, „Nächster Band
  angekündigt“) und optionalem Monat „Soll erscheinen“ (`waitUntil`). Die Kachel zeigt
  den Text selbst („Staffel 2 angekündigt · Apr. 2027“, nach dem Termin „fällig“), die
  Startseite unter „Warte auf neue Inhalte“ (nach Termin sortiert), Profil/KI als
  „wartet auf: …“. „Vorhaben“ (`planNote`, z. B. „will noch die alternative Route
  schauen“) steht als erstes Kachel-Schild, auf der Startseite unter „Vorgenommen“
  und im Profil. Gedacht für Fälle, die die Quellen (noch) nicht kennen.
- **OVAs in einzelne Folgen** – Hängt an einer Anime-Serie eine OVA/ein Special mit
  mehreren Folgen (z. B. „Attack on Titan: Lost Girls“), teilt die App sie beim
  Öffnen des Fortschritts einmalig in einzelne Zeilen auf: „OVA 1/3 Wall Sina,
  Goodbye: Part 1“ … mit Erscheinungsdatum (Titel von Kitsu über die
  MyAnimeList-Nummer, notfalls Jikan). Gesehen bleibt gesehen. In der Karte „Filme,
  OVAs & Specials“: „In Folgen aufteilen“ bzw. „Als eine Zeile“ (dann nicht erneut
  automatisch). Jede OVA-/Film-Zeile hat rechts eine Staffel-Auswahl – so lässt sich
  einzeln verschieben, wenn man etwas zu einem anderen Zeitpunkt geschaut hat.
- **Doppel-Editionen als ein Spiel** (Pokémon Schwarz / Weiß, Inazuma Eleven 2:
  Firestorm / Blizzard) – Die Spiel-Seite („Editionen & Neuauflagen“) schlägt über
  IGDB gleichzeitig erschienene, ähnlich benannte Spiele derselben Reihe vor
  (Server-Dienst `igdb_editions`, inkl. deutscher Titel aus den IGDB-Alternativnamen).
  „Zu einem Spiel zusammenfassen“ bietet den gemeinsamen Namen deutsch und englisch
  an („Pokémon Schwarz / Weiß“ / „Pokémon Black / White Version“). Es bleibt **ein**
  Eintrag mit einem Status und einer Bewertung; die Editionen stehen in
  `work.editions`, „Trennen“ macht wieder eigene Spiele daraus. Stand die andere
  Edition schon einzeln in der Bibliothek, kommt sie in den Papierkorb (Bewertung
  wird übernommen, falls das Hauptspiel noch keine hat). Manuell: „Hinzufügen →
  Andere Edition“.
- **Spielesuche**: zusätzlich zur IGDB-Suche werden exakte Titel (zuerst) und Zahlen
  als Wörter gesucht – „Inazuma 11“ findet „Inazuma Eleven“ (DS, 2008). Hauptspiele
  (auch Remakes, Remaster, Ports) werden eigens gesucht und stehen vor Erweiterungen;
  DLCs, Pakete und Skins rutschen ans Ende („batman“ zeigt Arkham Knight statt nur Skins).
- **Spielereihen** (z. B. FIFA / EA Sports FC) – Die Suche (Alle/Spiele) findet
  Reihen über IGDB-„Collections“/„Franchises“ (Server-Dienst `igdb_series`) und
  zeigt eine Karte „Spielereihe · 38 Hauptspiele · 1993–2022“ (Ports, DLCs und
  Bundles sind herausgefiltert). „Als Reihe aufnehmen …“: mehrere Reihen
  zusammenlegen (bekannte Nachfolger wie FIFA → EA Sports FC werden vorgeschlagen,
  weitere per Suche), Name frei wählbar, Status „Merken / Spiele ich / Kenne ich“.
  Die Reihe ist **ein** Eintrag mit eigenem Status und eigener Bewertung; welche
  Teile man gespielt hat, kann man optional ankreuzen (auch später über „Teile
  auswählen“) und einzeln bewerten. Kachel: „3 Teile gespielt“; Profil/KI: „ganze
  Spielereihe als ein Eintrag“. „Eigene Spielereihe“ auf der Spiele-Seite für Reihen,
  die IGDB nicht kennt.
- **Titel Deutsch / Englisch** – Unter der Überschrift jeder Werkseite stehen die
  bekannten Titel als Chips („DE Selbst ist die Braut“ · „EN The Proposal“) plus
  „Eigener“ für einen frei gewählten Titel. Die Titel holt der Server-Dienst
  `tmdb_titles` (Filme, Serien, Filmreihen; „… Collection“ wird zu „… Filmreihe“).
  **Einstellungen → Titel & Sprache** stellt die ganze Bibliothek auf Deutsch oder
  Englisch um (`profile.titleLang`, wird mitsynchronisiert); neu Hinzugefügtes folgt
  automatisch, auch bei nicht-englischen Originalen („Ziemlich beste Freunde“ →
  „The Intouchables“). Selbst gewählte Titel (`titleChosen`) bleiben bei jedem
  Umschalten und jeder Aktualisierung stehen. Die Suche zeigt „auch „The Proposal““
  und erkennt Werke in der Bibliothek auch unter dem anderen Titel.
- **Kategorie-Seiten** – „Nur Anime →“ (bzw. Filme, Serien, Bücher, Manga …)
  öffnet `/bibliothek/<kategorie>`: Kopf mit Cover-Collage und Kennzahlen
  (Anzahl, Ø Bewertung, abgeschlossen/aktiv/geplant, Favoriten), Suche,
  Status-, Bewertungs- und Genre-Filter, große Cover-Galerie oder Karten,
  „← Bibliothek“ zurück.
- **Anime als ganze Serie** – AniList und MyAnimeList führen jede Staffel als
  eigenes Werk. Die Suche fasst Staffeln einer Reihe („Season 2“, „Final Season“,
  „II“, „… Arc“) zu einem Treffer **„Ganze Serie“** zusammen; die Einzelstaffeln
  sind aufklappbar. Beim Übernehmen kommen alle Staffeln mit Folgen in ein Werk
  (von TVmaze mit Folgentiteln und Terminen, sonst aus der Fortsetzungskette von
  AniList). Echte Ableger (Naruto Shippuden, Dragon Ball Z) bleiben eigene Treffer.
  Ein Anime, der nur als einzelne Staffel gespeichert ist, lässt sich auf der
  Werkseite mit „Alle Staffeln laden“ erweitern – gesehene Folgen bleiben gesehen.
- **Filme, OVAs & Specials in der Serie** – einen Film, eine OVA oder ein Special
  einer Serie zuordnen („nach Staffel 5“): Er steht dort wie eine längere Folge und
  wird mit abgehakt (z. B. El Camino bei Breaking Bad, der Peaky-Blinders-Film).
  Geht von der Filmseite („Zu einer Serie hinzufügen“) oder von der Serie aus. Bei
  Anime schlägt AniList passende OVAs, Specials und Filme vor; Filme, die schon
  einzeln in der Bibliothek stehen (El Camino), werden zum Zuordnen angeboten.
  Specials, die die Quelle (TVmaze) selbst führt, stehen in der Staffel – bei Anime
  zählen sie standardmäßig mit, bei Serien auf Wunsch. In der Bibliothek zeigt die
  Kachel „+ Film ✓“ bzw. „+ 8 OVAs & Specials ✓“.
- **Vormerken** – ein Film oder eine OVA, die schon erschienen, aber bei dir noch
  nicht verfügbar ist (z. B. noch nicht in Deutschland), lässt sich vormerken: Sie
  steht in der Serie („noch nicht verfügbar“), zählt aber nicht mit, bis du sie
  abhakst. Kachel: „Film vorgemerkt“, Startseite: „Warte auf neue Inhalte“.
- **Ableger-Serien** – eigenständige Spin-offs (z. B. „The Honor at Magic High
  School“) schlägt AniList separat vor („Kenne ich“ / „Merken“). Sie behalten
  eigenen Status, Fortschritt und Bewertung, stehen in der Bibliothek aber **unter**
  der Hauptserie statt als eigene Kachel (Kachel: „+ Ableger ✓“, Karte „Ableger“
  unter Fortschritt). Schon vorhandene, verknüpfte Einträge lassen sich dort mit
  „Unterordnen“ einsortieren; „Eigenständig“ macht es rückgängig. Im Profil und
  KI-Text steht der Ableger in der Zeile der Hauptserie.
- **Mehrteilige Extras & Zeitlinien** – Reihen aus mehreren Teilen (z. B. Code
  Geass: Akito the Exiled, 5 Teile) schlägt AniList als ein Bündel vor: ein Klick
  hängt alle Teile der Reihe nach ein, in der Liste ist es eine Zeile. Neuerzählungen
  und andere Fassungen (AniList „ALTERNATIVE“, z. B. Code Geass I–III → Re;surrection
  → Rozé) stehen unter „Andere Fassungen & Zeitlinien“ und landen als Gruppe
  „Alternative Zeitlinie“ unter der Hauptserie – jeder Teil mit eigenem Status.
  Gruppen-Überschriften sind frei wählbar („Andere Route“ für Fate/stay night …).
  Staffeln mit „R2“-Zusatz werden ebenfalls gebündelt; kleine Specials (Picture
  Dramas, DVD-Extras) sind eingeklappt.
- **Seitenleiste einklappen** – Knopf neben „Medienradar“ oder ⌘B / Strg+B; die
  Einstellung bleibt pro Gerät gespeichert.
- **Was gehört dazu?** – auf jeder Werkseite: das gespeicherte Universum mit allen
  Werken, bei Anime/Manga die Verknüpfungen von AniList (Fortsetzung, Ableger,
  Vorlage …), sonst per KI zusammenstellen – oder ohne KI mit „Verknüpfen“ selbst
  festlegen (z. B. The Terminal List ↔ Dark Wolf).
- **Persönlicher Umfang** – bei Serien wählst du, welche Staffeln zu deiner
  Bibliothek gehören (z. B. Arrow nur Staffel 1–2). Fortschritt, „Weiter bei
  Folge“, Radar und Profil beziehen sich dann nur darauf. Für die übrigen Staffeln
  sagst du, was los ist: „bewusst ausgelassen“ (Kachel: „Nur Staffel 1–2“) oder
  „will ich noch schauen“ (Kachel: „Staffel 2 geplant“ – neue Staffeln fallen
  automatisch darunter). So steht es auch im geteilten Profil und im KI-Text.
- **Angekündigte Staffeln** – eine Staffel, von der noch keine Folge lief (bei
  TVmaze oft ein „TBA“-Platzhalter), ist kein Teil der Umfang-Entscheidung: Sie
  steht als „Staffel 3 angekündigt“ auf Kachel, Werkseite, Startseite („Warte auf
  neue Inhalte“) und im Profil und gehört automatisch dazu, sobald sie startet.
  Fortschritt und „Weiter bei Folge“ zählen nur Erschienenes.
- **Ziele & Checkliste** – eigene Ziele je Werk (ideal für Spiele wie Minecraft):
  Punkte einzeln anlegen oder eine Liste einfügen; eingerückte Zeilen werden
  Unterpunkte, „(optional)“ und Kästchen werden erkannt.
- **Release-Radar** – erkennt neue Folgen, Terminverschiebungen, Statuswechsel.
- **Nachrichten** – RSS-Feeds (GameStar, FILMSTARTS, Anime2You, erweiterbar),
  abgeglichen mit deinen News-Abos; optional KI-Zusammenfassung mit
  Fehltreffer-Erkennung.
- **Figuren und Personen in Sammlungen** (`src/lib/api/figures.ts`, Server-Funktion `figuren`) –
  Figuren aus Filmen, Serien, Spielen, Anime, Manga und Visual Novels, auf zwei Wegen:
  - *Nach Namen* („Walter White“, „Joker“): Wikidata kennt die Figur und ihre Werke, das Bild
    kommt aus der Besetzung bei TVmaze (Figurenbild) oder TMDB (Darsteller). Mehrere Darsteller
    ergeben eigene Treffer („Joker (Heath Ledger)“). Dazu IGDB, AniList, MyAnimeList und VNDB.
  - *Alle eines Werks*: Werk antippen → Figurenliste mit Filter, „Wichtigste 20“ und „Alle
    hinzufügen“ (`castOf`; Filmreihen fassen die Teile zusammen). Animationsfilme zeigen das
    Cover statt des Fotos der Stimme. Für Bücher und Comics gibt es keine Figurenlisten.
  - Personen (Schauspiel, Regie …) kommen zusätzlich von TMDB.
- **KI-Empfehlungen** – auf Basis ausgewählter Werke, Charaktere und eines
  Wunsches; Vorschläge werden in den Katalogquellen nachgeschlagen.
- **Sammlungen** – Tierlisten, Rankings (beide per Drag-and-drop), Stacks mit
  Covern und Charakterbildern. Sichtbarkeit je Sammlung: *Privat*, *Nur Freunde*
  (im Profil für bestätigte Freunde, ohne Link), *Per Link* (eigener Link) oder
  *Öffentlich* (eigener Link und im Profil für alle). Links sind widerrufbar,
  geteilte Sammlungen kopierbar.
- **Einträge einer Sammlung ändern** (`CollectionItemEditor.tsx`) – der Stift am Eintrag ändert
  Name, Text darunter („Batman Begins“ → „gesamte Batman-Trilogie“) und eine Begründung, in
  Tierlisten auch die Stufe. Bei Figuren schlägt das Fenster passende Werke aus der eigenen
  Bibliothek vor (Reihe des Werks, ähnlich benannte wie „Persona 5 Royal“). Die Angaben aus der
  Suche bleiben in `original`: zum Zurücksetzen und damit die Suche den Eintrag als „Drin“
  erkennt. Begründungen stehen im Ranking und Stack beim Eintrag, bei Tierlisten darunter; auch
  in geteilten Sammlungen. Beschreibung und Begründung wachsen mit dem Text (`AutoTextarea`).
- **Lieblinge** (`src/lib/badges.ts`, Seite `#/lieblinge`) – selbst vergebene Abzeichen fürs
  Profil: Vorlagen („Lieblingswerk überhaupt“, je Kategorie, „Lieblingscharakter“, „Lieblingsgenre“,
  „Lieblingszitat“, „Geheimtipp“ …) und eigene mit Titel, Symbol und Farbe. Ein Abzeichen hat 1–5
  Einträge (Werk, Figur, Person, Genre oder freier Text mit Werk dazu), je mit Text darunter und
  „Warum?“. Auswahl über `ItemPicker.tsx` (auch Sammlungen nutzen es): eigene Bibliothek und Figuren
  aus den Sammlungen zuerst. Ordnen per Ziehen oder ←/→.
  - *Werkseite*: Knopf „Abzeichen“ (`BadgeGive.tsx`) – geben, ersetzen, dazu, abnehmen. Das Symbol
    steht als Sticker neben dem Titel in der Bibliothek, im Profil auch bei den Werken.
  - *Sichtbarkeit* (`profile.badgesVisibility`): Nur Freunde (Standard), Freunde und Link, Nur ich;
    einzelne ausblendbar. Im Profil ganz oben; im Profil-Text („## Lieblinge“) nur, was sichtbar ist,
    in „Alles für meine KI“ immer. Empfehlungen schlagen Lieblinge zuerst vor.
  - Gespeichert in `profile.badges` (synchronisiert); Rückgängig dreht nur die Abzeichen zurück.
- **Universen** – ein Universum eingeben (oder ein beliebtes wählen); die KI stellt
  Werke und Reihenfolgen zusammen (Veröffentlichung, Chronologie, Einstieg). Jeder
  Titel wird danach in den Katalogquellen nachgeschlagen; nicht Gefundenes bleibt
  als „ungeprüft“ markiert. Fehlende Werke lassen sich aus den Quellen
  ergänzen, falsche entfernen, und das Universum neu zusammenstellen.
- **Gastmodus** – neue Besucher starten mit leerer Bibliothek und können alles
  ohne Konto ausprobieren; beim ersten Anmelden werden die Daten übernommen.
- **Freunde** – jeder legt einen Nutzernamen fest (z. B. `@quentin_k`) und fragt
  Freunde per Nutzername an; angenommen wird mit einem Klick. Danach sehen beide
  das Profil des anderen: Bibliothek mit Bewertungen und Sammlungen, filter- und
  sortierbar, mit Markierung „auch bei dir“. Offene Anfragen zeigt ein Zähler in
  der Navigation und ein Hinweis auf der Startseite. Nutzernamen lassen sich
  nicht durchsuchen – man muss den genauen Namen kennen. Ohne Konto geht es
  weiterhin über einen Profil-Link.
- **Neues von Freunden** (`src/lib/friendActivity.ts`, `FriendActivity`) – Auf der
  Freunde-Seite und (kurz) auf der Startseite: „Max hat „Frieren“ abgeschlossen ★ 9“,
  „spielt gerade …“, „hat … vorgemerkt“, „ist bei … weiter – S2E05“. Grundlage ist nur,
  was der Freund ohnehin teilt; dafür trägt das Profil für Freunde je Werk Tagesdaten
  (`act`: Statuswechsel, Bewertung, Fortschritt – Einträge merken sich `statusAt`/`ratedAt`).
  Im Profil-Link stehen diese Daten nicht. Viel Gleiches an einem Tag (eine ganze Liste
  nachgetragen) wird zu „hat 37 Werke vorgemerkt“ zusammengefasst. Erscheint, sobald der
  Freund die App in dieser Version geöffnet hat; Link-Freunde haben keinen Verlauf.
- **Fortschritt direkt auf der Startseite** (`src/lib/quickProgress.ts`) – Die Karten
  unter „Gerade aktiv“ sagen ausgeschrieben, wo du stehst, und haben einen Knopf für den
  nächsten Schritt: „S1 · 6 von 12 Folgen“ + „+1 Folge“, „2 von 3 Meilensteinen · Als
  Nächstes: Skellige erreicht“ + „✓ Erreicht“, „Band 12“ + „+1 Band“ (Seiten in Zehnern),
  Routen + „✓ Route geschafft“; ist alles geschafft, „✓ Abschließen“. Jeder Schritt lässt
  sich rückgängig machen.
- **Routen einzeln abhaken** (`RoutesEditor`) – Bei Visual Novels und Spielen (Tab
  „Fortschritt“): Routen eintragen (mehrere mit Komma: „Fate, Unlimited Blade Works,
  Heaven's Feel“), einzeln abhaken, Reihenfolge mit ↑. Die erste offene Route gilt als
  „Als Nächstes“: „Fate ✓ · Unlimited Blade Works als Nächstes · Heaven's Feel offen“. Das
  Werk bleibt ein Eintrag. Universen zählen eine Station als erledigt, wenn alle Routen
  geschafft sind, und zeigen „Routen 1/3“ am Pfad.
- **KI-Assistent** (`AssistantChat`, `src/lib/assistant.ts`) – Knopf „KI“ unten rechts
  (am Handy über der Leiste, öffnet bildschirmfüllend; die Seite dahinter ist solange
  gesperrt und das Fenster folgt der Tastatur: `src/lib/mobilePanel.ts`). Per Satz oder Sprache eintragen:
  „Oppenheimer gesehen, 8,5“, „Ich habe gesehen: Inception, Tenet und alle
  John-Wick-Filme“, „Attack on Titan Staffel 4 gibt eine 9“ – oder Fragen zur Bibliothek.
  - *Verstehen*: Groq über die `ai`-Funktion (JSON); Aktionen mit Status, Bewertung in
    halben Punkten, Bewertungstext, Daten, Favorit, Staffeln, Wartegrund, Vorhaben, Tags,
    Seite/Band, ganzer Filmreihe. Lange Listen (bis 20 000 Zeichen) werden in Abschnitte
    geteilt; ist Groq kurz ausgelastet, wartet die App und macht weiter.
  - *Finden* (`lookupBest`): in der Bibliothek, sonst in den echten Quellen. „Sicher“ ist ein
    Treffer, wenn der Titel (auch deutsch/englisch) passt und es kein ähnlich bekanntes
    gleichnamiges Werk gibt, oder wenn nur ein bekanntes Werk so beginnt („Der Marsianer“ →
    „… Rettet Mark Watney“). Schreibweisen werden angeglichen (`titleKey`: „GTA V“, „Der
    Pate – Teil II“ = „Der Pate 2“, ’ und &, Akzente). Sonst nennt die Karte den Grund und
    fragt („Dune (2021) / Der Wüstenplanet (1984)“). Nicht Gefundenes bietet „Selbst
    suchen“ an, bei nicht erreichbarer Quelle „Noch einmal“. Spiele werden nacheinander
    gesucht (IGDB erlaubt nur wenige Anfragen pro Sekunde).
  - *Eintragen*: normalerweise je Werk bestätigen oder „Alle übernehmen“. Mit dem Schalter
    **Direkt eintragen** kommt Sicheres sofort in die Bibliothek („ohne Angabe als
    Abgeschlossen/Geplant“), nur Unklares wird nachgefragt
    („Bei 3 unklaren den ersten Vorschlag nehmen“ erledigt das auf einmal). Jede Eintragung und alle einer
    Nachricht lassen sich zurücknehmen. Ein Abschlussdatum setzt der Assistent nur, wenn
    genannt oder wenn das Werk gerade aktiv war.
  - *Sprache* (`src/lib/voice.ts`, Server-Funktion `speech`): Mikrofon-Knopf, Aufnahme bis
    5 Minuten, Umwandlung mit Whisper über Groq (kostenloses Kontingent, gleicher
    Schlüssel). Im Direkt-Modus wird sofort verarbeitet, sonst steht der Text erst zum
    Prüfen im Feld. Die Aufnahme wird nur durchgereicht, nicht gespeichert.
  - Braucht ein Konto; Tageslimit 40 KI-Anfragen je Konto (eine Aufnahme = 1, jeder
    Listen-Abschnitt = 1).
- **Importieren** (`src/pages/ImportPage.tsx`, erreichbar über die Bibliothek und
  Einstellungen → Import & Export) – eigene Listen und Daten anderer Dienste übernehmen:
  - *Lesen* (`importFiles.ts`, `importParse.ts`, alles im Browser, ohne KI): eingefügter Text,
    Markdown, PDF, Word, Excel, CSV, HTML, JSON, XML, ZIP/GZ. Erkennt Überschriften
    („Filme“, „Geplant“), Jahre, Bewertungen (8/10, ★★★★, 85 von 100), Häkchen, Status,
    Staffeln, Folgen, Daten. Fertige Formate: IMDb, Letterboxd, MyAnimeList (auch
    Kitsu/Anime-Planet), AniList (per Nutzername), Trakt, Goodreads, StoryGraph, Backloggd
    (über die Erweiterung „Backloggd Plus“), HowLongToBeat, Grouvee, Simkl, TMDB, Netflix,
    TV Time. Anleitungen je Anbieter: `importGuides.ts`. Beispieldateien: `dev/import-beispiele`.
  - *Finden* (`importResolve.ts`, Server-Funktion `import-lookup`): über die Nummern der
    Anbieter und Sammelabfragen (1000 Filme in Sekunden, Serien etwa zwei je Sekunde).
    Staffeln eines Anime werden über AniList zu einer Serie gebündelt – mit Folgen, Bewertung
    und Umfang je Staffel. Unklares wird gezeigt und nie stillschweigend eingetragen.
  - *KI nur auf Wunsch*: Fließtext lesen (etwa eine Anfrage je 600 Zeichen) oder unklare Titel
    zuordnen (50 je Anfrage); das Ergebnis steht zum Gegenprüfen in einem eigenen Abschnitt.
  - *Eintragen* (`importRun.ts`): in einem Rutsch, ein Rückgängig-Schritt, Vorhandenes wird
    höchstens ergänzt. Folgenlisten der Serien laden danach langsam im Hintergrund (auch nach
    einem Neustart). Jeder Import lässt sich später unter Einstellungen zurücknehmen. Importe
    erscheinen nicht unter „Neues von Freunden“.
- **Speicher** (`src/lib/storage.ts`) – Ab etwa 1,5 Millionen Zeichen wird die Bibliothek im
  Browser gepackt abgelegt (rund ein Zehntel der Größe).
- **Alles für meine KI** (`src/lib/aiExport.ts`, unter „Mein Profil“) – Die ganze
  Bibliothek als Text zum Einfügen in ChatGPT, Claude oder Gemini – nur für dich,
  unabhängig von den Freigaben, wird nirgends hochgeladen. Je Werk: Status, Bewertung,
  Zeitraum, Bewertungstext, Wartegrund, Vorhaben, Umfang, Fortschritt je Staffel
  („Staffel 2: 3 von 10 Folgen gesehen (offen: Folge 4–10)“, Staffelbewertung),
  angehängte Filme/OVAs (gesehen, geplant, bewertet), Teile und Ableger mit eigenem
  Stand, Seite/Band, Routen, Meilensteine, Abschlussziel mit Checkliste,
  Wiedereinstieg, Spoiler-Wissensstand, bewusst weggelassene Filme, Tags; dazu alle
  Sammlungen. Private Notizen und Tagebuch nur per Schalter. Texte werden nicht gekürzt.
  Sammlungen schreibt `src/lib/collectionText.ts` für beide KI-Texte gleich: ganze Beschreibung,
  Text unter dem Eintrag und Begründung; hier zusätzlich, was noch nicht eingeordnet ist.
- **Profil-Text für KI** (geteilt, „Text-Link kopieren“ / „Als Text kopieren“) – nur das
  Freigegebene; der Link bleibt von selbst aktuell. Er enthält auch Start-/Abschlussdatum (wenn
  freigegeben) und bei freigegebenen Details die Teile einer Reihe mit Status und
  Bewertung, Routen, Meilensteine und das Abschlussziel mit Checkliste; das
  Detailfenster im Profil zeigt Routen, Meilensteine und Ziel ebenfalls.
- **Mein Profil** – zwei Schalter: *Für Freunde sichtbar* (Standard an) und
  *Zusätzlich per Link teilen*. Die Vorschau zeigt getrennt, was Freunde und was
  Link-Besucher sehen. Dazu eine **Textfassung für ChatGPT & Co.** (eigener Link
  oder „Als Text kopieren“). Außerdem:
  - *Details aller Werke zum Anklicken* (`profile.shareDetails`) – oder je Werk
    unter „Sichtbarkeit“ → „Details zum Anklicken freigeben“ (`visibility.details`).
    Dann öffnet ein Antippen im Profil ein Fenster mit Status, Bewertung,
    **Bewertungstext** (`entry.review`, Feld unter „Meine Bewertung“, max. 3000
    Zeichen), Start- und Abschlussdatum, Einzelbewertungen (Staffeln, OVAs),
    Teilen & Ablegern (Status, Bewertung, kurzer Bewertungstext), Tags, Wartegrund
    und Vorhaben. Ohne Freigabe ist die Kachel nicht anklickbar. Das Tagebuch bleibt
    privat (außer einzeln geteilte Einträge).
  - *Welche Werke dürfen andere sehen?* – Aktiv, Warten, Pausiert, Geplant,
    Abgeschlossen, Gelegentlich, Abgebrochen einzeln abschaltbar (`profile.shareStatuses`);
    Ausgeschaltetes fehlt im Profil ganz, auch bei den Teilen einer Reihe.
  - *Sammlungen im Profil*: Alle (einzelne per Antippen ausnehmen,
    `collection.profileHidden`), wie je Sammlung eingestellt (Standard) oder keine
    (`profile.collectionsMode`).
  - *Anordnung im Profil*: Abschnitte nach Status (Aktiv, Warten, Pausiert, Geplant,
    Abgebrochen – Aus / Zusammen / Je Kategorie, Oben / Unten, „nicht zusätzlich in
    der Kategorie“) wie in der Bibliothek. „Wie meine Bibliothek“ folgt der
    Bibliotheksansicht automatisch (`profileSectionsMode: 'bibliothek'`), „Eigene
    Anordnung“ mit „Von der Bibliothek übernehmen“ als Startpunkt
    (`profileSections`). Der Schnappschuss trägt `layout`; das Einstellfeld ist
    dasselbe wie in der Bibliothek (`components/StatusSectionsEditor.tsx`,
    `lib/statusSections.ts`).
  Die Karte „Besitz & Zugriff“ auf der Werkseite gibt es nicht mehr.
- **Handy** – unten fünf Knöpfe; „Mehr“ öffnet alle übrigen Bereiche (Freunde,
  Nachrichten, Radar, Universen, Profil …).
- **Große Bildschirme** – der Inhalt nutzt immer die ganze Breite neben der
  Seitenleiste (früher fest 1200 px links – auf 27/28-Zoll-Monitoren blieb fast die
  Hälfte leer). Die Reihen der Suche laden 34 Titel und zeigen, was in eine Zeile
  passt (bis 4K bis zum Rand); Sammlungen, Freunde und Stack-Einträge stehen in so
  vielen Spalten wie Platz ist (`.grid.tiles-auto`), Nachrichten nebeneinander
  (`.news-grid`), Statistik-Kacheln ab 1700 px in einer Reihe, die Werkseite ab
  1900 px dreispaltig (Infos · Persönliches · Weiteres), „Als Nächstes“ auf Start
  4 / 6 / 10 Karten je nach Breite. Werk-Karten
  (Bibliothek, Kategorien, Start) stehen in so vielen Spalten, wie Platz ist
  (`.grid.cards-auto`: 1 am Handy, 2 am Laptop, 3–4 am großen Monitor); auf der
  Startseite bekommt die linke Spalte ab 1400 px mehr Platz. Zwei- und dreispaltige
  Bereiche richten sich nach dem Platz neben der Seitenleiste (Container-Abfrage
  `container: main` auf `.main`), nicht nach der Fensterbreite – kleine Fenster und
  das iPad quer werden so einspaltig statt eng. Geprüft ohne Überlauf auf allen
  Seiten bei 360, 375, 768, 900, 1024, 1280, 1440, 1920 und 2560 px Breite.
- **Passwort, E-Mail-Links, Abmelden** – „Passwort vergessen“ schickt einen Link; nach dem
  Öffnen erscheint „Neues Passwort festlegen“ (`AuthDialogs`). Das Fenster lässt sich nicht
  wegklicken (auch nicht durch Neuladen oder in anderen Tabs); bis zum Speichern werden keine
  Kontodaten geladen, „Abbrechen“ meldet wieder ab. Angemeldet geht es auch unter
  Einstellungen → Konto („Passwort ändern“). Abgelaufene oder benutzte Links zeigen eine
  verständliche Meldung; gehört der Link zu einem anderen Konto, fragt die App vor dem
  Wechsel nach (`takeAuthLink` in `supabase.ts` liest den Link, bevor die Navigation ihn
  ersetzt). Doppelte Registrierung, unbestätigte Adresse (mit „erneut senden“) und
  Wartezeiten werden erklärt. „Abmelden“ gilt nur für dieses Gerät (`scope: 'local'`); „Auf
  allen Geräten abmelden“ ist ein eigener Schritt. Endet die Sitzung von außen, heißt es
  „Nicht mehr angemeldet – Wieder anmelden“ (Daten bleiben, E-Mail ist vorausgefüllt).
- **Schutz der Daten beim Abgleich** (`auth.ts`, `backup.ts`) – Hochgeladen wird erst nach
  abgeschlossenem Abgleich und nie in ein fremdes Konto: Meldet sich im selben Browser ein
  anderes Konto an, werden ungesicherte Daten des vorigen beiseitegelegt (IndexedDB) und nur
  diesem wieder angeboten. Unterscheiden sich Konto und Browser, entscheidet ein Fenster
  („Aus dem Konto laden“ / „Diesen Browser behalten“ / später); der andere Stand bleibt als
  Sicherung unter Einstellungen → Konto („Zurückholen“, „Datei“). Zwei Tabs übernehmen
  Änderungen voneinander. Ansicht und gespeicherte Ansichten der Bibliothek werden mit
  gesichert.
- **Konto & Cloud-Sync** – E-Mail + Passwort oder Google; ohne Konto bleibt alles
  lokal im Browser.
- **Alltag** – Wiedereinstiegskarten, Abschlussziele, Spoilerprofil, Tagebuch,
  Undo, Papierkorb, Statistik, Import/Export.

## Sicherheit

- Geheime Schlüssel liegen ausschließlich auf dem Server (Supabase-Secrets).
- Jede Tabelle ist per Row Level Security nur für den Besitzer lesbar. Geteilte
  Sammlungen und Profile sind nur über eine Funktion mit dem exakten, nicht
  erratbaren Link-Token abrufbar – auflisten kann sie niemand.
- KI und Feed-Abruf funktionieren nur angemeldet; die KI hat ein Tageslimit je
  Konto (Standard 40, Secret `AI_DAILY_LIMIT` ändert es). Das KI-Modell wählt der
  Server aus der Liste, die Groq aktuell anbietet.
- Die technische Einrichtung (Schlüssel-Status, Google-Login) sehen nur Betreiber
  (Tabelle `app_admins`); alle anderen sehen davon nichts.
- Cloud-Sync überschreibt nie stillschweigend: Ein neuerer Stand im Konto wird
  beim Öffnen geladen; haben zwei Geräte gleichzeitig geändert, wird nachgefragt.
  Beim Abmelden wird der Browser geleert, sobald alles im Konto gesichert ist.
- Freundesprofile (`friend_profiles`) gibt die Datenbank nur an Personen heraus,
  mit denen eine **angenommene** Freundschaft besteht. Anfragen lassen sich nur
  über Server-Funktionen stellen und nur vom Empfänger annehmen; beendet einer
  die Freundschaft, ist der Zugriff sofort für beide weg. Nutzernamen sind nicht
  auflistbar.
- Geteilt wird nie: private Notizen, Wiedereinstiegskarten, Besitzangaben, Abos.

## Architektur

```
Browser (React)
 ├─ direkt:  TVmaze · AniList · Jikan · VNDB · Open Library · Google Books · Wikidata
 └─ Supabase
     ├─ Auth            E-Mail/Passwort, Google
     ├─ Postgres        user_state · shared_collections · public_profiles ·
     │                  user_handles · friendships · friend_profiles ·
     │                  ai_usage · app_admins
     └─ Edge Functions
         ├─ ai           Groq-Proxy (nur angemeldet, Tageslimit)
         ├─ feeds        RSS/Atom abrufen und parsen (nur angemeldet)
         ├─ media-proxy  TMDB · IGDB · Google Books · Comic Vine · Metron ·
         │               AnimeSchedule · MangaUpdates · Jikan-Ausweichroute
         └─ profile      geteiltes Profil als reiner Text (öffentlich per Token)
```

```
src/
  lib/
    api/          Ein Adapter je Quelle
    search.ts     Live-Suche: Quellen je Kategorie, Zustand je Quelle, Zeitlimits
    newsfeed.ts   RSS → Abgleich mit Abos → Meldungen
    ai.ts         Empfehlungen, News-Zusammenfassung
    auth.ts       Supabase Auth + Cloud-Sync
    sharing.ts    Sammlungen und Profil veröffentlichen, widerrufen, abrufen
    friends.ts    Nutzername, Freundschaftsanfragen, Profil für Freunde
    popular.ts    „Gerade beliebt“ je Kategorie
    series.ts     Anime-Staffeln erkennen, bündeln und als ganze Serie laden
    radar.ts      Serien-Update: Diff → Meldungen
    store.ts      Lokaler Zustand (Persistenz, Undo, Papierkorb)
  components/     Layout, UI-Bausteine, Profil- und Sammlungsansicht
  pages/          Eine Datei pro Ansicht
supabase/functions/media-proxy/   Quelltext der Server-Funktion (Stand v10)
```

## Bekannte Grenzen

- **AniList**: Die Nutzungsbedingungen untersagen konkurrierende Listen/Tracker.
  Für den Test im Freundeskreis praktisch unkritisch, vor einer breiten
  Veröffentlichung muss die Anime-Quelle umgestellt werden (MyAnimeList/Jikan,
  TMDB, TVmaze) oder eine Erlaubnis vorliegen.
- **TMDB, Comic Vine, VNDB**: kostenlos nur für nichtkommerzielle Nutzung.
- **Cloud-Sync** speichert einen Gesamtstand je Konto; Änderungen zweier Geräte
  werden nicht zusammengeführt, sondern du wählst einen der beiden Stände.
- **Universen** sind KI-Vorschläge und können Fehler oder Lücken enthalten.
- **Newsfeed** läuft beim Öffnen der Nachrichten-Seite oder per Knopf – noch kein
  Server-Cron, kein E-Mail-Versand.
- Kein öffentliches Community-Verzeichnis: Freunde findet man nur über den genauen
  Nutzernamen oder einen Profil-Link (bewusst so, für die Privatsphäre).
- Das Profil für Freunde wird nach Änderungen mit wenigen Sekunden Verzögerung
  aktualisiert und erst, nachdem dieser Browser den Konto-Stand geladen hat.
- Registrierungs-E-Mails laufen über Supabases eingebauten Versand (wenige Mails
  pro Stunde) – für einen kleinen Kreis ausreichend.

## Datenquellen & Attribution

TVmaze (CC BY-SA) · TMDB („Diese App verwendet die TMDB-API, wird aber von TMDB
weder unterstützt noch zertifiziert.“) · AniList · MyAnimeList über Jikan ·
MangaUpdates · VNDB · Google Books · Open Library · IGDB · Comic Vine · Metron
(CC BY-SA 4.0) · AnimeSchedule · Wikidata (CC0). Details in der App unter
Einstellungen → Quellen & Attribution.
