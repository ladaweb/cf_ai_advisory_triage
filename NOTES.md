# Notes for the README (to be written)

## Limitations

- **Prompt injection:** pasted advisory text is untrusted and goes to the
  extraction model, and stays in the chat model's context. Instructions hidden in
  it could skew the extracted fields or the chat replies. Code checks catch
  invented package names and version numbers, but not a wrong operator or a
  number used in the wrong place, so a person must compare the ranges with the
  advisory. The model cannot change findings: only the Approve button's agent
  method can.
- **No authentication:** each browser uses a random agent instance name kept in
  localStorage. Anyone who learns the name can use that instance, and approvals
  don't record who approved.
- **Detection of advisory and "what is affected" messages** in chat is
  pattern-based, so unusual phrasings reach the chat model.
