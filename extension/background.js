import { getConfig } from './config.js';
import { ZipBuilder, uint8ToBase64 } from './lib/zip.js';

function sanitizeName(str, fallback = 'site') {
  const clean = String(str || '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return clean ? clean.slice(0, 60) : fallback;
}

function buildZipFilename(urlStr) {
  let host = 'page';
  try {
    host = new URL(urlStr).hostname || 'page';
  } catch {
    // ignore
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${sanitizeName(host)}_${stamp}.zip`;
}

function resolveRelativeUrl(raw, baseUrl) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    /^(data|blob|javascript|about):/i.test(trimmed)
  ) {
    return null;
  }
  try {
    const u = new URL(trimmed, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

function guessExt(urlStr, fallback = '') {
  try {
    const match = new URL(urlStr).pathname.match(/\.([a-zA-Z0-9]{1,8})$/);
    if (match) return '.' + match[1].toLowerCase();
  } catch {
    // ignore
  }
  return fallback;
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      credentials: 'omit'
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBinaryAsset(url, config) {
  const res = await fetchWithTimeout(url, config.fetchTimeoutMs);
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > config.maxAssetBytes) {
    throw new Error(`Asset too large (${contentLength} bytes)`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > config.maxAssetBytes) {
    throw new Error(`Asset too large (${buf.byteLength} bytes)`);
  }
  return {
    bytes: new Uint8Array(buf),
    contentType: res.headers.get('content-type') || ''
  };
}

async function processCapture(payload) {
  const config = await getConfig();
  const zip = new ZipBuilder();
  const filename = buildZipFilename(payload.url);

  const fetchedUrls = new Set();
  const failedAssets = [];
  const subAssetsQueue = [];
  let subCounter = 0;

  const assetsToFetch = (payload.assets || []).slice(0, config.maxAssets);

  // Tải các asset chính (CSS, JS, ảnh, font)
  for (const asset of assetsToFetch) {
    if (fetchedUrls.has(asset.url)) continue;
    fetchedUrls.add(asset.url);

    try {
      const { bytes, contentType } = await fetchBinaryAsset(asset.url, config);

      // Nếu là CSS, quét thêm 1 tầng url(...) để lấy font / background image
      if (asset.kind === 'css' || contentType.includes('text/css')) {
        const cssText = new TextDecoder('utf-8').decode(bytes);
        const rewrittenCss = cssText.replace(
          /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
          (full, quote, rawRef) => {
            const absRef = resolveRelativeUrl(rawRef, asset.url);
            if (!absRef) return full;
            if (fetchedUrls.has(absRef)) return full;
            if (fetchedUrls.size + subAssetsQueue.length >= config.maxAssets) {
              return full;
            }
            const isFont = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(absRef);
            const subFolder = isFont ? 'fonts' : 'images';
            const ext = guessExt(absRef, '');
            const localPath = `assets/${subFolder}/css_${++subCounter}${ext}`;
            subAssetsQueue.push({ url: absRef, localPath, kind: subFolder });
            // Đường dẫn tương đối từ assets/css/... -> assets/<subFolder>/...
            return `url(${quote}../${subFolder}/css_${subCounter}${ext}${quote})`;
          }
        );
        zip.addText(asset.localPath, rewrittenCss);
      } else {
        zip.addBytes(asset.localPath, bytes);
      }
    } catch (err) {
      failedAssets.push({ url: asset.url, localPath: asset.localPath, reason: err.message });
    }
  }

  // Tải các asset phụ tìm thấy trong CSS
  for (const sub of subAssetsQueue) {
    if (fetchedUrls.has(sub.url)) continue;
    fetchedUrls.add(sub.url);

    try {
      const { bytes } = await fetchBinaryAsset(sub.url, config);
      zip.addBytes(sub.localPath, bytes);
    } catch (err) {
      failedAssets.push({ url: sub.url, localPath: sub.localPath, reason: err.message });
    }
  }

  const assetCount = fetchedUrls.size - failedAssets.length;
  const metadata = {
    url: payload.url,
    title: payload.title,
    capturedAt: payload.capturedAt,
    assetCount,
    failedCount: failedAssets.length,
    failedAssets
  };

  zip.addText('index.html', payload.html);
  zip.addText('metadata.json', JSON.stringify(metadata, null, 2));

  const zipBytes = zip.build();
  const sizeKB = (zipBytes.length / 1024).toFixed(1);

  let savedLocally = false;
  let backupSaved = false;
  let uploaded = false;
  let uploadError = null;
  let serverResponse = null;

  async function saveZipToDownloads() {
    const base64 = uint8ToBase64(zipBytes);
    const dataUrl = `data:application/zip;base64,${base64}`;
    const folder = sanitizeName(config.downloadFolder, 'site-captures');
    await chrome.downloads.download({
      url: dataUrl,
      filename: `${folder}/${filename}`,
      saveAs: false,
      conflictAction: 'uniquify'
    });
  }

  // 1. Lưu file ZIP về máy (Downloads/<folder>/<filename>)
  if (config.saveLocally) {
    await saveZipToDownloads();
    savedLocally = true;
  }

  // 2. Upload file ZIP lên API
  if (config.uploadToApi && config.apiUrl) {
    try {
      const formData = new FormData();
      const zipBlob = new Blob([zipBytes], { type: 'application/zip' });
      formData.append('file', zipBlob, filename);
      formData.append('url', payload.url);
      formData.append('title', payload.title);
      formData.append('capturedAt', payload.capturedAt);
      formData.append('assetCount', String(assetCount));
      formData.append('failedCount', String(failedAssets.length));

      const uploadRes = await fetch(config.apiUrl, {
        method: 'POST',
        body: formData
      });

      if (!uploadRes.ok) {
        const text = await uploadRes.text().catch(() => '');
        throw new Error(`HTTP ${uploadRes.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
      }

      serverResponse = await uploadRes.json().catch(() => null);
      uploaded = true;
    } catch (err) {
      uploadError = err.message;
      // Phương án backup: nếu không upload được và chưa lưu local thì tự lưu file về Downloads
      if (!savedLocally) {
        try {
          await saveZipToDownloads();
          savedLocally = true;
          backupSaved = true;
        } catch (downloadErr) {
          uploadError = `${uploadError} | Backup lỗi: ${downloadErr.message}`;
        }
      }
    }
  }

  const result = {
    ok: true,
    filename,
    sizeKB,
    assetCount,
    failedCount: failedAssets.length,
    savedLocally,
    backupSaved,
    uploaded,
    uploadError,
    serverResponse,
    url: payload.url,
    capturedAt: payload.capturedAt
  };

  await chrome.storage.local.set({ lastCapture: result });
  return result;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'CAPTURE_AND_UPLOAD') {
    processCapture(message.payload)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // giữ kênh async mở cho sendResponse
  }
});
