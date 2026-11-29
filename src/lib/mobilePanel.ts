// Vollbild-Fenster am Handy fest verankern. Das iPhone verkleinert beim Öffnen
// der Tastatur nicht die Seite, sondern schiebt sie hoch – ein Fenster mit
// „volle Höhe“ deckt dann nicht mehr alles ab und dahinter lässt sich scrollen.
// Deshalb: Seite dahinter festhalten und das Fenster an den wirklich sichtbaren
// Bereich (visualViewport) anpassen.

import { useLayoutEffect, type RefObject } from 'react'

const MOBILE = '(max-width: 860px)'

export const scrollLocked = () => document.body.classList.contains('scroll-locked')

export function useMobilePanel(active: boolean, ref: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    if (!active) return
    const mq = window.matchMedia(MOBILE)
    const vv = window.visualViewport
    const body = document.body
    let y: number | null = null

    const lock = () => {
      if (y !== null) return
      y = window.scrollY
      body.style.top = `-${y}px`
      body.classList.add('scroll-locked')
    }
    const unlock = () => {
      if (y === null) return
      body.classList.remove('scroll-locked')
      body.style.top = ''
      window.scrollTo(0, y)
      y = null
    }
    const fit = () => {
      const el = ref.current
      if (!mq.matches) {
        unlock()
        el?.style.removeProperty('--vv-h')
        el?.style.removeProperty('--vv-top')
        return
      }
      lock()
      // beim Hineinzoomen mit zwei Fingern nicht mitschrumpfen
      if (!el || !vv || vv.scale > 1.02) return
      el.style.setProperty('--vv-h', `${Math.round(vv.height)}px`)
      el.style.setProperty('--vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`)
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    mq.addEventListener('change', fit)
    return () => {
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      mq.removeEventListener('change', fit)
      unlock()
    }
  }, [active, ref])
}
