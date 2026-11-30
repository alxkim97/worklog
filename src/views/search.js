import { state, searchResults, isSheet } from '../store.js'
import { isUpcoming } from '../../lib/rd.js'
import { today } from '../dates.js'
import { taskRow, prodChip, empty } from '../components.js'
import { esc, icon } from '../ui.js'

// Three buckets, no overlap; tap the lit chip again to show everything.
const KINDS = [['mine', 'Mine'], ['rd', 'R&D work'], ['prod', 'Production']]
const WHEN = [['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']]

function filters(counts) {
  return `
    <div class="search-filters">
      <div class="kind-chips" role="group" aria-label="Show">
        ${KINDS.map(([v, l]) => `<button type="button" class="kind-chip k-${v}${state.searchKind === v ? ' on' : ''}" data-act="search-kind" data-value="${v}" aria-pressed="${state.searchKind === v}">${esc(l)}<b>${counts[v]}</b></button>`).join('')}
      </div>
      <div class="seg small" role="radiogroup" aria-label="When">
        ${WHEN.map(([v, l]) => `<button type="button" role="radio" aria-checked="${state.searchWhen === v}" class="${state.searchWhen === v ? 'on' : ''}" data-act="search-when" data-value="${v}">${l}</button>`).join('')}
      </div>
    </div>`
}

// Results arrive upcoming first, then past: draw an "Earlier" line between.
function section(title, list, t, draw, wrap) {
  if (!list.length) return ''
  const up = list.filter(x => isUpcoming(x, t))
  const past = list.slice(up.length)
  const part = l => l.length ? `<div class="${wrap}">${l.map(draw).join('')}</div>` : ''
  return `<section class="card"><header class="card-head"><h2>${title}</h2><span class="muted">${list.length}</span></header>
    ${part(up)}${past.length ? `<div class="search-earlier">Earlier<span>${past.length}</span></div>${part(past)}` : ''}</section>`
}

export function renderSearch({ isPhone }) {
  const t = today()
  const q = state.search.trim()
  const { items, counts } = searchResults()
  const tasks = items.filter(x => !isSheet(x) || x.type === 'pv_lot')
  const prod = items.filter(x => isSheet(x) && x.type !== 'pv_lot')
  const filtered = !!state.searchKind || state.searchWhen !== 'all'
  return `
    <div class="search-view">
      ${isPhone ? `
        <label class="search-box big">${icon('search', 18)}
          <input type="search" id="search-input" placeholder="Search tasks, products, lots…" value="${esc(state.search)}" autocomplete="off">
        </label>` : ''}
      ${!q ? empty('Type to search everything: your tasks, products, lot numbers, notes.', '🔎') : `
        ${filters(counts)}
        ${items.length ? `
          ${section('Tasks', tasks, t, x => taskRow(x), 'list')}
          ${section('Production', prod, t, x => prodChip(x, { date: true }), 'chips')}`
        : filtered
          ? `${empty(`Nothing for “${esc(q)}” with these filters.`, '🔍')}<p class="search-reset"><button class="btn soft small" data-act="search-reset">Show all results</button></p>`
          : empty(`No matches for “${esc(q)}”.`, '🤷')}`}
    </div>`
}
