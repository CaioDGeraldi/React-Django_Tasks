import { rmSync } from "node:fs";

export default function removeTestDatabase() {
  rmSync(".e2e.sqlite3", { force: true });
}
