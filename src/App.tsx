import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { AIWordProvider } from './features/ai/AIWordProvider'
import { AppProvider } from './state/AppContext'
import { ToastProvider } from './state/ToastContext'
import { BookPage } from './pages/BookPage'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProfilePage } from './pages/ProfilePage'
import { ReviewPage } from './pages/ReviewPage'
import { StudyPage } from './pages/StudyPage'
import { WordListPage } from './pages/WordListPage'

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <ToastProvider>
          <AIWordProvider>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                <Route path="library" element={<LibraryPage />} />
                <Route path="library/:bookId" element={<BookPage />} />
                <Route path="library/:bookId/words" element={<WordListPage />} />
                <Route path="study" element={<StudyPage />} />
                <Route path="review" element={<ReviewPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </AIWordProvider>
        </ToastProvider>
      </AppProvider>
    </BrowserRouter>
  )
}
