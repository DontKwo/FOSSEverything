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

export { DEFAULT_PALETTE_COLORS } from './tokens.stylex';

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

export interface ToolCatalogEntry {
  id: string;
  name: string;
  navName: string;
  category: ToolCategory;
  description: string;
  keywords: readonly string[];
  runtime: 'wasm' | 'hybrid' | 'desktop';
  usesNetwork?: boolean;
  whyUseIt: string;
  howToUseIt: readonly string[];
  keyFeatures: readonly string[];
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
    category: 'Documents',
    description: 'Inspect PDF metadata/pages, merge, split, rotate, reorder, and password protect documents.',
    keywords: ['pdf', 'merge', 'split', 'rotate', 'encrypt', 'decrypt', 'docx'],
    runtime: 'hybrid',
    whyUseIt: 'Keep sensitive contracts, taxes, and engineering drawings off cloud PDF websites.',
    howToUseIt: ['Drop PDF files into the studio dropzone.', 'Reorder or pick pages to split/rotate.', 'Export merged or protected output directly to disk.'],
    keyFeatures: ['Byte-level WASM inspection on Web/Android', 'Full PyMuPDF rendering & DOCX export on Desktop', 'AES encryption and digital signature verification'],
  },
  {
    id: 'ocr',
    name: 'OCR Studio',
    navName: 'OCR',
    category: 'Documents',
    description: 'Extract searchable text from scans and images into TXT or PDF completely offline.',
    keywords: ['ocr', 'tesseract', 'scan', 'searchable pdf'],
    runtime: 'desktop',
    whyUseIt: 'Turn flat scans and camera captures into selectable text with zero cloud uploads.',
    howToUseIt: ['Select an image or scanned PDF on Desktop.', 'Choose language pack.', 'Run offline OCR extraction and save text or searchable PDF.'],
    keyFeatures: ['Multi-language offline recognition', 'Searchable PDF overlay output', 'Smart text-layer detection'],
  },
  {
    id: 'markdown',
    name: 'Markdown Studio',
    navName: 'Markdown',
    category: 'Documents',
    description: 'Side-by-side GFM and CommonMark editor with instant Rust/WASM HTML preview.',
    keywords: ['markdown', 'md', 'gfm', 'html', 'preview', 'table'],
    runtime: 'wasm',
    whyUseIt: 'Draft READMEs, specs, and notes with instant GitHub-flavored rendering offline.',
    howToUseIt: ['Write or paste Markdown on the left pane.', 'Insert headings, tables, or code snippets from toolbar.', 'Copy semantic HTML or export HTML/PDF.'],
    keyFeatures: ['Runs natively via foss-wasm on Web, Android, and Desktop', 'GFM tables, task lists, and fenced code blocks', 'CommonMark and GFM flavor switcher'],
  },
  {
    id: 'resume',
    name: 'Resume Studio',
    navName: 'Resume',
    category: 'Documents',
    description: 'Engineering resume builder with ATS score diagnostics, structured JSON, and PDF/HTML output.',
    keywords: ['resume', 'cv', 'ats', 'engineering'],
    runtime: 'wasm',
    whyUseIt: 'Author version-controlled engineering resumes without proprietary lock-in.',
    howToUseIt: ['Enter contact details, summary, experience, and skills.', 'Run ATS completeness audit.', 'Export clean single-page layout or JSON backup.'],
    keyFeatures: ['Pure-Rust ATS completeness score', 'Clean semantic HTML and GNC export', 'Zero telemetry or cloud storage'],
  },
  {
    id: 'images',
    name: 'Image Studio',
    navName: 'Images',
    category: 'Visuals',
    description: 'Resize by exact pixels, crop, RAW decode, enhance filters, and local ONNX background removal.',
    keywords: ['image', 'resize', 'crop', 'rembg', 'raw', 'png', 'jpg', 'webp'],
    runtime: 'desktop',
    whyUseIt: 'Edit photos, RAW frames, and transparent cutouts locally without upload limits.',
    howToUseIt: ['Load an image file.', 'Adjust pixel dimensions, aspect lock, or filter preset.', 'Run optional local ONNX cutout or export target format.'],
    keyFeatures: ['Exact aspect-locked pixel resize', 'Lazy optional rembg ONNX model download', 'Camera RAW and HEIC decoding'],
  },
  {
    id: 'collage',
    name: 'Collage & Layers',
    navName: 'Collage',
    category: 'Visuals',
    description: 'Freeform layered canvas and multi-photo grid compositor supporting PSD and ORA.',
    keywords: ['collage', 'layers', 'psd', 'ora', 'grid'],
    runtime: 'desktop',
    whyUseIt: 'Assemble multi-image comparison boards and layer stacks locally.',
    howToUseIt: ['Pick a grid or freeform preset.', 'Add image layers and arrange bounds.', 'Export composite PNG or multi-layer PSD/ORA.'],
    keyFeatures: ['Grid and freeform presets', 'Layered PSD & OpenRaster export', 'Crisp hi-DPI canvas composition'],
  },
  {
    id: 'palette',
    name: 'Color Palette',
    navName: 'Palette',
    category: 'Visuals',
    description: 'Extract dominant swatches via Rust k-means++ and verify WCAG 2.1 AA/AAA contrast ratios.',
    keywords: ['palette', 'color', 'wcag', 'contrast', 'kmeans', 'hex'],
    runtime: 'wasm',
    whyUseIt: 'Verify accessible foreground/background pairs and extract clean design palettes instantly.',
    howToUseIt: ['Drop an image to extract dominant swatches.', 'Enter any two hex colors in the contrast checker.', 'Verify AA and AAA pass thresholds directly.'],
    keyFeatures: ['Real-time WCAG 2.1 ratio calculator in WASM', 'k-means++ image quantization on Canvas RGBA buffers', 'HEX, RGB, HSL, and CSS color names'],
  },
  {
    id: 'model3d',
    name: '3D Model Studio',
    navName: '3D Models',
    category: 'Visuals',
    description: 'Interactive Three.js viewport for STL/OBJ/PLY inspection, bounds, volume, and STEP BREP CAD.',
    keywords: ['3d', 'stl', 'obj', 'ply', 'step', 'iges', 'cad', 'mesh'],
    runtime: 'hybrid',
    whyUseIt: 'Inspect STL meshes and check manifold watertightness before 3D printing or CAD export.',
    howToUseIt: ['Drop an STL or OBJ file into the viewport.', 'Orbit, inspect axes/grid/bounds, or toggle Shaded/Wireframe.', 'Open More Options on Desktop for STEP/IGES CAD conversion.'],
    keyFeatures: ['Interactive Three.js WebGL orbit viewer', 'Pure-Rust WASM manifold/volume/surface analyzer', 'OpenCASCADE STEP & IGES BREP support on Desktop'],
  },
  {
    id: 'svg_converter',
    name: 'SVG Vectorizer',
    navName: 'SVG Vectorizer',
    category: 'Visuals',
    description: 'Trace raster logos and diagrams into crisp multi-color pure-vector SVG, EPS, or DXF.',
    keywords: ['svg', 'vector', 'trace', 'dxf', 'eps'],
    runtime: 'desktop',
    whyUseIt: 'Convert bitmap logos cleanly to scalable path geometry for laser cutting and print.',
    howToUseIt: ['Load a raster image on Desktop.', 'Select color count and path smoothing.', 'Export clean path-only SVG without embedded raster blobs.'],
    keyFeatures: ['Clean vector path tracing', 'Multi-color quantization', 'SVG, EPS, PDF, and DXF output'],
  },
  {
    id: 'media',
    name: 'Audio & Video Studio',
    navName: 'Audio & Video',
    category: 'Media',
    description: 'Trim clips, extract audio tracks, tune speed, convert video to GIF, and generate subtitles.',
    keywords: ['audio', 'video', 'ffmpeg', 'trim', 'gif', 'mp4', 'mp3'],
    runtime: 'desktop',
    whyUseIt: 'Perform repeatable FFmpeg cuts and format conversions without CLI flags.',
    howToUseIt: ['Choose a local audio or video file.', 'Inspect stream codecs and duration.', 'Run trim, extract audio, or transcode preset.'],
    keyFeatures: ['Bundled FFmpeg execution on Desktop', 'Waveform & metadata probe', 'Lossless trim and GIF conversion'],
  },
  {
    id: 'playlist',
    name: 'Playlist Converter',
    navName: 'Playlist Converter',
    category: 'Media',
    description: 'Parse and convert M3U8, CSV, and JSON track lists with optional yt-dlp desktop download.',
    keywords: ['playlist', 'm3u8', 'csv', 'youtube', 'spotify'],
    runtime: 'hybrid',
    usesNetwork: true,
    whyUseIt: 'Translate portable playlists across media players cleanly.',
    howToUseIt: ['Paste M3U/CSV track text or load a playlist file.', 'Convert between M3U8, CSV, and JSON.', 'Optionally resolve remote URLs on Desktop.'],
    keyFeatures: ['Offline text parsing in browser & Desktop', 'Clear network indicator before external requests', 'M3U8/CSV/JSON interchange'],
  },
  {
    id: 'converter',
    name: 'File Converter',
    navName: 'Converter',
    category: 'Files & Storage',
    description: 'Unified batch converter spanning documents, office suites, images, audio/video, data, and CAD.',
    keywords: ['convert', 'batch', 'docx', 'xlsx', 'pptx', 'format'],
    runtime: 'desktop',
    whyUseIt: 'Drop heterogeneous folders of files and convert them consistently in one workspace.',
    howToUseIt: ['Drop files into the conversion queue.', 'Pick compatible target formats.', 'Convert and save into clean output directories.'],
    keyFeatures: ['Supports 6 file families', 'Clean output naming without overwrites', 'Parallel worker execution on Desktop'],
  },
  {
    id: 'compressor',
    name: 'File Compressor',
    navName: 'Compressor',
    category: 'Files & Storage',
    description: 'Estimate savings and shrink PDF, image, video, audio, and archive sizes cleanly.',
    keywords: ['compress', 'shrink', 'reduce', 'optimize'],
    runtime: 'desktop',
    whyUseIt: 'Hit email and attachment size caps without guessing quality vs file size.',
    howToUseIt: ['Add media, images, or PDFs.', 'Review savings estimate.', 'Run compression preset cleanly.'],
    keyFeatures: ['Before/after savings preview', 'Target-MB quality ladder', 'Preserves original files by default'],
  },
  {
    id: 'archive',
    name: 'Archive Studio',
    navName: 'Archive',
    category: 'Files & Storage',
    description: 'Inspect, create, verify SHA-256 checksums, and extract ZIP and TAR.GZ bundles locally.',
    keywords: ['zip', 'tar', 'gzip', 'sha256', 'archive', 'extract'],
    runtime: 'wasm',
    whyUseIt: 'Inspect untrusted archives safely in Rust WASM and verify cryptographic integrity.',
    howToUseIt: ['Drop a ZIP or TAR.GZ archive to list members and compute SHA-256.', 'Or queue files to package a fresh ZIP/TAR.GZ archive.', 'Export archive or inspect CRC checksums.'],
    keyFeatures: ['Pure-Rust path-traversal-safe ZIP & TAR engine', 'Automatic SHA-256 integrity hash', 'Runs natively in Web, Android, and Desktop'],
  },
  {
    id: 'renamer',
    name: 'Batch Renamer',
    navName: 'Renamer',
    category: 'Files & Storage',
    description: 'Build composable rename pipelines with live conflict preview and full undo.',
    keywords: ['rename', 'batch', 'prefix', 'suffix', 'regex', 'undo'],
    runtime: 'wasm',
    whyUseIt: 'Preview every resulting filename and catch collisions before touching files on disk.',
    howToUseIt: ['Add filenames or select a starter recipe.', 'Chain case, prefix/suffix, replace, or numbering steps.', 'Verify conflict-free preview and execute on Desktop.'],
    keyFeatures: ['Composable multi-step rule builder', 'Automatic collision resolution preview', 'Full undo log on Desktop'],
  },
  {
    id: 'metadata',
    name: 'Metadata Tools',
    navName: 'Metadata',
    category: 'Security & Network',
    description: 'Inspect and scrub EXIF GPS, PNG chunks, and Office docProps completely offline.',
    keywords: ['metadata', 'exif', 'gps', 'privacy', 'strip', 'docx', 'png', 'jpeg'],
    runtime: 'wasm',
    whyUseIt: 'Strip hidden camera coordinates, author names, and revision histories before sharing.',
    howToUseIt: ['Drop a PNG, JPEG, or DOCX/XLSX/PPTX file.', 'Inspect detected embedded chunks or XML docProps.', 'Scrub metadata cleanly and download the clean copy.'],
    keyFeatures: ['Pure-Rust WASM binary scrubber (PNG/JPEG/OOXML)', 'Zero recompression loss when stripping EXIF/PNG chunks', 'Zero cloud upload required'],
  },
  {
    id: 'qr',
    name: 'QR & Barcode Studio',
    navName: 'QR & Barcodes',
    category: 'Utilities',
    description: 'Generate crisp vector SVG QR codes (WiFi, vCard, URL, Geo) and 1D barcodes natively.',
    keywords: ['qr', 'barcode', 'wifi', 'vcard', 'svg', 'label'],
    runtime: 'wasm',
    whyUseIt: 'Generate trackable-free vector QR codes with Reed-Solomon ECC completely offline.',
    howToUseIt: ['Select payload schema (URL, WiFi, vCard, Geo, Asset) or raw text.', 'Inspect instant vector SVG preview.', 'Copy SVG markup or download clean asset.'],
    keyFeatures: ['Pure-Rust Reed-Solomon QR encoder (SVG path)', '1D Code-39 vector barcode generator', 'Print label sheet preset metadata'],
  },
  {
    id: 'network_monitor',
    name: 'Network Monitor',
    navName: 'Network Monitor',
    category: 'Security & Network',
    description: 'Inspect active socket connections by process, resolve hostnames, and log SQLite history.',
    keywords: ['network', 'connections', 'psutil', 'ports', 'monitor'],
    runtime: 'desktop',
    whyUseIt: 'Audit which processes hold outbound connections on your machine.',
    howToUseIt: ['Open Network Monitor in the Desktop app.', 'Poll active TCP/UDP endpoints and process PIDs.', 'Filter unknown destinations cleanly.'],
    keyFeatures: ['Process-level connection table', 'Local SQLite history log', 'Desktop-only OS socket access'],
  },
  {
    id: 'sherlock',
    name: 'Sherlock Username Search',
    navName: 'Sherlock',
    category: 'Security & Network',
    description: 'Query username availability across public site registries (explicit network action).',
    keywords: ['sherlock', 'username', 'osint', 'handle'],
    runtime: 'desktop',
    usesNetwork: true,
    whyUseIt: 'Check consistent handle availability before registering a new project or brand.',
    howToUseIt: ['Enter a candidate username in the Desktop app.', 'Review bundled site catalog before searching.', 'Confirm online lookup to check public HTTP status codes.'],
    keyFeatures: ['Bundled site registry database', 'Explicit Uses Network consent gate', 'Export matched handles'],
  },
  {
    id: 'data_brokers',
    name: 'Data Broker Remover',
    navName: 'Data Brokers',
    category: 'Security & Network',
    description: 'Local-first CCPA/GDPR opt-out letter generator and status tracker for 600+ brokers.',
    keywords: ['data brokers', 'privacy', 'ccpa', 'gdpr', 'opt-out'],
    runtime: 'desktop',
    whyUseIt: 'Generate legal removal requests locally without giving your personal details to a subscription service.',
    howToUseIt: ['Fill your profile locally (never uploaded).', 'Generate tailored opt-out and follow-up letters.', 'Track broker response status on disk.'],
    keyFeatures: ['600+ bundled data broker contacts', 'Defaults to US/General privacy template', 'Optional desktop SMTP mail integration'],
  },
  {
    id: 'unit_converter',
    name: 'Unit Converter',
    navName: 'Unit Converter',
    category: 'Data & Text',
    description: '30 scientific unit categories with dimensional safety, prefix guard, and expression solver.',
    keywords: ['unit', 'converter', 'si', 'dimensional', 'temperature', 'pressure', 'energy'],
    runtime: 'wasm',
    whyUseIt: 'Eliminate scaling errors across SI, US Customary, thermal, flow, and electromagnetic units.',
    howToUseIt: ['Pick a category or enter a compound expression (e.g. "10 km / 2 hr").', 'Watch prefix conflict warnings automatically.', 'Inspect all compatible unit values simultaneously.'],
    keyFeatures: ['All 30 categories in pure Rust WASM', 'Reciprocal fuel economy & affine temperatures', 'Prefix + prefixed-unit double-check guard'],
  },
  {
    id: 'data',
    name: 'Data Studio',
    navName: 'Data Studio',
    category: 'Data & Text',
    description: 'Format, minify, validate, convert (JSON/YAML/TOML/CSV/XML/SQL), JSONPath, schema & HDF5.',
    keywords: ['json', 'yaml', 'toml', 'csv', 'xml', 'sql', 'jsonpath', 'schema', 'hdf5'],
    runtime: 'wasm',
    whyUseIt: 'Clean, inspect, query, and convert structured configs and tables in one concise toolbar.',
    howToUseIt: ['Paste JSON, YAML, TOML, CSV, or XML on the left.', 'Pick target format in one selector and click Convert.', 'Use Tabs for HDF5 (Desktop), Tables, JSONPath & Schema, or Cron/ICS.'],
    keyFeatures: ['Unified Format / Minify / Validate / Convert bar', 'Pure-Rust JSON/YAML/TOML/CSV/XML/SQL/Schema engine', 'HDF5 scientific array plotting on Desktop'],
  },
  {
    id: 'text_tools',
    name: 'Text & Word Studio',
    navName: 'Text & Words',
    category: 'Data & Text',
    description: 'Case transforms, LCS side-by-side diff, regex tester, and Flesch-Kincaid readability analytics.',
    keywords: ['text', 'word count', 'diff', 'case', 'regex', 'readability'],
    runtime: 'wasm',
    whyUseIt: 'Clean lists, verify text diffs, and measure readability cleanly offline.',
    howToUseIt: ['Enter text for case, line cleanup, or readability analysis.', 'Switch to Diff or Regex tabs for comparison and matching.', 'Copy cleaned output in one click.'],
    keyFeatures: ['9 identifier case transforms + line ops', 'Exact LCS diff with whitespace/case toggles', 'Flesch-Kincaid reading grade & keyword tally'],
  },
  {
    id: 'encoding',
    name: 'Encoding & Decoding',
    navName: 'Encoding',
    category: 'Data & Text',
    description: 'Encode/decode Base64, Hex, URL, HTML entities, Binary, Caesar/ROT13, SHA-256/512 & JWT.',
    keywords: ['base64', 'hex', 'url', 'html', 'binary', 'sha256', 'jwt'],
    runtime: 'wasm',
    whyUseIt: 'Inspect payloads, hashes, and JWT tokens without leaking secrets to web tools.',
    howToUseIt: ['Select cipher or encoding format.', 'Encode/decode text or inspect unverified JWT segments.', 'Copy SHA-256 / SHA-512 digests in one click.'],
    keyFeatures: ['Instant pure-Rust execution in browser & Desktop', 'Unverified JWT header/payload JSON decoder', 'SHA-256 & SHA-512 cryptographic digests'],
  },
];

export function getToolById(toolId: string): ToolCatalogEntry {
  return TOOL_CATALOG.find((t) => t.id === toolId) ?? TOOL_CATALOG[0];
}
