import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor, type SpanProcessor } from '@opentelemetry/sdk-trace';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

const globalTelemetry = globalThis as typeof globalThis & { manorTelemetry?: NodeSDK };
// Keep real local span contexts even when export is disabled, without sending
// anything to a collector or retaining user data in memory.
const discardProcessor: SpanProcessor = {
  onStart() {}, onEnd() {}, async forceFlush() {}, async shutdown() {},
};

export function startTelemetry(): NodeSDK {
  if (globalTelemetry.manorTelemetry) return globalTelemetry.manorTelemetry;
  const enabled = Boolean(process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim() || process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim());
  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME?.trim() || 'storybook-manor',
    textMapPropagator: new W3CTraceContextPropagator(),
    spanProcessors: enabled ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })] : [discardProcessor],
    metricReaders: [], logRecordProcessors: [],
  });
  sdk.start();
  globalTelemetry.manorTelemetry = sdk;
  return sdk;
}
