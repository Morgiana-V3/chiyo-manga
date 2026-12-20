/** 从镜头投影结果分析人物的可见范围、遮挡与画面构成。 */
import type { Vec3 } from '@/shared/schema/camera'
import { UserIssue } from '@/shared/outcome'
import { actorHeading } from '@/shared/blocking/scene-orientation'
import { compareBlocking } from '@/shared/blocking/scene-motion'
import { sameStage } from '@/shared/stage/stage-model'
import { pathCrossings } from '@/shared/stage/stage-section'

import { cameraComposition } from './camera-composition'
import { cameraAngle, worldPoint, type CameraScene } from './camera-stage'

type Shot = ReturnType<typeof cameraComposition>

// 动作轴位于地面上。画面左右顺序改变也可能由滚转、裁切或人物换位引起。
const line = (scene: CameraScene, pair: number[]) => {
  const [a, b] = pair.map((slot) => scene.actors.find((actor) => actor.slot === slot))
  if (!a || !b) return
  const [ax, , az] = worldPoint(a, 0, scene.stage?.span)
  const [bx, , bz] = worldPoint(b, 0, scene.stage?.span)
  const dx = bx - ax
  const dz = bz - az
  const length = Math.hypot(dx, dz)
  if (length < 0.001) return
  return ([x, , z]: Vec3) => {
    const distance = (dx * (z - az) - dz * (x - ax)) / length
    return Math.abs(distance) < 0.01 ? 0 : Math.sign(distance)
  }
}

const screenOrder = (shot: Shot, pair: number[]) => {
  const [a, b] = pair.map((slot) => shot.visible.find(({ actor }) => actor.slot === slot))
  if (!a || !b || a.center[0] === b.center[0]) return
  return a.center[0] < b.center[0] ? pair : [...pair].reverse()
}

const compareAxis = ({
  scene,
  shot,
  before,
  previous,
  slots,
}: {
  scene: CameraScene
  shot: Shot
  before?: CameraScene
  previous?: Shot
  slots?: number[]
}) => {
  const common = scene.actors.filter((a) => !before || before.actors.some((b) => b.slot === a.slot))
  const pair =
    slots ??
    common
      .map((a) => a.slot)
      .sort((a, b) => a - b)
      .slice(0, 2)
  if (
    slots &&
    (pair[0] === pair[1] || pair.some((id) => !scene.actors.some((a) => a.slot === id)))
  ) {
    throw new UserIssue('请选择本镜头中两位不同人物的编号')
  }
  const order = screenOrder(shot, pair)
  const oldOrder = previous && screenOrder(previous, pair)
  const result = (status: string, reason: string, crossed: boolean | null = null) => ({
    pair,
    status,
    crossed,
    reason,
    leftToRight: order,
    previousLeftToRight: oldOrder,
    screenReversed: order && oldOrder ? order[0] !== oldOrder[0] : null,
  })
  if (before && !sameStage(before, scene))
    return result('indeterminate', '两格场景或比例不同，无法比较轴线。')
  if (before?.lens.backgroundOnly || scene.lens.backgroundOnly)
    return result('indeterminate', '空镜不比较人物轴线。')
  const currentLine = line(scene, pair)
  if (!currentLine) return result('indeterminate', '缺少两位可对应且落点不同的人物，无法建立轴线。')
  if (!before || !previous)
    return result('no_reference', '请用 compareTo 指定上一镜头，或传入试拍参数与当前取景对比。')
  const oldLine = line(before, pair)
  if (!oldLine) return result('indeterminate', '上一镜头缺少对应人物或两人落点重合。')
  if (Math.max(scene.lens.pitch, before.lens.pitch) >= 89)
    return result('indeterminate', '顶拍缺少明确的水平拍摄方向。')
  const now = currentLine(shot.view.eye)
  const old = oldLine(previous.view.eye)
  if (!now || !old) return result('on_axis', '至少一个机位落在人物轴线上。')
  if (now === old) return result('same_side', '两个机位在对应人物轴线的同一侧。', false)
  // 两个机位都要分别对照前后两条动作轴。仅移动人物即可解释方位变化时，不判为越轴。
  if (currentLine(previous.view.eye) !== old || oldLine(shot.view.eye) !== now)
    return result('axis_changed', '人物走位改变了轴线方向，无法单独归因为机位越轴。')
  return result('crossed', '两个机位分处人物连线两侧，有越轴风险。请核对画面左右关系。', true)
}

/**
 * 分析取景和遮挡，并根据相邻镜头与人物关系检查连续性。
 * @example analyzeCamera(scene, before, pair)
 */
export const analyzeCamera = (scene: CameraScene, before?: CameraScene, pair?: number[]) => {
  const shot = cameraComposition(scene)
  const previous = before && cameraComposition(before)
  const axis = compareAxis({ scene, shot, before, previous, slots: pair })
  const warnings: string[] = []
  if (axis.crossed || axis.status === 'axis_changed') {
    warnings.push(axis.reason)
  }
  if (shot.view.limited) {
    warnings.push('镜头高度受到地面限制。')
  }
  if (!shot.visible.length && !scene.lens.backgroundOnly) {
    warnings.push('当前画面没有可见人物。')
  }
  const subjects = shot.roles.map((role) => {
    const { actor, visible: isVisible, occluded: isOccluded, blocker, blocked, crop: isCrop } = role
    const label = actor.slot + ' 号 ' + actor.name
    if (isOccluded) {
      warnings.push(label + (isVisible ? '部分' : '完全') + '被' + (blocker ?? '前景') + '遮挡。')
    } else if (!isVisible && !scene.lens.backgroundOnly) {
      warnings.push(label + '在画外。')
    }
    if (blocked) {
      warnings.push(label + '的视线被' + blocked.item.name + '挡住。')
    }
    return {
      slot: actor.slot,
      name: actor.name,
      position: [actor.x, actor.y],
      heading: actorHeading(actor, scene.actors),
      facingSlot: role.target?.slot,
      sightBlockedBy: blocked?.item.id,
      visible: isVisible,
      occluded: isOccluded,
      blocker,
      occludedBy: role.occludedBy,
      crop: isCrop,
      center: isVisible ? role.center : undefined,
      horizontal: isVisible ? role.horizontal : undefined,
      layer: isVisible ? role.layer : undefined,
      direction: isVisible ? role.orientation : undefined,
    }
  })
  const aligned = before && sameStage(before, scene)
  if (before && !aligned) {
    warnings.push('场景、比例或摆放已变化，不能直接比较人物位移。')
  }
  if (before && aligned) {
    for (const slot of pathCrossings(before, scene).keys()) {
      warnings.push(slot + ' 号直线路径经过灰模截面，请核对绕行或补中间动作。')
    }
  }
  const movement = before && aligned ? compareBlocking(before, scene) : undefined
  return {
    camera: scene.camera,
    stage: scene.stage,
    lens: scene.lens,
    angle: cameraAngle(scene.lens.pitch),
    yaw: shot.view.yaw,
    framing: shot.framing,
    description: shot.description,
    subjects,
    obstacles: scene.obstacles ?? [],
    axis,
    warnings,
    changes: movement && {
      people: movement.changed.map(({ slot, label, position, turn }) => ({
        slot,
        label,
        position,
        turn,
      })),
      propsChanged: movement.propsChanged,
      previousYaw: previous?.view.yaw,
      previousLens: before?.lens,
    },
  }
}
