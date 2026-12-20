/** 在离线试读页中管理翻页、跨页阅读、逐格放大和键盘操作。 */
'use strict'
const $ = (s) => document.querySelector(s)
const all = (s) => [...document.querySelectorAll(s)]
const book = JSON.parse($('#sheets').textContent)
const { pages, series, title, direction, notes, includeArt } = book
const isRtl = direction === 'rtl'
const firstChapter = series[0]?.kind === 'chapter' ? 0 : 1
const two = (n) => String(n).padStart(2, '0')
const sheet = $('#paper canvas')
const mini = $('#mini')
const viewport = $('#paper')
const frameBuffer = document.createElement('canvas')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const images = new Map()
let isSpreads = matchMedia('(min-width: 900px) and (min-aspect-ratio: 7/6)').matches
let i = 0
let k = 0
let isGuided = false
let isRaw = false
let isCompare = false
let request = 0
let anim
let gesture
const opening = () => (isSpreads && !isGuided ? pages[i].pair : [i])
const first = () => Math.min(...opening())
const end = () => Math.max(...opening())
const last = () => pages[i].frames.length - 1
const label = (n) => (n ? two(n) : '封面')
const span = (a, b) => label(a) + (b > a ? '–' + two(b) : '')
const pos = (n, j) => span(pages[n].number, pages[n].end) + ' · ' + (j + 1) + ' 格'
document.body.dataset.flow = direction
$('#strip').dir = direction
$('#home strong').textContent = title
$('#home').title = pages[0].number === 0 ? '返回封面（Home）' : '回到开头（Home）'
$('#bare').hidden = !includeArt
$('#spreads').hidden = !pages.some((page) => page.pair.length === 2)
$('#back').title = isRtl ? '上一页（→）' : '上一页（←）'
$('#ahead').title = isRtl ? '下一页（←）' : '下一页（→）'
$('#panels').title = notes ? '逐格阅读分镜说明（G）' : '按画格阅读（G）'
$('#seek').max = pages.length

const imageAt = async (n, bare) => {
  const key = (bare ? 'a' : 'p') + n
  if (!images.has(key)) {
    const image = new Image()
    image.src =
      'data:image/png;base64,' +
      (document.getElementById(key) || document.getElementById('p' + n)).textContent
    images.set(key, image)
    while (images.size > 6) {
      images.delete(images.keys().next().value)
    }
  }
  const image = images.get(key)
  await image.decode()
  return image
}
const choosePage = (n, j = 0) => {
  if (n < 0 || n >= pages.length) return
  i = n
  k = Math.max(0, Math.min(pages[n].frames.length - 1, j))
  paint({ isTurn: true })
}
const adjacent = (d) => {
  if (isGuided && k + d >= 0 && k + d <= last()) return [i, k + d]
  const n = (d > 0 ? end() : first()) + d
  if (n < 0 || n >= pages.length) return
  return [n, isGuided && d < 0 ? pages[n].frames.length - 1 : 0]
}
const advance = (d) => {
  const target = adjacent(d)
  if (target) {
    choosePage(...target)
  }
}
const shapes = (ctx, paths) => {
  ctx.lineJoin = 'round'
  ctx.strokeStyle = ctx.fillStyle = '#fff'
  for (const shape of paths) {
    ctx.beginPath()
    shape.points.forEach(([a, b], n) => (n ? ctx.lineTo(a, b) : ctx.moveTo(a, b)))
    ctx.closePath()
    ctx.lineWidth = shape.stroke
    ctx.stroke()
    ctx.fill()
  }
}
const drawFrame = ({ buffer, im, frame, limit, clean }) => {
  const [x, y, w, h] = frame.crop
  const scale = Math.min(1, limit / Math.max(w, h))
  buffer.width = Math.max(1, Math.round(w * scale))
  buffer.height = Math.max(1, Math.round(h * scale))
  const ctx = buffer.getContext('2d')
  ctx.scale(buffer.width / w, buffer.height / h)
  ctx.translate(-x, -y)
  ctx.fillStyle = '#fff'
  ctx.imageSmoothingQuality = 'high'
  if (frame.cuts?.length) {
    shapes(ctx, isRaw ? frame.cuts.slice(0, frame.art) : frame.cuts)
    ctx.globalCompositeOperation = 'source-in'
  }
  ctx.drawImage(im, 0, 0)
  if (!isRaw && frame.adjacent?.length) {
    // 只移除相邻画格的气泡。存在无字画稿时露出底下墨迹，保留整页视图原样。
    const patch = document.createElement('canvas')
    patch.width = buffer.width
    patch.height = buffer.height
    const overlay = patch.getContext('2d')
    overlay.setTransform(ctx.getTransform())
    shapes(overlay, frame.adjacent)
    if (clean) {
      overlay.globalCompositeOperation = 'source-in'
      overlay.drawImage(clean, 0, 0)
    }
    ctx.save()
    ctx.resetTransform()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.drawImage(patch, 0, 0)
    ctx.restore()
  }
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillRect(x, y, w, h)
  ctx.globalCompositeOperation = 'source-over'
}
const drawPages = (group) => {
  const h = Math.min(4096, Math.max(...group.map((im) => im.naturalHeight)))
  const widths = group.map((im) => (im.naturalWidth * h) / im.naturalHeight)
  const gutter = group.length === 2 ? h / 180 : 0
  const w = widths.reduce((a, b) => a + b, 0) + gutter
  const ratio = Math.min(1, 6144 / w)
  frameBuffer.width = Math.max(1, Math.round(w * ratio))
  frameBuffer.height = Math.max(1, Math.round(h * ratio))
  const ctx = frameBuffer.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#363636'
  ctx.fillRect(0, 0, frameBuffer.width, frameBuffer.height)
  let left = 0
  group.forEach((im, j) => {
    const wide = Math.round((left + widths[j]) * ratio) - Math.round(left * ratio)
    ctx.drawImage(im, Math.round(left * ratio), 0, wide, frameBuffer.height)
    left += widths[j] + gutter
  })
}
const fit = () => {
  const w = frameBuffer.width
  const h = frameBuffer.height
  const s = Math.min(viewport.clientWidth / w, viewport.clientHeight / h, isGuided ? 1.75 : 2)
  if (s <= 0) return
  const scale = Math.min(1, s * (devicePixelRatio || 1))
  sheet.width = Math.max(1, Math.round(w * scale))
  sheet.height = Math.max(1, Math.round(h * scale))
  const ctx = sheet.getContext('2d', { alpha: false })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(frameBuffer, 0, 0, sheet.width, sheet.height)
  sheet.style.width = w * s + 'px'
  sheet.style.height = h * s + 'px'
}
new ResizeObserver(fit).observe(viewport)
const drawMap = (im, c) => {
  const { width, height } = pages[i]
  const s = Math.min(460 / width, 620 / height)
  mini.width = Math.round(width * s)
  mini.height = Math.round(height * s)
  const ctx = mini.getContext('2d')
  ctx.setTransform(s, 0, 0, s, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(im, 0, 0)
  ctx.fillStyle = '#0009'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(im, ...c, ...c)
  ctx.lineWidth = 4 / s
  ctx.strokeStyle = '#fff'
  ctx.strokeRect(...c)
  ctx.lineWidth = 1.5 / s
  ctx.strokeStyle = '#141414'
  ctx.strokeRect(...c)
}
const neighborButton = (selector, target) => {
  const button = $(selector)
  button.hidden = !isGuided || !isCompare
  if (button.hidden) return
  const isBefore = selector === '#previous'
  button.disabled = !target
  button.querySelector('canvas').hidden = !target
  const caption = button.querySelector('span')
  if (!target) {
    caption.textContent = isBefore ? '已到开头' : '已到结尾'
    return
  }
  const [n, j] = target
  caption.textContent = pos(n, j)
  button.setAttribute('aria-label', (isBefore ? '上一格' : '下一格') + ' · ' + pos(n, j))
  button.onclick = () => choosePage(n, j)
}
const paint = async ({ isTurn = false } = {}) => {
  const ticket = ++request
  const pg = pages[i]
  const frame = pg.frames[k]
  const section = series[pg.section]
  const isShowing = isGuided && isCompare
  const left = adjacent(-1)
  const right = adjacent(1)
  const start = first()
  const stop = end()
  document.body.dataset.frames = String(isGuided)
  $('aside').hidden = !isGuided
  $('#strip').classList.toggle('paired', isShowing)
  $('#compare').setAttribute('aria-pressed', String(isShowing))
  neighborButton('#previous', left)
  neighborButton('#following', right)
  $('#err').hidden = true
  $('#panels').setAttribute('aria-pressed', String(isGuided))
  $('#bare').setAttribute('aria-pressed', String(isRaw))
  $('#spreads').setAttribute('aria-pressed', String(isSpreads && !isGuided))
  $('#back').disabled = !left
  $('#ahead').disabled = !right
  $('#hint').innerHTML = right
    ? (isRtl ? '<b>←</b>向左翻' : '向右翻') + (isGuided ? '格' : '页') + (isRtl ? '' : '<b>→</b>')
    : '全书完'
  const where = span(pages[start].number, pages[stop].end)
  $('#where').innerHTML = where + '<span>/ ' + two(pages[pages.length - 1].end) + '</span>'
  $('#seek').value = i + 1
  $('#seek').setAttribute('aria-valuetext', where)
  for (const [j, b] of all('nav button').entries()) {
    b.setAttribute('aria-current', j + firstChapter === pg.section ? 'page' : 'false')
  }
  $('#chapters').value = pg.section > 0 ? String(pg.section) : '0'
  for (const [j, b] of all('#jump button').entries()) {
    b.setAttribute('aria-current', j >= start && j <= stop ? 'page' : 'false')
    b.classList.toggle('past', j < start)
  }
  if (isGuided) {
    $('#pos').textContent =
      (notes ? '分镜手记　' : '画格　') + two(k + 1) + ' / ' + two(pg.frames.length)
    $('aside h2').hidden = !frame.name
    $('aside h2').textContent = frame.name || ''
    $('#notes').textContent = frame.note || ''
    $('#tags').textContent = (frame.tools || []).join(' · ')
    $('aside').scrollTop = 0
  }
  sheet.setAttribute(
    'aria-label',
    where +
      (isGuided ? ' · ' + (frame.name || '第 ' + (k + 1) + ' 格') : '') +
      (isRaw || book.artOnly ? ' · 无字稿' : ''),
  )
  document.title = title + ' · ' + (section?.title || where)
  try {
    const group = opening()
    const cleanPage = (target) => {
      if (!target || !isGuided || isRaw || !includeArt) return null
      const [n, j] = target
      return pages[n].frames[j].adjacent && document.getElementById('a' + n)
        ? imageAt(n, true)
        : null
    }
    const [mainImages, near, far, centerArt, nearArt, farArt] = await Promise.all([
      Promise.all(group.map((n) => imageAt(n, isRaw))),
      isShowing && left ? imageAt(left[0], isRaw) : null,
      isShowing && right ? imageAt(right[0], isRaw) : null,
      cleanPage([i, k]),
      cleanPage(isShowing && left),
      cleanPage(isShowing && right),
    ])
    if (ticket !== request) return
    if (isGuided) {
      drawFrame({ buffer: frameBuffer, im: mainImages[0], frame, limit: 4096, clean: centerArt })
      drawMap(mainImages[0], frame.crop)
      if (near) {
        drawFrame({
          buffer: $('#previous canvas'),
          im: near,
          frame: pages[left[0]].frames[left[1]],
          limit: 1024,
          clean: nearArt,
        })
      }
      if (far) {
        drawFrame({
          buffer: $('#following canvas'),
          im: far,
          frame: pages[right[0]].frames[right[1]],
          limit: 1024,
          clean: farArt,
        })
      }
    } else {
      drawPages(mainImages)
    }
    fit()
    if (isTurn && !motion.matches && sheet.animate) {
      if (anim) {
        anim.cancel()
      }
      anim = sheet.animate([{ opacity: 0.8 }, { opacity: 1 }], {
        duration: 130,
        easing: 'ease-out',
      })
    }
    document.body.dataset.loaded =
      i + 1 + '/' + (k + 1) + '/' + Number(isRaw) + '/' + Number(isGuided)
    if (stop + 1 < pages.length) {
      imageAt(stop + 1, isRaw).catch(() => {
        // 预加载失败时按需重读，当前页仍可继续阅读。
      })
    }
  } catch {
    if (ticket !== request) return
    $('#err').textContent = '本页加载失败，请重新打开文件。'
    $('#err').hidden = false
  }
}

const touchIndex = $('#chapters')
for (const [j, chapter] of series.entries()) {
  const item = document.createElement('option')
  item.value = j
  item.textContent = chapter.title
  touchIndex.append(item)
  if (j < firstChapter) {
    continue
  }
  const b = document.createElement('button')
  const number = document.createElement('span')
  number.textContent = two(j + 1 - firstChapter)
  b.append(number, chapter.title)
  b.setAttribute('aria-label', chapter.title)
  b.onclick = () => choosePage(chapter.start)
  $('nav').append(b)
}
touchIndex.onchange = () => choosePage(series[Number(touchIndex.value)].start)
const chapterLayout = () => {
  const menu = $('nav')
  const head = $('header')
  touchIndex.hidden = true
  menu.hidden = series.length <= firstChapter
  if (
    !menu.hidden &&
    (menu.scrollWidth > menu.clientWidth + 1 || head.scrollWidth > head.clientWidth + 1)
  ) {
    menu.hidden = true
    touchIndex.hidden = false
  }
}
chapterLayout()
window.addEventListener('resize', chapterLayout)
for (const [j, pg] of pages.entries()) {
  const b = document.createElement('button')
  b.title = span(pg.number, pg.end)
  b.setAttribute('aria-label', b.title)
  if (pg.section > 0 && series[pg.section].start === j) {
    b.className = 'first'
  }
  b.onclick = () => choosePage(j)
  $('#jump').append(b)
}
if (pages.length > 46) {
  $('#jump').hidden = true
  $('#seek').style.display = 'block'
}
$('#seek').oninput = (e) => choosePage(e.currentTarget.valueAsNumber - 1)
$('#home').onclick = () => {
  isCompare = isGuided = isRaw = false
  choosePage(0)
}
$('#ahead').onclick = () => advance(1)
$('#back').onclick = () => advance(-1)
$('#spreads').onclick = () => {
  isSpreads = isGuided ? true : !isSpreads
  isGuided = false
  paint()
}
$('#panels').onclick = () => {
  isGuided = !isGuided
  paint()
}
$('#compare').onclick = () => {
  isCompare = !isGuided || !isCompare
  isGuided = true
  paint()
}
$('#bare').onclick = () => {
  if (includeArt) {
    isRaw = !isRaw
    paint()
  }
}
const full = $('#full')
if (!document.fullscreenEnabled) {
  full.hidden = true
}
full.onclick = async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else {
      await document.documentElement.requestFullscreen()
    }
  } catch {
    full.hidden = true
  }
}
document.addEventListener('fullscreenchange', () =>
  full.setAttribute('aria-pressed', String(!!document.fullscreenElement)),
)
const contains = ([x, y], points) => {
  let isInside = false
  for (let u = 0, v = points.length - 1; u < points.length; v = u++) {
    const [ax, ay] = points[u]
    const [bx, by] = points[v]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      isInside = !isInside
    }
  }
  return isInside
}
mini.onclick = (e) => {
  const rect = mini.getBoundingClientRect()
  const x = ((e.clientX - rect.left) * pages[i].width) / rect.width
  const y = ((e.clientY - rect.top) * pages[i].height) / rect.height
  let index = -1
  let area = Infinity
  pages[i].frames.forEach(({ crop: [a, b, w, h], cuts }, j) => {
    if (x < a || x > a + w || y < b || y > b + h || w * h >= area) return
    if (cuts?.length && !cuts.some((c) => contains([x, y], c.points))) return
    area = w * h
    index = j
  })
  if (index >= 0) {
    choosePage(i, index)
  }
}
viewport.onpointerdown = (e) => {
  if (!e.isPrimary || e.button) {
    gesture = null
    return
  }
  gesture = [e.clientX, e.clientY, e.pointerId]
  viewport.setPointerCapture(e.pointerId)
}
viewport.onpointercancel = () => (gesture = null)
viewport.onpointerup = (e) => {
  if (!gesture || gesture[2] !== e.pointerId) return
  const [start, sy] = gesture
  const dx = e.clientX - start
  const dy = e.clientY - sy
  gesture = null
  if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    advance(dx > 0 === isRtl ? 1 : -1)
    return
  }
  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) return
  if (isGuided && isCompare) {
    isCompare = false
    paint()
    return
  }
  const bounds = viewport.getBoundingClientRect()
  advance((start - bounds.left) / bounds.width < 0.5 === isRtl ? 1 : -1)
}
viewport.onpointermove = (e) => {
  if (isGuided && isCompare) {
    viewport.style.cursor = 'zoom-in'
    return
  }
  const r = viewport.getBoundingClientRect()
  viewport.style.cursor = (e.clientX - r.left) / r.width < 0.5 ? 'w-resize' : 'e-resize'
}
window.onkeydown = (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.target.matches?.('select,input'))
    return
  const key = e.key.toLowerCase()
  if (
    key === 'enter' ||
    (key === ' ' && e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible'))
  )
    return
  if (['arrowdown', 'pagedown', ' '].includes(key)) {
    advance(e.shiftKey ? -1 : 1)
  } else if (['arrowup', 'pageup'].includes(key)) {
    advance(-1)
  } else if (key === 'arrowleft' || key === 'arrowright') {
    advance((key === 'arrowleft') === isRtl ? 1 : -1)
  } else if (key === 'home') {
    choosePage(0)
  } else if (key === 'end') {
    choosePage(pages.length - 1, 500)
  } else if (key === 'd' && !e.repeat) {
    $('#spreads').click()
  } else if (key === 't' && !e.repeat) {
    $('#bare').click()
  } else if (key === 'g' && !e.repeat) {
    $('#panels').click()
  } else if (key === 'c' && !e.repeat) {
    $('#compare').click()
  } else if (key === 'f' && !e.repeat && !full.hidden) {
    full.click()
  } else if (key === 'escape' && isGuided) {
    if (isCompare) {
      isCompare = false
    } else {
      isGuided = false
    }
    paint()
  } else if (/^[1-9]$/.test(key) && series[Number(key) + firstChapter - 1]) {
    choosePage(series[Number(key) + firstChapter - 1].start)
  } else {
    return
  }
  viewport.focus({ preventScroll: true })
  e.preventDefault()
}
const jump = () => {
  const match = location.hash.match(/^#p(\d{1,3})(?:f(\d{1,3}))?$/)
  const n = match ? pages.findIndex((pg) => pg.end >= Number(match[1])) : 0
  if (match) {
    isGuided = !!match[2]
  }
  choosePage(n === -1 ? pages.length - 1 : n, match?.[2] ? Number(match[2]) - 1 : 0)
}
window.onhashchange = jump
jump()
