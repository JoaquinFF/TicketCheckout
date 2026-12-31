// Fails a pull request that touches a protected file without the label.
// Keep this list in sync with "Protected files" in CLAUDE.md.
const LABEL = "spec-change";

const PROTECTED = [
  /^tests\/acceptance\//,
  /^openapi\.yaml$/,
  /^\.github\//,
  /^\.claude\//,
  /^CLAUDE\.md$/,
  /^jest\.config\.js$/,
  /^tsconfig\.json$/,
  /^eslint\.config\./,
  /^next\.config\./,
  /^redocly\.yaml$/,
  /^\.redocly\.lint-ignore\.yaml$/,
];

const PACKAGE_KEYS = ["scripts", "jest", "eslintConfig"];

function findProtected(files) {
  return files
    .flatMap((file) => [file.filename, file.previous_filename])
    .filter((path) => path && PROTECTED.some((pattern) => pattern.test(path)));
}

function packageChecksChanged(base, head) {
  return PACKAGE_KEYS.some(
    (key) => JSON.stringify(base[key]) !== JSON.stringify(head[key]),
  );
}

// The label approves one exact diff. These events can change that diff.
function invalidatesLabel({ action, changes }) {
  return (
    ["synchronize", "reopened"].includes(action) ||
    (action === "edited" && Boolean(changes?.base))
  );
}

async function run({ github, context, core }) {
  const repo = context.repo;
  const pull_number = context.payload.pull_request.number;
  const { data: pull } = await github.rest.pulls.get({ ...repo, pull_number });

  let approved = pull.labels.some((label) => label.name === LABEL);
  if (approved && invalidatesLabel(context.payload)) {
    await github.rest.issues.removeLabel({ ...repo, issue_number: pull_number, name: LABEL });
    approved = false;
  }

  const files = await github.paginate(github.rest.pulls.listFiles, {
    ...repo,
    pull_number,
    per_page: 100,
  });
  if (files.length !== pull.changed_files) {
    return core.setFailed("Could not read the full list of changed files.");
  }

  const touched = findProtected(files);
  if (files.some((file) => [file.filename, file.previous_filename].includes("package.json"))) {
    const readPackage = async (ref) => {
      const { data } = await github.rest.repos.getContent({ ...repo, path: "package.json", ref });
      return JSON.parse(Buffer.from(data.content, "base64").toString());
    };
    const base = await readPackage(pull.base.sha);
    const head = await readPackage(pull.head.sha);
    if (packageChecksChanged(base, head)) touched.push("package.json (checks)");
  }

  if (touched.length === 0) return core.info("No protected files changed.");
  if (approved) return core.info(`Approved with "${LABEL}": ${touched.join(", ")}`);
  core.setFailed(`Protected files need the "${LABEL}" label: ${touched.join(", ")}`);
}

module.exports = { run };
