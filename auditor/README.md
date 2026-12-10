# Nuvu Radio auditor (NR-9)

Standalone back-office job that checks **pending** uploads and writes a verdict. It lives in this repo (`nuvu-radio/auditor`), not in Sadie. It can run on kingsPc on a timer (every 15 min or more) or on any box. If it's off, uploads simply wait in the queue and the station keeps playing (A7).

**$0 by design:** `ffmpeg`/`ffprobe` + local Chromaprint `fpcalc` + optional local Ollama. No paid APIs or models.
**AcoustID lookup is OFF** until its terms are verified (plan §3); the fingerprint is computed locally and stored as a hash.
**Never auto-approves:** it only writes a `verdicts` row (`approve` = recommendation, `reject`, `needs-review` + reasons + tags). Track status is changed only by an admin.

## Checks
| Check | Rule |
|---|---|
| Decode | ffprobe + full ffmpeg decode must succeed → otherwise **reject** "Decode failed" |
| Duration | < 20 s **reject**; > 15 min needs-review |
| Silence | integrated loudness ≤ -50 LUFS or ≥ 60% below -50 dB → **reject** "Silent"; a single gap ≥ 10 s → needs-review |
| Loudness | EBU R128 integrated; outside -24..-6 LUFS → needs-review (normalise target -14) |
| Clipping | true peak ≥ -0.1 dBFS → needs-review |
| Fingerprint | local `fpcalc -json` → sha256 + length; missing fpcalc → needs-review |
| Rights | AI-made + free-plan Suno/Udio → **reject** (plan §4) |
| Tags | genre / ai-made / test-audio; spam patterns → needs-review; optional local Ollama (`AUDITOR_OLLAMA_URL` must be localhost) |

## Run
```bash
# Install: sudo apt-get install ffmpeg libchromaprint-tools   (Windows: ffmpeg + chromaprint fpcalc.exe on PATH)
node auditor/src/audit.mjs --dir auditor/.work/fixtures          # folder mode (no DB)
node auditor/src/audit.mjs --mock-db .data/mock-db.json --root .  # demo-mode app DB
node auditor/src/audit.mjs --supabase                              # needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in env
```
Each run prints one JSON line per track (the run log). Tests: `npx vitest run auditor` (`bash auditor/fixtures/make-fixtures.sh` builds the synthetic fixtures).
