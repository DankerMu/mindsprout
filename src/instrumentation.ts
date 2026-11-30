import { registerOTel } from '@vercel/otel';

// OpenTelemetry init (Next.js instrumentation hook). Trace context propagates via W3C headers;
// the exporter endpoint comes from OTEL_EXPORTER_OTLP_ENDPOINT. Metrics are deferred until a
// deployment target exists (constraints.yaml).
// On Node.js it then validates the environment once, log-only: an invalid env is reported by
// variable name and boot continues (decision 0042).
export async function register(): Promise<void> {
  registerOTel({ serviceName: 'mindsprout' });
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // Swallows a failure to load either module; the reachable case is the logger failing to build
  // (pino throws on an invalid LOG_LEVEL). A rejected register() stops boot, and without the
  // modules there is nowhere to report.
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
