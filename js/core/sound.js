// Звуковой сигнал (Web Audio — без файлов). На iPhone звук разрешается после первого касания экрана.
let ctx = null
function ensure() {
  if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ctx = new A() }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}
export function unlockAudio() {
  const go = () => { const c = ensure(); if (c) { const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0) } }
  window.addEventListener('pointerdown', go, { once: true, passive: true })
  window.addEventListener('keydown', go, { once: true })
}
// kind: 'order' — новый заказ (три ноты), 'ready' — заказ готов (две ноты), 'soft' — напоминание
export function chime(kind = 'order', volume = 0.5) {
  const c = ensure()
  if (!c) return
  const notes = kind === 'ready' ? [880, 1318.5] : kind === 'soft' ? [987.8] : [659.3, 880, 1174.7]
  const t0 = c.currentTime + 0.02
  notes.forEach((f, i) => {
    const o = c.createOscillator(), g = c.createGain()
    o.type = 'sine'; o.frequency.value = f
    const t = t0 + i * 0.16
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(volume, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55)
    o.connect(g); g.connect(c.destination)
    o.start(t); o.stop(t + 0.6)
  })
}
