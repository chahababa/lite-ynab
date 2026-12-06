import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

import {
  SchedulerError,
  assertCurrentMainSha,
  assertPreviousRunSafe,
  formatFailure,
  main,
  retryTransientRead,
  runBackup,
} from "./daily-transaction-backup-runner.mjs";

const baseGate = {
  repository: "owner/repo",
  workflowFile: "daily-transaction-backup.yml",
  runId: "300",
  runAttempt: "1",
  runNumber: "3",
  currentSha: "a".repeat(40),
  token: "github-token",
};

const currentRun = {
  id: 300,
  run_number: 3,
  head_sha: "a".repeat(40),
  status: "in_progress",
  conclusion: null,
};

function priorRun(id, runNumber, conclusion = "success") {
  return { id, run_number: runNumber, status: "completed", conclusion };
}

const productionEnv = {
  GITHUB_REPOSITORY: "chahababa/lite-ynab",
  SCHEDULER_WORKFLOW_FILE: "daily-transaction-backup.yml",
  GITHUB_RUN_ID: "300",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_RUN_NUMBER: "3",
  GITHUB_SHA: "a".repeat(40),
  GITHUB_EVENT_NAME: "schedule",
  GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF: "chahababa/lite-ynab/.github/workflows/daily-transaction-backup.yml@refs/heads/main",
  GITHUB_TOKEN: "github-token",
  BACKUP_ENDPOINT: "https://ynab.hoochuu.com.tw/api/cron/daily-transaction-backup",
  BACKUP_CRON_SECRET: "backup-secret",
  BACKUP_TIMEOUT_MS: "600000",
};

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

function apiFixture({ pages, jobs, totalCount = pages.flat().length }) {
  return vi.fn(async (input) => {
    const url = new URL(input);
    const runJobs = url.pathname.match(/\/actions\/runs\/(\d+)\/jobs$/);
    if (runJobs) {
      const values = jobs[runJobs[1]] ?? [];
      return json({ total_count: values.length, jobs: values });
    }
    const page = Number(url.searchParams.get("page"));
    return json({ total_count: totalCount, workflow_runs: pages[page - 1] ?? [] });
  });
}

describe("daily backup workflow contract", () => {
  it("keeps a single non-cancelling queue and has no manual dispatch trigger", () => {
    const workflow = readFileSync(new URL("../.github/workflows/daily-transaction-backup.yml", import.meta.url), "utf8");
    expect(workflow).toMatch(/cron: ["']30 3 \* \* \*["']/);
    expect(workflow).toContain("timezone: Asia/Taipei");
    expect(workflow).toContain("group: daily-transaction-backup-production");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toContain("queue: max");
    expect(workflow).toContain("timeout-minutes: 15");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("actions/checkout@11d5960a326750d5838078e36cf38b85af677262");
    expect(workflow).toContain("vars.DAILY_TRANSACTION_BACKUP_ENABLED == 'true'");
    expect(workflow).not.toContain("workflow_dispatch");
  });

  it("checks the gate in its own step before the step that calls the endpoint", () => {
    const workflow = readFileSync(new URL("../.github/workflows/daily-transaction-backup.yml", import.meta.url), "utf8");
    const gateStep = workflow.indexOf("- name: Verify scheduler gate");
    const backupStep = workflow.indexOf("- name: Back up production transactions");
    const healthStep = workflow.indexOf("- name: Report daily health");
    expect(gateStep).toBeGreaterThan(0);
    expect(backupStep).toBeGreaterThan(gateStep);
    expect(healthStep).toBeGreaterThan(backupStep);
    expect(workflow.slice(gateStep, backupStep)).toContain("SCHEDULER_MODE: gate");
    expect(workflow.slice(backupStep, healthStep)).toContain("SCHEDULER_MODE: backup");
  });

  it("reports health on every outcome without letting the report fail the job", () => {
    const workflow = readFileSync(new URL("../.github/workflows/daily-transaction-backup.yml", import.meta.url), "utf8");
    const healthStep = workflow.slice(workflow.indexOf("- name: Report daily health"));
    expect(healthStep).toContain("if: ${{ always() }}");
    expect(healthStep).toContain("continue-on-error: true");
    expect(healthStep).toContain("/api/cron/health-alert?backup=${JOB_STATUS}");
    expect(healthStep).toContain("--output /dev/null");
  });
});

describe("daily backup scheduler history gate", () => {
  it("allows the first substantive scheduled run", async () => {
    const fetchImpl = apiFixture({ pages: [[currentRun]], jobs: {} });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).resolves.toEqual({
      manualRerun: false,
      previousRun: null,
    });
  });

  it("does not let disabled successful runs hide an older failure", async () => {
    const fetchImpl = apiFixture({
      pages: [[
        currentRun,
        priorRun(200, 2),
        priorRun(100, 1, "failure"),
      ]],
      jobs: {
        200: [{ name: "Daily backup", conclusion: "skipped" }],
        100: [{ name: "Daily backup", conclusion: "failure" }],
      },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).rejects.toMatchObject({
      details: { previousRunId: 100, previousConclusion: "failure" },
    });
  });

  it("paginates past disabled runs before deciding", async () => {
    const fetchImpl = apiFixture({
      pages: [
        [currentRun, priorRun(200, 2)],
        [priorRun(100, 1)],
      ],
      jobs: {
        200: [{ id: 20, name: "Daily backup", conclusion: "skipped" }],
        100: [{ id: 10, name: "Daily backup", conclusion: "success" }],
      },
    });
    const result = await assertPreviousRunSafe({ ...baseGate, fetchImpl, pageSize: 2 });
    expect(result.previousRun.id).toBe(100);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("fails closed when prior job readback is missing", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(200, 2)]],
      jobs: { 200: [] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).rejects.toMatchObject({
      details: { gateReason: "backup-job-readback-missing" },
    });
  });

  it("fails closed when a later history page cannot be read", async () => {
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/jobs")) {
        return json({ total_count: 1, jobs: [{ id: 20, name: "Daily backup", conclusion: "skipped" }] });
      }
      if (url.searchParams.get("page") === "2") return json({ message: "sensitive provider detail" }, 500);
      return json({
        total_count: 3,
        workflow_runs: [
          currentRun,
          priorRun(200, 2),
        ],
      });
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl, pageSize: 2 }))
      .rejects.toThrow("GitHub workflow run history returned HTTP 500");
  });

  it("fails closed when history total_count changes between pages", async () => {
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/jobs")) {
        return json({ total_count: 1, jobs: [{ id: 20, name: "Daily backup", conclusion: "skipped" }] });
      }
      if (url.searchParams.get("page") === "2") return json({ total_count: 2, workflow_runs: [] });
      return json({
        total_count: 3,
        workflow_runs: [
          currentRun,
          priorRun(200, 2),
        ],
      });
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl, pageSize: 2 }))
      .rejects.toThrow("pagination changed during readback");
  });

  it("fails closed on duplicate pagination pages", async () => {
    const duplicate = priorRun(200, 2);
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/jobs")) {
        return json({ total_count: 1, jobs: [{ id: 20, name: "Daily backup", conclusion: "skipped" }] });
      }
      return json({
        total_count: 3,
        workflow_runs: url.searchParams.get("page") === "1"
          ? [currentRun, duplicate]
          : [duplicate],
      });
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl, pageSize: 2 }))
      .rejects.toThrow("contains duplicate pages");
  });

  it("uses a recent substantive success even when older history exceeds the API limit", async () => {
    const highCurrent = { ...currentRun, run_number: 1001 };
    const fetchImpl = apiFixture({
      pages: [[
        highCurrent,
        priorRun(200, 1000),
        ...Array.from({ length: 98 }, (_, index) => priorRun(1000 + index, 999 - index)),
      ], ...Array.from({ length: 10 }, () => [])],
      jobs: { 200: [{ id: 20, name: "Daily backup", conclusion: "success" }] },
      totalCount: 1001,
    });
    const result = await assertPreviousRunSafe({ ...baseGate, runNumber: "1001", fetchImpl });
    expect(result.previousRun.id).toBe(200);
  });

  it("fails closed when skipped runs exhaust the verifiable history limit", async () => {
    const highCurrent = { ...currentRun, run_number: 5 };
    const fetchImpl = apiFixture({
      pages: [[highCurrent, priorRun(200, 4)], [priorRun(100, 3), priorRun(99, 2)]],
      jobs: {
        200: [{ id: 20, name: "Daily backup", conclusion: "skipped" }],
        100: [{ id: 10, name: "Daily backup", conclusion: "skipped" }],
        99: [{ id: 9, name: "Daily backup", conclusion: "skipped" }],
      },
      totalCount: 5,
    });
    await expect(assertPreviousRunSafe({ ...baseGate, runNumber: "5", fetchImpl, pageSize: 2, runLimit: 4 }))
      .rejects.toThrow("exceeded the verifiable pagination limit");
  });

  it("permits only the latest explicitly reconciled manual re-run attempt", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun]],
      jobs: {},
    });
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "2",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).resolves.toEqual({
      manualRerun: true,
      previousRun: null,
    });
  });

  it("rejects an old manual re-run after a newer scheduled run exists", async () => {
    const fetchImpl = apiFixture({
      pages: [[
        { id: 400, run_number: 4, head_sha: "a".repeat(40), status: "completed", conclusion: "failure" },
        currentRun,
      ]],
      jobs: {},
    });
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "2",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).rejects.toThrow("older than another scheduled run");
  });

  it("makes reconciliation acknowledgement specific to one run attempt", async () => {
    const fetchImpl = vi.fn();
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "3",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).rejects.toThrow("one-attempt reconciliation acknowledgement");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects an incomplete manual re-run history page", async () => {
    const fetchImpl = apiFixture({ pages: [[currentRun]], jobs: {}, totalCount: 2 });
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "2",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).rejects.toThrow("manual re-run history pagination is invalid");
  });

  it("rejects duplicate manual re-run IDs", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, { ...currentRun, run_number: 4 }]],
      jobs: {},
    });
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "2",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).rejects.toThrow("duplicate run IDs");
  });

  it("rejects non-numeric manual history counts", async () => {
    const fetchImpl = vi.fn(async () => json({ total_count: "1", workflow_runs: [currentRun] }));
    await expect(assertPreviousRunSafe({
      ...baseGate,
      runAttempt: "2",
      reconciledRunAttempt: "300:2",
      fetchImpl,
    })).rejects.toThrow("manual re-run history pagination is invalid");
  });
});

describe("daily backup scheduler history freshness", () => {
  it("rejects null total_count instead of treating it as zero", async () => {
    const fetchImpl = vi.fn(async () => json({ total_count: null, workflow_runs: [] }));
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("workflow run history pagination is invalid");
  });

  it("rejects boolean job history counts", async () => {
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/jobs")) {
        return json({ total_count: true, jobs: [{ id: 20, name: "Daily backup", conclusion: "success" }] });
      }
      return json({
        total_count: 2,
        workflow_runs: [currentRun, priorRun(200, 2)],
      });
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("workflow job history pagination is invalid");
  });

  it("requires the current run before trusting an older success", async () => {
    const fetchImpl = apiFixture({
      pages: [[priorRun(200, 2)]],
      jobs: { 200: [{ id: 20, name: "Daily backup", conclusion: "success" }] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("did not begin with the current run");
  });

  it("rejects a normal history page that omits a newer run", async () => {
    const fetchImpl = vi.fn(async () => json({
      total_count: 3,
      workflow_runs: [currentRun, priorRun(100, 1)],
    }));
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("workflow run history page is incomplete");
  });

  it("rejects a complete page whose run numbers hide a newer failure out of order", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(100, 1), priorRun(200, 2, "failure")]],
      jobs: {},
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("not ordered by descending run number");
  });

  it.each([
    [{ ...currentRun, run_number: 4 }],
    [{ ...currentRun, head_sha: "b".repeat(40) }],
  ])("rejects mismatched current-run identity", async (reportedCurrent) => {
    const fetchImpl = apiFixture({ pages: [[reportedCurrent]], jobs: {} });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl }))
      .rejects.toThrow("does not match the current run identity");
  });
});

describe("daily backup scheduler request", () => {
  it("returns only validated aggregate counts", async () => {
    const fetchImpl = vi.fn(async () => json({
      ok: true,
      result: {
        spreadsheetId: "do-not-log-this",
        backupRunId: "do-not-log-this-either",
        currentRows: 4,
        events: { BACKFILL: 0, INSERT: 1, UPDATE: 2, DELETE: 0, deduped: 3 },
      },
    }));
    await expect(runBackup({ fetchImpl, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .resolves.toEqual({ currentRows: 4, events: { BACKFILL: 0, INSERT: 1, UPDATE: 2, DELETE: 0, deduped: 3 } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not retry an HTTP or transport failure", async () => {
    const httpFailure = vi.fn(async () => json({ ok: false, sensitive: "payload" }, 500));
    await expect(runBackup({ fetchImpl: httpFailure, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .rejects.toThrow("Backup endpoint returned HTTP 500");
    expect(httpFailure).toHaveBeenCalledTimes(1);

    const transportFailure = vi.fn(async () => { throw new Error("response lost"); });
    await expect(runBackup({ fetchImpl: transportFailure, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .rejects.toThrow("without a conclusive HTTP response");
    expect(transportFailure).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed HTTP 200 payloads", async () => {
    const fetchImpl = vi.fn(async () => json({
      ok: true,
      result: { currentRows: 4, events: { BACKFILL: 4 } },
    }));
    await expect(runBackup({ fetchImpl, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .rejects.toThrow("invalid success response");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const unsafeCount = vi.fn(async () => json({
      ok: true,
      result: {
        currentRows: Number.MAX_SAFE_INTEGER + 1,
        events: { BACKFILL: 0, INSERT: 0, UPDATE: 0, DELETE: 0, deduped: 0 },
      },
    }));
    await expect(runBackup({ fetchImpl: unsafeCount, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .rejects.toThrow("invalid success response");
  });

  it("rejects redirects before treating them as success", async () => {
    const redirectedResponse = {
      status: 200,
      redirected: true,
      json: vi.fn(async () => ({
        ok: true,
        result: {
          currentRows: 0,
          events: { BACKFILL: 0, INSERT: 0, UPDATE: 0, DELETE: 0, deduped: 0 },
        },
      })),
    };
    const fetchImpl = vi.fn(async () => redirectedResponse);
    await expect(runBackup({ fetchImpl, endpoint: "https://example.test/backup", secret: "secret", timeoutMs: 1000 }))
      .rejects.toThrow("redirected and was not accepted");
    expect(fetchImpl.mock.calls[0][1].redirect).toBe("error");
  });

  it("keeps credentials and response payloads out of failure text", () => {
    const output = formatFailure(
      new SchedulerError("Backup endpoint returned HTTP 500", { httpStatus: 500 }),
      { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" },
    );
    expect(output).toContain("httpStatus=500");
    expect(output).toContain("runId=123");
    expect(output).not.toContain("secret");
    expect(output).not.toContain("payload");
  });

  it("logs only aggregate counts on success", async () => {
    const logger = { info: vi.fn(), warn: vi.fn() };
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.hostname === "api.github.com") {
        if (url.pathname.endsWith("/commits/main")) return json({ sha: "a".repeat(40) });
        return json({ total_count: 1, workflow_runs: [currentRun] });
      }
      return json({
        ok: true,
        result: {
          spreadsheetId: "private-sheet-id",
          backupRunId: "private-run-id",
          currentRows: 2,
          events: { BACKFILL: 2, INSERT: 0, UPDATE: 0, DELETE: 0, deduped: 0 },
        },
      });
    });
    await main({
      fetchImpl,
      logger,
      env: productionEnv,
    });
    const logged = logger.info.mock.calls.flat().join(" ");
    expect(logged).toContain("currentRows=2");
    expect(logged).not.toContain("private-sheet-id");
    expect(logged).not.toContain("private-run-id");
    expect(logged).not.toContain("backup-secret");
  });

  it("rejects a stale rerun SHA before reading scheduler history", async () => {
    const fetchImpl = vi.fn(async () => json({ sha: "b".repeat(40) }));
    await expect(assertCurrentMainSha({
      fetchImpl,
      repository: "chahababa/lite-ynab",
      token: "github-token",
      currentSha: "a".repeat(40),
    })).rejects.toThrow("current production main commit");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects drifted GitHub context before any network request", async () => {
    const fetchImpl = vi.fn();
    await expect(main({
      fetchImpl,
      logger: { info: vi.fn(), warn: vi.fn() },
      env: {
        ...productionEnv,
        GITHUB_RUN_ID: "not-a-run-id",
      },
    })).rejects.toThrow("GITHUB_RUN_ID must be a positive safe integer");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["GITHUB_REPOSITORY", "someone/fork", "production repository"],
    ["GITHUB_EVENT_NAME", "workflow_dispatch", "scheduled production event"],
    ["GITHUB_REF", "refs/heads/release", "production default branch"],
    ["GITHUB_WORKFLOW_REF", "chahababa/lite-ynab/.github/workflows/other.yml@refs/heads/main", "production workflow on main"],
    ["BACKUP_ENDPOINT", "https://example.test/backup", "production endpoint"],
    ["BACKUP_TIMEOUT_MS", "599999", "reviewed production timeout"],
  ])("fails before network when %s drifts", async (name, value, message) => {
    const fetchImpl = vi.fn();
    await expect(main({
      fetchImpl,
      logger: { info: vi.fn(), warn: vi.fn() },
      env: { ...productionEnv, [name]: value },
    })).rejects.toThrow(message);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("daily backup scheduler self-recovery", () => {
  const gateFailedJob = {
    name: "Daily backup",
    conclusion: "failure",
    steps: [
      { name: "Verify scheduler gate", status: "completed", conclusion: "failure" },
      { name: "Back up production transactions", status: "completed", conclusion: "skipped" },
    ],
  };
  const backupFailedJob = {
    name: "Daily backup",
    conclusion: "failure",
    steps: [
      { name: "Verify scheduler gate", status: "completed", conclusion: "success" },
      { name: "Back up production transactions", status: "completed", conclusion: "failure" },
    ],
  };
  const successJob = { name: "Daily backup", conclusion: "success" };

  it("looks past a run that failed at the gate and never called the endpoint", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(200, 2, "failure"), priorRun(100, 1)]],
      jobs: { 200: [gateFailedJob], 100: [successJob] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).resolves.toMatchObject({
      previousRun: { id: 100, conclusion: "success" },
    });
  });

  it("still stops when the step that calls the endpoint itself failed", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(200, 2, "failure"), priorRun(100, 1)]],
      jobs: { 200: [backupFailedJob], 100: [successJob] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).rejects.toMatchObject({
      details: { previousRunId: 200, previousConclusion: "failure" },
    });
  });

  it("does not let gate-only failures hide an older endpoint failure", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(200, 2, "failure"), priorRun(100, 1, "failure")]],
      jobs: { 200: [gateFailedJob], 100: [backupFailedJob] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).rejects.toMatchObject({
      details: { previousRunId: 100, previousConclusion: "failure" },
    });
  });

  it("stops on a failed run whose steps cannot be read", async () => {
    const fetchImpl = apiFixture({
      pages: [[currentRun, priorRun(200, 2, "failure")]],
      jobs: { 200: [{ name: "Daily backup", conclusion: "failure" }] },
    });
    await expect(assertPreviousRunSafe({ ...baseGate, fetchImpl })).rejects.toMatchObject({
      details: { previousRunId: 200 },
    });
  });

  it("re-reads when the run list has not caught up with the current run", async () => {
    const sleep = vi.fn(async () => {});
    let reads = 0;
    const result = await retryTransientRead(async () => {
      reads += 1;
      const pages = reads === 1 ? [[priorRun(100, 1)]] : [[currentRun, priorRun(100, 1)]];
      return assertPreviousRunSafe({ ...baseGate, fetchImpl: apiFixture({ pages, jobs: { 100: [successJob] } }) });
    }, { sleep });
    expect(result.previousRun.id).toBe(100);
    expect(reads).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("gives up after a bounded number of re-reads", async () => {
    const sleep = vi.fn(async () => {});
    const read = vi.fn(async () =>
      assertPreviousRunSafe({ ...baseGate, fetchImpl: apiFixture({ pages: [[priorRun(100, 1)]], jobs: {} }) }));
    await expect(retryTransientRead(read, { sleep, attempts: 3 })).rejects.toThrow("did not begin with the current run");
    expect(read).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not re-read a failure that is not transient", async () => {
    const sleep = vi.fn(async () => {});
    const read = vi.fn(async () => assertPreviousRunSafe({
      ...baseGate,
      fetchImpl: apiFixture({
        pages: [[currentRun, priorRun(100, 1, "failure")]],
        jobs: { 100: [backupFailedJob] },
      }),
    }));
    await expect(retryTransientRead(read, { sleep })).rejects.toThrow("not safely complete");
    expect(read).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("passes the gate in gate mode without calling the backup endpoint", async () => {
    const logger = { info: vi.fn(), warn: vi.fn() };
    const fetchImpl = vi.fn(async (input) => {
      const url = new URL(input);
      if (url.hostname !== "api.github.com") throw new Error("backup endpoint must not be called in gate mode");
      if (url.pathname.endsWith("/commits/main")) return json({ sha: "a".repeat(40) });
      return json({ total_count: 1, workflow_runs: [currentRun] });
    });
    await expect(main({ fetchImpl, logger, env: { ...productionEnv, SCHEDULER_MODE: "gate" } }))
      .resolves.toEqual({ gateOnly: true });
    expect(fetchImpl.mock.calls.every(([input]) => new URL(input).hostname === "api.github.com")).toBe(true);
  });

  it("rejects an unknown scheduler mode before any network request", async () => {
    const fetchImpl = vi.fn();
    await expect(main({ fetchImpl, env: { ...productionEnv, SCHEDULER_MODE: "other" } }))
      .rejects.toThrow("SCHEDULER_MODE");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
