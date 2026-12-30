import type { GameApiMode } from './api/contract'

/**
 * 游戏区模式文案的唯一来源：本地模式（localStorage）与云端模式（HTTP 后端）。
 * 页面、通知条和错误标题都从这里派生，避免切换 VITE_GAME_API_MODE=http 后仍显示“本地模式”。
 */
export interface GameModeCopy {
  /** 短模式名：本地模式 / 云端模式 */
  label: string
  /** 页头副标题 */
  phase: string
  /** 模式说明条 */
  notice: string
  /** 大厅主体 ID 标签 */
  playerIdLabel: string
  /** 主体 ID 来源说明 */
  playerIdSource: string
  /** 读取类错误标题（不含冒号） */
  loadErrorTitle: string
}

export function gameModeCopy(mode: GameApiMode): GameModeCopy {
  if (mode === 'http' && import.meta.env.VITE_GAME_GUEST_PREVIEW === '1') {
    return {
      label: '游客预览',
      phase: '视觉小说样板 · 游客预览',
      notice: '临时游客预览：存档在当前站点实例内，重启或重新部署可能清空，暂不支持账号绑定与跨设备同步。',
      playerIdLabel: '玩家 ID（临时）',
      playerIdSource: '当前实例签发',
      loadErrorTitle: '读取预览数据失败',
    }
  }
  if (mode === 'http') {
    return {
      label: '云端模式',
      phase: '视觉小说样板 · 云端模式',
      notice: '云端模式：进度与存档保存在服务端，可绑定账号跨设备继续。',
      playerIdLabel: '玩家 ID（云端）',
      playerIdSource: '服务端签发',
      loadErrorTitle: '读取云端数据失败',
    }
  }
  return {
    label: '本地模式',
    phase: '视觉小说样板 · 本地模式',
    notice: '本地模式：进度与存档仅保存在本机浏览器，清除浏览器数据即丢失。',
    playerIdLabel: '游客 ID（本地）',
    playerIdSource: '仅存于本机',
    loadErrorTitle: '读取本地数据失败',
  }
}
