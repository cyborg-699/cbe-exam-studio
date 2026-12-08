import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import { scanWebsite } from './website-scanner.js';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initStore, readDb, updateDb, STORAGE_DIR, IMPORT_DIR, publicUser } from './store.js';
import { generateExam } from './exam-generator.js';
import { markRanges, gradeScore, GRADING_BANDS } from './grading.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-this-secret';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const publicDir = path.join(root, 'public');
const tokenHash = (value) => createHash('sha256').update(String(value)).digest('hex');
const makeCode = () => `CES-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const idEquals = (a, b) => String(a) === String(b);

app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET === 'development-only-change-this-secret')) {
  throw new Error('Set JWT_SECRET to a random value of at least 32 characters before production deployment.');
}
if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD)) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before production deployment.');
}
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"],
    objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"]
  } }, crossOriginEmbedderPolicy: false
}));
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true, credentials: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false }));
const authRateLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: 'draft-7', legacyHeaders: false });
const requestRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
const scanRateLimit = rateLimit({ windowMs: 60 * 1000, limit: 2, standardHeaders: 'draft-7', legacyHeaders: false });
app.use(express.static(publicDir));

const upload = multer({
  dest: IMPORT_DIR,
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 12) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!allowed.includes(file.mimetype)) return cb(new Error('Upload a PDF, DOCX or TXT file.'));
    cb(null, true);
  }
});

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, handle: user.handle || null }, JWT_SECRET, { expiresIn: '7d' });
}
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Please sign in to continue.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = readDb().users.find((item) => item.id === payload.sub && item.active !== false);
    if (!user) return res.status(401).json({ error: 'Your account is unavailable. Please sign in again.' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
}
function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' });
  next();
}
function requireExaminer(req, res, next) {
  if (!['examiner', 'admin'].includes(req.user?.role)) return res.status(403).json({ error: 'Examiner access is required.' });
  next();
}
function safeRequest(request) {
  const { accessHash, customerEmail, customerPhone, ...safe } = request;
  return { ...safe, customerEmail: customerEmail ? maskEmail(customerEmail) : '', customerPhone: customerPhone ? maskPhone(customerPhone) : '' };
}
function maskEmail(email) {
  const [name, domain] = String(email).split('@');
  return name ? `${name.slice(0, 1)}•••@${domain || ''}` : '';
}
function maskPhone(phone) { const v = String(phone); return v.length > 4 ? `${'•'.repeat(Math.max(0, v.length - 4))}${v.slice(-4)}` : v; }
function customerRequestAuth(request, key) {
  if (!request || !key) return false;
  const expected = Buffer.from(request.accessHash || '', 'hex');
  const actual = Buffer.from(tokenHash(key), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function canViewChallenge(challenge, userId) {
  return challenge.creatorId === userId || challenge.participants?.includes(userId) || challenge.invitedUserId === userId;
}

async function seedAdmin() {
  const email = clean(process.env.ADMIN_EMAIL, 150).toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) {
    if (process.env.NODE_ENV === 'production') console.warn('ADMIN_EMAIL and ADMIN_PASSWORD are not configured. No administrator was seeded.');
    return;
  }
  const exists = readDb().users.some((user) => user.email === email);
  if (exists) return;
  const passwordHash = await bcrypt.hash(password, 12);
  await updateDb((db) => db.users.push({
    id: randomUUID(), name: clean(process.env.ADMIN_NAME, 100) || 'Studio Administrator',
    email, handle: 'admin', passwordHash, role: 'admin', points: 0,
    createdAt: new Date().toISOString(), active: true
  }));
}

app.get('/api/config', (_req, res) => res.json({
  appName: 'CBE Exam Studio', whatsappNumber: process.env.WHATSAPP_NUMBER || '',
  aiConfigured: Boolean(process.env.OPENAI_API_KEY),
  gradingBands: GRADING_BANDS
}));
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'CBE Exam Studio API' }));

// Customer portal: request first, then private request-code + access-key tracking.
app.post('/api/requests', requestRateLimit, async (req, res) => {
  const body = req.body || {};
  const required = ['customerName', 'customerPhone', 'grade', 'subject'];
  for (const field of required) if (!clean(body[field], 180)) return res.status(400).json({ error: `${field} is required.` });
  const accessKey = randomBytes(18).toString('base64url');
  const request = {
    id: randomUUID(), requestCode: makeCode(), accessHash: tokenHash(accessKey),
    customerName: clean(body.customerName, 120), customerEmail: clean(body.customerEmail, 160),
    customerPhone: clean(body.customerPhone, 40), grade: clean(body.grade, 40),
    subject: clean(body.subject, 100), pathway: clean(body.pathway, 80), term: clean(body.term, 30), examType: clean(body.examType, 40),
    difficulty: clean(body.difficulty, 30), numberOfQuestions: Math.min(100, Math.max(1, Number(body.numberOfQuestions) || 20)),
    answerFormat: ['mcq', 'written', 'both'].includes(body.answerFormat) ? body.answerFormat : 'both',
    topics: Array.isArray(body.topics) ? body.topics.map((item) => clean(item, 100)).filter(Boolean).slice(0, 30) : [],
    syllabusCoverage: clean(body.syllabusCoverage, 250), mcqPositions: Array.isArray(body.mcqPositions) ? body.mcqPositions.map(Number).filter(Number.isFinite).slice(0, 100) : [],
    examinerName: clean(body.examinerName, 120), notes: clean(body.notes, 1000),
    status: 'pending_payment', paymentConfirmed: false, accessGranted: false,
    deliveryMode: 'customer-download', examId: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  await updateDb((db) => db.requests.unshift(request));
  res.status(201).json({ requestCode: request.requestCode, accessKey, status: request.status, message: 'Request received. Keep your request code and access key safe.' });
});

app.post('/api/requests/track', (req, res) => {
  const { requestCode, accessKey } = req.body || {};
  const request = readDb().requests.find((item) => item.requestCode === clean(requestCode, 50).toUpperCase());
  if (!customerRequestAuth(request, accessKey)) return res.status(404).json({ error: 'Request not found. Check your request code and access key.' });
  let exam = null;
  if (request.accessGranted && request.status === 'approved' && request.examId) {
    exam = readDb().exams.find((item) => item.id === request.examId) || null;
  }
  const { accessHash, ...safe } = request;
  res.json({ request: safe, exam, accessGranted: Boolean(exam) });
});

// Authentication for examiners and administrator.
app.post('/api/auth/login', authRateLimit, async (req, res) => {
  const email = clean(req.body?.email, 150).toLowerCase();
  const password = String(req.body?.password || '');
  const user = readDb().users.find((item) => item.email === email && item.active !== false);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  res.json({ token: signToken(user), user: publicUser(user) });
});
app.post('/api/auth/register', authRateLimit, async (req, res) => {
  const name = clean(req.body?.name, 100);
  const email = clean(req.body?.email, 150).toLowerCase();
  const handle = clean(req.body?.handle, 32).replace(/^@/, '').toLowerCase();
  const password = String(req.body?.password || '');
  if (!name || !email.includes('@') || !/^[a-z0-9_]{3,32}$/.test(handle) || password.length < 10) {
    return res.status(400).json({ error: 'Enter your name, a valid email, a handle (3–32 letters/numbers/underscores) and a password of at least 10 characters.' });
  }
  if (readDb().users.some((user) => user.email === email || user.handle === handle)) return res.status(409).json({ error: 'That email or examiner handle is already registered.' });
  const user = { id: randomUUID(), name, email, handle, passwordHash: await bcrypt.hash(password, 12), role: 'examiner', points: 0, wins: 0, losses: 0, active: true, createdAt: new Date().toISOString() };
  await updateDb((db) => db.users.push(user));
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});
app.get('/api/auth/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

// Administrator portal.
app.get('/api/admin/overview', authenticate, requireAdmin, (_req, res) => {
  const db = readDb();
  res.json({
    requests: db.requests.length,
    pendingPayment: db.requests.filter((r) => r.status === 'pending_payment').length,
    pendingApproval: db.requests.filter((r) => r.status === 'ready_for_approval').length,
    approved: db.requests.filter((r) => r.status === 'approved').length,
    exams: db.exams.length,
    examiners: db.users.filter((u) => u.role === 'examiner' && u.active !== false).length,
    challenges: db.challenges.length
  });
});
app.get('/api/admin/requests', authenticate, requireAdmin, (_req, res) => {
  res.json(readDb().requests.map(({ accessHash, ...item }) => item));
});
app.patch('/api/admin/requests/:id', authenticate, requireAdmin, async (req, res) => {
  const result = await updateDb((db) => {
    const request = db.requests.find((item) => item.id === req.params.id);
    if (!request) return null;
    const body = req.body || {};
    if (typeof body.paymentConfirmed === 'boolean') request.paymentConfirmed = body.paymentConfirmed;
    if (['customer-download', 'assisted'].includes(body.deliveryMode)) request.deliveryMode = body.deliveryMode;
    if (typeof body.accessGranted === 'boolean') request.accessGranted = body.accessGranted;
    if (body.status && ['pending_payment', 'ready_for_approval', 'approved', 'rejected', 'completed'].includes(body.status)) request.status = body.status;
    if (body.examId) request.examId = body.examId;
    if (request.status === 'approved' && (!request.paymentConfirmed || !request.examId)) {
      request.status = 'ready_for_approval';
      request.accessGranted = false;
    }
    if (request.status === 'approved') {
      if (!request.paymentConfirmed || !request.examId) { request.status = 'ready_for_approval'; request.accessGranted = false; }
      else if (body.accessGranted === false) request.accessGranted = false;
      else if (request.deliveryMode === 'assisted' && body.accessGranted !== true) request.accessGranted = false;
      else request.accessGranted = true;
    }
    if (request.status !== 'approved') request.accessGranted = false;
    request.updatedAt = new Date().toISOString();
    return { ...safeRequest(request), customerName: request.customerName };
  });
  if (!result) return res.status(404).json({ error: 'Request not found.' });
  res.json({ request: result });
});

app.post('/api/admin/generate', authenticate, requireAdmin, async (req, res) => {
  try {
    const exam = await generateExam(req.body || {}, { apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
    exam.createdBy = req.user.id;
    exam.updatedBy = req.user.id;
    await updateDb((db) => db.exams.unshift(exam));
    res.status(201).json({ exam });
  } catch (error) { res.status(502).json({ error: error.message || 'Could not generate the examination.' }); }
});
app.post('/api/admin/requests/:id/generate', authenticate, requireAdmin, async (req, res) => {
  const request = readDb().requests.find((item) => item.id === req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  try {
    const cfg = { ...request, ...req.body, grade: req.body?.grade || request.grade, subject: req.body?.subject || request.subject };
    const exam = await generateExam(cfg, { apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
    exam.createdBy = req.user.id; exam.updatedBy = req.user.id;
    await updateDb((db) => {
      db.exams.unshift(exam);
      const target = db.requests.find((item) => item.id === req.params.id);
      target.examId = exam.id;
      target.status = target.paymentConfirmed ? 'ready_for_approval' : 'pending_payment';
      target.accessGranted = false;
      target.updatedAt = new Date().toISOString();
    });
    res.status(201).json({ exam, request: readDb().requests.find((item) => item.id === req.params.id) });
  } catch (error) { res.status(502).json({ error: error.message || 'Could not generate the examination.' }); }
});
app.get('/api/admin/exams', authenticate, requireAdmin, (_req, res) => res.json({ exams: readDb().exams }));
app.get('/api/admin/exams/:id', authenticate, requireAdmin, (req, res) => {
  const exam = readDb().exams.find((item) => item.id === req.params.id);
  if (!exam) return res.status(404).json({ error: 'Examination not found.' });
  res.json({ exam });
});
app.put('/api/admin/exams/:id', authenticate, requireAdmin, async (req, res) => {
  const exam = await updateDb((db) => {
    const item = db.exams.find((record) => record.id === req.params.id);
    if (!item) return null;
    const incoming = req.body || {};
    if (typeof incoming.title === 'string') item.title = clean(incoming.title, 180);
    if (typeof incoming.examinerName === 'string') item.examinerName = clean(incoming.examinerName, 120);
    if (Array.isArray(incoming.instructions)) item.instructions = incoming.instructions.map((v) => clean(v, 300)).slice(0, 10);
    if (Array.isArray(incoming.questions)) {
      item.questions = incoming.questions.slice(0, 100).map((q, i) => ({
        id: q.id || randomUUID(), number: i + 1, type: q.type === 'mcq' ? 'mcq' : 'written',
        text: clean(q.text, 1500), options: q.type === 'mcq' ? Object.fromEntries(['A', 'B', 'C', 'D'].map((k) => [k, clean(q.options?.[k], 500)])) : null,
        answer: clean(q.answer, 1200), markingGuide: clean(q.markingGuide, 1600), marks: Math.min(50, Math.max(1, Number(q.marks) || 1)),
        topic: clean(q.topic, 120), difficulty: clean(q.difficulty, 30), learningOutcome: clean(q.learningOutcome, 500)
      }));
      item.numberOfQuestions = item.questions.length;
      item.totalMarks = item.questions.reduce((sum, q) => sum + q.marks, 0);
    }
    item.updatedAt = new Date().toISOString(); item.updatedBy = req.user.id;
    return item;
  });
  if (!exam) return res.status(404).json({ error: 'Examination not found.' });
  res.json({ exam });
});
app.post('/api/admin/exams/:id/duplicate', authenticate, requireAdmin, async (req, res) => {
  const source = readDb().exams.find((item) => item.id === req.params.id);
  if (!source) return res.status(404).json({ error: 'Examination not found.' });
  const copy = structuredClone(source);
  copy.id = randomUUID(); copy.title = `${source.title} — Copy`; copy.createdAt = new Date().toISOString(); copy.updatedAt = copy.createdAt; copy.createdBy = req.user.id;
  copy.questions = copy.questions.map((q) => ({ ...q, id: randomUUID() }));
  await updateDb((db) => db.exams.unshift(copy));
  res.status(201).json({ exam: copy });
});

// File and public-webpage import. The source stays private in the administrator library.
app.post('/api/admin/import/file', authenticate, requireAdmin, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF, DOCX or TXT file.' });
  let extractedText = '';
  try {
    if (req.file.mimetype === 'application/pdf') {
      const parser = new PDFParse({ data: await fs.readFile(req.file.path) });
      try { const result = await parser.getText(); extractedText = result.text || ''; }
      finally { await parser.destroy(); }
    } else if (req.file.mimetype.includes('wordprocessingml')) {
      const result = await mammoth.extractRawText({ path: req.file.path }); extractedText = result.value || '';
    } else extractedText = await fs.readFile(req.file.path, 'utf8');
  } catch { extractedText = ''; }
  const record = { id: randomUUID(), kind: 'file', originalName: clean(req.file.originalname, 180), mimeType: req.file.mimetype, fileName: path.basename(req.file.path), text: extractedText.slice(0, 80000), extractedCharacters: extractedText.length, createdAt: new Date().toISOString(), createdBy: req.user.id };
  await updateDb((db) => db.imports.unshift(record));
  res.status(201).json({ imported: { ...record, text: record.text }, warning: extractedText.trim() ? '' : 'No selectable text was found. This may be an image-only scan; OCR is not included in this starter build.' });
});

app.post('/api/admin/import/url', authenticate, requireAdmin, scanRateLimit, async (req, res) => {
  try {
    const scan = await scanWebsite(clean(req.body?.url, 2000), {
      authorizedHosts: process.env.IMPORT_AUTHORIZED_HOSTS || '',
      maxPages: req.body?.maxPages,
      rightsConfirmed: req.body?.rightsConfirmed === true
    });
    const record = {
      id: randomUUID(), kind: 'website-scan', url: scan.url,
      originalName: scan.originalName, text: scan.text,
      extractedCharacters: scan.extractedCharacters,
      pageCount: scan.pageCount, pdfCount: scan.pdfCount,
      scannedPages: scan.scannedPages, discoveredLinks: scan.discoveredLinks,
      questionCountDetected: scan.questionCountDetected, questions: scan.questions,
      warning: scan.warning, createdAt: new Date().toISOString(), createdBy: req.user.id
    };
    await updateDb((db) => db.imports.unshift(record));
    res.status(201).json({ imported: record, warning: record.warning });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Could not scan this website.' });
  }
});
app.get('/api/admin/imports', authenticate, requireAdmin, (_req, res) => res.json({ imports: readDb().imports.map(({ text, ...item }) => ({ ...item, preview: (text || '').slice(0, 260) })) }));
app.get('/api/admin/imports/:id', authenticate, requireAdmin, (req, res) => {
  const item = readDb().imports.find((record) => record.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Imported source not found.' });
  res.json({ imported: item });
});
app.get('/api/admin/imports/:id/file', authenticate, requireAdmin, async (req, res) => {
  const item = readDb().imports.find((record) => record.id === req.params.id && record.kind === 'file');
  if (!item?.fileName) return res.status(404).json({ error: 'Original file not found.' });
  const filePath = path.join(IMPORT_DIR, path.basename(item.fileName));
  try { await fs.access(filePath); res.download(filePath, item.originalName); }
  catch { res.status(404).json({ error: 'The imported original file is no longer available.' }); }
});
app.post('/api/admin/imports/:id/generate', authenticate, requireAdmin, async (req, res) => {
  const item = readDb().imports.find((record) => record.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Imported source not found.' });
  try {
    const config = { ...(req.body || {}), sourceMaterial: (item.text || '').slice(0, 30000), topics: (req.body?.topics || []).length ? req.body.topics : [clean(item.originalName || 'Imported source', 100)],
      syllabusCoverage: req.body?.syllabusCoverage || `Inspired by ${item.originalName || 'an imported source'}` };
    const exam = await generateExam(config, { apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL });
    exam.createdBy = req.user.id; exam.sourceImportId = item.id;
    await updateDb((db) => db.exams.unshift(exam));
    res.status(201).json({ exam });
  } catch (error) { res.status(502).json({ error: error.message || 'Could not create a draft from this source.' }); }
});

// Examiner championship, groups, submissions, leaderboard and challenge chat.
app.get('/api/championship/leaderboard', (_req, res) => {
  const users = readDb().users.filter((user) => user.role === 'examiner' && user.active !== false)
    .sort((a, b) => (b.points || 0) - (a.points || 0) || (b.wins || 0) - (a.wins || 0))
    .slice(0, 50).map((user, index) => ({ rank: index + 1, name: user.name, handle: user.handle, points: user.points || 0, wins: user.wins || 0, losses: user.losses || 0 }));
  res.json({ leaderboard: users });
});
app.get('/api/championship/challenges', authenticate, requireExaminer, (req, res) => {
  const challenges = readDb().challenges.filter((item) => item.status !== 'hidden' && (item.visibility === 'public' || canViewChallenge(item, req.user.id)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ challenges });
});
app.post('/api/championship/challenges', authenticate, requireExaminer, async (req, res) => {
  const type = req.body?.type === 'group' ? 'group' : '1v1';
  const targetHandle = clean(req.body?.opponentHandle, 32).replace(/^@/, '').toLowerCase();
  const target = targetHandle ? readDb().users.find((u) => u.handle === targetHandle && u.role === 'examiner' && u.active !== false && u.id !== req.user.id) : null;
  if (targetHandle && !target) return res.status(404).json({ error: 'That examiner handle was not found.' });
  const challenge = {
    id: randomUUID(), title: clean(req.body?.title, 120) || (type === 'group' ? 'Team examination challenge' : 'Examiner 1v1 challenge'),
    type, creatorId: req.user.id, creatorName: req.user.name, creatorHandle: req.user.handle,
    invitedUserId: target?.id || null, invitedHandle: target?.handle || null,
    participants: [req.user.id], teams: [
      { name: clean(req.body?.teamOne, 60) || req.user.name, members: [req.user.id] },
      { name: clean(req.body?.teamTwo, 60) || (target ? target.name : 'Challengers'), members: target ? [target.id] : [] }
    ],
    grade: clean(req.body?.grade, 40), subject: clean(req.body?.subject, 100), difficulty: clean(req.body?.difficulty, 30),
    rules: clean(req.body?.rules, 1500), status: 'open', visibility: 'public',
    submissions: [], score: null, winnerTeam: null, createdAt: new Date().toISOString()
  };
  await updateDb((db) => db.challenges.unshift(challenge));
  res.status(201).json({ challenge });
});
app.post('/api/championship/challenges/:id/join', authenticate, requireExaminer, async (req, res) => {
  const result = await updateDb((db) => {
    const challenge = db.challenges.find((item) => item.id === req.params.id);
    if (!challenge || challenge.status !== 'open') return { error: 'This challenge is no longer open.' };
    if (challenge.participants.includes(req.user.id)) return { challenge };
    if (challenge.invitedUserId && challenge.invitedUserId !== req.user.id) return { error: 'This challenge is addressed to another examiner.' };
    if (challenge.type === '1v1' && challenge.participants.length >= 2) return { error: 'This 1v1 challenge already has two participants.' };
    const requestedTeam = Number(req.body?.teamIndex);
    const teamIndex = challenge.type === 'group' && Number.isInteger(requestedTeam) && [0, 1].includes(requestedTeam)
      ? requestedTeam
      : (challenge.type === 'group' ? (challenge.teams[0].members.length <= challenge.teams[1].members.length ? 0 : 1) : 1);
    const selectedTeam = challenge.teams[teamIndex];
    if (!selectedTeam) return { error: 'The selected team is unavailable.' };
    if (selectedTeam.members.length >= 10) return { error: 'That team is full (maximum 10 examiners).'};
    selectedTeam.members.push(req.user.id);
    challenge.participants.push(req.user.id);
    if (challenge.type === '1v1' || (challenge.teams[0].members.length && challenge.teams[1].members.length)) challenge.status = 'active';
    challenge.updatedAt = new Date().toISOString();
    return { challenge };
  });
  if (result.error) return res.status(400).json({ error: result.error });
  res.json(result);
});
app.post('/api/championship/challenges/:id/submit', authenticate, requireExaminer, async (req, res) => {
  const challenge = readDb().challenges.find((item) => item.id === req.params.id);
  if (!challenge || !canViewChallenge(challenge, req.user.id)) return res.status(404).json({ error: 'Challenge not found.' });
  if (challenge.status === 'completed') return res.status(400).json({ error: 'This challenge has already been completed.' });
  const submission = { id: randomUUID(), userId: req.user.id, userName: req.user.name, title: clean(req.body?.title, 180), summary: clean(req.body?.summary, 2000), questions: Math.min(100, Math.max(0, Number(req.body?.questions) || 0)), submittedAt: new Date().toISOString() };
  await updateDb((db) => {
    const target = db.challenges.find((item) => item.id === req.params.id);
    target.submissions.push(submission); target.status = 'submitted';
  });
  res.status(201).json({ submission });
});
app.get('/api/championship/challenges/:id/messages', authenticate, requireExaminer, (req, res) => {
  const challenge = readDb().challenges.find((item) => item.id === req.params.id);
  if (!challenge || !canViewChallenge(challenge, req.user.id)) return res.status(404).json({ error: 'Challenge not found.' });
  res.json({ messages: readDb().messages.filter((m) => m.challengeId === challenge.id).slice(-200) });
});
app.post('/api/championship/challenges/:id/messages', authenticate, requireExaminer, async (req, res) => {
  const challenge = readDb().challenges.find((item) => item.id === req.params.id);
  if (!challenge || !canViewChallenge(challenge, req.user.id)) return res.status(404).json({ error: 'Challenge not found.' });
  const body = clean(req.body?.body, 1200);
  if (!body) return res.status(400).json({ error: 'Enter a message first.' });
  const message = { id: randomUUID(), challengeId: challenge.id, userId: req.user.id, userName: req.user.name, body, createdAt: new Date().toISOString() };
  await updateDb((db) => db.messages.push(message));
  res.status(201).json({ message });
});
app.get('/api/admin/challenges', authenticate, requireAdmin, (_req, res) => res.json({ challenges: readDb().challenges }));
app.patch('/api/admin/challenges/:id/score', authenticate, requireAdmin, async (req, res) => {
  const score = Math.min(100, Math.max(0, Number(req.body?.score) || 0));
  const winnerId = clean(req.body?.winnerId, 80);
  const requestedTeam = Number(req.body?.winnerTeamIndex);
  const result = await updateDb((db) => {
    const challenge = db.challenges.find((item) => item.id === req.params.id);
    if (!challenge) return null;
    let winnerIds = winnerId ? [winnerId] : [];
    if (challenge.type === 'group' && Number.isInteger(requestedTeam) && challenge.teams?.[requestedTeam]) {
      winnerIds = challenge.teams[requestedTeam].members || [];
      challenge.winnerTeam = challenge.teams[requestedTeam].name;
    }
    challenge.score = score; challenge.winnerId = winnerId || null; challenge.status = 'completed'; challenge.judgedAt = new Date().toISOString();
    challenge.winnerIds = winnerIds;
    const award = Math.max(10, Math.round(score));
    winnerIds.forEach((id) => { const winner = db.users.find((u) => u.id === id); if (winner) { winner.points = (winner.points || 0) + award; winner.wins = (winner.wins || 0) + 1; } });
    challenge.participants.filter((id) => !winnerIds.includes(id)).forEach((id) => { const user = db.users.find((u) => u.id === id); if (user) user.losses = (user.losses || 0) + 1; });
    return challenge;
  });
  if (!result) return res.status(404).json({ error: 'Challenge not found.' });
  res.json({ challenge: result });
});

app.get('/api/admin/users', authenticate, requireAdmin, (_req, res) => {
  res.json({ users: readDb().users.map(publicUser) });
});

// General API error handling.
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
  res.status(400).json({ error: error.message || 'Something went wrong.' });
});
app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

await initStore();
await seedAdmin();
app.listen(PORT, '0.0.0.0', () => {
  console.log(`CBE Exam Studio listening on port ${PORT}`);
  console.log(`Storage: ${STORAGE_DIR}`);
});
