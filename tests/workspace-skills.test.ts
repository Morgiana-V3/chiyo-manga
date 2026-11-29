import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import {
  deleteWorkspaceSkill,
  listWorkspaceSkills,
  saveWorkspaceSkill,
} from '../src/main/workspace-skills'
import { builtinWorkspaceSkills, parseImportedSkillDocument } from '../src/shared/workspace-skills'

function fixture(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'chiyo-workspace-skills-'))
  t.after(() => rmSync(directory, { force: true, recursive: true }))
  return directory
}

test('技能列表始终包含六个官方技能，且官方技能不可覆盖或删除', (t) => {
  const directory = fixture(t)
  const skills = listWorkspaceSkills(directory)
  assert.deepEqual(
    skills.map(({ id }) => id),
    [
      'storyboard-composition',
      'monochrome-rhythm',
      'dialogue-lettering',
      'visual-continuity',
      'script-notes',
      'manga-prompt-director',
    ],
  )
  assert.ok(skills.every(({ builtin, prompt }) => builtin && prompt))
  assert.equal(new Set(skills.map(({ id }) => id)).size, skills.length)
  for (const { id } of skills) {
    assert.throws(
      () =>
        saveWorkspaceSkill(directory, {
          id,
          name: '覆盖官方',
          description: '',
          prompt: '不能保存',
        }),
      /官方技能不可修改/,
    )
    assert.throws(() => deleteWorkspaceSkill(directory, id), /官方技能不可删除/)
  }
})

test('自定义技能可保存、更新和删除，并能从磁盘重新读取', (t) => {
  const directory = fixture(t)
  const input = { name: '节奏检查', description: '检查最后两格', prompt: '记下页面末尾的转折' }
  const saved = saveWorkspaceSkill(directory, input)
  assert.ok(saved.updatedAt)
  assert.deepEqual(listWorkspaceSkills(directory).at(-1), saved)
  const updated = saveWorkspaceSkill(directory, { ...input, id: saved.id, name: '最后一格' })
  assert.deepEqual(listWorkspaceSkills(directory), [...builtinWorkspaceSkills, updated])
  assert.deepEqual(JSON.parse(readFileSync(join(directory, 'workspace-skills.json'), 'utf8')), [
    updated,
  ])
  assert.deepEqual(deleteWorkspaceSkill(directory, updated.id), builtinWorkspaceSkills)
  assert.deepEqual(listWorkspaceSkills(directory), builtinWorkspaceSkills)
})

test('读取 YAML frontmatter、Markdown 标题以及纯文本文件名', () => {
  assert.deepEqual(
    parseImportedSkillDocument(
      'notes.md',
      '\uFEFF---\r\nname: "检查角色"\r\ndescription: \'核对服装\'\r\n---\r\n\r\n比较发色。\r\n逐项回复。',
    ),
    { name: '检查角色', description: '核对服装', prompt: '比较发色。\n逐项回复。' },
  )
  assert.deepEqual(parseImportedSkillDocument('notes.md', '# 分镜笔记\n\n- 检查轴线'), {
    name: '分镜笔记',
    description: '',
    prompt: '- 检查轴线',
  })
  assert.deepEqual(parseImportedSkillDocument('C:\\技能\\精简对白.txt', ' 保留语气。\n'), {
    name: '精简对白',
    description: '',
    prompt: '保留语气。',
  })
  assert.throws(() => parseImportedSkillDocument('blank.md', '# 空指令\n\n'))
})
