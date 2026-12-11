import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// Lock iOS Safari / PWA pinch-to-zoom for native app-like fixed scale
// while keeping single-finger scroll, swipe-to-delete, and rapid taps untouched.
if (typeof document !== 'undefined') {
  const preventGestureZoom = (e: Event) => {
    e.preventDefault();
  };
  const preventMultiTouchZoom = (e: TouchEvent) => {
    if (e.touches.length > 1) {
      e.preventDefault();
    }
  };

  document.addEventListener('gesturestart', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener('gesturechange', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener('gestureend', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener('touchstart', preventMultiTouchZoom, {
    passive: false,
  });
  document.addEventListener('touchmove', preventMultiTouchZoom, {
    passive: false,
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
