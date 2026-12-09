// Распознавание движений на синтетическом акселерометре (как на браслете: ~16 Гц, интервал «ui»).
import test from 'node:test'
import assert from 'node:assert/strict'
import { newMotion, feed, calibrateFace } from '../src/common/motion.js'

const DT = 60

// Генератор сигнала: тяжесть g по осям + добавка. unit — 9.8 (м/с²) или 1 (g).
function run(m, ms, fn, t0 = 0, unit = 9.8) {
  const out = []
  for (let t = t0; t < t0 + ms; t += DT) {
    const [x, y, z] = fn(t)
    const ev = feed(m, x * unit, y * unit, z * unit, t)
    for (const e of ev) out.push({ ...e, at: t })
  }
  return out
}

const still = () => [0, 0, 1]
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

test('покой: никаких событий, G подстраивается под единицы датчика', () => {
  for (const unit of [9.8, 1]) {
    const m = newMotion()
    const ev = run(m, 5000, still, 0, unit)
    assert.equal(ev.length, 0)
    assert.ok(Math.abs(m.G - unit) < unit * 0.01)
    assert.ok(m.still > 4000)
  }
})

test('тряска: событие shake, сильная — power 2', () => {
  const m = newMotion()
  run(m, 1000, still)
  const ev = run(m, 2000, () => [(rnd() - 0.5) * 2.4, (rnd() - 0.5) * 2.4, 1 + (rnd() - 0.5) * 2.4], 1000)
  const shakes = ev.filter((e) => e.t === 'shake')
  assert.ok(shakes.length >= 1, 'есть тряска')
  const m2 = newMotion()
  run(m2, 1000, still)
  const ev2 = run(m2, 2000, () => [(rnd() - 0.5) * 6, (rnd() - 0.5) * 6, 1 + (rnd() - 0.5) * 6], 1000)
  assert.ok(ev2.some((e) => e.t === 'shake' && e.power === 2), 'сильная тряска')
  assert.ok(!ev.concat(ev2).some((e) => e.t === 'step'), 'тряска — не шаги')
})

test('ходьба: ~2 шага в секунду дают walk on, шаги и walk off после остановки', () => {
  const m = newMotion()
  run(m, 1000, still)
  // при ходьбе модуль ускорения колеблется ~±0.3 g с частотой шагов
  const ev = run(m, 10000, (t) => [0.1 * Math.sin(t / 300), 0, 1 + 0.3 * Math.sin((2 * Math.PI * t) / 520)], 1000)
  assert.ok(ev.some((e) => e.t === 'walk' && e.on))
  const steps = ev.filter((e) => e.t === 'step').reduce((s, e) => s + e.n, 0)
  assert.ok(steps >= 16 && steps <= 21, 'шагов ' + steps)
  const after = run(m, 4000, still, 11000)
  assert.ok(after.some((e) => e.t === 'walk' && !e.on))
})

test('подбросили: короткая невесомость → toss', () => {
  const m = newMotion()
  run(m, 1000, still)
  const ev = run(m, 300, () => [0, 0, 0.05], 1000)
  assert.deepEqual(ev.map((e) => e.t), ['toss'])
})

test('наклон: tilt > 0, когда опущен правый край', () => {
  const m = newMotion()
  const a = (30 * Math.PI) / 180
  run(m, 3000, () => [-Math.sin(a), 0, Math.cos(a)])
  assert.ok(Math.abs(m.tilt - 0.5) < 0.05, 'tilt ' + m.tilt)
})

test('экраном вниз и обратно; знак «верха» берётся из касания', () => {
  const m = newMotion()
  run(m, 1000, still)
  let ev = run(m, 2000, () => [0, 0, -1], 1000)
  assert.ok(ev.some((e) => e.t === 'facedown' && e.on))
  ev = run(m, 1500, still, 3000)
  assert.ok(ev.some((e) => e.t === 'facedown' && !e.on))
  // датчик с обратным знаком z: человек касается экрана, когда z < 0
  const m2 = newMotion()
  run(m2, 1000, () => [0, 0, -1])
  calibrateFace(m2)
  assert.equal(m2.faceSign, -1)
  ev = run(m2, 2000, () => [0, 0, 1], 1000)
  assert.ok(ev.some((e) => e.t === 'facedown' && e.on))
})
