#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  echo "usage: sh scripts/check-evidence.sh <ui|data|full>" >&2
  exit 2
fi

tier="$1"
case "$tier" in
  ui | data | full) ;;
  *)
    echo "usage: sh scripts/check-evidence.sh <ui|data|full>" >&2
    exit 2
    ;;
esac

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(dirname "$script_dir")
evidence="${FINDR_EVIDENCE_DIR:-$root/docs/evidence/hackathon-findr}"
failures=0

fail() {
  printf 'FAIL %s\n' "$*" >&2
  failures=$((failures + 1))
}

require_file() {
  path=$1
  minimum=$2
  label=$3
  if [ ! -f "$path" ]; then
    fail "missing $label"
    return
  fi
  size=$(wc -c <"$path" | tr -d ' ')
  if [ "$size" -lt "$minimum" ]; then
    fail "$label is empty or too small ($size bytes, minimum $minimum)"
  fi
}

require_grep() {
  path=$1
  pattern=$2
  label=$3
  if [ -f "$path" ] && ! grep -Eq -- "$pattern" "$path"; then
    fail "$label"
  fi
}

require_no_grep() {
  path=$1
  pattern=$2
  label=$3
  if [ -f "$path" ] && grep -Eq -- "$pattern" "$path"; then
    fail "$label"
  fi
}

require_png() {
  path=$1
  minimum=$2
  label=$3
  require_file "$path" "$minimum" "$label"
  if [ -f "$path" ]; then
    signature=$(od -An -tx1 -N4 "$path" | tr -d ' \n')
    if [ "$signature" != "89504e47" ]; then
      fail "$label is not a valid PNG"
    fi
  fi
}

check_json() {
  mode=$1
  file=$2
  [ -f "$file" ] || return 0
  if ! EVIDENCE_MODE="$mode" EVIDENCE_FILE="$file" bun -e '
    const mode = process.env.EVIDENCE_MODE;
    const file = process.env.EVIDENCE_FILE;
    const fail = (message) => {
      console.error(message);
      process.exit(1);
    };
    let data;
    try {
      data = await Bun.file(file).json();
    } catch (error) {
      fail("invalid JSON: " + (error?.message ?? error));
    }
    const isHttp = (value) => {
      if (typeof value !== "string") return false;
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    };
    const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
    const expectedSources = ["devpost", "mlh", "hackclub", "taikai", "hackathonhub", "university", "search"];
    const validStates = ["ok", "stale", "error", "disabled"];

    if (mode === "flows") {
      if (!data || !Array.isArray(data.steps) || data.steps.length < 30) fail("flows.json must contain at least 30 steps");
      if (!data.steps.every((step) => step && typeof step.action === "string")) fail("flows.json has an invalid step");
      const actions = new Set(data.steps.map((step) => step.action));
      for (const required of ["click", "fill", "wait", "expect", "press", "reducedMotion", "viewport", "expectNoConsoleErrors"]) {
        if (!actions.has(required)) fail("flows.json is missing action " + required);
      }
    }

    if (mode === "source-status") {
      if (typeof data.generatedAt !== "string" || !data.generatedAt) fail("source-status.json missing generatedAt");
      if (typeof data.stale !== "boolean") fail("source-status.json missing stale flag");
      if (!data.counts || !isFiniteNumber(data.counts.online) || data.counts.online <= 0) fail("source-status.json needs online results");
      if (!isFiniteNumber(data.counts.flyout) || data.counts.flyout <= 0) fail("source-status.json needs fly-out results");
      if (!isFiniteNumber(data.counts.confirmed) || data.counts.confirmed <= 0) fail("source-status.json needs confirmed count");
      if (!Array.isArray(data.sources) || data.sources.length !== expectedSources.length) fail("source-status.json needs all 7 sources");
      for (const name of expectedSources) {
        if (!data.sources.some((source) => source.name === name)) fail("source-status.json missing source " + name);
      }
      for (const source of data.sources) {
        if (!source || typeof source.name !== "string") fail("source-status.json has a source without a name");
        if (!validStates.includes(source.state)) fail("source-status.json invalid state for " + source.name);
        if (typeof source.fetchedAt !== "string" || !source.fetchedAt) fail("source-status.json missing fetchedAt for " + source.name);
        if (!Number.isInteger(source.itemCount) || source.itemCount < 0) fail("source-status.json invalid itemCount for " + source.name);
        if (source.state === "error" && (typeof source.error !== "string" || !source.error)) fail("source-status.json error state lacks error text for " + source.name);
        if ((source.state === "ok" || source.state === "stale") && (typeof source.lastSuccessAt !== "string" || !source.lastSuccessAt)) fail("source-status.json ok/stale state lacks lastSuccessAt for " + source.name);
      }
      if (!data.sources.some((source) => source.state === "ok" || source.state === "stale")) fail("source-status.json needs at least one ok or stale source");
      if (!data.search || typeof data.search.state !== "string") fail("source-status.json missing search state");
      if (data.search.disabled && (typeof data.search.note !== "string" || !data.search.note)) fail("source-status.json disabled search lacks honest note");
      if (!data.hungaryState || !Number.isInteger(data.hungaryState.count)) fail("source-status.json missing hungaryState");
      if (data.hungaryState.count !== data.counts.hungary) fail("source-status.json hungaryState count mismatch");
      if (data.hungaryState.empty !== (data.hungaryState.count === 0)) fail("source-status.json hungaryState empty flag mismatch");
      if (data.hungaryState.empty && (typeof data.hungaryState.emptyMessage !== "string" || !data.hungaryState.emptyMessage)) fail("source-status.json hungary empty state lacks honest message");
      if (typeof data.api !== "string") fail("source-status.json missing api path");
    }

    if (mode === "api") {
      if (typeof data.generatedAt !== "string" || !data.generatedAt) fail("api-opportunities.json missing generatedAt");
      if (typeof data.stale !== "boolean") fail("api-opportunities.json missing stale flag");
      if (!Array.isArray(data.items) || data.items.length === 0) fail("api-opportunities.json needs confirmed items");
      if (!Array.isArray(data.needsVerification)) fail("api-opportunities.json missing needsVerification array");
      if (!Array.isArray(data.sources) || data.sources.length !== expectedSources.length) fail("api-opportunities.json needs all 7 sources");
      if (!data.items.some((item) => item.track === "online")) fail("api-opportunities.json needs an online item");
      if (!data.items.some((item) => item.track === "flyout")) fail("api-opportunities.json needs a fly-out item");
      for (const item of data.items) {
        if (!item || !/^op_[a-f0-9]{12}$/.test(String(item.id))) fail("api-opportunities.json has an invalid item id");
        if (typeof item.title !== "string" || !item.title.trim()) fail("api-opportunities.json item lacks a title");
        if (!isHttp(item.url) || !isHttp(item.sourceUrl)) fail("api-opportunities.json item has invalid source links");
        if (!Array.isArray(item.sources) || item.sources.length === 0) fail("api-opportunities.json item lacks sources");
        if (!Array.isArray(item.sources) || !item.sources.every((source) => expectedSources.includes(source.name) && isHttp(source.url))) fail("api-opportunities.json item has invalid source attribution");
        if (!["online", "flyout", "hungary"].includes(item.track)) fail("api-opportunities.json item has invalid track");
        if (!["online", "in-person", "hybrid"].includes(item.format)) fail("api-opportunities.json item has invalid format");
        if (item.verification !== "verified") fail("api-opportunities.json confirmed item is not verified");
        if (typeof item.fetchedAt !== "string" || typeof item.lastCheckedAt !== "string") fail("api-opportunities.json item lacks timestamps");
      }
      for (const item of data.needsVerification) {
        if (!item || item.verification !== "unverified") fail("api-opportunities.json needs-verification item is not unverified");
        if (!isHttp(item.url) || !Array.isArray(item.sources) || item.sources.length === 0) fail("api-opportunities.json needs-verification item lacks source link");
      }
    }

    if (mode === "perf") {
      if (typeof data.measuredAt !== "string" || !data.measuredAt) fail("perf.json missing measuredAt");
      if (typeof data.method !== "string" || !data.method) fail("perf.json missing measurement method");
      const metrics = data.metrics;
      const metricsOk = metrics && isFiniteNumber(metrics.lcpMs) && metrics.lcpMs > 0 && isFiniteNumber(metrics.cls) && metrics.cls >= 0 && isFiniteNumber(metrics.inpMs) && metrics.inpMs >= 0;
      const timings = data.serverTimingsMs;
      const fallbackOk = data.fallback && typeof data.fallback.reason === "string" && data.fallback.reason.length > 0 && timings && isFiniteNumber(timings["GET /"]) && timings["GET /"] > 0;
      if (!metricsOk && !fallbackOk) fail("perf.json needs Core Web Vitals metrics or a documented server-timing fallback");
    }
  '; then
    fail "JSON validation failed for $file (mode: $mode)"
  fi
}

check_ui() {
  dir="$evidence"

  require_file "$dir/rendered.html" 1000 "rendered.html"
  require_grep "$dir/rendered.html" 'id="results-region"' "rendered.html lacks results region"
  require_grep "$dir/rendered.html" 'id="track-rail"' "rendered.html lacks track rail"
  require_grep "$dir/rendered.html" 'id="sources-panel"' "rendered.html lacks source status panel"

  require_file "$dir/design-lint.txt" 5 "design-lint.txt"
  require_grep "$dir/design-lint.txt" '0 failures' "design-lint.txt does not report 0 failures"
  require_no_grep "$dir/design-lint.txt" 'FAIL|Error' "design-lint.txt reports a failure"

  require_file "$dir/flows.json" 200 "flows.json"
  require_grep "$dir/flows.json" '"steps"' "flows.json missing steps"
  check_json flows "$dir/flows.json"

  require_png "$dir/desktop-dark.png" 5000 "desktop-dark.png"
  require_png "$dir/mobile-dark.png" 5000 "mobile-dark.png"

  require_file "$dir/check.log" 50 "check.log"
  require_grep "$dir/check.log" 'desktop 1440x900 dark: ok' "check.log missing passing desktop 1440x900 result"
  require_grep "$dir/check.log" 'mobile 390x844 dark: ok' "check.log missing passing mobile 390x844 result"
  require_grep "$dir/check.log" 'flow findr-ui-smoke: ok' "check.log missing passing flow result"
  require_no_grep "$dir/check.log" 'FAIL|console errors:|console exceptions:' "check.log reports a failing UI or console/network check"
}

check_data() {
  dir="$evidence"

  require_file "$dir/api-opportunities.json" 100 "api-opportunities.json"
  check_json api "$dir/api-opportunities.json"

  require_file "$dir/source-status.json" 100 "source-status.json"
  check_json source-status "$dir/source-status.json"
}

check_full() {
  check_ui
  check_data
  dir="$evidence"

  require_file "$dir/perf.json" 50 "perf.json"
  check_json perf "$dir/perf.json"

  require_file "$dir/acceptance.log" 100 "acceptance.log"
  require_grep "$dir/acceptance.log" 'ACCEPT PASS' "acceptance.log missing ACCEPT PASS"
  require_no_grep "$dir/acceptance.log" '^FAIL ' "acceptance.log contains a failing check"

  require_png "$dir/prototype/desktop-1440.png" 5000 "prototype/desktop-1440.png"
  require_png "$dir/prototype/mobile-390.png" 5000 "prototype/mobile-390.png"
}

case "$tier" in
  ui) check_ui ;;
  data) check_data ;;
  full) check_full ;;
esac

if [ -d "$evidence" ]; then
  oversized=$(find "$evidence" -type f -exec sh -c '
    for file do
      size=$(wc -c <"$file" | tr -d " ")
      if [ "$size" -gt 2097152 ]; then
        printf "%s (%s bytes)\n" "$file" "$size"
      fi
    done
  ' sh {} +)
  if [ -n "$oversized" ]; then
    fail "evidence file(s) exceed 2 MB: $oversized"
  fi
else
  fail "missing evidence directory $evidence"
fi

if [ "$failures" -gt 0 ]; then
  echo "evidence check ($tier) FAILED: $failures problem(s)" >&2
  exit 1
fi
echo "evidence check ($tier) PASS"
