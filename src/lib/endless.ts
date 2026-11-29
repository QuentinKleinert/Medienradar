// Endlos scrollen: kurz vor dem Ende der Liste weiterladen

import { useEffect, type RefObject } from 'react'

export function useEndless(ref: RefObject<HTMLElement>, ready: boolean, more: () => void, deps: unknown[]): void {
  useEffect(() => {
    const el = ref.current
    if (!el || !ready) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { rootMargin: '900px 0px' })
    io.observe(el)
    // Zusätzlich beim Scrollen prüfen (falls der Browser das Beobachten drosselt)
    const onScroll = () => {
      if (el.getBoundingClientRect().top < window.innerHeight + 900) more()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    // kurze Liste: das Ende ist schon zu sehen, ohne dass gescrollt wird
    onScroll()
    return () => {
      io.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ...deps])
}
