const driveScope = 'https://www.googleapis.com/auth/drive.file';
let googleScripts;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Googleのアップロード機能を読み込めませんでした。'));
    };
    document.head.append(script);
  });
}

export async function loadUploadConfig(signal) {
  const response = await fetch('/api/staff', { signal });
  const config = await response.json();
  if (!config.ok || !config.drivePickerApiKey || !config.drivePickerAppId) return null;
  googleScripts ||= Promise.all([
    window.google?.accounts?.oauth2 ? null : loadScript('https://accounts.google.com/gsi/client'),
    window.gapi ? null : loadScript('https://apis.google.com/js/api.js'),
  ]).then(() => new Promise((resolve, reject) => window.gapi.load('picker', {
    callback: resolve, onerror: reject, timeout: 10000, ontimeout: reject,
  }))).catch(error => {
    googleScripts = undefined;
    throw error;
  });
  await googleScripts;
  return config;
}

async function driveRequest(path, token, options) {
  const response = await fetch('https://www.googleapis.com' + path, {
    ...options,
    headers: { ...options?.headers, Authorization: 'Bearer ' + token },
  });
  if (response.status === 401) throw new Error('Googleの承認が切れました。もう一度お試しください。');
  if (!response.ok) throw new Error('Driveにアクセスできません。フォルダーとGoogleアカウントの権限を確認してください。');
  return response.json();
}

export function authorizeUpload(config) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Googleへの接続がキャンセルされたか、許可されませんでした。'));
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: driveScope,
      include_granted_scopes: false,
      callback: result => result.access_token && window.google.accounts.oauth2.hasGrantedAllScopes(result, driveScope)
        ? resolve(result.access_token) : fail(),
      error_callback: fail,
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}

async function hasFolderAccess(folderId, token) {
  const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(folderId) +
    '?supportsAllDrives=true&fields=mimeType,trashed,capabilities(canAddChildren)', {
    headers: { Authorization: 'Bearer ' + token },
  });
  if ([403, 404].includes(response.status)) return false;
  if (!response.ok) throw new Error('Driveの権限を確認できません。もう一度お試しください。');
  const folder = await response.json();
  if (folder.trashed || folder.mimeType !== 'application/vnd.google-apps.folder' || !folder.capabilities?.canAddChildren) {
    throw new Error('このGoogleアカウントには、専用フォルダーにPDFを追加する権限がありません。');
  }
  return true;
}

export async function connectUploadFolder(config, folderId, token) {
  if (await hasFolderAccess(folderId, token)) return;
  const picker = window.google.picker;
  await new Promise((resolve, reject) => {
    const view = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true).setSelectFolderEnabled(true).setMode(picker.DocsViewMode.LIST);
    const sharedView = new picker.DocsView(picker.ViewId.FOLDERS)
      .setOwnedByMe(false).setIncludeFolders(true).setSelectFolderEnabled(true).setMode(picker.DocsViewMode.LIST);
    new picker.PickerBuilder().setAppId(config.drivePickerAppId).setDeveloperKey(config.drivePickerApiKey)
      .setOAuthToken(token).addView(view).addView(sharedView).setLocale('ja').setTitle('アップロード先の専用フォルダーを選択')
      .setCallback(data => {
        if (data.action === picker.Action.PICKED) {
          if (data.docs?.[0]?.id !== folderId) reject(new Error('指定の専用フォルダーを選んでください。'));
          else resolve();
        }
        if (data.action === picker.Action.CANCEL) reject(new Error('フォルダーの選択をキャンセルしました。'));
      }).build().setVisible(true);
  });
  if (!await hasFolderAccess(folderId, token)) throw new Error('選択したフォルダーの編集権限を確認できません。');
}

export function selectExistingPdf(config, folderId, token) {
  const picker = window.google.picker;
  return new Promise((resolve, reject) => {
    const view = new picker.DocsView(picker.ViewId.PDFS)
      .setParent(folderId).setMimeTypes('application/pdf').setMode(picker.DocsViewMode.LIST);
    new picker.PickerBuilder().setAppId(config.drivePickerAppId).setDeveloperKey(config.drivePickerApiKey)
      .setOAuthToken(token).addView(view).setLocale('ja').setTitle('事業所に登録するPDFを選択')
      .setCallback(data => {
        if (data.action === picker.Action.PICKED) {
          const id = data.docs?.[0]?.id;
          if (id) resolve('https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view');
          else reject(new Error('選んだPDFを確認できませんでした。'));
        }
        if (data.action === picker.Action.CANCEL) resolve('');
      }).build().setVisible(true);
  });
}

export async function uploadPdf(folderId, token, file, name, fileId) {
  const metadata = JSON.stringify({
    id: fileId, name, parents: [folderId], mimeType: 'application/pdf',
  });
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id', {
    method: 'POST', headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/pdf',
      'X-Upload-Content-Length': String(file.size),
    }, body: metadata,
  });
  if (response.status === 409) {
    const existing = await driveRequest('/drive/v3/files/' + encodeURIComponent(fileId) +
      '?supportsAllDrives=true&fields=id,parents,mimeType,trashed,name', token);
    if (!existing.trashed && existing.name === name && existing.mimeType === 'application/pdf' && existing.parents?.includes(folderId)) return existing;
    throw new Error('前回のアップロードを確認できません。Driveの専用フォルダーをご確認ください。');
  }
  const sessionUrl = response.headers.get('Location');
  if (!response.ok || !sessionUrl) throw new Error('Driveへのアップロードを開始できませんでした。');
  const uploaded = await fetch(sessionUrl, {
    method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/pdf' }, body: file,
  });
  if (!uploaded.ok) throw new Error('Driveへのアップロードに失敗しました。もう一度お試しください。');
  return uploaded.json();
}

export async function newDriveFileId(token) {
  const result = await driveRequest('/drive/v3/files/generateIds?count=1&space=drive', token);
  return result.ids[0];
}
