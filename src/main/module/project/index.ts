/** 管理工程和桌面会话。archive 读写归档，recovery 负责恢复与版本同步，resource 定位素材、字体与输出目录。 */
export { type DesktopContext, createDesktopContext } from './desktop-context'
export { frontendInput } from './frontend-input'
export { productionPath, productionName } from '@/main/module/project/resource/production-paths'
export {
  readProjectArchive,
  projectArchiveSource,
} from '@/main/module/project/archive/project-archive'
export { registerProjectDialog } from './project-dialog'
export {
  sameFilePath,
  sha256,
  projectFile,
  ProjectFileChanged,
} from '@/main/module/project/archive/project-file'
export { compareProjects } from '@/main/module/project/recovery/project-merge'
export { ProjectStore } from './project-store'
export { writeProjectZip } from '@/main/module/project/archive/project-zip'
export { RecentProjects } from '@/main/module/project/recovery/recent-projects'
export { TextDraftRecovery } from '@/main/module/project/recovery/text-draft-recovery'
