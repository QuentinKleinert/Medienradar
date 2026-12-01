// „Mein Profil“: Wer sieht was? Bestätigte Freunde (ohne Link) und/oder
// alle mit dem Profil-Link – welche Werke (je Status), ob Details anklickbar
// sind und welche Sammlungen erscheinen. Dazu eine Vorschau für beide
// Gruppen. Private Notizen und Wiedereinstiegskarten sind nie Teil des Profils.

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeVisibilityPick } from './Favorites'
import ProfileView from '../components/ProfileView'
import StatusSectionsEditor from '../components/StatusSectionsEditor'
import { SECTION_DEFS, sectionPrefOf, sectionsSummary } from '../lib/statusSections'
import { Icon, Switch } from '../components/ui'
import { useAuth } from '../lib/auth'
import { scheduleFriendPublish, unpublishFriendProfile, useFriendNet } from '../lib/friends'
import {
  buildProfileSnapshot,
  SHARE_GROUPS,
  type ProfileAudience,
  isStrongToken,
  newShareToken,
  profileTextUrl,
  profileUrl,
  publishProfile,
  unpublishProfile,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import { copyText, safePrompt } from '../lib/utils'
import { fullLibraryText } from '../lib/aiExport'

export default function ProfilePreview() {
  const profile = useStore((s) => s.profile)
  const setProfile = useStore((s) => s.setProfile)
  const entries = useStore((s) => s.entries)
  const works = useStore((s) => s.works)
  const collections = useStore((s) => s.collections)
  const updateCollection = useStore((s) => s.updateCollection)
  const libraryPrefs = useStore((s) => s.libraryPrefs)
  const session = useAuth((s) => s.session)
  const push = useToasts((s) => s.push)
  const handle = useFriendNet((s) => s.handle)
  const friendCount = useFriendNet((s) => s.friendships.filter((f) => f.status === 'accepted').length)
  const [state, setState] = useState<'idle' | 'publishing' | 'live' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [audience, setAudience] = useState<ProfileAudience>('freunde')

  const token = isStrongToken(profile.profileToken) ? profile.profileToken : null
  const shared = profile.publicProfile
  const friendsVisible = profile.friendsVisible !== false

  // Vorschau wird aus dem aktuellen lokalen Stand gebaut
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const linkSnap = useMemo(() => buildProfileSnapshot('link'), [profile, entries, works, collections, libraryPrefs])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const friendSnap = useMemo(() => buildProfileSnapshot('freunde'), [profile, entries, works, collections, libraryPrefs])
  const snap = audience === 'freunde' ? friendSnap : linkSnap

  // Veröffentlichen, sobald das Profil geteilt ist (und nach Änderungen)
  useEffect(() => {
    if (!shared || !token || !session) return
    setState('publishing')
    const timer = setTimeout(async () => {
      const r = await publishProfile()
      setState(r.ok ? 'live' : 'error')
      setError(r.ok ? null : (r.error ?? 'Unbekannter Fehler'))
    }, 1000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, token, session?.user.id, linkSnap])

  async function setFriendsVisible(v: boolean) {
    if (v) {
      setProfile({ friendsVisible: true })
      scheduleFriendPublish(500)
      push('Deine Freunde sehen dein Profil')
      return
    }
    const r = await unpublishFriendProfile()
    if (!r.ok) {
      push(`Konnte nicht ausgeblendet werden: ${r.error}`)
      return
    }
    setProfile({ friendsVisible: false })
    push('Dein Profil ist für Freunde ausgeblendet')
  }

  async function setShared(v: boolean) {
    if (v) {
      setProfile({ publicProfile: true, profileToken: token ?? newShareToken() })
      return
    }
    const r = await unpublishProfile()
    if (!r.ok) {
      push(`Profil konnte nicht zurückgezogen werden: ${r.error}`)
      return
    }
    setProfile({ publicProfile: false, profileToken: null })
    setState('idle')
    push('Profil ist wieder privat – der Link funktioniert nicht mehr')
  }

  async function revoke() {
    const r = await unpublishProfile()
    if (!r.ok) {
      push(`Widerruf fehlgeschlagen: ${r.error}`)
      return
    }
    setProfile({ profileToken: newShareToken() })
    push('Alter Profil-Link widerrufen – ein neuer wurde erzeugt')
  }

  const publicCollections = collections.filter((c) => c.visibility === 'oeffentlich').length
  const friendCollections = collections.filter((c) => c.visibility === 'freunde').length
  const listedCount = Object.values(entries).filter((e) => e.visibility.listed).length
  const detailsCount = Object.values(entries).filter((e) => e.visibility.details).length
  const collectionsMode = profile.collectionsMode ?? 'einzeln'
  const sectionsMode = profile.profileSectionsMode ?? 'eigene'

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mein Profil</h1>
          <p className="sub">
            Lege fest, wer dein Profil sieht: deine bestätigten Freunde, alle mit deinem
            Profil-Link – oder niemand. Unten siehst du, was bei wem ankommt.
          </p>
        </div>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start', marginBottom: 22 }}>
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Wer sieht was?</h3>
          <div className="stack">
            <Switch
              checked={friendsVisible}
              onChange={setFriendsVisible}
              label="Für Freunde sichtbar"
              hint={
                !session
                  ? 'Freunde gibt es mit Konto. Sichtbar nur für bestätigte Freunde – ohne Link.'
                  : handle
                    ? `Nur bestätigte Freunde (aktuell ${friendCount}) sehen dein Profil. Du bist @${handle}.`
                    : 'Nur bestätigte Freunde sehen dein Profil. Lege unter „Freunde“ deinen Nutzernamen fest.'
              }
            />
            <Switch
              checked={shared}
              onChange={setShared}
              label="Zusätzlich per Link teilen"
              hint="Jeder mit dem Link sieht dein Profil, auch ohne Konto. Lässt sich jederzeit widerrufen."
            />
            <Switch
              checked={!!profile.shareLibrary}
              onChange={(v) => setProfile({ shareLibrary: v })}
              label="Gesamte Bibliothek zeigen"
              hint={
                profile.shareLibrary
                  ? 'Alle Werke mit Status, Bewertung und Umfang. Genauer Fortschritt nur, wo du ihn am Werk freigegeben hast.'
                  : `Nur einzeln freigegebene Werke (aktuell ${listedCount}) – freigeben auf der Werkseite unter „Sichtbarkeit“.`
              }
            />
            <Switch
              checked={!!profile.shareDetails}
              onChange={(v) => setProfile({ shareDetails: v || undefined })}
              label="Details aller Werke zum Anklicken"
              hint={
                profile.shareDetails
                  ? 'Andere können jedes sichtbare Werk antippen: Bewertungstext, Start- und Abschlussdatum, Einzelbewertungen, Teile, Tags, Wartegrund und Vorhaben.'
                  : `Nur bei Werken, deren Details du einzeln freigibst (aktuell ${detailsCount}) – auf der Werkseite unter „Sichtbarkeit“.`
              }
            />
          </div>

          <hr className="divider" />
          <h4 className="profile-set-h">Welche Werke dürfen andere sehen?</h4>
          <div className="row" style={{ gap: 6 }}>
            {SHARE_GROUPS.map((g) => {
              const on = profile.shareStatuses?.[g.key] !== false
              return (
                <button
                  key={g.key}
                  className={`chip sm${on ? ' on' : ''}`}
                  aria-pressed={on}
                  onClick={() => {
                    const next = { ...(profile.shareStatuses ?? {}), [g.key]: on ? false : undefined }
                    if (on === false) delete next[g.key]
                    setProfile({ shareStatuses: Object.keys(next).length ? next : undefined })
                  }}
                >
                  {on && <Icon name="check" size={11} />} {g.label}
                </button>
              )
            })}
          </div>
          <p className="faint" style={{ marginTop: 6 }}>
            Ausgeschaltetes fehlt im Profil ganz – „Warten“ meint Werke mit Wartegrund oder
            angekündigter neuer Staffel.
          </p>

          <hr className="divider" />
          <h4 className="profile-set-h">Lieblinge im Profil</h4>
          <BadgeVisibilityPick />
          <p className="faint" style={{ marginTop: 6 }}>
            {profile.badges?.length
              ? `${profile.badges.length} Abzeichen, ganz oben im Profil. `
              : 'Noch keine Abzeichen. '}
            <Link to="/lieblinge">Lieblinge bearbeiten</Link>
          </p>

          <hr className="divider" />
          <h4 className="profile-set-h">Sammlungen im Profil</h4>
          <div className="row" style={{ gap: 6 }} role="group" aria-label="Sammlungen im Profil">
            {(
              [
                ['alle', 'Alle'],
                ['einzeln', 'Wie je Sammlung eingestellt'],
                ['keine', 'Keine'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className={`chip sm${collectionsMode === k ? ' on' : ''}`}
                onClick={() => setProfile({ collectionsMode: k === 'einzeln' ? undefined : k })}
              >
                {label}
              </button>
            ))}
          </div>
          {collectionsMode === 'alle' && (
            <>
              <p className="faint" style={{ margin: '6px 0' }}>
                Alle Sammlungen erscheinen für Freunde und Link-Besucher. Antippen nimmt eine
                Sammlung aus:
              </p>
              {collections.length ? (
                <div className="row" style={{ gap: 6 }}>
                  {collections.map((c) => (
                    <button
                      key={c.id}
                      className={`chip sm${c.profileHidden ? '' : ' on'}`}
                      aria-pressed={!c.profileHidden}
                      title={c.profileHidden ? 'Wird nicht geteilt – antippen zum Teilen' : 'Wird geteilt – antippen zum Ausnehmen'}
                      onClick={() => updateCollection(c.id, { profileHidden: c.profileHidden ? undefined : true })}
                    >
                      {c.profileHidden ? <Icon name="eyeOff" size={11} /> : <Icon name="check" size={11} />} {c.title}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="faint">Du hast noch keine Sammlungen.</p>
              )}
            </>
          )}
          {collectionsMode === 'einzeln' && (
            <p className="faint" style={{ marginTop: 6 }}>
              {friendCollections} auf „Nur Freunde“ (nur Freunde sehen sie), {publicCollections} auf
              „Öffentlich“ (Freunde und Link-Besucher). Das stellst du in der jeweiligen{' '}
              <Link to="/sammlungen">Sammlung</Link> ein.
            </p>
          )}
          {collectionsMode === 'keine' && (
            <p className="faint" style={{ marginTop: 6 }}>Dein Profil zeigt keine Sammlungen.</p>
          )}

          <hr className="divider" />
          <p className="faint">
            Nie geteilt: private Notizen, Tagebuch (außer Einträge, die du dort einzeln teilst),
            Wiedereinstiegskarten und Abos.
          </p>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Dein Link</h3>
          {!shared && (
            <p className="muted">
              Kein Link aktiv. {friendsVisible && session ? 'Deine Freunde sehen dein Profil trotzdem. ' : ''}
              Schalte „Zusätzlich per Link teilen“ ein, um einen Link zu erhalten.
            </p>
          )}
          {shared && !session && (
            <p className="muted">
              Zum Teilen brauchst du ein Konto.{' '}
              <Link to="/einstellungen?tab=konto">Jetzt anmelden →</Link>
            </p>
          )}
          {shared && session && token && (
            <div className="stack">
              <div className="row" style={{ gap: 8 }}>
                <span className={`badge ${state === 'live' ? 'green' : state === 'error' ? 'red' : 'neutral'}`}>
                  {state === 'live' ? 'Link aktiv' : state === 'error' ? 'Fehler' : 'Wird veröffentlicht …'}
                </span>
                {error && <span style={{ color: 'var(--red)', fontSize: 12.5 }}>{error}</span>}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="btn sm primary"
                  disabled={state !== 'live'}
                  onClick={async () => {
                    const url = profileUrl(token)
                    if (await copyText(url)) push('Profil-Link kopiert')
                    else if (safePrompt('Link zum Kopieren:', url) === null) push('Kopieren nicht möglich – bitte „Öffnen“ nutzen und die Adresse kopieren')
                  }}
                >
                  <Icon name="link" size={13} /> Profil-Link kopieren
                </button>
                <a className="btn sm" href={profileUrl(token)} target="_blank" rel="noreferrer">
                  Öffnen ↗
                </a>
                <button className="btn sm danger" onClick={revoke}>Widerrufen</button>
              </div>

              <hr className="divider" style={{ margin: '4px 0' }} />
              <div>
                <strong style={{ fontSize: 13.5 }}>Für ChatGPT & andere KI-Assistenten</strong>
                <p className="faint" style={{ margin: '4px 0 8px' }}>
                  Assistenten können die normale Profilseite meist nicht lesen. Dieser
                  zweite Link liefert dasselbe Profil als reinen Text – oder du fügst
                  den Text direkt in den Chat ein. Enthält nur, was du freigegeben hast;
                  der Link bleibt von selbst aktuell. Mehr steht in „Alles für meine KI“.
                </p>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    className="btn sm"
                    disabled={state !== 'live'}
                    onClick={async () => {
                      const url = profileTextUrl(token)
                      if (await copyText(url)) push('Text-Link kopiert – im Chat einfügen und um Empfehlungen bitten')
                      else if (safePrompt('Link zum Kopieren:', url) === null) push('Kopieren nicht möglich – bitte „Öffnen“ nutzen und die Adresse kopieren')
                    }}
                  >
                    <Icon name="link" size={13} /> Text-Link kopieren
                  </button>
                  <button
                    className="btn sm"
                    onClick={async () => {
                      if (await copyText(linkSnap.text)) push('Profil als Text kopiert – direkt in den Chat einfügen')
                      else push('Kopieren nicht möglich – Text unter „Textfassung ansehen“ markieren und kopieren')
                    }}
                  >
                    <Icon name="note" size={13} /> Als Text kopieren
                  </button>
                </div>
              </div>
            </div>
          )}
          {(!shared || !session) && (
            <div style={{ marginTop: 12 }}>
              <button
                className="btn sm"
                onClick={async () => {
                  if (await copyText(snap.text)) push('Profil als Text kopiert – direkt in den Chat einfügen')
                  else push('Kopieren nicht möglich – Text unter „Textfassung ansehen“ markieren und kopieren')
                }}
              >
                <Icon name="note" size={13} /> Profil als Text kopieren (für ChatGPT)
              </button>
              <p className="faint" style={{ marginTop: 6 }}>
                Funktioniert auch ohne geteilten Link: Der Text enthält, was unten in der
                Vorschau steht.
              </p>
            </div>
          )}
        </div>
      </div>

      <OwnAiExport />

      {/* Anordnung der Bibliothek im Profil – wie in der eigenen Bibliothek */}
      <div className="card" style={{ marginBottom: 22 }}>
        <div className="row between" style={{ marginBottom: 6 }}>
          <h3>Anordnung im Profil</h3>
          <div className="row" style={{ gap: 6 }} role="group" aria-label="Anordnung im Profil">
            <button
              className={`chip sm${sectionsMode === 'bibliothek' ? ' on' : ''}`}
              onClick={() => setProfile({ profileSectionsMode: 'bibliothek' })}
              title="Das Profil folgt immer der Ansicht deiner Bibliothek"
            >
              Wie meine Bibliothek
            </button>
            <button
              className={`chip sm${sectionsMode === 'eigene' ? ' on' : ''}`}
              onClick={() => setProfile({ profileSectionsMode: undefined })}
            >
              Eigene Anordnung
            </button>
          </div>
        </div>
        <p className="faint" style={{ marginBottom: 10 }}>
          Abschnitte nach Status für alle, die dein Profil sehen – z. B. „Gerade aktiv“ oben und
          „Geplant“ je Kategorie unten. Was du nicht teilst (oben unter „Welche Werke dürfen
          andere sehen?“), erscheint auch hier nicht.
        </p>
        {sectionsMode === 'bibliothek' ? (
          <p className="muted">
            Folgt deiner Bibliothek:{' '}
            <strong>{sectionsSummary(libraryPrefs.statusSections, libraryPrefs.activeTop) || 'keine Abschnitte'}</strong>
            {libraryPrefs.statusOnlyThere ? ' · nicht zusätzlich in der Kategorie' : ''}. Ändern kannst du das in der{' '}
            <Link to="/bibliothek">Bibliothek</Link> unter „Abschnitte nach Status“.
          </p>
        ) : (
          <>
            <div className="row" style={{ gap: 8, marginBottom: 4 }}>
              <button
                className="btn sm"
                onClick={() => {
                  const sections: Record<string, { mode: 'aus' | 'zusammen' | 'getrennt'; pos: 'oben' | 'unten' }> = {}
                  for (const d of SECTION_DEFS) sections[d.status] = sectionPrefOf(libraryPrefs.statusSections, d.status, libraryPrefs.activeTop)
                  setProfile({ profileSections: sections, profileSectionsOnlyThere: libraryPrefs.statusOnlyThere || undefined })
                  push('Anordnung aus der Bibliothek übernommen – du kannst sie hier weiter anpassen')
                }}
              >
                <Icon name="download" size={13} /> Von der Bibliothek übernehmen
              </button>
              <span className="faint">{sectionsSummary(profile.profileSections) || 'Noch keine Abschnitte'}</span>
            </div>
            <StatusSectionsEditor
              prefs={profile.profileSections}
              onChange={(next) => setProfile({ profileSections: next })}
              onlyThere={!!profile.profileSectionsOnlyThere}
              onOnlyThere={(v) => setProfile({ profileSectionsOnlyThere: v || undefined })}
            />
          </>
        )}
      </div>

      <details className="card flat" style={{ marginBottom: 22 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
          Textfassung ansehen – genau das bekommt ein KI-Assistent
        </summary>
        <pre className="profile-text">{shared ? linkSnap.text : snap.text}</pre>
      </details>

      <div className="row between" style={{ gap: 8, marginBottom: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          <Icon name="eye" size={15} />
          <h2>Vorschau: So sehen es andere</h2>
        </div>
        <div className="row" style={{ gap: 6 }} role="group" aria-label="Vorschau für">
          <button className={`chip${audience === 'freunde' ? ' on' : ''}`} onClick={() => setAudience('freunde')}>
            Freunde
          </button>
          <button className={`chip${audience === 'link' ? ' on' : ''}`} onClick={() => setAudience('link')}>
            Link-Besucher
          </button>
        </div>
      </div>
      {((audience === 'freunde' && !friendsVisible) || (audience === 'link' && !shared)) && (
        <p className="faint" style={{ marginBottom: 10 }}>
          <Icon name="info" size={12} />{' '}
          {audience === 'freunde'
            ? 'Für Freunde ist dein Profil gerade ausgeblendet – sie sähen das hier, wenn du es einschaltest.'
            : 'Es ist kein Link aktiv – Link-Besucher sähen das hier, wenn du ihn einschaltest.'}
        </p>
      )}
      <div style={{ border: '1.5px dashed var(--line-strong)', borderRadius: 16, padding: 18 }}>
        <ProfileView snap={snap} />
      </div>
    </>
  )
}

// „Alles für meine KI“: die ganze Bibliothek als Text, nur für dich – richtet
// sich nicht nach den Freigaben und wird nirgends hochgeladen
function OwnAiExport() {
  const push = useToasts((s) => s.push)
  const [notes, setNotes] = useState(false)
  const [diary, setDiary] = useState(false)
  const [open, setOpen] = useState(false)
  const text = useMemo(() => (open ? fullLibraryText({ notes, diary }) : ''), [open, notes, diary])

  return (
    <div className="card" style={{ marginBottom: 22 }}>
      <h3 style={{ marginBottom: 6 }}>Alles für meine KI</h3>
      <p className="faint" style={{ marginBottom: 10 }}>
        Nur für dich: deine ganze Bibliothek als Text – unabhängig von den Freigaben oben. Mit Fortschritt je
        Staffel (was noch offen ist), Extras und Teilen mit ihren Bewertungen, Start- und Abschlussdatum,
        Bewertungstext, Wartegrund, Meilensteinen, Routen, Abschlusszielen, Checklisten und allen Sammlungen.
        Nichts wird gekürzt und nichts hochgeladen – du fügst den Text selbst in ChatGPT, Claude oder Gemini ein.
      </p>
      <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
        <Switch checked={notes} onChange={setNotes} label="Private Notizen mitnehmen" />
        <Switch checked={diary} onChange={setDiary} label="Tagebuch mitnehmen (letzte 5 Einträge je Werk)" />
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button
          className="btn sm primary"
          onClick={async () => {
            const t = fullLibraryText({ notes, diary })
            if (await copyText(t)) push(`Bibliothek als Text kopiert (${t.length.toLocaleString('de-DE')} Zeichen) – direkt in den Chat einfügen`)
            else {
              setOpen(true)
              push('Kopieren nicht möglich – Text unten markieren und kopieren')
            }
          }}
        >
          <Icon name="note" size={13} /> Alles kopieren
        </button>
        <button className="btn sm ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? 'Text ausblenden' : 'Text ansehen'}
        </button>
      </div>
      {open && <pre className="profile-text" style={{ marginTop: 12 }}>{text}</pre>}
    </div>
  )
}
