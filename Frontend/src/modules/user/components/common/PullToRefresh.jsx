import React, { useRef, useState, useCallback } from 'react';

/**
 * Simple, dependency-free pull-to-refresh wrapper (Zomato/Swiggy-style: drag down from the very
 * top of the page, release past the threshold, `onRefresh` runs and a spinner shows until it
 * resolves). Built for pages that scroll the WINDOW/body (like this app's screens generally do,
 * not an inner `overflow-y-auto` div) — it only starts tracking a pull when `window.scrollY` is
 * already 0, so it never fights with normal scrolling once the page has moved down at all.
 *
 * Usage: wrap the scrollable content (not the fixed header) —
 *   <PullToRefresh onRefresh={handleRefresh}>{...page content...}</PullToRefresh>
 */
const PULL_THRESHOLD = 70; // px of (resisted) pull before a release triggers a refresh
const MAX_PULL = 110; // visual cap on how far the indicator can be dragged down

const PullToRefresh = ({ onRefresh, children, disabled = false }) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef(null);
  const pullingRef = useRef(false);

  const handleTouchStart = useCallback((e) => {
    if (disabled || refreshing) return;
    if (window.scrollY > 0) return;
    startYRef.current = e.touches[0].clientY;
    pullingRef.current = true;
  }, [disabled, refreshing]);

  const handleTouchMove = useCallback((e) => {
    if (!pullingRef.current || startYRef.current == null) return;

    const deltaY = e.touches[0].clientY - startYRef.current;
    if (deltaY <= 0 || window.scrollY > 0) {
      // Not actually a downward pull from the top (e.g. the page had already scrolled a little,
      // or the user is dragging back up) — bail out so a normal scroll gesture isn't hijacked.
      pullingRef.current = false;
      setPullDistance(0);
      return;
    }

    // Resistance curve so it feels like native pull-to-refresh instead of a 1:1 drag.
    setPullDistance(Math.min(MAX_PULL, deltaY * 0.5));
  }, []);

  const handleTouchEnd = useCallback(async () => {
    if (!pullingRef.current) {
      setPullDistance(0);
      return;
    }
    pullingRef.current = false;
    startYRef.current = null;

    if (pullDistance >= PULL_THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPullDistance(PULL_THRESHOLD);
      try {
        await onRefresh?.();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, refreshing, onRefresh]);

  const indicatorHeight = refreshing ? PULL_THRESHOLD : pullDistance;
  const indicatorOpacity = Math.min(1, indicatorHeight / PULL_THRESHOLD);
  const indicatorRotation = refreshing ? 0 : (indicatorHeight / PULL_THRESHOLD) * 300;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <div
        className="flex items-center justify-center overflow-hidden pointer-events-none"
        style={{
          height: indicatorHeight,
          transition: pullingRef.current ? 'none' : 'height 0.2s ease-out'
        }}
      >
        <div
          className="w-7 h-7 rounded-full border-2"
          style={{
            opacity: indicatorOpacity,
            borderColor: 'var(--border)',
            borderTopColor: 'var(--primary, #B33A35)',
            transform: refreshing ? 'none' : `rotate(${indicatorRotation}deg)`,
            animation: refreshing ? 'ptr-spin 0.7s linear infinite' : 'none'
          }}
        />
      </div>
      {children}
      <style>{`
        @keyframes ptr-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

export default PullToRefresh;
