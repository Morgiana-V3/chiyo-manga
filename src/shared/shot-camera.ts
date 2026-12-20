/** 约定镜头的景别、视角与拍摄参数，整理可传给绘制服务的镜头说明。 */
import { z } from 'zod'

// 机位按单格确定，与角色描述独立保存。调整角度时保留作者提示词和后续画格的台词。
export const cameraSchema = z.object({
  /** 叙事所需的景别或插入镜头。 */
  framing: z.enum(['wide', 'full', 'medium', 'close', 'extreme', 'insert']).optional(),
  /** 观察人物的视角或主观机位。 */
  view: z
    .enum(['level', 'high', 'low', 'side', 'back', 'shoulder', 'subjective', 'tilt'])
    .optional(),
  /** 当前动作所处的叙事阶段。 */
  beat: z.enum(['setup', 'windup', 'travel', 'contact', 'result', 'reaction']).optional(),
  /** 主体相对画面的运动方向。 */
  travel: z.enum(['left', 'right', 'up', 'down', 'toward', 'away']).optional(),
})
export type ShotCamera = z.infer<typeof cameraSchema>
type Option = [name: string, prompt: string]
export const shotScales = {
  wide: ['远景', 'wide establishing shot, show the setting and spatial relationships'],
  full: ['全景', 'full body long shot, figures entirely within the composition'],
  medium: ['中景', 'medium shot, waist up, clear body language'],
  close: ['近景', 'close-up shot, focus on the facial expression'],
  extreme: ['大特写', 'extreme close-up, fill the frame with one telling detail'],
  insert: ['细节', 'insert shot of a single significant detail, tight crop'],
} satisfies Record<NonNullable<ShotCamera['framing']>, Option>
export const cameraViews = {
  level: ['平视', 'eye level view'],
  high: ['俯拍', 'high angle view from diagonally above'],
  low: ['仰拍', 'low angle view from below'],
  side: ['侧面', 'side view, profile'],
  back: ['背面', 'rear view, from behind'],
  shoulder: ['过肩', 'over-the-shoulder shot, foreground shoulder at the very edge'],
  subjective: ['主观', 'first-person point of view through the eyes of the observer'],
  tilt: ['倾斜', 'Dutch angle, diagonal horizon'],
} satisfies Record<NonNullable<ShotCamera['view']>, Option>
export const actionBeats = {
  setup: ['站位', 'establish the distance and relative positions before the action'],
  windup: ['预备', 'a single moment of anticipation, weight shifting before the action'],
  travel: ['运动', 'one decisive moving pose, clear line of action and separated silhouettes'],
  contact: ['接触', 'isolate the exact point of contact in one instant, clear contours'],
  result: ['结果', 'show only the immediate aftermath, the changed position or object'],
  reaction: ['反应', 'hold on the reaction to what just happened, a clear eyeline'],
} satisfies Record<NonNullable<ShotCamera['beat']>, Option>
export const screenTravel = {
  left: ['向左', 'movement across the frame from right to left'],
  right: ['向右', 'movement across the frame from left to right'],
  up: ['向上', 'movement toward the top of the frame'],
  down: ['向下', 'movement toward the bottom of the frame'],
  toward: ['靠近', 'movement toward the camera'],
  away: ['远离', 'movement away from the camera'],
} satisfies Record<NonNullable<ShotCamera['travel']>, Option>

// 从动作直接切到结果往往是有意安排，这里只给出建议。
/**
 * 根据前一镜头的动作阶段和运动方向推导后续镜头。
 * @example continueAction(prior)
 */
export const continueAction = (prior?: ShotCamera): ShotCamera | undefined => {
  if (!prior?.beat || prior.beat === 'reaction') return
  const travel = prior.travel
  switch (prior.beat) {
    case 'setup':
      return { beat: 'windup', framing: 'medium', travel }
    case 'windup':
      return { beat: 'travel', framing: 'full', travel }
    case 'travel':
      return { beat: 'contact', framing: 'insert', travel }
    case 'contact':
      return { beat: 'result', framing: 'medium', travel }
    case 'result':
      return { beat: 'reaction', framing: 'close', travel: undefined }
  }
}

/**
 * 将镜头设置转换为可附加到生图提示中的取景说明。
 * @example cameraInstruction(camera)
 */
export const cameraInstruction = (camera?: ShotCamera) => {
  return [
    camera?.framing && shotScales[camera.framing][1],
    camera?.view && cameraViews[camera.view][1],
    camera?.beat && actionBeats[camera.beat][1],
    camera?.travel && screenTravel[camera.travel][1],
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * 组合镜头属性生成显示名称。
 * @example cameraName(camera)
 */
export const cameraName = (camera?: ShotCamera) => {
  return [
    camera?.framing && shotScales[camera.framing][0],
    camera?.view && cameraViews[camera.view][0],
    camera?.beat && actionBeats[camera.beat][0],
    camera?.travel && screenTravel[camera.travel][0],
  ]
    .filter(Boolean)
    .join(' · ')
}
