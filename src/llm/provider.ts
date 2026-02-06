// ═══════════════════════════════════════════════════════
// LLM - Interfaz abstracta de proveedor
// ═══════════════════════════════════════════════════════

import { LLMRequest, LLMResponse } from '../types';

/**
 * Interfaz que todo proveedor LLM debe implementar
 */
export abstract class LLMProvider {
  abstract readonly name: string;

  /**
   * Enviar un prompt y obtener respuesta
   */
  abstract chat(request: LLMRequest): Promise<LLMResponse>;

  /**
   * Verificar que las credenciales son válidas
   */
  abstract healthCheck(): Promise<boolean>;
}
