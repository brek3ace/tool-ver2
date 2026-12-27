import { ZipBuilder, uint8ToBase64 } from "./lib/zip.js";

const API_UPLOAD_URL = "http://localhost:3000/upload";
const BACKUP_DOWNLOAD_FOLDER = "site-captures";
const MAX_ASSETS = 150;
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;
const UPLOAD_TIMEOUT_MS = 10000;

chrome.action.onClicked.addListener((tab) => {
    chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
    });
});

function sanitizeName(str, fallback = "site") {
    const clean = String(str || "")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "");
    return clean ? clean.slice(0, 60) : fallback;
}

function buildZipFilename(urlStr) {
    let host = "page";
    try {
        host = new URL(urlStr).hostname || "page";
    } catch {
        // ignore
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    return `${sanitizeName(host)}_${stamp}.zip`;
}

function resolveRelativeUrl(raw, baseUrl) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (!trimmed || trimmed.startsWith("#") || /^(data|blob|javascript|about):/i.test(trimmed)) {
        return null;
    }
    try {
        const u = new URL(trimmed, baseUrl);
        if (u.protocol !== "http:" && u.protocol !== "https:") return null;
        return u.href;
    } catch {
        return null;
    }
}

function guessExt(urlStr, fallback = "") {
    try {
        const match = new URL(urlStr).pathname.match(/\.([a-zA-Z0-9]{1,8})$/);
        if (match) return "." + match[1].toLowerCase();
    } catch {
        // ignore
    }
    return fallback;
}

async function fetchBinaryAsset(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, {
            method: "GET",
            signal: controller.signal,
            credentials: "omit",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const contentLength = Number(res.headers.get("content-length") || "0");
        if (contentLength > MAX_ASSET_BYTES) {
            throw new Error(`Asset too large (${contentLength} bytes)`);
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_ASSET_BYTES) {
            throw new Error(`Asset too large (${buf.byteLength} bytes)`);
        }
        return {
            bytes: new Uint8Array(buf),
            contentType: res.headers.get("content-type") || "",
        };
    } finally {
        clearTimeout(timer);
    }
}

async function handleSavePageToServer(payload) {
    const zip = new ZipBuilder();
    const filename = buildZipFilename(payload.url);

    const fetchedUrls = new Set();
    const failedAssets = [];
    const subAssetsQueue = [];
    let subCounter = 0;

    for (const asset of (payload.assets || []).slice(0, MAX_ASSETS)) {
        if (fetchedUrls.has(asset.url)) continue;
        fetchedUrls.add(asset.url);

        try {
            const { bytes, contentType } = await fetchBinaryAsset(asset.url);
            if (asset.kind === "css" || contentType.includes("text/css")) {
                const cssText = new TextDecoder("utf-8").decode(bytes);
                const rewrittenCss = cssText.replace(
                    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
                    (full, quote, rawRef) => {
                        const absRef = resolveRelativeUrl(rawRef, asset.url);
                        if (!absRef || fetchedUrls.has(absRef)) return full;
                        if (fetchedUrls.size + subAssetsQueue.length >= MAX_ASSETS) return full;
                        const isFont = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(absRef);
                        const subFolder = isFont ? "fonts" : "images";
                        const ext = guessExt(absRef, "");
                        const localPath = `assets/${subFolder}/css_${++subCounter}${ext}`;
                        subAssetsQueue.push({ url: absRef, localPath });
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

    for (const sub of subAssetsQueue) {
        if (fetchedUrls.has(sub.url)) continue;
        fetchedUrls.add(sub.url);
        try {
            const { bytes } = await fetchBinaryAsset(sub.url);
            zip.addBytes(sub.localPath, bytes);
        } catch (err) {
            failedAssets.push({ url: sub.url, localPath: sub.localPath, reason: err.message });
        }
    }

    const assetCount = fetchedUrls.size - failedAssets.length;
    zip.addText("index.html", payload.html);
    zip.addText(
        "metadata.json",
        JSON.stringify(
            {
                url: payload.url,
                title: payload.title,
                capturedAt: payload.capturedAt,
                assetCount,
                failedCount: failedAssets.length,
                failedAssets,
            },
            null,
            2
        )
    );

    const zipBytes = zip.build();
    const sizeKB = (zipBytes.length / 1024).toFixed(1);
    let uploaded = false;
    let savedLocally = false;
    let uploadError = null;
    let downloadError = null;

    // 1. Thử upload lên server trước
    const uploadController = new AbortController();
    const uploadTimer = setTimeout(() => uploadController.abort(), UPLOAD_TIMEOUT_MS);
    try {
        const formData = new FormData();
        formData.append("file", new Blob([zipBytes], { type: "application/zip" }), filename);
        formData.append("url", payload.url);
        formData.append("title", payload.title);
        formData.append("capturedAt", payload.capturedAt);
        formData.append("assetCount", String(assetCount));
        formData.append("failedCount", String(failedAssets.length));

        const res = await fetch(API_UPLOAD_URL, {
            method: "POST",
            body: formData,
            signal: uploadController.signal,
        });
        if (!res.ok) {
            const text = await res.text().catch(() => "");
            throw new Error(`HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ""}`);
        }
        uploaded = true;
    } catch (err) {
        uploadError = err.name === "AbortError" ? `Hết thời gian chờ (${UPLOAD_TIMEOUT_MS / 1000}s)` : err.message;
    } finally {
        clearTimeout(uploadTimer);
    }

    // 2. Phương án backup: nếu không lưu được lên server thì tự động tải file ZIP về Downloads
    if (!uploaded) {
        try {
            const base64 = uint8ToBase64(zipBytes);
            const dataUrl = `data:application/zip;base64,${base64}`;
            await chrome.downloads.download({
                url: dataUrl,
                filename: `${BACKUP_DOWNLOAD_FOLDER}/${filename}`,
                saveAs: false,
                conflictAction: "uniquify",
            });
            savedLocally = true;
        } catch (err) {
            downloadError = err.message;
        }
    }

    if (!uploaded && !savedLocally) {
        throw new Error(`Upload lỗi (${uploadError}) | Backup lỗi (${downloadError})`);
    }

    return {
        ok: true,
        filename,
        sizeKB,
        assetCount,
        failedCount: failedAssets.length,
        uploaded,
        savedLocally,
        uploadError,
    };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SAVE_PAGE_TO_SERVER") {
        handleSavePageToServer(message.payload)
            .then((res) => sendResponse(res))
            .catch((err) => sendResponse({ ok: false, error: err.message }));
        return true;
    }
});
