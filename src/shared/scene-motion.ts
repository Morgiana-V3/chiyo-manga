import {
  actorHeading,
  bearing,
  blockingPositions,
  cameraEdges,
  normalizedPosition,
  type BlockingActor,
  type BlockingLayout,
} from './scene-blocking'
import { cameraComposition } from './camera-composition'
import { cameraView, wrapYaw, type Lens } from './camera-stage'
import { sameStage } from './stage-model'
import { pathCrossings } from './stage-section'

// Angles and displacement are compared in the fixed overhead plan. Changing a
// camera edge must never make a stationary person appear to walk or turn.
const directions = ['上', '右上', '右', '右下', '下', '左下', '左', '左上']

function turnBetween(from: number, to: number) {
  const angle = (to - from + 360) % 360
  return angle > 180 ? angle - 360 : angle
}

function point(actor: BlockingActor) {
  return '(' + Math.round(actor.x * 100) + ', ' + Math.round(actor.y * 100) + ')'
}

function compareActor(slot: number, before: BlockingLayout, after: BlockingLayout) {
  const from = before.actors.find((actor) => actor.slot === slot)
  const to = after.actors.find((actor) => actor.slot === slot)
  const oldHeading = from ? actorHeading(from, before.actors) : 0
  const heading = to ? actorHeading(to, after.actors) : 0
  const dx = from && to ? Math.round(to.x * 100) - Math.round(from.x * 100) : 0
  const dy = from && to ? Math.round(to.y * 100) - Math.round(from.y * 100) : 0
  const metres =
    from && to && after.stage && sameStage(before, after)
      ? Math.hypot(to.x - from.x, to.y - from.y) * after.stage.span
      : undefined
  const moved = metres !== undefined ? metres >= 0.005 : dx !== 0 || dy !== 0
  const turn = from && to ? turnBetween(oldHeading, heading) : 0
  const name = to?.name ?? from?.name ?? ''
  const changes: string[] = []
  if (!from && to) {
    changes.push('本格新增')
  } else if (from && !to) {
    changes.push('本格离开')
  } else if (from && to) {
    if (from.name !== to.name) {
      changes.push('原名「' + from.name + '」')
    }
    if (moved) {
      const direction = directions[Math.round(bearing(to.x - from.x, to.y - from.y) / 45) % 8]
      changes.push(
        '向' +
          direction +
          '移动' +
          (metres !== undefined ? ' ' + Number(metres.toFixed(2)) + ' m' : ''),
      )
    }
    if (turn === 180) {
      changes.push('转身 180°')
    } else if (turn) {
      changes.push((turn > 0 ? '右转 ' : '左转 ') + Math.abs(turn) + '°')
    }
  }
  let position = ''
  if (from && to && moved) {
    position = point(from) + ' → ' + point(to)
  } else if (to) {
    position = point(to)
  } else if (from) {
    position = point(from)
  }
  return {
    slot,
    name,
    from,
    to,
    heading,
    oldHeading,
    moved,
    turn,
    position,
    changed: changes.length > 0,
    label: changes.length ? changes.join('，') : '站位不变',
  }
}

function compareView(before: BlockingLayout, after: BlockingLayout) {
  const a = before.lens;
    const b = after.lens
  if (!a || !b) {
    if (a || b) return { changed: false, label: '仅一格有 3D 镜头，按站位对照' }
    const old = cameraEdges[before.camera].label
    const now = cameraEdges[after.camera].label
    return before.camera === after.camera
      ? { changed: false, label: '机位仍在' + now }
      : { changed: true, label: '机位 ' + old + ' → ' + now }
  }
  const prev = cameraView({ ...before, lens: a })
  const curr = cameraView({ ...after, lens: b })
  const shift = Math.hypot(...curr.eye.map((v, i) => v - prev.eye[i]))
  const turn = wrapYaw(curr.yaw - prev.yaw)
  const details: string[] = []
  if (shift >= 0.005) details.push('移机 ' + Number(shift.toFixed(2)) + ' m')
  if (Math.abs(turn) >= 0.1) details.push('水平转动 ' + Number(Math.abs(turn).toFixed(1)) + '°')
  function difference(key: keyof Lens, label: string, unit = '') {
    if (a?.[key] !== b?.[key]) details.push(label + a?.[key] + unit + ' → ' + b?.[key] + unit)
  }
  difference('pitch', '俯仰 ', '°')
  difference('roll', '倾斜 ', '°')
  difference('focalMm', '', ' mm')
  difference('ratio', '画幅 ')
  if (a.panX !== b.panX || a.panY !== b.panY) details.push('画面平移')
  if (!!a.backgroundOnly !== !!b.backgroundOnly)
    details.push(b.backgroundOnly ? '切到空镜' : '结束空镜')
  return { changed: !!details.length, label: details.join(' · ') || '机位和取景未变' }
}

export function compareBlocking(before: BlockingLayout, after: BlockingLayout) {
  const empty=!!(after.lens?.backgroundOnly && before.lens?.backgroundOnly)
  const slots = new Set(empty?[]:[...after.actors, ...before.actors].map((actor) => actor.slot))
  const actors = [...slots].sort((a, b) => a - b).map((slot) => compareActor(slot, before, after))
  const moved = actors.filter((entry) => entry.moved).length
  const turned = actors.filter((entry) => entry.turn).length
  const changed = actors.filter((entry) => entry.changed)
  const { changed: cameraChanged, label: camera } = compareView(before, after)
  const previousCamera = cameraEdges[before.camera].label
  const currentCamera = cameraEdges[after.camera].label
  const objects = [
    ...new Set([...(before.obstacles ?? []), ...(after.obstacles ?? [])].map((obj) => obj.id)),
  ]
  const propsChanged = objects.some((id) => {
    const from = before.obstacles?.find((item) => item.id === id)
    const to = after.obstacles?.find((item) => item.id === id)
    if (!to || !from) return true
    return (
      from.kind !== to.kind ||
      from.name !== to.name ||
      from.heightCm !== to.heightCm ||
      normalizedPosition(from.x) !== normalizedPosition(to.x) ||
      normalizedPosition(from.y) !== normalizedPosition(to.y) ||
      normalizedPosition(from.width) !== normalizedPosition(to.width) ||
      normalizedPosition(from.height) !== normalizedPosition(to.height)
    )
  })
  const summary: string[] = []
  if (cameraChanged) summary.push(camera)
  if (moved) summary.push(moved + ' 人移动')
  if (turned) summary.push(turned + ' 人转身')
  if (actors.some((a) => !a.to || !a.from)) summary.push('人员变化')
  if (propsChanged) summary.push('阻挡物变化')
  if (empty && !summary.length) summary.push(camera)
  if (!empty && !changed.length) summary.push('人物未动')
  return {
    actors,
    changed,
    previousCamera,
    currentCamera,
    cameraChanged,
    camera,
    propsChanged,
    summary: summary.join(' · ') || '人物更名',
  }
}

// Keep changes in the image separate from world-space moves. In a reverse
// shot two stationary actors can trade sides and change who is obscured.
function projected(layout: BlockingLayout, lens: Lens) {
  const frame = cameraComposition({ ...layout, lens })
  return new Map(
    frame.roles.map((r) => {
      let text = '画外'
      if (lens.backgroundOnly) text = '空镜'
      else if (r.visible) {
        text = r.horizontal.slice(2) + (r.layer === '同一景深' ? '' : r.layer)
        if (r.occluded) text += '，部分被' + (r.blocker ?? '前景') + '遮挡'
        if (r.crop) text += '，贴画框'
      } else if (r.occluded) text = '被' + (r.blocker ?? '前景') + '挡住'
      return [r.actor.slot, { text, angle: r.visible ? r.orientation : '' }] as const
    }),
  )
}

export function screenChanges(before: BlockingLayout, after: BlockingLayout) {
  if (before.lens?.backgroundOnly && after.lens?.backgroundOnly) return new Map<number,string>()
  if (before.lens && after.lens) {
    const prior = projected(before, before.lens)
    const changes = new Map<number, string>()
    for (const [slot, now] of projected(after, after.lens)) {
      const old = prior.get(slot)
      if (!old) continue
      if (old.text !== now.text) changes.set(slot, old.text + ' → ' + now.text)
      else if (old.angle !== now.angle) changes.set(slot, old.angle + ' → ' + now.angle)
    }
    return changes
  }
  if (before.lens || after.lens) return new Map<number, string>()
  const prior = new Map(blockingPositions(before).map((p) => [p.actor.slot, p]))
  const changes = new Map<number, string>()
  for (const entry of blockingPositions(after)) {
    const old = prior.get(entry.actor.slot)
    if (!old) continue
    const visible = (p: typeof entry) => (p.covers[0]?.part ? p.covers[0].part + '被挡' : '无遮挡')
    const from = old.horizontal.slice(2) + old.layer
    const to = entry.horizontal.slice(2) + entry.layer
    const parts: string[] = []
    if (from !== to) {
      parts.push(from + ' → ' + to)
    }
    if (visible(old) !== visible(entry)) {
      parts.push(visible(old) + ' → ' + visible(entry))
    }
    if (!parts.length && old.orientation !== entry.orientation) {
      parts.push(old.orientation + ' → ' + entry.orientation)
    }
    if (parts.length) changes.set(entry.actor.slot, parts.join('，'))
  }
  return changes
}

export function motionDescription(before: BlockingLayout, after: BlockingLayout) {
  if (!sameStage(before, after)) return '场景、比例或摆放已变化，无法直接比较人物位移。'
  const changes = compareBlocking(before, after)
  if(before.lens?.backgroundOnly && after.lens?.backgroundOnly) return '空镜对照 · '+changes.summary
  const text = [
    '与上一格对照（俯视图坐标，左上为原点，向右、向下增加，范围 0–100）。',
    changes.camera + '。',
  ]
  if (!changes.changed.length) {
    text.push('人物落点和朝向均未改变。')
  }
  for (const actor of changes.changed) {
    text.push(actor.slot + ' 号 ' + actor.name + '，' + actor.label + '，' + actor.position + '。')
  }
  for (const [slot, detail] of screenChanges(before, after)) {
    const actor = after.actors.find((a) => a.slot === slot)
    if (actor) text.push(slot + ' 号 ' + actor.name + '在画面中，' + detail + '。')
  }
  for (const slot of pathCrossings(before, after).keys()) {
    text.push(slot + ' 号直线路径经过灰模截面，请核对绕行或补中间动作。')
  }
  if (changes.propsChanged) text.push('阻挡物有变化，以本格布局为准。')
  return text.join('\n')
}
