// Fetches official news feeds and writes site/news.json. Self-check: node update.mjs --test
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const FILE = new URL('site/news.json', import.meta.url)
const govuk = org => `https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=${org}&order=updated-newest`
const FEEDS = [
  { source: 'Ministry of Defence', topic: 'Defence', url: govuk('ministry-of-defence'), max: 15 },
  { source: '10 Downing Street', topic: 'Politics', url: govuk('prime-ministers-office-10-downing-street'), max: 8 },
  { source: 'UK Parliament', topic: 'Politics', url: 'https://bills.parliament.uk/rss/publicbills.rss', max: 8 },
]

const NAMED = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' }
const decode = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|nbsp|amp));/gi, (_, h, d, n) =>
  n ? NAMED[n.toLowerCase()] : String.fromCodePoint(h ? parseInt(h, 16) : +d))
const text = s => decode(decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const shorten = s => s.length <= 220 ? s : s.slice(0, 219).replace(/\s+\S*$/, '') + '…'

// shortcut: regex parsing fits these two simple feeds, use an XML parser if other feeds are added
export const parse = (xml, { source, topic, max }) =>
  [...xml.matchAll(/<(entry|item)\b([^>]*)>([\s\S]*?)<\/\1>/g)].flatMap(([, , attrs, body]) => {
    const tag = name => text(body.match(new RegExp(`<(?:\\w+:)?(?:${name})\\b[^>]*>([\\s\\S]*?)</`))?.[1] ?? '')
    const url = decode(body.match(/<link\b[^>]*href="([^"]+)"/)?.[1] ?? tag('link'))
    const stage = text(attrs.match(/stage="([^"]*)"/)?.[1] ?? '')
    const date = new Date(tag('updated'))
    const headline = tag('title').replace(/ \[HL\]$/, '')
    if (!headline || isNaN(date) || !/^https:\/\/(www\.gov\.uk|bills\.parliament\.uk)\//.test(url)) return []
    return [{ source, topic, headline, url, date: date.toISOString(), summary: shorten((stage && `Now at: ${stage}. `) + tag('summary|description')) }]
  }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, max)

const main = async () => {
  const old = JSON.parse(await readFile(FILE, 'utf8')).stories
  let failed = 0
  const lists = await Promise.all(FEEDS.map(async feed => {
    try {
      const res = await fetch(feed.url, { signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw Error(`HTTP ${res.status}`)
      const stories = parse(await res.text(), feed)
      if (!stories.length) throw Error('no stories found')
      return stories
    } catch (e) {
      failed++
      console.error(`${feed.source}: ${e.message}. Keeping its previous stories.`)
      return old.filter(s => s.source === feed.source)
    }
  }))
  if (failed === FEEDS.length) throw Error('Every feed failed, so nothing was changed.')
  const stories = lists.flat().sort((a, b) => b.date.localeCompare(a.date))
  await writeFile(FILE, JSON.stringify({ updated: new Date().toISOString(), stories }, null, 1) + '\n')
  console.log(`${stories.length} stories saved`)
}

const test = () => {
  const atom = `<feed><title>Feed</title><link href="https://www.gov.uk/x"/><entry><id>1</id><updated>2026-12-14T16:11:59Z</updated><link rel="alternate" type="text/html" href="https://www.gov.uk/a?b=1&amp;c=2"/><title>Drones &amp; bases</title><summary type="html">&lt;p&gt;It&amp;#39;s new&lt;/p&gt;</summary></entry>
    <entry><updated>2026-12-15T00:00:00Z</updated><link href="javascript:alert(1)"/><title>Bad link</title></entry><entry><updated>soon</updated><link href="https://www.gov.uk/b"/><title>Bad date</title></entry></feed>`
  assert.deepEqual(parse(atom, { source: 'S', topic: 'Defence', max: 9 }), [{ source: 'S', topic: 'Defence', headline: 'Drones & bases', url: 'https://www.gov.uk/a?b=1&c=2', date: '2026-12-14T16:11:59.000Z', summary: "It's new" }])
  const rss = `<rss><item p4:stage="2nd reading"><guid isPermaLink="true">x</guid><link>https://bills.parliament.uk/bills/4316</link><title>Finance Bill [HL]</title><description><![CDATA[A Bill about finance.]]></description><a10:updated>2026-12-16T23:50:22Z</a10:updated></item></rss>`
  const [bill] = parse(rss, { source: 'P', topic: 'Politics', max: 9 })
  assert.equal(bill.headline, 'Finance Bill')
  assert.equal(bill.summary, 'Now at: 2nd reading. A Bill about finance.')
  assert.equal(bill.url, 'https://bills.parliament.uk/bills/4316')
  assert.ok(shorten('word '.repeat(99)).length <= 220)
  console.log('ok')
}

await (process.argv.includes('--test') ? test() : main())
