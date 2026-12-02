// Renders a message model (lib/messages.js) as a LINE Flex "bubble" (v2.14
// look): a white header (small label, title, subtitle), then activities with
// the drug name big, PV / lot tags and two-column step lines, then a footer
// with the card's own buttons (◀ / ▶, filters) and "Open ↗". "Open" opens
// the web app read-only (?view=1) in the phone's own browser
// (openExternalBrowser=1), where you're signed in.
//
// Model extras used here (all optional):
//   eyebrow   the small label above the title. Left out, a title written
//             'Today · Wed 2 Dec' splits into label 'Today' + title 'Wed 2 Dec'.
//   nav       [{ label, text } | { label, data, displayText } | { label, pick }]
//             buttons in the footer (see act()).
//   cards     [model, …] → a carousel of small bubbles instead of one card.
// Row extras: { button: { label, text | data | pick, dark?, icon? } } become a grid of
// tiles (3 a row); { bar: { done, total, color } } a progress bar;
// { steps: [{ label, now }], color } step lines without a name;
// { month: { weeks: [[cell, …7], …] } } a month calendar (see calRow).
// Buttons (nav, quick, tiles) may name an `icon` (public/orbit/, made by
// scripts/make-orbit-icons.cjs): q-<icon>.png in the strip, i-<icon>.png in cards.

import { VIEW_URL, WEB } from './urls.js'
export { VIEW_URL }

export const ICONS = ['calendar', 'day', 'today', 'tomorrow', 'yesterday', 'week', 'nextweek', 'pv', 'products', 'tasks', 'clashes', 'help', 'steps', 'more']
// kind 'q' = lilac tile (quick-reply strip), 'i' = bare glyph (inside cards)
export const iconUrl = (name, kind = 'i') => (ICONS.includes(name) ? `${WEB}/orbit/${kind}-${name}.png` : null)

const C = {
  accent: '#6d4aff', ink: '#1b1830', ink2: '#5a5575', muted: '#8a85a3', line: '#ece9f5', chip: '#f1eff8', chipInk: '#3b3653',
  pill: '#f1eff8', pillInk: '#4b3ad1', track: '#e4e1ee',
  good: '#11a36b', bad: '#e5384f', warn: '#c27400',
}
// LINE's limit is 30 KB for one bubble and 50 KB for a carousel; past this,
// the last rows give way to a "+N more in WorkLog" line.
const BUDGET = 26000

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const text = (t, o = {}) => ({ type: 'text', text: clip(String(t), 600), wrap: true, ...o })
const span = (t, o = {}) => ({ type: 'span', text: String(t), ...o })
// '#2f7bff' blended toward white (tint) or black (shade)
const mix = (a, b, k) => `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`
const shade = c => mix(c, '#000000', 0.4)
const sep = { type: 'separator', color: C.line }

// A tap: send text (as if typed), a postback (shows displayText), or LINE's
// date picker (data 'pick', comes back to api/orbit.js as a postback).
export function act(n) {
  const label = clip(n.label, 20)
  if (n.pick) return { type: 'datetimepicker', label, data: 'pick', mode: 'date', ...(typeof n.pick === 'string' && { initial: n.pick }) }
  if (n.data) return { type: 'postback', label, data: n.data, ...(n.displayText && { displayText: n.displayText }) }
  return { type: 'message', label, text: n.text || n.label }
}

const chip = (t, bg, ink) => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: '4px',
  paddingStart: '5px', paddingEnd: '5px', paddingTop: '2px', paddingBottom: '2px',
  contents: [{ type: 'text', text: String(t), size: 'xxs', weight: 'bold', color: ink }],
})

// One step line, two columns: 'Capsule   Thu 10 – Fri 11 Dec'
// (changes: '~~Wed 16 Dec~~ → Wed 13 Jan')
const stepLine = c => l => ({
  type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
    { type: 'box', layout: 'vertical', width: '76px', flex: 0, contents: [{ type: 'text', text: l.label || 'Step', size: 'xs', weight: 'bold', color: shade(c), wrap: true }] },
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

// The department-colour bar down the left of an activity, its full height
// (Alex 261202: the bar separates one drug from the next better than a dot).
const rail = c => ({ type: 'box', layout: 'vertical', width: '4px', flex: 0, cornerRadius: '2px', backgroundColor: c, contents: [] })

function activity(r) {
  const c = r.color || C.accent
  const tags = [r.pv && chip(r.pv, C.ink, '#ffffff'), r.step && chip(r.step, mix(c, '#ffffff', 0.82), shade(c)), r.lot && chip(`Lot ${r.lot}`, C.chip, C.chipInk)].filter(Boolean)
  return {
    type: 'box', layout: 'horizontal', spacing: 'md', contents: [
      rail(c),
      {
        type: 'box', layout: 'vertical', spacing: 'xs', flex: 1, contents: [
          text(r.name, { weight: 'bold', size: 'sm', color: C.ink }),
          ...(tags.length ? [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [...tags, { type: 'filler' }] }] : []),
          ...(r.sum ? [text(r.sum, { size: 'xs', weight: 'bold', color: C.warn })] : []),
          ...(r.lines || []).map(stepLine(c)),
          ...(r.small ? [text(r.small, { size: 'xs', color: C.ink2 })] : []),
        ],
      },
    ],
  }
}

const bar = ({ done, total, color }) => ({
  type: 'box', layout: 'horizontal', spacing: 'xs', height: '5px',
  contents: Array.from({ length: Math.max(1, total) }, (_, i) => ({ type: 'box', layout: 'vertical', flex: 1, height: '5px', cornerRadius: '3px', backgroundColor: i < done ? color || C.accent : C.track, contents: [] })),
})

function row(r) {
  const tone = r.tone ? C[r.tone] : null
  if (r.name) return activity(r)
  if (r.month) return calRow(r.month)
  if (r.bar) return bar(r.bar)
  if (r.steps) return { type: 'box', layout: 'vertical', spacing: 'xs', contents: r.steps.map(stepLine(r.color || C.accent)) }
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

// Product buttons and the "More" menu: small tiles, 3 a row.
// A tile with an icon: the glyph above the label.
const tile = b => {
  const url = b.icon && !b.dark && iconUrl(b.icon)
  return {
    type: 'box', layout: 'vertical', flex: 1, cornerRadius: '7px', backgroundColor: b.dark ? C.ink : C.chip, spacing: 'xs',
    paddingTop: url ? '10px' : '8px', paddingBottom: '8px', paddingStart: '4px', paddingEnd: '4px', action: act(b),
    contents: [
      ...(url ? [{ type: 'image', url, size: '22px', aspectRatio: '1:1', aspectMode: 'fit' }] : []),
      { type: 'text', text: clip(b.label, 20), size: 'xxs', weight: 'bold', align: 'center', color: b.dark ? '#ffffff' : C.chipInk },
    ],
  }
}

// The month calendar ("Pick a date"): 7 columns Sun → Sat, a day = postback
// day=YYYY-MM-DD. Cell: { d, n, today?, dot?, hol?, weekend?, past? } or null
// (outside the month). Today is a purple disc, a holiday a grey tile, days
// with R&D work get a purple dot under the number.
const CAL = { holBg: '#ececf1', holInk: '#9a96ad', weekend: '#a6a2bb', past: '#8a85a3' }
const WD_HEAD = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const calCell = c => {
  if (!c) return { type: 'box', layout: 'vertical', flex: 1, contents: [] }
  const ink = c.today ? '#ffffff' : c.hol ? CAL.holInk : c.weekend ? CAL.weekend : c.past ? CAL.past : C.ink
  return {
    type: 'box', layout: 'vertical', flex: 1, alignItems: 'center', spacing: 'xs', paddingTop: '3px', paddingBottom: '3px',
    action: { type: 'postback', label: String(c.n), data: `day=${c.d}`, displayText: c.label || c.d },
    contents: [
      {
        type: 'box', layout: 'vertical', width: '30px', height: '30px', justifyContent: 'center',
        cornerRadius: c.today ? '15px' : '8px', ...(c.today ? { backgroundColor: C.accent } : c.hol ? { backgroundColor: CAL.holBg } : {}),
        contents: [{ type: 'text', text: String(c.n), size: 'sm', align: 'center', weight: c.today || c.dot ? 'bold' : 'regular', color: ink }],
      },
      { type: 'box', layout: 'vertical', width: '5px', height: '5px', cornerRadius: '3px', backgroundColor: c.dot ? C.accent : '#ffffff', contents: [] },
    ],
  }
}
const calRow = ({ weeks }) => ({
  type: 'box', layout: 'vertical', spacing: 'none', contents: [
    { type: 'box', layout: 'horizontal', paddingBottom: '4px', contents: WD_HEAD.map((w, i) => ({ type: 'text', text: w, size: 'xxs', weight: 'bold', align: 'center', flex: 1, color: i === 0 || i === 6 ? CAL.weekend : C.muted })) },
    ...weeks.map(w => ({ type: 'box', layout: 'horizontal', contents: w.map(calCell) })),
  ],
})
const blank = { type: 'box', layout: 'vertical', flex: 1, contents: [] }
function tileRows(buttons) {
  const out = []
  for (let i = 0; i < buttons.length; i += 3) {
    const three = buttons.slice(i, i + 3).map(tile)
    while (three.length < 3) three.push(blank)
    out.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: three })
  }
  return { type: 'box', layout: 'vertical', spacing: 'xs', contents: out }
}

// A section's rows as Flex parts; a run of buttons becomes one tile grid.
function parts(rows) {
  const out = []
  for (const r of rows) {
    const last = out[out.length - 1]
    if (r.button && last?.buttons) last.buttons.push(r.button)
    else if (r.button) out.push({ buttons: [r.button] })
    else out.push({ node: row(r) })
  }
  return out.map(p => (p.buttons ? tileRows(p.buttons) : p.node))
}

const sectionBox = (s, rows) => ({
  type: 'box', layout: 'vertical', spacing: 'md', contents: [
    ...(s.title ? [text(s.title, { weight: 'bold', size: 'sm', color: C.ink })]
      : s.label ? [text(s.label.toUpperCase(), { weight: 'bold', size: 'xxs', color: C.muted })] : []),
    ...parts(rows),
  ],
})

const pill = n => {
  const label = { type: 'text', text: clip(n.label, 20), size: 'xxs', weight: 'bold', color: C.pillInk, flex: 0 }
  const url = n.icon && iconUrl(n.icon)
  return {
    type: 'box', layout: url ? 'baseline' : 'vertical', flex: 0, backgroundColor: C.pill, cornerRadius: 'xxl', spacing: 'xs',
    paddingStart: url ? '8px' : '10px', paddingEnd: '10px', paddingTop: '6px', paddingBottom: '6px', action: act(n),
    contents: url ? [{ type: 'icon', url, size: '14px' }, label] : [label],
  }
}

// 'Today · Wed 2 Dec' → ['Today', 'Wed 2 Dec']
function heading(m) {
  if (m.eyebrow) return [m.eyebrow, m.title]
  const t = String(m.title), i = t.indexOf(' · ')
  return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [null, t]
}

function bubble(m, { link = VIEW_URL, size = 'mega' } = {}, secs, more) {
  const [eye, title] = heading(m)
  const body = []
  for (const { s, rows } of secs) body.push(sep, sectionBox(s, rows))
  if (more) body.push(text(`+${more} more in WorkLog`, { size: 'xs', color: C.muted }))
  if (m.note) body.push(...(body.length ? [] : [sep]), text(m.note, secs.length ? { size: 'xs', color: C.muted } : { size: 'sm', color: C.ink2 }))
  if (!body.length) body.push(sep, text('Nothing to show.', { size: 'sm', color: C.muted }))
  const nav = (m.nav || []).slice(0, size === 'mega' ? 3 : 2).map(pill)
  return {
    type: 'bubble',
    size,
    header: {
      type: 'box', layout: 'vertical', paddingStart: '16px', paddingEnd: '16px', paddingTop: '14px', paddingBottom: '10px', spacing: 'xs',
      contents: [
        ...(eye ? [text(eye.toUpperCase(), { weight: 'bold', size: 'xxs', color: m.tone === 'warn' ? C.warn : C.accent })] : []),
        text(title, { weight: 'bold', size: size === 'mega' ? 'lg' : 'md', color: C.ink }),
        ...(m.subtitle ? [text(m.subtitle, { size: 'xs', color: C.muted })] : []),
      ],
    },
    body: { type: 'box', layout: 'vertical', spacing: 'lg', paddingStart: '16px', paddingEnd: '16px', paddingTop: '0px', paddingBottom: '14px', contents: body },
    footer: {
      type: 'box', layout: 'horizontal', spacing: 'sm', paddingAll: '10px', paddingStart: '14px', paddingEnd: '14px',
      contents: [
        ...nav,
        { type: 'filler' },
        {
          type: 'box', layout: 'vertical', flex: 0, justifyContent: 'center', action: { type: 'uri', label: 'Open WorkLog', uri: link },
          contents: [{ type: 'text', text: nav.length ? 'Open ↗' : 'Open WorkLog ↗', size: 'xs', weight: 'bold', color: C.accent }],
        },
      ],
    },
  }
}

export function card(m, opts = {}) {
  const secs = m.sections.filter(s => s.rows.length).map(s => ({ s, rows: [...s.rows] }))
  const live = () => secs.filter(x => x.rows.length)
  let dropped = 0
  let out = bubble(m, opts, live(), 0)
  while (JSON.stringify(out).length > (opts.budget || BUDGET) && live().length) {
    live().at(-1).rows.pop(); dropped++
    out = bubble(m, opts, live(), dropped)
  }
  return out
}

// The LINE message object: a Flex message with a short preview (altText is
// what the phone's notification shows; max 400 characters). A model with
// `cards` goes out as a carousel (up to 12 small bubbles).
export function flexMessage(m, opts) {
  const contents = m.cards?.length
    ? { type: 'carousel', contents: m.cards.slice(0, 12).map(c => card(c, { ...opts, size: 'kilo', budget: 3800 })) }
    : card(m, opts)
  return { type: 'flex', altText: clip(m.alt || m.title, 400), contents }
}
