import { Suspense } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { lazyWithRetry } from './utils/lazyWithRetry'
import Layout from './components/Layout'
import RouteMeta from './components/RouteMeta'
import ScrollToTop from './components/ScrollToTop'
import NotFound from './pages/NotFound'
import Home from './pages/Home'

// 站点页面按路由懒加载：首屏只加载封面与导航，其余分包按需拉取
const Hall = lazyWithRetry(() => import('./pages/Hall'))
const Story = lazyWithRetry(() => import('./pages/Story'))
const Characters = lazyWithRetry(() => import('./pages/Characters'))
const CharacterDetail = lazyWithRetry(() => import('./pages/CharacterDetail'))
const Lore = lazyWithRetry(() => import('./pages/Lore'))
const History = lazyWithRetry(() => import('./pages/History'))
const HistoryDetail = lazyWithRetry(() => import('./pages/HistoryDetail'))
const Events = lazyWithRetry(() => import('./pages/Events'))
const Ruyi = lazyWithRetry(() => import('./pages/Ruyi'))

// 互动游戏平台：懒加载分包，新增代码集中在 src/game/**
const GameLayout = lazyWithRetry(() => import('./game/GameLayout'))
const GameHall = lazyWithRetry(() => import('./game/pages/GameHall'))
const GameStory = lazyWithRetry(() => import('./game/pages/GameStory'))
const GameStoryPlayer = lazyWithRetry(() => import('./game/pages/GameStoryPlayer'))
const GameWorld = lazyWithRetry(() => import('./game/pages/GameWorld'))
const GameCharacters = lazyWithRetry(() => import('./game/pages/GameCharacters'))
const GameSkills = lazyWithRetry(() => import('./game/pages/GameSkills'))
const GameClues = lazyWithRetry(() => import('./game/pages/GameClues'))
const GameEndings = lazyWithRetry(() => import('./game/pages/GameEndings'))
const GameProgress = lazyWithRetry(() => import('./game/pages/GameProgress'))
const GameBattlePreview = lazyWithRetry(() => import('./game/pages/GameBattlePreview'))
const GameMembership = lazyWithRetry(() => import('./game/pages/GameMembership'))

export default function App() {
  return (
    <HashRouter>
      <ScrollToTop />
      <RouteMeta />
      <Suspense fallback={<p className="page-loading">载入中…</p>}>
        <Routes>
        <Route path="/" element={<Home />} />
        <Route element={<Layout />}>
          <Route path="/hall" element={<Hall />} />
          <Route path="/story" element={<Story />} />
          <Route path="/story/:id" element={<Story />} />
          <Route path="/characters" element={<Characters />} />
          <Route path="/characters/:id" element={<CharacterDetail />} />
          <Route path="/lore" element={<Lore />} />
          <Route path="/history" element={<History />} />
          <Route path="/history/:id" element={<HistoryDetail />} />
          <Route path="/events" element={<Events />} />
          <Route path="/ruyi" element={<Ruyi />} />
          <Route
            path="/game"
            element={
              <Suspense fallback={<p className="page-loading">载入中…</p>}>
                <GameLayout />
              </Suspense>
            }
          >
            <Route index element={<GameHall />} />
            <Route path="story" element={<GameStory />} />
            <Route path="story/:chapterId/play" element={<GameStoryPlayer />} />
            <Route path="world" element={<GameWorld />} />
            <Route path="characters" element={<GameCharacters />} />
            <Route path="skills" element={<GameSkills />} />
            <Route path="clues" element={<GameClues />} />
            <Route path="endings" element={<GameEndings />} />
            <Route path="progress" element={<GameProgress />} />
            <Route path="battle-preview" element={<GameBattlePreview />} />
            <Route path="membership" element={<GameMembership />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
        </Routes>
      </Suspense>
    </HashRouter>
  )
}
