import { getConfig } from './config.js';

const apiUrlInput = document.getElementById('apiUrl');
const downloadFolderInput = document.getElementById('downloadFolder');
const saveLocallyInput = document.getElementById('saveLocally');
const uploadToApiInput = document.getElementById('uploadToApi');
const saveConfigBtn = document.getElementById('saveConfigBtn');
const captureNowBtn = document.getElementById('captureNowBtn');
const statusBox = document.getElementById('statusBox');

function showStatus(text, kind = '') {
  statusBox.textContent = text;
  statusBox.className = `status show ${kind}`.trim();
}

function renderLastCapture(last) {
  if (!last) return;
  const lines = [
    `Lần gần nhất: ${last.filename} (${last.sizeKB} KB)`,
    `Assets: ${last.assetCount} OK / ${last.failedCount} lỗi`,
    `Local: ${last.savedLocally ? 'OK' : 'Tắt'} | API: ${
      last.uploaded ? 'OK' : last.uploadError ? `Lỗi (${last.uploadError})` : 'Tắt'
    }`
  ];
  showStatus(lines.join('\n'), last.uploadError ? 'error' : 'ok');
}

async function init() {
  const cfg = await getConfig();
  apiUrlInput.value = cfg.apiUrl;
  downloadFolderInput.value = cfg.downloadFolder;
  saveLocallyInput.checked = cfg.saveLocally;
  uploadToApiInput.checked = cfg.uploadToApi;

  const { lastCapture } = await chrome.storage.local.get('lastCapture');
  renderLastCapture(lastCapture);
}

saveConfigBtn.addEventListener('click', async () => {
  await chrome.storage.sync.set({
    apiUrl: apiUrlInput.value.trim(),
    downloadFolder: downloadFolderInput.value.trim() || 'site-captures',
    saveLocally: saveLocallyInput.checked,
    uploadToApi: uploadToApiInput.checked
  });
  showStatus('Đã lưu cấu hình!', 'ok');
});

captureNowBtn.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    showStatus('Không tìm thấy tab hiện tại.', 'error');
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_CAPTURE' });
    showStatus('Đang chạy capture trên tab hiện tại...', 'ok');
  } catch {
    showStatus('Trang này không hỗ trợ (ví dụ chrome://) hoặc cần reload tab (F5).', 'error');
  }
});

init();
