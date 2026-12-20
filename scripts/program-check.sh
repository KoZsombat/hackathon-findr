#!/bin/sh
# Check docs/program.md rows: ready specs with ACCEPT, no same-wave path overlap.
# usage: sh program-check.sh [program-file]
# Silent exit 0 when clean; exit 1 with a named error otherwise.
set -eu

MAP=${1:-docs/program.md}
if [ ! -f "$MAP" ]; then
  if [ "$#" -gt 0 ]; then
    printf 'program-check: no such file: %s\n' "$MAP" >&2
    exit 1
  fi
  exit 0
fi

awk -v map="$MAP" '
  function trim(s) { gsub(/^[[:space:]]+|[[:space:]]+$/, "", s); return s }
  function is_sep(s) { return s ~ /^:?-+:?$/ }
  function norm(p) {
    sub(/^\.\//, "", p)
    sub(/\/+$/, "", p)
    return p
  }
  function overlap(a, b) {
    if (a == "" || b == "") return 0
    if (a == "." || b == ".") return 1
    return a == b || index(a, b "/") == 1 || index(b, a "/") == 1
  }
  function err(msg) {
    printf "program-check: %s: %s\n", map, msg > "/dev/stderr"
    bad = 1
  }
  function split_cols(line, c,    n) {
    n = split(line, c, "|")
    first = 2
    last = n
    if (line ~ /\|$/) last = n - 1
    cols = last - first + 1
    return cols
  }
  function check_spec(feature, spec,    r, sl, ready, accept) {
    r = (getline sl < spec)
    if (r < 0) {
      err(feature " spec missing: " spec)
      return
    }
    ready = 0
    accept = 0
    while (r > 0) {
      sub(/\r$/, "", sl)
      if (sl ~ /^Status: (ready|done)$/) ready = 1
      if (sl ~ /^ACCEPT:/) accept = 1
      r = (getline sl < spec)
    }
    close(spec)
    if (!ready) err(feature " spec is not ready or done: " spec)
    if (!accept) err(feature " spec has no ACCEPT line: " spec)
  }
  {
    line = $0
    sub(/\r$/, "", line)
    sub(/^[[:space:]]+/, "", line)
    sub(/[[:space:]]+$/, "", line)

    if (line !~ /^\|/) {
      if (state == 1) state = 2
      next
    }

    if (state == 0) {
      cols = split_cols(line, c)
      if (cols != 5 || trim(c[2]) != "feature" || trim(c[3]) != "spec" ||
          trim(c[4]) != "wave" || trim(c[5]) != "owned paths" ||
          trim(c[6]) != "status") {
        err("header must be | feature | spec | wave | owned paths | status |")
        fatal = 1
        exit 1
      }
      state = 1
      next
    }

    if (state == 2) next

    cols = split_cols(line, c)
    if (cols != 5) {
      err("line " NR " needs feature, spec, wave, owned paths and status")
      next
    }
    for (i = 2; i <= 6; i++) c[i] = trim(c[i])
    sep = 1
    for (i = 2; i <= 6; i++) if (!is_sep(c[i])) sep = 0
    if (sep) next
    if (c[2] == "" || c[3] == "" || c[4] == "" || c[5] == "" || c[6] == "") {
      err("line " NR " row needs feature, spec, wave, owned paths and status")
      next
    }

    feature = c[2]; spec = c[3]; wave = c[4]; paths = c[5]; status = c[6]

    if (wave !~ /^[0-9]+$/) err(feature " has non-numeric wave " wave)
    if (status !~ /^(queued|running|review|done|blocked|human)$/) {
      err(feature " has unknown status " status)
    }
    if (feature in seen) {
      err("duplicate feature: " feature)
    }
    seen[feature] = 1

    check_spec(feature, spec)

    n = split(paths, parts, ",")
    for (i = 1; i <= n; i++) {
      p = norm(trim(parts[i]))
      if (p == "" || p == "-") continue
      for (j = 1; j <= nrows; j++) {
        if (F[j] == feature) continue
        if (W[j] == wave && overlap(p, P[j])) {
          err("overlap wave " wave ": " feature " and " F[j] " share " p " and " P[j])
        }
      }
      nrows++
      W[nrows] = wave
      F[nrows] = feature
      P[nrows] = p
    }
  }
  END {
    if (fatal) exit 1
    if (state == 0) {
      printf "program-check: %s: missing program table header\n", map > "/dev/stderr"
      exit 1
    }
    exit (bad ? 1 : 0)
  }
' "$MAP"
