import {
  actorHeading,
  bearing,
  blockingPositions,
  cameraEdges,
  normalizedPosition,
  type BlockingActor,
  type BlockingLayout,
} from './scene-blocking'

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
  const moved = dx !== 0 || dy !== 0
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
      const direction = directions[Math.round(bearing(dx, dy) / 45) % 8]
      changes.push('向' + direction + '移动')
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

export function compareBlocking(before: BlockingLayout, after: BlockingLayout) {
  const slots = new Set([...after.actors, ...before.actors].map((actor) => actor.slot))
  const actors = [...slots].sort((a, b) => a - b).map((slot) => compareActor(slot, before, after))
  const moved = actors.filter((entry) => entry.moved).length
  const turned = actors.filter((entry) => entry.turn).length
  const changed = actors.filter((entry) => entry.changed)
  const cameraChanged = before.camera !== after.camera
  const previousCamera = cameraEdges[before.camera].label
  const currentCamera = cameraEdges[after.camera].label
  const camera = cameraChanged
    ? '机位 ' + previousCamera + ' → ' + currentCamera
    : '机位仍在' + currentCamera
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
  if (!changed.length) summary.push('人物未动')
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
export function screenChanges(before: BlockingLayout, after: BlockingLayout) {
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
  const changes = compareBlocking(before, after)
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
  if (changes.propsChanged) text.push('阻挡物有变化，以本格布局为准。')
  return text.join('\n')
}
