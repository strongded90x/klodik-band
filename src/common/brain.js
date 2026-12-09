// «Мозг» Клодика: потребности, эмоции, характер, привычки хозяина и выбор поведения.
//
// Потребности (0…100): сытость, бодрость, веселье, ласка — тают со временем, и пока
// приложение закрыто тоже (догоняем при открытии, ночью он сам ложится спать).
// Эмоция — валентность val (−1…1) и возбуждение aro (0…1): тянутся к «базе» из потребностей,
// а события толкают их.
// Обучение: на каждое воздействие (гладить, трясти, подбрасывать…) есть врождённая реакция,
// которая зависит от характера и состояния. Ожидание prefs[вид] — сглаженный опыт:
// он подмешивается к реакции (предвкушение) и показывается в «Что он любит».
// Характер дрейфует от опыта: часто трясут/подбрасывают — смелеет и начинает это любить,
// гладят — становится ласковее, играют — игривее, достают тычками — копит обиду.
// Привычки: гистограмма часов, когда его открывают, — по ней он узнаёт «наше обычное время».
// Выбор поведения — взвешенная лотерея по полезности (utility AI) с долей случайности.

import { LINES, pick } from './speech.js'
import { clamp } from './motion.js'

var HOUR = 3600000
var AWAKE = { food: -7, energy: -5, fun: -6, love: -4 } // в час
var ASLEEP = { food: -3, energy: 22, fun: -1, love: -1 }
var NEEDS = ['food', 'energy', 'fun', 'love']
export var KINDS = ['pet', 'poke', 'shake', 'hard', 'toss', 'walk', 'feed', 'game', 'slide']
var KIND_RU = {
  pet: 'гладить', poke: 'тыкать', shake: 'трясти', hard: 'сильно трясти', toss: 'подбрасывать',
  walk: 'гулять', feed: 'есть', game: 'играть', slide: 'кататься'
}
var MAX_CATCHUP = 72 * HOUR

export function newPet(now) {
  var prefs = {}
  var count = {}
  for (var i = 0; i < KINDS.length; i++) {
    prefs[KINDS[i]] = 0
    count[KINDS[i]] = 0
  }
  var hours = []
  for (var h = 0; h < 24; h++) hours.push(0)
  return {
    v: 1, born: now, last: now, lastVisit: 0, visits: 0,
    food: 70, energy: 80, fun: 60, love: 50,
    val: 0.2, aro: 0.4, grudge: 0, dizzy: 0,
    sleeping: false, sleepSince: 0,
    xp: 0, level: 1,
    traits: { brave: 0.3, cuddly: 0.5, playful: 0.5 },
    prefs: prefs, count: count, hours: hours,
    steps: 0, stepsDay: 0, day: dayKey(now),
    best: 0, games: 0, mem: [], pokes: [], nov: {}, said: {}
  }
}

// Сохранённый питомец + недостающие поля из свежего (после обновлений приложения)
export function restore(saved, now) {
  var p = newPet(now)
  if (!saved || typeof saved !== 'object') return p
  for (var k in saved) {
    if (!Object.prototype.hasOwnProperty.call(saved, k)) continue
    var v = saved[k]
    if (v && typeof v === 'object' && !isArray(v) && p[k] && typeof p[k] === 'object' && !isArray(p[k])) {
      for (var j in v) p[k][j] = v[j]
    } else p[k] = v
  }
  if (!isArray(p.hours) || p.hours.length !== 24) p.hours = newPet(now).hours
  return p
}

export function dayKey(t) {
  var d = new Date(t)
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
}

function isNight(h) {
  return h >= 23 || h < 7
}

function rollDay(pet, now) {
  var k = dayKey(now)
  if (pet.day !== k) {
    pet.day = k
    pet.stepsDay = 0
  }
}

function applyRates(pet, hours) {
  var r = pet.sleeping ? ASLEEP : AWAKE
  for (var i = 0; i < NEEDS.length; i++) {
    var n = NEEDS[i]
    pet[n] = clamp(pet[n] + r[n] * hours, 0, 100)
  }
}

// Пока приложение было закрыто: живём по 10 минут, засыпаем ночью или без сил, просыпаемся бодрыми.
export function catchUp(pet, now) {
  var away = now - pet.last
  if (!(away > 5000)) {
    pet.last = now
    return { away: 0, slept: false }
  }
  var t = pet.last
  var end = Math.min(now, t + MAX_CATCHUP)
  var slept = false
  while (t < end) {
    var step = Math.min(10 * 60000, end - t)
    var h = new Date(t).getHours()
    if (!pet.sleeping && (pet.energy < 20 || (isNight(h) && pet.energy < 75))) {
      pet.sleeping = true
      pet.sleepSince = t
    } else if (pet.sleeping && pet.energy >= 98 && !isNight(h)) pet.sleeping = false
    if (pet.sleeping) slept = true
    applyRates(pet, step / HOUR)
    pet.grudge *= Math.exp(-step / (2 * HOUR))
    t += step
  }
  pet.dizzy = 0
  pet.val = baseVal(pet)
  pet.aro = pet.sleeping ? 0.1 : 0.3
  pet.last = now
  rollDay(pet, now)
  return { away: away, slept: slept }
}

export function baseVal(pet) {
  var avg = (pet.food * 1.2 + pet.energy + pet.fun + pet.love) / 4.2
  return clamp((avg - 50) / 50 * 0.7 - pet.grudge * 0.6 - (pet.dizzy >= 1 ? 0.3 : 0), -1, 1)
}

// Живое время (приложение открыто). Возвращает события: 'wake', 'levelUp'.
export function tick(pet, dt, now) {
  var ev = []
  var s = dt / 1000
  applyRates(pet, dt / HOUR)
  pet.dizzy = Math.max(0, pet.dizzy - 0.12 * s)
  pet.grudge *= Math.exp(-dt / (10 * 60000))
  var base = baseVal(pet)
  pet.val += (base - pet.val) * Math.min(1, 0.03 * s)
  var aroT = pet.sleeping ? 0.08 : 0.25 + (pet.fun < 30 ? 0.1 : 0)
  pet.aro += (aroT - pet.aro) * Math.min(1, 0.06 * s)
  if (pet.sleeping && pet.energy >= 100) {
    pet.sleeping = false
    ev.push('wake')
  }
  pet.last = now
  rollDay(pet, now)
  return ev
}

// Врождённая реакция на воздействие с учётом характера и состояния (−1…1)
export function innate(pet, kind, now) {
  var t = pet.traits
  var v = 0
  if (kind === 'pet') v = 0.35 + t.cuddly * 0.4 + (pet.love < 40 ? 0.2 : 0) - pet.grudge * 0.3
  else if (kind === 'poke') v = 0.15 - recentPokes(pet, now) * 0.12
  else if (kind === 'shake' || kind === 'hard') {
    v = -0.35 + t.playful * 0.5 + t.brave * 0.45 - (pet.food > 85 ? 0.25 : 0) - (pet.sleeping ? 0.6 : 0) - pet.dizzy * 0.3
    if (kind === 'hard') v -= 0.35
  } else if (kind === 'toss') v = -0.4 + t.brave * 1.0 + t.playful * 0.2 - (pet.sleeping ? 0.5 : 0)
  else if (kind === 'walk') v = 0.3 + t.playful * 0.2 - (pet.energy < 20 ? 0.4 : 0)
  else if (kind === 'feed') v = pet.food < 40 ? 0.7 : pet.food < 75 ? 0.35 : pet.food < 90 ? 0.05 : -0.3
  else if (kind === 'game') v = 0.4 + t.playful * 0.4 - (pet.energy < 15 ? 0.4 : 0)
  else if (kind === 'slide') v = -0.2 + t.brave * 0.6
  return clamp(v, -1, 1)
}

function recentPokes(pet, now) {
  var keep = []
  for (var i = 0; i < pet.pokes.length; i++) if (now - pet.pokes[i] < 8000) keep.push(pet.pokes[i])
  pet.pokes = keep
  return keep.length
}

function remember(pet, k, now, extra) {
  pet.mem.push({ k: k, t: now, x: extra || 0 })
  if (pet.mem.length > 8) pet.mem.shift()
}

function addXp(pet, n, out) {
  pet.xp += n
  while (pet.xp >= pet.level * 40) {
    pet.xp -= pet.level * 40
    pet.level++
    out.levelUp = true
    remember(pet, 'level', pet.last, pet.level)
  }
}

function drift(pet, name, d) {
  pet.traits[name] = clamp(pet.traits[name] + d, 0, 1)
}

// Воздействие человека → ответ: {anim, say, vibe, dur, wake, sleep, levelUp, feel}
// info: {power, n (шагов), score}
export function react(pet, kind, now, rnd, info) {
  info = info || {}
  rnd = rnd || Math.random
  if (kind === 'poke') pet.pokes.push(now)
  var inn = innate(pet, kind, now)
  var expect = pet.prefs[kind] || 0
  var last = pet.nov[kind] || 0
  var fresh = clamp((now - last) / 20000, 0.35, 1) // привыкание к одному и тому же
  pet.nov[kind] = now
  var feel = clamp((inn * 0.7 + expect * 0.3) * (inn < 0 ? 1 : 0.5 + 0.5 * fresh), -1, 1)
  pet.val = clamp(pet.val + feel * 0.5, -1, 1)
  pet.aro = clamp(pet.aro + Math.abs(feel) * 0.3 + 0.1, 0, 1)
  pet.prefs[kind] = clamp(expect + (inn - expect) * 0.15, -1, 1)
  pet.count[kind] = (pet.count[kind] || 0) + 1
  var out = { anim: 'idle', say: null, vibe: null, dur: 1500, feel: feel }
  var wasAsleep = pet.sleeping

  if (kind === 'pet') {
    pet.love = clamp(pet.love + 8 * fresh, 0, 100)
    pet.fun = clamp(pet.fun + 2, 0, 100)
    drift(pet, 'cuddly', 0.01)
    addXp(pet, 1, out)
    if (wasAsleep) {
      out.anim = 'sleep_blush'
      out.say = rnd() < 0.4 ? pick(LINES.petSleep, rnd) : null
    } else {
      out.anim = 'pet'
      out.dur = 1800
      if (pet.grudge > 0.3) {
        pet.grudge = Math.max(0, pet.grudge - 0.2)
        out.say = pet.grudge <= 0.3 ? pick(LINES.forgive, rnd) : pick(LINES.sulk, rnd)
        if (pet.grudge > 0.3) out.anim = 'sulk'
      } else out.say = rnd() < 0.5 ? pick(LINES.pet, rnd) : null
    }
  } else if (kind === 'poke') {
    var n = pet.pokes.length
    if (wasAsleep) {
      wake(pet, now, out)
      pet.val = clamp(pet.val - 0.2, -1, 1)
      out.say = pick(LINES.wakeBad, rnd)
      out.anim = 'sulk'
    } else if (n >= 5) {
      pet.grudge = clamp(pet.grudge + 0.25, 0, 1)
      drift(pet, 'cuddly', -0.01)
      out.anim = 'sulk'
      out.dur = 2500
      out.say = pick(LINES.pokeAngry, rnd)
    } else {
      pet.fun = clamp(pet.fun + 1, 0, 100)
      out.anim = rnd() < 0.5 ? 'look' : 'happy'
      out.dur = 900
      out.say = pick(LINES.poke, rnd)
    }
  } else if (kind === 'shake' || kind === 'hard') {
    var power = kind === 'hard' ? 2 : 1
    pet.dizzy = clamp(pet.dizzy + power * 0.35, 0, 2)
    if (feel > 0) pet.fun = clamp(pet.fun + 4 * power, 0, 100)
    pet.food = clamp(pet.food - 0.5 * power, 0, 100)
    drift(pet, 'brave', pet.dizzy >= 1 ? -0.008 : 0.012 * power)
    drift(pet, 'playful', 0.004)
    if (kind === 'hard') remember(pet, 'hard', now)
    out.vibe = 'short'
    if (wasAsleep) {
      wake(pet, now, out)
      out.anim = 'scared'
      out.say = pick(LINES.shakeHate, rnd)
      out.dur = 1500
    } else if (pet.dizzy >= 1) {
      out.anim = 'dizzy'
      out.dur = 3000
      out.say = pick(LINES.dizzy, rnd)
    } else if (feel > 0.15) {
      out.anim = 'happy'
      out.say = pick(LINES.shakeLove, rnd)
      addXp(pet, 1, out)
    } else if (feel > -0.15) {
      out.anim = 'scared'
      out.dur = 1000
      out.say = pick(LINES.shakeOk, rnd)
    } else {
      out.anim = 'scared'
      out.dur = 1800
      out.say = pick(LINES.shakeHate, rnd)
    }
  } else if (kind === 'toss') {
    drift(pet, 'brave', 0.02)
    remember(pet, 'toss', now, feel > 0 ? 1 : -1)
    if (wasAsleep) wake(pet, now, out)
    out.anim = 'jump'
    out.dur = 1200
    out.say = pick(feel > 0 ? LINES.tossLove : LINES.tossHate, rnd)
    if (feel > 0) {
      pet.fun = clamp(pet.fun + 6, 0, 100)
      addXp(pet, 2, out)
    }
  } else if (kind === 'walk') {
    // info.n шагов (или 0 — начали идти)
    var steps = info.n || 0
    pet.steps += steps
    pet.stepsDay += steps
    pet.fun = clamp(pet.fun + steps * 0.03, 0, 100)
    pet.food = clamp(pet.food - steps * 0.008, 0, 100)
    pet.energy = clamp(pet.energy - steps * 0.006, 0, 100)
    drift(pet, 'playful', steps * 0.0002)
    addXp(pet, steps / 25, out)
    if (wasAsleep && !steps) wake(pet, now, out)
    out.anim = 'walk'
    out.dur = 1500
    if (!steps) {
      out.say = pick(LINES.walkStart, rnd)
      if (!pet.said.walkDay || pet.said.walkDay !== pet.day) {
        pet.said.walkDay = pet.day
        remember(pet, 'walk', now)
      }
    }
  } else if (kind === 'feed') {
    if (wasAsleep) {
      out.anim = 'sleep0'
      out.say = pick(LINES.feedSleep, rnd)
    } else if (pet.food > 90) {
      out.anim = 'sulk'
      out.say = pick(LINES.feedFull, rnd)
      pet.food = clamp(pet.food + 3, 0, 100)
    } else {
      pet.food = clamp(pet.food + 25, 0, 100)
      pet.energy = clamp(pet.energy + 3, 0, 100)
      out.anim = 'eat'
      out.dur = 2400
      out.say = pick(LINES.feed, rnd)
      addXp(pet, 2, out)
    }
  } else if (kind === 'game') {
    var score = info.score || 0
    pet.fun = clamp(pet.fun + Math.min(35, 8 + score * 2), 0, 100)
    pet.food = clamp(pet.food + Math.min(20, score), 0, 100)
    pet.energy = clamp(pet.energy - 6, 0, 100)
    pet.games++
    drift(pet, 'playful', 0.02)
    addXp(pet, 3 + score, out)
    var record = score > pet.best
    if (record) {
      pet.best = score
      remember(pet, 'record', now, score)
    }
    out.anim = record || score >= 10 ? 'dance' : 'happy'
    out.dur = 2500
    out.say = record && score > 0 ? 'Рекорд: ' + score + '!' : pick(score >= 10 ? LINES.gameGood : LINES.gameMeh, rnd)
  } else if (kind === 'slide') {
    drift(pet, 'brave', 0.004)
    if (feel > 0) pet.fun = clamp(pet.fun + 1, 0, 100)
    out.anim = info.dir < 0 ? 'lean_l' : 'lean_r'
    out.dur = 900
    out.say = rnd() < 0.5 ? pick(feel > 0 ? LINES.slideLove : LINES.slideHate, rnd) : null
  }
  if (out.levelUp) {
    out.say = pick(LINES.levelUp, rnd) + ' Ур. ' + pet.level
    out.vibe = 'long'
    out.anim = 'dance'
    out.dur = 2500
  }
  return out
}

function wake(pet, now, out) {
  pet.sleeping = false
  out.wake = true
}

// Уложить спать (кнопка или браслет экраном вниз). force — темно: засыпает почти всегда.
export function trySleep(pet, now, rnd, force) {
  rnd = rnd || Math.random
  var h = new Date(now).getHours()
  var willing = pet.energy < 70 || isNight(h) || (force && pet.energy < 95)
  if (!willing) return { ok: false, say: pick(LINES.sleepNo, rnd), anim: 'sulk' }
  pet.sleeping = true
  pet.sleepSince = now
  return { ok: true, say: pick(force ? LINES.dark : LINES.sleepYes, rnd), anim: 'sleep' }
}

// Разбудить: выспался или нет
export function wakeUp(pet, now, rnd) {
  rnd = rnd || Math.random
  pet.sleeping = false
  if (now - pet.sleepSince < 60000) return { say: pick(LINES.peek, rnd), anim: 'look' }
  var short = now - pet.sleepSince < 5 * 60000 && pet.energy < 60
  if (short) pet.val = clamp(pet.val - 0.15, -1, 1)
  return { say: pick(short ? LINES.wakeBad : LINES.wakeGood, rnd), anim: short ? 'sulk' : 'happy' }
}

// Встреча при открытии: учит часы визитов, вспоминает, сколько не виделись.
export function greet(pet, now, away, rnd) {
  rnd = rnd || Math.random
  var h = new Date(now).getHours()
  var gap = pet.lastVisit ? now - pet.lastVisit : 0
  var typical = typicalHour(pet)
  var visit = !pet.lastVisit || gap > 10 * 60000
  if (visit) {
    pet.visits++
    pet.hours[h]++
  }
  pet.lastVisit = now
  if (!visit) return null
  if (pet.sleeping) return { say: rnd() < 0.5 ? 'Хрр…' : null, anim: 'sleep' }
  if (pet.visits === 1) return { say: 'Привет! Я Клодик.', anim: 'wave' }
  if (gap > 24 * HOUR) return { say: pick(LINES.missed, rnd), anim: 'sad' }
  if (gap > 6 * HOUR) {
    return { say: 'Не виделись ' + Math.floor(gap / HOUR) + ' ч!', anim: 'wave' }
  }
  if (h < 5) return { say: pick(LINES.night, rnd), anim: 'think' }
  if (h < 11 && (!pet.said.morning || pet.said.morning !== pet.day)) {
    pet.said.morning = pet.day
    return { say: pick(LINES.morning, rnd), anim: 'wave' }
  }
  if (pet.visits > 6 && typical === h) return { say: pick(LINES.usual, rnd), anim: 'happy' }
  return { say: pick(LINES.hello, rnd), anim: 'wave' }
}

export function typicalHour(pet) {
  var best = -1
  var bestN = 0
  for (var h = 0; h < 24; h++) {
    if (pet.hours[h] > bestN) {
      bestN = pet.hours[h]
      best = h
    }
  }
  return bestN >= 3 ? best : -1
}

// Что делать, пока его никто не трогает. ctx: {battery (0…1), hour}
export function decide(pet, now, rnd, ctx) {
  rnd = rnd || Math.random
  ctx = ctx || {}
  var h = typeof ctx.hour === 'number' ? ctx.hour : new Date(now).getHours()
  var t = pet.traits
  var opts = [
    ['idle', 1.0],
    ['wander', 0.5 + pet.aro * 0.8 + t.playful * 0.3],
    ['look', 0.6],
    ['think', 0.35 + (1 - pet.aro) * 0.3],
    ['chatter', 0.4]
  ]
  if (pet.food < 40) opts.push(['ask_food', ((40 - pet.food) / 40) * 3 + 0.3])
  if (pet.fun < 40) opts.push(['ask_play', ((40 - pet.fun) / 40) * 2.2 * (0.5 + t.playful) + 0.2])
  if (pet.love < 35) opts.push(['ask_love', ((35 - pet.love) / 35) * 2 * (0.5 + t.cuddly) + 0.2])
  if (pet.energy < 30 || isNight(h)) opts.push(['nap', (pet.energy < 30 ? ((30 - pet.energy) / 30) * 3 : 0) + (isNight(h) ? 0.8 : 0)])
  if (pet.val > 0.35 && pet.aro > 0.3) opts.push(['dance', pet.val * 1.4])
  if (pet.energy > 25 && pet.energy < 75 && h >= 7 && h < 13) opts.push(['coffee', 0.7])
  if (pet.grudge > 0.35) opts.push(['sulk', pet.grudge * 3])
  if (pet.mem.length) opts.push(['memory', 0.35])
  if (typeof ctx.battery === 'number' && ctx.battery < 0.2 && now - (pet.said.battery || 0) > 15 * 60000) opts.push(['battery', 2])
  if (pet.val > 0.4) opts.push(['happy', 0.5])

  var total = 0
  for (var i = 0; i < opts.length; i++) {
    opts[i][1] = Math.pow(Math.max(0, opts[i][1]), 1.5)
    total += opts[i][1]
  }
  var r = rnd() * total
  var kind = opts[opts.length - 1][0]
  for (var j = 0; j < opts.length; j++) {
    r -= opts[j][1]
    if (r <= 0) {
      kind = opts[j][0]
      break
    }
  }
  return behavior(pet, kind, now, rnd)
}

function behavior(pet, kind, now, rnd) {
  var b = { kind: kind, anim: 'idle', dur: 3000 + Math.floor(rnd() * 3000), say: null, then: null }
  if (kind === 'wander') {
    b.anim = 'walk'
    b.walkTo = rnd()
    b.dur = 4000
  } else if (kind === 'look') {
    b.anim = 'look'
    b.dur = 2500
  } else if (kind === 'think') {
    b.anim = 'think'
    b.dur = 4000
    b.say = pick(LINES.thinkVerbs, rnd)
    b.then = pick(LINES.thinkResults, rnd)
  } else if (kind === 'chatter') {
    b.say = pick(LINES.chatter, rnd)
  } else if (kind === 'ask_food') {
    b.anim = pet.food < 20 ? 'sad' : 'look'
    b.say = pick(LINES.hungry, rnd)
  } else if (kind === 'ask_play') {
    b.anim = 'wave'
    b.say = pick(LINES.bored, rnd)
  } else if (kind === 'ask_love') {
    b.anim = 'sad'
    b.say = pick(LINES.lonely, rnd)
  } else if (kind === 'nap') {
    b.anim = 'sleep'
    b.say = pick(LINES.sleepy, rnd)
    b.sleep = true
  } else if (kind === 'dance') {
    b.anim = 'dance'
    b.say = rnd() < 0.4 ? pick(LINES.happy, rnd) : null
  } else if (kind === 'coffee') {
    b.anim = 'coffee'
    b.dur = 4500
    b.say = pick(LINES.coffee, rnd)
  } else if (kind === 'sulk') {
    b.anim = 'sulk'
    b.say = pick(LINES.sulk, rnd)
  } else if (kind === 'memory') {
    b.say = memoryLine(pet, rnd)
    b.anim = 'think'
  } else if (kind === 'battery') {
    pet.said.battery = now
    b.anim = 'sad'
    b.say = pick(LINES.battery, rnd)
  } else if (kind === 'happy') {
    b.anim = 'happy'
    b.say = pick(LINES.happy, rnd)
  }
  return b
}

export function memoryLine(pet, rnd) {
  var m = pet.mem[Math.floor(rnd() * pet.mem.length) % pet.mem.length]
  if (!m) return pick(LINES.chatter, rnd)
  if (m.k === 'toss') return pet.prefs.toss > 0 ? 'Помнишь, я летал? Круто!' : 'Не подбрасывай меня…'
  if (m.k === 'hard') return pet.prefs.hard > 0 ? 'Потряси ещё как тогда!' : 'Ты меня так тряс…'
  if (m.k === 'record') return 'Мой рекорд — ' + pet.best + '!'
  if (m.k === 'walk') return 'Классно мы гуляли!'
  if (m.k === 'level') return 'Я уже ' + pet.level + ' уровня!'
  return pick(LINES.chatter, rnd)
}

export function mood(pet) {
  if (pet.sleeping) return 'спит'
  if (pet.dizzy >= 1) return 'кружится голова'
  if (pet.grudge > 0.5) return 'обижен'
  if (pet.food < 20) return 'голоден'
  if (pet.energy < 20) return 'устал'
  if (pet.love < 20) return 'скучает по тебе'
  if (pet.val > 0.5) return 'счастлив'
  if (pet.val > 0.1) return 'доволен'
  if (pet.val > -0.3) return 'так себе'
  return 'грустит'
}

// Строки для экрана «Мысли»
export function describe(pet, now) {
  var t = pet.traits
  var days = Math.floor((now - pet.born) / (24 * HOUR))
  var lines = []
  lines.push('Настроение: ' + mood(pet))
  lines.push('Ур. ' + pet.level + ' · ' + (days ? days + ' дн.' : 'родился сегодня'))
  lines.push('Шагов сегодня: ' + pet.stepsDay)
  lines.push(
    (t.brave > 0.6 ? 'смелый' : t.brave < 0.35 ? 'осторожный' : 'храбрится') + ', ' +
    (t.cuddly > 0.6 ? 'ласковый' : t.cuddly < 0.35 ? 'независимый' : 'дружелюбный') + ', ' +
    (t.playful > 0.6 ? 'игривый' : t.playful < 0.35 ? 'спокойный' : 'любопытный'))
  var known = []
  for (var i = 0; i < KINDS.length; i++) if (pet.count[KINDS[i]] >= 2) known.push(KINDS[i])
  known.sort(function (a, b) { return pet.prefs[b] - pet.prefs[a] })
  var likes = []
  var hates = []
  for (var j = 0; j < known.length; j++) {
    if (pet.prefs[known[j]] > 0.1 && likes.length < 2) likes.push(KIND_RU[known[j]])
  }
  for (var k = known.length - 1; k >= 0; k--) {
    if (pet.prefs[known[k]] < -0.1 && hates.length < 2) hates.push(KIND_RU[known[k]])
  }
  lines.push('Любит: ' + (likes.length ? likes.join(', ') : 'пока не понял'))
  lines.push('Не любит: ' + (hates.length ? hates.join(', ') : 'всё ок'))
  var th = typicalHour(pet)
  lines.push(th >= 0 ? 'Ждёт тебя к ' + th + ':00' : 'Изучает твой режим')
  if (pet.best) lines.push('Рекорд печенек: ' + pet.best)
  return lines
}

function isArray(a) {
  return Object.prototype.toString.call(a) === '[object Array]'
}
