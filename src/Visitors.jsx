import { useEffect, useState } from 'react';
import { listVisitors, registerVisitor, saveVisitorEmail, setVisitorSharing, setupUploadFolders } from './api';
import { visitorStorageKey } from './visitor-storage';

const pendingTokenKey = 'social-nav-visitor-pending';
const control = 'rounded-xl border border-slate-300 bg-white px-3 py-2 disabled:opacity-50';

export function VisitorRegistration({ onRegistered }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      let token;
      try {
        token = localStorage.getItem(pendingTokenKey) || crypto.randomUUID();
        localStorage.setItem(pendingTokenKey, token);
      } catch {
        token = crypto.randomUUID();
      }
      const result = await registerVisitor(name.trim(), token);
      const registered = { name: result.name, token };
      onRegistered(registered);
      try {
        localStorage.setItem(visitorStorageKey, JSON.stringify(registered));
        localStorage.removeItem(pendingTokenKey);
      } catch {
        // Registration remains usable for the current page.
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
    <label className="grid gap-1 text-sm font-bold">初めての方は利用者名を登録してください
      <input className={control} value={name} onChange={(event) => setName(event.target.value)}
        maxLength={60} required autoComplete="name" placeholder="削除依頼に使う名前" />
    </label>
    <button className={control} disabled={busy || !name.trim()}>名前を登録</button>
    <p className="w-full text-sm text-slate-600">登録名は「最近の更新」に公開されます。</p>
    {error && <p role="alert" className="w-full text-red-700">{error}</p>}
  </form>;
}

const sharingLabels = {
  unregistered: 'メール未登録',
  unshared: '個別の閲覧共有なし',
  viewer: '閲覧共有あり',
  partial: '一部の資料フォルダーに閲覧共有あり',
  editor: 'オーナーまたは編集権限あり',
  other: '既存の共有権限あり',
};

export function VisitorManagement({ accessCode, onClose, uploadFolders, onUploadFoldersReady }) {
  const [visitors, setVisitors] = useState([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listVisitors(accessCode).then((result) => {
      if (active) setVisitors(result.visitors);
    }).catch((failure) => {
      if (active) setError(failure.message);
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [accessCode]);

  async function run(operation, success) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (operation) await operation();
      setVisitors((await listVisitors(accessCode)).visitors);
      setMessage(success || '');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="mx-auto max-w-7xl space-y-4 px-4 py-4" aria-label="利用者管理">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-xl font-bold">利用者管理</h2>
      <button className={control} type="button" disabled={busy} onClick={() => run()}>一覧を更新</button>
      <button className={control} type="button" onClick={onClose}>閉じる</button>
    </div>
    <p className="text-sm text-slate-600">パンフレット・空き情報・追加資料のフォルダーをまとめて共有します。PDFへの直接共有やグループ経由のアクセスはDriveで確認できます。</p>
    {(!uploadFolders.availabilityPdfUrl || !uploadFolders.additionalPdfUrl) && (
      <button className={control} type="button" disabled={busy} onClick={() => run(async () => {
        const { folders } = await setupUploadFolders(accessCode);
        onUploadFoldersReady(folders);
      }, '空き情報と追加資料の保存先を設定しました。')}>空き情報・追加資料の保存先を設定</button>
    )}
    {busy && <p role="status">処理中…</p>}
    {message && <p role="status" className="text-green-800">{message}</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!busy && !error && !visitors.length && <p>登録者はいません。</p>}
    <ul className="space-y-3">
      {visitors.map((visitor) => <VisitorRow key={visitor.visitorId + ':' + visitor.email} visitor={visitor} busy={busy}
        onSave={(email) => run(() => saveVisitorEmail(visitor.visitorId, email, visitor.email, accessCode), 'メールを保存しました。')}
        onShare={(enabled) => run(() => setVisitorSharing(visitor.visitorId, visitor.email, enabled, accessCode),
          enabled ? 'Driveの閲覧共有を追加しました。' : 'Driveの閲覧共有を解除しました。')} />)}
    </ul>
  </section>;
}

function VisitorRow({ visitor, busy, onSave, onShare }) {
  const [email, setEmail] = useState(visitor.email);
  const dirty = email.trim().toLowerCase() !== visitor.email;
  const sharingActions = dirty ? [] : {
    viewer: [false], unshared: [true], partial: [true, false],
  }[visitor.sharing] || [];
  return <li className="space-y-2 rounded-2xl border bg-white p-4">
    <h3 className="font-bold">{visitor.name} <span className="text-sm font-normal text-slate-600">{visitor.visitorId.slice(0, 8)}</span></h3>
    <p className="text-sm">{sharingLabels[visitor.sharing]}</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && dirty) onSave(email);
    }}>
      <label className="grid gap-1 text-sm">Googleアカウント
        <input className={control} type="email" maxLength={254} value={email}
          onChange={(event) => setEmail(event.target.value)} />
      </label>
      <button className={control} disabled={busy || !dirty}>メールを保存</button>
      {sharingActions.map(enabled => {
        const action = enabled ? '閲覧共有を追加' : '閲覧共有を解除';
        return <button key={String(enabled)} className={control} type="button" disabled={busy} onClick={() => {
          if (window.confirm(visitor.email + ' の資料フォルダーの' + action + 'を実行しますか？')) onShare(enabled);
        }}>{action}</button>;
      })}
    </form>
  </li>;
}
