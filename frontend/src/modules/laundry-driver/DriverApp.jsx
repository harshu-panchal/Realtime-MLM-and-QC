import '@fontsource-variable/inter'
import './styles/host.css'
import './styles/index.css'
import './styles/pages.css'
import App from './App.jsx'
import { Router } from './routes/router.jsx'
import { SessionProvider } from './context/session.jsx'
import { LocationProvider } from './context/location.jsx'
import { ToastProvider } from './components/Toast.jsx'

/** The laundry driver app, shown under /driver. It has its own login. */
export default function DriverApp() {
  return (
    // data-lenis-prevent: the screens scroll themselves.
    <div className="driver-app" data-lenis-prevent>
      <SessionProvider>
        <LocationProvider>
          <Router>
            <ToastProvider>
              <App />
            </ToastProvider>
          </Router>
        </LocationProvider>
      </SessionProvider>
    </div>
  )
}
