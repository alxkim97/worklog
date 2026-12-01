// Renders a message model (lib/messages.js) as a LINE Flex "bubble": a
// coloured header, then activities with the drug name big, PV / step / lot
// tags, and the rest in small type; an "Open WorkLog" button at the bottom.
// The button opens the web app read-only (?view=1) in the phone's own
// browser (openExternalBrowser=1), where you're signed in.

import { VIEW_URL } from './urls.js'
export { VIEW_URL }

const C = {
  head: '#6d4aff', headInk: '#ffffff', headSub: '#e7e0ff',
  ink: '#1b1830', ink2: '#5a5575', muted: '#8a85a3', line: '#ece9f5', chip: '#f1eff8', chipInk: '#3b3653',
  good: '#11a36b', bad: '#e5384f', warn: '#c27400',
}
const HEAD = { warn: '#c27400' }
// LINE's limit for one bubble is 30 KB; past this, the last rows give way to
// a "+N more in WorkLog" line (only a very large re-plan gets there).
const BUDGET = 26000

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const text = (t, o = {}) => ({ type: 'text', text: clip(String(t), 600), wrap: true, ...o })
const span = (t, o = {}) => ({ type: 'span', text: String(t), ...o })
// '#2f7bff' blended toward white (tint) or black (shade)
const mix = (a, b, k) => `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`
const tint = c => mix(c, '#ffffff', 0.82)
const shade = c => mix(c, '#000000', 0.4)

const chip = (t, bg, ink) => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: '4px',
  paddingStart: '6px', paddingEnd: '6px', paddingTop: '2px', paddingBottom: '2px',
  contents: [{ type: 'text', text: String(t), size: 'xs', weight: 'bold', color: ink }],
})

// One step line: 'Tab  ~~Wed 16, Thu 17 Dec~~ → Wed 13, Thu 14 Jan'
const stepLine = c => l => ({
  type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
    { type: 'text', text: l.label || 'Step', size: 'xs', weight: 'bold', color: shade(c), flex: 0 },
    {
      type: 'text', size: 'xs', wrap: true, flex: 1, color: C.ink2, contents: [
        ...(l.was ? [span(l.was, { decoration: 'line-through', color: C.muted })] : []),
        ...(l.was && l.now ? [span(' → ')] : []),
        ...(l.now ? [span(l.now)] : []),
        ...(l.tag ? [span(`${l.was || l.now ? '  ' : ''}${l.tag}`, { weight: 'bold', color: C[l.tone] || C.muted })] : []),
      ],
    },
  ],
})

function activity(r) {
  const c = r.color || C.head
  const tags = [r.pv && chip(r.pv, C.ink, '#ffffff'), r.step && chip(r.step, tint(c), shade(c)), r.lot && chip(`Lot ${r.lot}`, C.chip, C.chipInk)].filter(Boolean)
  return {
    type: 'box', layout: 'horizontal', spacing: 'md', contents: [
      { type: 'box', layout: 'vertical', width: '4px', backgroundColor: c, cornerRadius: '2px', contents: [] },
      {
        type: 'box', layout: 'vertical', spacing: 'xs', flex: 1, contents: [
          text(r.name, { weight: 'bold', size: 'md', color: C.ink }),
          ...(tags.length ? [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [...tags, { type: 'filler' }] }] : []),
          ...(r.sum ? [text(r.sum, { size: 'xs', weight: 'bold', color: C.warn })] : []),
          ...(r.lines || []).map(stepLine(c)),
          ...(r.small ? [text(r.small, { size: 'xs', color: C.ink2 })] : []),
        ],
      },
    ],
  }
}

function row(r) {
  const tone = r.tone ? C[r.tone] : null
  // a tap-to-ask button (Orbit's product menu): sends its text as if typed
  if (r.button) return { type: 'button', style: 'secondary', height: 'sm', action: { type: 'message', label: clip(r.button.label, 20), text: r.button.text } }
  if (r.name) return activity(r)
  if (r.bold) {
    return {
      type: 'box', layout: 'vertical', spacing: 'none', contents: [
        text(r.bold, { weight: 'bold', size: 'sm', color: tone && !r.sub ? tone : C.ink }),
        ...(r.sub ? [text(r.sub, { size: 'xs', color: tone || C.ink2 })] : []),
      ],
    }
  }
  return text(r.text || '—', { size: 'xs', weight: tone === C.warn ? 'bold' : 'regular', color: tone || C.ink2 })
}

const sectionBox = (s, rows) => ({
  type: 'box', layout: 'vertical', spacing: 'md', contents: [
    ...(s.title ? [text(s.title, { weight: 'bold', size: 'sm', color: C.ink })]
      : s.label ? [text(s.label.toUpperCase(), { weight: 'bold', size: 'xxs', color: C.muted })] : []),
    ...rows,
  ],
})

export function card(m, { link = VIEW_URL } = {}) {
  const secs = m.sections.filter(s => s.rows.length).map(s => ({ s, rows: s.rows.map(row) }))
  const build = more => {
    const body = []
    secs.forEach(({ s, rows }, i) => {
      if (i) body.push({ type: 'separator', color: C.line })
      body.push(sectionBox(s, rows))
    })
    if (more) body.push(text(`+${more} more in WorkLog`, { size: 'xs', color: C.muted }))
    if (m.note) body.push(text(m.note, body.length ? { size: 'xs', color: C.muted } : { size: 'sm', color: C.ink2 }))
    if (!body.length) body.push(text('Nothing to show.', { size: 'sm', color: C.muted }))
    return {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: HEAD[m.tone] || C.head, paddingAll: '16px', spacing: 'xs',
        contents: [
          text(m.title, { weight: 'bold', size: 'lg', color: C.headInk }),
          ...(m.subtitle ? [text(m.subtitle, { size: 'xs', color: C.headSub })] : []),
        ],
      },
      body: { type: 'box', layout: 'vertical', spacing: 'lg', paddingAll: '16px', contents: body },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '8px',
        contents: [{ type: 'button', style: 'link', height: 'sm', color: C.head, action: { type: 'uri', label: 'Open WorkLog (view)', uri: link } }],
      },
    }
  }
  let dropped = 0
  let out = build(0)
  while (JSON.stringify(out).length > BUDGET && secs.length) {
    const last = secs[secs.length - 1]
    last.rows.pop(); dropped++
    if (!last.rows.length) secs.pop()
    out = build(dropped)
  }
  return out
}

// The LINE message object: a Flex message with a short preview (altText is
// what the phone's notification shows; max 400 characters).
export const flexMessage = (m, opts) => ({ type: 'flex', altText: clip(m.alt || m.title, 400), contents: card(m, opts) })
