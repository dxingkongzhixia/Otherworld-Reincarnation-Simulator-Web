import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKSPACE_TMP = process.env.ISEKAI_DEPS_ROOT || path.resolve(ROOT, '..', '_tmp');
export const TMP_ROOT = WORKSPACE_TMP;
export const E2E_DEPS = process.env.E2E_DEPS || path.join(WORKSPACE_TMP, 'e2e');
export const SQL_DEPS = process.env.STORE_DEPS || path.join(WORKSPACE_TMP, 'sqlite-wasm-validation');
export const STORE_DEPS = SQL_DEPS;
export const API_LIBS = process.env.API_LIBS || path.join(WORKSPACE_TMP, 'api-v1', 'pylibs');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export const CHROME = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate)) || CHROME_CANDIDATES[0];
