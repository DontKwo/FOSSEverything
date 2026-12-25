import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import jsQR from 'jsqr';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { callApi, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'qr', label: 'QR Generator' },
  { id: 'barcode', label: '1D Barcodes' },
  { id: 'scan', label: 'Scan & Decode' },
];

export default function QrStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('qr');
  const [payloadType, setPayloadType] = useState<'url' | 'wifi' | 'vcard' | 'raw'>('url');
  const [payload, setPayload] = useState<string>('https://github.com/DontKwo/FOSSEverything');
  const [wifiSsid, setWifiSsid] = useState<string>('HomeNetwork');
  const [wifiPass, setWifiPass] = useState<string>('SecretPass');
  const [ecc, setEcc] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [fg, setFg] = useState<string>(DEFAULT_TOOL_COLORS.darkInk);
  const [bg, setBg] = useState<string>(DEFAULT_TOOL_COLORS.whitePaper);
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [barcodeText, setBarcodeText] = useState<string>('FOSS-2026');
  const [barcodeSvg, setBarcodeSvg] = useState<string>('');
  const [decodedText, setDecodedText] = useState<string>('');
  const [scanStatus, setScanStatus] = useState<string>('Drop any PNG/JPEG/WebP QR image to decode offline in your browser.');

  const resolvedText =
    payloadType === 'wifi'
      ? `WIFI:T:WPA;S:${wifiSsid};P:${wifiPass};;`
      : payloadType === 'vcard'
        ? `BEGIN:VCARD\nVERSION:3.0\nFN:${payload}\nEND:VCARD`
        : payload;

  useEffect(() => {
    void callApi('qr_generate_svg', { text: resolvedText, ecc, fg, bg }).then((res) => {
      if (res.ok && res.svg) setSvgMarkup(String(res.svg));
    });
  }, [resolvedText, ecc, fg, bg]);

  useEffect(() => {
    void callApi('qr_barcode_svg', { text: barcodeText, fg, bg }).then((res) => {
      if (res.ok && res.svg) setBarcodeSvg(String(res.svg));
    });
  }, [barcodeText, fg, bg]);

  const downloadPngFromSvg = (svg: string, name: string): void => {
    const img = new Image();
    img.onload = (): void => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 512, 512);
      const a = document.createElement('a');
      a.href = c.toDataURL('image/png');
      a.download = name;
      a.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };

  const scanFile = async (file: File): Promise<void> => {
    const img = await loadImageElement(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const decoded = jsQR(id.data, id.width, id.height);
    if (decoded) {
      setDecodedText(decoded.data);
      setScanStatus(`Decoded QR payload from ${file.name}.`);
    } else {
      setDecodedText('');
      setScanStatus('No QR code detected in this image.');
    }
  };

  return (
    <ToolWorkspace toolId="qr" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'qr' ? (
        <div {...stylex.props(fossStyles.twoColGrid)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <select data-testid="qr.template_select" value={payloadType} onChange={(e) => setPayloadType(e.target.value as 'url' | 'wifi' | 'vcard' | 'raw')} aria-label="QR template" {...stylex.props(fossStyles.input)}>
                <option value="url">URL / Link</option>
                <option value="wifi">Wi-Fi Network</option>
                <option value="vcard">vCard Name</option>
                <option value="raw">Plain Text</option>
              </select>
              <select data-testid="qr.ecc_select" value={ecc} onChange={(e) => setEcc(e.target.value as 'L' | 'M' | 'Q' | 'H')} aria-label="Error correction" {...stylex.props(fossStyles.input)}>
                <option value="L">ECC L (7%)</option>
                <option value="M">ECC M (15%)</option>
                <option value="Q">ECC Q (25%)</option>
                <option value="H">ECC H (30%)</option>
              </select>
              <input type="color" data-testid="qr.fg_color" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="QR foreground color" />
              <input type="color" data-testid="qr.bg_color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="QR background color" />
            </div>
            {payloadType === 'wifi' ? (
              <div {...stylex.props(fossStyles.rowWrap)}>
                <input type="text" data-testid="qr.wifi_ssid" value={wifiSsid} onChange={(e) => setWifiSsid(e.target.value)} placeholder="SSID" aria-label="WiFi SSID" {...stylex.props(fossStyles.input)} />
                <input type="text" data-testid="qr.wifi_pass" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Password" aria-label="WiFi Password" {...stylex.props(fossStyles.input)} />
              </div>
            ) : (
              <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="Payload..." aria-label="QR code payload" {...stylex.props(fossStyles.input, fossStyles.inputFull)} data-testid="qr.payload_input" />
            )}
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" disabled={!svgMarkup} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="qr.download_svg" onClick={() => downloadText(svgMarkup, 'qr_code.svg', 'image/svg+xml')}>
                Download Vector SVG
              </button>
              <button type="button" disabled={!svgMarkup} {...stylex.props(fossStyles.btn)} data-testid="qr.download_png" onClick={() => downloadPngFromSvg(svgMarkup, 'qr_code.png')}>
                Download Raster PNG
              </button>
            </div>
          </div>
          <div {...stylex.props(fossStyles.surfaceCard, fossStyles.qrPreviewCard)} data-testid="qr.svg_preview">
            {svgMarkup ? (
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`}
                alt="Generated QR code"
                className="white-paper-card qr-img-preview"
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'barcode' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" data-testid="qr.barcode_input" value={barcodeText} onChange={(e) => setBarcodeText(e.target.value)} aria-label="Barcode text" {...stylex.props(fossStyles.input)} />
            <button type="button" data-testid="qr.barcode_dl" disabled={!barcodeSvg} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => downloadText(barcodeSvg, 'barcode_code39.svg', 'image/svg+xml')}>
              Download Code-39 SVG
            </button>
          </div>
          {barcodeSvg ? (
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(barcodeSvg)}`}
              alt="Generated Code-39 barcode"
              className="white-paper-card canvas-full-box"
            />
          ) : null}
        </div>
      ) : null}

      {tab === 'scan' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone accept="image/*" label="Drop a QR code image (PNG/JPEG/WebP) to decode offline with jsQR" onSelectFile={(f) => void scanFile(f)} />
          <span {...stylex.props(fossStyles.muted)} data-testid="qr.scan_status">{scanStatus}</span>
          {decodedText ? <textarea readOnly value={decodedText} {...stylex.props(fossStyles.codeArea)} aria-label="Decoded QR text" data-testid="qr.decoded_output" /> : null}
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
