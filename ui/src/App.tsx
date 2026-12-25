import React, { Suspense, lazy, useEffect } from 'react';
import * as stylex from '@stylexjs/stylex';
import { RubberBandScroll } from '@dontkwo/astryx-ui';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { FossIcon } from './components/FossIcon';
import { ALL_THEMES, TOOL_CATALOG, TOOL_CATEGORIES } from './lib/catalog';
import { callApi, isTauriDesktop } from './lib/fossBridge';
import { useObservable } from './lib/observable';
import {
  activeTheme,
  activeView,
  applyThemeToDom,
  hiddenTools,
  hydratePreferences,
  launchFilesQueue,
  openTool,
  paletteOpen,
  sidebarOpen,
  toastMessage,
} from './lib/stores';
import { fossStyles, withClass } from './styles';
import { HomeView } from './views/HomeView';

const PdfStudio = lazy(() => import('./views/tools/PdfStudio'));
const OcrStudio = lazy(() => import('./views/tools/OcrStudio'));
const MarkdownStudio = lazy(() => import('./views/tools/MarkdownStudio'));
const ResumeStudio = lazy(() => import('./views/tools/ResumeStudio'));
const ImagesStudio = lazy(() => import('./views/tools/ImagesStudio'));
const CollageStudio = lazy(() => import('./views/tools/CollageStudio'));
const PaletteStudio = lazy(() => import('./views/tools/PaletteStudio'));
const Model3dStudio = lazy(() => import('./views/tools/Model3dStudio'));
const SvgConverterStudio = lazy(() => import('./views/tools/SvgConverterStudio'));
const MediaStudio = lazy(() => import('./views/tools/MediaStudio'));
const PlaylistStudio = lazy(() => import('./views/tools/PlaylistStudio'));
const ConverterStudio = lazy(() => import('./views/tools/ConverterStudio'));
const CompressorStudio = lazy(() => import('./views/tools/CompressorStudio'));
const ArchiveStudio = lazy(() => import('./views/tools/ArchiveStudio'));
const RenamerStudio = lazy(() => import('./views/tools/RenamerStudio'));
const MetadataStudio = lazy(() => import('./views/tools/MetadataStudio'));
const QrStudio = lazy(() => import('./views/tools/QrStudio'));
const NetworkMonitorStudio = lazy(() => import('./views/tools/NetworkMonitorStudio'));
const SherlockStudio = lazy(() => import('./views/tools/SherlockStudio'));
const DataBrokersStudio = lazy(() => import('./views/tools/DataBrokersStudio'));
const UnitConverterStudio = lazy(() => import('./views/tools/UnitConverterStudio'));
const DataStudio = lazy(() => import('./views/tools/DataStudio'));
const TextToolsStudio = lazy(() => import('./views/tools/TextToolsStudio'));
const EncodingStudio = lazy(() => import('./views/tools/EncodingStudio'));
const SettingsView = lazy(() => import('./views/tools/SettingsView'));

function routeFromLaunchPath(p: string): string {
  const ext = (p.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (['stl', 'obj', 'ply', 'step', 'stp', 'iges', 'igs'].includes(ext)) return 'model3d';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return 'images';
  if (['zip', 'tar', 'gz', 'tgz'].includes(ext)) return 'archive';
  if (['mp4', 'webm', 'mp3', 'wav', 'flac', 'ogg'].includes(ext)) return 'media';
  if (['m3u', 'm3u8', 'pls', 'xspf'].includes(ext)) return 'playlist';
  if (['json', 'yaml', 'yml', 'toml', 'csv', 'xml'].includes(ext)) return 'data';
  if (['md', 'markdown'].includes(ext)) return 'markdown';
  return 'home';
}

function renderStudio(viewId: string): React.ReactElement {
  switch (viewId) {
    case 'home': return <HomeView />;
    case 'settings': return <SettingsView />;
    case 'pdf': return <PdfStudio />;
    case 'ocr': return <OcrStudio />;
    case 'markdown': return <MarkdownStudio />;
    case 'resume': return <ResumeStudio />;
    case 'images': return <ImagesStudio />;
    case 'collage': return <CollageStudio />;
    case 'palette': return <PaletteStudio />;
    case 'model3d': return <Model3dStudio />;
    case 'svg_converter': return <SvgConverterStudio />;
    case 'media': return <MediaStudio />;
    case 'playlist': return <PlaylistStudio />;
    case 'converter': return <ConverterStudio />;
    case 'compressor': return <CompressorStudio />;
    case 'archive': return <ArchiveStudio />;
    case 'renamer': return <RenamerStudio />;
    case 'metadata': return <MetadataStudio />;
    case 'qr': return <QrStudio />;
    case 'network_monitor': return <NetworkMonitorStudio />;
    case 'sherlock': return <SherlockStudio />;
    case 'data_brokers': return <DataBrokersStudio />;
    case 'unit_converter': return <UnitConverterStudio />;
    case 'data': return <DataStudio />;
    case 'text_tools': return <TextToolsStudio />;
    case 'encoding': return <EncodingStudio />;
    default: return <HomeView />;
  }
}

export function App(): React.ReactElement {
  const view = useObservable(activeView);
  const showSidebar = useObservable(sidebarOpen);
  const theme = useObservable(activeTheme);
  const hidden = useObservable(hiddenTools);
  const toast = useObservable(toastMessage);

  useEffect(() => {
    hydratePreferences();

    const winObj = window as unknown as {
      FOSS?: Record<string, unknown>;
      __FOSS_LAUNCH_PATHS__?: string[];
    };

    if (Array.isArray(winObj.__FOSS_LAUNCH_PATHS__) && winObj.__FOSS_LAUNCH_PATHS__.length > 0) {
      launchFilesQueue.set(winObj.__FOSS_LAUNCH_PATHS__);
      openTool(routeFromLaunchPath(winObj.__FOSS_LAUNCH_PATHS__[0]));
    }

    winObj.FOSS = {
      ready: true,
      offlineBridge: !isTauriDesktop(),
      api: callApi,
      router: { open: (id: string, subTab = 'default') => openTool(id, subTab) },
      openState: (v: string) => openTool(v),
    };

    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        paletteOpen.update((v) => !v);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'b') {
        ev.preventDefault();
        sidebarOpen.update((v) => !v);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key === ',') {
        ev.preventDefault();
        openTool('settings');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const nextTheme = (): void => {
    const idx = ALL_THEMES.findIndex((themeEntry) => themeEntry.id === theme);
    const next = ALL_THEMES[(idx + 1) % ALL_THEMES.length];
    applyThemeToDom(next.id);
  };

  return (
    <div {...stylex.props(fossStyles.shellRoot)} data-testid="app.root">
      <header {...stylex.props(fossStyles.topChrome)} data-testid="app.topbar">
        <div {...stylex.props(fossStyles.topBrandRow)}>
          <button
            type="button"
            className="ui-pulse-confirm"
            {...stylex.props(fossStyles.btn)}
            data-testid="topbar.sidebar_toggle"
            aria-label="Toggle studio navigation sidebar"
            onClick={() => sidebarOpen.update((prevOpen) => !prevOpen)}
          >
            <FossIcon name="menu" size={16} />
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Return to All Tools Home"
            {...stylex.props(fossStyles.navBtn, fossStyles.navBtnCompact)}
            data-testid="topbar.home_btn"
            onClick={() => openTool('home')}
          >
            <FossIcon name="home" size={16} />
            <span>FOSSEverything</span>
          </button>
          {view !== 'home' ? <span {...stylex.props(fossStyles.muted)}>/ {view}</span> : null}
        </div>

        <div {...stylex.props(fossStyles.rowWrap)}>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Open command search palette"
            {...stylex.props(fossStyles.btn)}
            data-testid="topbar.search_btn"
            onClick={() => paletteOpen.set(true)}
          >
            <FossIcon name="search" size={15} />
            <span>Search<span className="hide-narrow"> (Ctrl+K)</span></span>
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            {...stylex.props(fossStyles.btn)}
            data-testid="topbar.theme_btn"
            aria-label="Cycle color theme"
            onClick={nextTheme}
          >
            <FossIcon name={theme === 'light' || theme === 'burnt_orange' ? 'sun' : 'moon'} size={15} />
            <span>Theme: {theme}</span>
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Open settings workspace"
            {...stylex.props(fossStyles.btn, view === 'settings' && fossStyles.btnActive)}
            data-testid="topbar.settings_btn"
            onClick={() => openTool('settings')}
          >
            <FossIcon name="settings" size={15} />
            <span>Settings</span>
          </button>
        </div>
      </header>

      <div {...stylex.props(fossStyles.bodyGrid)}>
        {showSidebar ? (
          <aside {...withClass('desktop-sidebar ui-rubber-scroll', stylex.props(fossStyles.sidebar))} aria-label="Studios Navigation" data-testid="app.sidebar">
            <button
              type="button"
              className="ui-pulse-confirm"
              aria-label="Show all 24 tools"
              {...stylex.props(fossStyles.navBtn, view === 'home' && fossStyles.navBtnActive)}
              data-testid="nav.home"
              onClick={() => openTool('home')}
            >
              <span {...stylex.props(fossStyles.rowWrap)}>
                <FossIcon name="home" size={16} />
                <span>All Tools</span>
              </span>
              <span>{TOOL_CATALOG.length}</span>
            </button>

            {TOOL_CATEGORIES.map((cat) => {
              const items = TOOL_CATALOG.filter((t) => t.category === cat && !hidden.includes(t.id));
              if (items.length === 0) return null;
              return (
                <div key={cat}>
                  <div {...stylex.props(fossStyles.categoryHeader)}>{cat}</div>
                  {items.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      className="ui-pulse-confirm"
                      aria-label={`Open ${tool.name}`}
                      {...stylex.props(fossStyles.navBtn, view === tool.id && fossStyles.navBtnActive)}
                      data-testid={`nav.${tool.id}`}
                      onClick={() => openTool(tool.id)}
                    >
                      <span {...stylex.props(fossStyles.rowWrap)}>
                        <FossIcon name={tool.icon} size={15} />
                        <span>{tool.navName}</span>
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
          </aside>
        ) : null}

        <RubberBandScroll className="foss-main-scroll">
          <main id="app-main-content" {...stylex.props(fossStyles.mainScroll)} data-testid="app.main">
            <Suspense
              fallback={
                <div {...stylex.props(fossStyles.surfaceCard)}>
                  <span {...stylex.props(fossStyles.muted)}>Loading studio...</span>
                </div>
              }
            >
              {renderStudio(view)}
            </Suspense>
          </main>
        </RubberBandScroll>
      </div>

      <nav {...withClass('mobile-tabbar', stylex.props(fossStyles.mobileBar))} aria-label="Mobile Quick Navigation" data-testid="mobile.tabbar">
        {(['home', 'pdf', 'images', 'data', 'settings'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className="ui-pulse-confirm"
            aria-label={`Navigate to ${id}`}
            {...stylex.props(fossStyles.mobileTabBtn, view === id && fossStyles.btnActive)}
            data-testid={`mobile.nav.${id}`}
            onClick={() => openTool(id)}
          >
            {id === 'home' ? 'Home' : id === 'settings' ? 'Prefs' : id.toUpperCase()}
          </button>
        ))}
      </nav>

      {toast ? (
        <div role="status" {...stylex.props(fossStyles.surfaceCard, fossStyles.toastCard)} data-testid="toast.banner">
          {toast}
        </div>
      ) : null}

      <CommandPaletteModal />
    </div>
  );
}
