import { useEffect, useRef } from 'react'
import { voice } from './session'

const bar = 2.5
const gap = 2.5
/** Milliseconds until the next bar starts. */
const beat = 90

/** The voice as bars that run to the left. In silence they shrink to dots, which still run: it is listening. */
export function Wave({ className }: { className: string }) {
  const element = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = element.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const { clientWidth: width, clientHeight: height } = canvas
    const scale = devicePixelRatio
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    context.scale(scale, scale)
    context.fillStyle = getComputedStyle(canvas).color

    /** The newest bar comes first. */
    const levels = Array.from({ length: Math.ceil(width / (bar + gap)) + 1 }, () => 0)
    let startedAt = performance.now()
    let loudest = 0
    let frame = requestAnimationFrame(function draw(now) {
      loudest = Math.max(loudest, voice.level)
      for (; now - startedAt >= beat; startedAt += beat) {
        // After a pause of the window there is nothing to catch up with.
        if (now - startedAt > 1000) startedAt = now
        levels.unshift(loudest)
        levels.pop()
        loudest = voice.level
      }
      const progress = (now - startedAt) / beat
      context.clearRect(0, 0, width, height)
      levels.forEach((level, index) => {
        const right = width - 4 - (index + progress - 1) * (bar + gap)
        // A bar grows while it comes in, and fades where the button ends.
        const size = bar + level ** 1.4 * (height - 12 - bar) * (index ? 1 : progress)
        context.globalAlpha = Math.min(1, Math.max(0, (right - bar) / 22)) * (index ? 1 : progress)
        context.beginPath()
        context.roundRect(right - bar, (height - size) / 2, bar, size, bar / 2)
        context.fill()
      })
      frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={element} aria-hidden className={className} />
}
