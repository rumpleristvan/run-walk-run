# Notes for Claude

- UI text is Hungarian; code and comments are English.
- `src/fit/fit.ts` is copied from rumpleristvan/swim-fit-merger; keep fixes in sync between the two repos.
- Calculator model: exact cycle simulation (run first). Solvers must agree with `finish()` so the displayed time equals the target.
- Never commit personal FIT files (tests/fixtures/personal/ and *.fit are git-ignored).
- Run `npm run typecheck && npm test && npm run build` before pushing; bump the cache name in public/sw.js for UI releases.
