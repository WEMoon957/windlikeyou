import { useBgm } from './useBgm'

/**
 * 背景音乐控件：开关（aria-pressed）、音量滑块、播放状态。
 * 全部为原生 button / range，键盘可操作（Enter/Space 切换开关，方向键调音量）。
 */
export function BgmControls() {
  const { enabled, volume, playing, error, setEnabled, setVolume } = useBgm()
  // “开启但尚未播放”是首次交互前的等待态，不显示成像是用户主动暂停的“已暂停”
  const statusText = error ? '加载失败' : playing ? '播放中' : enabled ? '等待播放' : '已关闭'
  const statusClass = error ? 'is-error' : playing ? 'is-playing' : 'is-paused'
  const percent = Math.round(volume * 100)

  return (
    <div className="g-bgm" role="group" aria-label="背景音乐控制">
      <button
        type="button"
        className="g-bgm-toggle"
        aria-pressed={enabled}
        aria-label={enabled ? '关闭背景音乐' : '开启背景音乐'}
        onClick={() => setEnabled(!enabled)}
      >
        <span className="g-bgm-icon" aria-hidden="true">
          {enabled ? '♪' : '×'}
        </span>
        {enabled ? '音乐 开' : '音乐 关'}
      </button>

      <label className="g-bgm-volume">
        <span className="g-bgm-volume-label">音量</span>
        <input
          className="g-bgm-range"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label="背景音乐音量"
          aria-valuetext={`${percent}%`}
          onChange={(e) => setVolume(Number(e.target.value))}
        />
        <span className="g-bgm-percent" aria-hidden="true">
          {percent}%
        </span>
      </label>

      <span
        className={`g-bgm-status ${statusClass}`}
        role="status"
        aria-live="polite"
        aria-label={`背景音乐状态：${statusText}`}
        title={error ?? undefined}
      >
        {statusText}
      </span>
    </div>
  )
}

/** 精简开关：供全屏视觉小说顶栏使用，保证进入剧情后仍可随时静音 / 恢复音乐 */
export function BgmToggleButton({ className = 'vn-topbar-btn' }: { className?: string }) {
  const { enabled, setEnabled } = useBgm()
  return (
    <button
      type="button"
      className={className}
      aria-pressed={enabled}
      aria-label={enabled ? '关闭背景音乐' : '开启背景音乐'}
      onClick={() => setEnabled(!enabled)}
    >
      {enabled ? '音乐 开' : '音乐 关'}
    </button>
  )
}
