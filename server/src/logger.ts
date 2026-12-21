/**
 * 结构化日志：单行 JSON，只写 stdout。
 * 禁止记录凭证、令牌、完整邮箱；调用方负责脱敏（见 maskEmail / hashIp）。
 */
type Level = 'info' | 'warn' | 'error'

export interface Logger {
  info(fields: Record<string, unknown>): void
  warn(fields: Record<string, unknown>): void
  error(fields: Record<string, unknown>): void
}

const emit = (level: Level, fields: Record<string, unknown>) => {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, ...fields })
  if (level === 'error') process.stderr.write(`${line}\n`)
  else process.stdout.write(`${line}\n`)
}

export const logger: Logger = {
  info: (fields) => emit('info', fields),
  warn: (fields) => emit('warn', fields),
  error: (fields) => emit('error', fields),
}

/** 测试用：把日志收集到数组，便于断言"日志中不出现凭证" */
export function createMemoryLogger(sink: Record<string, unknown>[]): Logger {
  const push = (level: Level) => (fields: Record<string, unknown>) => {
    sink.push({ level, ...fields })
  }
  return { info: push('info'), warn: push('warn'), error: push('error') }
}
