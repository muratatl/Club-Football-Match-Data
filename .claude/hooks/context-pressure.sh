#!/usr/bin/env bash
# UserPromptSubmit hook: when the context passes the limit, asks Claude to
# suggest CLEAR or COMPACT with a handoff note. Never blocks: always exits 0.
# Limit: 200K tokens by default; change it with the CONTEXT_PRESSURE_LIMIT environment variable.

CODE=$(cat <<'PYEOF'
import json, os, sys

NOTE = """Context pressure: this conversation is at about {k}K tokens.
Only if this reply ends at a natural stopping point (a verified unit of work just finished, not mid-task), end it with:
1. **CLEAR** or **COMPACT** + a one-line why.
2. Instructions to the user to run that command (/clear or /compact) and then paste the note back.
3. A handoff note in a code block: goal, what's done, key decisions, what's ruled out, next step, file paths. Write it so a Claude with zero memory of this chat can pick it up cold.
Default to CLEAR (cheaper, and sharper than a long summary) unless something can't be written down (a live reasoning chain, unsaved pasted material).
If this is not a natural stopping point, carry on with the task and do not mention this note."""

def last_total(path):
    size = os.path.getsize(path)
    window = 4 * 1024 * 1024
    while True:
        start = max(0, size - window)
        with open(path, "rb") as f:
            f.seek(start)
            lines = f.read().split(b"\n")
        if start:
            lines = lines[1:]  # first line may be cut in half
        for raw in reversed(lines):
            if b'"usage"' not in raw and b"compact_boundary" not in raw:
                continue
            try:
                rec = json.loads(raw.decode("utf-8"))
            except ValueError:
                continue
            if not isinstance(rec, dict) or rec.get("isSidechain"):
                continue  # subagents have their own context
            if rec.get("subtype") == "compact_boundary":
                return 0  # just compacted: older usage is out of date
            msg = rec.get("message")
            u = msg.get("usage") if isinstance(msg, dict) else None
            if not isinstance(u, dict):
                continue
            total = sum(int(u.get(k) or 0) for k in (
                "input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
            if total:  # locally made error messages carry zeros
                return total
        if not start:
            return 0
        window *= 4

try:
    data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    limit = int(os.environ.get("CONTEXT_PRESSURE_LIMIT") or 200000)
    total = last_total(os.path.expanduser(data["transcript_path"]))
    if total > limit:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "UserPromptSubmit",
            "additionalContext": NOTE.format(k=total // 1000)}}))
except Exception:
    pass
PYEOF
)

for c in python3 python py; do
  if "$c" -c 'import sys; sys.exit(sys.version_info < (3, 6))' </dev/null >/dev/null 2>&1; then
    "$c" -c "$CODE" 2>/dev/null
    break
  fi
done
exit 0
