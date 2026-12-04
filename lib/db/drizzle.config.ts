import { defineConfig } from "drizzle-kit";
import fs from "fs";
import path from "path";

const envFile = path.resolve(__dirname, "..", "..", ".env");
if (!process.env.DATABASE_URL && fs.existsSync(envFile)) process.loadEnvFile(envFile);

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  schema: path.join(__dirname, "src", "schema", "index.ts").replace(/\\/g, "/"),
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
