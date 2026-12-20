/** 约定制作流程和步骤的稳定编号，供技能、工作台引用和导出共用。 */

export type WorkflowStep = {
  /** 制作流程内的步骤标识。 */
  id: string
  /** 步骤的显示名称。 */
  name: string
  /** 执行本步骤需要使用的工具。 */
  tool: string
  /** 作者需要完成的具体工作。 */
  action: string
  /** 用于练习此步骤的操作说明。 */
  practice: string
  /** 结束本步骤前应核对的结果。 */
  check: string
  /** 供画布助理使用的提问或操作要求。 */
  prompt: string
  /** 配套指引标识，无对应指引时省略。 */
  guide?: string
}

export type ProductionWorkflow = {
  /** 制作流程的稳定标识。 */
  id: string
  /** 资料库内显示的流程名称。 */
  name: string
  /** 流程的用途和适用场景。 */
  summary: string
  /** 单独引用或复制某一步时也要保留的规则。 */
  rules?: string[]
  /** 参与流程的模型及各自的分工。 */
  models: {
    /** 模型的显示名称。 */
    name: string
    /** 此模型在流程中负责的工作。 */
    job: string
    /** 使用该模型时要遵守的限制。 */
    limit: string
  }[]
  /** 按执行顺序排列的制作步骤。 */
  steps: WorkflowStep[]
}
