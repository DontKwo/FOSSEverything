import React, { Suspense, lazy, useEffect, useState } from 'react';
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
  favoritesList,
  hiddenTools,
  hydratePreferences,
  launchFilesQueue,
  openTool,
  paletteOpen,
  sidebarOpen,
  toastMessage,
  toggleFavorite,
} from './lib/stores';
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
  const favs = useObservable(favoritesList);
  const toast = useObservable(toastMessage);
  const [topbarMinimized, setTopbarMinimized] = useState(false);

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

  const activeToolObj = TOOL_CATALOG.find((t) => t.id === view);
  const breadcrumbLabel = view === 'home' ? 'Home' : view === 'settings' ? 'Settings' : activeToolObj?.name ?? view;
  const isCurrentStarred = activeToolObj ? favs.includes(activeToolObj.id) : false;

  const rootCls = `foss-app${!showSidebar ? ' sidebar-rail' : ''}${topbarMinimized ? ' topbar-minimized' : ''}`;

  return (
    <div className={rootCls} data-testid="app.root">
      <aside className="desktop-sidebar foss-sidebar ui-rubber-scroll" aria-label="Studios Navigation" data-testid="app.sidebar">
        <button
          type="button"
          className="sidebar-brand"
          aria-label="Return to All Tools Home"
          title="FOSSEverything Home"
          data-testid="topbar.home_btn"
          onClick={() => openTool('home')}
        >
          <FossIcon name="home" size={16} />
          <span className="brand-name">FOSSEverything</span>
        </button>

        <nav className="sidebar-nav ui-rubber-scroll" aria-label="Tools menu">
          <button
            type="button"
            className={`nav-item ui-pulse-confirm${view === 'home' ? ' active' : ''}`}
            aria-label="Show all 24 tools"
            title="All Tools"
            data-testid="nav.home"
            onClick={() => openTool('home')}
          >
            <FossIcon name="home" size={16} />
            <span className="nav-label">All Tools</span>
          </button>

          {TOOL_CATEGORIES.map((cat) => {
            const items = TOOL_CATALOG.filter((t) => t.category === cat && !hidden.includes(t.id));
            if (items.length === 0) return null;
            return (
              <div key={cat}>
                <div className="nav-category">{cat}</div>
                {items.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    className={`nav-item ui-pulse-confirm${view === tool.id ? ' active' : ''}`}
                    aria-label={`Open ${tool.name}`}
                    title={tool.name}
                    data-testid={`nav.${tool.id}`}
                    onClick={() => openTool(tool.id)}
                  >
                    <FossIcon name={tool.icon} size={16} />
                    <span className="nav-label">{tool.navName}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>

      {!topbarMinimized ? (
        <header className="foss-topbar" data-testid="app.topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
              data-testid="topbar.sidebar_toggle"
              aria-label="Toggle studio navigation sidebar"
              title="Toggle sidebar (Ctrl+B)"
              onClick={() => sidebarOpen.update((prevOpen) => !prevOpen)}
            >
              <FossIcon name="menu" size={16} />
            </button>

            <div className="breadcrumb">
              <button
                type="button"
                className="breadcrumb-root"
                data-testid="topbar.breadcrumb_home"
                onClick={() => openTool('home')}
              >
                FOSSEverything
              </button>
              <span className="breadcrumb-sep">/</span>
              <span className="breadcrumb-current">{breadcrumbLabel}</span>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="topbar-search ui-pulse-confirm"
              aria-label="Open command search palette"
              title="Search tools... (Ctrl+K)"
              data-testid="topbar.search_btn"
              onClick={() => paletteOpen.set(true)}
            >
              <FossIcon name="search" size={14} />
              <span className="topbar-search-label">Search tools... (Ctrl+K)</span>
            </button>

            {activeToolObj ? (
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
                aria-label={isCurrentStarred ? `Remove ${activeToolObj.name} from favorites` : `Add ${activeToolObj.name} to favorites`}
                title={isCurrentStarred ? 'Remove favorite' : 'Add to favorites'}
                data-testid="topbar.star_btn"
                onClick={() => toggleFavorite(activeToolObj.id)}
              >
                <span className="ui-icon-morph">
                  <FossIcon name={isCurrentStarred ? 'star_filled' : 'star'} size={16} />
                </span>
              </button>
            ) : null}

            <button
              type="button"
              className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
              data-testid="topbar.theme_btn"
              aria-label="Cycle color theme"
              title={`Switch theme (${theme})`}
              onClick={nextTheme}
            >
              <span className="ui-icon-morph">
                <FossIcon name={theme === 'light' || theme === 'burnt_orange' ? 'sun' : 'moon'} size={16} />
              </span>
            </button>

            <button
              type="button"
              className={`btn btn-icon btn-ghost btn-sm ui-pulse-confirm${view === 'settings' ? ' active' : ''}`}
              aria-label="Open settings workspace"
              title="Settings (Ctrl+,)"
              data-testid="topbar.settings_btn"
              onClick={() => openTool('settings')}
            >
              <FossIcon name="settings" size={16} />
            </button>

            <button
              type="button"
              className="btn btn-icon btn-ghost btn-sm ui-pulse-confirm"
              aria-label="Minimize top bar"
              title="Minimize top bar"
              data-testid="topbar.minimize_btn"
              onClick={() => setTopbarMinimized(true)}
            >
              <FossIcon name="chevron_up" size={16} />
            </button>
          </div>
        </header>
      ) : (
        <div className="topbar-restore-strip" id="topbar-restore-strip">
          <button
            type="button"
            className="topbar-restore-handle"
            aria-label="Restore top bar"
            title="Expand Top Bar & Settings"
            data-testid="topbar.restore_btn"
            onClick={() => setTopbarMinimized(false)}
          >
            <FossIcon name="chevron_down" size={14} />
            <span>Expand Top Bar</span>
          </button>
        </div>
      )}

      <RubberBandScroll className="foss-main-scroll">
        <main id="app-main-content" data-testid="app.main">
          <Suspense
            fallback={
              <div className="foss-page">
                <div className="card">Loading studio...</div>
              </div>
            }
          >
            {renderStudio(view)}
          </Suspense>
        </main>
      </RubberBandScroll>

      <nav className="mobile-tabbar" aria-label="Mobile Quick Navigation" data-testid="mobile.tabbar">
        {(['home', 'pdf', 'images', 'data', 'settings'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className={`btn btn-sm ui-pulse-confirm${view === id ? ' btn-primary' : ' btn-ghost'}`}
            aria-label={`Navigate to ${id}`}
            data-testid={`mobile.nav.${id}`}
            onClick={() => openTool(id)}
          >
            {id === 'home' ? 'Home' : id === 'settings' ? 'Prefs' : id.toUpperCase()}
          </button>
        ))}
      </nav>

      {toast ? (
        <div role="status" className="card toast" data-testid="toast.banner">
          {toast}
        </div>
      ) : null}

      <CommandPaletteModal />
    </div>
  );
}
