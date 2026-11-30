// Opens an off site backup (.enc) with APP_ENCRYPTION_KEY and writes the
// gzipped SQL to standard output:
//   APP_ENCRYPTION_KEY=... npx tsx scripts/decrypt-backup.ts backup.sql.gz.enc > backup.sql.gz
import { readFile } from "node:fs/promises";
import { decryptBackup } from "../src/lib/server/backup.server";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/decrypt-backup.ts <file.enc> > backup.sql.gz");
  process.exit(1);
}
process.stdout.write(decryptBackup(await readFile(file)));
