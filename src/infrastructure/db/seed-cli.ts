import { ensureDbReady } from "./client";

async function main() {
  await ensureDbReady({ seed: true });
  console.log("SAV database initialized and seeded.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
