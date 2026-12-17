import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const app = await buildApp(config);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal}: cerrando`);
    await app.close();
    process.exit(0);
  });
}

await app.listen({ host: config.API_HOST, port: config.API_PORT });
