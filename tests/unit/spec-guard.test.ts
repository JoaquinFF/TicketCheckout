import { run } from "../../.github/scripts/spec-guard.cjs";

type File = { filename: string; previous_filename?: string };
type Scenario = {
  files: File[];
  labels?: string[];
  action?: string;
  changes?: object;
  changedFiles?: number;
  basePackage?: object;
  headPackage?: object;
};

// Runs the real script against a fake GitHub API.
async function guard(scenario: Scenario) {
  const { files, labels = [], action = "opened", changes } = scenario;
  const removeLabel = jest.fn();
  const core = { info: jest.fn(), setFailed: jest.fn() };
  const packages: Record<string, object> = {
    "base-sha": scenario.basePackage ?? {},
    "head-sha": scenario.headPackage ?? {},
  };
  const github = {
    paginate: async () => files,
    rest: {
      pulls: {
        listFiles: {},
        get: async () => ({
          data: {
            labels: labels.map((name) => ({ name })),
            changed_files: scenario.changedFiles ?? files.length,
            base: { sha: "base-sha" },
            head: { sha: "head-sha" },
          },
        }),
      },
      issues: { removeLabel },
      repos: {
        getContent: async ({ ref }: { ref: string }) => ({
          data: { content: Buffer.from(JSON.stringify(packages[ref])).toString("base64") },
        }),
      },
    },
  };
  const context = {
    repo: { owner: "owner", repo: "repo" },
    payload: { action, changes, pull_request: { number: 1 } },
  };

  await run({ github, context, core });
  return { failed: core.setFailed.mock.calls.length > 0, labelRemoved: removeLabel.mock.calls.length > 0 };
}

const contract = [{ filename: "openapi.yaml" }];
const approved = ["spec-change"];

test.each([
  "tests/acceptance/sales.test.ts",
  "openapi.yaml",
  ".github/workflows/ci.yml",
  ".claude/settings.json",
  "CLAUDE.md",
  "jest.config.js",
  "jest.config.acceptance.js",
  "tsconfig.json",
  "eslint.config.mjs",
  "next.config.ts",
  "redocly.yaml",
  ".redocly.lint-ignore.yaml",
])("%s needs the label", async (filename) => {
  expect((await guard({ files: [{ filename }] })).failed).toBe(true);
  expect((await guard({ files: [{ filename }], labels: approved })).failed).toBe(false);
});

test("ordinary files do not need the label", async () => {
  const files = [{ filename: "src/app/page.tsx" }, { filename: "docs/openapi.yaml.md" }];
  expect((await guard({ files })).failed).toBe(false);
});

test("another label does not approve the change", async () => {
  expect((await guard({ files: contract, labels: ["bug"] })).failed).toBe(true);
});

test("moving a protected file away needs the label", async () => {
  const files = [{ filename: "old.yaml", previous_filename: "openapi.yaml" }];
  expect((await guard({ files })).failed).toBe(true);
});

test("package.json needs the label only when its checks change", async () => {
  const files = [{ filename: "package.json" }];
  const basePackage = { scripts: { test: "jest" }, dependencies: {} };

  const dependency = { ...basePackage, dependencies: { zod: "4" } };
  expect((await guard({ files, basePackage, headPackage: dependency })).failed).toBe(false);

  for (const change of [{ scripts: { test: "true" } }, { jest: {} }, { eslintConfig: {} }]) {
    const headPackage = { ...basePackage, ...change };
    expect((await guard({ files, basePackage, headPackage })).failed).toBe(true);
  }
});

test.each([
  ["a new push", { action: "synchronize" }],
  ["reopening", { action: "reopened" }],
  ["a new base branch", { action: "edited", changes: { base: {} } }],
])("%s removes the label and fails", async (_name, event) => {
  const result = await guard({ files: contract, labels: approved, ...event });
  expect(result).toEqual({ failed: true, labelRemoved: true });
});

test.each([
  ["adding the label", { action: "labeled" }],
  ["editing the title", { action: "edited", changes: { title: {} } }],
])("%s keeps the approval", async (_name, event) => {
  const result = await guard({ files: contract, labels: approved, ...event });
  expect(result).toEqual({ failed: false, labelRemoved: false });
});

test("an incomplete list of files fails, even with the label", async () => {
  const result = await guard({ files: [], changedFiles: 5000, labels: approved });
  expect(result.failed).toBe(true);
});
