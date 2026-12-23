import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { callApi } from '../lib/fossBridge';
import { ToolWorkspace } from '../components/ToolWorkspace';
import { fossStyles } from '../styles';

interface DesktopWorkerStudioProps {
  toolId: string;
}

export function DesktopWorkerStudio({ toolId }: DesktopWorkerStudioProps): React.ReactElement {
  const [setupOpen, setSetupOpen] = useState<boolean>(false);
  const [status, setStatus] = useState<string>('Ready');
  const [output, setOutput] = useState<string>('');
  const [widthPx, setWidthPx] = useState<number>(800);
  const [heightPx, setHeightPx] = useState<number>(600);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [brokerPlace, setBrokerPlace] = useState<string>('us_other');
  const [sherlockUser, setSherlockUser] = useState<string>('dontkwo');
  const [confirmNet, setConfirmNet] = useState<boolean>(false);

  const runProbe = async (method: string, params: Record<string, unknown>): Promise<void> => {
    const res = await callApi(method, params);
    setStatus(res.ok ? 'Worker ready' : String(res.error || 'Desktop runtime needed'));
    setOutput(JSON.stringify(res, null, 2));
  };

  if (toolId === 'images') {
    return (
      <ToolWorkspace toolId="images" setupExpanded={setupOpen} onToggleSetup={() => setSetupOpen((prevOpen) => !prevOpen)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <NumericField
            id="images.w"
            ariaLabel="Width (px)"
            value={widthPx}
            onChange={(nextW) => {
              setWidthPx(nextW);
              if (lockAspect && nextW > 0) setHeightPx(Math.round(nextW * 0.75));
            }}
            testId="images-resize-width"
          />
          <NumericField id="images.h" ariaLabel="Height (px)" value={heightPx} onChange={setHeightPx} testId="images-resize-height" />
          <label>
            <input type="checkbox" aria-label="Lock aspect ratio" checked={lockAspect} onChange={(ev) => setLockAspect(ev.target.checked)} data-testid="images.resize_lock_aspect" /> Lock aspect
          </label>
          <button type="button" className="ui-pulse-confirm" aria-label="Queue pixel resize" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="images.resize_btn" onClick={() => setStatus(`Target pixel size queued: ${widthPx} x ${heightPx}`)}>
            Resize Pixels
          </button>
          <button type="button" className="ui-pulse-confirm" aria-label="Inspect AI cutout models" {...stylex.props(fossStyles.btn)} data-testid="images.models_btn" onClick={() => void runProbe('images_models_status', {})}>
            AI Cutout Models
          </button>
        </div>
        <span {...stylex.props(fossStyles.muted)} data-testid="images-tf-status">{status}</span>
        <StyledDropzone accept="image/*" label="Drop PNG, JPEG, WebP, or RAW photo for pixel transforms or local AI cutout" onSelectFile={(file) => setStatus(`Loaded ${file.name}`)} />
      </ToolWorkspace>
    );
  }

  if (toolId === 'data_brokers') {
    return (
      <ToolWorkspace toolId="data_brokers" setupExpanded={setupOpen} onToggleSetup={() => setSetupOpen((prevOpen) => !prevOpen)}>
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <select value={brokerPlace} onChange={(ev) => setBrokerPlace(ev.target.value)} {...stylex.props(fossStyles.input)} aria-label="Privacy jurisdiction" data-testid="data_brokers.place_select">
              <option value="us_other">Another US state</option>
              <option value="us_ca">California (CCPA / Delete Act)</option>
              <option value="eu_uk">EU / UK (GDPR Article 17)</option>
            </select>
            <button type="button" className="ui-pulse-confirm" aria-label="Load data broker registry" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="data_brokers.summary_btn" onClick={() => void runProbe('data_brokers_summary', { jurisdiction: brokerPlace })}>
              Load 600+ Broker Registry
            </button>
          </div>
          {output ? <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Broker registry summary" data-testid="data_brokers.output" /> : null}
        </div>
      </ToolWorkspace>
    );
  }

  if (toolId === 'sherlock') {
    return (
      <ToolWorkspace toolId="sherlock">
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="text" value={sherlockUser} onChange={(ev) => setSherlockUser(ev.target.value)} placeholder="Username to check" {...stylex.props(fossStyles.input)} aria-label="Username" data-testid="sherlock.username" />
          <button type="button" className="ui-pulse-confirm" aria-label="Check public username availability" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="sherlock.search_btn" onClick={() => setConfirmNet(true)}>
            Check Public Availability
          </button>
        </div>
        <span {...stylex.props(fossStyles.muted)}>{status}</span>
        {output ? <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label="Sherlock output" data-testid="sherlock.output" /> : null}
        {confirmNet ? (
          <ConfirmDialog
            open={true}
            title="Confirm Network Lookup"
            message={`Query public profile URLs for "${sherlockUser}"?`}
            confirmLabel="Run Lookup"
            onConfirm={() => {
              setConfirmNet(false);
              void runProbe('sherlock_search', { username: sherlockUser });
            }}
            onCancel={() => setConfirmNet(false)}
          />
        ) : null}
      </ToolWorkspace>
    );
  }

  const probeMethod: Record<string, string> = {
    ocr: 'ocr_languages',
    collage: 'collage_presets',
    svg_converter: 'svg_presets',
    media: 'media_get_info',
    playlist: 'playlist_parse_text',
    converter: 'converter_summary',
    compressor: 'compressor_scan_inputs',
    network_monitor: 'network_stats',
  };

  return (
    <ToolWorkspace toolId={toolId} setupExpanded={setupOpen} onToggleSetup={() => setSetupOpen((prevOpen) => !prevOpen)}>
      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowBetween)}>
          <span>{status}</span>
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Inspect desktop worker capabilities"
            {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)}
            data-testid="desktop.probe_btn"
            onClick={() => void runProbe(probeMethod[toolId] ?? 'ping', {})}
          >
            Inspect Backend Capabilities
          </button>
        </div>
        <StyledDropzone label="Select local file to queue for Desktop worker processing" onSelectFile={(file) => setStatus(`Queued ${file.name}`)} />
        {output ? <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} aria-label={`${toolId} output`} data-testid="desktop.output" /> : null}
      </div>
    </ToolWorkspace>
  );
}
