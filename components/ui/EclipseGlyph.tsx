import React from 'react';

/** A single stable glyph: the moving disc eclipses the sun without changing
 * button geometry, using the existing cabinet theme as the only state. */
export const EclipseGlyph: React.FC<{ evening: boolean }> = ({ evening }) => (
  <svg className="vz-eclipse" data-evening={evening} viewBox="0 0 32 32" width="32" height="32"
    aria-hidden="true" focusable="false">
    <g className="vz-eclipse-rays" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
      {Array.from({ length: 8 }, (_, i) => <path key={i} d="M16 3.5v3" transform={`rotate(${i * 45} 16 16)`} />)}
    </g>
    <circle className="vz-eclipse-core" cx="16" cy="16" r="8" />
    <circle className="vz-eclipse-disc" cx="16" cy="16" r="8" />
  </svg>
);
