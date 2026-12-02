import { adminClient, bangkokToday, lineSignatureOk, replyLine, viewUrl } from '../lib/server.js'
import { parse, need, answer, quickReply } from '../lib/orbit.js'
import { loadFor } from '../lib/orbitData.js'
import { flexMessage } from '../lib/lineCards.js'

// The Orbit LINE account's webhook (LINE Developers → Messaging API →
// Webhook URL = https://worklog-mauve.vercel.app/api/orbit).
// Alex sends "today", "next week", "banocinoral" … and gets a card back
// through the Reply API. Read-only: nothing here writes.
//
// The account is shared: Lotto Tracker Broadcasts on it and coworkers are
// its friends. So every call must carry LINE's signature (X-Line-Signature,
// checked with LINE_CHANNEL_SECRET), and only Alex's own 1-to-1 messages
// (source.userId === LINE_USER_ID) get an answer (typed text, or a tap on
// "Pick a date" / Prev day / Next day, which arrive as postbacks). Other people
// writing 1-to-1 get one fixed line saying the account doesn't take messages;
// groups, follows and other events are ignored silently. LINE always gets a 200 back for
// a signed call, so it never retries or flags the webhook.
// Env: LINE_CHANNEL_SECRET, LINE_CHANNEL_TOKEN, LINE_USER_ID, SUPABASE_*.

// Web-standard handler (not the (req, res) helpers the other api/ files use):
// the signature is over the exact bytes LINE sent, and the helpers parse the
// body before we can read it, so every signature check failed (2.11.0).
// request.arrayBuffer() gives the untouched body.

// What a LINE event asks, as the text parse() understands, or null:
//   a text message → its text
//   a day on the calendar card or a card's ◀ / ▶ day (data 'day=YYYY-MM-DD'),
//   or LINE's old wheel picker on cards still in the chat (data 'pick',
//   params.date) → that date
//   a card's ◀ Week before / Week after ▶ (data 'week=YYYY-MM-DD') → 'week <date>'
//   "Pick a date" / the calendar's ◀ / ▶ month (data 'month=YYYY-MM') → 'month <YYYY-MM>',
//   (data 'cal') → 'calendar' (this month)
export function eventText(ev) {
  if (ev?.type === 'message' && ev.message?.type === 'text') return ev.message.text
  if (ev?.type === 'postback') {
    const data = String(ev.postback?.data || '')
    const w = data.match(/^week=(\d{4}-\d{2}-\d{2})$/)
    if (w) return `week ${w[1]}`
    const mo = data.match(/^month=(\d{4}-\d{2})$/)
    if (mo) return `month ${mo[1]}`
    if (data === 'cal') return 'calendar'
    const m = data.match(/^day=(\d{4}-\d{2}-\d{2})$/)
    const d = m ? m[1] : data === 'pick' ? ev.postback?.params?.date : null
    return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null
  }
  return null
}

const fromUser = ev => ev?.source?.type === 'user' && typeof ev.replyToken === 'string'
export const isAlex = (ev, alexId) => !!alexId && fromUser(ev) && ev.source.userId === alexId && eventText(ev) != null
// Anyone else writing to the account 1-to-1 (coworkers, Lotto friends): one polite line.
export const isStranger = (ev, alexId) => !!alexId && fromUser(ev) && ev.type === 'message' && ev.source.userId !== alexId
export const STRANGER_REPLY = "This account doesn't take messages. Lotto results and WorkLog reminders arrive here automatically."

export async function reply(text, supa, today) {
  const intent = parse(text, today)
  const n = need(intent, today)
  const tasks = Object.keys(n).length ? await loadFor(supa, n) : []
  const m = answer(intent, tasks, today)
  return { ...flexMessage(m, { link: await viewUrl(supa) }), quickReply: quickReply(intent, today, m) }
}

export async function POST(request) {
  const env = process.env
  const raw = Buffer.from(await request.arrayBuffer())
  if (!lineSignatureOk(raw, request.headers.get('x-line-signature'), env.LINE_CHANNEL_SECRET)) return new Response('bad signature', { status: 401 })

  let events = []
  try { events = JSON.parse(raw.toString('utf8')).events || [] } catch { return new Response('bad body', { status: 400 }) }
  const alexId = (env.LINE_USER_ID || '').trim()
  const mine = events.filter(ev => isAlex(ev, alexId))
  for (const ev of events.filter(ev => isStranger(ev, alexId))) {
    await replyLine(ev.replyToken, [{ type: 'text', text: STRANGER_REPLY }]).catch(() => {})
  }
  if (mine.length) {
    const supa = adminClient()
    const today = bangkokToday()
    for (const ev of mine) {
      try {
        await replyLine(ev.replyToken, [await reply(eventText(ev), supa, today)])
      } catch (e) {
        // tell Alex rather than go quiet (the reply token is still unused
        // unless replyLine itself failed)
        await replyLine(ev.replyToken, [{ type: 'text', text: `Orbit couldn't answer: ${String(e.message || e).slice(0, 300)}`, quickReply: quickReply({}, today) }]).catch(() => {})
      }
    }
  }
  return Response.json({ ok: true })
}
