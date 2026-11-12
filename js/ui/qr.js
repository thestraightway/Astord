// QR-коды: svg для экрана и картинка-плакат для печати
let loading = null
export function loadQR(base = '') {
  if (window.qrcode) return Promise.resolve()
  if (!loading) loading = new Promise((res, rej) => { const s = document.createElement('script'); s.src = base + 'vendor/qrcode.js'; s.onload = res; s.onerror = () => { loading = null; rej(new Error('qr')) }; document.head.appendChild(s) })
  return loading
}
export function qrSvg(text) {
  try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) } catch (_) { return '' }
}
// Плакат A5 (1240×1748): название, крупный QR, подпись. Возвращает Blob png.
export function qrPoster({ title, line1, line2, url, accent = '#7a4e2d' }) {
  const q = window.qrcode(0, 'M'); q.addData(url); q.make()
  const W = 1240, H = 1748, cv = document.createElement('canvas')
  cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  g.fillStyle = '#f6eee4'; g.fillRect(0, 0, W, H)
  g.fillStyle = accent; g.fillRect(0, 0, W, 26); g.fillRect(0, H - 26, W, 26)
  g.textAlign = 'center'; g.fillStyle = '#2f241d'
  g.font = '600 104px Georgia, "Times New Roman", serif'; g.fillText(title, W / 2, 220)
  g.font = '500 54px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; g.fillText(line1, W / 2, 330)
  const n = q.getModuleCount(), size = 820, cell = Math.floor(size / (n + 4)), qs = cell * (n + 4), x0 = (W - qs) / 2, y0 = 410
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect ? g.roundRect(x0 - 20, y0 - 20, qs + 40, qs + 40, 40) : g.rect(x0 - 20, y0 - 20, qs + 40, qs + 40); g.fill()
  g.fillStyle = '#1b120b'
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x0 + (c + 2) * cell, y0 + (r + 2) * cell, cell, cell)
  g.fillStyle = '#2f241d'; g.font = '500 46px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'
  g.fillText(line2, W / 2, y0 + qs + 120)
  g.fillStyle = '#75665a'; g.font = '400 32px ui-monospace, Menlo, monospace'
  g.fillText(url.replace(/^https?:\/\//, '').replace(/#.*$/, '').slice(0, 60), W / 2, y0 + qs + 190)
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/png'))
}
