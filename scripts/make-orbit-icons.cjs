// Orbit's button icons for LINE: the quick-reply strip (imageUrl) and the
// card pills / tiles (Flex icon / image). Same look as the menu panel
// (scripts/orbit-menu/menu.html): purple stroke icons, #efeaff tile.
// Writes public/orbit/q-<name>.png (strip: glyph on the lilac tile) and
// public/orbit/i-<name>.png (cards: bare glyph, transparent), served by
// Vercel at https://worklog-mauve.vercel.app/orbit/….
// Usage: node scripts/run-electron.js scripts/make-orbit-icons.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')

const OUT = path.join(__dirname, '..', 'public', 'orbit')
const PX = 96
// 24 x 24 stroke paths
const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7.5 14h.01M12 14h.01M16.5 14h.01M7.5 17.5h.01M12 17.5h.01"/>',
  day: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><rect x="12.5" y="13.5" width="4" height="4" rx="1"/>',
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  tomorrow: '<path d="M4 12h14M13 6l6 6-6 6"/>',
  yesterday: '<path d="M20 12H6M11 6l-6 6 6 6"/>',
  week: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  nextweek: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4M8 15.5h8M13.5 13l2.5 2.5-2.5 2.5"/>',
  pv: '<path d="M9 3h6M10 3v6l-5.2 8.7A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-3.3L14 9V3M7.5 15h9"/>',
  products: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
  tasks: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  clashes: '<path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.3v.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .9-1 1.6v.5M12 16.9v.1"/>',
  steps: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
}

const svg = (body, size, stroke) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#6d4aff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
// q-: glyph 60% on the lilac rounded tile; i-: glyph fills the square, a
// heavier stroke so it still reads at 14 px.
const tileHtml = body => `<div style="width:${PX}px;height:${PX}px;border-radius:26px;background:#efeaff;display:grid;place-items:center">${svg(body, 58, 2)}</div>`
const bareHtml = body => `<div style="width:${PX}px;height:${PX}px;display:grid;place-items:center">${svg(body, 88, 2.5)}</div>`

app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const win = new BrowserWindow({ width: PX, height: PX, show: false, useContentSize: true, transparent: true, frame: false, backgroundColor: '#00000000', webPreferences: { offscreen: true } })
  for (const [name, body] of Object.entries(ICONS)) {
    for (const [kind, html] of [['q', tileHtml(body)], ['i', bareHtml(body)]]) {
      const page = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}</style>${html}`
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
      await new Promise(r => setTimeout(r, 150))
      const img = await win.webContents.capturePage({ x: 0, y: 0, width: PX, height: PX })
      fs.writeFileSync(path.join(OUT, `${kind}-${name}.png`), img.resize({ width: PX, height: PX }).toPNG())
    }
  }
  console.log(`${Object.keys(ICONS).length * 2} icons → ${OUT}`)
  win.destroy()
  app.quit()
})
