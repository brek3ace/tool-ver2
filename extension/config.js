export const DEFAULT_CONFIG = {
  apiUrl: 'http://localhost:3000/upload',
  saveLocally: true,
  uploadToApi: true,
  downloadFolder: 'site-captures',
  maxAssets: 150,
  maxAssetBytes: 10 * 1024 * 1024, // 10 MB per asset
  fetchTimeoutMs: 8000
};

export async function getConfig() {
  const stored = await chrome.storage.sync.get(DEFAULT_CONFIG);
  return { ...DEFAULT_CONFIG, ...stored };
}
