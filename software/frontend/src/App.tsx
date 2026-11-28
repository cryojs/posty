import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth';
import { Build } from './pages/Build';
import { CityPreview } from './pages/CityPreview';
import { ControlRoom } from './pages/ControlRoom';
import { GlobePreview } from './pages/GlobePreview';
import { Home } from './pages/Home';
import { HomeClassic } from './pages/HomeClassic';
import { HowItWorks } from './pages/HowItWorks';
import { Login } from './pages/Login';
import { MapView } from './map-view/MapView';

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/classic" element={<HomeClassic />} />
        <Route path="/how" element={<HowItWorks />} />
        <Route path="/build" element={<Build />} />
        <Route path="/globe" element={<GlobePreview />} />
        <Route path="/city" element={<CityPreview />} />
        {/* key forces a fresh robot client when switching between demo and control */}
        <Route path="/demo" element={<ControlRoom key="demo" demo />} />
        <Route
          path="/control"
          element={
            <RequireAuth>
              <ControlRoom key="control" demo={false} />
            </RequireAuth>
          }
        />
        <Route path="/map" element={<MapView />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
