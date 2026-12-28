#!/usr/bin/env node
// O Git chama este arquivo fora do checkout, no diretório comum da instalação.
import { execFileSync, spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  copyFileSync,
  chmodSync,
  renameSync,
  mkdirSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const [action, param, extra] = process.argv.slice(2);
// Git exports the invoking worktree's paths to shell aliases.
if (["iniciar", "validar", "integrar", "publicado"].includes(action)) {
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
  ])
    delete process.env[key];
}
const git = (...a) =>
  execFileSync("git", a, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
const ok = (...a) => spawnSync("git", a, { stdio: "ignore" }).status === 0;
const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
const dir = join(common, "nexify-flow"),
  hooks = join(common, "hooks");
const branch = () => git("branch", "--show-current");
const task = /^(feature|fix|hotfix)\/[a-z0-9][a-z0-9-]*-[a-z0-9]{4,}$/;
const hash = /^[a-f0-9]{40}$/;
const zero = (x) => /^0+$/.test(x);
function requireThat(value, reason) {
  if (!value) throw Error("GitFlow · " + reason);
}
function isolated() {
  requireThat(
    task.test(branch()) && git("rev-parse", "--absolute-git-dir") !== common,
    "Use git nx-iniciar feature/assunto-sufixo ou fix/assunto-sufixo em worktree exclusiva.",
  );
}
const validTag = (t) => /^[a-z0-9][a-z0-9-]*-v\d+\.\d+\.\d+$/.test(t);
function save(name, obj) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, name);
  writeFileSync(file + ".tmp", JSON.stringify(obj), { mode: 0o600 });
  renameSync(file + ".tmp", file);
}
function pushGuard(lines, remote) {
  for (const row of lines) {
    const [source, next, ref, prev] = row;
    requireThat(
      !ref.endsWith("/stagging") && source !== "refs/heads/stagging",
      "stagging é exclusivamente local.",
    );
    if (
      ref === "refs/heads/main" ||
      ref === "refs/heads/release" ||
      ref.startsWith("refs/tags/")
    ) {
      const main = ref === "refs/heads/main";
      const permit = JSON.parse(
        readFileSync(join(dir, "approval.json"), "utf8"),
      );
      requireThat(
        remote === "origin" &&
          !zero(next) &&
          next === permit.sha &&
          permit.until > Date.now() &&
          permit.refs.includes(ref),
        "Destino, revisão ou autorização inválida.",
      );
      if (ref.startsWith("refs/tags/"))
        requireThat(
          zero(prev) && validTag(ref.slice(10)),
          "A tag deve ser nova e versionada.",
        );
      else
        requireThat(
          zero(prev) || ok("merge-base", "--is-ancestor", prev, next),
          "Reescrita de referência protegida.",
        );

      if (main)
        requireThat(
          prev === permit.base &&
            next === git("rev-parse", "refs/heads/stagging"),
          "A base ou a validação mudou.",
        );
      continue;
    }
    if (ref.startsWith("refs/heads/")) {
      requireThat(
        task.test(ref.slice(11)),
        "Nome de branch de tarefa inválido.",
      );
      if (!zero(next)) {
        isolated();
        requireThat(
          ref === "refs/heads/" + branch() && next === git("rev-parse", "HEAD"),
          "Envie apenas a própria tarefa.",
        );
      }
    }
  }
}
function protectRefs(rows) {
  for (const [prev, next, ref] of rows) {
    if (
      ![
        "refs/heads/main",
        "refs/heads/release",
        "refs/heads/stagging",
      ].includes(ref)
    )
      continue;
    requireThat(!zero(next), "Exclusão de branch protegida.");
    let old = prev;
    if (zero(old) && ok("show-ref", "--verify", "--quiet", ref))
      old = git("rev-parse", ref);
    if (!zero(old))
      requireThat(
        ok("merge-base", "--is-ancestor", old, next),
        "Reescrita local proibida.",
      );
    if (ref !== "refs/heads/stagging")
      requireThat(
        git("rev-parse", "refs/remotes/origin/" + ref.slice(11)) === next,
        "Sincronize a referência remota já aprovada.",
      );
  }
}
function permit(sha, refs, base, args) {
  save("approval.json", { sha, refs, base, until: Date.now() + 60000 });
  try {
    git("push", "--atomic", "origin", ...args);
  } finally {
    save("approval.json", { until: 0 });
  }
}
function install() {
  requireThat(
    !ok("config", "--get", "core.hooksPath"),
    "Preserve a configuração personalizada de hooks.",
  );
  const names = [
    "pre-commit",
    "pre-merge-commit",
    "pre-push",
    "reference-transaction",
  ];
  const marker = "# Nexify Router · GitFlow v1";
  for (const name of names) {
    const file = join(hooks, name);
    if (!existsSync(file)) continue;
    const data = readFileSync(file, "utf8");
    requireThat(
      data.includes(marker) ||
        (name === "pre-push" &&
          data.includes("git lfs pre-push") &&
          !existsSync(file + ".nexify-original")),
      "Hook anterior não reconhecido · " + name,
    );
  }
  for (const alias of ["iniciar", "validar", "integrar", "publicado"]) {
    const key = "alias.nx-" + alias;
    if (ok("config", "--get", key))
      requireThat(
        git("config", "--get", key).includes("nexify-flow/guard.mjs"),
        "Alias já configurado.",
      );
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  mkdirSync(hooks, { recursive: true });
  const guard = join(dir, "guard.mjs");
  copyFileSync(fileURLToPath(import.meta.url), guard + ".tmp");
  renameSync(guard + ".tmp", guard);
  const quote = (x) => "'" + x.replaceAll("'", "'\\''") + "'";
  const command = quote(process.execPath) + " " + quote(guard);
  for (const name of names) {
    const file = join(hooks, name),
      previous = file + ".nexify-original";
    const data = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (data && !data.includes(marker)) copyFileSync(file, previous);
    const code =
      "#!/bin/sh\n" + marker + "\nexec " + command + " " + name + ' "$@"\n';
    writeFileSync(file + ".tmp", code, { mode: 0o755 });
    chmodSync(file + ".tmp", 0o755);
    renameSync(file + ".tmp", file);
  }
  for (const alias of ["iniciar", "validar", "integrar", "publicado"])
    git("config", "--local", "alias.nx-" + alias, "!" + command + " " + alias);
}
if (action === "install") install();
else if (["pre-commit", "pre-merge-commit"].includes(action)) isolated();
else if (action === "pre-push" || action === "reference-transaction") {
  const data = readFileSync(0, "utf8");
  const rows = data
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => s.split(" "));
  if (action === "pre-push") {
    pushGuard(rows, param);
    const previous = join(hooks, "pre-push.nexify-original");
    if (existsSync(previous))
      execFileSync(previous, [param, extra], {
        input: data,
        stdio: ["pipe", "inherit", "inherit"],
      });
  } else if (param === "prepared") protectRefs(rows);
} else if (action === "iniciar") {
  requireThat(task.test(param), "Informe uma tarefa com sufixo único.");
  git("fetch", "origin", "--tags");
  const root = dirname(common);
  let base = "origin/main";
  if (param.startsWith("hotfix/")) {
    requireThat(
      validTag(extra) &&
        git("rev-parse", extra + "^{commit}") ===
          git("rev-parse", "origin/release"),
      "Informe a tag ativa da release.",
    );
    base = extra;
  }
  const folder = resolve(
    dirname(root),
    basename(root) + "-" + param.replace("/", "-"),
  );
  git("worktree", "add", "-b", param, folder, base);
  console.log(folder);
} else if (action === "validar") {
  isolated();
  const id = git("rev-parse", "HEAD");
  requireThat(
    param === id && !git("status", "--porcelain"),
    "Selecione o SHA completo da tarefa limpa.",
  );
  const root = dirname(common);
  let stage = git("worktree", "list", "--porcelain")
    .split("\n\n")
    .find((x) => x.split("\n").includes("branch refs/heads/stagging"));
  let folder = stage?.split("\n")[0].slice(9);
  if (!folder) {
    folder = root + "-stagging";
    git(
      "worktree",
      "add",
      ...(ok("show-ref", "--verify", "--quiet", "refs/heads/stagging")
        ? [folder, "stagging"]
        : ["-b", "stagging", folder, "origin/main"]),
    );
  }
  requireThat(
    !git("-C", folder, "status", "--porcelain"),
    "Preserve o trabalho pendente na stagging.",
  );
  git("-C", folder, "merge", "--ff-only", id);
  requireThat(
    git("-C", folder, "branch", "--show-current") === "stagging" &&
      git("rev-parse", "refs/heads/stagging") === id,
    "Stagging divergente.",
  );
  save("candidate.json", { id, folder, task: branch() });
  console.log(folder, id);
} else if (action === "integrar") {
  isolated();
  const c = JSON.parse(readFileSync(join(dir, "candidate.json"), "utf8"));
  requireThat(
    hash.test(param) &&
      extra === "aprovado" &&
      param === c.id &&
      c.task === branch() &&
      git("rev-parse", "HEAD") === param,
    "Confirme o SHA testado e aprovado.",
  );
  git("fetch", "origin", "main");
  const base = git("rev-parse", "origin/main");
  requireThat(
    !git("status", "--porcelain") &&
      !git("-C", c.folder, "status", "--porcelain") &&
      git("-C", c.folder, "rev-parse", "HEAD") === param &&
      ok("merge-base", "--is-ancestor", base, param) &&
      !git("rev-list", "--merges", base + ".." + param),
    "A base ou a revisão mudou. Revalide a tarefa isolada.",
  );
  permit(param, ["refs/heads/main"], base, [param + ":refs/heads/main"]);
} else if (action === "publicado") {
  requireThat(
    validTag(extra) && hash.test(param),
    "Informe o SHA e a tag de produção.",
  );
  const proof = JSON.parse(readFileSync(join(dir, "health.json"), "utf8"));
  requireThat(
    proof.sha === param &&
      proof.tag === extra &&
      proof.approved === true &&
      proof.healthy === true &&
      proof.verifiedAt > Date.now() - 300000 &&
      proof.verifiedAt <= Date.now(),
    "Falta confirmação recente da publicação e saúde.",
  );
  git("fetch", "origin", "main");
  requireThat(
    git("rev-parse", "origin/main") === param,
    "A versão ativa difere da main.",
  );
  const refs = ["refs/heads/release", "refs/tags/" + extra];
  permit(
    param,
    refs,
    null,
    refs.map((ref) => param + ":" + ref),
  );
} else throw Error("Operação GitFlow desconhecida");
