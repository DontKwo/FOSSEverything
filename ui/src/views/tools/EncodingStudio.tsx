import React, { useState } from 'react';
import { FileDropTemplate, SplitEditorTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { hashBytesHex } from '../../lib/browser/textEncodingUnits';
import { callApi, downloadText, formatBytes, uint8ArrayToBase64 } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'text', label: 'Text & JWT & Hashes' },
  { id: 'file', label: 'Binary File Codec & Checksum' },
];

export default function EncodingStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('text');
  const [text, setText] = useState<string>('FOSSEverything');
  const [method, setMethod] = useState<string>('base64');
  const [direction, setDirection] = useState<string>('encode');
  const [output, setOutput] = useState<string>('');
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [fileOut, setFileOut] = useState<string>('');
  const [fileHashes, setFileHashes] = useState<{ name: string; size: number; sha256: string; sha512: string } | null>(null);

  const executeText = async (): Promise<void> => {
    if (method === 'jwt') {
      const res = await callApi('encoding_jwt_decode', { token: text });
      setOutput(res.ok ? JSON.stringify(res, null, 2) : `Error: ${res.error}`);
      return;
    }
    const res = await callApi('encoding_transform', { text, method, direction });
    setOutput(res.ok ? String(res.result ?? '') : `Error: ${res.error}`);
    const h = await callApi('encoding_hash_text', { text });
    if (h.ok) {
      setHashes({
        SHA1: String(h.sha1 || ''),
        SHA256: String(h.sha256 || ''),
        SHA512: String(h.sha512 || ''),
      });
    }
  };

  const handleBinaryFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const [sha256, sha512] = await Promise.all([hashBytesHex(bytes, 'SHA-256'), hashBytesHex(bytes, 'SHA-512')]);
    setFileHashes({ name: file.name, size: bytes.byteLength, sha256, sha512 });
    setFileOut(uint8ArrayToBase64(bytes));
  };

  return (
    <ToolPageTemplate toolId="encoding" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'text' ? (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <div className="topbar-left">
              <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Encoding codec" className="select select-sm" data-testid="encoding.method">
                <option value="base64">Base64</option>
                <option value="base64url">Base64 URL-Safe</option>
                <option value="hex">Hexadecimal</option>
                <option value="url">URL Percent</option>
                <option value="html">HTML Entities</option>
                <option value="html_numeric">HTML Numeric</option>
                <option value="binary">Binary Bits</option>
                <option value="rot13">ROT13</option>
                <option value="caesar">Caesar (+3)</option>
                <option value="morse">Morse Code</option>
                <option value="jwt">JWT Inspect (Unverified)</option>
              </select>
              {method !== 'jwt' && method !== 'rot13' ? (
                <select value={direction} onChange={(e) => setDirection(e.target.value)} aria-label="Direction" className="select select-sm" data-testid="encoding.direction">
                  <option value="encode">Encode</option>
                  <option value="decode">Decode</option>
                </select>
              ) : null}
              <button type="button" className="btn btn-primary btn-sm" data-testid="encoding.run_btn" onClick={() => void executeText()}>
                Transform &amp; Hash
              </button>
            </div>
          </div>

          <SplitEditorTemplate
            leftLabel="Input Text / Token"
            rightLabel="Encoded / Decoded Output"
            onCopyLeft={() => void callApi('copy_to_clipboard', { text })}
            onClearLeft={() => setText('')}
            onCopyRight={() => void callApi('copy_to_clipboard', { text: output })}
            onClearRight={() => setOutput('')}
            leftTestIdPrefix="encoding.src"
            rightTestIdPrefix="encoding.out"
            leftContent={<textarea value={text} onChange={(e) => setText(e.target.value)} className="foss-textarea" data-testid="encoding.input" aria-label="Encoding input" />}
            rightContent={<textarea readOnly value={output} className="foss-textarea" data-testid="encoding.output" aria-label="Encoding output" />}
          />

          {hashes.SHA256 ? (
            <div className="card font-mono" data-testid="encoding.hashes">
              <span>SHA-256: {hashes.SHA256}</span>
              <span>SHA-512: {hashes.SHA512}</span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="workbench-body">
          <FileDropTemplate title="Drop any file to Base64 encode & compute WebCrypto SHA-256 / SHA-512 checksums" testId="encoding.dropzone" onFiles={(fl) => void handleBinaryFiles(fl)} />
          {fileHashes ? (
            <div className="card font-mono">
              <strong>{fileHashes.name} ({formatBytes(fileHashes.size)})</strong>
              <span>SHA-256: {fileHashes.sha256}</span>
              <span>SHA-512: {fileHashes.sha512}</span>
              <div>
                <button type="button" data-testid="encoding.download_b64" className="btn btn-sm" onClick={() => downloadText(fileOut, `${fileHashes.name}.b64.txt`)}>Download Base64 (.txt)</button>
              </div>
            </div>
          ) : null}
          {fileOut ? <textarea readOnly data-testid="encoding.file_preview" value={fileOut.slice(0, 20000)} className="foss-textarea" aria-label="Base64 preview" /> : null}
        </div>
      )}
    </ToolPageTemplate>
  );
}
