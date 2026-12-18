import { useEffect, useRef, useState } from 'react';
import { authorizeUpload, connectUploadFolder, loadUploadConfig, newDriveFileId, selectExistingPdf, uploadPdf } from './drive-upload';

const cleanName = (value) => value.replace(/[\\/:*?"<>|_]/g, ' ').replace(/\s+/g, ' ').trim();

function tokyoMonth() {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit',
  }).formatToParts();
  return parts.find(part => part.type === 'year').value + '-' + parts.find(part => part.type === 'month').value;
}

export function SupplementaryUpload({ field, label, folderId, businessName, onLink, onLinked }) {
  const [config, setConfig] = useState(null);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [month, setMonth] = useState(tokyoMonth);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const attempt = useRef(null);
  const active = useRef(false);
  const isAvailability = field === 'availabilityPdfUrl';
  const suffix = isAvailability ? month.replace('-', '').slice(2) + '_空き情報' : cleanName(title).replace(/資料$/, '') + '資料';
  const name = cleanName(businessName) + '_' + suffix + '.pdf';
  const validName = cleanName(businessName) && (isAvailability ? /^\d{4}-(0[1-9]|1[0-2])$/.test(month) : cleanName(title));

  useEffect(() => {
    const controller = new AbortController();
    active.current = true;
    loadUploadConfig(controller.signal).then(result => {
      if (!controller.signal.aborted) setConfig(result);
    }).catch(() => {});
    return () => {
      active.current = false;
      controller.abort();
    };
  }, []);

  function selectFile(selected) {
    if (!selected || busy || attempt.current) return;
    setError('');
    setMessage('');
    if (!/\.pdf$/i.test(selected.name)) {
      setError('PDFファイルを1件選んでください。');
      return;
    }
    setFile(selected);
    const base = selected.name.replace(/\.pdf$/i, '');
    const prefix = [businessName + '_', businessName + '＿', businessName + ' '].find(value => base.startsWith(value));
    setTitle(prefix ? base.slice(prefix.length) : base);
  }

  async function submit() {
    if (busy || !file || !validName) return;
    setBusy(true);
    setError('');
    try {
      if (!attempt.current?.url) {
        const token = await authorizeUpload(config);
        if (!(await file.slice(0, 5).text()).startsWith('%PDF-')) throw new Error('選んだファイルのPDF形式を確認できません。');
        await connectUploadFolder(config, folderId, token);
        if (!active.current) return;
        attempt.current ||= { id: await newDriveFileId(token), name };
        const result = await uploadPdf(folderId, token, file, attempt.current.name, attempt.current.id);
        attempt.current.url = 'https://drive.google.com/file/d/' + encodeURIComponent(result.id) + '/view';
      }
      await onLink(attempt.current.url);
      if (active.current) onLinked(attempt.current.url);
      attempt.current = null;
      setFile(null);
      setMessage('PDFを保存し、この事業所に登録しました。');
    } catch (failure) {
      setError(attempt.current?.url ? 'PDFの保存は完了しました。登録を再試行してください。 ' + failure.message : failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function linkExisting() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const token = await authorizeUpload(config);
      await connectUploadFolder(config, folderId, token);
      const url = await selectExistingPdf(config, folderId, token);
      if (!url || !active.current) return;
      await onLink(url);
      if (active.current) onLinked(url);
      setMessage('選んだPDFをこの事業所に登録しました。');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (!config) return null;
  return <div className="space-y-2 rounded-xl border border-dashed border-sky-400 bg-sky-50 p-3 text-sm"
    onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      if (event.dataTransfer.files.length === 1) selectFile(event.dataTransfer.files[0]);
      else setError('PDFを1件ずつドロップしてください。');
    }}>
    <label className="block font-bold">
      {label}PDFをここにドロップ、またはファイルを選択
      <input className="mt-2 block w-full font-normal" type="file" accept="application/pdf,.pdf"
        disabled={busy || Boolean(attempt.current)} onChange={event => { selectFile(event.target.files[0]); event.target.value = ''; }} />
    </label>
    {!file && <button type="button" disabled={busy} onClick={linkExisting}
      className="rounded-lg border border-sky-500 bg-white px-3 py-2 font-bold disabled:opacity-50">
      {busy ? '確認中…' : 'DriveにあるPDFを登録'}
    </button>}
    {file && <>
      <label className="block">
        {isAvailability ? '対象月' : '資料名'}
        <input className="ml-2 rounded-lg border bg-white px-2 py-1" type={isAvailability ? 'month' : 'text'}
          maxLength={100} value={isAvailability ? month : title} disabled={busy || Boolean(attempt.current)}
          onChange={event => isAvailability ? setMonth(event.target.value) : setTitle(event.target.value)} />
      </label>
      {validName && <p className="break-all">保存名 {attempt.current?.name || name}</p>}
      <button type="button" onClick={submit} disabled={busy || !validName}
        className="rounded-lg bg-sky-800 px-3 py-2 font-bold text-white disabled:opacity-50">
        {busy ? '処理中…' : attempt.current?.url ? 'ひも付けを再試行' : 'Googleで確認して登録'}
      </button>
      {attempt.current && !busy && <button type="button" className="ml-2 underline" onClick={() => {
        attempt.current = null;
        setError('');
        setFile(null);
      }}>この操作を閉じる</button>}
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
  </div>;
}
