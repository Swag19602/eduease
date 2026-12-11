# Research files

`mock_pilot.mjs` generates the **mock** pilot data set and the planner simulation used in the EduEase data set workbook (EduEase_Data_Set.xlsx, in the project's Drive folder).

**Mock data: not collected from real participants.** The rows are simulated, so the planned pilot analysis can be shown before any real data exists. The AI side of each row comes from running the prototype's own viva planner (`src/lib/planner.js`) exactly as the exam page runs it. Everything about the simulated participants (their understanding, answer quality, faculty ratings, review times, feedback) is generated from stated assumptions, so the results say nothing about how EduEase performs with real students.

Reproduce (same seed, same rows):

```
node research/mock_pilot.mjs > mock_pilot.json
```
