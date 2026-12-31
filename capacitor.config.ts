/**
 * Capacitor 配置（安卓打包壳）。
 *
 * 本文件不引入任何依赖：安装好 @capacitor/cli 后 `npx cap` 会直接读取它。
 * 打包步骤、工具链要求与更新策略见 docs/android.md。
 */
const config = {
  /** 包名：首次发布后不要再改（改了就是另一个应用，无法覆盖升级） */
  appId: 'com.qiufeng.ruokui',
  appName: '秋枫若葵',
  /** npm run android:build 的产物目录 */
  webDir: 'build/android-web',
  server: {
    /** 本地资源也走 https 方案，避免 WebView 对 http 资源的限制 */
    androidScheme: 'https',
  },
  android: {
    /** 不允许混合内容：更新包与资源一律 https */
    allowMixedContent: false,
  },
} as const

export default config
