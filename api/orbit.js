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

// Web-standard handler (not the (req, res) helpers the other api/ files use):
// the signature is over the exact bytes LINE sent, and the helpers parse the
// body before we can read it, so every signature check failed (2.11.0).
// request.arrayBuffer() gives the untouched body.

export const isAlex = (ev, alexId) => !!alexId && ev?.type === 'message' && ev.message?.type === 'text'
  && ev.source?.type === 'user' && ev.source.userId === alexId && typeof ev.replyToken === 'string'

export async function reply(text, supa, today) {
  const intent = parse(text, today)
  const n = need(intent, today)
  const tasks = Object.keys(n).length ? await loadFor(supa, n) : []
  const m = answer(intent, tasks, today)
  return { ...flexMessage(m, { link: await viewUrl(supa) }), quickReply: quickReply() }
}

export async function POST(request) {
  const env = process.env
  const raw = Buffer.from(await request.arrayBuffer())
  if (!lineSignatureOk(raw, request.headers.get('x-line-signature'), env.LINE_CHANNEL_SECRET)) return new Response('bad signature', { status: 401 })

  let events = []
  try { events = JSON.parse(raw.toString('utf8')).events || [] } catch { return new Response('bad body', { status: 400 }) }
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
  return Response.json({ ok: true })
}
