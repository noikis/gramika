import { HTTP_STATUS } from '../http-status'
import { ErrorCode } from '@gramota/contracts'
import { CorrectionError, type CorrectionTransport } from '../correction'
import {
  parseOpenRouterAnalysisReply,
  parseOpenRouterReply,
  type OpenRouterHttpReply,
} from './response'
import { Agent, ProxyAgent, request, type Dispatcher } from 'undici'
import type { ServerConfig } from '../config'
import type { AnalysisTransport } from '../insights/types'

const MAX_RESPONSE_BYTES = 1024 * 1024

type DispatcherFactories = {
  direct(): Dispatcher
  proxy(url: string): Dispatcher
}
const dispatchers: DispatcherFactories = {
  direct: () => new Agent(),
  proxy: (url) => new ProxyAgent(url),
}

function createChatTransport(config: ServerConfig, factories: DispatcherFactories) {
  const url = 'https://openrouter.ai/api/v1/chat/completions'
  const dispatcher = config.proxyUrl ? factories.proxy(config.proxyUrl) : factories.direct()
  const headers = {
    authorization: `Bearer ${config.apiKey}`,
    'content-type': 'application/json',
    'X-OpenRouter-Metadata': 'enabled',
  }

  return {
    async send(body: object, signal: AbortSignal): Promise<OpenRouterHttpReply> {
      const response = await request(url, {
        dispatcher,
        method: 'POST',
        signal,
        headers,
        body: JSON.stringify(body),
      })

      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          response.body.destroy()
          return { status: response.statusCode, data: null, bodyError: 'oversize' }
        }
        chunks.push(Buffer.from(chunk))
      }

      try {
        return {
          status: response.statusCode,
          data: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        }
      } catch {
        return { status: response.statusCode, data: null, bodyError: 'malformed' }
      }
    },
    async close() {
      await dispatcher.close()
    },
  }
}

export function createTransport(
  config: ServerConfig,
  factories: DispatcherFactories = dispatchers,
): CorrectionTransport {
  const transport = createChatTransport(config, factories)
  return {
    async send(body, signal, isRejectReasoning = true) {
      const reply = await transport.send(body, signal)
      if (reply.bodyError) {
        throw new CorrectionError(
          reply.bodyError === 'oversize' || reply.status === HTTP_STATUS.OK
            ? ErrorCode.enum.INVALID_RESPONSE
            : ErrorCode.enum.UPSTREAM_ERROR,
        )
      }
      return parseOpenRouterReply(reply, isRejectReasoning)
    },
    close: transport.close,
  }
}

export function createAnalysisTransport(
  config: ServerConfig,
  factories: DispatcherFactories = dispatchers,
): AnalysisTransport {
  const transport = createChatTransport(config, factories)
  return {
    async send(body, signal) {
      return parseOpenRouterAnalysisReply(await transport.send(body, signal))
    },
    close: transport.close,
  }
}
