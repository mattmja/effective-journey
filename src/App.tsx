import { useEffect, useState } from 'react'
import Home from './components/Home'
import TripPage from './components/TripPage'

export function navigate(path: string) {
  history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export default function App() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const on = () => setPath(location.pathname)
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  const m = path.match(/^\/t\/([a-z0-9]+)/)
  return m ? <TripPage key={m[1]} token={m[1]} /> : <Home />
}
