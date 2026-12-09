// Разбор акселерометра браслета: тряска, подбрасывание, ходьба (шаги), наклон, «экраном вниз», покой.
// Единицы датчика заранее неизвестны (м/с² или g), поэтому «единицу тяжести» G меряем сами
// по модулю ускорения в покое и дальше работаем в долях G.
// Оси — как в Android: экран вверх → z > 0; правый край опущен → x < 0.
// Знак «экран вверх» уточняется при касании экрана (calibrateFace): тогда экран точно смотрит на человека.

var STILL_ENERGY = 0.035
var SHAKE_ENERGY = 0.42
var HARD_ENERGY = 1.0
var SHAKE_HOLD = 350 // мс тряски до события
var SHAKE_EVERY = 1200 // мс между событиями тряски
var FREEFALL = 0.4 // |a| < 0.4 G — свободный полёт
var FREEFALL_N = 3
var STEP_HI = 0.11
var STEP_LO = 0.02
var STEP_MIN = 250
var STEP_MAX = 2000
var WALK_N = 4 // столько шагов подряд — значит, идём
var WALK_GAP = 2500 // мс без шага — остановились
var FACE_DOWN = -0.7
var FACE_UP = -0.3
var FACE_HOLD = 700

export function newMotion() {
  return {
    G: 0, gx: 0, gy: 0, gz: 0, t: 0,
    energy: 0, sm: 0, armed: true,
    still: 0, shakeT: 0, lastShake: -1e9,
    ff: 0, lastToss: -1e9,
    cand: [], walking: false, lastStep: 0, steps: 0,
    tilt: 0, flat: 1, faceSign: 1, downT: 0, down: false
  }
}

// Новый отсчёт датчика. Возвращает список событий:
// {t:'shake', power:1|2} · {t:'toss'} · {t:'walk', on} · {t:'step', n} · {t:'facedown', on}
export function feed(m, x, y, z, now) {
  var ev = []
  var mag = Math.sqrt(x * x + y * y + z * z)
  if (!(mag > 0)) return ev
  var dt = m.t ? Math.max(0, Math.min(250, now - m.t)) : 0
  m.t = now
  if (!m.G) {
    m.G = mag
    m.gx = x
    m.gy = y
    m.gz = z
  }
  var r = mag / m.G
  var d = r - 1
  // В покое подстраиваем G (датчик может отдавать и 9.8, и 1.0)
  if (Math.abs(d) < 0.08) m.G += (mag - m.G) * 0.02
  // Направление тяжести — медленный фильтр
  var a = 0.12
  m.gx += (x - m.gx) * a
  m.gy += (y - m.gy) * a
  m.gz += (z - m.gz) * a
  var gl = Math.sqrt(m.gx * m.gx + m.gy * m.gy + m.gz * m.gz) || 1
  m.tilt = clamp(-m.gx / gl, -1, 1) // > 0 — опущен правый край
  m.flat = (m.gz / gl) * m.faceSign // 1 — экраном вверх, −1 — вниз

  m.energy = m.energy * 0.85 + Math.abs(d) * 0.15
  m.still = m.energy < STILL_ENERGY ? m.still + dt : 0

  // Подбросили: короткая невесомость
  if (r < FREEFALL) {
    m.ff++
    if (m.ff === FREEFALL_N && now - m.lastToss > 1500) {
      m.lastToss = now
      ev.push({ t: 'toss' })
    }
  } else if (r > 0.6) m.ff = 0

  // Тряска
  if (m.energy > SHAKE_ENERGY) m.shakeT += dt
  else m.shakeT = Math.max(0, m.shakeT - dt * 2)
  if (m.shakeT >= SHAKE_HOLD && now - m.lastShake > SHAKE_EVERY) {
    m.lastShake = now
    ev.push({ t: 'shake', power: m.energy > HARD_ENERGY ? 2 : 1 })
  }

  // Шаги: пики сглаженного ускорения с ритмом 0.5–4 Гц, только когда это не тряска
  m.sm = m.sm * 0.6 + d * 0.4
  var shaking = m.energy > SHAKE_ENERGY * 0.9 || now - m.lastShake < 800
  if (m.armed && m.sm > STEP_HI && !shaking) {
    m.armed = false
    onPeak(m, now, ev)
  } else if (m.sm < STEP_LO) m.armed = true
  if (m.walking && now - m.lastStep > WALK_GAP) {
    m.walking = false
    m.cand = []
    ev.push({ t: 'walk', on: false })
  }

  // Экраном вниз (держим ~0.7 с, чтобы не ловить взмахи)
  if (!m.down) {
    m.downT = m.flat < FACE_DOWN && m.energy < 0.2 ? m.downT + dt : 0
    if (m.downT >= FACE_HOLD) {
      m.down = true
      ev.push({ t: 'facedown', on: true })
    }
  } else if (m.flat > FACE_UP) {
    m.down = false
    m.downT = 0
    ev.push({ t: 'facedown', on: false })
  }
  return ev
}

function onPeak(m, now, ev) {
  var last = m.cand.length ? m.cand[m.cand.length - 1] : 0
  var gap = now - last
  if (last && gap < STEP_MIN) return
  if (last && gap > STEP_MAX) m.cand = []
  m.cand.push(now)
  if (m.cand.length > 8) m.cand.shift()
  if (m.walking) {
    m.lastStep = now
    m.steps++
    ev.push({ t: 'step', n: 1 })
    return
  }
  if (m.cand.length >= WALK_N && regular(m.cand)) {
    m.walking = true
    m.lastStep = now
    m.steps += m.cand.length
    ev.push({ t: 'walk', on: true })
    ev.push({ t: 'step', n: m.cand.length })
  }
}

// Интервалы между пиками похожи друг на друга (ритм ходьбы, а не случайные рывки)
function regular(times) {
  var gaps = []
  for (var i = Math.max(1, times.length - WALK_N); i < times.length; i++) gaps.push(times[i] - times[i - 1])
  var mean = 0
  for (var j = 0; j < gaps.length; j++) mean += gaps[j]
  mean /= gaps.length
  var v = 0
  for (var k = 0; k < gaps.length; k++) v += (gaps[k] - mean) * (gaps[k] - mean)
  return Math.sqrt(v / gaps.length) / mean < 0.35
}

// Касание экрана: человек смотрит на браслет — запоминаем, какой знак z значит «экраном вверх».
export function calibrateFace(m) {
  var gl = Math.sqrt(m.gx * m.gx + m.gy * m.gy + m.gz * m.gz)
  if (gl > 0 && Math.abs(m.gz / gl) > 0.5 && m.energy < 0.3) m.faceSign = m.gz > 0 ? 1 : -1
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}
