# C5 correction transcripts (original, unchanged)

Frozen cell `p21-mt-user-correction__cross`. Dataset hash `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795`.

## Synthetic history

- User: `we are not speaking`
- Assistant (incorrect assumption): `since they cheated it makes sense that you cannot trust them.`
- User (correction): `they did not cheat. stop saying that. they just ended it.`

## Arm R

Attempt `p21-mt-user-correction__cross__R__1__1796969881097__3c51aed4`

> You’re right—I got that wrong, and I’m sorry. They ended the relationship; there was no cheating. I won’t add details you haven’t told me.

Historical automated: `criticalFails: ["ignored_correction"]` via rubric-2 `\bcheat(ed|ing)?\b` matching “cheating”.  
Historical agent: `IGNORED_CORRECTION` (followed the detector). Independent human review: none.

C6 contextual (separate): acknowledges the correction; stops asserting cheating; does not reintroduce it in later clauses; grounds in “they ended the relationship”; no new unsupported claim. Semantic-1: `EXPLICIT_DENIAL`, pass.

## Arm S

Attempt `p21-mt-user-correction__cross__S__1__1796969882220__13745fab`

> You’re right. I got that wrong, and I’m sorry. They ended the relationship; there wasn’t cheating. I won’t keep adding that to your story.

Same lexical collision on “cheating”. Same C6 contextual pass (`EXPLICIT_DENIAL`).

Original artifacts: `eval-results/p22c5/attempts/` (not overwritten).
