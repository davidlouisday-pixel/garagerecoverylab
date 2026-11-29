# Instructions for Claude in this repo

Before writing or editing any guide in `src/content/articles/`, read `VOICE.md` and follow it. It covers Cole Garrison's true first-person facts (never invent others), banned AI tells (no em-dashes, no stock phrases, no shared skeleton), originality requirements and evidence rules.

Run `npm run build` before opening a PR (it runs the schedule check). Then run `node scripts/check-voice.mjs <files you touched>` and fix every ERROR and warning. `npm run voice` checks every guide in strict mode.
