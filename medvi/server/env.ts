// Loads .env for local runs. Imported first, so modules that read process.env at load time see it.
try {
  process.loadEnvFile();
} catch {
  // No .env file: the host provides the environment.
}
