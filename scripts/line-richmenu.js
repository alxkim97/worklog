// Orbit's menu panel on LINE (a "rich menu"): six tiles under the chat —
// Today, Calendar, This week, Next week, PV lots, More. A tap sends that word,
// as if typed, and api/orbit.js answers it ("calendar" = this month's
// calendar card; Tomorrow moved to the More card, 261202).
//
// The Orbit account is shared (Lotto Tracker broadcasts, coworkers are
// friends), so the menu is linked to Alex's LINE user only, never set as the
// account's default. Only menus named "orbit-menu" are ever replaced or deleted.
//
// Keys from .env.local (gitignored, never printed) or the environment:
//   LINE_CHANNEL_TOKEN   LINE Developers → Messaging API → Channel access token
//   LINE_USER_ID         LINE Developers → Basic settings → Your user ID
//
// Usage: npm run orbit-menu -- set      upload assets/orbit-menu.png, link it to you
//        npm run orbit-menu -- status   which menu you have now
//        npm run orbit-menu -- remove   unlink it and delete Orbit's menus
// The picture: scripts/orbit-menu/menu.html → assets/orbit-menu.png with
//   node scripts/run-electron.js scripts/render-html.cjs <job.json>
//   job: [{"file":"scripts/orbit-menu/menu.html","w":1600,"h":540,"zoom":0.64,"out":"assets/orbit-menu.png"}]
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const NAME = 'orbit-menu'
const W = 1600, H = 540
// Must match the grid in scripts/orbit-menu/menu.html (3 x 2).
const TILES = [['Today', 'today'], ['Calendar', 'calendar'], ['This week', 'this week'], ['Next week', 'next week'], ['PV lots', 'pv lots'], ['More', 'more']]

function loadEnv() {
  const file = join(ROOT, '.env.local')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}

export function areas() {
  const xs = [0, Math.round(W / 3), Math.round((2 * W) / 3), W]
  return TILES.map(([label, text], i) => {
    const c = i % 3, r = Math.floor(i / 3)
    return { bounds: { x: xs[c], y: r * (H / 2), width: xs[c + 1] - xs[c], height: H / 2 }, action: { type: 'message', label, text } }
  })
}

export const menuBody = () => ({ size: { width: W, height: H }, selected: true, name: NAME, chatBarText: 'Orbit menu', areas: areas() })

async function call(method, url, { token, json, body, type } = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(json && { 'Content-Type': 'application/json' }), ...(type && { 'Content-Type': type }) },
    body: json ? JSON.stringify(json) : body,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${url.replace(/\/U[0-9a-f]{32}/, '/<you>')}: ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

async function main(cmd) {
  loadEnv()
  const token = (process.env.LINE_CHANNEL_TOKEN || '').trim(), user = (process.env.LINE_USER_ID || '').trim()
  if (!token || !user) {
    console.error('Add LINE_CHANNEL_TOKEN and LINE_USER_ID to .env.local (the same values Vercel has).')
    process.exit(2)
  }
  const API = 'https://api.line.me/v2/bot'
  const ours = async () => (await call('GET', `${API}/richmenu/list`, { token })).richmenus.filter(m => m.name === NAME)
  const mine = async () => {
    try { return (await call('GET', `${API}/user/${user}/richmenu`, { token })).richMenuId } catch { return null }
  }

  if (cmd === 'status') {
    const [list, id] = [await ours(), await mine()]
    console.log(`Orbit menus on the account: ${list.length}${list.length ? ` (${list.map(m => m.richMenuId).join(', ')})` : ''}`)
    console.log(`Linked to you: ${id ? (list.some(m => m.richMenuId === id) ? `yes (${id})` : `a different menu (${id})`) : 'none'}`)
    return
  }

  if (cmd === 'set') {
    const old = await ours()
    const { richMenuId } = await call('POST', `${API}/richmenu`, { token, json: menuBody() })
    await call('POST', `https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, { token, body: readFileSync(join(ROOT, 'assets', 'orbit-menu.png')), type: 'image/png' })
    await call('POST', `${API}/user/${user}/richmenu/${richMenuId}`, { token })
    for (const m of old) await call('DELETE', `${API}/richmenu/${m.richMenuId}`, { token })
    console.log(`Orbit menu set (${richMenuId}), linked to you only.${old.length ? ` Replaced ${old.length} older one(s).` : ''}`)
    console.log('Open the Orbit chat on your phone; the panel shows under the chat (tap "Orbit menu" if it is folded).')
    return
  }

  if (cmd === 'remove') {
    const list = await ours(), id = await mine()
    if (id && list.some(m => m.richMenuId === id)) await call('DELETE', `${API}/user/${user}/richmenu`, { token })
    for (const m of list) await call('DELETE', `${API}/richmenu/${m.richMenuId}`, { token })
    console.log(`Removed ${list.length} Orbit menu(s).`)
    return
  }

  console.error('Usage: npm run orbit-menu -- set | status | remove')
  process.exit(2)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv[2]).catch(e => { console.error(`Error: ${e.message || e}`); process.exit(1) })
}
