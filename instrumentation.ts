/** Next.js initializes instrumentation before serving Node.js requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startTelemetry } = await import('./lib/observability/bootstrap');
    startTelemetry();
  }
}
