# What a bash command of an agent on a server begins with (BASH_ENV, src/memory-order.js): when memory runs out it's stopped
# before the agent that gave it. It says nothing and stops nothing, whatever bash was told (-e, -u, -x, -C).
{ echo 600 >| /proc/self/oom_score_adj; } 2>/dev/null || :
# The person's own BASH_ENV, as bash itself would take it.
{ [ -n "${PYLON_BASH_ENV-}" ] && eval "BASH_ENV=\"$PYLON_BASH_ENV\"" && unset PYLON_BASH_ENV && [ -r "$BASH_ENV" ]; } 2>/dev/null && . "$BASH_ENV" || :
