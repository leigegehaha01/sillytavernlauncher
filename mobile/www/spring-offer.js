// Display only. The selected tier and the amount payable come from the live quote.
;(function () {
  'use strict'
  const start = Date.parse('2027-01-01T01:00:00+08:00')
  const end = Date.parse('2027-02-21T00:00:00+08:00')
  const thresholds = Object.freeze([200, 1000, 2000])
  const discounts = Object.freeze([9, 8.5, 7.5])
  const rules = '单笔未满 200 无折扣 · ' + thresholds.map((n, i) => '满 ' + n + ' 享 ' + discounts[i] + ' 折').join(' · ')
  const dates = '2027 年 1 月 1 日 01:00 至 2 月 20 日（正月十五）'
  function phase(now = Date.now()) {
    return now >= end ? 'ended' : now < start ? 'preview' : 'active'
  }
  function message(state) {
    if (state === 'ended') return ''
    return '羊年迎新春' + (state === 'preview' ? '预告' : '') + ' · ' + dates + ' · ' + rules + ' · 折扣力度更大，多充值多打折哦！'
  }
  // The launcher often stays open for days. Recheck on resume and at both boundaries.
  function watch(notify) {
    let last = '', timer
    function update() {
      clearTimeout(timer)
      const now = Date.now()
      const current = phase(now)
      if (current !== last) {
        last = current
        notify(current)
      }
      if (current !== 'ended') {
        const next = current === 'preview' ? start : end
        timer = setTimeout(update, Math.min(3600000, next - now))
      }
    }
    update()
    window.addEventListener('pageshow', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pageshow', update)
      document.removeEventListener('visibilitychange', update)
    }
  }
  window.tavernSpring2027 = Object.freeze({ start, end, thresholds, discounts, rules, dates, phase, message, watch })
})()
