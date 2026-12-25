import React, { useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import { processAudioFileToWav } from '../../lib/browser/mediaPlaylistPdfSvg';
import { callApi, downloadBytes, downloadText, formatBytes, isTauriDesktop } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'trim', label: 'Player & Frames' },
  { id: 'audio', label: 'Audio WAV FX' },
  { id: 'subtitles', label: 'SRT / VTT Subtitles' },
];

export default function MediaStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('trim');
  const [file, setFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [isVideo, setIsVideo] = useState<boolean>(false);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(10);
  const [gain, setGain] = useState<number>(1.0);
  const [speed, setSpeed] = useState<number>(1.0);
  const [reverseAudio, setReverseAudio] = useState<boolean>(false);
  const [srtText, setSrtText] = useState<string>('1\n00:00:00,000 --> 00:00:03,500\nWelcome to FOSSEverything Media Studio\n\n2\n00:00:04,000 --> 00:00:08,000\nProcessed locally in your browser.');
  const [status, setStatus] = useState<string>('Drop MP3, WAV, OGG, M4A, MP4, or WebM media to play, grab frames, or export processed WAV.');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const onSelectMedia = (picked: File): void => {
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    const nextUrl = URL.createObjectURL(picked);
    setFile(picked);
    setMediaUrl(nextUrl);
    setIsVideo(picked.type.startsWith('video/') || /\.(mp4|webm|mkv|mov)$/i.test(picked.name));
    setStatus(`Loaded ${picked.name} (${formatBytes(picked.size)}).`);
  };

  const captureVideoFrame = (): void => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    c.getContext('2d')?.drawImage(vid, 0, 0);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `frame_${vid.currentTime.toFixed(2)}s.png`;
    a.click();
    setStatus(`Captured ${vid.videoWidth}x${vid.videoHeight} PNG frame at ${vid.currentTime.toFixed(2)}s.`);
  };

  const exportWav = async (): Promise<void> => {
    if (!file) return;
    setStatus('Rendering WebAudio track to 16-bit PCM WAV...');
    try {
      const res = await processAudioFileToWav(file, {
        startSec,
        endSec,
        gain,
        speed,
        reverse: reverseAudio,
      });
      const base = file.name.replace(/\.[^.]+$/, '');
      downloadBytes(res.wavBytes, `${base}_edited.wav`, 'audio/wav');
      setStatus(`Exported ${base}_edited.wav (${res.durationSec.toFixed(2)}s, ${res.sampleRate} Hz, ${res.channels}ch).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Browser could not decode this media stream directly; try Desktop FFmpeg.');
    }
  };

  return (
    <ToolWorkspace toolId="media" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <StyledDropzone accept="audio/*,video/*" label="Drop audio or video file (MP3, WAV, OGG, MP4, WebM) to process locally" onSelectFile={onSelectMedia} />
      <span {...stylex.props(fossStyles.muted)} data-testid="media.status">{status}</span>

      {mediaUrl ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          {isVideo ? (
            <video ref={videoRef} src={mediaUrl} controls className="dark-canvas-bg" />
          ) : (
            <audio src={mediaUrl} controls className="media-audio-box" />
          )}
        </div>
      ) : null}

      {tab === 'trim' ? (
        <div {...stylex.props(fossStyles.rowWrap)}>
          <button type="button" disabled={!isVideo || !mediaUrl} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="media.capture_frame" onClick={captureVideoFrame}>
            Capture Frame (PNG)
          </button>
          {isTauriDesktop() ? (
            <button type="button" {...stylex.props(fossStyles.btn)} data-testid="media.probe_btn" onClick={() => void callApi('media_get_info', {})}>
              Desktop FFmpeg Probe
            </button>
          ) : null}
        </div>
      ) : null}

      {tab === 'audio' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <NumericField id="media.start" ariaLabel="Start (sec)" step={0.5} min={0} value={startSec} onChange={setStartSec} />
            <NumericField id="media.end" ariaLabel="End (sec)" step={0.5} min={0} value={endSec} onChange={setEndSec} />
            <NumericField id="media.gain" ariaLabel="Gain (x)" step={0.1} min={0} max={4} value={gain} onChange={setGain} />
            <NumericField id="media.speed" ariaLabel="Speed (x)" step={0.1} min={0.25} max={3} value={speed} onChange={setSpeed} />
            <label>
              <input type="checkbox" data-testid="media.reverse_audio" checked={reverseAudio} onChange={(e) => setReverseAudio(e.target.checked)} /> Reverse Audio
            </label>
            <button type="button" disabled={!file} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="media.export_wav" onClick={() => void exportWav()}>
              Process &amp; Export WAV
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'subtitles' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <textarea data-testid="media.srt_input" value={srtText} onChange={(e) => setSrtText(e.target.value)} {...stylex.props(fossStyles.codeArea)} aria-label="SRT subtitle text" />
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" data-testid="media.dl_srt" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} onClick={() => downloadText(srtText, 'subtitles.srt')}>Download .srt</button>
            <button type="button" data-testid="media.dl_vtt" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(`WEBVTT\n\n${srtText.replace(/,(\d{3})/g, '.$1')}`, 'subtitles.vtt', 'text/vtt')}>Download .vtt</button>
          </div>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
