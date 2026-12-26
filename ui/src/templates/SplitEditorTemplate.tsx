import React, { useRef, useState } from 'react';
import { FossIcon } from '../components/FossIcon';

interface SplitEditorTemplateProps {
  leftLabel: string;
  rightLabel: string;
  leftContent: React.ReactNode;
  rightContent: React.ReactNode;
  onCopyLeft?: () => void;
  onClearLeft?: () => void;
  onCopyRight?: () => void;
  onClearRight?: () => void;
  leftTestIdPrefix?: string;
  rightTestIdPrefix?: string;
}

/** Shared dual-pane editor container with matching Copy & Clear header actions. */
export function SplitEditorTemplate({
  leftLabel,
  rightLabel,
  leftContent,
  rightContent,
  onCopyLeft,
  onClearLeft,
  onCopyRight,
  onClearRight,
  leftTestIdPrefix = 'split.left',
  rightTestIdPrefix = 'split.right',
}: SplitEditorTemplateProps): React.ReactElement {
  return (
    <div className="split-even">
      <div className="editor-pane">
        <div className="editor-pane-header">
          <span className="editor-pane-title">{leftLabel}</span>
          <div className="topbar-left">
            {onCopyLeft ? (
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm"
                title={`Copy ${leftLabel}`}
                aria-label={`Copy ${leftLabel}`}
                data-testid={`${leftTestIdPrefix}.copy`}
                onClick={onCopyLeft}
              >
                <FossIcon name="copy" size={14} />
              </button>
            ) : null}
            {onClearLeft ? (
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm"
                title={`Clear ${leftLabel}`}
                aria-label={`Clear ${leftLabel}`}
                data-testid={`${leftTestIdPrefix}.clear`}
                onClick={onClearLeft}
              >
                <FossIcon name="close" size={14} />
              </button>
            ) : null}
          </div>
        </div>
        {leftContent}
      </div>

      <div className="editor-pane">
        <div className="editor-pane-header">
          <span className="editor-pane-title">{rightLabel}</span>
          <div className="topbar-left">
            {onCopyRight ? (
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm"
                title={`Copy ${rightLabel}`}
                aria-label={`Copy ${rightLabel}`}
                data-testid={`${rightTestIdPrefix}.copy`}
                onClick={onCopyRight}
              >
                <FossIcon name="copy" size={14} />
              </button>
            ) : null}
            {onClearRight ? (
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm"
                title={`Clear ${rightLabel}`}
                aria-label={`Clear ${rightLabel}`}
                data-testid={`${rightTestIdPrefix}.clear`}
                onClick={onClearRight}
              >
                <FossIcon name="close" size={14} />
              </button>
            ) : null}
          </div>
        </div>
        {rightContent}
      </div>
    </div>
  );
}

interface FileDropTemplateProps {
  title: string;
  subtitle?: string;
  accept?: string;
  multiple?: boolean;
  compact?: boolean;
  buttonLabel?: string;
  testId: string;
  onFiles: (files: FileList) => void;
}

/** Shared dropzone and styled button picker avoiding raw file inputs. */
export function FileDropTemplate({
  title,
  subtitle,
  accept,
  multiple = false,
  compact = false,
  buttonLabel = 'Add Files...',
  testId,
  onFiles,
}: FileDropTemplateProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (ev: React.DragEvent<HTMLDivElement>): void => {
    ev.preventDefault();
    setDragging(false);
    if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
      onFiles(ev.dataTransfer.files);
    }
  };

  return (
    <div
      className={`${compact ? 'file-picker-row' : 'dropzone-box'}${dragging ? ' dragover' : ''}`}
      data-testid={testId}
      onDragOver={(ev) => {
        ev.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          inputRef.current?.click();
        }
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        aria-label={title}
        data-testid="dropzone.file_input"
        multiple={multiple}
        hidden
        onChange={(ev) => {
          if (ev.target.files && ev.target.files.length > 0) {
            onFiles(ev.target.files);
            ev.target.value = '';
          }
        }}
      />
      {compact ? (
        <>
          <span className="topbar-left">
            <FossIcon name="folder" size={16} />
            <strong>{title}</strong>
            {subtitle ? <span className="tile-desc">{subtitle}</span> : null}
          </span>
          <span className="btn btn-primary btn-sm">{buttonLabel}</span>
        </>
      ) : (
        <>
          <FossIcon name="file" size={32} />
          <strong>{title}</strong>
          {subtitle ? <span className="tile-desc">{subtitle}</span> : null}
        </>
      )}
    </div>
  );
}
