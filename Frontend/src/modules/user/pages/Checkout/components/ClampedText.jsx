import React, { useEffect, useRef, useState } from 'react';

/**
 * Shows at most `lines` lines of `text`, with a "Read more" / "Show less" toggle that only appears
 * when the text actually overflows. Line breaks the admin typed are preserved.
 */
const ClampedText = ({ text, lines = 4, className = '', style, linkColor }) => {
  const ref = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    setOverflowing(el.scrollHeight > el.clientHeight + 1);
  }, [text, lines, expanded]);

  const clampStyle = expanded
    ? {}
    : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' };

  return (
    <div className="mb-2 min-w-0 max-w-full">
      {/* overflow-wrap:anywhere breaks even a long unbroken string (no spaces) inside the box */}
      <p
        ref={ref}
        className={`whitespace-pre-line ${className}`}
        style={{ ...style, ...clampStyle, overflowWrap: 'anywhere', wordBreak: 'break-word' }}
      >
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-xs font-medium hover:underline cursor-pointer mt-1"
          style={{ color: linkColor }}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
};

export default ClampedText;
