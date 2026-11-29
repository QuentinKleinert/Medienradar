// Testhelfer fürs Durchspielen im Browser: nur über Oberfläche, localStorage und
// Testserver (keine App-Module importieren – sonst gäbe es sie doppelt).
window.H = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  set: (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  },
  btn: (t, root = document) => [...root.querySelectorAll('button, a.btn')].find((b) => b.textContent.trim().startsWith(t)),
  wait: async (fn, ms = 15000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const v = await fn()
      if (v) return v
      await H.sleep(150)
    }
    return null
  },
  server: async () => (await fetch('http://127.0.0.1:54399/__state')).json(),
  outbox: async () => (await fetch('http://127.0.0.1:54399/__outbox')).json(),
  konten: async () => (await fetch('/dev/testkonten.json')).json(),
  store: () => JSON.parse(localStorage.getItem('medienradar-v1') ?? '{}').state ?? {},
  werke: () => Object.values(H.store().entries ?? {}).map((e) => `${H.store().works[e.workId]?.title} [${e.status}${e.rating != null ? ' ' + e.rating : ''}]`),
  wer: () => JSON.parse(localStorage.getItem('sb-127-auth-token') ?? 'null')?.user?.email ?? null,
  meta: () => JSON.parse(localStorage.getItem('medienradar-sync') ?? '{}'),
  toasts: () => [...document.querySelectorAll('.toast')].map((t) => t.innerText.replace(/\s+/g, ' ')),
  seite: () => document.querySelector('.sidebar')?.innerText.split('\n').slice(-2).join(' / '),
  geh: async (h, ms = 900) => {
    location.hash = h
    await H.sleep(ms)
  },
  login: async (mail, pw) => {
    await H.geh('#/einstellungen?tab=konto')
    const f = await H.wait(() => document.querySelector('input[name=email]'), 4000)
    if (!f) return 'kein Formular'
    H.set(f, mail)
    H.set(document.querySelector('input[name=password]'), pw)
    document.querySelector('.auth-card form').requestSubmit()
    await H.wait(() => H.wer() === mail || document.querySelector('.auth-card [role=status]'), 6000)
    await H.sleep(1200)
    return H.wer() ?? document.querySelector('.auth-card [role=status]')?.innerText
  },
  logout: async () => {
    await H.geh('#/einstellungen?tab=konto')
    H.btn('Abmelden')?.click()
    await H.sleep(1800)
    return H.toasts()
  },
}
