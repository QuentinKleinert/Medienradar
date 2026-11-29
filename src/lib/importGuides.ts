// So bekommt man seine Daten bei anderen Diensten heraus (Stand November 2026)

export interface Provider {
  name: string
  what: string
  steps: string[]
  note?: string
  url?: string
}

export const PROVIDERS: Provider[] = [
  {
    name: 'IMDb',
    what: 'Filme, Serien · CSV',
    steps: [
      'Am Computer auf imdb.com anmelden, oben rechts auf deinen Namen und „Your ratings“ (für die Merkliste „Your watchlist“).',
      'Oben auf „Export“ klicken.',
      'Unter imdb.com/exports erscheint nach kurzer Zeit die CSV-Datei zum Herunterladen.',
    ],
    note: 'Bewertete Titel werden als gesehen eingetragen, die Watchlist als geplant. Einzelne Folgen werden ausgelassen.',
    url: 'https://www.imdb.com/exports/',
  },
  {
    name: 'Letterboxd',
    what: 'Filme · ZIP',
    steps: ['Auf letterboxd.com: Settings → Data.', '„Export your data“ klicken und die ZIP-Datei speichern.', 'Die ZIP-Datei hier auswählen (nicht entpacken).'],
    note: 'Übernommen werden gesehene Filme, Bewertungen, Tagebuch-Daten, Rezensionen, Likes (als Favorit) und die Watchlist.',
    url: 'https://letterboxd.com/settings/data/',
  },
  {
    name: 'MyAnimeList',
    what: 'Anime, Manga · XML',
    steps: ['Am Computer anmelden und die Export-Seite öffnen.', '„Anime List“ bzw. „Manga List“ wählen und „Export My List“ klicken.', 'Die Datei (.xml.gz) hier auswählen – beide Listen gehen zusammen.'],
    note: 'Staffeln werden zu einer Serie zusammengefasst. Kitsu und Anime-Planet können im selben Format exportieren.',
    url: 'https://myanimelist.net/panel.php?go=export',
  },
  {
    name: 'AniList',
    what: 'Anime, Manga · Nutzername',
    steps: ['Oben bei „AniList“ deinen Nutzernamen eingeben – fertig.', 'Die Liste muss dafür öffentlich sein (bei AniList: Settings → Lists).'],
  },
  {
    name: 'Trakt',
    what: 'Filme, Serien · ZIP',
    steps: ['Auf trakt.tv: Settings → Data.', 'Den Export anfordern und die ZIP-Datei herunterladen.', 'Die ZIP-Datei hier auswählen.'],
    note: 'Auch gesehene Folgen werden übernommen. Einzelne JSON-Dateien aus dem Export gehen ebenfalls.',
    url: 'https://trakt.tv/settings/data',
  },
  {
    name: 'Goodreads',
    what: 'Bücher · CSV',
    steps: ['Am Computer: My Books → links unter Tools „Import and export“.', '„Export Library“ klicken und die CSV-Datei speichern.'],
    url: 'https://www.goodreads.com/review/import',
  },
  {
    name: 'StoryGraph',
    what: 'Bücher · CSV',
    steps: ['Manage Account → „Manage Your Data“ → „Export StoryGraph Library“.', 'Sobald der Export fertig ist, die CSV-Datei herunterladen.'],
    url: 'https://app.thestorygraph.com/user-export',
  },
  {
    name: 'Backloggd',
    what: 'Spiele · CSV über Erweiterung',
    steps: [
      'Backloggd bietet selbst noch keinen Export an (dort als geplant angekündigt).',
      'Mit der freien Browser-Erweiterung „Backloggd Plus“ (nicht von Backloggd) lässt sich die Sammlung als CSV oder JSON speichern.',
      'Oder: die Spieleliste auf der Seite markieren, kopieren und oben einfügen.',
    ],
    note: 'Erweiterungen von Dritten können deine Seiten lesen – installiere sie nur, wenn du ihnen vertraust.',
    url: 'https://backloggd.com/roadmap/',
  },
  {
    name: 'HowLongToBeat',
    what: 'Spiele · CSV',
    steps: ['Profil → „Options“ → „Import & Export“ bzw. „Export“.', 'Die CSV-Datei speichern und hier auswählen.'],
    url: 'https://howlongtobeat.com',
  },
  {
    name: 'Grouvee',
    what: 'Spiele · CSV',
    steps: ['Auf grouvee.com: Account → „Export“.', 'Die CSV-Datei kommt per E-Mail bzw. als Download.'],
  },
  {
    name: 'Simkl',
    what: 'Filme, Serien, Anime · CSV',
    steps: ['Settings → „Import & Export“ (Teile davon brauchen ein Abo).', 'Die CSV-Datei hier auswählen.'],
    url: 'https://simkl.com/settings/',
  },
  {
    name: 'TMDB',
    what: 'Filme, Serien · CSV',
    steps: ['Auf themoviedb.org deine Ratings bzw. Watchlist öffnen.', '„Export“ wählen und die CSV-Datei speichern.'],
  },
  {
    name: 'Netflix',
    what: 'Verlauf · CSV',
    steps: ['Konto → Profil → „Titelverlauf“ (Viewing activity).', 'Ganz unten „Alle herunterladen“.', 'Die Datei NetflixViewingHistory.csv hier auswählen.'],
    note: 'Filme gelten als gesehen, Serien als aktiv – Netflix sagt nicht, ob eine Serie zu Ende gesehen ist.',
    url: 'https://www.netflix.com/viewingactivity',
  },
  {
    name: 'TV Time',
    what: 'Serien, Filme · CSV',
    steps: ['TV Time wurde im Juli 2026 eingestellt – ein neuer Export geht nicht mehr.', 'Hast du deinen Export noch, wähle die CSV-Dateien (z. B. „tracking-prod-records-v2.csv“) hier aus.'],
  },
  {
    name: 'Apple Notes',
    what: 'Notizen · Text oder PDF',
    steps: ['Am einfachsten: den Text der Notiz kopieren und oben einfügen.', 'Oder am Mac: Ablage → „Als PDF exportieren“ bzw. „Als Markdown exportieren“.'],
  },
  {
    name: 'Notion',
    what: 'Seiten, Tabellen · ZIP',
    steps: ['Auf der Seite oben rechts ••• → „Exportieren“ → „Markdown & CSV“.', 'Die ZIP-Datei hier auswählen – Tabellen und Listen werden beide gelesen.'],
  },
]
