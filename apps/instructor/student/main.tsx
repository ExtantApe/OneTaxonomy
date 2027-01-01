import '@extantape/onetaxonomy-react/styles.css'
import './student.css'
import { createRoot } from 'react-dom/client'

import { classroom } from './api'
import { Student } from './Student'

// The QR code carries the class code after the #, which browsers don't send to the server.
const code = new URLSearchParams(location.hash.slice(1)).get('code') ?? ''
if (code) history.replaceState(null, '', location.pathname)

createRoot(document.getElementById('root')!).render(<Student classroom={classroom} code={code} />)
