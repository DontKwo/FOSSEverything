import React, { useEffect, useState } from 'react';
import jsQR from 'jsqr';
import { FileDropTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { callApi, downloadText } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'qr', label: 'QR Generator' },
  { id: 'barcode', label: '1D Barcodes' },
  { id: 'scan', label: 'Scan & Decode' },
];

export default function QrStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('qr');
  const [payloadType, setPayloadType] = useState<'url' | 'wifi' | 'vcard' | 'email' | 'phone' | 'sms' | 'geo' | 'raw'>('url');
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
  const [scanStatus, setScanStatus] = useState<string>('Drop any PNG/JPEG/WebP QR image to decode offline.');

  const resolvedText =
    payloadType === 'wifi'
      ? `WIFI:T:WPA;S:${wifiSsid};P:${wifiPass};;`
      : payloadType === 'vcard'
        ? `BEGIN:VCARD\nVERSION:3.0\nFN:${payload}\nEND:VCARD`
        : payloadType === 'email'
          ? `mailto:${payload}`
          : payloadType === 'phone'
            ? `tel:${payload}`
            : payloadType === 'sms'
              ? `smsto:${payload}`
              : payloadType === 'geo'
                ? `geo:${payload}`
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

  const scanFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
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
    <ToolPageTemplate toolId="qr" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'qr' ? (
        <div className="split-workbench">
          <div className="editor-pane">
            <div className="home-filters-row">
              <select data-testid="qr.template_select" value={payloadType} onChange={(e) => setPayloadType(e.target.value as 'url' | 'wifi' | 'vcard' | 'email' | 'phone' | 'sms' | 'geo' | 'raw')} aria-label="QR template" className="select select-sm">
                <option value="url">URL / Link</option>
                <option value="wifi">Wi-Fi Network</option>
                <option value="vcard">Contact (vCard)</option>
                <option value="email">Email Address</option>
                <option value="phone">Phone Number</option>
                <option value="sms">SMS Message</option>
                <option value="geo">Geo Coordinates</option>
                <option value="raw">Plain Text</option>
              </select>
              <select data-testid="qr.ecc_select" value={ecc} onChange={(e) => setEcc(e.target.value as 'L' | 'M' | 'Q' | 'H')} aria-label="Error correction" className="select select-sm">
                <option value="L">ECC L (7%)</option>
                <option value="M">ECC M (15%)</option>
                <option value="Q">ECC Q (25%)</option>
                <option value="H">ECC H (30%)</option>
              </select>
              <input type="color" data-testid="qr.fg_color" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="QR foreground color" />
              <input type="color" data-testid="qr.bg_color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="QR background color" />
            </div>
            {payloadType === 'wifi' ? (
              <div className="workbench-body">
                <input type="text" data-testid="qr.wifi_ssid" value={wifiSsid} onChange={(e) => setWifiSsid(e.target.value)} placeholder="SSID" aria-label="WiFi SSID" className="input input-sm" />
                <input type="text" data-testid="qr.wifi_pass" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Password" aria-label="WiFi Password" className="input input-sm" />
              </div>
            ) : (
              <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="Payload..." aria-label="QR code payload" className="input input-sm" data-testid="qr.payload_input" />
            )}
            <div className="home-filters-row">
              <button type="button" disabled={!svgMarkup} className="btn btn-primary btn-sm" data-testid="qr.download_svg" onClick={() => downloadText(svgMarkup, 'qr_code.svg', 'image/svg+xml')}>
                Download Vector SVG
              </button>
              <button type="button" disabled={!svgMarkup} className="btn btn-sm" data-testid="qr.download_png" onClick={() => downloadPngFromSvg(svgMarkup, 'qr_code.png')}>
                Download Raster PNG
              </button>
            </div>
          </div>

          <div className="editor-pane" style={{ alignItems: 'center', justifyContent: 'center' }} data-testid="qr.svg_preview">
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
        <div className="editor-pane">
          <div className="home-filters-row">
            <input type="text" data-testid="qr.barcode_input" value={barcodeText} onChange={(e) => setBarcodeText(e.target.value)} aria-label="Barcode text" className="input input-sm" />
            <button type="button" data-testid="qr.barcode_dl" disabled={!barcodeSvg} className="btn btn-primary btn-sm" onClick={() => downloadText(barcodeSvg, 'barcode_code39.svg', 'image/svg+xml')}>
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
        <div className="workbench-body">
          <FileDropTemplate accept="image/*" title="Drop a QR code image (PNG/JPEG/WebP) to decode offline with jsQR" testId="qr.dropzone" onFiles={(fl) => void scanFiles(fl)} />
          <span className="tile-desc" data-testid="qr.scan_status">{scanStatus}</span>
          {decodedText ? <textarea readOnly value={decodedText} className="foss-textarea" aria-label="Decoded QR text" data-testid="qr.decoded_output" /> : null}
        </div>
      ) : null}
    </ToolPageTemplate>
  );
}
