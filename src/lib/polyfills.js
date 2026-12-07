import { Buffer } from 'buffer';

if (typeof globalThis !== 'undefined') {
  if (!globalThis.Buffer) {
    globalThis.Buffer = Buffer;
  }
  if (!globalThis.global) {
    globalThis.global = globalThis;
  }
  if (!globalThis.process) {
    globalThis.process = {
      env: { NODE_ENV: import.meta.env?.MODE || 'production' }
    };
  }
}

if (typeof window !== 'undefined' && !window.Buffer) {
  window.Buffer = Buffer;
}
