// Loads the rows an Orbit chat answer needs (see need() in lib/orbit.js).
// Used by api/orbit.js and the CLI's `orbit` preview. Service-role client.
const COLS = 'id,title,type,status,priority,start_date,due_date,lot_number,product_name,section,step,source,sheet_path,sheet_removed_at'
const MAX = 6000

async function all(build) {
  const out = []
  for (let start = 0; start < MAX; start += 1000) {
    const { data, error } = await build().order('id').range(start, start + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

// Postgres pattern-safe: letters, digits, Thai, + and -.
const safe = w => String(w).toLowerCase().replace(/[^a-z0-9฀-๿+-]/g, '')

export async function loadFor(supa, n) {
  const base = () => supa.from('work_tasks').select(COLS).is('sheet_removed_at', null)
  if (n.range) {
    const [from, to] = n.range
    return all(() => base().or(`and(due_date.gte.${from},due_date.lte.${to}),and(source.eq.manual,status.in.(pending,in_progress))`))
  }
  if (n.lots) {
    const [from, to] = n.lots
    return all(() => base().eq('source', 'sheet').eq('type', 'pv_lot').gte('due_date', from).lte('due_date', to))
  }
  if (n.products) {
    const [from, to] = n.products
    return all(() => base().eq('source', 'sheet').gte('due_date', from).lte('due_date', to))
  }
  if (n.own) return all(() => base().eq('source', 'manual').in('status', ['pending', 'in_progress']))
  if (n.search) {
    const { name, lot } = n.search
    const word = name.map(safe).filter(w => w.length >= 2).sort((a, b) => b.length - a.length)[0]
    if (word) return all(() => base().eq('source', 'sheet').or(`product_name.ilike.%${word}%,title.ilike.%${word}%`))
    if (lot) {
      const bare = lot.replace(/^0+/, '') || '0'
      return all(() => base().eq('source', 'sheet').in('lot_number', [...new Set([lot, bare, bare.padStart(2, '0'), bare.padStart(3, '0')])]))
    }
  }
  return []
}
