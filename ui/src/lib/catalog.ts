export type ThemeId =
  | 'dark'
  | 'light'
  | 'solarized'
  | 'monokai'
  | 'cyberpunk'
  | 'burnt_orange'
  | 'burnt_orange_dark';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  scheme: 'dark' | 'light';
}

export const ALL_THEMES: readonly ThemeMeta[] = [
  { id: 'dark', label: 'Midnight Dark', scheme: 'dark' },
  { id: 'light', label: 'Daylight Crisp', scheme: 'light' },
  { id: 'solarized', label: 'Solarized Slate', scheme: 'dark' },
  { id: 'monokai', label: 'Monokai Pro', scheme: 'dark' },
  { id: 'cyberpunk', label: 'Neon Dusk', scheme: 'dark' },
  { id: 'burnt_orange', label: 'Burnt Orange Light', scheme: 'light' },
  { id: 'burnt_orange_dark', label: 'Burnt Orange Dark', scheme: 'dark' },
];

export { DEFAULT_PALETTE_COLORS, DEFAULT_TOOL_COLORS } from './tokens.stylex';

export const RESUME_IFRAME_TITLE = 'Resume Preview';

export const VIEWPORT_COLORS = {
  loadedMesh: 0x3b82f6,
  defaultMesh: 0x475569,
  gridCenter: 0x334155,
  gridLines: 0x1e293b,
  boundsHelper: 0x22d3ee,
  lightWhite: 0xffffff,
} as const;

export type ToolCategory =
  | 'Documents'
  | 'Visuals'
  | 'Media'
  | 'Files & Storage'
  | 'Data & Text'
  | 'Security & Network'
  | 'Utilities';

export interface ToolDefaultField {
  key: string;
  label: string;
  type: 'select' | 'number' | 'toggle';
  defaultValue: string | number | boolean;
  options?: readonly { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
}

export interface ToolCatalogEntry {
  id: string;
  name: string;
  navName: string;
  icon: string;
  category: ToolCategory;
  description: string;
  keywords: readonly string[];
  runtime: 'wasm' | 'hybrid' | 'desktop';
  browserNote?: string;
  usesNetwork?: boolean;
  whyUseIt: string;
  howToUseIt: readonly string[];
  keyFeatures: readonly string[];
  defaultFields?: readonly ToolDefaultField[];
}

export const TOOL_CATEGORIES: readonly ToolCategory[] = [
  'Documents',
  'Visuals',
  'Media',
  'Files & Storage',
  'Data & Text',
  'Security & Network',
  'Utilities',
];

export const TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  {
    id: 'pdf',
    name: 'PDF Studio',
    navName: 'PDF',
    icon: 'pdf',
    category: 'Documents',
    description: 'Merge, split, reorder, rotate, watermark, sign, inspect, and create PDFs visually in-browser.',
    keywords: ['pdf', 'merge', 'split', 'rotate', 'watermark', 'sign', 'encrypt', 'docx'],
    runtime: 'hybrid',
    whyUseIt: 'Keep sensitive contracts, taxes, and engineering drawings off cloud PDF websites.',
    howToUseIt: ['Drop one or more PDF or image files into PDF Studio.', 'Reorder, rotate, split, watermark, or draw a signature.', 'Export the finished PDF directly to downloads.'],
    keyFeatures: ['Visual PDF page thumbnails in browser Canvas', 'Merge, split ranges, rotate, reorder, watermark & sign', 'PyMuPDF DOCX conversion on Desktop'],
    defaultFields: [
      { key: 'rotation_step', label: 'Rotation step', type: 'select', defaultValue: '90', options: [{ value: '90', label: '90 deg' }, { value: '180', label: '180 deg' }, { value: '270', label: '270 deg' }] },
    ],
  },
  {
    id: 'ocr',
    name: 'OCR Studio',
    navName: 'OCR',
    icon: 'ocr',
    category: 'Documents',
    description: 'Preprocess scans, detect text lines/blocks in images or PDF pages, and export TXT/HTML.',
    keywords: ['ocr', 'tesseract', 'scan', 'searchable pdf'],
    runtime: 'hybrid',
    browserNote: 'Browser performs image cleanup, adaptive thresholding, contrast enhancement, PDF rasterization, and Chrome Shape TextDetector (or Desktop Tesseract).',
    whyUseIt: 'Turn scans and screenshots into clean readable output with zero third-party uploads.',
    howToUseIt: ['Drop an image or PDF scan.', 'Adjust grayscale/contrast/threshold preprocessing.', 'Extract text blocks and export TXT or searchable HTML.'],
    keyFeatures: ['Contrast, deskew-crop & binarization pipeline', 'PDF page-to-image OCR preparation', 'Full multi-language Tesseract binary on Desktop'],
    defaultFields: [
      { key: 'language', label: 'OCR language', type: 'select', defaultValue: 'eng', options: [{ value: 'eng', label: 'English' }, { value: 'spa', label: 'Spanish' }, { value: 'fra', label: 'French' }, { value: 'deu', label: 'German' }] },
    ],
  },
  {
    id: 'markdown',
    name: 'Markdown Studio',
    navName: 'Markdown',
    icon: 'markdown',
    category: 'Documents',
    description: 'Side-by-side GFM and CommonMark editor with instant HTML preview, outline, and export.',
    keywords: ['markdown', 'md', 'gfm', 'html', 'preview', 'table'],
    runtime: 'wasm',
    whyUseIt: 'Draft READMEs, specs, and notes with instant GitHub-flavored rendering offline.',
    howToUseIt: ['Write or paste Markdown or insert quick snippets.', 'Toggle GFM/CommonMark & live rendered HTML.', 'Copy HTML or download .md/.html/.pdf.'],
    keyFeatures: ['Runs 100% locally in Browser & Desktop', 'GFM tables, task lists, blockquotes & code blocks', 'Interactive snippet toolbar and TOC outline'],
    defaultFields: [
      { key: 'flavor', label: 'Parser flavor', type: 'select', defaultValue: 'gfm', options: [{ value: 'gfm', label: 'GitHub GFM' }, { value: 'commonmark', label: 'CommonMark' }] },
    ],
  },
  {
    id: 'resume',
    name: 'Resume Studio',
    navName: 'Resume',
    icon: 'resume',
    category: 'Documents',
    description: 'Engineering resume builder with ATS keyword audit, live preview, HTML/MD/Print-PDF export.',
    keywords: ['resume', 'cv', 'ats', 'engineering'],
    runtime: 'wasm',
    whyUseIt: 'Author clean single-page engineering resumes without accounts or SaaS paywalls.',
    howToUseIt: ['Fill contact, summary, experience, education, and skills.', 'Run ATS completeness & job-description keyword match.', 'Export styled HTML, Markdown, JSON, or print-to-PDF.'],
    keyFeatures: ['Real-time ATS score & keyword match diagnostics', 'Clean single-page engineering formatting', 'Browser print-to-PDF and JSON portability'],
  },
  {
    id: 'images',
    name: 'Image Studio',
    navName: 'Images',
    icon: 'images',
    category: 'Visuals',
    description: 'Resize, crop, rotate/flip, filters, enhancements, ASCII art, background removal, and format export.',
    keywords: ['image', 'resize', 'crop', 'rembg', 'png', 'jpg', 'webp', 'ascii'],
    runtime: 'hybrid',
    whyUseIt: 'Edit photos and transparent cutouts locally right in your browser Canvas.',
    howToUseIt: ['Load any PNG, JPEG, WebP, or GIF image.', 'Resize, crop, adjust brightness/contrast/saturation, or run chroma cutout.', 'Export PNG, JPEG, WebP, or copy ASCII art.'],
    keyFeatures: ['Pixel resize with live aspect ratio lock', 'Real-time Canvas filters, watermark, and edge-flood cutout', 'Optional local rembg ONNX backend on Desktop'],
    defaultFields: [
      { key: 'jpeg_quality', label: 'Default JPEG quality', type: 'number', defaultValue: 90, min: 10, max: 100, step: 5 },
    ],
  },
  {
    id: 'collage',
    name: 'Collage & Layers',
    navName: 'Collage',
    icon: 'collage',
    category: 'Visuals',
    description: 'Grid templates (2x2, 3x3, Strip) and freeform multi-layer Canvas compositor with export.',
    keywords: ['collage', 'layers', 'psd', 'grid', 'composite'],
    runtime: 'wasm',
    whyUseIt: 'Assemble multi-image comparison boards and layer stacks locally in the browser.',
    howToUseIt: ['Upload multiple photos into the layer queue.', 'Pick a grid layout or tweak freeform offsets, radius & gap.', 'Render and export PNG, JPEG, WebP, or layered SVG.'],
    keyFeatures: ['Interactive grid/strip/polaroid presets', 'Custom gap, corner radius, background & captions', 'Layer Z-ordering (bring forward / send back)'],
    defaultFields: [
      { key: 'columns', label: 'Default grid columns', type: 'number', defaultValue: 2, min: 1, max: 5, step: 1 },
    ],
  },
  {
    id: 'palette',
    name: 'Color Palette',
    navName: 'Palette',
    icon: 'palette',
    category: 'Visuals',
    description: 'Zoomable image pixel eyedropper, k-means swatch extractor, color harmonies, and WCAG AA/AAA.',
    keywords: ['palette', 'color', 'wcag', 'contrast', 'eyedropper', 'kmeans', 'hex'],
    runtime: 'wasm',
    whyUseIt: 'Sample exact pixels, build harmonies, and verify accessible contrast ratios offline.',
    howToUseIt: ['Drop an image to extract dominant swatches and inspect zoomed pixels.', 'Click pixels with eyedropper to pick colors.', 'Check WCAG AA/AAA contrast and export CSS/JSON/GPL.'],
    keyFeatures: ['Interactive pan/zoom canvas with live pixel eyedropper', 'CIE/RGB k-means palette extraction', 'WCAG 2.1 contrast & color harmony generator'],
    defaultFields: [
      { key: 'swatch_count', label: 'Default swatch count', type: 'number', defaultValue: 6, min: 3, max: 12, step: 1 },
    ],
  },
  {
    id: 'model3d',
    name: '3D Model Studio',
    navName: '3D Models',
    icon: 'model3d',
    category: 'Visuals',
    description: 'Three.js viewer, live auto-apply rotate/scale, 2-pt measure + Clear, live simplify, cut planes & watertight.',
    keywords: ['3d', 'stl', 'obj', 'ply', 'glb', 'step', 'watertight', 'simplify', 'cad'],
    runtime: 'hybrid',
    whyUseIt: 'Inspect, repair, simplify, measure, slice, and convert STL/OBJ/PLY meshes offline in the browser.',
    howToUseIt: ['Drop STL, OBJ, or PLY (or inspect built-in mesh).', 'Scale/rotate live, pick 2 points to measure, preview simplification, or run Make Watertight Solid.', 'Save repaired STL, OBJ, or binary GLB.'],
    keyFeatures: ['Interactive 2-point measure with Clear Points', 'Auto-applying scale/rotate + live dimensions & Simplify % preview', 'In-browser vertex-weld Make Watertight Solid & structured Cut Planes'],
    defaultFields: [
      { key: 'render_mode', label: 'Default render mode', type: 'select', defaultValue: 'shaded', options: [{ value: 'shaded', label: 'Shaded' }, { value: 'wireframe', label: 'Wireframe' }] },
      { key: 'unit', label: 'Display unit', type: 'select', defaultValue: 'mm', options: [{ value: 'mm', label: 'Millimeters (mm)' }, { value: 'inch', label: 'Inches (in)' }] },
    ],
  },
  {
    id: 'svg_converter',
    name: 'SVG Vectorizer',
    navName: 'SVG Vectorizer',
    icon: 'svg_converter',
    category: 'Visuals',
    description: 'Auto-tuned raster-to-vector tracer producing clean multi-color path SVG in-browser.',
    keywords: ['svg', 'vector', 'trace', 'dxf', 'eps', 'kmeans'],
    runtime: 'wasm',
    whyUseIt: 'Turn raster logos and artwork into clean scalable vector paths automatically without manual guessing.',
    howToUseIt: ['Drop a PNG, JPEG, or WebP raster image.', 'Auto-tuner selects palette & contour settings automatically (adjust in Fine-tune if desired).', 'Compare side-by-side and download clean path-only SVG.'],
    keyFeatures: ['Automatic Auto-Tune vectorization parameters', 'Perceptual k-means color layers + smooth path tracing', 'Clean vector paths with zero embedded base64 rasters'],
  },
  {
    id: 'media',
    name: 'Audio & Video Studio',
    navName: 'Audio & Video',
    icon: 'media',
    category: 'Media',
    description: 'Play/trim media, extract frames, process WebAudio WAV (gain/speed/reverse/fade), and join/record.',
    keywords: ['audio', 'video', 'wav', 'trim', 'gif', 'mp4', 'mp3', 'frames', 'subtitles'],
    runtime: 'hybrid',
    whyUseIt: 'Extract frames, edit audio waveforms to clean WAV, and author SRT/VTT captions directly in browser.',
    howToUseIt: ['Load any video or audio file playable by your browser.', 'Inspect metadata, capture PNG frames, or process trimmed WAV via WebAudio.', 'Download WAV audio, captured frame PNGs, WebM recording, or SRT subtitles.'],
    keyFeatures: ['OfflineAudioContext WAV processor (trim, gain, speed, reverse)', 'Frame grabber & multi-frame contact/interval export', 'Full FFmpeg/Whisper CLI acceleration on Desktop'],
  },
  {
    id: 'playlist',
    name: 'Playlist Converter',
    navName: 'Playlist Converter',
    icon: 'playlist',
    category: 'Media',
    description: 'Parse, edit, dedupe, reorder, and convert M3U/M3U8, PLS, XSPF, CSV, and JSON playlists.',
    keywords: ['playlist', 'm3u8', 'pls', 'xspf', 'csv', 'youtube', 'spotify'],
    runtime: 'hybrid',
    usesNetwork: true,
    whyUseIt: 'Translate portable tracklists cleanly across media players in browser or Desktop.',
    howToUseIt: ['Load an M3U/M3U8/PLS/XSPF/CSV file or paste tracklines.', 'Edit, sort, search, or deduplicate tracks.', 'Export M3U8, PLS, XSPF, CSV, or JSON.'],
    keyFeatures: ['Full M3U8, PLS, XSPF, CSV & JSON parsers/writers', 'Track deduplication & metadata editing', 'Clear network indicator before optional remote lookups'],
  },
  {
    id: 'converter',
    name: 'File Converter',
    navName: 'Converter',
    icon: 'converter',
    category: 'Files & Storage',
    description: 'Batch browser converter for Images, Docs, Data (JSON/YAML/TOML/CSV/XML), Audio WAV, Archives & 3D.',
    keywords: ['convert', 'batch', 'png', 'webp', 'json', 'yaml', 'csv', 'zip', 'stl'],
    runtime: 'wasm',
    whyUseIt: 'Convert mixed local files between open formats directly in browser memory and download ZIP.',
    howToUseIt: ['Drop one or more files into the queue.', 'Pick target format matching the detected file family.', 'Convert in-browser and download individually or as a ZIP.'],
    keyFeatures: ['Cross-format conversions across 6 media/file families', 'Images-to-PDF and Raster-to-SVG built in', 'Single download or bundled ZIP export'],
  },
  {
    id: 'compressor',
    name: 'File Compressor',
    navName: 'Compressor',
    icon: 'compressor',
    category: 'Files & Storage',
    description: 'Shrink Images, SVGs, JSON/XML/CSS, Archives (ZIP deflate 9), and PDFs with live savings.',
    keywords: ['compress', 'shrink', 'reduce', 'optimize', 'webp', 'zip'],
    runtime: 'wasm',
    whyUseIt: 'Hit upload size caps quickly with exact before/after byte savings shown right away.',
    howToUseIt: ['Drop images, SVGs, JSON/text, PDFs, or files to archive.', 'Select Light, Balanced, or Aggressive preset.', 'Compare exact saved % and download compressed outputs.'],
    keyFeatures: ['Live WebP/JPEG re-encoding & max-dimension scaling', 'SVG whitespace/decimal minification & Deflate-9 ZIP', 'Before/after byte delta readout'],
  },
  {
    id: 'archive',
    name: 'Archive Studio',
    navName: 'Archive',
    icon: 'archive',
    category: 'Files & Storage',
    description: 'Inspect, extract individual/all members, compute SHA-256, and create ZIP/GZIP bundles in browser.',
    keywords: ['zip', 'tar', 'gzip', 'sha256', 'archive', 'extract'],
    runtime: 'wasm',
    whyUseIt: 'Open untrusted archives safely in browser memory, verify SHA-256, and pack bundles without installing tools.',
    howToUseIt: ['Drop a ZIP or GZ/TAR archive to inspect & extract entries.', 'Or drop files to pack a new ZIP (level 0-9) archive.', 'Verify SHA-256 checksums and download extracted files.'],
    keyFeatures: ['Path-traversal-safe in-browser ZIP extract & create', 'SHA-256 digest readout', 'Level 0-9 Deflate control'],
  },
  {
    id: 'renamer',
    name: 'Batch Renamer',
    navName: 'Renamer',
    icon: 'renamer',
    category: 'Files & Storage',
    description: 'Multi-step visual rename pipeline (prefix, suffix, regex/replace, case, counter) + renamed ZIP export.',
    keywords: ['rename', 'batch', 'prefix', 'suffix', 'regex', 'undo'],
    runtime: 'wasm',
    whyUseIt: 'Preview collisions before renaming and download renamed files cleanly from browser as a ZIP.',
    howToUseIt: ['Drop real files OR paste filenames into the list.', 'Stack find/replace, prefix/suffix, case & zero-padded counter rules.', 'Inspect live conflict-free preview and download renamed ZIP bundle.'],
    keyFeatures: ['Multi-step visual pipeline + automatic collision guard', 'Case transforms (camel, snake, kebab, title, lower, upper)', 'Exports renamed real files directly as a ZIP in browser'],
  },
  {
    id: 'metadata',
    name: 'Metadata Tools',
    navName: 'Metadata',
    icon: 'metadata',
    category: 'Security & Network',
    description: 'Inspect & losslessly scrub PNG chunks, JPEG EXIF/GPS/COM, Office docProps, and PDF info in browser.',
    keywords: ['metadata', 'exif', 'gps', 'privacy', 'strip', 'docx', 'png', 'jpeg', 'pdf'],
    runtime: 'wasm',
    whyUseIt: 'Strip hidden GPS locations, camera serials, and author fields locally before sharing files.',
    howToUseIt: ['Drop PNG, JPEG, PDF, DOCX, XLSX, or PPTX files.', 'Inspect all embedded segments/chunks/docProps.', 'Scrub metadata losslessly and download clean files or batch ZIP.'],
    keyFeatures: ['Supports PNG, JPEG EXIF/XMP/APPn, Office ZIP & PDF info', 'Single-file & multi-file batch scrub with ZIP export', 'Zero image recompression loss'],
  },
  {
    id: 'qr',
    name: 'QR & Barcode Studio',
    navName: 'QR & Barcodes',
    icon: 'qr',
    category: 'Utilities',
    description: 'Generate vector QR codes (URL/WiFi/vCard/Email) & Code128 barcodes, and decode QRs from images.',
    keywords: ['qr', 'barcode', 'wifi', 'vcard', 'svg', 'png', 'scan', 'decode'],
    runtime: 'wasm',
    whyUseIt: 'Generate tracking-free vector QR codes and scan QR images locally offline.',
    howToUseIt: ['Choose URL, WiFi, vCard, or raw text + ECC level & colors.', 'Download crisp SVG or high-DPI PNG.', 'Or switch to Scan tab to decode a QR code from any uploaded image.'],
    keyFeatures: ['Real QR matrix generator + SVG/PNG export', '1D Code-128 & Code-39 SVG barcode generator', 'Client-side QR image decoder via jsQR'],
  },
  {
    id: 'network_monitor',
    name: 'Network Diagnostics',
    navName: 'Network Monitor',
    icon: 'network_monitor',
    category: 'Security & Network',
    description: 'Live browser link metrics, resource timing inspector, HTTP latency ping & DoH DNS check.',
    keywords: ['network', 'diagnostics', 'latency', 'dns', 'connections', 'ports'],
    runtime: 'hybrid',
    browserNote: 'Browser exposes connection telemetry, Performance Resource Timing, HTTPS ping probes, and DoH DNS lookups; OS process PID/socket enumeration runs in Desktop.',
    whyUseIt: 'Measure real browser asset timings, endpoint reachability, and DNS records transparently.',
    howToUseIt: ['Inspect live browser network conditions and page resource waterfall.', 'Test HTTPS latency or query public DNS-over-HTTPS explicitly.', 'Run Desktop app for OS-level per-process socket inspection.'],
    keyFeatures: ['Live Resource Timing waterfall & byte transfer breakdown', 'Explicit HTTPS reachability & latency tester', 'Cloudflare/Quad9 DoH DNS lookup tool + Desktop psutil socket table'],
  },
  {
    id: 'sherlock',
    name: 'Sherlock Username Search',
    navName: 'Sherlock',
    icon: 'sherlock',
    category: 'Security & Network',
    description: 'Check username handles via public CORS APIs + searchable 40+ platform directory with status tracker.',
    keywords: ['sherlock', 'username', 'osint', 'handle', 'github', 'reddit'],
    runtime: 'hybrid',
    usesNetwork: true,
    whyUseIt: 'Check consistent handle availability across public developer & social platforms before launching.',
    howToUseIt: ['Enter a candidate handle (requires explicit confirmation before network requests).', 'Inspect CORS-verified public JSON checks + direct profile links for restricted sites.', 'Filter & export check results CSV/JSON.'],
    keyFeatures: ['Live public API checks (GitHub, GitLab, Reddit, npm, PyPI, Dev.to, HackerNews, Lichess)', 'Searchable platform directory for instant tab verification', 'Full 400+ HTTP scanner on Desktop'],
  },
  {
    id: 'data_brokers',
    name: 'Data Broker Remover',
    navName: 'Data Brokers',
    icon: 'data_brokers',
    category: 'Security & Network',
    description: 'Local-first privacy deletion request generator for 1,688 data brokers + 22 jurisdiction templates.',
    keywords: ['data brokers', 'privacy', 'ccpa', 'gdpr', 'opt-out', 'deletion'],
    runtime: 'hybrid',
    whyUseIt: 'Draft legally cited deletion letters, track follow-ups, and export .eml/.txt/ZIP locally without uploading PII.',
    howToUseIt: ['Enter profile details in browser storage (never leaves your device).', 'Browse/filter 1,688 bundled data brokers & pick your legal jurisdiction.', 'Generate custom letters, open mailto/webforms, download .eml/.zip, and track replies.'],
    keyFeatures: ['All 1,688 brokers & 22 jurisdictions work right in browser', 'Draft letters, .eml download, mailto: links & tracking status', 'Desktop adds automated SMTP/IMAP batching'],
  },
  {
    id: 'unit_converter',
    name: 'Unit Converter',
    navName: 'Unit Converter',
    icon: 'unit_converter',
    category: 'Data & Text',
    description: 'Scientific & engineering converter with 14+ categories, all-units comparison table & expressions.',
    keywords: ['unit', 'converter', 'si', 'dimensional', 'temperature', 'pressure', 'energy', 'flow'],
    runtime: 'wasm',
    whyUseIt: 'Eliminate scaling mistakes across SI, US Customary, thermal, pressure, energy & flow units.',
    howToUseIt: ['Pick a category and convert with precision controls.', 'Compare all compatible units simultaneously in the conversion table.', 'Or evaluate compound expressions like "10 km / 2 hr" in to-unit syntax.'],
    keyFeatures: ['14+ physical & digital categories + compatible table', 'Affine temperature (C/F/K/R) and reciprocal mpg <-> L/100km', 'Compound dimensional expression parser'],
  },
  {
    id: 'data',
    name: 'Data Studio',
    navName: 'Data Studio',
    icon: 'data',
    category: 'Data & Text',
    description: 'Format, minify, validate, convert JSON/YAML/TOML/CSV/XML, query JSONPath, tables, Cron & ICS.',
    keywords: ['json', 'yaml', 'toml', 'csv', 'xml', 'sql', 'jsonpath', 'schema', 'cron', 'ics'],
    runtime: 'wasm',
    whyUseIt: 'Clean, inspect, filter, query, and convert structured configs and tables in one workspace.',
    howToUseIt: ['Paste JSON, YAML, TOML, CSV, or XML on the left.', 'Format, minify, validate, or cross-convert between formats.', 'Explore Tables filter/transpose/dedupe, JSONPath, Schema, and Cron/ICS utilities.'],
    keyFeatures: ['Real cross-conversion between JSON, YAML, TOML, CSV & XML', 'Interactive CSV table viewer with search, sort, dedupe & SQL-like filter', 'JSONPath evaluator, JSON Schema inference & Cron/ICS tools'],
  },
  {
    id: 'text_tools',
    name: 'Text & Word Studio',
    navName: 'Text & Words',
    icon: 'text_tools',
    category: 'Data & Text',
    description: 'Case transforms, line cleanup, regex tester, LCS side-by-side diff & Flesch-Kincaid readability.',
    keywords: ['text', 'word count', 'diff', 'case', 'regex', 'readability', 'flesch'],
    runtime: 'wasm',
    whyUseIt: 'Transform lists, inspect diffs line-by-line, and measure readability locally offline.',
    howToUseIt: ['Enter text for 9 case modes, line ops, or regex replace.', 'Compare two texts with line-by-line LCS diff highlighting.', 'Inspect live words, sentences, reading time & Flesch-Kincaid grade.'],
    keyFeatures: ['9 case transforms + sort/dedupe/trim/reverse', 'Highlighted line-by-line diff & live regex matcher', 'Flesch-Kincaid grade, reading time & citation generator'],
  },
  {
    id: 'encoding',
    name: 'Encoding & Decoding',
    navName: 'Encoding',
    icon: 'encoding',
    category: 'Data & Text',
    description: 'Base64, Hex, URL, HTML, Binary, Caesar/ROT13, WebCrypto SHA-256/512/1 digests, JWT & file bytes.',
    keywords: ['base64', 'hex', 'url', 'html', 'binary', 'sha256', 'jwt', 'hash'],
    runtime: 'wasm',
    whyUseIt: 'Inspect encoded strings, cryptographic hashes, and JWT headers without leaking tokens online.',
    howToUseIt: ['Pick text codec or drop any binary file to encode/hash.', 'Decode Base64/Hex/URL/HTML/Binary/ROT13/JWT instantly.', 'Compute WebCrypto SHA-1/256/384/512 checksums cleanly.'],
    keyFeatures: ['Live WebCrypto SHA-1 / SHA-256 / SHA-384 / SHA-512 hashing', 'Unverified JWT header/payload/claim inspector', 'Binary file-to-Base64/Hex & checksum verifier'],
  },
];

export function getToolById(toolId: string): ToolCatalogEntry {
  return TOOL_CATALOG.find((t) => t.id === toolId) ?? TOOL_CATALOG[0];
}
