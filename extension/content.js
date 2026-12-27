(() => {
  if (window.__ctrlSZipUploaderLoaded) return;
  window.__ctrlSZipUploaderLoaded = true;

  let isCapturing = false;
  let toastTimer = null;

  function showToast(message, type = 'info', durationMs = 3500) {
    let el = document.getElementById('__ctrls-zip-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = '__ctrls-zip-toast';
      Object.assign(el.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        maxWidth: '360px',
        padding: '10px 14px',
        borderRadius: '10px',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '13px',
        lineHeight: '1.4',
        color: '#fff',
        boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
        transition: 'opacity 0.2s ease, transform 0.2s ease',
        pointerEvents: 'none',
        whiteSpace: 'pre-line'
      });
      document.documentElement.appendChild(el);
    }

    const bg =
      type === 'success'
        ? '#0f766e'
        : type === 'error'
          ? '#b91c1c'
          : '#1e293b';

    el.style.background = bg;
    el.style.opacity = '1';
    el.style.transform = 'translateY(0)';
    el.textContent = message;

    clearTimeout(toastTimer);
    if (durationMs > 0) {
      toastTimer = setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(8px)';
      }, durationMs);
    }
  }

  function resolveUrl(raw, base = location.href) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (
      !trimmed ||
      trimmed.startsWith('#') ||
      /^(data|blob|javascript|mailto|tel|about):/i.test(trimmed)
    ) {
      return null;
    }
    try {
      const u = new URL(trimmed, base);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.href;
    } catch {
      return null;
    }
  }

  function sanitizeSegment(str, fallback = 'file') {
    const clean = String(str || '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return clean ? clean.slice(0, 64) : fallback;
  }

  function guessExt(urlStr, fallbackExt) {
    try {
      const pathname = new URL(urlStr).pathname;
      const match = pathname.match(/\.([a-zA-Z0-9]{1,8})$/);
      if (match) return '.' + match[1].toLowerCase();
    } catch {
      // ignore
    }
    return fallbackExt || '';
  }

  function createAssetRegistry() {
    const urlToAsset = new Map();
    const counters = { css: 0, js: 0, images: 0, fonts: 0, other: 0 };

    function register(rawUrl, kind = 'other') {
      const absUrl = resolveUrl(rawUrl);
      if (!absUrl) return null;

      if (urlToAsset.has(absUrl)) {
        return urlToAsset.get(absUrl).localPath;
      }

      const folder = ['css', 'js', 'images', 'fonts'].includes(kind) ? kind : 'other';
      const idx = ++counters[folder];

      let baseName = 'asset';
      try {
        const parts = new URL(absUrl).pathname.split('/').filter(Boolean);
        if (parts.length > 0) {
          baseName = parts[parts.length - 1].replace(/\.[a-zA-Z0-9]{1,8}$/, '');
        }
      } catch {
        // ignore
      }

      const fallbackExt =
        folder === 'css' ? '.css' : folder === 'js' ? '.js' : '';
      const ext = guessExt(absUrl, fallbackExt);
      const localPath = `assets/${folder}/${idx}_${sanitizeSegment(baseName, folder)}${ext}`;

      urlToAsset.set(absUrl, { url: absUrl, localPath, kind: folder });
      return localPath;
    }

    return {
      register,
      getAssets: () => Array.from(urlToAsset.values())
    };
  }

  function rewriteSrcset(srcsetValue, registry, kind = 'images') {
    return srcsetValue
      .split(',')
      .map((part) => {
        const trimmed = part.trim();
        if (!trimmed) return part;
        const spaceIdx = trimmed.search(/\s/);
        const rawUrl = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
        const descriptor = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx);
        const localPath = registry.register(rawUrl, kind);
        return localPath ? `${localPath}${descriptor}` : part;
      })
      .join(', ');
  }

  function rewriteCssUrls(cssText, registry) {
    return cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, quote, rawUrl) => {
      const absUrl = resolveUrl(rawUrl);
      if (!absUrl) return full;
      const isFont = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(absUrl);
      const localPath = registry.register(absUrl, isFont ? 'fonts' : 'images');
      if (!localPath) return full;
      return `url(${quote}${localPath}${quote})`;
    });
  }

  function snapshotPage() {
    const registry = createAssetRegistry();
    const clone = document.documentElement.cloneNode(true);

    // Loại bỏ toast của chính extension khỏi snapshot
    const toastEl = clone.querySelector('#__ctrls-zip-toast');
    if (toastEl) toastEl.remove();

    // <link rel="stylesheet"> & icons
    clone.querySelectorAll('link[href]').forEach((el) => {
      const rel = (el.getAttribute('rel') || '').toLowerCase();
      const href = el.getAttribute('href');
      if (rel.includes('stylesheet')) {
        const local = registry.register(href, 'css');
        if (local) el.setAttribute('href', local);
      } else if (rel.includes('icon')) {
        const local = registry.register(href, 'images');
        if (local) el.setAttribute('href', local);
      }
    });

    // <script src="...">
    clone.querySelectorAll('script[src]').forEach((el) => {
      const local = registry.register(el.getAttribute('src'), 'js');
      if (local) el.setAttribute('src', local);
    });

    // <img src="..." srcset="...">
    clone.querySelectorAll('img').forEach((el) => {
      const src = el.getAttribute('src');
      if (src) {
        const local = registry.register(src, 'images');
        if (local) el.setAttribute('src', local);
      }
      const srcset = el.getAttribute('srcset');
      if (srcset) {
        el.setAttribute('srcset', rewriteSrcset(srcset, registry, 'images'));
      }
    });

    // <source src="..." srcset="...">
    clone.querySelectorAll('source').forEach((el) => {
      const src = el.getAttribute('src');
      if (src) {
        const local = registry.register(src, 'other');
        if (local) el.setAttribute('src', local);
      }
      const srcset = el.getAttribute('srcset');
      if (srcset) {
        el.setAttribute('srcset', rewriteSrcset(srcset, registry, 'images'));
      }
    });

    // <video poster="...">
    clone.querySelectorAll('video[poster]').forEach((el) => {
      const local = registry.register(el.getAttribute('poster'), 'images');
      if (local) el.setAttribute('poster', local);
    });

    // Inline style url(...)
    clone.querySelectorAll('[style*="url("]').forEach((el) => {
      const styleVal = el.getAttribute('style');
      if (styleVal) {
        el.setAttribute('style', rewriteCssUrls(styleVal, registry));
      }
    });

    // <style> tags
    clone.querySelectorAll('style').forEach((el) => {
      if (el.textContent && el.textContent.includes('url(')) {
        el.textContent = rewriteCssUrls(el.textContent, registry);
      }
    });

    const doctype = document.doctype
      ? `<!DOCTYPE ${document.doctype.name}${
          document.doctype.publicId ? ` PUBLIC "${document.doctype.publicId}"` : ''
        }${document.doctype.systemId ? ` "${document.doctype.systemId}"` : ''}>\n`
      : '<!DOCTYPE html>\n';

    return {
      url: location.href,
      title: document.title || location.hostname,
      capturedAt: new Date().toISOString(),
      html: doctype + clone.outerHTML,
      assets: registry.getAssets()
    };
  }

  async function triggerCapture() {
    if (isCapturing) return;
    isCapturing = true;
    showToast('Đang đóng gói source website thành ZIP...', 'info', 0);

    try {
      const snapshot = snapshotPage();
      const response = await chrome.runtime.sendMessage({
        type: 'CAPTURE_AND_UPLOAD',
        payload: snapshot
      });

      if (!response || !response.ok) {
        throw new Error(response?.error || 'Không nhận được phản hồi từ background.');
      }

      const lines = [
        `Hoàn tất: ${response.filename} (${response.sizeKB} KB)`,
        `Assets: ${response.assetCount} file${response.failedCount ? ` (${response.failedCount} lỗi)` : ''}`
      ];
      if (response.savedLocally) {
        lines.push(
          response.backupSaved
            ? '• Đã tự động lưu dự phòng về máy (Downloads)'
            : '• Đã lưu về máy (Downloads)'
        );
      }
      if (response.uploaded) lines.push('• Đã upload lên API thành công');
      if (response.uploadError) lines.push(`• Lỗi upload: ${response.uploadError}`);

      showToast(
        lines.join('\n'),
        response.uploadError ? 'error' : 'success',
        5000
      );
    } catch (err) {
      showToast(`Lỗi capture: ${err.message}`, 'error', 5000);
    } finally {
      isCapturing = false;
    }
  }

  // Bắt Ctrl+S (hoặc Cmd+S trên macOS)
  window.addEventListener(
    'keydown',
    (e) => {
      const isSaveShortcut =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 's';

      if (!isSaveShortcut) return;

      e.preventDefault();
      e.stopPropagation();
      triggerCapture();
    },
    { capture: true }
  );

  // Cho phép trigger từ popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'TRIGGER_CAPTURE') {
      triggerCapture();
      sendResponse({ ok: true });
    }
  });
})();
