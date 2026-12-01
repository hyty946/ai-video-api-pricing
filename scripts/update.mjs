#!/usr/bin/env node
// Rebuilds data/prices.json, data/prices.csv and the tables in README.md.
//
//   node scripts/update.mjs            fetch live prices and rewrite the files
//   node scripts/update.mjs --check    exit 1 if the files would change
//
// Sources:
//   data/official.json   list prices of each maker's own API, checked by hand
//   OpenRouter           GET https://openrouter.ai/api/v1/videos/models
//   OwlRouter            GET https://owlrouter.ai/video-api-prices.json
//
// Everything is converted to one unit: US dollars per second of 16:9 video, for a
// request without a reference video.
import { readFile, writeFile } from 'node:fs/promises'

const root = new URL('..', import.meta.url)
const OPENROUTER_URL =
  process.env.OPENROUTER_URL || 'https://openrouter.ai/api/v1/videos/models'
const OWLROUTER_URL =
  process.env.OWLROUTER_URL || 'https://owlrouter.ai/video-api-prices.json'
const USER_AGENT =
  'ai-video-api-pricing (+https://github.com/hyty946/ai-video-api-pricing)'

// Pixels of a 16:9 frame at each resolution, to turn a price per token into a price
// per second. ByteDance bills Seedance by token and documents the count as
// seconds x width x height x frame rate / 1024, at 24 frames per second.
const FRAME = {
  '480p': [854, 480],
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '4k': [3840, 2160],
}
const RESOLUTIONS = ['480p', '720p', '768p', '1080p', '2k', '4k']
const tokensPerSecond = (resolution) => {
  const frame = FRAME[resolution]
  return frame ? (frame[0] * frame[1] * 24) / 1024 : null
}
const round = (value) => Math.round(value * 1e5) / 1e5
const slug = (name) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')

async function getJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.json()
}

// Rows from the hand-checked list of makers' own prices.
function officialRows(official) {
  return official.entries.flatMap((entry) =>
    Object.entries(entry.rates).flatMap(([resolution, rate]) => {
      let perSecond = rate
      let basis = 'listed per second'
      if (entry.unit === 'usd_per_million_tokens') {
        const tokens = tokensPerSecond(resolution)
        if (!tokens) return []
        perSecond = (rate * tokens) / 1e6
        basis = `$${rate} per 1M tokens x ${tokens.toLocaleString('en-US')} tokens per second`
      } else if (entry.unit === 'units_per_second') {
        perSecond = rate * entry.usd_per_unit
        basis = `${rate} units per second x $${entry.usd_per_unit} per unit`
      }
      return [
        {
          model: entry.model,
          provider: entry.provider,
          kind: 'maker',
          resolution,
          usd_per_second: round(perSecond),
          basis,
          source: entry.source,
          checked: entry.checked,
          ...(entry.note ? { note: entry.note } : {}),
        },
      ]
    })
  )
}

// OpenRouter lists a price per second ("duration_seconds_720p") or per token
// ("video_tokens_1080p"), with optional "_with_audio", "_without_audio" and
// "_with_video_input" parts. A model whose prices follow another pattern is skipped.
function openRouterRows(payload, today) {
  const rows = []
  for (const model of payload.data ?? []) {
    const skus = model.pricing_skus ?? {}
    const name = String(model.name ?? '').replace(/^[^:]+:\s*/, '')
    const offered = (model.supported_resolutions ?? []).map((item) =>
      String(item).toLowerCase()
    )
    if (!name || offered.length === 0) continue
    const parsed = []
    for (const [key, value] of Object.entries(skus)) {
      const match =
        /^(duration_seconds|video_tokens)(_with_audio|_without_audio)?(?:_(\d+p|\dk))?$/.exec(
          key
        )
      if (!match) continue
      parsed.push({
        unit: match[1],
        audio: match[2] ? match[2] === '_with_audio' : null,
        resolution: match[3] ?? null,
        price: Number(value),
      })
    }
    if (parsed.length === 0) continue
    // Sound on where the model has both prices, because that is the default request.
    const audioChoices = [true, null, false]
    for (const resolution of offered) {
      let pick
      for (const audio of audioChoices) {
        pick =
          parsed.find(
            (item) => item.audio === audio && item.resolution === resolution
          ) ??
          parsed.find((item) => item.audio === audio && item.resolution === null)
        if (pick) break
      }
      if (!pick || !(pick.price > 0)) continue
      let perSecond = pick.price
      let basis = 'listed per second'
      if (pick.unit === 'video_tokens') {
        const tokens = tokensPerSecond(resolution)
        if (!tokens) continue
        perSecond = pick.price * tokens
        basis = `$${round(pick.price * 1e6)} per 1M tokens x ${tokens.toLocaleString('en-US')} tokens per second`
      }
      rows.push({
        model: name,
        provider: 'OpenRouter',
        kind: 'aggregator',
        resolution,
        usd_per_second: round(perSecond),
        basis,
        source: `https://openrouter.ai/${model.id}`,
        checked: today,
        ...(pick.audio === true ? { note: 'With audio.' } : {}),
        model_id: model.id,
      })
    }
  }
  return rows
}

// OwlRouter serves its own list already converted to dollars per second.
function owlRouterRows(payload, today) {
  return (payload.models ?? [])
    // An entry without a readable name is a second listing of a model already here.
    .filter((model) => model.name && model.name !== model.id)
    .flatMap((model) =>
      model.rates.map((rate) => ({
        model: model.name,
        provider: 'OwlRouter',
        kind: 'aggregator',
        resolution: rate.resolution,
        usd_per_second: round(rate.usd_per_second),
        basis: rate.approximate
          ? 'worked out from token or credit billing'
          : 'listed per second',
        source: `https://owlrouter.ai${model.page ?? '/ai-video-api-pricing'}`,
        checked: today,
        model_id: model.id,
      }))
    )
}

const money = (value) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`

function readmeTables(rows) {
  const providers = [...new Set(rows.map((row) => row.provider))]
  const makers = providers.filter((name) =>
    rows.some((row) => row.provider === name && row.kind === 'maker')
  )
  const others = providers.filter((name) => !makers.includes(name)).sort()
  const models = [...new Set(rows.map((row) => row.model))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true })
  )
  const lines = []
  for (const model of models) {
    const own = rows.filter((row) => row.model === model)
    // A model only one source prices is in the data files, not in the README.
    if (new Set(own.map((row) => row.provider)).size < 2) continue
    const maker = own.find((row) => row.kind === 'maker')
    const columns = [
      ...(maker ? [maker.provider] : []),
      ...others.filter((name) => own.some((row) => row.provider === name)),
    ]
    lines.push(`### ${model}`, '')
    lines.push(`| Resolution | ${columns.join(' | ')} |`)
    lines.push(`| --- | ${columns.map(() => '---:').join(' | ')} |`)
    for (const resolution of RESOLUTIONS) {
      const atResolution = own.filter((row) => row.resolution === resolution)
      if (atResolution.length === 0) continue
      const cells = columns.map((name) => {
        const row = atResolution.find((item) => item.provider === name)
        return row ? `${money(row.usd_per_second)}/s` : '—'
      })
      lines.push(`| ${resolution} | ${cells.join(' | ')} |`)
    }
    const notes = own.filter((row) => row.kind === 'maker' && row.note)
    if (notes.length > 0) lines.push('', `${notes[0].provider}: ${notes[0].note}`)
    lines.push('')
  }
  return lines.join('\n').trimEnd()
}

function csv(rows) {
  const header = [
    'model',
    'provider',
    'kind',
    'resolution',
    'usd_per_second',
    'basis',
    'source',
    'checked',
  ]
  const cell = (value) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return `${[header, ...rows.map((row) => header.map((key) => row[key]))]
    .map((line) => line.map(cell).join(','))
    .join('\n')}\n`
}

const check = process.argv.includes('--check')
const today = new Date().toISOString().slice(0, 10)
const official = JSON.parse(
  await readFile(new URL('data/official.json', root), 'utf8')
)
const previous = JSON.parse(
  await readFile(new URL('data/prices.json', root), 'utf8').catch(() => '{}')
)
// A source that cannot be read keeps its last rows, so one outage does not empty a
// column. The rows keep the day they were last read.
const live = async (provider, load) => {
  try {
    return await load()
  } catch (error) {
    console.error(`${provider}: ${error.message}; keeping the last rows`)
    return (previous.rows ?? []).filter((row) => row.provider === provider)
  }
}
const rows = [
  ...officialRows(official),
  ...(await live('OpenRouter', async () =>
    openRouterRows(await getJson(OPENROUTER_URL), today)
  )),
  ...(await live('OwlRouter', async () =>
    owlRouterRows(await getJson(OWLROUTER_URL), today)
  )),
].sort(
  (a, b) =>
    a.model.localeCompare(b.model, 'en', { numeric: true }) ||
    RESOLUTIONS.indexOf(a.resolution) - RESOLUTIONS.indexOf(b.resolution) ||
    a.provider.localeCompare(b.provider)
)

// The day a row was checked moves only when its price does, so a day without price
// changes leaves the files as they are. Maker rows keep the day a person read them.
const key = (row) => `${slug(row.model)}|${row.provider}|${row.resolution}`
const before = new Map((previous.rows ?? []).map((row) => [key(row), row]))
const changes = []
for (const row of rows) {
  const old = before.get(key(row))
  if (old && old.usd_per_second === row.usd_per_second) {
    if (row.kind !== 'maker') row.checked = old.checked
  } else if (old) {
    changes.push(
      `${row.model} ${row.resolution} on ${row.provider}: ${money(old.usd_per_second)} -> ${money(row.usd_per_second)}`
    )
  } else if (previous.rows) {
    changes.push(
      `${row.model} ${row.resolution} on ${row.provider}: new, ${money(row.usd_per_second)}`
    )
  }
}
const now = new Set(rows.map(key))
for (const [id, row] of before) {
  if (!now.has(id)) {
    changes.push(`${row.model} ${row.resolution} on ${row.provider}: removed`)
  }
}

const body = { unit: 'USD per second of 16:9 video, no reference video', rows }
const json = `${JSON.stringify(body, null, 2)}\n`
const readme = await readFile(new URL('README.md', root), 'utf8')
const marker = /(<!-- prices:start -->)[\s\S]*(<!-- prices:end -->)/
if (!marker.test(readme)) throw new Error('README.md has no prices markers')
const nextReadme = readme.replace(
  marker,
  (_, start, end) => `${start}\n\n${readmeTables(rows)}\n\n${end}`
)
const same =
  json ===
    (await readFile(new URL('data/prices.json', root), 'utf8').catch(() => '')) &&
  nextReadme === readme
if (check) {
  console.log(same ? 'up to date' : 'out of date')
  process.exit(same ? 0 : 1)
}
await writeFile(new URL('data/prices.json', root), json)
await writeFile(new URL('data/prices.csv', root), csv(rows))
await writeFile(new URL('README.md', root), nextReadme)
console.log(`${rows.length} rows from ${new Set(rows.map((row) => row.provider)).size} providers`)
for (const line of changes) console.log(line)
