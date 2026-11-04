import React, { useEffect, useState, cloneElement } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * PageTransition - Provides smooth page transitions without blocking navigation
 * Uses simple opacity fade for fast, non-intrusive page changes
 */
const PageTransition = ({ children }) => {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [isTransitioning, setIsTransitioning] = useState(false);

  useEffect(() => {
    const pathnameChanged = location.pathname !== displayLocation.pathname;
    const locationChanged = location.key !== displayLocation.key
      || location.search !== displayLocation.search
      || location.hash !== displayLocation.hash
      || location.state !== displayLocation.state;

    if (!locationChanged) return;

    // Same-page navigations commonly update search params or transient state (for example,
    // clearing a one-time dashboard alert). Keep those in sync immediately so child effects
    // don't keep seeing stale location state and repeat the same replace navigation.
    if (!pathnameChanged) {
      setDisplayLocation(location);
      return;
    }

    if (pathnameChanged) {
      // Start transition immediately
      setIsTransitioning(true);

      // Quick fade out then swap content
      const timeout = setTimeout(() => {
        setDisplayLocation(location);
        setIsTransitioning(false);
        window.scrollTo(0, 0);
      }, 100); // Very quick transition (100ms)

      return () => clearTimeout(timeout);
    }
  }, [location, displayLocation]);

  return (
    <div
      style={{
        opacity: isTransitioning ? 0.7 : 1,
        transition: 'opacity 100ms ease-out',
        willChange: 'opacity',
      }}
    >
      {cloneElement(children, { location: displayLocation })}
    </div>
  );
};

export default PageTransition;
