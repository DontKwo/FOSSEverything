import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { RubberBandScroll } from '@dontkwo/astryx-ui';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { SettingsModal } from './components/SettingsModal';
import { ALL_THEMES, TOOL_CATALOG, TOOL_CATEGORIES } from './lib/catalog';
import { callApi, ensureWasmReady, isTauriDesktop } from './lib/fossBridge';
import { useObservable } from './lib/observable';
import {
  activeTheme,
  activeView,
  applyThemeToDom,
  hydratePreferences,
  openTool,
  paletteOpen,
  sidebarOpen,
  toastMessage,
} from './lib/stores';
import { fossStyles, withClass } from './styles';
import {
  EncodingStudioView,
  MarkdownStudioView,
  PaletteStudioView,
  QrStudioView,
  TextWordStudioView,
  UnitConverterStudioView,
} from './views/CoreRustStudios';
import { DataStudioView } from './views/DataStudioView';
import { DesktopWorkerStudio } from './views/DesktopWorkerStudio';
import {
  ArchiveStudioView,
  MetadataStudioView,
  Model3dStudioView,
  PdfStudioView,
  RenamerStudioView,
  ResumeStudioView,
} from './views/FileCoreStudios';
import { HomeView } from './views/HomeView';

function renderStudio(viewId: string): React.ReactElement {
  switch (viewId) {
    case 'home':
      return <HomeView />;
    case 'data':
      return <DataStudioView />;
    case 'encoding':
      return <EncodingStudioView />;
    case 'text_tools':
      return <TextWordStudioView />;
    case 'unit_converter':
      return <UnitConverterStudioView />;
    case 'markdown':
      return <MarkdownStudioView />;
    case 'palette':
      return <PaletteStudioView />;
    case 'qr':
      return <QrStudioView />;
    case 'archive':
      return <ArchiveStudioView />;
    case 'metadata':
      return <MetadataStudioView />;
    case 'renamer':
      return <RenamerStudioView />;
    case 'model3d':
      return <Model3dStudioView />;
    case 'pdf':
      return <PdfStudioView />;
    case 'resume':
      return <ResumeStudioView />;
    default:
      return <DesktopWorkerStudio toolId={viewId} />;
  }
}

export function App(): React.ReactElement {
  const view = useObservable(activeView);
  const showSidebar = useObservable(sidebarOpen);
  const theme = useObservable(activeTheme);
  const toast = useObservable(toastMessage);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  useEffect(() => {
    hydratePreferences();
    if (!isTauriDesktop()) {
      void ensureWasmReady();
    }

    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        paletteOpen.update((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);

    const winObj = window as unknown as { FOSS?: Record<string, unknown> };
    winObj.FOSS = {
      ready: true,
      offlineBridge: !isTauriDesktop(),
      api: callApi,
      router: { open: (id: string, subTab = 'default') => openTool(id, subTab) },
      openState: (v: string) => openTool(v),
    };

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
            Menu
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Return to All Tools Home"
            {...stylex.props(fossStyles.navBtn, fossStyles.navBtnCompact)}
            data-testid="topbar.home_btn"
            onClick={() => openTool('home')}
          >
            FOSSEverything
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
            Search<span className="hide-narrow"> (Ctrl+K)</span>
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            {...stylex.props(fossStyles.btn)}
            data-testid="topbar.theme_btn"
            aria-label="Cycle color theme"
            onClick={nextTheme}
          >
            Theme: {theme}
          </button>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Open appearance and runtime settings"
            {...stylex.props(fossStyles.btn)}
            data-testid="topbar.settings_btn"
            onClick={() => setSettingsOpen(true)}
          >
            Settings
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
              <span>All Tools</span>
              <span>24</span>
            </button>

            {TOOL_CATEGORIES.map((cat) => (
              <div key={cat}>
                <div {...stylex.props(fossStyles.categoryHeader)}>{cat}</div>
                {TOOL_CATALOG.filter((toolItem) => toolItem.category === cat).map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    className="ui-pulse-confirm"
                    aria-label={`Open ${tool.name}`}
                    {...stylex.props(fossStyles.navBtn, view === tool.id && fossStyles.navBtnActive)}
                    data-testid={`nav.${tool.id}`}
                    onClick={() => openTool(tool.id)}
                  >
                    <span>{tool.navName}</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>
        ) : null}

        <RubberBandScroll className="foss-main-scroll">
          <main id="app-main-content" {...stylex.props(fossStyles.mainScroll)} data-testid="app.main">
            {renderStudio(view)}
          </main>
        </RubberBandScroll>
      </div>

      <nav {...withClass('mobile-tabbar', stylex.props(fossStyles.mobileBar))} aria-label="Mobile Quick Navigation" data-testid="mobile.tabbar">
        {(['home', 'pdf', 'data', 'unit_converter', 'archive'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className="ui-pulse-confirm"
            aria-label={`Navigate to ${id}`}
            {...stylex.props(fossStyles.mobileTabBtn, view === id && fossStyles.btnActive)}
            data-testid={`mobile.nav.${id}`}
            onClick={() => openTool(id)}
          >
            {id === 'home' ? 'Home' : id === 'unit_converter' ? 'Units' : id.toUpperCase()}
          </button>
        ))}
      </nav>

      {toast ? (
        <div
          role="status"
          {...stylex.props(fossStyles.surfaceCard, fossStyles.toastCard)}
          data-testid="toast.banner"
        >
          {toast}
        </div>
      ) : null}

      <CommandPaletteModal />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
