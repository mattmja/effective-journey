import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import Home from './components/Home'
import { ToastProvider } from './components/ui'

const TripPage = lazy(() => import('./components/TripPage'))

export function navigate(path: string) {
  history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto max-w-md p-6 text-center" role="alert">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="footnote mt-2">{this.state.error.message}</p>
        <button className="btn mt-4" onClick={() => location.reload()}>Reload</button>
      </div>
    )
  }
}

export default function App() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const on = () => setPath(location.pathname)
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  const m = path.match(/^\/t\/([a-z0-9]+)/)
  return (
    <Boundary>
      <ToastProvider>
        {m ? (
          <Suspense fallback={<div className="p-6 text-secondary" role="status">Loading trip…</div>}>
            <TripPage key={m[1]} token={m[1]} />
          </Suspense>
        ) : (
          <Home />
        )}
      </ToastProvider>
    </Boundary>
  )
}
