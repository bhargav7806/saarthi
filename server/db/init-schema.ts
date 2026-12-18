import { initPostgres } from "./postgres";

async function main() {
  const ok = await initPostgres();
  if (!ok) {
    console.error(
      "Could not connect to PostgreSQL. Check DATABASE_URL in .env and ensure PostgreSQL is running."
    );
    process.exit(1);
  }
  console.log("PostgreSQL schema initialized successfully.");
  process.exit(0);
}

void main();
