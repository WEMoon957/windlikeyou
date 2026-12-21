import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { AppError } from '../errors'
import type { Logger } from '../logger'

interface BodyParserError extends Error {
  status?: number
  type?: string
}

/** 统一错误出口：前端只拿到错误码与中文文案，异常栈只进服务端日志 */
export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err)

    if (err instanceof AppError) {
      if (err.status >= 500) {
        logger.error({ msg: 'app error', requestId: req.requestId, code: err.code, err: err.message })
      }
      res.status(err.status).json({
        error: { code: err.code, message: err.message, retryable: err.retryable, details: err.details ?? null },
      })
      return
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_FAILED',
          message: '请求参数校验失败',
          retryable: false,
          // 只回显字段路径与原因，不回显收到的值
          details: err.issues.map((i) => ({ path: i.path.join('.'), reason: i.message })),
        },
      })
      return
    }

    const parseErr = err as BodyParserError
    if (parseErr instanceof Error && (parseErr.type || parseErr.status)) {
      const tooLarge = parseErr.type === 'entity.too.large'
      res.status(tooLarge ? 413 : 400).json({
        error: {
          code: 'VALIDATION_FAILED',
          message: tooLarge ? '请求体过大' : '请求体不是合法的 JSON',
          retryable: false,
          details: null,
        },
      })
      return
    }

    logger.error({
      msg: 'unhandled error',
      requestId: req.requestId,
      path: req.path,
      err: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    })
    res.status(500).json({
      error: { code: 'INTERNAL', message: '服务器内部错误', retryable: true, details: null },
    })
  }
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: '接口不存在', retryable: false, details: null },
  })
}
