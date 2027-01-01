import '@extantape/onetaxonomy-react/styles.css'
import './oneorigin.css'
import './app.css'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { tauriHost } from './host'

createRoot(document.getElementById('root')!).render(<App host={tauriHost} />)
