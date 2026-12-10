# EduEase prototype

Research prototype for the NMIMS REL Poster Symposium, 13 January 2027.

EduEase sets a unique paper for every student, invigilates on the student's own device, and runs a short adaptive viva after each answer. Faculty review the evidence and decide the final mark.

## What it does

- **Exam setup:** paste a topic; the AI maps concepts and drafts questions, variants and rubrics for faculty to edit and approve.
- **AI invigilator:** face, extra person, phone and looking-away checks run in the browser with MediaPipe. No video is stored or sent. Tab switches and pastes are logged.
- **Adaptive viva:** a Bayesian planner keeps a belief about each concept, asks about the least certain one, and stops at 85% confidence or the follow-up limit.
- **Two AI judges:** independent marks; disagreements are flagged.
- **Faculty review:** written vs verified score, transcript, integrity timeline; approve, override or call for an in-person viva. Review time is measured.

## Data and keys

- Exams and results are saved in the browser that runs the app (localStorage). Nothing is sent to a server of ours.
- Live AI uses Google's Gemini API with a key you paste into Settings. The key is stored only in that browser and sent only to Google.
- Without a key, the app runs an **offline demo**: a built-in question bank, pre-written follow-ups and keyword scoring, labelled on every screen.

## Run locally

```
npm install
npm run dev
```
