import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
}

/** 页面级错误边界：渲染异常时给出可恢复界面，而不是整站白屏 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Page render error:', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="error-boundary" role="alert">
        <p className="page-kicker">意外中断</p>
        <h1 className="page-title">页面暂时无法显示</h1>
        <p className="page-desc">页面数据出现了异常。你可以重新载入，或返回封面重新开始。</p>
        <div className="btn-row error-boundary-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            重新载入
          </button>
          <a className="btn" href="#/">
            返回封面
          </a>
        </div>
      </div>
    )
  }
}
