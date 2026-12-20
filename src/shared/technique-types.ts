/** 定义技法目录、试排版式和原图比较区域，供目录、图例与案例数据共同使用。 */
export type TechniqueLayout =
  | 'single'
  | 'pair'
  | 'triptych'
  | 'hero'
  | 'inset'
  | 'diagonal'
  | 'column'
  | 'grid'
  | 'panorama'
  | 'borderless'
  | 'bleed'
  | 'pause'
  | 'staggered'
  | 'vertical-span'
  | 'diagonal-strips'
  | 'spread'
  | 'overlap'
  | 'portrait-sidebar'
  | 'serpentine'
  | 'split-top'
  | 'split-middle'
  | 'wide-first'
  | 'wide-middle'
  | 'wide-last'

export type StoryboardTechnique = {
  /** 供分镜和资料引用的技法标识。 */
  id: string
  /** 资料库显示的技法名称。 */
  name: string
  /** 所属的技法分类。 */
  group: string
  /** 同义词和其他可搜索名称。 */
  aliases: string[]
  /** 适用的叙事目的和画面情境。 */
  use: string
  /** 使用这种技法时应避免的问题。 */
  caution: string
  /** 试排时采用的画格布局。 */
  layout: TechniqueLayout
  /** 按阅读顺序编排的叙事步骤。 */
  beats: {
    /** 本步骤在技法面板显示的名称。 */
    title: string
    /** 当前画格应表现的动作和构图要求。 */
    direction: string
  }[]
  /** 引用原案例的步骤号，从一开始，省略时沿用全部步骤。 */
  sourceSteps?: number[]
  /** 可追溯的参考资料来源。 */
  sources: string[]
}

// 试排沿用完整六格稿的步骤编号，临时省略停顿时保留作者原来的台词。
export type TechniqueTrial = {
  /** 对比方案所用的试排布局。 */
  layout: TechniqueLayout
  /** 需要采用的原案例步骤号，从一开始，省略时采用完整步骤。 */
  steps?: number[]
}
export type TechniqueArt = {
  /** 技法示意图的相对文件名。 */
  file: string
  /** 参考图配套的图注。 */
  caption: string
  /** 按步骤排列的示意图文件，没有分步图时使用整图。 */
  steps?: string[]
  /** 可供并排比较的原图信息，单图示例可省略。 */
  compare?: {
    /** 对照原图的宽度，单位为像素。 */
    width: number
    /** 对照原图的高度，单位为像素。 */
    height: number
    /** 阅读两种构图时需要回答的问题。 */
    question: string
    /** 原图中可独立查看和试排的版本。 */
    variants: {
      /** 对照版本名称。 */
      label: string
      /** 原图中的左、上、宽和高，单位为未缩放的原图像素。 */
      rect: [number, number, number, number]
      /** 该版本的画面特点和观察提示。 */
      note: string
      /** 可供试排的布局，未提供时只展示示例。 */
      trial?: TechniqueTrial
    }[]
  }
}
