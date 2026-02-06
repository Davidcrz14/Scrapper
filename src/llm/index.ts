// ═══════════════════════════════════════════════════════
// LLM - Factory y exports
// ═══════════════════════════════════════════════════════

import { LLMProvider } from './provider';
import { ZAIProvider } from './zai';
import { OpenAIProvider } from './openai';
import { ContentAnalyzer } from './analyzer';
import { LLMConfigBlock, LLMProviderConfig } from '../types';
import { getLLMApiKey } from '../config/settings';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'llm' });

export { LLMProvider, ZAIProvider, OpenAIProvider, ContentAnalyzer };

/**
 * Crear un proveedor LLM por nombre
 */
export function createLLMProvider(
  providerName: string,
  config: LLMProviderConfig,
  apiKey?: string,
): LLMProvider {
  const key = apiKey || getLLMApiKey(providerName);

  switch (providerName) {
    case 'z-ai':
      log.info(`Inicializando proveedor Z.AI (modelo: ${config.model})`);
      return new ZAIProvider(config, key);

    case 'openai':
      log.info(`Inicializando proveedor OpenAI (modelo: ${config.model})`);
      return new OpenAIProvider(config, key);

    default:
      // Intentar como OpenAI-compatible (muchos providers usan el mismo formato)
      log.info(`Proveedor "${providerName}" no reconocido, usando formato OpenAI-compatible`);
      return new OpenAIProvider(config, key);
  }
}

/**
 * Crear proveedor por defecto según configuración
 */
export function createDefaultProvider(llmConfig: LLMConfigBlock): LLMProvider {
  const providerName = llmConfig.defaultProvider;
  const providerConfig = llmConfig.providers[providerName];

  if (!providerConfig) {
    throw new Error(`Provider "${providerName}" no configurado en llm.providers`);
  }

  return createLLMProvider(providerName, providerConfig);
}
