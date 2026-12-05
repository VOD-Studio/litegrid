# 0001: Dedicated rectification model inside an extensible Form shell

We build v1 as a dedicated rectification model (`Form` → `Issue` → `Rectification`) rather than a generic dynamic form builder (EAV / arbitrary question types), while keeping `Form` as a typed top-level shell and separating `Issue` from `Rectification`. This delivers first-class mobile photo-pair workflows, per-person progress tracking, and structured ZIP exports without v1 over-engineering, while preserving clean seams to add new form kinds or per-form custom fields later.

## Considered Options

- **Generic dynamic form engine in v1** — Rejected because arbitrary question-schema and conditional-visibility engines add heavy complexity while making ad-hoc per-person issue additions, progress calculation, and original-vs-rectified photo pairing awkward.
- **Dedicated rectification model with extensible boundaries (chosen)** — Fast, strongly typed v1 core with explicit extension points at the `Form` kind and `Rectification` payload boundaries.
