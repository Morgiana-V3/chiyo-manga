import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  builtinWorkspaceSkills,
  workspaceSkillIdSchema,
  workspaceSkillInputSchema,
  workspaceSkillSchema,
  type WorkspaceSkill,
} from '../shared/workspace-skills'

const filename = 'workspace-skills.json'
const builtinIds = new Set(builtinWorkspaceSkills.map(({ id }) => id))

function readCustomSkills(dir: string): WorkspaceSkill[] {
  const file = join(dir, filename)
  if (!existsSync(file)) {
    return []
  }
  return z
    .array(workspaceSkillSchema)
    .parse(JSON.parse(readFileSync(file, 'utf8')))
    .filter(({ id, builtin }) => !builtin && !builtinIds.has(id))
}

function writeCustomSkills(dir: string, skills: WorkspaceSkill[]): void {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, filename)
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temporary, JSON.stringify(skills, null, 2), { mode: 0o600 })
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
}

export function listWorkspaceSkills(dir: string): WorkspaceSkill[] {
  return [...builtinWorkspaceSkills.map((skill) => ({ ...skill })), ...readCustomSkills(dir)]
}

export function saveWorkspaceSkill(dir: string, input: unknown): WorkspaceSkill {
  const fields = workspaceSkillInputSchema.parse(input)
  const id = fields.id ?? randomUUID()
  if (builtinIds.has(id)) {
    throw new Error('官方技能不可修改')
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

export function deleteWorkspaceSkill(dir: string, input: unknown): WorkspaceSkill[] {
  const id = workspaceSkillIdSchema.parse(input)
  if (builtinIds.has(id)) {
    throw new Error('官方技能不可删除')
  }
  const skills = readCustomSkills(dir)
  const remaining = skills.filter((skill) => skill.id !== id)
  if (remaining.length !== skills.length) {
    writeCustomSkills(dir, remaining)
  }
  return [...builtinWorkspaceSkills.map((skill) => ({ ...skill })), ...remaining]
}
