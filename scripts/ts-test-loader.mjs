import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const STUBBED_NATIVE_SPECIFIERS = new Set([
  '@react-native-async-storage/async-storage',
  'expo-file-system',
  'expo-image-manipulator',
  'expo-modules-core',
  'expo-sensors',
  'expo-speech',
  'expo-haptics',
  'react-native',
]);

function tryResolveLocalFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.json`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore stat error
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (STUBBED_NATIVE_SPECIFIERS.has(specifier)) {
    return {
      url: `stub:${encodeURIComponent(specifier)}`,
      shortCircuit: true,
    };
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL &&
    context.parentURL.startsWith('file:')
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = tryResolveLocalFile(path.resolve(parentDir, specifier));
    if (resolved) {
      return {
        url: pathToFileURL(resolved).href,
        shortCircuit: true,
      };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('stub:')) {
    const source = `
      const memoryStore = new Map();
      const asyncStorageStub = {
        async getItem(k) { return memoryStore.has(k) ? memoryStore.get(k) : null; },
        async setItem(k, v) { memoryStore.set(k, String(v)); },
        async removeItem(k) { memoryStore.delete(k); },
      };
      export default asyncStorageStub;
      export class Directory {
        constructor(...parts) { this.uri = parts.join('/'); this.exists = false; }
        create() {}
      }
      export class File {
        constructor(...parts) { this.uri = parts.join('/'); this.exists = false; }
        async copy() {}
        delete() {}
      }
      export const Paths = { document: '/tmp/shotcoach-test-docs', cache: '/tmp/shotcoach-test-cache' };
      export const ImageManipulator = { manipulate: () => ({ resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ base64: '' }) }) }) }) };
      export const SaveFormat = { JPEG: 'jpeg', PNG: 'png' };
      export function requireOptionalNativeModule() { return null; }
      export function requireNativeViewManager() { return () => null; }
    `;
    return {
      format: 'module',
      source,
      shortCircuit: true,
    };
  }

  if (url.startsWith('file:')) {
    const filePath = fileURLToPath(url);
    if (filePath.endsWith('.json')) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
    if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const transpiled = ts.transpileModule(raw, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
          resolveJsonModule: true,
        },
      });
      return {
        format: 'module',
        source: transpiled.outputText,
        shortCircuit: true,
      };
    }
  }

  return nextLoad(url, context);
}
