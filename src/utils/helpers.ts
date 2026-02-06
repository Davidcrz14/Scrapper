// ═══════════════════════════════════════════════════════
// Utilidades compartidas
// ═══════════════════════════════════════════════════════

import * as crypto from 'crypto';

/**
 * Genera hash SHA-256 de un string (para claves de caché)
 */
export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Sleep async
 */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Timestamp actual en ms
 */
export function now(): number {
  return Date.now();
}

/**
 * Reintentar una función async con backoff exponencial
 */
export async function retry<T>(
  fn: () => Promise<T>,
  maxRetries: number,
  baseDelay: number,
  label = 'operation',
): Promise<T> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));

      if (attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 500;
        console.warn(`[retry] ${label} intento ${attempt + 1}/${maxRetries} falló. Reintentando en ${Math.round(delay)}ms...`);
        await sleep(delay);
      }
    }
  }

  throw lastError ?? new Error(`[retry] ${label} falló después de ${maxRetries} intentos`);
}

/**
 * Truncar texto a N caracteres con elipsis
 */
export function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + '...';
}

/**
 * Dividir texto en chunks de ~maxChars respetando límites de párrafos
 */
export function chunkText(text: string, maxChars = 3000): string[] {
  if (text.length <= maxChars) return [text];

  const paragraphs = text.split(/\n\n+/);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if ((current + '\n\n' + para).length > maxChars && current.length > 0) {
      chunks.push(current.trim());
      current = para;
    } else {
      current = current ? current + '\n\n' + para : para;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  // Si algún chunk sigue siendo muy grande, cortarlo forzosamente
  const result: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length > maxChars) {
      for (let i = 0; i < chunk.length; i += maxChars) {
        result.push(chunk.slice(i, i + maxChars));
      }
    } else {
      result.push(chunk);
    }
  }

  return result;
}

/**
 * Extraer dominio de una URL
 */
export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/**
 * Formatear bytes a human-readable
 */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let size = bytes;
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024;
    i++;
  }
  return `${size.toFixed(1)} ${units[i]}`;
}

/**
 * Sanitizar string para uso como nombre de archivo
 */
export function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 200);
}
