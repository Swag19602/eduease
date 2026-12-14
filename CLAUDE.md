# EduEase prototype: notes for Claude Code

EduEase is a research prototype for the NMIMS REL Poster Symposium (13 January 2027). A teacher sets up an exam from a topic, each student gets a unique paper, an on-device AI invigilator watches the camera, an adaptive viva asks follow-up questions after the written answer, two AI judges mark it, and faculty review the evidence.

- Live site: https://swag19602.github.io/eduease/
- Repo: https://github.com/Swag19602/eduease (branch `main` is production)

## How shipping works

Pushing to `main` runs the GitHub Actions workflow **Test and deploy** (`.github/workflows/pages.yml`):

1. **test:** builds the site, downloads the detection models, runs the full end-to-end suite (`tests/e2e.mjs`) including real-face camera tests.
2. **deploy:** publishes `dist/` to GitHub Pages, only if every test passed.
3. **smoke:** re-runs key tests against the live URL.

The live site updates about 2 to 4 minutes after a push. If a test fails, nothing is deployed and the old site stays up.

### When the owner asks for a change ("change X and ship it")

1. Make the change in `src/`.
2. `npm run build` must succeed.
3. Run the tests locally (see below). Fix anything that fails. Add or update a test when you add a feature.
4. Commit with a clear message and push to `main`.
5. Watch the run: `gh run list --limit 3`, then `gh run watch <id>` (or check the Actions tab). Report the result and the live URL. If it failed, read the log (`gh run view <id> --log-failed`), fix, push again.

## Commands

```
npm install
npm run dev          # local dev server
npm run build        # production build into dist/
npx vite preview --port 4173 --host 127.0.0.1   # serve dist/ for tests (keep running)
npm run test:e2e     # run the tests against http://127.0.0.1:4173/
```

Test options (environment variables):
- `BASE=https://swag19602.github.io/eduease/` tests the live site instead.
- `ONLY=viva` runs only tests whose name contains the text.
- `NO_MODELS=1` skips tests that need the detection models (use where `storage.googleapis.com` is blocked).
- `FACE_VIDEO=/path/one_face.y4m` and `TWO_VIDEO=/path/two_people.y4m` enable the real-face camera tests (CI builds these videos itself; see the workflow).
- `HEADED=1` shows the browser.

Gemini is never called by the tests: `tests/e2e.mjs` intercepts every request to `generativelanguage.googleapis.com` and answers from a mock, so the live-AI code path is tested without a key.

## Golden rules

- **Never commit an API key or secret.** The Gemini key is typed by the user into Settings and stays in that browser's localStorage (`eduease.gemini.key`). The repo is public.
- **Keep the honesty labels.** Offline demo mode and sample data must stay clearly labelled on screen ("Offline demo", "Sample"). Never present sample data or pre-written AI answers as real.
- **The poster and deck describe this app.** The poster ticks these as built: unique paper per student, AI invigilator (face in view, extra person, phone, pastes and typing, 90-second follow-ups, consistency check), Bayesian viva planner, two AI judges, faculty review, "1 to 3 AI follow-ups per answer", "Stop at 85%". If a change removes or alters one of these, tell the owner before shipping.
- **Copy style:** no em dashes or en dashes anywhere in UI text (use commas, colons or full stops). Plain Indian English, ₹ and lakh/crore for money.
- Results live in the browser only (localStorage `eduease.data.v1`). There is no backend.

## Code map

```
src/main.jsx              hash router (#/, #/exams, #/new, #/exam/:id, #/join/:code, #/sit/:id, #/review[/:sessionId|/exam/:id], #/settings)
src/styles.css            design tokens and shared classes (navy #1E2761, amber #E8A33D; Sora, Inter, JetBrains Mono)
src/lib/ai.js             Gemini client (REST generateContent, JSON mode) and the offline demo fallbacks;
                          prompts for: question bank, written-answer assessment, follow-up, reply judging, final judges A and B, connection test
src/lib/planner.js        Bayesian viva planner: Beta belief per concept, K (evidence strength), THRESH, STOP = 0.85, next concept = most uncertain
src/lib/invigilator.js    MediaPipe face + object (phone) detection on the device, event log, self-test
src/lib/store.js          localStorage data, settings, key; useDB() hook; BroadcastChannel sync between tabs
src/lib/seed.js           newExam(), sample exam, labelled sample cohort for the dashboard
src/lib/sample.js         built-in Business Statistics bank and offline follow-ups
src/lib/metrics.js        per-session written/verified scores, flags
src/lib/irt.js            L2 adaptive testing: 2PL IRT fit, ability (EAP), next item by information; cohort calibration
src/lib/learner.js        L6 learner model: mastery map per student across sessions, study plan
src/lib/research.js       pilot study: hypotheses H1 to H5 (weighted kappa, correlations, flag rates, ratings, review time)
src/lib/stats.js          seeded random numbers, kappa, Pearson r, bootstrap
src/lib/forensics.js      shared answers between students (3-gram Jaccard) and style shift between written answer and viva replies
src/lib/impact.js         North Star (verified students per faculty hour), funnel, ROI in ₹, quality and fairness audit
src/lib/credential.js     verified-understanding credential: record in the link plus a SHA-256 fingerprint (tamper-evident, not signed)
src/lib/ml.js             AI-assistance risk model: logistic regression on behavioural features, stratified k-fold CV, AUC, ROC, model card data
src/lib/simlab.js         planner simulator with every parameter exposed; matches the live planner at defaults (tested)
src/lib/talent.js         skill search for employers: TF-IDF cosine over concepts, reviewed sessions only
src/lib/plans.js          business model plans (Section 10 of the project document), roles, usage and gross margin
src/pages/Setup.jsx       exam wizard (topic, generate, review, publish; measures setup time)
src/pages/ExamDetail.jsx  bank editor, join code, QR, start session
src/pages/Join.jsx        code entry, consent, camera check
src/pages/Sit.jsx         written answer, viva state machine (write, assessing, viva, judging, final, done), examiner view, result
src/pages/Review.jsx      faculty dashboard, detail tabs, decision and review timer, CSV export
src/pages/Settings.jsx    Gemini key and model, invigilator self-test, demo toggles, data tools
src/pages/Learners.jsx    #/learners and #/learner/:name, mastery map and study plan
src/pages/Research.jsx    #/research, the pilot study page; sample pilot from addSamplePilot() in seed.js (labelled Sample)
src/components/Calibration.jsx  cohort calibration panel on the exam page
src/pages/Impact.jsx      #/impact, impact, ROI planner and audit
src/pages/Verify.jsx      #/credential/:sessionId issues, #/verify/:record.fingerprint shows and checks
src/pages/Lab.jsx         #/lab (risk model, model card) and #/lab/planner (simulator)
src/pages/Talent.jsx      #/talent, ranked verified learners and a shortlist
src/pages/Workspace.jsx   #/workspace (organisation, usage, roles, DPDP privacy, audit log) and #/pricing
src/pages/Present.jsx     #/present/:n, presenter mode for the symposium
tests/e2e.mjs             end-to-end suite (plain Playwright, no test framework)
```

Common tweaks:
- Adaptive testing: `perStudent` on the exam (2 or 3 makes later questions adaptive); calibration is applied by the teacher on the exam page.
- Viva length or strictness: `planner.js` (`STOP`, `K`, `THRESH`), and `followupsMax` defaults in `seed.js` and `Setup.jsx`.
- Default Gemini models: `MODELS` in `Settings.jsx` and defaults in `store.js`. "Test connection" picks the first model the key can use.
- Detection sensitivity: thresholds in `invigilator.js` (`minDetectionConfidence`, `scoreThreshold`, the hold times in `faceStep`).

## Hosting details

- GitHub Pages, static. `vite.config.js` uses `base: "./"` and routes are hash-based, so any path works.
- The MediaPipe wasm runtime is copied from `node_modules` into `public/mediapipe/` at build time (`scripts/copy-wasm.mjs`). The two `.tflite` models are downloaded into `public/models/` by the workflow; the app falls back to Google's model storage if they are missing.
- The camera needs HTTPS (or localhost).
