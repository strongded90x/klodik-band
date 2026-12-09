// Рисует кадры Клодика и иконки в PNG (src/common/img/). Без зависимостей.
// Рисовалка — перенос Sprite.DrawFine из десктопного Клодика (klodik/src/Klodik.cs):
// сетка 28×16 «мелких пикселей», ножки с двухзвенной IK, клешни под углом.
// На браслете картинки не масштабируются: один мелкий пиксель = P экранных.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'src', 'common', 'img')
fs.mkdirSync(OUT, { recursive: true })

// ---------- PNG ----------
const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(buf) {
  let c = -1
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // бит на канал
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ---------- холст в «мелких пикселях» ----------
class Canvas {
  constructor(gw, gh, P, ox = 0, oy = 0) {
    this.gw = gw
    this.gh = gh
    this.P = P
    this.ox = ox // где на холсте точка (0,0) спрайта, в мелких пикселях
    this.oy = oy
    this.buf = Buffer.alloc(gw * P * gh * P * 4)
  }
  px(color, x, y, w = 1, h = 1) {
    if (w <= 0 || h <= 0) return
    const [r, g, b, a] = color || [0, 0, 0, 0] // null — стереть до прозрачного
    const alpha = color ? 255 : a
    const W = this.gw * this.P
    for (let gy = y; gy < y + h; gy++) {
      for (let gx = x; gx < x + w; gx++) {
        const cx = gx + this.ox
        const cy = gy + this.oy
        if (cx < 0 || cy < 0 || cx >= this.gw || cy >= this.gh) continue
        for (let py = 0; py < this.P; py++) {
          for (let pxx = 0; pxx < this.P; pxx++) {
            const i = ((cy * this.P + py) * W + cx * this.P + pxx) * 4
            this.buf[i] = r
            this.buf[i + 1] = g
            this.buf[i + 2] = b
            this.buf[i + 3] = alpha
          }
        }
      }
    }
  }
  save(name) {
    fs.writeFileSync(path.join(OUT, name + '.png'), png(this.gw * this.P, this.gh * this.P, this.buf))
  }
}

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]
const C = {
  body: hex('#D97757'),
  light: hex('#EA9A7D'),
  shade: hex('#B85C3F'),
  eye: hex('#1E1916'),
  glint: hex('#FFF4E8'),
  blush: hex('#F09A9A'),
  mug: hex('#F4EEE4'),
  mugSh: hex('#C9BFB2'),
  coffee: hex('#6B412C'),
  cookie: hex('#D39A5B'),
  cookieSh: hex('#A8703A'),
  chip: hex('#4A2C1C'),
  white: hex('#FFFFFF'),
  yellow: hex('#FFD25A'),
  blue: hex('#7FB4FF'),
  pink: hex('#FF6F91'),
  green: hex('#7BD88F'),
  gray: hex('#8A8682'),
  moon: hex('#FFE7A3'),
  ball: hex('#FF8A5B'),
  ballSh: hex('#D2603A')
}

// ---------- Клодик (перенос DrawFine) ----------
function pose(o = {}) {
  return Object.assign({
    eyeX: 0, eyeY: 0, eyeOpen: 4, happy: false, blush: false, glint: true, lying: false,
    armL: 165, armR: 165, lenL: 4.2, lenR: 4.2, squash: 0, bob: 0,
    footX: [0, 0, 0, 0], footY: [0, 0, 0, 0], breath: 0, prop: 0, eyes: ''
  }, o)
}

function thick(c, col, x0, y0, x1, y1) {
  const dx = x1 - x0
  const dy = y1 - y0
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2))
  let lx = -1e9
  let ly = -1e9
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const ix = Math.round(x0 + dx * t - 1)
    const iy = Math.round(y0 + dy * t - 1)
    if (ix === lx && iy === ly) continue
    lx = ix
    ly = iy
    c.px(col, ix, iy, 2, 2)
  }
}

const HIP_X = [6.5, 10.5, 17.5, 21.5]
const SPLAY = [-1.5, -0.5, 0.5, 1.5]
const BEND = [1, 0.55, 0.55, 1]
const LEG = 5.8

function leg(c, i, hipY, fdx, fdy) {
  const left = i < 2
  const hx = HIP_X[i]
  const hy = hipY
  let fx = HIP_X[i] + SPLAY[i] + fdx
  let fy = 15 + fdy
  let vx = fx - hx
  let vy = fy - hy
  let d = Math.hypot(vx, vy)
  if (d < 0.01) { vy = 1; d = 1 }
  if (d > LEG) {
    fx = hx + (vx / d) * LEG
    fy = hy + (vy / d) * LEG
    vx = fx - hx
    vy = fy - hy
    d = LEG
  }
  const bend = Math.sqrt(Math.max(0, (LEG * LEG) / 4 - (d * d) / 4)) * BEND[i]
  const nx = -vy / d
  const ny = vx / d
  const sgn = left ? 1 : -1
  const kx = (hx + fx) / 2 + nx * bend * sgn
  const ky = (hy + fy) / 2 + ny * bend * sgn
  thick(c, C.body, hx, hy, kx, ky)
  thick(c, C.body, kx, ky, fx, fy)
  const rfx = Math.round(fx - 1)
  const rfy = Math.round(fy - 1) + 1
  c.px(C.shade, left ? rfx - 1 : rfx, rfy, 3, 1)
  c.px(C.light, Math.round(kx - 1) + (left ? 0 : 1), Math.round(ky - 1), 1, 1)
}

function hand(p, right) {
  const top = p.bob + p.squash
  const a = ((right ? p.armR : p.armL) * Math.PI) / 180
  const len = right ? p.lenR : p.lenL
  const sx = 4.5
  const sy = top + 5.5
  let hx = sx + Math.cos(a) * len
  const hy = sy + Math.sin(a) * len
  if (right) hx = 28 - hx
  return [hx, hy]
}

function arm(c, p, right) {
  const top = p.bob + p.squash
  const a = ((right ? p.armR : p.armL) * Math.PI) / 180
  let sx = 4.5
  const sy = top + 5.5
  if (right) sx = 28 - sx
  const [hx, hy] = hand(p, right)
  thick(c, C.body, sx, sy, hx, hy)
  let dx = Math.cos(a)
  const dy = Math.sin(a)
  if (right) dx = -dx
  const cx = Math.floor(hx)
  const cy = Math.floor(hy)
  const nx = Math.abs(dx) > 0.38 ? Math.sign(dx) : 0
  const ny = Math.abs(dy) > 0.38 ? Math.sign(dy) : 0
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      if (x === nx && y === ny && (nx || ny)) continue
      c.px(y === 1 && ny !== 1 ? C.shade : C.body, cx + x, cy + y)
    }
  }
  if (!(nx === -1 && ny === -1)) c.px(C.light, cx - 1, cy - 1)
}

function mug(c, h) {
  const x = Math.floor(h[0]) - 2
  const y = Math.floor(h[1]) - 4
  c.px(C.mug, x, y, 4, 5)
  c.px(C.coffee, x, y, 4, 1)
  c.px(C.mugSh, x + 3, y + 1, 1, 4)
  c.px(C.mug, x + 4, y + 1)
  c.px(C.mug, x + 5, y + 2)
  c.px(C.mug, x + 4, y + 3)
}

function cookie(c, x, y, bitten) {
  // печенька 5×5 с шоколадной крошкой
  c.px(C.cookie, x + 1, y, 3, 1)
  c.px(C.cookie, x, y + 1, 5, 3)
  c.px(C.cookieSh, x + 1, y + 4, 3, 1)
  c.px(C.chip, x + 2, y + 1)
  c.px(C.chip, x + 1, y + 2)
  c.px(C.chip, x + 3, y + 3)
  if (bitten) c.px(null, x + 3, y, 2, 2) // откушено: стираем уголок
}

function drawKlodik(c, p) {
  if (p.lying) {
    const lt = 5 - p.breath
    c.px(C.body, 5, lt, 18, 16 - lt)
    c.px(C.body, 4, lt + 1, 20, 14 - lt)
    c.px(C.light, 6, lt, 16, 1)
    c.px(C.shade, 5, 15, 18, 1)
    c.px(C.body, 1, 13, 3, 2)
    c.px(C.body, 24, 13, 3, 2)
    c.px(C.shade, 1, 14, 3, 1)
    c.px(C.shade, 24, 14, 3, 1)
    c.px(C.eye, 8, lt + 5, 2, 1)
    c.px(C.eye, 18, lt + 5, 2, 1)
    if (p.blush) {
      c.px(C.blush, 6, lt + 7, 2, 1)
      c.px(C.blush, 20, lt + 7, 2, 1)
    }
    return
  }
  const top = p.bob + p.squash
  const bottom = 11 + p.bob
  for (let i = 0; i < 4; i++) leg(c, i, bottom - 0.5, p.footX[i], p.footY[i])
  c.px(C.body, 5, top, 18, bottom - top)
  c.px(C.body, 4, top + 1, 20, bottom - top - 2)
  c.px(C.light, 6, top, 16, 1)
  c.px(C.light, 5, top + 1, 1, 2)
  c.px(C.shade, 5, bottom - 1, 18, 1)
  c.px(C.shade, 23, top + 2, 1, bottom - top - 4)
  arm(c, p, false)
  arm(c, p, true)
  const ey = top + 2 + p.eyeY
  for (const ex of [8 + p.eyeX, 18 + p.eyeX]) {
    if (p.eyes === 'x') {
      // «кружится голова»: крестики
      c.px(C.eye, ex - 1, ey, 1, 1); c.px(C.eye, ex + 2, ey, 1, 1)
      c.px(C.eye, ex, ey + 1, 2, 2)
      c.px(C.eye, ex - 1, ey + 3, 1, 1); c.px(C.eye, ex + 2, ey + 3, 1, 1)
    } else if (p.eyes === 'o') {
      // испуг: круглые глаза с белой точкой
      c.px(C.eye, ex - 1, ey, 4, 4)
      c.px(C.glint, ex, ey + 1, 1, 1)
    } else if (p.eyes === 'sad') {
      c.px(C.eye, ex, ey + 2, 2, 2)
      c.px(C.eye, ex + (ex < 14 ? -1 : 2), ey + 1, 1, 1)
    } else if (p.happy) {
      c.px(C.eye, ex, ey + 1, 2, 1)
      c.px(C.eye, ex - 1, ey + 2, 1, 1)
      c.px(C.eye, ex + 2, ey + 2, 1, 1)
    } else {
      const n = Math.max(1, Math.min(4, p.eyeOpen))
      const y0 = ey + Math.floor((4 - n + 1) / 2)
      c.px(C.eye, ex, y0, 2, n)
      if (n === 4 && p.glint) c.px(C.glint, ex + 1, y0, 1, 1)
    }
  }
  if (p.blush) {
    c.px(C.blush, 5, ey + 5, 2, 1)
    c.px(C.blush, 21, ey + 5, 2, 1)
  }
  if (p.prop === 1) mug(c, hand(p, true))
  if (p.prop === 2 || p.prop === 3) {
    const h = hand(p, true)
    cookie(c, Math.floor(h[0]) - 2, Math.floor(h[1]) - 6, p.prop === 3)
  }
}

// Холст кадра: 34×24 мелких пикселя, спрайт смещён на (3, 6) — запас для поднятых клешней.
export const P = 4
export const FRAME = { gw: 34, gh: 24, ox: 3, oy: 6 }

const walkFeet = [
  { footX: [1.2, -1.2, 1.2, -1.2], footY: [-1.6, 0, -1.6, 0], bob: 0 },
  { footX: [0, 0, 0, 0], footY: [0, 0, 0, 0], bob: -1 },
  { footX: [-1.2, 1.2, -1.2, 1.2], footY: [0, -1.6, 0, -1.6], bob: 0 },
  { footX: [0, 0, 0, 0], footY: [0, 0, 0, 0], bob: -1 }
]

export const FRAMES = {
  idle0: pose(),
  idle1: pose({ bob: 1, squash: -1 }),
  blink: pose({ eyeOpen: 1 }),
  look_l: pose({ eyeX: -1 }),
  look_r: pose({ eyeX: 1 }),
  look_up: pose({ eyeY: -1, eyeX: 1, armR: -12, lenR: 3.2 }),
  happy0: pose({ happy: true, blush: true, armL: 250, armR: 250, lenL: 6, lenR: 6 }),
  happy1: pose({ happy: true, blush: true, armL: 215, armR: 215, lenL: 6, lenR: 6, bob: -1 }),
  pet0: pose({ happy: true, blush: true, squash: 1 }),
  pet1: pose({ happy: true, blush: true, squash: 0, armL: 175, armR: 175 }),
  walk0: pose(walkFeet[0]),
  walk1: pose(walkFeet[1]),
  walk2: pose(walkFeet[2]),
  walk3: pose(walkFeet[3]),
  jump: pose({ squash: -1, armL: 250, armR: 250, lenL: 7.2, lenR: 7.2, footY: [-1, -1, -1, -1] }),
  land: pose({ squash: 1, bob: 1, armL: 190, armR: 190 }),
  dizzy0: pose({ eyes: 'x', armL: 205, armR: 130, eyeX: -1 }),
  dizzy1: pose({ eyes: 'x', armL: 130, armR: 205, eyeX: 1, bob: 1 }),
  scared: pose({ eyes: 'o', armL: 255, armR: 255, lenL: 7, lenR: 7, squash: 1 }),
  sad: pose({ eyes: 'sad', armL: 120, armR: 120, lenL: 4, lenR: 4, bob: 1 }),
  sulk: pose({ eyeOpen: 1, armL: -12, armR: -12, lenL: 3.2, lenR: 3.2 }),
  sleep0: pose({ lying: true, breath: 0 }),
  sleep1: pose({ lying: true, breath: 1 }),
  sleep_blush: pose({ lying: true, breath: 1, blush: true }),
  eat0: pose({ armR: 300, lenR: 4.8, prop: 2, eyeX: 1 }),
  eat1: pose({ happy: true, blush: true, armR: 300, lenR: 4.8, prop: 3 }),
  eat2: pose({ happy: true, blush: true, armR: 165, squash: 1 }),
  coffee0: pose({ happy: true, blush: true, armR: 300, lenR: 4.8, prop: 1 }),
  coffee1: pose({ armR: 150, lenR: 4.8, prop: 1 }),
  wave0: pose({ happy: true, armR: 262, lenR: 7 }),
  wave1: pose({ happy: true, armR: 232, lenR: 7 }),
  think0: pose({ eyeY: -1, eyeX: 1, armR: -12, lenR: 3.2 }),
  think1: pose({ eyeY: -1, eyeX: -1, armR: -12, lenR: 3.2, eyeOpen: 3 }),
  lean_l: pose({ eyeX: -1, armL: 200, armR: 250, lenR: 6, footX: [-1.5, -1.5, -1.5, -1.5], bob: 1 }),
  lean_r: pose({ eyeX: 1, armR: 200, armL: 250, lenL: 6, footX: [1.5, 1.5, 1.5, 1.5], bob: 1 }),
  dance0: pose({ happy: true, armL: 250, armR: 200, lenL: 6.5, lenR: 5, bob: -1, footY: [-1.2, 0, 0, 0] }),
  dance1: pose({ happy: true, armL: 200, armR: 250, lenL: 5, lenR: 6.5, bob: 0, footY: [0, 0, 0, -1.2] })
}

function drawFrame(name, p) {
  const c = new Canvas(FRAME.gw, FRAME.gh, P, FRAME.ox, FRAME.oy)
  drawKlodik(c, p)
  c.save('k_' + name)
}

// ---------- иконки из пиксельных карт ----------
function icon(name, map, colors, scale) {
  const rows = map.trim().split('\n').map((r) => r.trim())
  const c = new Canvas(rows[0].length, rows.length, scale)
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = colors[row[x]]
      if (col) c.px(col, x, y)
    }
  })
  c.save(name)
}

const ICONS = {
  cookie: [`
    ..aaaa..
    .aabaaa.
    aaaaaba.
    abaaaaaa
    aaaaabaa
    .aabaaa.
    .aaaaas.
    ..ssss..`, { a: C.cookie, b: C.chip, s: C.cookieSh }],
  bolt: [`
    ....yy..
    ...yy...
    ..yy....
    .yyyyy..
    ...yy...
    ..yy....
    .yy.....
    yy......`, { y: C.yellow }],
  star: [`
    ...ww...
    ...ww...
    wwwwwwww
    .wwwwww.
    ..wwww..
    .ww..ww.
    .w....w.
    ........`, { w: C.blue }],
  heart: [`
    ........
    .pp..pp.
    pppppppp
    pppppppp
    .pppppp.
    ..pppp..
    ...pp...
    ........`, { p: C.pink }],
  ball: [`
    ..oooo..
    .oowooo.
    oowooooo
    oooooooo
    oooooooo
    ooooooss
    .oossss.
    ..ssss..`, { o: C.ball, w: C.white, s: C.ballSh }],
  moon: [`
    ..mmm...
    .mm.....
    mm......
    mm......
    mm......
    mmm...m.
    .mmmmmm.
    ..mmmm..`, { m: C.moon }]
}

export function build() {
  for (const [name, p] of Object.entries(FRAMES)) drawFrame(name, p)
  // маленький Клодик для мини-игры (P=2, 68×48)
  for (const name of ['idle0', 'walk0', 'walk1', 'walk2', 'walk3', 'happy0', 'eat1']) {
    const c = new Canvas(FRAME.gw, FRAME.gh, 2, FRAME.ox, FRAME.oy)
    drawKlodik(c, FRAMES[name])
    c.save('g_' + name)
  }
  for (const [name, [map, colors]] of Object.entries(ICONS)) {
    icon('i_' + name, map, colors, 2) // 16×16 — шкалы
    icon('b_' + name, map, colors, 4) // 32×32 — кнопки
  }
  icon('drop', ICONS.cookie[0], ICONS.cookie[1], 3) // 24×24 — падающая печенька в игре
  // значок приложения 120×120: мордочка Клодика крупно
  const logo = new Canvas(30, 30, 4, 1, 8)
  drawKlodik(logo, pose({ happy: false }))
  fs.writeFileSync(path.join(ROOT, 'src', 'common', 'logo.png'), png(120, 120, logo.buf))
  return Object.keys(FRAMES).length
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const n = build()
  console.log('sprites: ' + n + ' кадров → ' + path.relative(ROOT, OUT))
}
