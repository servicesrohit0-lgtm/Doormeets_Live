import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * PageTransition - Provides smooth page transitions without blocking navigation
 * Uses simple opacity fade for fast, non-intrusive page changes
 */
const PageTransition = ({ children }) => {
  const location = useLocation();
  const [isTransitioning, setIsTransitioning] = useState(false);

  useEffect(() => {
    setIsTransitioning(true);
    const timeout = setTimeout(() => {
      setIsTransitioning(false);
      window.scrollTo(0, 0);
    }, 100);

    return () => clearTimeout(timeout);
  }, [location.pathname]);

  return (
    <div
      style={{
        opacity: isTransitioning ? 0.7 : 1,
        transition: 'opacity 100ms ease-out',
        willChange: 'opacity',
      }}
    >
      {/* Always render the router at the live location. Holding an old <Routes> location
          during an animation can keep a redirect mounted and repeatedly replace history. */}
      {children}
    </div>
  );
};

export default PageTransition;
