// Legger den ferdige kjernen der app/core.js finner den.
import { copyFileSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
copyFileSync(path.join(process.env.CARGO_TARGET_DIR || path.join(root, 'target'), 'wasm32-unknown-unknown/release/nattugle.wasm'), path.join(root, 'app/core.wasm'));
