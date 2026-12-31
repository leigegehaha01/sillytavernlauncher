import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

function fixture() {
  const timers = new Map()
  const window = new EventTarget()
  const document = new EventTarget()
  const clock = { now: () => Date.parse('2027-01-01T00:59:59.999+08:00') }
  runInNewContext(readFileSync(new URL('../mobile/www/spring-offer.js', import.meta.url), 'utf8'), {
    window, document, Date: { parse: Date.parse, now: () => clock.now() },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn },
    clearTimeout(id) { timers.delete(id) },
  })
  return { offer: window.tavernSpring2027, window, document, timers, clock }
}

test('Beijing start is inclusive and February 20 is included in full', () => {
  const { offer } = fixture()
  assert.equal(offer.phase(Date.parse('2026-12-31T16:59:59.999Z')), 'preview')
  assert.equal(offer.phase(Date.parse('2026-12-31T17:00:00Z')), 'active')
  assert.equal(offer.phase(Date.parse('2027-02-20T15:59:59.999Z')), 'active')
  assert.equal(offer.phase(Date.parse('2027-02-20T16:00:00Z')), 'ended')
  assert.deepEqual([...offer.thresholds], [200, 1000, 2000])
  assert.deepEqual([...offer.discounts], [9, 8.5, 7.5])
  assert.match(offer.message('preview'), /预告/)
  assert.doesNotMatch(offer.message('active'), /预告|满 500 享/)
  assert.match(offer.message('active'), /未满 200 无折扣.*满 200 享 9 折.*满 1000 享 8.5 折.*满 2000 享 7.5 折/)
  assert.equal(offer.message('ended'), '')
})

test('timer, resume and cleanup handle an open launcher without duplicate notices', () => {
  const { offer, window, document, timers, clock } = fixture()
  const seen = []
  const stop = offer.watch(phase => seen.push(phase))
  assert.deepEqual(seen, ['preview'])
  assert.deepEqual([...timers.values()], [1])
  clock.now = () => offer.start
  timers.keys().next().value()
  assert.deepEqual([...timers.values()], [3600000])
  window.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(seen, ['preview', 'active'])
  clock.now = () => offer.end
  document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(seen, ['preview', 'active', 'ended'])
  assert.equal(timers.size, 0)
  stop()
  clock.now = () => offer.start
  window.dispatchEvent(new Event('pageshow'))
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(seen.length, 3)
  assert.equal(timers.size, 0)
})
