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
// (source.userId === LINE_USER_ID) get an answer. Everyone else, groups and
// non-text messages are ignored silently. LINE always gets a 200 back for
// a signed call, so it never retries or flags the webhook.
// Env: LINE_CHANNEL_SECRET, LINE_CHANNEL_TOKEN, LINE_USER_ID, SUPABASE_*.

// Raw body: the signature is over the exact bytes LINE sent.
export const config = { api: { bodyParser: false } }

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') return Buffer.from(req.body)
  const chunks = []
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c)
  return Buffer.concat(chunks)
}

export const isAlex = (ev, alexId) => !!alexId && ev?.type === 'message' && ev.message?.type === 'text'
  && ev.source?.type === 'user' && ev.source.userId === alexId && typeof ev.replyToken === 'string'

export async function reply(text, supa, today) {
  const intent = parse(text, today)
  const n = need(intent, today)
  const tasks = Object.keys(n).length ? await loadFor(supa, n) : []
  const m = answer(intent, tasks, today)
  return { ...flexMessage(m, { link: await viewUrl(supa) }), quickReply: quickReply() }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).end(); return }
  const env = process.env
  const raw = await rawBody(req)
  if (!lineSignatureOk(raw, req.headers['x-line-signature'], env.LINE_CHANNEL_SECRET)) { res.status(401).end(); return }

  let events = []
  try { events = JSON.parse(raw.toString('utf8')).events || [] } catch { res.status(400).end(); return }
  const alexId = (env.LINE_USER_ID || '').trim()
  const mine = events.filter(ev => isAlex(ev, alexId))
  if (mine.length) {
    const supa = adminClient()
    const today = bangkokToday()
    for (const ev of mine) {
      try {
        await replyLine(ev.replyToken, [await reply(ev.message.text, supa, today)])
      } catch (e) {
        // tell Alex rather than go quiet (the reply token is still unused
        // unless replyLine itself failed)
        await replyLine(ev.replyToken, [{ type: 'text', text: `Orbit couldn't answer: ${String(e.message || e).slice(0, 300)}`, quickReply: quickReply() }]).catch(() => {})
      }
    }
  }
  res.status(200).json({ ok: true })
}
