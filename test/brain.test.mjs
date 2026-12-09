import test from 'node:test'
import assert from 'node:assert/strict'
import { newPet, restore, catchUp, tick, react, innate, decide, greet, trySleep, describe, typicalHour, mood } from '../src/common/brain.js'

const H = 3600000
let seed = 11
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const at = (h, day = 9) => new Date(2026, 11, day, h, 0, 0).getTime()

test('пока закрыт: потребности тают, ночью он засыпает и восстанавливает силы', () => {
  const p = newPet(at(20))
  p.energy = 60
  const r = catchUp(p, at(9, 10)) // 13 часов, с ночью
  assert.ok(r.slept)
  assert.ok(p.food < 30, 'проголодался ' + p.food)
  assert.ok(p.energy > 90, 'выспался ' + p.energy)
  assert.equal(p.sleeping, false)
})

test('догонялка ограничена 72 часами и не уходит за 0…100', () => {
  const p = newPet(at(12))
  catchUp(p, at(12) + 30 * 24 * H)
  for (const k of ['food', 'energy', 'fun', 'love']) assert.ok(p[k] >= 0 && p[k] <= 100)
  assert.equal(p.food, 0)
})

test('обучение: частые подбрасывания делают его смелее, и он начинает это любить', () => {
  const p = newPet(at(12))
  const t0 = at(12)
  const first = innate(p, 'toss', t0)
  assert.ok(first < 0, 'сначала страшно')
  let lastSay
  for (let i = 0; i < 40; i++) lastSay = react(p, 'toss', t0 + i * 60000, rnd).say
  assert.ok(innate(p, 'toss', t0) > 0.2, 'теперь нравится')
  assert.ok(p.prefs.toss > 0, 'ожидание положительное')
  assert.ok(['Уиии!', 'Я лечу!', 'Ещё разок!'].includes(lastSay))
  assert.ok(describe(p, t0).some((l) => l.startsWith('Любит:') && l.includes('подбрасывать')))
})

test('тычки подряд копят обиду, поглаживание мирит', () => {
  const p = newPet(at(12))
  const t = at(12)
  let r
  for (let i = 0; i < 6; i++) r = react(p, 'poke', t + i * 500, rnd)
  assert.equal(r.anim, 'sulk')
  assert.ok(p.grudge > 0.2)
  assert.equal(mood(p) === 'обижен' || p.grudge <= 0.5, true)
  for (let i = 0; i < 4; i++) react(p, 'pet', t + 10000 + i * 3000, rnd)
  assert.ok(p.grudge <= 0.3, 'простил ' + p.grudge)
})

test('сильная тряска кружит голову, тик её проходит', () => {
  const p = newPet(at(12))
  const t = at(12)
  react(p, 'hard', t, rnd)
  const r = react(p, 'hard', t + 1000, rnd)
  assert.equal(r.anim, 'dizzy')
  tick(p, 20000, t + 21000)
  assert.ok(p.dizzy < 1)
})

test('кормление: голодный ест, сытый отказывается; спящего не кормят', () => {
  const p = newPet(at(12))
  p.food = 30
  assert.equal(react(p, 'feed', at(12), rnd).anim, 'eat')
  p.food = 95
  assert.equal(react(p, 'feed', at(12) + 5000, rnd).anim, 'sulk')
  p.sleeping = true
  p.food = 20
  react(p, 'feed', at(12) + 9000, rnd)
  assert.equal(p.food, 20)
})

test('сон: днём бодрый отказывается, ночью соглашается; в темноте почти всегда', () => {
  const p = newPet(at(14))
  p.energy = 90
  assert.equal(trySleep(p, at(14), rnd).ok, false)
  assert.equal(trySleep(p, at(14), rnd, true).ok, true)
  const q = newPet(at(23))
  q.energy = 90
  assert.equal(trySleep(q, at(23), rnd).ok, true)
})

test('привычки: узнаёт обычный час визитов', () => {
  const p = newPet(at(8, 1))
  for (let d = 1; d <= 7; d++) greet(p, at(19, d), 0, rnd)
  assert.equal(typicalHour(p), 19)
  assert.equal(p.visits, 7)
  // повторное открытие через 2 минуты — не новый визит
  assert.equal(greet(p, at(19, 7) + 120000, 0, rnd), null)
})

test('выбор поведения: голодный чаще просит есть, обиженный дуется', () => {
  const p = newPet(at(15))
  p.food = 5
  const counts = {}
  for (let i = 0; i < 400; i++) {
    const b = decide(p, at(15), rnd, { battery: 0.9 })
    counts[b.kind] = (counts[b.kind] || 0) + 1
  }
  assert.ok(counts.ask_food > 80, JSON.stringify(counts))
  const q = newPet(at(15))
  q.grudge = 0.9
  let sulk = 0
  for (let i = 0; i < 300; i++) if (decide(q, at(15), rnd, {}).kind === 'sulk') sulk++
  assert.ok(sulk > 50, 'sulk ' + sulk)
})

test('уровни растут от игры; сохранение и восстановление с новыми полями', () => {
  const p = newPet(at(12))
  const r = react(p, 'game', at(12), rnd, { score: 40 })
  assert.ok(r.levelUp)
  assert.equal(p.best, 40)
  const saved = JSON.parse(JSON.stringify(p))
  delete saved.traits.playful
  delete saved.said
  const q = restore(saved, at(13))
  assert.equal(q.level, p.level)
  assert.equal(q.traits.playful, 0.5)
  assert.deepEqual(q.said, {})
})
