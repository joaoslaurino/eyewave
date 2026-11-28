/**
 * Entry point of the simulator. Hands the #root element over to React.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element.');

// StrictMode renders every component twice in development and warns about
// unsafe patterns. It has no effect on the production build.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
