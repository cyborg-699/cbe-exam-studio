import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
export const STORAGE_DIR = path.join(root, 'storage');
export const IMPORT_DIR = path.join(STORAGE_DIR, 'imports');
const DB_FILE = path.join(STORAGE_DIR, 'db.json');

const emptyDb = () => ({ users: [], requests: [], exams: [], challenges: [], messages: [], imports: [] });
let db = emptyDb();
let writeQueue = Promise.resolve();

export async function initStore() {
  await fs.mkdir(IMPORT_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    db = { ...emptyDb(), ...JSON.parse(raw) };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await persist();
  }
}

async function persist() {
  const snapshot = JSON.stringify(db, null, 2);
  writeQueue = writeQueue.then(() => fs.writeFile(DB_FILE, snapshot, 'utf8'));
  return writeQueue;
}

export function readDb() {
  return db;
}

export async function updateDb(mutator) {
  const result = await mutator(db);
  await persist();
  return result;
}

export function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}
