import React from 'react';

export type CategoryTint = 'docs' | 'visual' | 'media' | 'files' | 'data' | 'security' | 'utils';

export function categoryTintForTool(toolId: string): CategoryTint {
  switch (toolId) {
    case 'pdf':
    case 'ocr':
    case 'markdown':
    case 'resume':
      return 'docs';
    case 'images':
    case 'collage':
    case 'palette':
    case 'model3d':
    case 'svg_converter':
      return 'visual';
    case 'media':
    case 'converter':
      return 'media';
    case 'compressor':
    case 'archive':
    case 'renamer':
      return 'files';
    case 'metadata':
    case 'data_brokers':
    case 'network_monitor':
    case 'sherlock':
      return 'security';
    case 'qr':
    case 'unit_converter':
      return 'utils';
    default:
      return 'data';
  }
}

export function StudioIcon({ id, size = 18 }: { id: string; size?: number }): React.ReactElement {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (id) {
    case 'pdf':
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="M8 13h8M8 17h5" /></svg>;
    case 'ocr':
      return <svg {...props}><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10M9 8h6M9 16h4" /></svg>;
    case 'markdown':
      return <svg {...props}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 15V9l3 3 3-3v6M17 9v6m-2-2 2 2 2-2" /></svg>;
    case 'resume':
      return <svg {...props}><rect x="4" y="2" width="16" height="20" rx="2" /><circle cx="12" cy="8" r="2.2" /><path d="M8 15c0-2 1.8-3 4-3s4 1 4 3M8 18h8" /></svg>;
    case 'images':
      return <svg {...props}><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>;
    case 'collage':
      return <svg {...props}><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="16" width="8" height="5" rx="1.5" /></svg>;
    case 'palette':
      return <svg {...props}><circle cx="12" cy="12" r="9" /><circle cx="9" cy="9.5" r="1.3" fill="currentColor" /><circle cx="14.5" cy="8.5" r="1.3" fill="currentColor" /><circle cx="8" cy="14" r="1.3" fill="currentColor" /><path d="M15.5 14a2.5 2.5 0 0 1-2.5 2.5h-1" /></svg>;
    case 'model3d':
      return <svg {...props}><path d="M12 2 20 6.5v11L12 22l-8-4.5v-11z" /><path d="M12 22V11.5M20 6.5 12 11.5 4 6.5" /></svg>;
    case 'svg_converter':
      return <svg {...props}><path d="M4 19 11 5l9 14" /><circle cx="11" cy="5" r="2" /><circle cx="4" cy="19" r="2" /><circle cx="20" cy="19" r="2" /></svg>;
    case 'media':
      return <svg {...props}><rect x="2" y="4" width="20" height="16" rx="2" /><polygon points="10 8.5 16 12 10 15.5" fill="currentColor" stroke="none" /></svg>;
    case 'converter':
      return <svg {...props}><path d="M17 3l4 4-4 4M3 7h18M7 21l-4-4 4-4M21 17H3" /></svg>;
    case 'compressor':
      return <svg {...props}><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3" /><path d="M12 7v10m-3-3 3 3 3-3" /></svg>;
    case 'archive':
      return <svg {...props}><path d="M21 8v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8" /><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M10 12h4" /></svg>;
    case 'renamer':
      return <svg {...props}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>;
    case 'metadata':
      return <svg {...props}><path d="M12 2 3 6v6c0 5.2 3.8 9.7 9 10 5.2-.3 9-4.8 9-10V6z" /><path d="M9 12h6M12 9v6" /></svg>;
    case 'data_brokers':
      return <svg {...props}><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.5 3.6-6 8-6" /><path d="m16 15 5 5m0-5-5 5" /></svg>;
    case 'network_monitor':
      return <svg {...props}><path d="M2 12h4l3-7 4 14 3-7h6" /></svg>;
    case 'sherlock':
      return <svg {...props}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3M11 8v6M8 11h6" /></svg>;
    case 'qr':
      return <svg {...props}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM19 14h2v7h-7v-2" /></svg>;
    case 'unit_converter':
      return <svg {...props}><path d="M3 8h18M3 16h18M7 5v6M12 5v6M17 5v6M9 13v6M15 13v6" /></svg>;
    case 'data':
      return <svg {...props}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></svg>;
    case 'text_tools':
      return <svg {...props}><path d="M4 7V4h16v3M12 4v16M9 20h6" /></svg>;
    default:
      return <svg {...props}><path d="m8 6-6 6 6 6M16 6l6 6-6 6M13 4l-2 16" /></svg>;
  }
}

export function ActionGlyph({ name, size = 16 }: { name: 'search' | 'pin' | 'sliders' | 'menu' | 'copy' | 'download' | 'trash' | 'sample' | 'x' | 'back' | 'swap' | 'plus'; size?: number }): React.ReactElement {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'search': return <svg {...props}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.35-4.35" /></svg>;
    case 'pin': return <svg {...props}><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></svg>;
    case 'sliders': return <svg {...props}><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>;
    case 'menu': return <svg {...props}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
    case 'copy': return <svg {...props}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
    case 'download': return <svg {...props}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>;
    case 'trash': return <svg {...props}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>;
    case 'sample': return <svg {...props}><polygon points="5 3 19 12 5 21 5 3" /></svg>;
    case 'x': return <svg {...props}><path d="M18 6 6 18M6 6l12 12" /></svg>;
    case 'back': return <svg {...props}><path d="m15 18-6-6 6-6" /></svg>;
    case 'swap': return <svg {...props}><path d="M17 3l4 4-4 4M3 7h18M7 21l-4-4 4-4M21 17H3" /></svg>;
    case 'plus': return <svg {...props}><path d="M12 5v14M5 12h14" /></svg>;
  }
}
