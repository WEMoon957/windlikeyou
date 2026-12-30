import { z } from 'zod'

/** 技能 code：与 story_skills.code 同格式 */
export const SkillCodeParamSchema = z.string().min(1).max(64).regex(/^[a-z][a-z0-9_]*$/)

/** 升级接口不接受客户端传入的等级或费用：一切以服务端状态为准 */
export const UpgradeSkillBodySchema = z.object({}).strict()
