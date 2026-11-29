// Fenster rund ums Konto: neues Passwort festlegen (nach „Passwort vergessen“)
// und die Entscheidung, welcher Stand gelten soll (Konto oder dieser Browser).

import { useState } from 'react'
import { answerChoice, authErrorText, cancelRecovery, changePassword, switchToLinkAccount, useAuth } from '../lib/auth'
import { useToasts } from '../lib/store'
import { formatDateTime } from '../lib/utils'
import { Icon, Modal } from './ui'

// Passwort zweimal eingeben, mit „anzeigen“ – für Zurücksetzen und Ändern
export function PasswordForm({ submitLabel, onDone, email }: { submitLabel: string; onDone: () => void; email?: string }) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pw.length < 6) return setError('Das Passwort braucht mindestens 6 Zeichen.')
    if (pw !== again) return setError('Die beiden Passwörter stimmen nicht überein.')
    setBusy(true)
    setError(null)
    const { error } = await changePassword(pw)
    setBusy(false)
    if (error) return setError(authErrorText(error))
    setPw('')
    setAgain('')
    onDone()
  }

  return (
    <form className="stack" onSubmit={submit}>
      {/* Damit der Passwortmanager weiß, zu welchem Konto das Passwort gehört */}
      {email && <input className="pw-user" type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden />}
      <label className="field">
        Neues Passwort (mindestens 6 Zeichen)
        <input
          className="input"
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          required
          minLength={6}
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
      </label>
      <label className="field">
        Neues Passwort wiederholen
        <input
          className="input"
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </label>
      <label className="row" style={{ gap: 8, fontSize: 13, cursor: 'pointer' }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Passwort anzeigen
      </label>
      {error && <p role="alert" style={{ color: 'var(--red)', fontSize: 13.5 }}>{error}</p>}
      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? 'Bitte warten …' : submitLabel}
      </button>
    </form>
  )
}

export default function AuthDialogs() {
  const session = useAuth((s) => s.session)
  const recovery = useAuth((s) => s.recovery)
  const link = useAuth((s) => s.link)
  const choice = useAuth((s) => s.choice)
  const choiceOpen = useAuth((s) => s.choiceOpen)
  const push = useToasts((s) => s.push)
  const [busy, setBusy] = useState(false)

  if (session && link?.other) {
    const stay = () => useAuth.setState({ link: null })
    return (
      <Modal title="Link eines anderen Kontos" onClose={stay}>
        <p className="muted" style={{ marginBottom: 14 }}>
          Der geöffnete Link gehört zu <strong>{link.email ?? 'einem anderen Konto'}</strong>. Hier bist du als{' '}
          <strong>{session.user.email}</strong> angemeldet.
        </p>
        <div className="stack" style={{ gap: 10 }}>
          <button className="btn primary" disabled={busy} onClick={stay}>
            Angemeldet bleiben
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const err = await switchToLinkAccount()
              setBusy(false)
              if (err) push(err)
            }}
          >
            Zu {link.email ?? 'dem anderen Konto'} wechseln
          </button>
        </div>
      </Modal>
    )
  }

  if (session && recovery) {
    return (
      <Modal title="Neues Passwort festlegen" locked onClose={() => undefined}>
        <p className="muted" style={{ marginBottom: 14 }}>
          Lege ein neues Passwort fest{session.user.email ? <> für <strong>{session.user.email}</strong></> : ''}. Erst
          danach bist du angemeldet.
        </p>
        <PasswordForm
          submitLabel="Passwort speichern"
          email={session.user.email}
          onDone={() => push('Neues Passwort gespeichert – du bist angemeldet')}
        />
        <button
          className="btn ghost sm"
          style={{ marginTop: 10 }}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await cancelRecovery()
            setBusy(false)
            push('Abgebrochen – dein bisheriges Passwort gilt weiter und du bist nicht angemeldet')
          }}
        >
          Abbrechen und nicht anmelden
        </button>
      </Modal>
    )
  }

  if (session && choice && choiceOpen) {
    const later = () => useAuth.setState({ choiceOpen: false })
    const pick = async (p: 'konto' | 'browser') => {
      setBusy(true)
      const ok = await answerChoice(p)
      setBusy(false)
      push(
        ok
          ? p === 'konto'
            ? 'Konto-Stand geladen – der bisherige Stand dieses Browsers liegt als Sicherung unter Einstellungen → Konto'
            : 'Stand dieses Browsers ins Konto übernommen – der bisherige Konto-Stand liegt als Sicherung unter Einstellungen → Konto'
          : 'Das hat noch nicht geklappt – bitte noch einmal versuchen',
      )
    }
    return (
      <Modal title="Welcher Stand soll gelten?" onClose={later}>
        <p className="muted" style={{ marginBottom: 14 }}>
          In deinem Konto liegen andere Daten als in diesem Browser. Egal, was du wählst: Der andere Stand bleibt als
          Sicherung in diesem Browser und lässt sich unter Einstellungen → Konto zurückholen.
        </p>
        <div className="stack" style={{ gap: 10 }}>
          <button className="btn choice-btn primary" disabled={busy} onClick={() => void pick('konto')}>
            <Icon name="download" size={15} />
            <span>
              <strong>Aus dem Konto laden (empfohlen)</strong>
              <span className="choice-sub">
                {choice.remoteWorks} {choice.remoteWorks === 1 ? 'Werk' : 'Werke'} · gespeichert am {formatDateTime(choice.remoteAt)}
              </span>
            </span>
          </button>
          <button className="btn choice-btn" disabled={busy} onClick={() => void pick('browser')}>
            <Icon name="upload" size={15} />
            <span>
              <strong>Diesen Browser behalten</strong>
              <span className="choice-sub">{choice.localWorks} {choice.localWorks === 1 ? 'Werk' : 'Werke'} · ersetzt den Stand im Konto</span>
            </span>
          </button>
          <button className="btn ghost" disabled={busy} onClick={later}>
            Später entscheiden
          </button>
        </div>
      </Modal>
    )
  }
  return null
}
