# monitor-pgrep-self-match

**Applies to:** Monitor tool, background Bash
**What happened:** A Monitor `until pgrep -f "<pattern>"` loop matches its own command line and never ends. Wait on a PID with `kill -0 <pid>`, or grep a log for a final summary line.
**Evidence:** chalharb/archidocs#409
**Proposed home:** Discard, or an upstream note on the harness.
