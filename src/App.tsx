import { Suspense, lazy } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import RouteMeta from './components/RouteMeta'
import ScrollToTop from './components/ScrollToTop'
import NotFound from './pages/NotFound'
import CharacterDetail from './pages/CharacterDetail'
import Characters from './pages/Characters'
import Events from './pages/Events'
import Hall from './pages/Hall'
import History from './pages/History'
import HistoryDetail from './pages/HistoryDetail'
import Home from './pages/Home'
import Lore from './pages/Lore'
import Ruyi from './pages/Ruyi'
import Story from './pages/Story'

// 互动游戏平台：懒加载分包，新增代码集中在 src/game/**
const GameLayout = lazy(() => import('./game/GameLayout'))
const GameHall = lazy(() => import('./game/pages/GameHall'))
const GameStory = lazy(() => import('./game/pages/GameStory'))
const GameStoryPlayer = lazy(() => import('./game/pages/GameStoryPlayer'))
const GameWorld = lazy(() => import('./game/pages/GameWorld'))
const GameCharacters = lazy(() => import('./game/pages/GameCharacters'))
const GameClues = lazy(() => import('./game/pages/GameClues'))
const GameEndings = lazy(() => import('./game/pages/GameEndings'))
const GameProgress = lazy(() => import('./game/pages/GameProgress'))

export default function App() {
  return (
    <HashRouter>
      <ScrollToTop />
      <RouteMeta />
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
            <Route path="clues" element={<GameClues />} />
            <Route path="endings" element={<GameEndings />} />
            <Route path="progress" element={<GameProgress />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
