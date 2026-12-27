const express = require('express');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const JavaScriptObfuscator = require('javascript-obfuscator');

const PORT = process.env.PORT || 4000;
const app = express();

app.use(express.json({ limit: '5mb' }));

// MV3-safe obfuscation presets (never enable eval / selfDefending / renameGlobals)
function getObfuscatorOptions(preset) {
  const base = {
    target: 'browser',
    compact: true,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    selfDefending: false,
    disableConsoleOutput: false,
    debugProtection: false,
    stringArray: true,
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayThreshold: 0.75,
    ignoreImports: true
  };

  if (preset === 'medium') {
    return {
      ...base,
      stringArrayEncoding: ['base64'],
      splitStrings: true,
      splitStringsChunkLength: 10,
      controlFlowFlattening: true,
      controlFlowFlatteningThreshold: 0.35
    };
  }

  if (preset === 'strong') {
    return {
      ...base,
      stringArrayEncoding: ['rc4'],
      stringArrayThreshold: 0.9,
      splitStrings: true,
      splitStringsChunkLength: 8,
      controlFlowFlattening: true,
      controlFlowFlatteningThreshold: 0.6,
      deadCodeInjection: true,
      deadCodeInjectionThreshold: 0.2,
      numbersToExpressions: true
    };
  }

  // default: 'light' (safest & fastest for MV3 and large data files)
  return {
    ...base,
    stringArrayEncoding: [],
    controlFlowFlattening: false,
    deadCodeInjection: false
  };
}

function collectFilesRecursively(rootDir, currentDir = rootDir, result = []) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursively(rootDir, fullPath, result);
    } else if (entry.isFile()) {
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const stat = fs.statSync(fullPath);
      result.push({
        relPath,
        size: stat.size,
        isJs: entry.name.toLowerCase().endsWith('.js')
      });
    }
  }
  return result;
}

function isSubPath(parent, candidate) {
  const rel = path.relative(parent, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function copyDirectory(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function openWindowsFolderPicker(initialDir = '') {
  return new Promise((resolve, reject) => {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dialog.Description = "Chọn thư mục Chrome Extension cần obfuscate"',
      '$dialog.ShowNewFolderButton = $false',
      initialDir && fs.existsSync(initialDir)
        ? `$dialog.SelectedPath = '${initialDir.replace(/'/g, "''")}'`
        : '',
      '$result = $dialog.ShowDialog()',
      'if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Write-Output $dialog.SelectedPath }'
    ]
      .filter(Boolean)
      .join('; ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: false, timeout: 120000 },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(stdout.trim());
      }
    );
  });
}

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.post('/api/pick-folder', async (req, res) => {
  try {
    const initialDir = typeof req.body?.initialDir === 'string' ? req.body.initialDir : '';
    const selected = await openWindowsFolderPicker(initialDir);
    if (!selected) {
      return res.json({ ok: true, cancelled: true, path: '' });
    }
    res.json({ ok: true, cancelled: false, path: selected });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/scan', (req, res) => {
  try {
    const sourceDir = path.resolve(String(req.body?.sourceDir || '').trim());
    if (!req.body?.sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      return res.status(400).json({ ok: false, error: 'Thư mục không tồn tại hoặc không hợp lệ.' });
    }

    const manifestPath = path.join(sourceDir, 'manifest.json');
    let manifest = null;
    if (fs.existsSync(manifestPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        manifest = {
          name: raw.name || path.basename(sourceDir),
          version: raw.version || '',
          manifest_version: raw.manifest_version || null
        };
      } catch {
        manifest = null;
      }
    }

    const allFiles = collectFilesRecursively(sourceDir);
    const jsFiles = allFiles.filter((f) => f.isJs).sort((a, b) => a.relPath.localeCompare(b.relPath));
    const defaultOutputDir = path.join(path.dirname(sourceDir), `OBF${path.basename(sourceDir)}`);

    res.json({
      ok: true,
      sourceDir,
      defaultOutputDir,
      hasManifest: Boolean(manifest),
      manifest,
      totalFiles: allFiles.length,
      jsFiles
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/obfuscate', (req, res) => {
  try {
    const rawSource = String(req.body?.sourceDir || '').trim();
    const rawOutput = String(req.body?.outputDir || '').trim();
    const preset = String(req.body?.preset || 'light');
    const selectedFiles = Array.isArray(req.body?.files) ? req.body.files.map(String) : [];

    if (!rawSource) {
      return res.status(400).json({ ok: false, error: 'Vui lòng chọn thư mục extension nguồn.' });
    }

    const sourceDir = path.resolve(rawSource);
    if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      return res.status(400).json({ ok: false, error: 'Thư mục nguồn không tồn tại.' });
    }

    const outputDir = rawOutput
      ? path.resolve(rawOutput)
      : path.join(path.dirname(sourceDir), `OBF${path.basename(sourceDir)}`);

    if (sourceDir.toLowerCase() === outputDir.toLowerCase()) {
      return res.status(400).json({
        ok: false,
        error: 'Thư mục output không được trùng với thư mục nguồn (để bảo vệ code gốc).'
      });
    }

    if (isSubPath(sourceDir, outputDir)) {
      return res.status(400).json({
        ok: false,
        error: 'Thư mục output không nên nằm bên trong thư mục nguồn.'
      });
    }

    // Xóa output cũ nếu đã tồn tại để đảm bảo bản build sạch
    if (fs.existsSync(outputDir)) {
      fs.rmSync(outputDir, { recursive: true, force: true });
    }

    // Copy toàn bộ file gốc sang outputDir
    copyDirectory(sourceDir, outputDir);

    const options = getObfuscatorOptions(preset);
    const results = [];
    let successCount = 0;
    let errorCount = 0;

    for (const relPath of selectedFiles) {
      const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const targetPath = path.resolve(outputDir, normalizedRel);
      if (!targetPath.startsWith(outputDir + path.sep) || !fs.existsSync(targetPath)) {
        results.push({ relPath: normalizedRel, status: 'skipped', reason: 'Không tìm thấy file' });
        continue;
      }

      try {
        const code = fs.readFileSync(targetPath, 'utf8');
        const originalBytes = Buffer.byteLength(code, 'utf8');
        const obfuscated = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();
        const obfuscatedBytes = Buffer.byteLength(obfuscated, 'utf8');

        fs.writeFileSync(targetPath, obfuscated, 'utf8');
        successCount++;
        results.push({
          relPath: normalizedRel,
          status: 'ok',
          originalBytes,
          obfuscatedBytes
        });
      } catch (err) {
        errorCount++;
        results.push({
          relPath: normalizedRel,
          status: 'error',
          reason: err.message
        });
      }
    }

    res.json({
      ok: true,
      sourceDir,
      outputDir,
      preset,
      successCount,
      errorCount,
      results
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/open-folder', (req, res) => {
  const folder = path.resolve(String(req.body?.folder || '').trim());
  if (!req.body?.folder || !fs.existsSync(folder)) {
    return res.status(400).json({ ok: false, error: 'Thư mục không tồn tại.' });
  }
  execFile('explorer.exe', [folder], (err) => {
    if (err) {
      // explorer.exe often exits with code 1 even on success on Windows
      return res.json({ ok: true });
    }
    res.json({ ok: true });
  });
});

app.listen(PORT, () => {
  console.log(`Extension Obfuscator UI listening at http://localhost:${PORT}`);
});
