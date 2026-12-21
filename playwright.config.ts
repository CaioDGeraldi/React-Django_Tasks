import { rmSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const python =
  process.platform === "win32" ? ".venv\\Scripts\\python" : ".venv/bin/python";
const database = ".e2e.sqlite3";

if (!process.env.TEST_WORKER_INDEX) rmSync(database, { force: true });

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalTeardown: "./e2e/teardown.ts",
  use: {
    baseURL: "http://localhost:8002",
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
  webServer: {
    command: `${python} manage.py migrate -v0 && ${python} manage.py runserver 8002 --noreload`,
    url: "http://localhost:8002/entrar",
    timeout: 60_000,
    reuseExistingServer: false,
    env: { DJANGO_DATABASE: database },
  },
});
