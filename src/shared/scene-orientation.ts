import type { BlockingActor } from './scene-blocking'

const subjectColors = ['#e9a6bd', '#91bcea', '#8ac6a9', '#dfbc81', '#b8a2dc', '#e9a890']
export function subjectColor(index: number) {
  return subjectColors[index % subjectColors.length]
}

export function bearing(dx: number, dy: number) {
  return (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360
}

export function facingTarget(actor: BlockingActor, actors: BlockingActor[]) {
  return actors.find(
    (entry) => entry.slot === actor.face && (entry.x !== actor.x || entry.y !== actor.y),
  )
}

export function actorHeading(actor: BlockingActor, actors: BlockingActor[]) {
  const target = facingTarget(actor, actors)
  if (target) {
    return bearing(target.x - actor.x, target.y - actor.y)
  }
  return actor.heading
}
