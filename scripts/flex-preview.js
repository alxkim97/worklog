// Design check for Orbit cards without a phone: asks Orbit (the same code as
// api/orbit.js, live data through the CLI) and draws each answer as a LINE
// chat screen in HTML: the Flex card(s), the quick-reply strip and the menu
// panel. Close to LINE's own rendering, not pixel-identical.
// Usage: node scripts/flex-preview.js <out dir> "today" "next week" …
// then render the .html files to PNG with scripts/render-html.cjs.
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { quickReply } from '../lib/orbit.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SIZE = { xxs: 11, xs: 13, sm: 14, md: 16, lg: 19, xl: 22, xxl: 29 }
const GAP = { none: 0, xs: 2, sm: 4, md: 8, lg: 12, xl: 16, xxl: 20 }
const RAD = { none: 0, xs: 2, sm: 4, md: 8, lg: 12, xl: 16, xxl: 20 }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const px = (v, map) => (v == null ? null : map && v in map ? `${map[v]}px` : v)

// Icons and images live on worklog-mauve.vercel.app/orbit/; draw the local copies.
const localImg = url => String(url).replace(/^https:\/\/worklog-mauve\.vercel\.app\/orbit\//, pathToFileURL(join(ROOT, 'public', 'orbit')).href + '/')

function node(n, parent) {
  const st = []
  const inRow = parent === 'horizontal' || parent === 'baseline'
  const flex = n.flex ?? (inRow && n.type !== 'icon' ? 1 : 0)
  if (n.type !== 'separator') st.push(flex === 0 ? 'flex:0 0 auto' : `flex:${flex} 1 0;min-width:0`)
  if (n.margin) st.push(`margin-${inRow ? 'left' : 'top'}:${px(n.margin, GAP)}`)
  if (n.type === 'icon') return `<img src="${localImg(n.url)}" style="${st.join(';')};width:${px(n.size || 'md', SIZE)};height:${px(n.size || 'md', SIZE)};align-self:center">`
  if (n.type === 'image') return `<img src="${localImg(n.url)}" style="${st.join(';')};width:${px(n.size || 'md', SIZE)};height:auto;align-self:center">`
  if (n.type === 'box') {
    st.push(`display:flex;flex-direction:${n.layout === 'horizontal' || n.layout === 'baseline' ? 'row' : 'column'}`)
    if (n.layout === 'baseline') st.push('align-items:center')
    if (n.alignItems) st.push(`align-items:${n.alignItems}`)
    if (n.spacing) st.push(`gap:${px(n.spacing, GAP)}`)
    for (const k of ['paddingAll', 'paddingTop', 'paddingBottom', 'paddingStart', 'paddingEnd']) {
      if (n[k] == null) continue
      const v = px(n[k], GAP)
      st.push(k === 'paddingAll' ? `padding:${v}` : `padding-${{ paddingTop: 'top', paddingBottom: 'bottom', paddingStart: 'left', paddingEnd: 'right' }[k]}:${v}`)
    }
    if (n.backgroundColor) st.push(`background:${n.backgroundColor}`)
    if (n.cornerRadius) st.push(`border-radius:${px(n.cornerRadius, RAD)}`)
    if (n.width) st.push(`width:${n.width};flex:0 0 ${n.width}`)
    if (n.height) st.push(`height:${n.height}`)
    // an empty box in a row (the colour bar) stretches to the row's height, as on LINE
    else if (inRow && !(n.contents || []).length) st.push('align-self:stretch')
    if (n.justifyContent) st.push(`justify-content:${n.justifyContent}`)
    if (n.layout === 'horizontal') st.push('align-items:flex-start')
    if (n.action) st.push('cursor:pointer')
    return `<div style="${st.join(';')}">${(n.contents || []).map(c => node(c, n.layout)).join('')}</div>`
  }
  if (n.type === 'text') {
    st.push(`font-size:${SIZE[n.size || 'md']}px;color:${n.color || '#111'};font-weight:${n.weight === 'bold' ? 700 : 400};line-height:1.35`)
    st.push(n.wrap ? 'white-space:pre-wrap;overflow-wrap:anywhere' : 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis')
    if (n.align) st.push(`text-align:${n.align}`)
    if (n.decoration) st.push(`text-decoration:${n.decoration}`)
    const inner = n.contents?.length
      ? n.contents.map(s => `<span style="${[s.color && `color:${s.color}`, s.weight === 'bold' && 'font-weight:700', s.decoration && `text-decoration:${s.decoration}`].filter(Boolean).join(';')}">${esc(s.text)}</span>`).join('')
      : esc(n.text)
    return `<div style="${st.join(';')}">${inner}</div>`
  }
  if (n.type === 'separator') return `<div style="height:1px;flex:0 0 1px;background:${n.color || '#ddd'}"></div>`
  if (n.type === 'filler') return '<div style="flex:1 1 0"></div>'
  if (n.type === 'button') return `<div style="${st.join(';')};padding:8px;border-radius:6px;background:#eee;text-align:center;font-size:14px">${esc(n.action.label)}</div>`
  return ''
}

const bubble = b => {
  const w = b.size === 'kilo' ? 260 : 300
  const part = k => (b[k] ? node(b[k], 'vertical') : '')
  return `<div class="bub" style="width:${w}px">${part('header')}${part('body')}${part('footer')}</div>`
}

function page(q, out) {
  const { message, intent, model } = out
  const qr = quickReply(intent, out.today, model)
  const c = message.contents
  const cards = c.type === 'carousel' ? c.contents.map(bubble).join('') : bubble(c)
  return `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;font-family:"Segoe UI","Leelawadee UI",system-ui,sans-serif;background:#1b1830}
  .ph{width:390px;background:#a9bad6;display:flex;flex-direction:column;min-height:844px}
  .top{background:#fff;padding:14px 16px;font-weight:700;font-size:16px;border-bottom:1px solid #ddd}
  .chat{flex:1;padding:14px 10px;display:flex;flex-direction:column;gap:10px;justify-content:flex-end}
  .me{align-self:flex-end;background:#8de055;padding:8px 12px;border-radius:16px;font-size:14px}
  .bot{display:flex;gap:6px;align-items:flex-start}
  .ava{width:30px;height:30px;border-radius:50%;background:#6d4aff;color:#fff;display:grid;place-items:center;font-weight:800;font-size:13px;flex:0 0 30px}
  .cards{display:flex;gap:8px;overflow:hidden}
  .bub{background:#fff;border-radius:17px;overflow:hidden;flex:0 0 auto;display:flex;flex-direction:column}
  .qr{display:flex;gap:6px;overflow:hidden;padding:8px 10px;background:rgba(255,255,255,.55)}
  .qr span{flex:0 0 auto;font-size:13px;font-weight:600;padding:8px 12px;border-radius:999px;background:#fff;border:1px solid #6d4aff;color:#6d4aff;white-space:nowrap;display:flex;align-items:center;gap:6px}
  .qr span img{width:24px;height:24px;margin:-4px 0 -4px -6px}
  .in{background:#fff;padding:10px 14px;display:flex;gap:10px;align-items:center;color:#999;font-size:13px;border-top:1px solid #e6e6e6}
  .in .b{flex:1;background:#f2f2f2;border-radius:999px;padding:7px 12px}
  .rm img{display:block;width:100%}
  .bar{text-align:center;font-size:12px;color:#777;padding:6px;background:#fff;border-top:1px solid #eee}
  </style><div class="ph"><div class="top">‹ Orbit</div><div class="chat"><div class="me">${esc(q)}</div>
  <div class="bot"><div class="ava">O</div><div class="cards">${cards}</div></div></div>
  <div class="qr">${qr.items.map(i => `<span>${i.imageUrl ? `<img src="${localImg(i.imageUrl)}">` : ''}${esc(i.action.label)}</span>`).join('')}</div>
  <div class="in"><span>☰</span><span class="b">Aa</span></div>
  <div class="rm"><img src="${pathToFileURL(process.env.ORBIT_MENU || join(ROOT, 'assets', 'orbit-menu.png')).href}"></div><div class="bar">Orbit menu ▾</div></div>`
}

const [outDir, ...asks] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const jobs = []
for (const [i, q] of asks.entries()) {
  const args = ['scripts/worklog-claude.js', 'ask', ...q.split('@')[0].trim().split(' '), '--json', ...(q.includes('@') ? ['--date', q.split('@')[1].trim()] : [])]
  const out = JSON.parse(execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' }))
  out.today = q.includes('@') ? q.split('@')[1].trim() : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  const file = join(outDir, `${String(i + 1).padStart(2, '0')}-${q.split('@')[0].trim().replace(/[^a-z0-9]+/gi, '-')}.html`)
  writeFileSync(file, page(q.split('@')[0].trim(), out))
  jobs.push({ file: resolve(file), w: 390, h: 844, full: true, out: resolve(file.replace(/\.html$/, '.png')) })
}
writeFileSync(join(outDir, 'jobs.json'), JSON.stringify(jobs, null, 1))
console.log(`${jobs.length} pages → ${join(outDir, 'jobs.json')}`)
