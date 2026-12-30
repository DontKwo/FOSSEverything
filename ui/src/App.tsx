import React, { useEffect, useState } from 'react';
import { IconCrossfade, RubberBandScroll } from './astryx/MotionPrimitives';
import { CommandPalette } from './components/CommandPalette';
import { CustomizeModal } from './components/CustomizeModal';
import { ToolHeader } from './components/ToolHeader';
import { callApi, ensureWasmReady, isTauriDesktop } from './lib/bridge';
import { TOOL_CATALOG, TOOL_CATEGORIES } from './lib/catalog';
import { applyPreferencesToDom, loadPreferences, savePreferences, type WorkspacePreferences } from './lib/store';
import { DataStudio, EncodingStudio, TextWordStudio, UnitConverterStudio } from './studios/DataTextStudios';
import { MarkdownStudio, OcrStudio, PdfStudio, ResumeStudio } from './studios/DocumentStudios';
import { ArchiveStudio, CompressorStudio, ConverterStudio, MediaStudio, RenamerStudio } from './studios/FileMediaStudios';
import { HomeHub } from './studios/HomeHub';
import { DataBrokersStudio, MetadataStudio, NetworkMonitorStudio, QrStudio, SherlockStudio } from './studios/SecurityQrStudios';
import { CollageStudio, ImageStudio, Model3dStudio, PaletteStudio, SvgVectorizerStudio } from './studios/VisualStudios';

function SunGlyph(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function MoonGlyph(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export function App(): React.ReactElement {
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => loadPreferences());
  const [activeTool, setActiveTool] = useState<string>('home');
  const [status, setStatus] = useState<{ msg: string; err: boolean }>({ msg: '', err: false });
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [customOpen, setCustomOpen] = useState<boolean>(false);

  useEffect(() => {
    applyPreferencesToDom(prefs);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!isTauriDesktop()) {
      void ensureWasmReady();
    }
    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    const win = window as unknown as { FOSS?: Record<string, unknown> };
    win.FOSS = {
      ready: true,
      api: callApi,
      open: (id: string) => openStudio(id),
    };
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openStudio = (id: string): void => {
    setActiveTool(id);
    setStatus({ msg: '', err: false });
    if (id !== 'home') {
      setPrefs((prev) => ({
        ...prev,
        recentTools: [id, ...prev.recentTools.filter((item) => item !== id)].slice(0, 6),
      }));
    }
  };

  const toggleFavorite = (id: string): void => {
    setPrefs((prev) => ({
      ...prev,
      favorites: prev.favorites.includes(id)
        ? prev.favorites.filter((item) => item !== id)
        : [...prev.favorites, id],
    }));
  };

  const toggleLightDark = (): void => {
    const isLight = prefs.themeId === 'daylight' || prefs.themeId === 'sepia' || prefs.themeId === 'burnt_orange';
    setPrefs((prev) => ({ ...prev, themeId: isLight ? 'obsidian' : 'daylight', customTokens: {} }));
  };

  const onStatus = (msg: string, err: boolean = false): void => {
    setStatus({ msg, err });
  };

  const renderActiveStudio = (): React.ReactElement => {
    switch (activeTool) {
      case 'home':
        return (
          <HomeHub
            prefs={prefs}
            onOpenTool={openStudio}
            onToggleFavorite={toggleFavorite}
            onOpenCustomize={() => setCustomOpen(true)}
          />
        );
      case 'pdf': return <PdfStudio onStatus={onStatus} />;
      case 'ocr': return <OcrStudio onStatus={onStatus} />;
      case 'markdown': return <MarkdownStudio onStatus={onStatus} />;
      case 'resume': return <ResumeStudio onStatus={onStatus} />;
      case 'images': return <ImageStudio onStatus={onStatus} />;
      case 'collage': return <CollageStudio onStatus={onStatus} />;
      case 'palette': return <PaletteStudio onStatus={onStatus} />;
      case 'model3d': return <Model3dStudio onStatus={onStatus} />;
      case 'svg_converter': return <SvgVectorizerStudio onStatus={onStatus} />;
      case 'media': return <MediaStudio onStatus={onStatus} />;
      case 'converter': return <ConverterStudio onStatus={onStatus} />;
      case 'compressor': return <CompressorStudio onStatus={onStatus} />;
      case 'archive': return <ArchiveStudio onStatus={onStatus} />;
      case 'renamer': return <RenamerStudio onStatus={onStatus} />;
      case 'metadata': return <MetadataStudio onStatus={onStatus} />;
      case 'data_brokers': return <DataBrokersStudio onStatus={onStatus} />;
      case 'network_monitor': return <NetworkMonitorStudio onStatus={onStatus} />;
      case 'sherlock': return <SherlockStudio onStatus={onStatus} />;
      case 'qr': return <QrStudio onStatus={onStatus} />;
      case 'unit_converter': return <UnitConverterStudio onStatus={onStatus} />;
      case 'data': return <DataStudio onStatus={onStatus} />;
      case 'text_tools': return <TextWordStudio onStatus={onStatus} />;
      case 'encoding': return <EncodingStudio onStatus={onStatus} />;
      default:
        return <HomeHub prefs={prefs} onOpenTool={openStudio} onToggleFavorite={toggleFavorite} onOpenCustomize={() => setCustomOpen(true)} />;
    }
  };

  const isLightTheme = prefs.themeId === 'daylight' || prefs.themeId === 'sepia' || prefs.themeId === 'burnt_orange';
  const showSidebar = prefs.navLayout === 'left-rail' || prefs.navLayout === 'compact-rail';

  return (
    <div data-testid="app.root" className="foss-shell-root">
      <header data-testid="app.topbar" className="foss-topbar">
        <div className="foss-row-wrap">
          <button type="button" data-testid="nav.home" data-frequency="frequent" className={activeTool === 'home' ? 'ui-btn-primary' : ''} onClick={() => openStudio('home')}>
            FOSSEverything
          </button>
          <button type="button" data-testid="nav.palette" data-frequency="frequent" onClick={() => setPaletteOpen(true)}>
            Search (Ctrl+K)
          </button>
        </div>

        <div className="foss-row-wrap">
          <button type="button" data-testid="main.toggle_theme" data-frequency="frequent" onClick={toggleLightDark}>
            <IconCrossfade active={!isLightTheme} whenActive={<SunGlyph />} whenIdle={<MoonGlyph />} label="Switch theme" />
            <span>{isLightTheme ? 'Dark' : 'Light'}</span>
          </button>
          <button type="button" data-testid="nav.customize" data-frequency="frequent" onClick={() => setCustomOpen(true)}>
            Customize
          </button>
        </div>
      </header>

      {prefs.navLayout === 'top-bar' ? (
        <nav aria-label="Top Studio Bar" className="foss-topbar-nav">
          {TOOL_CATALOG.filter((tool) => !prefs.hiddenCategories.includes(tool.category)).map((tool) => (
            <button
              key={tool.id}
              type="button"
              data-testid={`nav.item.${tool.id}`}
              className={activeTool === tool.id ? 'ui-btn-primary' : ''}
              onClick={() => openStudio(tool.id)}
            >
              {tool.navName}
            </button>
          ))}
        </nav>
      ) : null}

      <div className="foss-workspace-body">
        {showSidebar ? (
          <aside
            aria-label="Studios Navigation"
            className={`foss-sidebar foss-sidebar-desktop ${prefs.navLayout === 'compact-rail' ? 'foss-sidebar-compact' : ''}`}
          >
            <RubberBandScroll>
              {TOOL_CATEGORIES.filter((cat) => !prefs.hiddenCategories.includes(cat)).map((cat) => (
                <div key={cat} className="foss-col-stack">
                  <div className="foss-sidebar-cat">{cat}</div>
                  {TOOL_CATALOG.filter((tool) => tool.category === cat).map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      data-testid={`sidebar.${tool.id}`}
                      className={activeTool === tool.id ? 'ui-btn-primary' : ''}
                      style={{ justifyContent: 'flex-start', width: '100%' }}
                      onClick={() => openStudio(tool.id)}
                    >
                      {prefs.navLayout === 'compact-rail' ? tool.navName : tool.name}
                    </button>
                  ))}
                </div>
              ))}
            </RubberBandScroll>
          </aside>
        ) : null}

        <RubberBandScroll className="foss-main-scroll">
          <div className="foss-main-inner">
            {activeTool !== 'home' ? (
              <ToolHeader
                toolId={activeTool}
                isFavorite={prefs.favorites.includes(activeTool)}
                onBack={() => openStudio('home')}
                onToggleFavorite={() => toggleFavorite(activeTool)}
                status={status.msg}
                isError={status.err}
              />
            ) : null}
            {renderActiveStudio()}
          </div>
        </RubberBandScroll>
      </div>

      <CommandPalette
        open={paletteOpen}
        onSelectTool={openStudio}
        onOpenCustomize={() => setCustomOpen(true)}
        onClose={() => setPaletteOpen(false)}
      />
      <CustomizeModal
        open={customOpen}
        prefs={prefs}
        onChange={setPrefs}
        onClose={() => setCustomOpen(false)}
      />
    </div>
  );
}
