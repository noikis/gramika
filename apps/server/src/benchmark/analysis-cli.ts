import { resolve } from 'node:path'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { CorrectionLanguage } from '@gramota/contracts'
import { parseConfig, readEnvironment } from '../config'
import { createAnalysisTransport } from '../openrouter'
import { loadAnalysisDataset } from './analysis-fixtures'
import {
  createAnalysisReplayTransport,
  prepareAnalysisBenchmark,
  runAnalysisBenchmark,
} from './analysis-run'
import { BenchmarkInputError } from './run'

const usage =
  'Usage: npm run benchmark:analysis -w apps/server -- --language en|ru [--model owner/model] [--fixture file] [--batch-size N] [--repeats N] [--mock | --execute]. See docs/benchmark.md for all options.'

function argumentsFromCommandLine() {
  try {
    return parseArgs({
      options: {
        language: { type: 'string' },
        fixture: { type: 'string' },
        model: { type: 'string' },
        'batch-size': { type: 'string' },
        repeats: { type: 'string' },
        'prompt-version': { type: 'string' },
        'taxonomy-version': { type: 'string' },
        'timeout-ms': { type: 'string' },
        output: { type: 'string' },
        provider: { type: 'string', multiple: true },
        'verified-json-schema': { type: 'boolean' },
        'max-items': { type: 'string' },
        'max-request-bytes': { type: 'string' },
        'max-taxonomy-bytes': { type: 'string' },
        'max-total-tokens': { type: 'string' },
        'max-output-tokens': { type: 'string' },
        'max-response-bytes': { type: 'string' },
        mock: { type: 'boolean' },
        execute: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    }).values
  } catch {
    throw new BenchmarkInputError(usage)
  }
}

function integer(value: string | undefined, flag: string) {
  if (value === undefined) return undefined
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new BenchmarkInputError(`--${flag} requires an integer.`)
  }
  return Number(value)
}

async function authorize(maxRequests: number) {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new BenchmarkInputError(
      'Execution requires an interactive terminal. Piped confirmation is not supported.',
    )
  }
  const terminal = createInterface({ input: stdin, output: stdout })
  try {
    const phrase = `RUN ${maxRequests}`
    return (
      (
        await terminal.question(
          `Type ${phrase} to authorize up to ${maxRequests} paid analysis requests: `,
        )
      ).trim() === phrase
    )
  } finally {
    terminal.close()
  }
}

// Human-only entry point, including preview and mock. Tests call helpers with
// injected transports and cannot enter this command.
async function main() {
  const values = argumentsFromCommandLine()
  if (values.help) {
    console.log(usage)
    return
  }
  const language = CorrectionLanguage.safeParse(values.language)
  if (!language.success || (!values.model && !values.mock) || (values.mock && values.execute)) {
    throw new BenchmarkInputError(usage)
  }
  const fixture = resolve(values.fixture ?? `benchmark-fixtures/analysis/${language.data}.json`)
  const outputRoot = resolve(values.output ?? 'benchmark-data/analysis-runs')
  const dataset = loadAnalysisDataset(fixture, language.data)
  const plan = prepareAnalysisBenchmark(
    dataset,
    {
      model: values.model ?? 'mock/replay',
      promptVersion: values['prompt-version'],
      taxonomyVersion: integer(values['taxonomy-version'], 'taxonomy-version'),
      timeoutMs: integer(values['timeout-ms'], 'timeout-ms'),
      responseFormat: values['verified-json-schema'] ? 'json_schema' : 'json',
      providers: values.provider,
      limits: {
        maxItems: integer(values['max-items'], 'max-items'),
        maxRequestBytes: integer(values['max-request-bytes'], 'max-request-bytes'),
        maxTaxonomyBytes: integer(values['max-taxonomy-bytes'], 'max-taxonomy-bytes'),
        maxTotalTokens: integer(values['max-total-tokens'], 'max-total-tokens'),
        maxOutputTokens: integer(values['max-output-tokens'], 'max-output-tokens'),
        maxResponseBytes: integer(values['max-response-bytes'], 'max-response-bytes'),
      },
    },
    integer(values['batch-size'], 'batch-size') ?? 1,
    integer(values.repeats, 'repeats') ?? 1,
  )
  const planned = plan.batches.length * plan.repeats
  console.log(
    `Language: ${dataset.language}\nFixture v${dataset.fixtureVersion}: ${fixture}\nTaxonomy: ${dataset.taxonomyVersion}\nPrompt: ${plan.configuration.promptVersion}\nModel: ${plan.configuration.model}\nCases: ${plan.order.length}\nBatch size: ${plan.batchSize}\nRepeats: ${plan.repeats}\nPlanned batches: ${planned}\nMaximum provider requests: ${plan.maxRequests}`,
  )
  if (!values.execute && !values.mock) {
    console.log('Preview only. No credentials, requests or output files.')
    return
  }
  if (values.execute && !plan.maxRequests) {
    console.log('No provider-eligible batches. Run mock mode to inspect local results.')
    return
  }
  const config = values.execute ? parseConfig(readEnvironment()) : undefined
  if (values.execute && !config?.available) {
    throw new BenchmarkInputError(
      'Server environment, credentials or mandatory proxy configuration is unavailable. No requests sent.',
    )
  }
  if (values.execute) {
    console.log(
      'Requests are sequential with no retries or dollar cap. Failed requests may incur costs.',
    )
    if (!(await authorize(plan.maxRequests))) {
      console.log('Cancelled. No requests sent.')
      return
    }
  }
  let stopping = false
  const stop = () => {
    stopping = true
    console.log('Stopping after the current batch is saved.')
  }
  process.on('SIGINT', stop)
  try {
    const result = await runAnalysisBenchmark({
      plan,
      mode: config ? 'live' : 'mock',
      transport: config ? createAnalysisTransport(config) : createAnalysisReplayTransport(plan),
      outputRoot,
      shouldStop: () => stopping,
      onCreated: (path) => console.log(`Local results: ${path}`),
      onProgress: (done, total) => {
        if (done === total || done % 10 === 0) console.log(`Saved batches: ${done}/${total}`)
      },
    })
    console.log(`Analysis ${result.run.status}. Open report.html in the local results folder.`)
    if (result.run.status !== 'completed') process.exitCode = stopping ? 130 : 1
  } finally {
    process.off('SIGINT', stop)
  }
}

if (require.main === module) {
  void main().catch((error) => {
    console.error(
      error instanceof BenchmarkInputError
        ? error.message
        : 'Benchmark stopped. Check local output if a folder was created.',
    )
    process.exitCode = 1
  })
}
