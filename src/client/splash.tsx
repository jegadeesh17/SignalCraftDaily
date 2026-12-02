import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Boot } from './components/Boot';
import { SplashApp, SplashSkeleton } from './components/SplashApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot skeleton={<SplashSkeleton />}>{(services) => <SplashApp services={services} />}</Boot>
  </StrictMode>
);
