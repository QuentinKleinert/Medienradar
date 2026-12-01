// ─── Medienradar Datenmodell ──────────────────────────────────────────────
// Orientiert am Projektkonzept (Seite 12): Werk, Teil/Veröffentlichung,
// Bibliothekseintrag, Fortschrittsereignis, Sammlung, Meldung.

export type MediaType =
  | 'film'
  | 'serie'
  | 'anime'
  | 'spiel'
  | 'visualnovel'
  | 'buch'
  | 'comic'
  | 'manga'
  | 'lightnovel'
  | 'webnovel'

export const MEDIA_TYPE_LABEL: Record<MediaType, string> = {
  film: 'Film',
  serie: 'Serie',
  anime: 'Anime',
  spiel: 'Videospiel',
  visualnovel: 'Visual Novel',
  buch: 'Buch',
  comic: 'Comic',
  manga: 'Manga',
  lightnovel: 'Light Novel',
  webnovel: 'Web Novel',
}

// Bearbeitungsstatus in der Oberfläche (Konzept S. 2).
// Intern getrennt: `waitReason` (Warten) und `priority` (Optional) sind
// eigene Merkmale – eine Staffel kann abgeschlossen sein, während man
// auf die nächste wartet.
export type EntryStatus =
  | 'aktiv'
  | 'pausiert'
  | 'geplant'
  | 'abgeschlossen'
  // Immer mal eine Folge, ohne zu wissen welche (Simpsons, Family Guy …)
  | 'gelegentlich'
  | 'abgebrochen'

export const STATUS_LABEL: Record<EntryStatus, string> = {
  aktiv: 'Aktiv',
  pausiert: 'Pausiert',
  geplant: 'Geplant',
  abgeschlossen: 'Abgeschlossen',
  gelegentlich: 'Gelegentlich',
  abgebrochen: 'Abgebrochen',
}

export type Priority = 'normal' | 'optional'

// Veröffentlichungsstatus eines Werks (Konzept S. 4) – getrennt vom
// persönlichen Status.
export type ReleaseStatus =
  | 'angekuendigt'
  | 'produktion'
  | 'terminiert'
  | 'laufend'
  | 'erschienen'
  | 'verschoben'
  | 'pausiert'
  | 'eingestellt'
  | 'unbekannt'

export const RELEASE_STATUS_LABEL: Record<ReleaseStatus, string> = {
  angekuendigt: 'Angekündigt',
  produktion: 'In Produktion',
  terminiert: 'Termin steht',
  laufend: 'Läuft',
  erschienen: 'Erschienen',
  verschoben: 'Verschoben',
  pausiert: 'Pausiert',
  eingestellt: 'Eingestellt',
  unbekannt: 'Unbekannt',
}

// Datumsgenauigkeit (Konzept S. 4): Tag, Monat, Quartal, Jahr, unbekannt.
export type DatePrecision = 'tag' | 'monat' | 'quartal' | 'jahr' | 'unbekannt'

export type SourceId =
  | 'tvmaze'
  | 'tmdb'
  | 'jikan'
  | 'anilist'
  | 'mangaupdates'
  | 'googlebooks'
  | 'openlibrary'
  | 'vndb'
  | 'igdb'
  | 'comicvine'
  | 'metron'
  | 'animeschedule'
  | 'wikidata'
  | 'manuell'
  | 'kuratiert'

export interface ExternalRef {
  source: SourceId
  id?: string
  url?: string
  attribution?: string
  lastChecked?: string // ISO-Zeitpunkt der letzten Prüfung
}

export interface PersonRef {
  name: string
  role: string // z. B. Autor, Regie, Studio, Entwickler
}

export interface Episode {
  id: string
  season: number
  number: number | null // Specials können ohne Nummer sein
  name: string
  airdate?: string // YYYY-MM-DD, leer = unbekannt
  runtime?: number // Minuten
  // Selbst zugeordnetes Werk (Film, OVA, Special), das wie eine längere
  // Folge zur Serie gehört – z. B. El Camino nach Breaking Bad Staffel 5
  extraWorkId?: string
  extraKind?: ExtraKind
  extraAltTitles?: string[] // weitere Titel des Extras (Originaltitel) für den Dublettenabgleich
  // Vorgemerkt: erschienen, aber für dich noch nicht verfügbar (z. B. noch nicht
  // in Deutschland) – zählt erst mit, wenn es verfügbar ist oder gesehen wurde
  extraPending?: boolean
  // Mehrteilige Extras (z. B. Akito the Exiled, 5 Teile): gemeinsamer Schlüssel
  // und Reihenfolge innerhalb der Staffel
  extraGroup?: string
  extraOrder?: number
  // Aufgeteilte OVA (z. B. „No Regrets“ Teil 1 und 2): Teil-Nr., Anzahl der
  // Teile und Titel des ganzen Werks
  extraPart?: number
  extraParts?: number
  extraTitle?: string
  extraSplitTried?: boolean // veraltet (Version 1 – fand AniList-OVAs nicht)
  extraSplitChecked?: number // Folgen in dieser Version schon gesucht (nicht erneut automatisch)
  extraNoSplit?: boolean // bewusst als eine Zeile
}

export type ExtraKind = 'film' | 'ova' | 'special'

export const EXTRA_KIND_LABEL: Record<ExtraKind, string> = {
  film: 'Film',
  ova: 'OVA',
  special: 'Special',
}

export interface Work {
  id: string
  type: MediaType
  title: string
  altTitles?: string[]
  // Titel in beiden Sprachen (TMDB), zum Umschalten Deutsch ↔ Englisch
  // („Selbst ist die Braut“ ↔ „The Proposal“)
  titleDe?: string
  titleEn?: string
  titleChosen?: boolean // selbst gewählt – Einstellungen/Aktualisierungen ändern ihn nicht
  titlesChecked?: string // Datum der letzten Titel-Abfrage bei TMDB
  year?: number
  genres: string[]
  description?: string
  descriptionSpoiler?: boolean // Beschreibung kann Spoiler enthalten
  image?: string
  people?: PersonRef[]
  seriesName?: string // Reihe (z. B. Buchreihe, Filmreihe)
  universeId?: string
  external: ExternalRef
  releaseStatus?: ReleaseStatus
  nextReleaseDate?: string
  nextReleaseLabel?: string
  nextReleasePrecision?: DatePrecision
  episodes?: Episode[] // Serien & Anime
  // Quelle der Episodenliste, falls sie nicht von `external` stammt
  // (z. B. Werk von AniList, Folgen & Termine von TVmaze)
  episodeRef?: { source: 'tvmaze' | 'jikan'; id: string }
  // Namen der Staffeln, wenn sie aus Einzelwerken zusammengesetzt wurden
  // (Schlüssel = Staffelnummer, z. B. „4“ → „Attack on Titan Final Season“)
  seasonNames?: Record<string, string>
  // Filmreihe (z. B. „John Wick Filmreihe“): die einzelnen Filme stehen als
  // eigene Einträge darunter (Gruppe „Teile der Reihe“)
  isCollection?: boolean
  // Doppel-Editionen als EIN Spiel (Pokémon Schwarz / Weiß): alle Editionen,
  // die erste ist das Spiel, unter dem der Eintrag angelegt wurde
  editions?: { title: string; external: ExternalRef; image?: string; year?: number }[]
  // Spielereihe: aus welchen IGDB-Reihen sie besteht (z. B. FIFA + EA Sports FC)
  seriesSources?: { key: string; name: string }[]
  totalUnits?: number // Seiten, Kapitel, Bände – je nach Typ
  unitLabel?: string // "Seiten", "Kapitel", "Bände", "Routen"
  avgRuntime?: number // Minuten pro Folge (für Schätzungen)
  // Bekanntheit 0–5 laut Quelle (Stimmen, Nutzerzahlen) – nur für die
  // Reihenfolge in der Suche („Bester Treffer“)
  fame?: number
  isDemo?: boolean
}

export interface Milestone {
  id: string
  text: string
  done: boolean
  date?: string
}

// Route bzw. Handlungszweig eines Spiels oder einer Visual Novel (Fate,
// Unlimited Blade Works, Heaven's Feel – oder die Häuser in Three Houses)
export interface RouteItem {
  id: string
  name: string
  done: boolean
  date?: string // geschafft am
}

export interface ChecklistItem {
  id: string
  text: string
  required: boolean
  done: boolean
  level?: number // 1 = Unterpunkt des vorherigen Hauptpunkts
}

export interface DiaryEntry {
  id: string
  date: string
  text: string
  moment?: string // Lieblingsmoment
  aspects?: { name: string; value: number }[] // z. B. Figuren 5/5
  shared: boolean
}

export type OwnershipKind = 'besitz' | 'leihe' | 'abo' | 'wunsch'

export const OWNERSHIP_LABEL: Record<OwnershipKind, string> = {
  besitz: 'Besitz',
  leihe: 'Ausgeliehen',
  abo: 'Über Abo verfügbar',
  wunsch: 'Noch beschaffen',
}

// Ein bewusst weggelassener Film einer Filmreihe
export interface ExcludedPart {
  key: string // TMDB-ID („movie_624860“) bzw. Werk-ID bei eigenen Werken
  title: string
  year?: number
  image?: string
  order?: number // Teil Nr. in der Reihe (nach TMDB)
  seen: boolean // gesehen, gehört für mich aber nicht dazu – sonst bewusst ausgelassen
  rating?: number // falls vorher bewertet
  at: string
}

export interface LibraryEntry {
  workId: string
  status: EntryStatus
  priority: Priority
  waitReason?: string // gesetzt = "Warten" (z. B. „Staffel 2 angekündigt“)
  waitUntil?: string // „2026-07“ – soll dann erscheinen (optional)
  planNote?: string // eigenes Vorhaben, z. B. „will noch die alternative Route schauen“
  // Einzelne Staffeln, die man noch schauen will (z. B. AoT Staffel 4) – stehen
  // in der Bibliothek dann auch unter „Geplant“
  plannedSeasons?: number[]
  // Angehängte Extras (Film, OVA, Special – Werk-IDs), die man noch schauen will,
  // z. B. „The Terminal List: Dark Wolf“ unter The Terminal List. Gesehen wird
  // wie bei Folgen über episodesSeen abgehakt.
  plannedExtras?: string[]
  favorite: boolean
  tags: string[]
  notes?: string // privat, wird nie geteilt
  rating?: number // 1–10
  // Einzelbewertungen innerhalb einer Serie: je Staffel („1“ → 9) und je
  // zugeordnetem Extra (Werk-ID der OVA bzw. des Films → 8)
  seasonRatings?: Record<string, number>
  extraRatings?: Record<string, number>
  // Gesamtbewertung = Durchschnitt der Einzelbewertungen (Staffeln bzw. Filme
  // einer Reihe); die eigene Bewertung wird solange in ratingManual aufbewahrt
  ratingAuto?: boolean
  ratingManual?: number
  // Eigene Kategorie in der Bibliothek (z. B. Anime-Film unter „Anime“). Was das
  // Werk eigentlich ist (Film, Serie …), bleibt unverändert.
  category?: MediaType
  // Als „abgeschlossen“ hinzugefügt, Folgenliste lädt noch: sobald sie da ist,
  // alle erschienenen Folgen abhaken (später neu erscheinende bleiben offen)
  seenAllPending?: boolean
  startDate?: string
  endDate?: string
  // Fortschritt
  episodesSeen: string[] // Episode-IDs
  // Persönlicher Umfang: nur diese Staffeln gehören zu meiner Bibliothek
  // (z. B. Arrow nur Staffel 1–2). Leer/undefiniert = alle Staffeln.
  seasonScope?: number[]
  // Specials aus der Quelle (z. B. OVAs bei TVmaze) bei Fortschritt und
  // „Weiter bei Folge“ mitzählen; selbst zugeordnete Extras zählen immer
  includeSpecials?: boolean
  // Was mit den Staffeln außerhalb des Umfangs ist: bewusst ausgelassen
  // (z. B. Arrow ab Staffel 3) oder noch geplant (Terminal List Staffel 2)
  scopeRest?: 'ausgelassen' | 'geplant'
  // Untergeordnet: steht in der Bibliothek unter einer anderen Serie statt als
  // eigene Kachel (z. B. Ableger „The Honor at Magic High School“ unter „The
  // Irregular at Magic High School“) – eigener Status, Fortschritt, Bewertung
  parentWorkId?: string
  // Überschrift unter der Hauptserie: „Ableger“, „Alternative Zeitlinie“, „Andere Route“ …
  subGroup?: string
  subOrder?: number // Reihenfolge innerhalb der Gruppe (z. B. Teil 1–4)
  // Filmreihe: Filme, die bewusst NICHT dazugehören (z. B. Matrix 4 – gesehen,
  // gefällt mir nicht). Sie stehen nicht in der Bibliothek, die Reihe zeigt
  // aber „ohne Teil 4“ und das Profil erwähnt es.
  excludedParts?: ExcludedPart[]
  unitProgress?: number // Seite / Kapitel / Band
  approxSeen?: number // „Gelegentlich“: ungefähr so viele Folgen/Kapitel/Stunden
  milestones: Milestone[] // Spiele: frei beschreibbare Meilensteine
  routeProgress?: string // Visual Novels: aktuelle Route (Freitext, älter)
  // Routen einzeln abhaken – ein Eintrag, aber man sieht, welche noch fehlen
  routes?: RouteItem[]
  // Wiedereinstiegskarte (F13.1)
  reentry?: {
    lastState: string
    nextGoal: string
    note?: string
    updated: string
  }
  // Persönliches Abschlussziel (F13.2)
  completionGoal?: {
    description: string
    items: ChecklistItem[]
  }
  // Besitz & Zugriff (F13.5)
  ownership?: {
    kind: OwnershipKind
    platform?: string
    edition?: string
    language?: string
  }
  // Spoilerstand: bis wohin kenne ich das Werk? (F13.3)
  spoilerKnownNote?: string
  // Sichtbarkeit (F06): was darf das öffentliche Profil zeigen?
  visibility: {
    listed: boolean // Eintrag überhaupt sichtbar
    progress: boolean // genaue Folge / Seite sichtbar
    dates: boolean // Start-/Abschlussdaten sichtbar (ältere Einstellung – Details enthalten sie immer)
    // Im Profil anklickbar: Bewertungstext, Daten, Einzelbewertungen, Teile,
    // Tags, Wartegrund, Vorhaben (oder für alle Werke über profile.shareDetails)
    details?: boolean
  }
  // Bewertungstext – deine Meinung zum Werk; mit freigegebenen Details im
  // Profil sichtbar (anders als die privaten Notizen und das Tagebuch)
  review?: string
  diary: DiaryEntry[]
  addedAt: string
  quiet?: boolean // aus einem Import – kein „Neues von Freunden“, bis sich etwas ändert
  lastActivity?: string
  // Für „Neues von Freunden“: wann zuletzt der Status bzw. die Bewertung geändert wurde
  statusAt?: string
  ratedAt?: string
}

// ─── Sammlungen (F05) ─────────────────────────────────────────────────────

export type CollectionKind = 'tierlist' | 'ranking' | 'stack'

export const COLLECTION_KIND_LABEL: Record<CollectionKind, string> = {
  tierlist: 'Tierliste',
  ranking: 'Ranking',
  stack: 'Stack',
}

// privat = nur du · freunde = in deinem Profil für Freunde (kein Link) ·
// link = eigener Link nur für diese Sammlung · oeffentlich = eigener Link
// und Teil deines Profils (für Freunde und alle mit deinem Profil-Link)
export type Visibility = 'privat' | 'freunde' | 'link' | 'oeffentlich'

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  privat: 'Privat',
  freunde: 'Nur Freunde',
  link: 'Per Link',
  oeffentlich: 'Öffentlich',
}

export const VISIBILITY_HINT: Record<Visibility, string> = {
  privat: 'Nur du siehst diese Sammlung.',
  freunde: 'Erscheint in deinem Profil für Freunde – ohne Link, nur für bestätigte Freunde.',
  link: 'Eigener Link nur für diese Sammlung. Wer ihn hat, kann sie ansehen.',
  oeffentlich: 'Eigener Link und sichtbar in deinem Profil – für Freunde und alle mit deinem Profil-Link.',
}

export type CollectionRefType = 'werk' | 'person' | 'figur' | 'genre'

export interface Tier {
  id: string
  name: string
  color: string
}

export interface CollectionItem {
  id: string
  refType: CollectionRefType
  workId?: string // bei refType 'werk'
  label: string
  sublabel?: string
  image?: string // Cover bzw. Charakterbild aus der Quelle
  tierId?: string | null // null = noch nicht eingeordnet (Tierliste)
  position: number
  reason?: string // Begründung bzw. Anmerkung (im Ranking: pro Platz)
  // Name und Untertitel aus der Suche, sobald du sie selbst geändert hast –
  // zum Zurücksetzen und damit die Suche den Eintrag als „Drin“ erkennt
  original?: { label: string; sublabel?: string }
  tiedWithPrev?: boolean // gleicher Platz wie Vorgänger
}

// ─── Lieblinge (Abzeichen im Profil) ──────────────────────────────────────

export interface BadgeItem {
  id: string
  refType: CollectionRefType | 'frei' // frei = eigener Text (Zitat, Folge, Song …)
  workId?: string
  label: string
  sublabel?: string
  image?: string
  reason?: string
}

export interface ProfileBadge {
  id: string
  preset?: string // Vorlage (src/lib/badges.ts), fehlt bei eigenen
  title: string
  emoji: string
  color: string
  items: BadgeItem[] // meist genau einer
  hidden?: boolean // nur du siehst dieses Abzeichen
}

export type BadgeVisibility = 'oeffentlich' | 'freunde' | 'privat'

export interface Collection {
  id: string
  kind: CollectionKind
  title: string
  description?: string
  visibility: Visibility
  // Bei „Alle Sammlungen im Profil“: diese hier trotzdem nicht zeigen
  profileHidden?: boolean
  shareToken: string | null // widerrufbarer Link
  tiers: Tier[]
  items: CollectionItem[]
  createdAt: string
  updatedAt: string
}

// ─── Meldungen & Radar (F03, F07) ─────────────────────────────────────────

export type Reliability = 'offiziell' | 'bericht' | 'geruecht'

export const RELIABILITY_LABEL: Record<Reliability, string> = {
  offiziell: 'Offiziell',
  bericht: 'Bericht',
  geruecht: 'Gerücht',
}

export type NewsKind =
  | 'ankuendigung'
  | 'termin'
  | 'verschiebung'
  | 'absage'
  | 'produktion'
  | 'trailer'
  | 'folge'

export const NEWS_KIND_LABEL: Record<NewsKind, string> = {
  ankuendigung: 'Ankündigung',
  termin: 'Neuer Termin',
  verschiebung: 'Verschiebung',
  absage: 'Absetzung',
  produktion: 'Produktion',
  trailer: 'Trailer',
  folge: 'Neue Folge',
}

export interface NewsItem {
  id: string
  dedupeKey: string // verhindert doppelte Meldungen bei erneutem Abruf
  kind: NewsKind
  headline: string
  summary: string
  workIds: string[]
  sourceName: string
  sourceUrl?: string
  reliability: Reliability
  publishedAt: string
  checkedAt: string
  whyInFeed: string
  oldValue?: string // z. B. bisheriger Termin bei Verschiebung
  newValue?: string
  aiSummary?: string // KI-Zusammenfassung (als solche gekennzeichnet)
  subId?: string // News-Abo, das diese Meldung in den Feed gebracht hat
  read: boolean
  saved: boolean
  hidden: boolean
  isDemo?: boolean
}

// ─── Universen (F04) ──────────────────────────────────────────────────────

export type RelationType =
  | 'fortsetzung'
  | 'prequel'
  | 'spinoff'
  | 'adaption'
  | 'remake'
  | 'alternative'
  | 'vorlage'

export const RELATION_LABEL: Record<RelationType, string> = {
  fortsetzung: 'Fortsetzung',
  prequel: 'Prequel',
  spinoff: 'Spin-off',
  adaption: 'Adaption',
  remake: 'Remake',
  alternative: 'Alternative Fassung',
  vorlage: 'Vorlage',
}

export interface WorkRelation {
  fromWorkId: string
  toWorkId: string
  type: RelationType
  note?: string
  source: string // Quelle oder "redaktionell (Beispiel)"
}

export interface UniversePathStep {
  workId: string
  optional: boolean
  note?: string
}

export interface UniversePath {
  id: string
  name: string
  reason: string // Begründung der Empfehlung
  source: string // Quelle oder Kennzeichnung als redaktionell/persönlich
  steps: UniversePathStep[]
}

export interface Universe {
  aiGenerated?: boolean // von der KI zusammengestellt – nicht redaktionell geprüft
  id: string
  name: string
  description: string
  continuityNote?: string // Hinweis auf mehrere Zeitlinien
  workIds: string[]
  relations: WorkRelation[]
  paths: UniversePath[]
  isDemo?: boolean
}

// ─── Feed-Konfiguration & News-Abos (F07) ─────────────────────────────────

export interface FeedConfig {
  kinds: NewsKind[]
  includeRumors: boolean
  rhythm: 'einzel' | 'taeglich' | 'woechentlich'
  mutedWorkIds: string[]
  languageNote: string
}

// RSS-Quelle des persönlichen Feeds
export interface FeedSource {
  id: string
  label: string
  url: string
  enabled: boolean
}

// News-Abo: unabhängig vom Lese-/Spielstatus. Entweder an ein Werk
// gebunden (mit optionalem Franchise-Begriff) oder ein freies Thema.
export interface NewsSub {
  id: string
  label: string
  workId?: string
  terms: string[] // Suchbegriffe (Titel, Alternativtitel, Franchise)
  enabled: boolean
}

// ─── Einstellungen / Profil ───────────────────────────────────────────────

export type SpoilerMode = 'streng' | 'standard' | 'offen'

export interface SpoilerProfile {
  mode: SpoilerMode
  showReleaseDates: boolean
  showTrailers: boolean
  showCharacterNames: boolean
  showPlotDetails: boolean
}

export interface Profile {
  displayName: string
  bio: string
  accent: string
  publicProfile: boolean // Profil per Link geteilt
  friendsVisible?: boolean // Profil für bestätigte Freunde sichtbar (Standard: an)
  shareLibrary?: boolean // ganze Bibliothek zeigen statt nur einzeln Freigegebenes
  shareDetails?: boolean // Details aller sichtbaren Werke anklickbar (sonst je Werk)
  // Welche Werke andere sehen dürfen – je Status und „Warten“ (fehlt = ja)
  shareStatuses?: Partial<Record<EntryStatus | 'warten', boolean>>
  // Sammlungen im Profil: wie je Sammlung eingestellt (Standard), alle außer
  // ausgenommenen (Collection.profileHidden) oder keine
  collectionsMode?: 'einzeln' | 'alle' | 'keine'
  // Anordnung im geteilten Profil: Abschnitte nach Status wie in der Bibliothek.
  // „bibliothek“ = folgt immer der Bibliothek, sonst eigene Einstellung
  profileSectionsMode?: 'bibliothek' | 'eigene'
  profileSections?: Partial<Record<'aktiv' | 'warten' | 'pausiert' | 'geplant' | 'gelegentlich' | 'abgebrochen', { mode: 'aus' | 'zusammen' | 'getrennt'; pos: 'oben' | 'unten' }>>
  profileSectionsOnlyThere?: boolean
  profileToken?: string | null // nicht erratbarer Teil des Profil-Links
  titleLang?: 'de' | 'en' // bevorzugte Titel für Filme & Serien (Standard: deutsch)
  badges?: ProfileBadge[] // Lieblinge, in dieser Reihenfolge
  badgesVisibility?: BadgeVisibility // wer sie im Profil sieht (fehlt = freunde)
}

// ─── Lokale Vorlieben (alle API-Schlüssel liegen auf dem Server) ─────────

export interface ApiConfig {
  aiModel: string
}

// ─── Vereinheitlichtes Suchergebnis der Live-Suche ───────────────────────

export interface CharacterResult {
  source: SourceId
  sourceId: string
  name: string
  image?: string
  about?: string // z. B. Werk/Rolle
  url?: string
}

// ─── Papierkorb (F13.8) ───────────────────────────────────────────────────

export interface TrashItem {
  id: string
  kind: 'entry' | 'collection' | 'work'
  label: string
  deletedAt: string
  payload: unknown
}

// ─── Import (F10) ─────────────────────────────────────────────────────────

export interface ImportReport {
  date: string
  taken: number
  skipped: number
  open: number
  source?: string // „IMDb“, „Letterboxd“, „Liste“ …
  added?: string[] // neu eingetragene Werke – zum Zurücknehmen
}

// ─── Ansichts-Vorlieben der Bibliothek (pro Gerät) ───────────────────────

export type LibrarySort = 'aktiv' | 'bewertung' | 'az' | 'jahr' | 'neu'

export interface LibraryPrefs {
  sort: LibrarySort
  grouped: boolean // nach Kategorie gruppieren (Anime, Serien, Filme …)
  view: 'karten' | 'cover'
  // Gerade Aktives oben zeigen: aus, als ein Block oder je Kategorie (ältere Einstellung)
  activeTop?: 'aus' | 'zusammen' | 'getrennt'
  // Eigene Abschnitte je Status (Aktiv, Geplant, Pausiert): aus / zusammen /
  // je Kategorie, oben oder unten
  statusSections?: Partial<Record<'aktiv' | 'geplant' | 'pausiert' | 'gelegentlich' | 'abgebrochen' | 'warten', { mode: 'aus' | 'zusammen' | 'getrennt'; pos: 'oben' | 'unten' }>>
  // Titel aus diesen Abschnitten nicht zusätzlich in ihrer Kategorie zeigen
  statusOnlyThere?: boolean
  // „Geplant“ zeigt auch Werke, in denen nur ein Teil geplant ist (Staffel,
  // Film/Buch einer Reihe, Vorhaben) – Standard: an
  plannedParts?: boolean
}

// ─── Freunde ──────────────────────────────────────────────────────────────
// Ein Freund ist ein gespeichertes Profil: Name plus der Profil-Link-Code,
// den die Person geteilt hat. Zu sehen ist, was sie für ihr Profil freigibt.

export interface Friend {
  id: string
  name: string
  token: string
  addedAt: string
  works?: number // zuletzt gesehene Größe der Bibliothek
  collections?: number
  accent?: string
}
