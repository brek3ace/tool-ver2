const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 3009;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const METADATA_FILE = path.join(UPLOAD_DIR, 'metadata.json');
const QUIZ_FILE = path.join(__dirname, 'quiz.json');
const QUIZZES_FILE = path.join(__dirname, 'quizzes.json');
const INDEX_HTML_FILE = path.join(__dirname, 'index.html');
const QUIZ_HTML_FILE = path.join(__dirname, 'quiz.html');
const QUIZ_DETAIL_HTML_FILE = path.join(__dirname, 'quiz-detail.html');

function readJsonArray(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function loadQuizData() {
  return readJsonArray(QUIZ_FILE);
}

function loadQuizzesMeta() {
  return readJsonArray(QUIZZES_FILE);
}

function resolveQuizFilePath(relativeFile) {
  const resolved = path.resolve(__dirname, String(relativeFile || ''));
  if (!resolved.startsWith(__dirname + path.sep)) {
    throw new Error('Invalid quiz file path');
  }
  return resolved;
}

function pickRandomItems(items, count) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

// Đảm bảo thư mục uploads tồn tại
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readMetadataList() {
  if (!fs.existsSync(METADATA_FILE)) return [];
  try {
    const raw = fs.readFileSync(METADATA_FILE, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendMetadata(entry) {
  const list = readMetadataList();
  list.push(entry);
  fs.writeFileSync(METADATA_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function sanitizeFilename(name) {
  return String(name || 'site.zip')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.zip';
    const base = path.basename(file.originalname, ext);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    cb(null, `${stamp}_${sanitizeFilename(base)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024 // 100 MB
  },
  fileFilter: (_req, file, cb) => {
    const isZip =
      file.mimetype === 'application/zip' ||
      file.mimetype === 'application/x-zip-compressed' ||
      file.originalname.toLowerCase().endsWith('.zip');
    if (!isZip) {
      return cb(new Error('Only .zip files are allowed'));
    }
    cb(null, true);
  }
});

const app = express();

// Cho phép CORS khi test từ extension hoặc trang khác
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.get('/', (_req, res) => {
  res.sendFile(INDEX_HTML_FILE);
});

app.get('/quiz', (_req, res) => {
  res.sendFile(QUIZ_HTML_FILE);
});

app.get('/quiz/:id', (_req, res) => {
  res.sendFile(QUIZ_DETAIL_HTML_FILE);
});

app.get('/api/quizzes', (_req, res) => {
  try {
    const list = loadQuizzesMeta().map((meta) => {
      let count = 0;
      try {
        const items = readJsonArray(resolveQuizFilePath(meta.file));
        count = items.length;
      } catch {
        count = 0;
      }
      return {
        id: meta.id,
        title: meta.title,
        description: meta.description || '',
        image: meta.image || null,
        count
      };
    });
    res.json({ ok: true, total: list.length, quizzes: list });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/quizzes/:id', (req, res) => {
  try {
    const meta = loadQuizzesMeta().find((q) => q.id === req.params.id);
    if (!meta) {
      return res.status(404).json({ ok: false, error: 'Không tìm thấy bộ quiz này.' });
    }
    const items = readJsonArray(resolveQuizFilePath(meta.file));
    res.json({
      ok: true,
      quiz: {
        id: meta.id,
        title: meta.title,
        description: meta.description || '',
        image: meta.image || null,
        count: items.length
      },
      items
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/quiz', (req, res) => {
  try {
    const all = loadQuizData();
    const requested = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, all.length) : Math.min(20, all.length);
    const items = pickRandomItems(all, limit);
    res.json({ ok: true, total: all.length, count: items.length, items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, uploadDir: UPLOAD_DIR });
});

// Danh sách các file đã upload
app.get('/files', (_req, res) => {
  try {
    const entries = fs
      .readdirSync(UPLOAD_DIR)
      .filter((f) => f.endsWith('.zip'))
      .map((filename) => {
        const fullPath = path.join(UPLOAD_DIR, filename);
        const stat = fs.statSync(fullPath);
        return {
          filename,
          size: stat.size,
          createdAt: stat.birthtime.toISOString()
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ count: entries.length, files: entries });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Endpoint chính nhận file .zip
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ ok: false, error: 'Missing file field (expected "file")' });
  }

  const meta = {
    savedAs: req.file.filename,
    originalName: req.file.originalname,
    size: req.file.size,
    url: req.body.url || null,
    title: req.body.title || null,
    capturedAt: req.body.capturedAt || new Date().toISOString(),
    assetCount: req.body.assetCount ? Number(req.body.assetCount) : null,
    failedCount: req.body.failedCount ? Number(req.body.failedCount) : null
  };

  // Ghi nối metadata vào 1 file uploads/metadata.json duy nhất
  appendMetadata(meta);

  console.log(`[UPLOAD] Saved ${req.file.filename} (${(req.file.size / 1024).toFixed(1)} KB) from ${meta.url}`);

  res.status(201).json({
    ok: true,
    message: 'Uploaded and saved successfully',
    data: meta
  });
});

// Error handler cho Multer / validation
app.use((err, _req, res, _next) => {
  console.error('[ERROR]', err.message);
  res.status(400).json({ ok: false, error: err.message });
});

app.listen(PORT, () => {
  console.log(`Upload server listening at http://localhost:${PORT}`);
  console.log(`- GET  http://localhost:${PORT}/`);
  console.log(`- GET  http://localhost:${PORT}/quiz`);
  console.log(`- GET  http://localhost:${PORT}/quiz/:id`);
  console.log(`- GET  http://localhost:${PORT}/api/quizzes`);
  console.log(`- GET  http://localhost:${PORT}/api/quizzes/:id`);
  console.log(`- POST http://localhost:${PORT}/upload`);
  console.log(`- GET  http://localhost:${PORT}/files`);
  console.log(`- GET  http://localhost:${PORT}/health`);
  console.log(`- Saving files to: ${UPLOAD_DIR}`);
});
