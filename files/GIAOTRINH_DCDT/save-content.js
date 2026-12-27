(() => {
    if (window.__giaotrinhCtrlSSaveLoaded) return;
    window.__giaotrinhCtrlSSaveLoaded = true;

    let isSaving = false;
    let toastTimer = null;

    // Thông báo tối giản: nền trắng, chữ đen
    function showToast(message, durationMs = 3000) {
        let el = document.getElementById("__gt-save-toast");
        if (!el) {
            el = document.createElement("div");
            el.id = "__gt-save-toast";
            Object.assign(el.style, {
                position: "fixed",
                left: "16px",
                bottom: "16px",
                zIndex: "2147483647",
                maxWidth: "320px",
                padding: "8px 12px",
                background: "#ffffff",
                color: "#000000",
                border: "1px solid #d4d4d4",
                borderRadius: "4px",
                fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
                fontSize: "13px",
                lineHeight: "1.4",
                pointerEvents: "none",
                whiteSpace: "pre-line",
            });
            document.documentElement.appendChild(el);
        }

        el.textContent = message;
        el.style.display = "block";

        clearTimeout(toastTimer);
        if (durationMs > 0) {
            toastTimer = setTimeout(() => {
                el.style.display = "none";
            }, durationMs);
        }
    }

    function resolveUrl(raw, base = location.href) {
        if (!raw) return null;
        const trimmed = String(raw).trim();
        if (!trimmed || trimmed.startsWith("#") || /^(data|blob|javascript|mailto|tel|about):/i.test(trimmed)) {
            return null;
        }
        try {
            const u = new URL(trimmed, base);
            if (u.protocol !== "http:" && u.protocol !== "https:") return null;
            return u.href;
        } catch {
            return null;
        }
    }

    function sanitizeSegment(str, fallback = "file") {
        const clean = String(str || "")
            .replace(/[^a-zA-Z0-9._-]/g, "_")
            .replace(/_+/g, "_")
            .replace(/^_|_$/g, "");
        return clean ? clean.slice(0, 64) : fallback;
    }

    function guessExt(urlStr, fallbackExt) {
        try {
            const pathname = new URL(urlStr).pathname;
            const match = pathname.match(/\.([a-zA-Z0-9]{1,8})$/);
            if (match) return "." + match[1].toLowerCase();
        } catch {
            // ignore
        }
        return fallbackExt || "";
    }

    function createAssetRegistry() {
        const urlToAsset = new Map();
        const counters = { css: 0, js: 0, images: 0, fonts: 0, other: 0 };

        function register(rawUrl, kind = "other") {
            const absUrl = resolveUrl(rawUrl);
            if (!absUrl) return null;
            if (urlToAsset.has(absUrl)) return urlToAsset.get(absUrl).localPath;

            const folder = ["css", "js", "images", "fonts"].includes(kind) ? kind : "other";
            const idx = ++counters[folder];

            let baseName = "asset";
            try {
                const parts = new URL(absUrl).pathname.split("/").filter(Boolean);
                if (parts.length > 0) {
                    baseName = parts[parts.length - 1].replace(/\.[a-zA-Z0-9]{1,8}$/, "");
                }
            } catch {
                // ignore
            }

            const fallbackExt = folder === "css" ? ".css" : folder === "js" ? ".js" : "";
            const ext = guessExt(absUrl, fallbackExt);
            const localPath = `assets/${folder}/${idx}_${sanitizeSegment(baseName, folder)}${ext}`;

            urlToAsset.set(absUrl, { url: absUrl, localPath, kind: folder });
            return localPath;
        }

        return {
            register,
            getAssets: () => Array.from(urlToAsset.values()),
        };
    }

    function rewriteSrcset(srcsetValue, registry, kind = "images") {
        return srcsetValue
            .split(",")
            .map((part) => {
                const trimmed = part.trim();
                if (!trimmed) return part;
                const spaceIdx = trimmed.search(/\s/);
                const rawUrl = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
                const descriptor = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx);
                const localPath = registry.register(rawUrl, kind);
                return localPath ? `${localPath}${descriptor}` : part;
            })
            .join(", ");
    }

    function rewriteCssUrls(cssText, registry) {
        return cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, quote, rawUrl) => {
            const absUrl = resolveUrl(rawUrl);
            if (!absUrl) return full;
            const isFont = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(absUrl);
            const localPath = registry.register(absUrl, isFont ? "fonts" : "images");
            if (!localPath) return full;
            return `url(${quote}${localPath}${quote})`;
        });
    }

    function snapshotPage() {
        const registry = createAssetRegistry();
        const clone = document.documentElement.cloneNode(true);

        const toastEl = clone.querySelector("#__gt-save-toast");
        if (toastEl) toastEl.remove();

        // Rewrite stylesheets & icons; gỡ preload để tránh lỗi đường dẫn gốc khi mở file tĩnh
        clone.querySelectorAll("link[href]").forEach((el) => {
            const rel = (el.getAttribute("rel") || "").toLowerCase();
            const href = el.getAttribute("href");
            if (rel.includes("stylesheet")) {
                const local = registry.register(href, "css");
                if (local) el.setAttribute("href", local);
            } else if (rel.includes("icon")) {
                const local = registry.register(href, "images");
                if (local) el.setAttribute("href", local);
            } else if (rel.includes("preload")) {
                el.remove();
            }
        });

        clone.querySelectorAll("script[src]").forEach((el) => {
            const local = registry.register(el.getAttribute("src"), "js");
            if (local) el.setAttribute("src", local);
        });

        clone.querySelectorAll("img").forEach((el) => {
            const src = el.getAttribute("src");
            if (src) {
                const local = registry.register(src, "images");
                if (local) el.setAttribute("src", local);
            }
            const srcset = el.getAttribute("srcset");
            if (srcset) {
                el.setAttribute("srcset", rewriteSrcset(srcset, registry, "images"));
            }
        });

        clone.querySelectorAll("source").forEach((el) => {
            const src = el.getAttribute("src");
            if (src) {
                const local = registry.register(src, "other");
                if (local) el.setAttribute("src", local);
            }
            const srcset = el.getAttribute("srcset");
            if (srcset) {
                el.setAttribute("srcset", rewriteSrcset(srcset, registry, "images"));
            }
        });

        clone.querySelectorAll("video[poster]").forEach((el) => {
            const local = registry.register(el.getAttribute("poster"), "images");
            if (local) el.setAttribute("poster", local);
        });

        clone.querySelectorAll('[style*="url("]').forEach((el) => {
            const styleVal = el.getAttribute("style");
            if (styleVal) {
                el.setAttribute("style", rewriteCssUrls(styleVal, registry));
            }
        });

        clone.querySelectorAll("style").forEach((el) => {
            if (el.textContent && el.textContent.includes("url(")) {
                el.textContent = rewriteCssUrls(el.textContent, registry);
            }
        });

        const doctype = document.doctype
            ? `<!DOCTYPE ${document.doctype.name}${document.doctype.publicId ? ` PUBLIC "${document.doctype.publicId}"` : ""}${document.doctype.systemId ? ` "${document.doctype.systemId}"` : ""}>\n`
            : "<!DOCTYPE html>\n";

        return {
            url: location.href,
            title: document.title || location.hostname,
            capturedAt: new Date().toISOString(),
            html: doctype + clone.outerHTML,
            assets: registry.getAssets(),
        };
    }

    async function saveToServer() {
        if (isSaving) return;
        isSaving = true;
        showToast("Đang lưu lên máy chủ...", 0);

        try {
            const snapshot = snapshotPage();
            const response = await chrome.runtime.sendMessage({
                type: "SAVE_PAGE_TO_SERVER",
                payload: snapshot,
            });

            if (!response || !response.ok) {
                throw new Error(response?.error || "Không kết nối được background script.");
            }

            if (response.uploaded) {
                showToast(`Đã lưu lên máy chủ: ${response.filename} (${response.sizeKB} KB)`, 4000);
            } else if (response.savedLocally) {
                showToast(`Không lưu được lên máy chủ (${response.uploadError}).\nĐã tự động lưu dự phòng vào Downloads: ${response.filename} (${response.sizeKB} KB)`, 5500);
            } else {
                throw new Error(response.uploadError || "Không thể lưu file.");
            }
        } catch (err) {
            showToast(`Lưu thất bại: ${err.message}`, 4500);
        } finally {
            isSaving = false;
        }
    }

    // Gắn trên window ở capture phase để chạy TRƯỚC listener stopPropagation trong content.js
    window.addEventListener(
        "keydown",
        (e) => {
            const isCtrlS = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s";

            if (!isCtrlS) return;

            e.preventDefault();
            e.stopPropagation();
            saveToServer();
        },
        true,
    );
})();
