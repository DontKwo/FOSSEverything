import React, { useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { hashBytesHex } from '../../lib/browser/textEncodingUnits';
import { callApi, downloadText, formatBytes, uint8ArrayToBase64 } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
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

  const handleBinaryFile = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const [sha256, sha512] = await Promise.all([hashBytesHex(bytes, 'SHA-256'), hashBytesHex(bytes, 'SHA-512')]);
    setFileHashes({ name: file.name, size: bytes.byteLength, sha256, sha512 });
    setFileOut(uint8ArrayToBase64(bytes));
  };

  return (
    <ToolWorkspace toolId="encoding" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'text' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Encoding codec" {...stylex.props(fossStyles.input)} data-testid="encoding.method">
              <option value="base64">Base64</option>
              <option value="base64url">Base64 URL-Safe</option>
              <option value="hex">Hexadecimal</option>
              <option value="url">URL Percent</option>
              <option value="html">HTML Entities</option>
              <option value="html_numeric">HTML Numeric</option>
              <option value="binary">Binary Bits</option>
              <option value="rot13">ROT13</option>
              <option value="jwt">JWT Inspect (Unverified)</option>
            </select>
            {method !== 'jwt' && method !== 'rot13' ? (
              <select value={direction} onChange={(e) => setDirection(e.target.value)} aria-label="Direction" {...stylex.props(fossStyles.input)} data-testid="encoding.direction">
                <option value="encode">Encode</option>
                <option value="decode">Decode</option>
              </select>
            ) : null}
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="encoding.run_btn" onClick={() => void executeText()}>
              Transform &amp; Hash
            </button>
          </div>
          <div {...stylex.props(fossStyles.twoColGrid)}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} {...stylex.props(fossStyles.codeArea)} data-testid="encoding.input" aria-label="Encoding input" />
            <textarea readOnly value={output} {...stylex.props(fossStyles.codeArea)} data-testid="encoding.output" aria-label="Encoding output" />
          </div>
          {hashes.SHA256 ? (
            <div {...stylex.props(fossStyles.surfaceCard, fossStyles.mono)} data-testid="encoding.hashes">
              <span>SHA-256: {hashes.SHA256}</span>
              <span>SHA-512: {hashes.SHA512}</span>
            </div>
          ) : null}
        </div>
      ) : (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <StyledDropzone label="Drop any file to Base64 encode & compute WebCrypto SHA-256 / SHA-512 checksums" onSelectFile={(f) => void handleBinaryFile(f)} />
          {fileHashes ? (
            <div {...stylex.props(fossStyles.surfaceCard, fossStyles.mono)}>
              <strong>{fileHashes.name} ({formatBytes(fileHashes.size)})</strong>
              <span>SHA-256: {fileHashes.sha256}</span>
              <span>SHA-512: {fileHashes.sha512}</span>
              <div>
                <button type="button" data-testid="encoding.download_b64" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(fileOut, `${fileHashes.name}.b64.txt`)}>Download Base64 (.txt)</button>
              </div>
            </div>
          ) : null}
          {fileOut ? <textarea readOnly data-testid="encoding.file_preview" value={fileOut.slice(0, 20000)} {...stylex.props(fossStyles.codeArea)} aria-label="Base64 preview" /> : null}
        </div>
      )}
    </ToolWorkspace>
  );
}
