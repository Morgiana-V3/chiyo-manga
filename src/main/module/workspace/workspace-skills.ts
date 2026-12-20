/** 合并内置与本地技能，校验自定义项并保护内置编号免受覆盖或删除。 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import {
  builtinWorkspaceSkills,
  workspaceSkillIdSchema,
  workspaceSkillInputSchema,
  workspaceSkillSchema,
  type WorkspaceSkill,
} from '@/shared/agent/workspace-skills'
import { atomicFile } from '@/main/lib/atomic-file'

const filename = 'workspace-skills.json'
const builtinIds = new Set(builtinWorkspaceSkills.map(({ id }) => id))

const readCustomSkills = (dir: string): WorkspaceSkill[] => {
  const file = join(dir, filename)
  if (!existsSync(file)) {
    return []
  }
  return z
    .array(workspaceSkillSchema)
    .parse(JSON.parse(readFileSync(file, 'utf8')))
    .filter(({ id, builtin }) => !builtin && !builtinIds.has(id))
}

const writeCustomSkills = (dir: string, skills: WorkspaceSkill[]): void => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, filename)
  atomicFile.replace(file, JSON.stringify(skills, null, 2))
}

/**
 * 合并内置技能与本机自定义技能，返回可供界面使用的列表。
 * @example skillService.getSkills(dir)
 */
const listWorkspaceSkills = (dir: string): WorkspaceSkill[] => {
  return [...builtinWorkspaceSkills.map((skill) => ({ ...skill })), ...readCustomSkills(dir)]
}

/**
 * 新增或修改本机技能，拒绝覆盖内置技能。
 * @example skillService.saveSkill(dir, input)
 */
const saveWorkspaceSkill = (dir: string, input: unknown): WorkspaceSkill => {
  const fields = workspaceSkillInputSchema.parse(input)
  const id = fields.id ?? randomUUID()
  if (builtinIds.has(id)) {
    throw new UserIssue('官方技能不可修改')
  }
  const skills = readCustomSkills(dir)
  const index = skills.findIndex((skill) => skill.id === id)
  const skill = { ...fields, id, updatedAt: new Date().toISOString() }
  if (index === -1) {
    skills.push(skill)
  } else {
    skills[index] = skill
  }
  writeCustomSkills(dir, skills)
  return skill
}

/**
 * 删除指定自定义技能并返回剩余列表，内置技能不可删除。
 * @example skillService.deleteSkill(dir, input)
 */
const deleteWorkspaceSkill = (dir: string, input: unknown): WorkspaceSkill[] => {
  const id = workspaceSkillIdSchema.parse(input)
  if (builtinIds.has(id)) {
    throw new UserIssue('官方技能不可删除')
  }
  const skills = readCustomSkills(dir)
  const remaining = skills.filter((skill) => skill.id !== id)
  if (remaining.length !== skills.length) {
    writeCustomSkills(dir, remaining)
  }
  return [...builtinWorkspaceSkills.map((skill) => ({ ...skill })), ...remaining]
}

/**
 * 管理内置技能和本机自定义技能，限制对内置条目的修改。
 * @example skillService.getSkills(dir)
 */
const skillService = {
  getSkills: listWorkspaceSkills,
  saveSkill: saveWorkspaceSkill,
  deleteSkill: deleteWorkspaceSkill,
}

export { skillService }
