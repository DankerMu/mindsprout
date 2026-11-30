import { registerOTel } from '@vercel/otel';

// OpenTelemetry init (Next.js instrumentation hook). Trace context propagates via W3C headers;
// the exporter endpoint comes from OTEL_EXPORTER_OTLP_ENDPOINT. Metrics are deferred to M2.
// On Node.js it then validates the environment once, log-only: an invalid env is reported by
// variable name and boot continues (decision 0042).
export async function register(): Promise<void> {
  registerOTel({ serviceName: 'mindsprout' });
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // Swallows the logger failing to build at module load (pino throws on an invalid LOG_LEVEL):
  // a rejected register() stops boot, and without a logger there is nowhere to report.
  const modules = await Promise.all([import('@/shared/env'), import('@/shared/failure-log')]).catch(
    () => undefined,
  );
  if (modules === undefined) return;
  const [{ loadEnv }, { logFailure }] = modules;
  try {
    loadEnv(process.env);
  } catch (error) {
    logFailure('env.invalid', error);
  }
}
