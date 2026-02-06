// ═══════════════════════════════════════════════════════
// LLM - Proveedor OpenAI (compatible / fallback)
// ═══════════════════════════════════════════════════════

import axios from 'axios';
import { LLMProvider } from './provider';
import { LLMRequest, LLMResponse, LLMProviderConfig } from '../types';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'llm-openai' });

export class OpenAIProvider extends LLMProvider {
  readonly name = 'OpenAI';
  private baseUrl: string;
  private apiKey: string;
  private model: string;

  constructor(config: LLMProviderConfig, apiKey: string) {
    super();
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
    this.model = config.model;
  }

  async chat(request: LLMRequest): Promise<LLMResponse> {
    const startTime = Date.now();

    const payload = {
      model: request.model || this.model,
      messages: request.messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      temperature: request.temperature ?? 0.7,
      max_tokens: request.maxTokens ?? 4096,
    };

    try {
      const response = await axios.post(
        `${this.baseUrl}/chat/completions`,
        payload,
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 120000, // 2 min
        },
      );

      const data = response.data;
      const latency = Date.now() - startTime;
      const choice = data.choices?.[0];

      log.info(`OpenAI respuesta OK | modelo=${data.model} | tokens=${data.usage?.total_tokens} | ${latency}ms`);

      return {
        content: choice?.message?.content ?? '',
        model: data.model || this.model,
        tokensUsed: {
          prompt: data.usage?.prompt_tokens ?? 0,
          completion: data.usage?.completion_tokens ?? 0,
          total: data.usage?.total_tokens ?? 0,
        },
        finishReason: choice?.finish_reason ?? 'unknown',
        latency,
        provider: 'openai',
        cached: false,
      };
    } catch (err: any) {
      const latency = Date.now() - startTime;
      const status = err.response?.status;
      const errorMsg = err.response?.data?.error?.message || err.message;

      log.error(`OpenAI error [${status}]: ${errorMsg} | ${latency}ms`);
      throw new Error(`OpenAI API error (${status}): ${errorMsg}`);
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.chat({
        messages: [{ role: 'user', content: 'Say "ok"' }],
        maxTokens: 5,
        temperature: 0,
      });
      return response.content.length > 0;
    } catch {
      return false;
    }
  }
}
