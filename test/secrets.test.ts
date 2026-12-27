import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { isSecretFile } from "../src/browser/secret-files.js";
import { JobSecrets } from "../src/tasks/job-secrets.js";
import type { Step } from "../src/tasks/steps.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-secrets-"));
  site = await startFixtureSite();
});

after(async () => {
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

test("knows files that hold passwords or keys", () => {
  for (const path of [".env", ".env.local", "sub/.git/config", ".ssh/id_ed25519", "id_rsa", "server.PEM", "prod.env", "credentials.json", "secrets.yaml", "service-account-prod.json", "a\\.aws\\credentials", "x/../.env"]) assert.ok(isSecretFile(path), path);
  for (const path of ["cv.pdf", "photo.jpg", "sub/customers.csv", "../cv.pdf", "./cv.pdf", "keyboard.png", "environment.txt", "id_rsa.pub", "secretary.docx", "credentials-guide.pdf"]) assert.ok(!isSecretFile(path), path);
});

test("takes passwords out of the steps of a job and keeps the rest", () => {
  const steps: Step[] = [
    { goto: "https://ali:hunter22@example.com/?token=abc123&page=2" },
    { fill: { Ad: "Ada", ŞİFRE: "gizli1" } },
    { when: { text: "Kod", steps: [{ type: { field: "Mot de passe", text: "sésame99" } }] } },
    { request: { url: "https://example.com/api", headers: { Authorization: "Bearer xyz", Accept: "text/html" }, body: '{"password":"p4ss","name":"Ada"}' } },
    { type: { field: "Parola", text: "{{parola}}" } },
  ];
  const secrets = new JobSecrets(["sésame99"]);
  const hidden = JSON.stringify(secrets.hide(steps));
  assert.doesNotMatch(hidden, /hunter22|abc123|gizli1|sésame99|xyz|p4ss/);
  assert.match(hidden, /page=2.*"Ad":"Ada".*"Accept":"text\/html".*\{\{parola\}\}/);
  assert.equal(secrets.names.length, 6);
});

test("does not touch a job without passwords", () => {
  const steps: Step[] = [{ goto: "https://example.com/?page=2" }, { fill: { Ad: "Ada", Onay: true } }, { wait: { text: "Token: hazır" } }];
  assert.deepEqual(new JobSecrets([]).hide(steps), steps);
});

test("refuses to keep a password that is inside a repeat", () => {
  const steps: Step[] = [{ repeat: { values: [{ Ad: "Ada", Parola: "gizli1" }], steps: [{ type: { field: "Ad", text: "{{Ad}}" } }, { type: { field: "Parola", text: "{{Parola}}" } }] } }];
  assert.throws(() => new JobSecrets([]).hide(steps), /inside a `repeat`/);
});

test("neither uploads a secret file nor stores a typed password", async () => {
  const jobs = join(directory, "jobs");
  const uploads = join(directory, "uploads");
  const configuration = join(directory, "config.json");
  await mkdir(uploads);
  await Promise.all([
    writeFile(join(uploads, ".env"), "KEY=1"),
    writeFile(join(uploads, "not.txt"), "merhaba"),
    writeFile(configuration, JSON.stringify({ jobs: { directory: jobs }, files: { uploadDirectory: uploads } })),
  ]);
  const mcp = await connectMcpClient(configuration);
  try {
    const upload = (file: string) => mcp.call("run", { steps: [{ goto: `${site.url}/files` }, { upload: { field: "Belge", file } }] });
    const refused = (await upload(".env")).text;
    assert.match(refused, /^stopped[\s\S]*may hold passwords or keys/, refused);
    const allowed = (await upload("not.txt")).text;
    assert.match(allowed, /^done/, allowed);
    const steps = [{ goto: `${site.url}/tricky` }, { type: { field: "Parola", text: "deneme-9876" } }];
    const saved = await mcp.call("run", { steps, saveAs: "giris" });
    assert.match(saved.text, /not stored in the job: "Parola"/, saved.text);
    const content = await readFile(join(jobs, (await readdir(jobs))[0]), "utf8");
    assert.doesNotMatch(content, /9876/);
    assert.match(content, /\{\{Parola\}\}/);
    assert.match((await mcp.call("run", { saved: "giris" })).text, /Give `inputs` for: Parola/);
    assert.match((await mcp.call("run", { saved: "giris", inputs: { Parola: "deneme-9876" } })).text, /^done/);
  } finally {
    await mcp.close();
  }
});
