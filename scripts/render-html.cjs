// Renders local HTML files to PNG at an exact size (offscreen, so the size
// isn't capped by the screen). Used for Orbit's menu picture and the card
// previews. Usage: node scripts/run-electron.js scripts/render-html.cjs jobs.json
// jobs.json: [{ "file": "path.html", "w": 1600, "h": 540, "out": "path.png", "zoom"?: 0.64, "full"?: true }]
// (Electron captures at most ~1600 px wide here; zoom a larger page down.)
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
const jobs = JSON.parse(fs.readFileSync(process.argv[process.argv.length - 1], 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))
app.whenReady().then(async () => {
  for (const j of jobs) {
    const win = new BrowserWindow({ width: j.w, height: j.h, show: false, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true } })
    await win.loadFile(path.resolve(j.file))
    if (j.zoom) win.webContents.setZoomFactor(j.zoom)
    await sleep(600)
    if (j.full) {
      const h = await win.webContents.executeJavaScript('document.documentElement.scrollHeight')
      win.setContentSize(j.w, Math.min(h, 4000)); await sleep(400)
    }
    fs.mkdirSync(path.dirname(path.resolve(j.out)), { recursive: true })
    fs.writeFileSync(j.out, (await win.webContents.capturePage()).toPNG())
    console.log('saved', j.out)
    win.destroy()
  }
  app.quit()
})
