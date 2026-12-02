import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Boot } from './components/Boot';
import { GameApp, GameSkeleton } from './game/GameApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot skeleton={<GameSkeleton />}>
      {(services) => <GameApp services={services} />}
    </Boot>
  </StrictMode>
);
