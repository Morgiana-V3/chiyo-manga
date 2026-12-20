/** 根据人物投影与机位计算镜头构图，提取适合描述画面的空间关系。 */
import { obstacleTypes, type BlockingActor } from '@/shared/schema/blocking'
import { actorHeading, facingTarget } from '@/shared/blocking/scene-orientation'
import { obstruction, normalizedPosition } from '@/shared/blocking/scene-obstacles'
import { resolvedModel, stageSurface } from '@/shared/stage/stage-model'

import {
  cameraAngle,
  cameraView,
  radians,
  worldPoint,
  type CameraScene,
  type CameraView,
} from './camera-stage'
import { stageMesh } from './camera-mesh'
import { mainOccluder, rasterCamera, visibleBounds } from './camera-raster'

const sideOf = (x: number) => {
  if (x < 1 / 3) return ['画面左侧', 'on the left of the frame']
  if (x > 2 / 3) return ['画面右侧', 'on the right of the frame']
  return ['画面中央', 'in the center of the frame']
}

const orientationFor = (scene: CameraScene, actor: BlockingActor, view: CameraView) => {
  const heading = actorHeading(actor, scene.actors) * radians
  const [x, y, z] = worldPoint(actor, 1.3, scene.stage?.span)
  const from = view.project([x, y, z])
  const to = view.project([x + 0.1 * Math.sin(heading), y, z - 0.1 * Math.cos(heading)])
  const dx = (to?.x ?? 0) - (from?.x ?? 0)
  const dy = (to?.y ?? 0) - (from?.y ?? 0)
  const angle = Math.atan2(view.eye[0] - x, z - view.eye[2])
  const facing = Math.cos(heading - angle)
  if (scene.lens.pitch > 65) {
    const compass = [
      ['朝画面右方', 'facing screen right'],
      ['朝画面右下方', 'facing lower right'],
      ['朝画面下方', 'facing the bottom edge'],
      ['朝画面左下方', 'facing lower left'],
      ['朝画面左方', 'facing screen left'],
      ['朝画面左上方', 'facing upper left'],
      ['朝画面上方', 'facing the top edge'],
      ['朝画面右上方', 'facing upper right'],
    ]
    return compass[(Math.round(Math.atan2(dy, dx * view.ratio) / (Math.PI / 4)) + 8) % 8]
  }
  if (facing > 0.91) return ['正对镜头', 'facing the viewer']
  if (facing < -0.91) return ['背对镜头', 'back to the viewer']
  const turn =
    dx < 0 ? ['面向画面左侧', 'facing screen left'] : ['面向画面右侧', 'facing screen right']
  if (facing < -0.32) return [turn[0] + '，略背向镜头', turn[1] + ', three-quarter back view']
  if (facing > 0.32) return [turn[0] + '，略面向镜头', turn[1] + ', three-quarter front view']
  return [turn[0], turn[1] + ', profile']
}

const angleText = (pitch: number) => {
  if (pitch > 78) return 'overhead shot, looking straight down'
  if (pitch > 2) return 'high angle shot, looking down ' + Math.round(pitch) + ' degrees'
  if (pitch < -2) return 'low angle shot, looking up ' + Math.round(-pitch) + ' degrees'
  return 'eye level view'
}

// 生成前按预览使用的同一组可见表面重新判断，无显示环境下也能得到一致结果。
/**
 * 用低分辨率取景计算角色在镜头中的构图信息。
 * @example cameraComposition(scene)
 */
export const cameraComposition = (scene: CameraScene) => {
  const view = cameraView(scene)
  const { lens } = scene
  const width = Math.round(320 * Math.min(view.ratio, 1))
  const height = Math.round(320 * Math.min(1, 1 / view.ratio))
  const frame = rasterCamera({ mesh: stageMesh(scene), view, width, height })
  const bounds = visibleBounds(frame)
  const roles = scene.actors.map((actor) => {
    const rect = bounds.get(actor.slot)
    const total = frame.silhouettes[actor.slot]
    const center: [number, number] = rect
      ? [
          normalizedPosition((rect.left + rect.right + 1) / width / 2),
          normalizedPosition((rect.top + rect.bottom + 1) / height / 2),
        ]
      : [0.5, 0.5]
    const isVisible = !!rect
    const depth = view.local(worldPoint(actor, 1.23, scene.stage?.span))[2]
    const [horizontal, englishSide] = sideOf(center[0])
    const [orientation, englishFacing] = orientationFor(scene, actor, view)
    const isOccluded = !!total && (rect?.count ?? 0) < total * 0.94
    const cover = isOccluded ? mainOccluder(frame, actor.slot) : undefined
    const prop = scene.obstacles?.find((item) => -item.id === cover)
    const isBySet = cover === stageSurface
    const occludedBy = isBySet
      ? { modelId: scene.stage?.modelId }
      : cover && (cover > 0 ? { slot: cover } : { obstacleId: -cover })
    const blocker = isBySet
      ? '场景几何体'
      : (prop?.name ?? scene.actors.find((person) => person.slot === cover)?.name)
    const target = facingTarget(actor, scene.actors)
    const blocked = obstruction(scene, actor, target)
    const isCrop =
      !!rect &&
      (rect.left === 0 || rect.right === width - 1 || rect.top === 0 || rect.bottom === height - 1)
    const fraction = rect ? (rect.bottom - rect.top + 1) / height : 0
    const hints = [englishSide, englishFacing]
    if (isOccluded) {
      const foreground = prop
        ? 'the ' + obstacleTypes[prop.kind].english
        : 'a person in the foreground'
      const object = isBySet ? 'the foreground architecture' : foreground
      hints.push('partially occluded by ' + object)
    }
    if (blocked) {
      hints.push('line of sight blocked by the ' + obstacleTypes[blocked.item.kind].english)
    }
    return {
      actor,
      visible: isVisible,
      occluded: isOccluded,
      blocker,
      occludedBy,
      crop: isCrop,
      depth,
      center,
      horizontal,
      orientation,
      target,
      blocked,
      fraction,
      hints,
      layer: '',
      instruction: '',
    }
  })
  const visible = roles.filter((role) => role.visible)
  const ordered = visible.slice().sort((a, b) => a.depth - b.depth)
  const range = ordered.length > 1 ? ordered[ordered.length - 1].depth - ordered[0].depth : 0
  for (const role of visible) {
    role.layer = '同一景深'
    if (range > 0.08) {
      const depth = (role.depth - ordered[0].depth) / range
      const band = Math.round(depth * 2)
      role.layer = ['前景', '中景', '后景'][band]
      role.hints.push(['foreground', 'midground', 'background'][band])
    }
    if (visible.length === 2) {
      const other = visible[0] === role ? visible[1] : visible[0]
      if (role.center[0] !== other.center[0]) {
        const isLeft = role.center[0] < other.center[0]
        if (role.horizontal === '画面中央') {
          role.horizontal = isLeft ? '画面中间偏左' : '画面中间偏右'
        }
        role.hints.push(isLeft ? 'left of the other person' : 'right of the other person')
      }
      if (role.target?.slot === other.actor.slot && !role.blocked) {
        role.hints.push('facing the other person')
      }
    }
    role.instruction = role.hints.join(', ')
  }
  const closest = ordered[0]
  const main = visible.find((item) => item.actor.slot === lens.focus) ?? closest
  const isShoulder =
    visible.length === 2 &&
    closest !== main &&
    closest.crop &&
    closest.fraction > 0.73 &&
    closest.orientation.includes('背') &&
    Math.abs(lens.pitch) < 25
  let framing = ['全身', 'full body shot']
  if (isShoulder) {
    framing = ['过肩', 'over-the-shoulder shot, foreground shoulder near frame edge']
  } else if (main && main.crop) {
    const face = view.project(worldPoint(main.actor, 1.57, scene.stage?.span))
    const waist = view.project(worldPoint(main.actor, 0.88, scene.stage?.span))
    // 竖幅中脸部可能完整而腰部已经出框，需要以投影后的实际裁切判断景别。
    framing =
      face && waist && waist.y > 1 && waist.y - face.y > 0.6
        ? ['近景', 'close-up shot']
        : ['中景', 'medium shot']
  } else if (!main || main.fraction < 0.45) {
    framing = ['远景', 'wide shot']
  }
  const pitch = cameraAngle(lens.pitch)
  const title = [
    pitch + (pitch === '平视' ? '' : ' ' + Math.abs(lens.pitch) + '°'),
    framing[0],
    lens.focalMm + ' mm',
  ]
  const cues = [angleText(lens.pitch), framing[1], lens.focalMm + 'mm lens']
  if (lens.roll) {
    title.push('画面' + (lens.roll > 0 ? '顺' : '逆') + '时针倾斜 ' + Math.abs(lens.roll) + '°')
    cues.push(
      'Dutch angle, ' +
        (lens.roll > 0 ? 'clockwise' : 'counterclockwise') +
        ' roll ' +
        Math.abs(lens.roll) +
        ' degrees',
    )
  }
  const rows = (lens.backgroundOnly ? [] : roles).map((role) => {
    const { actor, target, horizontal, orientation, layer, occluded: isOccluded, blocked } = role
    const label = actor.name + '（' + actor.slot + '号）'
    if (!role.visible)
      return (
        label +
        (isOccluded ? '完全被' + (role.blocker ?? '前景') + '遮挡' : '在画外') +
        '，不画出此人。'
      )
    const body = [
      label + (actor.appearance ? '，' + actor.appearance : ''),
      horizontal,
      visible.length > 1 ? layer : '',
      orientation,
    ]
    if (target) {
      body.push('面向' + target.name)
    }
    if (blocked) {
      body.push('两人视线被' + blocked.item.name + '挡住')
    }
    if (isOccluded) {
      body.push('身体部分被' + (role.blocker ?? '前景') + '遮挡')
    }
    return body.filter(Boolean).join('，') + '。'
  })
  if (scene[resolvedModel]) {
    rows.unshift('保持建筑的比例、开口位置和遮挡关系。')
  }
  if (lens.backgroundOnly) {
    rows.unshift('仅画场景，不画人物。')
    cues.push('empty location, no people')
  }
  for (const prop of scene.obstacles ?? []) {
    const rect = bounds.get(-prop.id)
    if (!rect) {
      continue
    }
    const [side, english] = sideOf((rect.left + rect.right + 1) / (2 * width))
    rows.push(prop.name + '在' + side + '，高 ' + prop.heightCm + ' 厘米。')
    cues.push(obstacleTypes[prop.kind].english + ' ' + english)
  }
  if (visible.length > 1) {
    const order = visible.slice().sort((a, b) => a.center[0] - b.center[0])
    if (order.every((item, index) => !index || item.center[0] !== order[index - 1].center[0])) {
      rows.push(
        '从左到右依次为' + order.map((item) => item.actor.name).join('、') + '，保持这一顺序。',
      )
    }
  }
  const description = [
    title.join(' · ') +
      (lens.backgroundOnly
        ? '。以观众视角为准，勿镜像。'
        : '。以观众视角为准，保持人物身份和方向，勿镜像。'),
    ...rows,
  ].join('\n')
  return { roles, visible, view, description, framing: framing[0], instruction: cues.join(', ') }
}
