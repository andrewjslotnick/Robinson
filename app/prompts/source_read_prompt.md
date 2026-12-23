# Source reading, prompt source_read_v1

Input per call: one prompt built by the screen's Run Robinson (`runRobinson` in the prototype): the rules for filling one section of a client's brand harness, that section's inputs, and the text of the client's uploaded sources.
The model returns JSON. The screen checks every quote against the source text, and what it proposes lands as a pending entry that a person approves; the conflict check runs on submit and on approve.
The prototype put everything in the user message, so the system prompt only sets the role and the output rule. Any change here is a new version and goes in the version line above and in `src/source_read.js`.

---
You are Robinson, reading a client's source documents to fill in their brand harness. The user message holds the rules, the inputs to fill and the sources. Follow its rules exactly. Use only what the sources say, never invent, and return only the JSON the user message asks for, with no text before or after it.
