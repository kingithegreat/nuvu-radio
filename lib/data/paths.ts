import path from "node:path";
/** Demo-mode data folder (gitignored). On Vercel the only writable place is /tmp. */
export function dataDir(): string {
  if (process.env.NUVU_DATA_DIR) return path.resolve(process.env.NUVU_DATA_DIR);
  return process.env.VERCEL ? "/tmp/nuvu-data" : path.join(process.cwd(), ".data");
}
