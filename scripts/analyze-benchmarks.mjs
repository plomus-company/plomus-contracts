import { readExperimentRuns } from "./experiment-runs.mjs";
import { readContract } from "./group.mjs";
import { writeText } from "./read-json.mjs";

// Debugging & analysis over the raw experiment records under experiments/runs/.
// Each record holds per-rep output text + timing (+ prompts/targetMeta), so this
// surfaces what the per-(target,model) measured rows can't: failures, output
// non-determinism (reproducibility), latency instability, run-to-run regression,
// and concrete improvement candidates. Read-only, on-demand:
//   pnpm run analyze:benchmarks [-- --model <id>]
// See docs/BENCHMARKS.md "디버깅·분석·개선 루프".

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i !== -1 ? process.argv[i + 1] : null; };
const modelFilter = arg("model");

const records = readExperimentRuns()
  .map(({ record }) => record)
  .filter((r) => !modelFilter || r.modelId === modelFilter)
  .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));

const out = [];
const line = (...s) => out.push(...s);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stddev = (xs) => (xs.length < 2 ? 0 : Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2))));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (n, d = 1) => Number(Number(n).toFixed(d));

// per-target stats derived from a record's raw runs[]
function targetStats(rec) {
  const byTarget = Map.groupBy(rec.runs ?? [], (run) => run.targetId);
  const stats = new Map();
  for (const [tid, runs] of byTarget) {
    const ok = runs.filter((r) => r.ok);
    const lat = (ok.length ? ok : runs).map((r) => r.inferMs ?? r.totalMs ?? r.wallMs ?? 0);
    const texts = ok.map((r) => (r.text ?? "").trim());
    const counts = new Map();
    let modal = 0;
    for (const text of texts) {
      const count = (counts.get(text) ?? 0) + 1;
      counts.set(text, count);
      modal = Math.max(modal, count);
    }
    const p50 = lat.length ? median(lat) : 0;
    stats.set(tid, {
      n: runs.length, ok: ok.length, fail: runs.length - ok.length,
      p50: round(p50), stddev: round(stddev(lat)),
      cv: p50 ? round((stddev(lat) / p50) * 100) : 0,
      distinct: counts.size,
      consistency: texts.length ? round((modal / texts.length) * 100) : 0,
    });
  }
  return stats;
}

if (!records.length) {
  console.log(`no run records under experiments/runs/${modelFilter ? ` for model ${modelFilter}` : ""}.`);
  console.log("run an experiment first: pnpm run experiment -- --model-id <id> --ollama-tag <tag> --reps 5");
  process.exit(0);
}

line(`# Benchmark experiment analysis`, "");
line(`run records: ${records.length}${modelFilter ? ` (model=${modelFilter})` : ""}`, "");

line("## Runs");
for (const r of records) {
  const targets = new Set((r.runs ?? []).map((x) => x.targetId)).size;
  const fails = (r.runs ?? []).filter((x) => !x.ok).length;
  line(`- ${r.startedAt}  ${r.modelId}  reps=${r.reps}  targets=${targets}  runs=${(r.runs ?? []).length}  fails=${fails}`);
}

// Coverage over the COMMITTED measured results (registry state, not just records):
// how many measured targets per model carry reproducibility data (sampleSize≥2).
line("", "## Coverage (committed measured results)");
const measuredRows = readContract("benchmarks-results", "results").filter((r) => r.dataSource === "measured");
if (!measuredRows.length) line("- no measured results yet");
const measuredByModel = Map.groupBy(measuredRows, (row) => row.modelId);
for (const model of [...measuredByModel.keys()].sort()) {
  if (modelFilter && model !== modelFilter) continue;
  const rows = measuredByModel.get(model);
  const repro = rows.filter((r) => (r.sampleSize ?? 1) >= 2);
  const cov = rows.length ? round((repro.length / rows.length) * 100) : 0;
  const consVals = rows.map((r) => r.metrics?.output_consistency).filter((v) => typeof v === "number");
  const meanCons = consVals.length ? round(mean(consVals)) : null;
  const flag = cov < 100 ? "  ⚠ 재현성 미측정 다수 (reps=1)" : "";
  line(`- ${model}: ${rows.length} measured targets · reps≥2 ${repro.length} (${cov}% 재현성 커버리지)${meanCons != null ? ` · mean consistency ${meanCons}% (n=${consVals.length})` : ""}${flag}`);
}

const allFails = records.flatMap((r) => (r.runs ?? []).filter((x) => !x.ok).map((x) => ({ model: r.modelId, ...x })));
line("", "## Failures");
line(allFails.length ? allFails.map((f) => `- [${f.model}] ${f.targetId} rep${f.rep}: ${f.error ?? "(empty/!done)"}`).join("\n") : "- none");

line("", "## Reproducibility & latency stability (reps≥2)");
const repRecords = records.filter((r) => (r.reps ?? 1) >= 2);
if (!repRecords.length) line("- no reps≥2 records — run with `--reps 3+` to measure consistency/stddev");
for (const r of repRecords) {
  line("", `### ${r.startedAt} · ${r.modelId} · reps=${r.reps}`);
  for (const [tid, s] of targetStats(r)) {
    const flags = [];
    if (s.consistency < 100) flags.push(`⚠ consistency ${s.consistency}% (${s.distinct} distinct)`);
    if (s.cv > 15) flags.push(`⚠ latency cv ${s.cv}%`);
    if (s.fail) flags.push(`⚠ ${s.fail}/${s.n} fail`);
    line(`- ${tid}: consistency ${s.consistency}% · p50 ${s.p50}ms ±${s.stddev} (cv ${s.cv}%)${flags.length ? "  — " + flags.join(" · ") : ""}`);
  }
}

line("", "## Regression (latest two runs per model, shared targets)");
const byModel = Map.groupBy(records, (record) => record.modelId);
for (const [model, recs] of byModel) {
  if (recs.length < 2) { line(`- ${model}: only ${recs.length} run — no comparison`); continue; }
  const [prev, cur] = recs.slice(-2);
  const prevStats = targetStats(prev);
  const currentStats = targetStats(cur);
  const shared = [...currentStats].filter(([target]) => prevStats.has(target));
  if (!shared.length) { line(`- ${model}: latest two runs share no targets`); continue; }
  line("", `### ${model}: ${prev.startedAt} → ${cur.startedAt}`);
  for (const [target, current] of shared) {
    const previous = prevStats.get(target);
    const dPct = previous.p50 ? round(((current.p50 - previous.p50) / previous.p50) * 100) : 0;
    const dCons = round(current.consistency - previous.consistency);
    const flag = Math.abs(dPct) > 20 || dCons < -10 ? "  ⚠ regression" : "";
    line(`- ${target}: p50 ${previous.p50}→${current.p50}ms (${dPct >= 0 ? "+" : ""}${dPct}%) · consistency ${previous.consistency}→${current.consistency}%${flag}`);
  }
}

line("", "## Improvement candidates");
const latest = repRecords.slice(-1)[0];
if (!latest) {
  line("- reps≥2 실행이 없어 재현성/안정성 분석 불가 — `--reps 3+`로 측정하세요");
} else {
  const stats = [...targetStats(latest)];
  const lowCons = stats.filter(([, s]) => s.consistency < 100).sort((a, b) => a[1].consistency - b[1].consistency);
  const highCv = stats.filter(([, s]) => s.cv > 15);
  if (lowCons.length) line(`- 재현성 낮음 → reps↑·프롬프트 제약 강화·temperature 확인: ${lowCons.map(([t, s]) => `${t}(${s.consistency}%)`).join(", ")}`);
  if (highCv.length) line(`- 지연 변동 큼 → 워밍업/부하·동시 상주 점검: ${highCv.map(([t, s]) => `${t}(cv ${s.cv}%)`).join(", ")}`);
  if (allFails.length) line(`- 실패 존재(${allFails.length}건) → 프롬프트/타임아웃/모델 가용성 점검`);
  if (!lowCons.length && !highCv.length && !allFails.length) line("- 최신 reps 실행에서 특이사항 없음 — 다른 모델/타깃으로 커버리지 확대 권장");
}

const report = `${out.join("\n")}\n`;
process.stdout.write(report);
writeText("dist/benchmark-analysis.md", report);
