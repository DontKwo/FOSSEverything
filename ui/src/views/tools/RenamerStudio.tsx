import React, { useMemo, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { createZipFromFiles, previewBatchRename } from '../../lib/browser/dataQrRenamerArchiveMeta';
import { downloadBytes } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

export default function RenamerStudio(): React.ReactElement {
  const [rawNames, setRawNames] = useState<string>('IMG_001.JPG\nFinal Report (v2).PDF\nmeeting notes.txt');
  const [realFiles, setRealFiles] = useState<{ name: string; bytes: Uint8Array }[]>([]);
  const [prefix, setPrefix] = useState<string>('');
  const [suffix, setSuffix] = useState<string>('');
  const [find, setFind] = useState<string>('');
  const [replace, setReplace] = useState<string>('');
  const [useRegex, setUseRegex] = useState<boolean>(false);
  const [caseMode, setCaseMode] = useState<string>('kebab');
  const [addCounter, setAddCounter] = useState<boolean>(false);
  const [counterPad, setCounterPad] = useState<number>(2);
  const [extMode, setExtMode] = useState<'keep' | 'lower' | 'upper'>('lower');

  const activeNames = useMemo(
    () => (realFiles.length > 0 ? realFiles.map((f) => f.name) : rawNames.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)),
    [realFiles, rawNames],
  );

  const previewRows = useMemo(
    () =>
      previewBatchRename(activeNames, {
        prefix,
        suffix,
        find,
        replace,
        useRegex,
        caseMode,
        addCounter,
        counterPad,
        counterStart: 1,
        extMode,
      }),
    [activeNames, prefix, suffix, find, replace, useRegex, caseMode, addCounter, counterPad, extMode],
  );

  const onDropFile = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    setRealFiles((prev) => [...prev, { name: file.name, bytes }]);
  };

  const downloadRenamedZip = async (): Promise<void> => {
    if (realFiles.length === 0) return;
    const mapped = realFiles.map((f, idx) => ({ name: previewRows[idx]?.next || f.name, bytes: f.bytes }));
    const { bytes } = await createZipFromFiles(mapped, 6);
    downloadBytes(bytes, 'renamed_files.zip', 'application/zip');
  };

  return (
    <ToolWorkspace toolId="renamer">
      <StyledDropzone label="Drop real files to rename & download as ZIP (or edit filename list directly below)" onSelectFile={(f) => void onDropFile(f)} />

      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="text" data-testid="renamer.find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find..." aria-label="Find text" {...stylex.props(fossStyles.input)} />
          <input type="text" data-testid="renamer.replace" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Replace..." aria-label="Replace text" {...stylex.props(fossStyles.input)} />
          <label><input type="checkbox" data-testid="renamer.regex" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} /> Regex</label>
          <input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Prefix" aria-label="Prefix" {...stylex.props(fossStyles.input)} data-testid="renamer.prefix" />
          <input type="text" data-testid="renamer.suffix" value={suffix} onChange={(e) => setSuffix(e.target.value)} placeholder="Suffix" aria-label="Suffix" {...stylex.props(fossStyles.input)} />
        </div>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <select value={caseMode} onChange={(e) => setCaseMode(e.target.value)} aria-label="Case rule" {...stylex.props(fossStyles.input)} data-testid="renamer.case">
            <option value="none">Keep Stem Case</option>
            <option value="kebab">kebab-case</option>
            <option value="snake">snake_case</option>
            <option value="title">Title Case</option>
            <option value="lower">lowercase</option>
            <option value="upper">UPPERCASE</option>
          </select>
          <select data-testid="renamer.ext_mode" value={extMode} onChange={(e) => setExtMode(e.target.value as 'keep' | 'lower' | 'upper')} aria-label="Extension case" {...stylex.props(fossStyles.input)}>
            <option value="lower">.ext lowercase</option>
            <option value="keep">Keep .ext</option>
            <option value="upper">.EXT UPPERCASE</option>
          </select>
          <label><input type="checkbox" data-testid="renamer.counter_chk" checked={addCounter} onChange={(e) => setAddCounter(e.target.checked)} /> Append counter</label>
          {addCounter ? <NumericField id="renamer.pad" ariaLabel="Padding digits" value={counterPad} min={1} max={6} onChange={setCounterPad} /> : null}
          {realFiles.length > 0 ? (
            <>
              <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="renamer.download_zip" onClick={() => void downloadRenamedZip()}>
                Download Renamed ZIP ({realFiles.length})
              </button>
              <button type="button" data-testid="renamer.use_list_btn" {...stylex.props(fossStyles.btn)} onClick={() => setRealFiles([])}>Use Text List</button>
            </>
          ) : null}
        </div>
      </div>

      <div {...stylex.props(fossStyles.twoColGrid)}>
        <textarea value={realFiles.length > 0 ? activeNames.join('\n') : rawNames} readOnly={realFiles.length > 0} onChange={(e) => setRawNames(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="Source filenames" data-testid="renamer.input" />
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="renamer.preview_list">
          <strong>Conflict-Free Live Preview</strong>
          {previewRows.map((row, idx) => (
            <div key={`${row.original}-${idx}`} {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.muted)}>{row.original}</span>
              <strong>{row.next}</strong>
            </div>
          ))}
        </div>
      </div>
    </ToolWorkspace>
  );
}
